package com.nexora.live

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import com.pedro.encoder.input.gl.render.filters.`object`.ImageFilterRender
import org.json.JSONArray
import org.json.JSONObject

/**
 * Draws every overlay (scoreboard, logos, images, text) and mixes it into the video, so it shows on
 * the phone preview and in the Facebook stream.
 *
 * Two WebViews, neither with a JavaScript bridge:
 *  - the scoreboard page, loaded on its own (top level, never inside a frame: Chrome paints a
 *    frame black when the scoreboard uses a dark colour scheme, which hid the camera);
 *  - our own compositor page for logos, images and text, which gets the layers pushed one way
 *    with evaluateJavascript.
 * Both are drawn, scoreboard first, into one 1440x810 bitmap (= 1920x1080 CSS px at 75%) a few
 * times a second, uploaded to the GL pipeline only when it changed.
 *
 * The WebViews sit behind the camera SurfaceView, so they keep rendering but are never seen directly.
 */
@SuppressLint("SetJavaScriptEnabled")
class OverlayRenderer(
  context: Context,
  private val onStatus: (String) -> Unit,
) {
  private val scoreView = newWebView(context)
  private val layerView = newWebView(context)
  val views: List<WebView> get() = listOf(scoreView, layerView)

  private var filter = ImageFilterRender()
  private val buffers = Array(2) { Bitmap.createBitmap(PX_W, PX_H, Bitmap.Config.ARGB_8888) }
  private val empty = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
  private var next = 0
  private var shown: Bitmap? = null

  private var scoreUrl = ""
  private var scoreVisible = false
  private var scoreReady = false
  private var scoreError = false

  private var layersJson = EMPTY_LAYERS
  private var layersVisible = false
  private var layerPageReady = false

  private val main = Handler(Looper.getMainLooper())
  private val tick = object : Runnable {
    override fun run() {
      capture()
      main.postDelayed(this, CAPTURE_INTERVAL_MS)
    }
  }
  private val reloadScore = Runnable {
    if (scoreUrl.isNotEmpty()) {
      scoreError = false
      scoreView.loadUrl(scoreUrl)
    }
  }
  private val reloadLayers = Runnable { layerView.loadUrl(COMPOSITOR_URL) }

  init {
    scoreView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        // The scoreboard may move within its own site, never to another one.
        if (!request.isForMainFrame) return false
        return origin(request.url) != origin(Uri.parse(scoreUrl))
      }

      override fun onPageFinished(view: WebView, url: String) {
        if (url == "about:blank") return
        if (!scoreError) scoreReady = true
        shown = null
        reportStatus()
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        scoreReady = false
        scoreError = true
        reportStatus()
        main.removeCallbacks(reloadScore)
        main.postDelayed(reloadScore, RELOAD_DELAY_MS)
      }
    }
    layerView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
        request.isForMainFrame && !request.url.toString().startsWith(BuildConfig.WEB_URL)

      override fun onPageFinished(view: WebView, url: String) {
        if (!url.startsWith(BuildConfig.WEB_URL)) return
        layerPageReady = true
        pushLayers()
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        layerPageReady = false
        main.removeCallbacks(reloadLayers)
        main.postDelayed(reloadLayers, RELOAD_DELAY_MS)
      }
    }
    layerView.loadUrl(COMPOSITOR_URL)
  }

  private fun newWebView(context: Context) = WebView(context).apply {
    setBackgroundColor(Color.TRANSPARENT)
    // Software layer so draw(Canvas) can paint the page into our own bitmap.
    setLayerType(View.LAYER_TYPE_SOFTWARE, null)
    isFocusable = false
    isClickable = false
    importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    with(settings) {
      javaScriptEnabled = true
      domStorageEnabled = true
      setSupportZoom(false)
      builtInZoomControls = false
      mediaPlaybackRequiresUserGesture = true
      allowFileAccess = false
      allowContentAccess = false
    }
    // 1440 px wide at 75% = 1920 CSS px, the size overlay pages are designed for.
    setInitialScale(SCALE_PERCENT)
  }

  private fun origin(uri: Uri): String = "${uri.scheme}://${uri.host}:${uri.port}"

  fun layoutParams() = FrameLayout.LayoutParams(PX_W, PX_H)

  /** A fresh GL filter for the chain (the chain is rebuilt when picture filters change). */
  fun newFilter(): ImageFilterRender {
    filter = ImageFilterRender().apply {
      setScale(100f, 100f)
      setPosition(0f, 0f)
      setImage(empty)
    }
    shown = null // force a fresh upload on the next capture
    return filter
  }

  /** Scene JSON from the web app: {scoreboard:{url,visible}, items:[...]} (see web/src/lib/scene.ts). */
  fun setScene(json: String) {
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return
    val sb = o.optJSONObject("scoreboard")
    val url = sb?.optString("url").orEmpty().trim()
    setScoreboard(url, sb?.optBoolean("visible") == true && url.startsWith("http"))

    // The layer page draws only logos, images and text.
    val items = o.optJSONArray("items") ?: JSONArray()
    layersVisible = (0 until items.length()).any { items.optJSONObject(it)?.optBoolean("visible") == true }
    layersJson = JSONObject()
      .put("scoreboard", JSONObject().put("url", "").put("visible", false))
      .put("items", items)
      .toString()
    pushLayers()
    afterChange()
  }

  /** For web apps that only know the scoreboard link (before 0.3.0). */
  fun setScoreboardOnly(url: String, show: Boolean) {
    setScoreboard(url.trim(), show && url.trim().startsWith("http"))
    afterChange()
  }

  private fun setScoreboard(url: String, show: Boolean) {
    if (url != scoreUrl) {
      scoreUrl = url
      scoreReady = false
      scoreError = false
      main.removeCallbacks(reloadScore)
      scoreView.loadUrl(url.ifEmpty { "about:blank" })
    }
    scoreVisible = show
  }

  private fun visible() = scoreVisible || layersVisible

  private fun afterChange() {
    shown = null
    main.removeCallbacks(tick)
    if (visible()) {
      main.post(tick)
    } else {
      filter.setImage(empty)
    }
    reportStatus()
  }

  private fun pushLayers() {
    if (!layerPageReady) return
    layerView.evaluateJavascript("window.nxlSetScene && window.nxlSetScene(${JSONObject.quote(layersJson)})", null)
  }

  private fun reportStatus() = onStatus(
    when {
      !visible() -> "none"
      scoreVisible && scoreError -> "error"
      scoreVisible && !scoreReady -> "loading"
      else -> "ok"
    },
  )

  private fun capture() {
    if (!visible()) return
    val bmp = buffers[next]
    bmp.eraseColor(Color.TRANSPARENT)
    val canvas = Canvas(bmp)
    if (scoreVisible && scoreReady && scoreView.width > 0) runCatching { scoreView.draw(canvas) }
    if (layersVisible && layerPageReady && layerView.width > 0) runCatching { layerView.draw(canvas) }
    val prev = shown
    if (prev != null && bmp.sameAs(prev)) return // nothing changed, skip the GPU upload
    filter.setImage(bmp)
    shown = bmp
    next = 1 - next // draw into the other buffer next time; the GL thread may still read this one
  }

  fun pause() {
    main.removeCallbacks(tick)
    views.forEach { it.onPause() }
  }

  fun resume() {
    views.forEach { it.onResume() }
    if (visible()) {
      main.removeCallbacks(tick)
      main.post(tick)
    }
  }

  fun release() {
    main.removeCallbacks(tick)
    main.removeCallbacks(reloadScore)
    main.removeCallbacks(reloadLayers)
    views.forEach { it.destroy() }
  }

  private companion object {
    const val PX_W = 1440
    const val PX_H = 810
    const val SCALE_PERCENT = 75
    const val CAPTURE_INTERVAL_MS = 250L
    const val RELOAD_DELAY_MS = 10_000L
    const val EMPTY_LAYERS = """{"scoreboard":{"url":"","visible":false},"items":[]}"""
    val COMPOSITOR_URL = BuildConfig.WEB_URL + "compositor.html"
  }
}
