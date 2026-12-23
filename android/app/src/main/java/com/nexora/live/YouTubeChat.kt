package com.nexora.live

import android.annotation.SuppressLint
import android.app.Activity
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * The user's YouTube live chat, for the chat box on the video. No login and no key: YouTube's own public
 * pop-out chat page is opened in a small window hidden behind the camera picture, and its newest messages are
 * read from it. The page gets no bridge into the app, and may only move within youtube.com.
 *
 * From a channel (@name) the live video is looked up first; it is only there once the stream has started.
 */
class YouTubeChat(
  private val activity: Activity,
  private val root: FrameLayout,
  private val onChange: () -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val net = Executors.newSingleThreadExecutor()
  private var source = ""
  /** Goes up with every change of [source], so an answer that comes late is dropped. */
  private var round = 0
  private var web: WebView? = null
  private var status = "off"
  private var messages = "[]"
  private var notReady = 0

  private val find = Runnable { lookUp() }
  private val read = object : Runnable {
    override fun run() {
      val v = web ?: return
      v.evaluateJavascript(READ_SCRIPT) { take(it) }
      main.postDelayed(this, READ_MS)
    }
  }

  /** "@name", https://www.youtube.com/channel/UC… or https://www.youtube.com/watch?v=…; anything else stops the chat. */
  fun set(wanted: String) {
    val next = wanted.trim().takeIf { SOURCE.matches(it) }.orEmpty()
    if (next == source) return
    stop()
    source = next
    if (next.isEmpty()) return onChange()
    status = "finding"
    onChange()
    lookUp()
  }

  fun toJson(): JSONObject = JSONObject().put("status", status).put("messages", JSONArray(messages))

  fun pause() = web?.onPause()
  fun resume() = web?.onResume()

  fun release() {
    stop()
    net.shutdownNow()
  }

  private fun stop() {
    round++
    main.removeCallbacks(find)
    main.removeCallbacks(read)
    web?.let {
      root.removeView(it)
      it.destroy()
    }
    web = null
    source = ""
    status = "off"
    messages = "[]"
    notReady = 0
  }

  private fun lookUp() {
    VIDEO.find(source)?.let { return open(it.groupValues[1]) }
    val mine = round
    val page = if (source.startsWith("@")) "https://www.youtube.com/${Uri.encode(source, "@")}/live" else "$source/live"
    net.execute {
      val id = runCatching { liveVideo(page) }
      main.post {
        if (mine != round) return@post
        val video = id.getOrNull()
        if (video != null) return@post open(video)
        show(if (id.isFailure) "error" else "finding", "[]")
        main.postDelayed(find, FIND_MS)
      }
    }
  }

  /** The video a channel is live with now, or null when it is not live (yet). */
  private fun liveVideo(page: String): String? {
    val c = URL(page).openConnection() as HttpURLConnection
    try {
      c.connectTimeout = 10_000
      c.readTimeout = 15_000
      c.setRequestProperty("User-Agent", DESKTOP)
      c.setRequestProperty("Accept-Language", "en")
      if (c.responseCode != 200) error("HTTP ${c.responseCode}")
      val html = c.inputStream.bufferedReader().use { it.readText() }
      if (!html.contains("\"isLiveNow\":true")) return null
      return CANONICAL.find(html)?.groupValues?.get(1)
    } finally {
      c.disconnect()
    }
  }

  private fun open(video: String) {
    val v = web ?: create().also { web = it }
    notReady = 0
    show("waiting", "[]")
    v.loadUrl("https://www.youtube.com/live_chat?is_popout=1&v=$video")
    main.removeCallbacks(read)
    main.postDelayed(read, READ_MS)
  }

  private fun take(answer: String?) {
    // the script answers with JSON text, which arrives quoted
    val o = runCatching { JSONObject(JSONTokener(answer ?: "").nextValue() as String) }.getOrNull()
    if (o?.optBoolean("ready") != true) {
      // no chat on the page: not live yet, chat switched off, or no internet. Look again after a while.
      if (++notReady * READ_MS < FIND_MS) return
      notReady = 0
      show("error", messages)
      main.removeCallbacks(read)
      main.removeCallbacks(find)
      main.post(find)
      return
    }
    notReady = 0
    val list = o.optJSONArray("messages") ?: JSONArray()
    show(if (list.length() > 0) "on" else "waiting", list.toString())
  }

  private fun show(newStatus: String, list: String) {
    if (status == newStatus && messages == list) return
    status = newStatus
    messages = list
    onChange()
  }

  @SuppressLint("SetJavaScriptEnabled")
  private fun create() = WebView(activity).apply {
    isFocusable = false
    isClickable = false
    importantForAccessibility = android.view.View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    with(settings) {
      javaScriptEnabled = true
      domStorageEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      blockNetworkImage = true // only the words are needed
      mediaPlaybackRequiresUserGesture = true
      userAgentString = DESKTOP
    }
    webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        val host = request.url.host.orEmpty()
        return request.isForMainFrame && !(request.url.scheme == "https" && (host == "youtube.com" || host.endsWith(".youtube.com")))
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) show("error", messages)
      }
    }
    // first child: behind the camera picture, so it runs as a visible page but nobody sees it
    root.addView(this, 0, FrameLayout.LayoutParams(480, 640))
  }

  private companion object {
    const val READ_MS = 4_000L
    const val FIND_MS = 20_000L
    const val DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
    /** Must match youtubeSource() in web/src/lib/link.ts. */
    val SOURCE = Regex("""@[\p{L}\p{N}._·-]{3,60}|https://www\.youtube\.com/(?:channel/UC[\w-]{22}|watch\?v=[\w-]{11})""")
    val VIDEO = Regex("""watch\?v=([\w-]{11})$""")
    val CANONICAL = Regex("""<link rel="canonical" href="https://www\.youtube\.com/watch\?v=([\w-]{11})"""")

    /** The newest messages, newest first: words and normal emojis; YouTube's own picture emojis are left out. */
    const val READ_SCRIPT = """(()=>{
  if(!document.getElementById('nxlCalm')){
    // nobody sees this page: no smooth scrolling or fading, it would only keep the phone busy
    const s=document.createElement('style');s.id='nxlCalm';
    s.textContent='*,*::before,*::after{animation:none!important;transition:none!important}';
    document.head.appendChild(s);
  }
  const all=document.querySelectorAll('yt-live-chat-text-message-renderer,yt-live-chat-paid-message-renderer');
  const out=[];
  for(let i=all.length-1;i>=0&&out.length<6;i--){
    const e=all[i],m=e.querySelector('#message');
    if(!m||!e.id||e.hasAttribute('is-deleted'))continue;
    let t='';
    const w=document.createTreeWalker(m,5);
    while(w.nextNode()){
      const n=w.currentNode;
      if(n.nodeType===3)t+=n.data;
      else if(n.tagName==='IMG'&&/[^\x00-\x7f]/.test(n.alt||''))t+=n.alt;
    }
    t=t.replace(/\s+/g,' ').trim();
    const a=((e.querySelector('#author-name')||{}).textContent||'').trim().replace(/^@/,'');
    if(t)out.push({id:e.id.slice(0,120),name:a.slice(0,60),message:t.slice(0,200)});
  }
  return JSON.stringify({ready:!!document.querySelector('yt-live-chat-renderer'),messages:out});
})()"""
  }
}
