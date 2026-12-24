package com.nexora.live

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject

/**
 * Score buttons on the camera screen, for one phone that films and scores. Only when the user chose
 * "On this phone": NEXORA Scoreboard's scorer page (/score/{token}?pad=1) in a see-through window of its
 * own, on top of the web app. It is on the phone's screen only, never in the video.
 *
 * The page is not given [WebBridge] (nothing about the stream, the key or Facebook). It gets two calls:
 * how high its window must be, and "hide me".
 */
class ScorePad(
  private val activity: Activity,
  private val root: FrameLayout,
  private val onHidden: () -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private var web: WebView? = null
  private var url = ""
  private var left = 0
  private var right = 0
  private var bottom = 0
  /** Height of the bar in px; 0 = the whole screen while a choice (wicket, bowler…) is open. */
  private var height = 0
  private val reload = Runnable { web?.loadUrl(url) }

  /** {url, visible, left, right, bottom} from the web app, sizes in CSS px (= dp); "" takes the buttons away. */
  fun set(json: String) {
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return release()
    val wanted = o.optString("url")
    if (!allowed(wanted)) return release()
    left = px(o.optInt("left"))
    right = px(o.optInt("right"))
    bottom = px(o.optInt("bottom"))
    val v = web ?: create().also { web = it }
    if (wanted != url) {
      url = wanted
      height = px(BAR_DP)
      v.loadUrl(url)
    }
    v.visibility = if (o.optBoolean("visible")) View.VISIBLE else View.GONE
    place()
  }

  fun resume() = web?.onResume()
  fun pause() = web?.onPause()

  fun release() {
    main.removeCallbacks(reload)
    web?.let {
      it.removeJavascriptInterface(JS_NAME)
      root.removeView(it)
      it.destroy()
    }
    web = null
    url = ""
  }

  private fun px(dp: Int) = (dp.coerceIn(0, 2000) * activity.resources.displayMetrics.density).toInt()

  /**
   * Between the web app's left and right buttons, along the bottom (upright: above the buttons), so LIVE and
   * Stop stay in reach. A choice (wicket, bowler…) gets the whole height.
   */
  private fun place() {
    val v = web ?: return
    val full = height <= 0 || height >= root.height
    v.layoutParams = FrameLayout.LayoutParams(
      FrameLayout.LayoutParams.MATCH_PARENT,
      if (full) FrameLayout.LayoutParams.MATCH_PARENT else height,
      Gravity.BOTTOM,
    ).apply {
      leftMargin = left
      rightMargin = right
      bottomMargin = if (full) 0 else bottom
    }
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun create() = WebView(activity).apply {
    setBackgroundColor(Color.TRANSPARENT)
    with(settings) {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      setSupportZoom(false)
      setSupportMultipleWindows(false)
    }
    addJavascriptInterface(Shell(), JS_NAME)
    webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (!request.isForMainFrame || allowed(request.url.toString())) return false
        // the public live page and any other link open in the phone's browser
        runCatching { activity.startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
        return true
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        // no internet when it opened: try again until it is there
        view.loadDataWithBaseURL(null, WAITING, "text/html", "utf-8", null)
        main.removeCallbacks(reload)
        main.postDelayed(reload, 5_000)
      }
    }
    root.addView(this)
  }

  private inner class Shell {
    @JavascriptInterface
    fun size(dp: Int) {
      main.post {
        if (web == null) return@post
        height = if (dp <= 0) 0 else px(dp)
        place()
      }
    }

    @JavascriptInterface
    fun close() {
      main.post {
        web?.visibility = View.GONE
        onHidden()
      }
    }
  }

  companion object {
    /** The two addresses of NEXORA Scoreboard. Must match link.ts. */
    val HOSTS = setOf("nexora-scoreboard.web.app", "nexoracricket.com", "www.nexoracricket.com")
    private const val JS_NAME = "NexoraPad"
    private const val BAR_DP = 104
    private const val WAITING = "<body style=\"margin:0;font:600 14px sans-serif;color:#fff;background:transparent\">" +
      "<div style=\"position:fixed;left:4px;right:4px;bottom:4px;padding:18px;border-radius:16px;background:rgba(0,0,0,.7)\">" +
      "Score buttons are waiting for internet…</div></body>"

    /** Only the scorer page of NEXORA Scoreboard. */
    private fun allowed(url: String): Boolean {
      val u = runCatching { Uri.parse(url) }.getOrNull() ?: return false
      return url.length <= 500 && u.scheme == "https" && u.host in HOSTS && u.port == -1 &&
        u.path.orEmpty().startsWith("/score/")
    }
  }
}
