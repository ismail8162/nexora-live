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
import com.pedro.library.view.GlStreamInterface

/**
 * Renders the scoreboard overlay page in its own WebView (NO JavaScript bridge here) and mixes it
 * into the video, so it shows both on the phone preview and in the Facebook stream.
 *
 * The page is laid out at 1920x1080 CSS px (same as OBS browser sources) and drawn into a
 * 1440x810 bitmap a few times a second; the bitmap is uploaded to the GL pipeline only when it changed.
 *
 * The WebView sits behind the camera SurfaceView, so it is "visible" to Android (keeps rendering)
 * but hidden from the user, who sees the mixed picture instead.
 */
@SuppressLint("SetJavaScriptEnabled")
class OverlayRenderer(
  context: Context,
  private val gl: GlStreamInterface,
  private val onStatus: (String) -> Unit,
) {
  val webView = WebView(context)
  private val filter = ImageFilterRender()
  private val buffers = Array(2) { Bitmap.createBitmap(PX_W, PX_H, Bitmap.Config.ARGB_8888) }
  private val empty = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
  private var next = 0
  private var shown: Bitmap? = null
  private var url = ""
  private var visible = false
  private var filterAdded = false
  private val main = Handler(Looper.getMainLooper())
  private val tick = object : Runnable {
    override fun run() {
      capture()
      main.postDelayed(this, CAPTURE_INTERVAL_MS)
    }
  }

  init {
    webView.setBackgroundColor(Color.TRANSPARENT)
    // Software layer so draw(Canvas) can paint the page into our own bitmap.
    webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null)
    webView.isFocusable = false
    webView.isClickable = false
    webView.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    with(webView.settings) {
      javaScriptEnabled = true
      domStorageEnabled = true
      setSupportZoom(false)
      builtInZoomControls = false
      mediaPlaybackRequiresUserGesture = true
      allowFileAccess = false
      allowContentAccess = false
    }
    // 1440 px wide at 75% = 1920 CSS px, the size overlay pages are designed for.
    webView.setInitialScale(SCALE_PERCENT)
    webView.webViewClient = object : WebViewClient() {
      override fun onPageFinished(view: WebView, loadedUrl: String) {
        if (url.isNotBlank()) onStatus("ok")
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) onStatus("error")
      }
    }
  }

  fun layoutParams() = FrameLayout.LayoutParams(PX_W, PX_H)

  /** Call after the GL pipeline (preview) has started; safe to call again after restarts. */
  fun attachToStream() {
    if (!filterAdded) {
      gl.addFilter(filter)
      filterAdded = true
    }
    filter.setScale(100f, 100f)
    filter.setPosition(0f, 0f)
    shown = null // force a fresh upload
    if (!visible) filter.setImage(empty)
  }

  fun set(newUrl: String, show: Boolean) {
    val clean = newUrl.trim()
    if (clean != url) {
      url = clean
      shown = null
      if (clean.isEmpty()) {
        webView.loadUrl("about:blank")
        onStatus("none")
      } else {
        onStatus("loading")
        webView.loadUrl(clean)
      }
    }
    val wasVisible = visible
    visible = show && url.isNotEmpty()
    if (visible && !wasVisible) {
      shown = null
      main.removeCallbacks(tick)
      main.post(tick)
    } else if (!visible && wasVisible) {
      main.removeCallbacks(tick)
      filter.setImage(empty)
      shown = null
    }
  }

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

  fun pause() = main.removeCallbacks(tick)

  fun resume() {
    if (visible) {
      main.removeCallbacks(tick)
      main.post(tick)
    }
  }

  fun release() {
    main.removeCallbacks(tick)
    webView.destroy()
  }

  private companion object {
    const val PX_W = 1440
    const val PX_H = 810
    const val SCALE_PERCENT = 75
    const val CAPTURE_INTERVAL_MS = 250L
  }
}
