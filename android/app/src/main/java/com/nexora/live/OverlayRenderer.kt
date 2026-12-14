package com.nexora.live

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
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
 * A separate WebView (NO JavaScript bridge) loads our own compositor page, which lays out the
 * current scene on a 1920x1080 canvas; the scoreboard runs inside it as a sandboxed iframe. Scene
 * changes are pushed one way with evaluateJavascript. The page is drawn into a 1440x810 bitmap a
 * few times a second and uploaded to the GL pipeline only when it changed.
 *
 * The WebView sits behind the camera SurfaceView, so it keeps rendering but the user only sees
 * the mixed picture.
 *
 * The frame must stay inside our page, which fits the 1920x1080 canvas to whatever size the
 * WebView reports. (0.3.1 loaded the scoreboard on its own instead; it then laid out at the
 * phone's narrow CSS width and came out squashed.) The black background 0.3.0 had came from the
 * frame's colour scheme: the page now gives the frame "light dark", the same as the scoreboard
 * follows, so Chrome keeps it transparent (web/src/components/SceneCanvas.tsx).
 */
@SuppressLint("SetJavaScriptEnabled")
class OverlayRenderer(
  context: Context,
  private val onStatus: (String) -> Unit,
) {
  val webView = WebView(context)
  val views: List<WebView> get() = listOf(webView)
  private var filter = ImageFilterRender()
  private val buffers = Array(2) { Bitmap.createBitmap(PX_W, PX_H, Bitmap.Config.ARGB_8888) }
  private val empty = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
  private var next = 0
  private var shown: Bitmap? = null
  private var sceneJson = EMPTY_SCENE
  private var visible = false
  private var pageReady = false
  private val main = Handler(Looper.getMainLooper())
  private val tick = object : Runnable {
    override fun run() {
      capture()
      main.postDelayed(this, CAPTURE_INTERVAL_MS)
    }
  }
  private val reload = Runnable { webView.loadUrl(COMPOSITOR_URL) }

  init {
    webView.setBackgroundColor(Color.TRANSPARENT)
    // Software layer so draw(Canvas) can paint the page into our own bitmap.
    webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
    webView.isFocusable = false
    webView.isClickable = false
    webView.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    with(webView.settings) {
      javaScriptEnabled = true
      domStorageEnabled = true // the compositor reads overlay images saved by the app (IndexedDB)
      setSupportZoom(false)
      builtInZoomControls = false
      mediaPlaybackRequiresUserGesture = true
      allowFileAccess = false
      allowContentAccess = false
    }
    // 1440 px wide at 75% = 1920 CSS px, the size overlay pages are designed for.
    webView.setInitialScale(SCALE_PERCENT)
    webView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
        request.isForMainFrame && !request.url.toString().startsWith(BuildConfig.WEB_URL)

      override fun onPageFinished(view: WebView, url: String) {
        if (!url.startsWith(BuildConfig.WEB_URL)) return
        pageReady = true
        pushScene()
        reportStatus()
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        pageReady = false
        onStatus("error")
        main.removeCallbacks(reload)
        main.postDelayed(reload, RELOAD_DELAY_MS)
      }
    }
    webView.loadUrl(COMPOSITOR_URL)
  }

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
    sceneJson = json
    val wasVisible = visible
    visible = hasVisibleContent(json)
    pushScene()
    if (visible && !wasVisible) {
      shown = null
      main.removeCallbacks(tick)
      main.post(tick)
    } else if (!visible && wasVisible) {
      main.removeCallbacks(tick)
      filter.setImage(empty)
      shown = null
    }
    reportStatus()
  }

  /** For web apps that only know the scoreboard link (before scenes existed). */
  fun setScoreboardOnly(url: String, show: Boolean) {
    setScene(
      JSONObject()
        .put("scoreboard", JSONObject().put("url", url).put("visible", show))
        .put("items", JSONArray())
        .toString(),
    )
  }

  private fun pushScene() {
    if (!pageReady) return
    webView.evaluateJavascript("window.nxlSetScene && window.nxlSetScene(${JSONObject.quote(sceneJson)})", null)
  }

  private fun reportStatus() = onStatus(
    when {
      !visible -> "none"
      pageReady -> "ok"
      else -> "loading"
    },
  )

  private fun hasVisibleContent(json: String): Boolean = runCatching {
    val o = JSONObject(json)
    val sb = o.optJSONObject("scoreboard")
    val scoreboard = sb != null && sb.optBoolean("visible") && sb.optString("url").startsWith("http")
    val items = o.optJSONArray("items") ?: JSONArray()
    scoreboard || (0 until items.length()).any { items.optJSONObject(it)?.optBoolean("visible") == true }
  }.getOrDefault(false)

  private fun capture() {
    if (!visible || webView.width == 0) return
    val bmp = buffers[next]
    bmp.eraseColor(Color.TRANSPARENT)
    runCatching { webView.draw(Canvas(bmp)) }
    val prev = shown
    if (prev != null && bmp.sameAs(prev)) return // nothing changed, skip the GPU upload
    filter.setImage(bmp)
    shown = bmp
    next = 1 - next // draw into the other buffer next time; the GL thread may still read this one
  }

  fun pause() {
    main.removeCallbacks(tick)
    webView.onPause()
  }

  fun resume() {
    webView.onResume()
    if (visible) {
      main.removeCallbacks(tick)
      main.post(tick)
    }
  }

  fun release() {
    main.removeCallbacks(tick)
    main.removeCallbacks(reload)
    webView.destroy()
  }

  private companion object {
    const val PX_W = 1440
    const val PX_H = 810
    const val SCALE_PERCENT = 75
    const val CAPTURE_INTERVAL_MS = 250L
    const val RELOAD_DELAY_MS = 10_000L
    const val EMPTY_SCENE = """{"scoreboard":{"url":"","visible":false},"items":[]}"""
    val COMPOSITOR_URL = BuildConfig.WEB_URL + "compositor.html"
  }
}
