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
 * Two WebViews, neither with a JavaScript bridge, sit behind the camera SurfaceView (never seen
 * directly) and are drawn into one 1440x810 bitmap a few times a second; the bitmap goes to the
 * GL pipeline only when it changed:
 *  - the scoreboard page, loaded on its own at the top level, drawn first and placed by the
 *    scene's scoreboard box (x, y in percent of the picture, scale 0.3-1);
 *  - our own compositor page for logos, images and text, which gets the layers pushed one way
 *    with evaluateJavascript.
 *
 * What we learned on a real phone (Android 13, WebView 158): a WebView that is never on screen
 * draws the content of iframes, and of position:fixed boxes, in the wrong place and squashed
 * (the scoreboard strip shrank into the bottom-left corner). Plain page content draws right.
 * So the scoreboard is not put in a frame, and a small script turns its fixed boxes into absolute
 * ones (same look: overlay pages don't scroll). No page zoom either: each page lays out at the
 * view's own size (about 480x270 CSS px on a 3x screen) and fits itself, as overlay pages do in OBS.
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
  private var box = Box(0f, 0f, 1f)

  /**
   * Where the scoreboard's visible part (the strip) is inside its page: x, y, width, height as
   * fractions of the page, or null when nothing is drawn. The web app's layout editor uses it to
   * put the drag box around the strip instead of the whole (mostly see-through) page.
   */
  var scoreBounds: FloatArray? = null
    private set
  private val probe = Bitmap.createBitmap(PROBE_W, PROBE_H, Bitmap.Config.ARGB_8888)
  private val probePixels = IntArray(PROBE_W * PROBE_H)
  private var probeTick = 0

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

  /** Where the scoreboard page goes: top-left corner in percent of the picture, and its size. */
  private data class Box(val x: Float, val y: Float, val scale: Float)

  init {
    scoreView.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        // The scoreboard may move within its own site, never to another one.
        if (!request.isForMainFrame) return false
        return origin(request.url) != origin(Uri.parse(scoreUrl))
      }

      override fun onPageFinished(view: WebView, url: String) {
        if (url == "about:blank") return
        view.evaluateJavascript(UNFIX_SCRIPT) {
          if (!scoreError) scoreReady = true
          shown = null
          reportStatus()
        }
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
      domStorageEnabled = true // the compositor reads overlay images saved by the app (IndexedDB)
      setSupportZoom(false)
      builtInZoomControls = false
      mediaPlaybackRequiresUserGesture = true
      allowFileAccess = false
      allowContentAccess = false
    }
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

  /** Scene JSON from the web app: {scoreboard:{url,visible,x,y,scale}, items:[...]} (web/src/lib/scene.ts). */
  fun setScene(json: String) {
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return
    val sb = o.optJSONObject("scoreboard")
    val url = sb?.optString("url").orEmpty().trim()
    setScoreboard(url, sb?.optBoolean("visible") == true && url.startsWith("http"))
    box = Box(
      x = sb.num("x", 0.0).coerceIn(-100.0, 100.0).toFloat(),
      y = sb.num("y", 0.0).coerceIn(-100.0, 100.0).toFloat(),
      scale = sb.num("scale", 1.0).coerceIn(0.3, 1.0).toFloat(),
    )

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

  private fun JSONObject?.num(key: String, fallback: Double): Double {
    val v = this?.optDouble(key, fallback) ?: fallback
    return if (v.isFinite()) v else fallback
  }

  /** For web apps that only know the scoreboard link (before 0.3.0). */
  fun setScoreboardOnly(url: String, show: Boolean) {
    setScoreboard(url.trim(), show && url.trim().startsWith("http"))
    box = Box(0f, 0f, 1f)
    afterChange()
  }

  private fun setScoreboard(url: String, show: Boolean) {
    if (url != scoreUrl) {
      scoreUrl = url
      scoreBounds = null
      probeTick = 0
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
    if (scoreVisible && scoreReady && scoreView.width > 0 && probeTick++ % PROBE_EVERY == 0) measureScore()
    val bmp = buffers[next]
    bmp.eraseColor(Color.TRANSPARENT)
    val canvas = Canvas(bmp)
    if (scoreVisible && scoreReady && scoreView.width > 0) {
      val save = canvas.save()
      canvas.translate(box.x / 100f * PX_W, box.y / 100f * PX_H)
      canvas.scale(box.scale, box.scale)
      runCatching { scoreView.draw(canvas) }
      canvas.restoreToCount(save)
    }
    if (layersVisible && layerPageReady && layerView.width > 0) runCatching { layerView.draw(canvas) }
    val prev = shown
    if (prev != null && bmp.sameAs(prev)) return // nothing changed, skip the GPU upload
    filter.setImage(bmp)
    shown = bmp
    next = 1 - next // draw into the other buffer next time; the GL thread may still read this one
  }

  /** Finds the strip's box in a small drawing of the scoreboard page (every couple of seconds). */
  private fun measureScore() {
    probe.eraseColor(Color.TRANSPARENT)
    val c = Canvas(probe)
    c.scale(PROBE_W.toFloat() / PX_W, PROBE_H.toFloat() / PX_H)
    runCatching { scoreView.draw(c) }.onFailure { return }
    probe.getPixels(probePixels, 0, PROBE_W, 0, 0, PROBE_W, PROBE_H)
    var minX = PROBE_W
    var minY = PROBE_H
    var maxX = -1
    var maxY = -1
    for (y in 0 until PROBE_H) {
      val row = y * PROBE_W
      for (x in 0 until PROBE_W) {
        if ((probePixels[row + x] ushr 24) > 24) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    val found = if (maxX < 0) null else floatArrayOf(
      minX.toFloat() / PROBE_W,
      minY.toFloat() / PROBE_H,
      (maxX - minX + 1).toFloat() / PROBE_W,
      (maxY - minY + 1).toFloat() / PROBE_H,
    )
    val old = scoreBounds
    val changed = (old == null) != (found == null) ||
      (old != null && found != null && old.indices.any { kotlin.math.abs(old[it] - found[it]) > 0.004f })
    if (changed) {
      scoreBounds = found
      reportStatus()
    }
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
    const val CAPTURE_INTERVAL_MS = 250L
    const val PROBE_W = 384
    const val PROBE_H = 216
    const val PROBE_EVERY = 8 // captures, about every 2 seconds
    const val RELOAD_DELAY_MS = 10_000L
    const val EMPTY_LAYERS = """{"scoreboard":{"url":"","visible":false},"items":[]}"""
    val COMPOSITOR_URL = BuildConfig.WEB_URL + "compositor.html"

    /** Turns every position:fixed box into position:absolute, now and whenever the page changes. */
    const val UNFIX_SCRIPT = """(() => {
  if (window.__nxlUnfix) return;
  window.__nxlUnfix = true;
  let timer = 0;
  const unfix = () => {
    timer = 0;
    if (!document.body) return;
    for (const el of document.body.querySelectorAll('*')) {
      if (getComputedStyle(el).position === 'fixed') el.style.setProperty('position', 'absolute', 'important');
    }
  };
  new MutationObserver(() => { if (!timer) timer = setTimeout(unfix, 40); })
    .observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
  unfix();
})();"""
  }
}
