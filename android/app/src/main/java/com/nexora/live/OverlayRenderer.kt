package com.nexora.live

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import com.pedro.encoder.input.gl.render.filters.`object`.ImageFilterRender
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Draws every overlay (scoreboard, logos, images, text) and mixes it into the video, so it shows on
 * the phone preview and in the Facebook stream.
 *
 * Two WebViews, neither with a JavaScript bridge, sit behind the camera SurfaceView (never seen
 * directly) and are drawn into one 1440x810 bitmap (810x1440 for upright video) a few times a second; the bitmap goes to the
 * GL pipeline only when it changed:
 *  - the scoreboard page, loaded on its own at the top level, drawn first and placed by the
 *    scene's scoreboard box (x, y in percent of the picture, scale 0.3-3);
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
  /** The video is upright: the picture is then 810x1440, with the (always 16:9) scoreboard page across its width. */
  private var portrait = false
  private var outW = PX_W
  private var outH = PX_H
  private var buffers = newBuffers()
  /** Upright only: the scoreboard page on its own, when it has to be drawn the old way (see useDraw). */
  private var page: Bitmap? = null
  private val smooth = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
  private val empty = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
  private var next = 0
  private var shown: Bitmap? = null

  private var scoreUrl = ""
  private var scoreVisible = false
  private var scoreReady = false
  private var scoreError = false
  /** Height of the video the overlay is mixed into; the scoreboard draws bigger for a smaller one. */
  private var outputHeight = 720
  private var box = Box(0f, 0f, 1f)

  /**
   * Where the scoreboard's visible part (the strip) is inside its page: x, y, width, height as
   * fractions of the page, or null when nothing is drawn. The web app's layout editor uses it to
   * put the drag box around the strip instead of the whole (mostly see-through) page.
   */
  var scoreBounds: FloatArray? = null
    private set

  /** The scoreboard link [scoreBounds] was measured for. */
  val scoreBoundsUrl: String get() = scoreUrl
  private val probeRow = IntArray(PX_W)
  /** When to look again where the strip is (uptime). */
  private var probeAt = 0L
  private var lastProbe: FloatArray? = null
  /** The box the scoreboard page has been told to use (null until it confirms). */
  private var appliedBox: Box? = null

  private var layersJson = EMPTY_LAYERS
  private var layersVisible = false

  /** The scene shows the Facebook comments box (comments are then fetched while live). */
  var commentsVisible = false
    private set
  private var layerPageReady = false

  private var scoreCap: DisplayCapture? = null
  private var layerCap: DisplayCapture? = null
  private var host: ViewGroup? = null
  private var activity: Activity? = null
  private val capChecked = BooleanArray(2)

  private val main = Handler(Looper.getMainLooper())
  private val tick = object : Runnable {
    override fun run() {
      lastCapture = SystemClock.uptimeMillis()
      capture()
      main.postDelayed(this, if (scoreCap != null) CAPTURE_INTERVAL_MS else DRAW_INTERVAL_MS)
    }
  }
  private var running = true
  private var lastCapture = 0L
  private var lastDrawn = 0L
  private var burstStart = 0L

  /**
   * A page drew something: take it now instead of at the next look, up to 25 times a second, so the
   * scoreboard's animations (a four, a six, a card coming in piece by piece) run smoothly in the video.
   * While nothing moves this is never called. A page that never stops moving goes back to four looks a
   * second after a while (heat and battery).
   */
  private fun onDrawn() {
    if (!running || !visible()) return
    val now = SystemClock.uptimeMillis()
    if (now - lastDrawn > QUIET_MS) burstStart = now
    lastDrawn = now
    if (now - burstStart > BURST_MS) return
    main.removeCallbacks(tick)
    main.postDelayed(tick, (FRAME_MS - (now - lastCapture)).coerceIn(0L, FRAME_MS))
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
        view.evaluateJavascript(outputScript()) {}
        view.evaluateJavascript(UNFIX_SCRIPT) {
          if (!scoreError) scoreReady = true
          appliedBox = null
          applyBox()
          probeAt = SystemClock.uptimeMillis() + 500 // first look ~0.5 s after the page is ready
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

  private fun newBuffers() = Array(3) { Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888) }

  /** Upright or landscape video. Not while the video is running. */
  fun setPortrait(p: Boolean) {
    if (p == portrait) return
    portrait = p
    outW = if (p) PX_H else PX_W
    outH = if (p) PX_W else PX_H
    buffers = newBuffers()
    next = 0
    shown = null
    if (!p) page = null
    // the layers page is drawn at the size of the picture
    val a = activity
    if (a != null && layerCap != null) {
      layerCap?.release()
      layerCap = null
      try {
        layerCap = DisplayCapture(a, layerView, "layers", outW, outH, ::onDrawn)
        capChecked[1] = false
      } catch (_: Exception) {
        useDraw()
      }
    } else if (layerView.parent != null) {
      layerView.layoutParams = FrameLayout.LayoutParams(outW, outH)
    }
    applyBox()
    composeLayers()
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

  private fun layoutParams(v: View) =
    if (v === layerView) FrameLayout.LayoutParams(outW, outH) else FrameLayout.LayoutParams(PX_W, PX_H)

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
    val nextBox = Box(
      x = sb.num("x", 0.0).coerceIn(-400.0, 400.0).toFloat(),
      y = sb.num("y", 0.0).coerceIn(-400.0, 400.0).toFloat(),
      scale = sb.num("scale", 1.0).coerceIn(0.3, MAX_SCALE.toDouble()).toFloat(),
    )
    if (nextBox != box) {
      box = nextBox
      if (portrait) shown = null else applyBox()
    }

    // The layer page draws only logos, images, text and the Facebook comments box.
    val items = o.optJSONArray("items") ?: JSONArray()
    val comments = o.optJSONObject("comments")
    commentsVisible = comments?.optBoolean("visible") == true
    val commentsShown = commentsVisible && (comments?.optJSONArray("list")?.length() ?: 0) > 0
    layersVisible = commentsShown ||
      (0 until items.length()).any { items.optJSONObject(it)?.optBoolean("visible") == true }
    sceneItems = items
    sceneComments = comments
    composeLayers()
    afterChange()
  }

  private var sceneItems = JSONArray()
  private var sceneComments: JSONObject? = null

  private fun composeLayers() {
    layersJson = JSONObject()
      .put("portrait", portrait)
      .put("scoreboard", JSONObject().put("url", "").put("visible", false))
      .put("items", sceneItems)
      .apply { sceneComments?.let { put("comments", it) } }
      .toString()
    pushLayers()
  }

  private fun JSONObject?.num(key: String, fallback: Double): Double {
    val v = this?.optDouble(key, fallback) ?: fallback
    return if (v.isFinite()) v else fallback
  }

  /**
   * Tells the scoreboard page how tall the stream is (720, 480, 360…), so its bar and big screens
   * come out big enough to read in it. Pages that don't know this message just ignore it.
   */
  fun setOutputHeight(height: Int) {
    if (height <= 0 || height == outputHeight) return
    outputHeight = height
    if (scoreReady) scoreView.evaluateJavascript(outputScript()) { shown = null }
  }

  private fun outputScript() =
    "window.nexoraOutputHeight=$outputHeight;window.dispatchEvent(new Event('nexora-output'))"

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
      appliedBox = null
      lastProbe = null
      probeAt = 0L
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

  /**
   * Puts the two pages where they get drawn: each on its own virtual display (drawn like any page
   * on screen), or, when this phone can't do that, into [parent] behind the camera view to be drawn
   * with draw(Canvas) the old way.
   */
  fun attach(activity: Activity, parent: ViewGroup) {
    host = parent
    this.activity = activity
    try {
      scoreCap = DisplayCapture(activity, scoreView, "score", PX_W, PX_H, ::onDrawn)
      layerCap = DisplayCapture(activity, layerView, "layers", outW, outH, ::onDrawn)
    } catch (_: Exception) {
      useDraw()
    }
  }

  /** The old way: both views behind the camera surface, drawn with draw(Canvas). */
  private fun useDraw() {
    scoreCap?.release()
    layerCap?.release()
    scoreCap = null
    layerCap = null
    val parent = host ?: return
    views.forEachIndexed { i, v ->
      (v.parent as? ViewGroup)?.removeView(v)
      v.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
      parent.addView(v, i, layoutParams(v))
    }
    shown = null
    applyBox() // drawn the old way the page has to hold still (CALM_CSS)
  }

  /** Takes the newest pictures from the virtual displays; false when it had to fall back to drawing. */
  private fun pullDisplays(): Boolean {
    fresh = false
    val sc = scoreCap ?: return false
    val lc = layerCap ?: return false
    // both every time: a waiting picture would hold up the display
    val newScore = sc.pull()
    val newLayers = lc.pull()
    if (newScore) unmeasured = true
    fresh = (newScore && scoreVisible) || (newLayers && layersVisible)
    for ((cap, i) in listOf(sc to 0, lc to 1)) {
      if (capChecked[i] || cap.frame == null) continue
      capChecked[i] = true
      // A phone that paints the display solid instead of see-through would hide the camera.
      if (cap.opaqueCorners(if (i == 1) outW else PX_W)) {
        useDraw()
        return false
      }
    }
    if (sc.silent(SILENT_MS) || lc.silent(SILENT_MS)) {
      useDraw()
      return false
    }
    return true
  }

  /** A page drew something new since the last capture. */
  private var fresh = false
  /** The scoreboard drew something new since it was last measured, or its strip has not held still yet. */
  private var unmeasured = true

  /**
   * Runs at least four times a second for a whole match, so it must cost nothing while the score stands still:
   * the picture is only put together again when a page really drew something new (heat and battery).
   */
  private fun capture() {
    if (!visible()) return
    val onDisplay = pullDisplays()
    if (onDisplay && scoreVisible && scoreReady && probeDue()) {
      if (unmeasured) scoreCap?.frame?.let { measureScore(it) }
      ensureBox()
    }
    if (onDisplay && !fresh && shown != null) return
    val bmp = buffers[next]
    bmp.eraseColor(Color.TRANSPARENT)
    val canvas = Canvas(bmp)
    if (scoreVisible && scoreReady) {
      // The page places and sizes itself (applyBox), so it is drawn 1:1, and only once per capture:
      // a second, scaled draw (the old strip finder) made the strip jump up and down.
      val drew = if (portrait) {
        drawPageUpright(canvas, onDisplay)
      } else if (onDisplay) {
        scoreCap?.frame?.let { canvas.drawBitmap(it, 0f, 0f, null) } != null
      } else {
        scoreView.width > 0 && runCatching { scoreView.draw(canvas) }.isSuccess
      }
      if (drew && !onDisplay && probeDue()) {
        // landscape: the bitmap holds only the scoreboard so far; upright: look at the page itself
        (if (portrait) page else bmp)?.let { measureScore(it) }
        ensureBox()
      }
    }
    if (layersVisible && layerPageReady) {
      if (onDisplay) {
        layerCap?.frame?.let { canvas.drawBitmap(it, 0f, 0f, null) }
      } else if (layerView.width > 0) {
        runCatching { layerView.draw(canvas) }
      }
    }
    val prev = shown
    if (prev != null && bmp.sameAs(prev)) return // nothing changed, skip the GPU upload
    filter.setImage(bmp)
    shown = bmp
    next = (next + 1) % buffers.size // draw into another buffer next time; the GL thread may still read this one
  }

  private fun probeDue(): Boolean {
    val now = SystemClock.uptimeMillis()
    if (now < probeAt) return false
    probeAt = now + PROBE_MS
    return true
  }

  /** Upright video: the untouched page, as last drawn. */
  private fun uprightPage(onDisplay: Boolean): Bitmap? = if (onDisplay) scoreCap?.frame else page

  /** Upright video: the 16:9 page goes across the picture's width (times the box's scale), as a picture. */
  private fun drawPageUpright(canvas: Canvas, onDisplay: Boolean): Boolean {
    if (!onDisplay) {
      if (scoreView.width <= 0) return false
      val p = page ?: Bitmap.createBitmap(PX_W, PX_H, Bitmap.Config.ARGB_8888).also { page = it }
      p.eraseColor(Color.TRANSPARENT)
      if (runCatching { scoreView.draw(Canvas(p)) }.isFailure) return false
    }
    val p = uprightPage(onDisplay) ?: return false
    val left = box.x / 100f * outW
    val top = box.y / 100f * outH
    val w = outW * box.scale
    canvas.drawBitmap(p, Rect(0, 0, PX_W, PX_H), RectF(left, top, left + w, top + w * PX_H / PX_W), smooth)
    return true
  }

  /** The box the page itself is told to use; in upright video it stays put and [drawPageUpright] places it. */
  private fun pageBox() = if (portrait) Box(0f, 0f, 1f) else box

  /**
   * Places and sizes the scoreboard inside its own page with a CSS transform on <html>. Chrome then
   * draws the strip at its real size, sharp even when enlarged; drawing the WebView through a
   * scaled Canvas instead blurs it and, past 100% on the phone, drew nothing at all.
   */
  private fun applyBox() {
    if (!scoreReady) return
    val b = pageBox()
    scoreView.evaluateJavascript(boxScript(boxCss(b))) {
      appliedBox = b
      unmeasured = true
      lastProbe = null // measure again once the strip holds still in its new place
      shown = null
    }
  }

  private fun boxCss(b: Box): String {
    val f = { v: Float -> String.format(Locale.US, "%.4f", v) }
    return "html{transform-origin:0 0!important;" +
      "transform:translate(${f(b.x)}vw,${f(b.y)}vh) scale(${f(b.scale)})!important;overflow:hidden!important}" +
      (if (scoreCap == null) CALM_CSS else "")
  }

  /** Puts the box style in (back) only when it is missing or different; answers "1" when it did. */
  private fun boxScript(css: String) = "(()=>{let s=document.getElementById('__nxlBox');" +
    "if(!s){s=document.createElement('style');s.id='__nxlBox';" +
    "(document.head||document.documentElement).appendChild(s)}" +
    "if(s.textContent==='$css')return '0';s.textContent='$css';return '1'})()"

  /**
   * Checks now and then that the page still has our box style (a page may rebuild its head), so
   * the strip never drops back to its designed place for a moment.
   */
  private fun ensureBox() {
    val b = appliedBox ?: return
    if (b != pageBox()) return // applyBox is already on its way
    scoreView.evaluateJavascript(boxScript(boxCss(b))) { r ->
      if (r?.contains("1") == true) {
        lastProbe = null
        unmeasured = true
        shown = null
      }
    }
  }

  /**
   * Finds the strip's box in the scoreboard drawing just made for the video (every couple of
   * seconds), looking at every other pixel.
   */
  private fun measureScore(bmp: Bitmap) {
    val b = appliedBox ?: return
    var minX = PX_W
    var minY = PX_H
    var maxX = -1
    var maxY = -1
    for (y in 0 until PX_H step PROBE_STEP) {
      bmp.getPixels(probeRow, 0, PX_W, 0, y, PX_W, 1)
      for (x in 0 until PX_W step PROBE_STEP) {
        if ((probeRow[x] ushr 24) > 24) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }
    // A strip pushed partly off the picture gives its visible part: still the right thing to grab.
    // Measured on the picture; turn it back into the strip's place inside the page.
    val found = if (maxX < 0) null else floatArrayOf(
      (minX.toFloat() / PX_W - b.x / 100f) / b.scale,
      (minY.toFloat() / PX_H - b.y / 100f) / b.scale,
      (maxX - minX + PROBE_STEP).coerceAtMost(PX_W - minX).toFloat() / PX_W / b.scale,
      (maxY - minY + PROBE_STEP).coerceAtMost(PX_H - minY).toFloat() / PX_H / b.scale,
    )
    // Report only a box seen twice in a row, so a strip still sliding in isn't taken as its place.
    val steady = same(found, lastProbe)
    lastProbe = found
    unmeasured = !steady
    if (steady && !same(found, scoreBounds)) {
      scoreBounds = found
      reportStatus()
    }
  }

  private fun same(a: FloatArray?, b: FloatArray?): Boolean =
    if (a == null || b == null) a == null && b == null
    else a.indices.all { kotlin.math.abs(a[it] - b[it]) <= 0.004f }

  fun pause() {
    running = false
    main.removeCallbacks(tick)
    views.forEach { it.onPause() }
  }

  fun resume() {
    running = true
    views.forEach { it.onResume() }
    if (visible()) {
      main.removeCallbacks(tick)
      main.post(tick)
    }
  }

  fun release() {
    running = false
    main.removeCallbacks(tick)
    main.removeCallbacks(reloadScore)
    main.removeCallbacks(reloadLayers)
    scoreCap?.release()
    layerCap?.release()
    scoreCap = null
    layerCap = null
    views.forEach { it.destroy() }
  }

  private companion object {
    const val PX_W = 1440
    const val PX_H = 810
    const val CAPTURE_INTERVAL_MS = 250L
    /** The old way draws both pages in software every time, so less often. */
    const val DRAW_INTERVAL_MS = 500L
    const val MAX_SCALE = 3f
    const val PROBE_STEP = 2
    /** No picture at all from a virtual display after this long: use the old drawing instead. */
    const val SILENT_MS = 8_000L
    const val PROBE_MS = 2_000L
    /** While something moves: 25 pictures a second. */
    const val FRAME_MS = 40L
    /** Nothing new for this long: the movement is over. */
    const val QUIET_MS = 700L
    /** The longest movement followed at full speed. */
    const val BURST_MS = 15_000L
    const val RELOAD_DELAY_MS = 10_000L
    const val EMPTY_LAYERS = """{"scoreboard":{"url":"","visible":false},"items":[]}"""
    val COMPOSITOR_URL = BuildConfig.WEB_URL + "compositor.html"

    /**
     * Only for a phone where the page has to be drawn the old way (no virtual display):
     * no animations, transitions or other GPU layers in the scoreboard page. On the owner's phone a
     * WebView that is never on screen draws such layers squashed: each time the strip's status line
     * slid in (every few seconds) the whole strip was drawn squashed at the bottom for a moment.
     * Values still change, only without the slide. On a virtual display the page is drawn like any page
     * on screen and keeps its animations.
     */
    const val CALM_CSS = "*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;" +
      "transition-duration:0s!important;transition-delay:0s!important;will-change:auto!important;" +
      "backdrop-filter:none!important;-webkit-backdrop-filter:none!important}"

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
