package com.nexora.live

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

/**
 * Thin shell: camera preview (SurfaceView) at the back, the NEXORA Live web app in a transparent
 * WebView on top. Everything the user touches is the web app; this class only does what a
 * browser can't: camera, mic, overlay mixing and RTMPS.
 */
class MainActivity : Activity(), WebBridge.Host {

  private lateinit var keys: SecureKeyStore
  private lateinit var controller: StreamController
  private lateinit var overlay: OverlayRenderer
  private lateinit var preview: SurfaceView
  private lateinit var ui: WebView
  private lateinit var pad: ScorePad
  private lateinit var ytChat: YouTubeChat

  private val main = Handler(Looper.getMainLooper())
  @Volatile private var trusted = false
  @Volatile private var overlayStatus = "none"
  private var surfaceReady = false
  private lateinit var updater: AppUpdater
  private lateinit var controls: CameraControls
  private lateinit var effects: VideoEffects
  private lateinit var recorder: Recorder
  private lateinit var music: MusicLibrary
  private lateinit var facebook: FacebookConnect
  private var projection: MediaProjection? = null
  /** Between the user's "Start now" for screen cast and the screen actually being used. */
  private var screenStarting = false
  private var serviceScreen = false
  private val screenOn get() = controller.videoSourceName == "screen"
  /** Last quality the web app asked for (the phone may be using a fallback). */
  private var requestedQuality: VideoQuality? = null
  /** "auto" (turn the phone), "landscape" or "portrait". */
  private var shape = "auto"
  /** A shape this phone could not do; not tried again. */
  private var badShape: Boolean? = null
  private var fileCallback: ValueCallback<Array<Uri>>? = null
  private var serviceOn = false
  private val reapplyCamera = object : Runnable {
    private var tries = 0
    override fun run() {
      if (controls.reapply() || ++tries >= 10) {
        tries = 0
        pushState()
      } else {
        main.postDelayed(this, 300) // camera opens asynchronously
      }
    }
  }

  // ---------------------------------------------------------------- lifecycle

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    keepScreenOn()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
    }
    // a 90 or 120 Hz screen only costs battery here: the video has 30 pictures a second
    window.attributes = window.attributes.apply { preferredRefreshRate = 60f }
    WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
    shape = getSharedPreferences(PREFS, MODE_PRIVATE).getString("shape", "auto") ?: "auto"
    lockTurning()

    keys = SecureKeyStore(this)
    updater = AppUpdater(this, ::pushToast)
    controller = StreamController(this, onChange = ::pushState, onToast = ::pushToast)
    overlay = OverlayRenderer(this) { status ->
      overlayStatus = status
      pushState()
    }
    effects = VideoEffects(controller.stream.getGlInterface(), overlay)
    controls = CameraControls(this, controller.stream)
    recorder = Recorder(this, controller.stream, { controller.quality.run { "${height}p$fps" } }, onChange = ::pushState, onToast = ::pushToast)
    music = MusicLibrary(this)
    facebook = FacebookConnect(this, onChange = ::pushState, onToast = ::pushToast)
    controller.music.volume = music.volume / 100f
    controller.music.loop = music.loop

    val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
    // Order matters: overlay page first (hidden behind the camera surface), then camera, then UI.
    overlay.setPortrait(screenPortrait())
    overlay.attach(this, root)
    preview = SurfaceView(this)
    preview.addOnLayoutChangeListener { _, l, t, r, b, _, _, _, _ -> sizePreview(r - l, b - t) }
    root.addView(preview, matchParent())
    ui = createUiWebView()
    root.addView(ui, matchParent())
    pad = ScorePad(this, root) { sendEvent(JSONObject().put("type", "pad").put("open", false)) }
    ytChat = YouTubeChat(this, root, ::pushState)
    setContentView(root)
    hideSystemBars()

    preview.holder.addCallback(object : SurfaceHolder.Callback {
      override fun surfaceCreated(holder: SurfaceHolder) {
        surfaceReady = true
        startPreviewIfReady()
      }

      override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
        controller.setPreviewSize(width, height)
      }

      override fun surfaceDestroyed(holder: SurfaceHolder) {
        surfaceReady = false
        // A screen cast that is not live or recording ends when the app is left
        // (Android lets one screen-capture permission start only once).
        if (screenOn && !busy()) stopScreenCast()
        controller.stopPreview()
      }
    })

    val wanted = mutableListOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) wanted += Manifest.permission.POST_NOTIFICATIONS
    if (hasAvPermissions()) onPermissionsReady() else requestPermissions(wanted.toTypedArray(), REQ_PERMS)

    ui.loadUrl(startUrl(intent))
  }

  /**
   * "Go Live" in NEXORA Scoreboard: nexoralive://go?overlay=…&title=… (only a Scoreboard overlay is taken).
   * &score=… is the match's scorer link, sent only when the user scores on this phone too.
   */
  private fun goLink(i: Intent?): GoLink? {
    val d = i?.data ?: return null
    if (d.scheme != "nexoralive" || d.host != "go") return null
    val overlay = d.getQueryParameter("overlay") ?: return null
    if (ScorePad.HOSTS.none { overlay.startsWith("https://$it/overlay/") } || overlay.length > 2000) return null
    val score = d.getQueryParameter("score").orEmpty()
    val okScore = ScorePad.HOSTS.any { score.startsWith("https://$it/score/") } && score.length <= 500
    return GoLink(overlay, (d.getQueryParameter("title") ?: "").take(250), if (okScore) score else "")
  }

  private class GoLink(val overlay: String, val title: String, val score: String)

  private fun startUrl(i: Intent?): String {
    val link = goLink(i) ?: return BuildConfig.WEB_URL
    return Uri.parse(BuildConfig.WEB_URL).buildUpon()
      .appendQueryParameter("overlay", link.overlay)
      .appendQueryParameter("title", link.title)
      .apply { if (link.score.isNotEmpty()) appendQueryParameter("score", link.score) }
      .build().toString()
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    // already open (maybe live): hand the overlay to the page instead of reloading it
    goLink(intent)?.let { sendEvent(JSONObject().put("type", "link").put("overlay", it.overlay).put("title", it.title).put("score", it.score)) }
  }

  override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    if (requestCode == REQ_STORAGE) {
      if (grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED) startRecording()
      else pushToast("Storage permission is needed to save recordings on this phone.", true)
      return
    }
    if (requestCode != REQ_PERMS) return
    if (hasAvPermissions()) onPermissionsReady()
    else pushToast("NEXORA Live needs camera and microphone permission. Allow it in phone Settings > Apps.", true)
  }

  override fun onResume() {
    super.onResume()
    keepScreenOn()
    hideSystemBars()
    ui.onResume()
    pad.resume()
    ytChat.resume()
    overlay.resume()
  }

  override fun onPause() {
    scanWaiting = false
    // While live or recording, keep the overlay page running so the video keeps its scoreboard.
    if (!busy()) {
      overlay.pause()
      ytChat.pause()
    }
    ui.onPause()
    pad.pause()
    super.onPause()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (hasFocus) hideSystemBars()
  }

  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    if (busy()) {
      pushToast("Stop the live stream and recording before leaving.", false)
      return
    }
    @Suppress("DEPRECATION")
    super.onBackPressed()
  }

  @Deprecated("Deprecated in Java")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
    @Suppress("DEPRECATION")
    super.onActivityResult(requestCode, resultCode, data)
    if (facebook.onActivityResult(requestCode, resultCode, data)) return
    when (requestCode) {
      REQ_FILE -> {
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        fileCallback = null
      }
      REQ_SCREEN -> onScreenConsent(resultCode, data)
      REQ_MUSIC -> onMusicPicked(resultCode, data)
    }
  }

  override fun onDestroy() {
    main.removeCallbacks(reapplyCamera)
    projection?.let { p ->
      projection = null
      runCatching { p.stop() }
    }
    recorder.release()
    facebook.release()
    if (serviceOn) LiveService.stop(this)
    updater.release()
    controller.release()
    overlay.release()
    pad.release()
    ytChat.release()
    main.removeCallbacks(letSleep)
    changing = false
    ui.removeJavascriptInterface(JS_NAME)
    ui.destroy()
    super.onDestroy()
  }

  // ---------------------------------------------------------------- upright or landscape

  private fun screenPortrait() = resources.configuration.orientation == Configuration.ORIENTATION_PORTRAIT

  /** The shape of a running video cannot change, so the screen stays as it is while live, recording or casting. */
  private fun shapeFixed() = busy() || screenOn || screenStarting || controller.status == "connecting" ||
    controller.status == "reconnecting" || facebook.starting || controller.videoSourceName == "replay"

  private fun lockTurning() {
    val fixed = ::facebook.isInitialized && shapeFixed()
    val wanted = when {
      fixed -> ActivityInfo.SCREEN_ORIENTATION_LOCKED
      shape == "landscape" -> ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
      shape == "portrait" -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
      else -> ActivityInfo.SCREEN_ORIENTATION_SENSOR
    }
    if (requestedOrientation != wanted) requestedOrientation = wanted
  }

  /** Makes the video the shape of the screen: camera, encoder and overlays are set up again. */
  private fun syncShape() {
    if (!::ytChat.isInitialized || shapeFixed()) return
    val p = screenPortrait()
    if (controller.portrait == p || p == badShape || !controller.prepared) return
    if (controller.prepare(requestedQuality ?: controller.quality, p) == null) {
      badShape = p
      pushToast("This phone could not turn the video.", true)
      controller.prepare(VideoQuality.SAFE, !p)
    }
    startPreviewIfReady()
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    hideSystemBars()
    main.post { syncShape() }
  }

  override fun setVideoShape(shape: String) {
    if (shape !in setOf("auto", "landscape", "portrait") || shape == this.shape) return
    this.shape = shape
    getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString("shape", shape).apply()
    lockTurning()
  }

  override fun setYouTubeChat(source: String) = ytChat.set(source)

  // ---------------------------------------------------------------- setup helpers

  private fun onPermissionsReady() {
    if (!controller.prepared) {
      val wanted = VideoQuality.load(this)
      requestedQuality = wanted
      if (controller.prepare(wanted, screenPortrait()) == null) {
        pushToast("This phone could not set up the camera or microphone.", true)
        return
      }
    }
    startPreviewIfReady()
  }

  /**
   * The camera picture on the screen is drawn no finer than 720 lines (as the video itself) and enlarged by the
   * screen for free: drawing it at the screen's full size is more than double the work, all match long.
   */
  private fun sizePreview(w: Int, h: Int) {
    val short = minOf(w, h)
    if (short <= PREVIEW_LINES) return
    preview.holder.setFixedSize(w * PREVIEW_LINES / short, h * PREVIEW_LINES / short)
  }

  // ---- the screen stays on while live or recording, and for a while after the last touch

  private val letSleep = Runnable {
    if (shapeFixed()) keepScreenOn() else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  private fun keepScreenOn() {
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    main.removeCallbacks(letSleep)
    main.postDelayed(letSleep, IDLE_SCREEN_MS)
  }

  override fun onUserInteraction() {
    super.onUserInteraction()
    keepScreenOn()
  }

  private fun startPreviewIfReady() {
    if (!surfaceReady || !controller.prepared) return
    if (runCatching { controller.startPreview(preview) }.isFailure) {
      if (screenOn) {
        stopScreenCast()
        runCatching { controller.startPreview(preview) }
      }
    }
    preview.holder.surfaceFrame.let { controller.setPreviewSize(it.width(), it.height()) }
    if (::overlay.isInitialized) {
      overlay.setPortrait(controller.portrait)
      // how tall the scoreboard page comes out in the video: all of it, or 9/16 of an upright video's width
      val short = controller.quality.height
      overlay.setOutputHeight(if (controller.portrait) short * 9 / 16 else short)
    }
    effects.rebuild()
    scheduleCameraReapply()
  }

  private fun scheduleCameraReapply() {
    controls.facingBack = controller.camera == "back"
    main.removeCallbacks(reapplyCamera)
    main.postDelayed(reapplyCamera, 500)
  }

  /** The quality is being changed while live or recording (a few seconds). */
  private var changing = false

  private fun busy() = controller.stream.isStreaming || recorder.recording || changing

  /**
   * Foreground service while live, recording or casting the screen, so it keeps going with the
   * screen off. Restarted with the right type when the screen cast starts or ends.
   */
  private fun syncService() {
    val wantScreen = screenOn || screenStarting
    val need = busy() || wantScreen
    if (need && (!serviceOn || serviceScreen != wantScreen)) {
      val text = when {
        controller.stream.isStreaming -> "You are live"
        recorder.recording -> "Recording"
        else -> "Sharing your screen"
      }
      runCatching { LiveService.start(this, text, wantScreen) }
      serviceOn = true
      serviceScreen = wantScreen
    } else if (!need && serviceOn) {
      LiveService.stop(this)
      serviceOn = false
      serviceScreen = false
    }
  }

  // ---------------------------------------------------------------- screen cast

  private fun onScreenConsent(resultCode: Int, data: Intent?) {
    if (resultCode != RESULT_OK || data == null) {
      pushToast("Screen cast was not started.", false)
      return
    }
    // Android 10+ needs a running screen-capture service before the permission can be used.
    screenStarting = true
    syncService()
    waitForProjectionService(resultCode, data, 0)
  }

  private fun waitForProjectionService(resultCode: Int, data: Intent, tries: Int) {
    when {
      LiveService.projectionReady -> beginScreenCast(resultCode, data)
      tries < 30 -> main.postDelayed({ waitForProjectionService(resultCode, data, tries + 1) }, 100)
      else -> failScreenCast()
    }
  }

  private fun beginScreenCast(resultCode: Int, data: Intent) {
    val p = runCatching {
      getSystemService(MediaProjectionManager::class.java).getMediaProjection(resultCode, data)
    }.getOrNull() ?: return failScreenCast()
    projection = p
    screenStarting = false
    if (!controller.useScreen(p) { stopScreenCast() }) {
      projection = null
      runCatching { p.stop() }
      return failScreenCast()
    }
    syncService()
    pushState()
    pushToast("Screen cast is on. Go live, then open the app you want to show.", false)
  }

  private fun failScreenCast() {
    screenStarting = false
    syncService()
    pushState()
    pushToast("This phone did not allow screen cast.", true)
  }

  // ---------------------------------------------------------------- music

  private fun onMusicPicked(resultCode: Int, data: Intent?) {
    val uri = data?.data
    if (resultCode != RESULT_OK || uri == null) return
    runCatching { contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
    val name = runCatching {
      contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) it.getString(0) else null
      }
    }.getOrNull() ?: "Song"
    if (music.add(name.substringBeforeLast('.'), uri) == null) {
      pushToast("Up to ${MusicLibrary.MAX_TRACKS} songs. Remove one to add another.", true)
    }
    pushState()
  }

  private fun musicJson(): JSONObject {
    val tracks = org.json.JSONArray()
    music.tracks().forEach { tracks.put(JSONObject().put("id", it.id).put("name", it.name)) }
    return JSONObject()
      .put("tracks", tracks)
      .put("playingId", controller.music.playingId)
      .put("volume", music.volume)
      .put("loop", music.loop)
  }

  @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
  private fun createUiWebView(): WebView = WebView(this).apply {
    setBackgroundColor(Color.TRANSPARENT)
    with(settings) {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = true
      allowFileAccess = false
      allowContentAccess = false
      setSupportZoom(false)
      builtInZoomControls = false
      setSupportMultipleWindows(false)
    }
    addJavascriptInterface(WebBridge(this@MainActivity), JS_NAME)
    // <input type="file"> (adding a logo or image) needs the app to open the phone's picker.
    webChromeClient = object : WebChromeClient() {
      override fun onShowFileChooser(
        view: WebView,
        callback: ValueCallback<Array<Uri>>,
        params: FileChooserParams,
      ): Boolean {
        if (!trusted) return false
        fileCallback?.onReceiveValue(null)
        fileCallback = callback
        val pick = Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
        return try {
          @Suppress("DEPRECATION")
          startActivityForResult(Intent.createChooser(pick, "Choose an image"), REQ_FILE)
          true
        } catch (_: Exception) {
          fileCallback = null
          false
        }
      }
    }
    webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (!request.isForMainFrame) return false
        if (isTrustedUrl(request.url.toString())) return false
        // Any other link opens in the phone's browser, never inside the bridged WebView.
        runCatching { startActivity(Intent(Intent.ACTION_VIEW, request.url)) }
        return true
      }

      override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
        trusted = isTrustedUrl(url)
      }

      override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
        trusted = isTrustedUrl(url)
      }

      override fun onPageFinished(view: WebView, url: String) {
        trusted = isTrustedUrl(url)
        pushState()
      }

      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        trusted = false
        view.loadDataWithBaseURL(null, offlinePage(), "text/html", "utf-8", null)
      }
    }
  }

  private fun isTrustedUrl(url: String?): Boolean {
    val uri = runCatching { Uri.parse(url ?: return false) }.getOrNull() ?: return false
    if (uri.scheme != "https") return false
    val port = if (uri.port == -1) "" else ":${uri.port}"
    val origin = "https://${uri.host}$port"
    return BuildConfig.TRUSTED_ORIGINS.contains(origin)
  }

  private fun offlinePage(): String = """
    <html><body style="margin:0;background:#09090a;color:#ececef;font-family:sans-serif;display:flex;
    align-items:center;justify-content:center;height:100vh;text-align:center">
    <div><h2 style="margin:0 0 8px">No internet</h2>
    <p style="color:#8a8a93;margin:0 0 20px">NEXORA Live needs internet to open.</p>
    <a href="${BuildConfig.WEB_URL}" style="background:#8b74ff;color:#0b0b0d;padding:12px 22px;border-radius:10px;
    text-decoration:none;font-weight:600">Try again</a></div></body></html>
  """.trimIndent()

  private fun hideSystemBars() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      window.setDecorFitsSystemWindows(false)
      window.insetsController?.let {
        it.hide(WindowInsets.Type.systemBars())
        it.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      }
    } else {
      @Suppress("DEPRECATION")
      window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        or View.SYSTEM_UI_FLAG_FULLSCREEN
        or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
        or View.SYSTEM_UI_FLAG_LAYOUT_STABLE
        or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN)
    }
  }

  private fun hasAvPermissions() =
    checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED &&
      checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

  private fun matchParent() =
    FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

  // ---------------------------------------------------------------- native -> web

  private fun pushState() {
    main.post {
      syncService()
      lockTurning()
      syncShape() // turned while live or recording: the video follows once that has ended
      // A Facebook live video made by Go Live ends on Facebook when our stream stops or fails.
      if (facebook.hasLive && (controller.status == "idle" || controller.status == "error")) facebook.end()
    }
    sendEvent(JSONObject().put("type", "state").put("state", JSONObject(stateJson())))
  }

  private fun pushToast(text: String, isError: Boolean) {
    sendEvent(JSONObject().put("type", "toast").put("text", text).put("level", if (isError) "error" else "info"))
  }

  private fun sendEvent(event: JSONObject) {
    main.post {
      if (!trusted || !::ui.isInitialized) return@post
      val arg = JSONObject.quote(event.toString())
      ui.evaluateJavascript("window.nexoraEvent && window.nexoraEvent($arg)", null)
    }
  }

  // ---------------------------------------------------------------- WebBridge.Host

  override fun isTrustedPage(): Boolean = trusted

  override fun stateJson(): String = JSONObject()
    .put("status", controller.status)
    .put("muted", controller.muted)
    .put("camera", controller.camera)
    .put("bitrateKbps", controller.bitrateKbps)
    .put("liveSince", controller.liveSince)
    .put("hasSavedKey", keys.has())
    .put("overlayStatus", overlayStatus)
    .put(
      "scoreboardBounds",
      (if (::overlay.isInitialized) overlay.scoreBounds else null)?.let { b ->
        JSONObject().put("x", b[0].toDouble()).put("y", b[1].toDouble()).put("w", b[2].toDouble()).put("h", b[3].toDouble())
          .put("url", overlay.scoreBoundsUrl)
      } ?: JSONObject.NULL,
    )
    .put("message", controller.message)
    .put("appVersion", BuildConfig.VERSION_NAME)
    .put(
      "video",
      JSONObject()
        .put("mode", controller.quality.mode)
        .put("height", controller.quality.height)
        .put("fps", controller.quality.fps)
        .put("targetKbps", controller.targetKbps)
        .put("portrait", controller.portrait)
        .put("changeLive", true),
    )
    .put("videoSource", controller.videoSourceName)
    .put("music", musicJson())
    .put("facebook", facebook.toJson())
    .put("recording", recorder.recording)
    .put("recordingSince", recorder.since)
    .put("highlightMarks", recorder.markCount)
    .put("youtube", if (::ytChat.isInitialized) ytChat.toJson() else JSONObject.NULL)
    .put("cameraControls", controls.toJson())
    .put(
      "picture",
      effects.picture.let {
        JSONObject().put("brightness", it.brightness).put("contrast", it.contrast)
          .put("saturation", it.saturation).put("sharpness", it.sharpness).put("warmth", it.warmth)
      },
    )
    .toString()

  override fun onUi(block: () -> Unit) {
    main.post(block)
  }

  override fun startStream(serverUrl: String) {
    val server = serverUrl.trim()
    if (!server.startsWith("rtmps://", ignoreCase = true) && !server.startsWith("rtmp://", ignoreCase = true)) {
      pushToast("Server URL must start with rtmps://", true)
      return
    }
    if (!controller.prepared) {
      pushToast("Camera is not ready. Allow camera and microphone permission.", true)
      return
    }
    val key = keys.load()
    if (key.isNullOrEmpty()) {
      pushToast("Add your Facebook stream key first.", true)
      pushState()
      return
    }
    controller.start(server, key)
  }

  override fun stopStream() = controller.stop()

  override fun fbConnect() = facebook.connect()

  override fun fbRefresh() = facebook.refresh()

  override fun fbDisconnect() = facebook.disconnect()

  override fun fbSelect(id: String) = facebook.select(id.take(64))

  override fun fbGoLive(title: String, description: String) {
    if (!controller.prepared) {
      pushToast("Camera is not ready. Allow camera and microphone permission.", true)
      return
    }
    if (controller.stream.isStreaming || facebook.starting) return
    facebook.goLive(title, description) { server, key ->
      if (!controller.prepared || controller.stream.isStreaming) {
        false
      } else {
        controller.start(server, key)
        true
      }
    }
  }

  override fun switchCamera() {
    if (screenOn) {
      pushToast("Stop the screen cast to use the camera.", false)
      return
    }
    controller.switchCamera()
    scheduleCameraReapply()
  }

  override fun setMuted(muted: Boolean) = controller.setMuted(muted)

  override fun setOverlay(url: String, visible: Boolean) {
    val clean = url.trim()
    // Only web pages; never file:, content:, javascript: or intent: links.
    if (clean.isNotEmpty() && !clean.startsWith("https://", true) && !clean.startsWith("http://", true)) return
    overlay.setScoreboardOnly(clean, visible)
  }

  override fun setScene(json: String) {
    if (json.length > MAX_SCENE_CHARS) return
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return
    // Scoreboard link: only web pages; never file:, content:, javascript: or intent: links.
    val url = o.optJSONObject("scoreboard")?.optString("url").orEmpty().trim()
    if (url.isNotEmpty() && !url.startsWith("https://", true) && !url.startsWith("http://", true)) return
    overlay.setScene(o.toString())
    facebook.commentsWanted = overlay.commentsVisible
  }

  override fun setPicture(json: String) {
    if (json.length > 2_000) return
    effects.setPicture(Picture.from(json), controller.stream.isOnPreview)
    pushState()
  }

  override fun setZoom(level: Double) {
    controls.setZoom(level.toFloat())
    pushState()
  }

  override fun setTorch(on: Boolean) {
    if (!controls.setTorch(on) && on) pushToast("This camera has no light.", false)
    pushState()
  }

  override fun setAutoFocus(on: Boolean) {
    controls.setAutoFocus(on)
    pushState()
  }

  override fun focusAt(x: Double, y: Double) {
    controls.focusAt(preview, x, y)
    pushState()
  }

  override fun setExposure(value: Int) {
    controls.setExposure(value)
    pushState()
  }

  override fun setStabilization(on: Boolean) {
    if (!controls.setStabilization(on) && on) pushToast("This camera does not support stabilization.", false)
    pushState()
  }

  override fun startRecording() {
    if (!controller.prepared || !controller.stream.isOnPreview) {
      pushToast("Camera is not ready yet.", true)
      return
    }
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q &&
      checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
    ) {
      requestPermissions(arrayOf(Manifest.permission.WRITE_EXTERNAL_STORAGE), REQ_STORAGE)
      return
    }
    if (recorder.start()) pushToast("Recording started.", false)
  }

  override fun stopRecording() = recorder.stop()

  /** Google's QR scanner (no camera permission of ours; Play services draws it). Not while live. */
  override fun scanQr() {
    if (busy()) {
      pushToast("Stop the live stream and recording before scanning.", false)
      return
    }
    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
    // The scanner screen comes from Google Play services. The first time, the phone may still be
    // downloading it and the request can stay silent, so say so if the screen has not opened.
    scanWaiting = true
    main.postDelayed({
      if (scanWaiting) {
        scanWaiting = false
        pushToast("The QR scanner is still getting ready on this phone. Try again in a minute, or paste the overlay link.", true)
      }
    }, 15_000)
    GmsBarcodeScanning.getClient(this, options).startScan()
      .addOnSuccessListener { code ->
        scanWaiting = false
        sendEvent(JSONObject().put("type", "qr").put("text", (code.rawValue ?: "").take(2000)))
      }
      .addOnCanceledListener { scanWaiting = false }
      .addOnFailureListener {
        scanWaiting = false
        pushToast("Could not open the QR scanner. Paste the overlay link instead.", true)
      }
  }

  /** True from a Scan QR tap until the scanner screen opens or answers. */
  private var scanWaiting = false

  override fun markHighlight(label: String) {
    recorder.mark()
  }

  /** Plays the last [seconds] of the recording on the stream, then goes back to the camera. */
  override fun playReplay(seconds: Int) {
    if (controller.videoSourceName != "camera") {
      pushToast(if (controller.videoSourceName == "replay") "A replay is already playing." else "Replays work with the camera, not the phone screen.", false)
      return
    }
    if (!recorder.recording) {
      pushToast("Replays need Record or Auto highlights to be on.", false)
      return
    }
    pushToast("Getting the replay…", false)
    recorder.replayClip(seconds.coerceIn(5, 30)) { clip ->
      if (clip == null) {
        pushToast("No replay yet. Try again in a few seconds.", true)
      } else if (!controller.playReplay(clip) { pushState() }) {
        pushToast("Could not play the replay.", true)
      }
    }
  }

  override fun stopReplay() = controller.endReplay()

  /** Score buttons on the screen of this camera phone (off unless the user chose it). */
  override fun setScorePad(json: String) = pad.set(json)

  override fun startScreenCast() {
    if (screenOn || screenStarting) return
    if (!controller.prepared) {
      pushToast("Camera and microphone are not ready yet.", true)
      return
    }
    try {
      @Suppress("DEPRECATION")
      startActivityForResult(getSystemService(MediaProjectionManager::class.java).createScreenCaptureIntent(), REQ_SCREEN)
    } catch (_: Exception) {
      pushToast("This phone cannot cast its screen.", true)
    }
  }

  override fun stopScreenCast() {
    if (!screenOn && projection == null) return
    controller.useCamera()
    projection?.let { p ->
      projection = null // set first: stopping calls back into this method
      runCatching { p.stop() }
    }
    syncService()
    scheduleCameraReapply()
    pushState()
  }

  override fun pickMusic() {
    val pick = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("audio/*")
    try {
      @Suppress("DEPRECATION")
      startActivityForResult(pick, REQ_MUSIC)
    } catch (_: Exception) {
      pushToast("Could not open the file picker.", true)
    }
  }

  override fun playMusic(id: String) {
    val t = music.find(id) ?: return
    controller.music.volume = music.volume / 100f
    controller.music.loop = music.loop
    controller.music.play(t.id, t.uri)
    pushState()
  }

  override fun stopMusic() {
    controller.music.stop()
    pushState()
  }

  override fun removeMusic(id: String) {
    if (controller.music.playingId == id) controller.music.stop()
    music.remove(id)?.let { t ->
      runCatching { contentResolver.releasePersistableUriPermission(t.uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
    }
    pushState()
  }

  override fun setMusicVolume(value: Int) {
    music.volume = value
    controller.music.volume = value.coerceIn(0, 100) / 100f
    pushState()
  }

  override fun setMusicLoop(on: Boolean) {
    music.loop = on
    controller.music.loop = on
    pushState()
  }

  override fun saveStreamKey(key: String) {
    val clean = key.trim()
    if (clean.isEmpty() || clean.length > 512) return
    keys.save(clean)
    pushState()
    pushToast("Stream key saved on this phone.", false)
  }

  override fun clearStreamKey() {
    if (controller.stream.isStreaming) return
    keys.clear()
    pushState()
  }

  override fun setVideoConfig(mode: String, height: Int, fps: Int) {
    if (screenOn || screenStarting || facebook.starting) return
    val wanted = VideoQuality.from(mode, height, fps)
    if (busy()) return changeQuality(wanted)
    if (wanted == requestedQuality && controller.prepared) return // already set up for this
    requestedQuality = wanted
    wanted.save(this)
    if (!hasAvPermissions()) return // used once permission is granted
    val used = controller.prepare(wanted, screenPortrait())
    if (used == null) {
      pushToast("This phone could not set up the camera at this quality.", true)
      return
    }
    if (!wanted.auto && used != wanted) {
      pushToast("This phone cannot stream ${wanted.height}p at ${wanted.fps} FPS. Using 720p 30 FPS.", true)
    }
    startPreviewIfReady()
  }

  /**
   * Another quality while live or recording. Same size and frame rate: only the bitrate moves, at once.
   * Otherwise camera and encoder start again: the live connects again with the same key (as after a lost
   * connection, so it stays the same live video), and the recording goes on in a file of its own.
   */
  private fun changeQuality(wanted: VideoQuality) {
    if (wanted == requestedQuality) return
    if (changing || controller.status == "connecting" || controller.videoSourceName != "camera") {
      pushToast("Quality cannot be changed right now. Try again in a moment.", false)
      return
    }
    val old = controller.quality
    requestedQuality = wanted
    wanted.save(this)
    if (wanted.height == old.height && wanted.fps == old.fps) return controller.changeBitrate(wanted)

    changing = true
    val upright = controller.portrait
    controller.pauseLive()
    recorder.cut()
    val used = controller.prepare(wanted, upright) ?: controller.prepare(old, upright)
    if (used == null) {
      changing = false
      recorder.stop()
      controller.failLive("The camera could not start again.")
      pushToast("This phone could not change the quality. Close the app and open it again.", true)
      return
    }
    if (used.height != wanted.height || used.fps != wanted.fps) {
      pushToast("This phone cannot do ${wanted.height}p at ${wanted.fps} FPS. Using ${used.height}p ${used.fps} FPS.", true)
    }
    startPreviewIfReady()
    goOnWhenCameraRuns(0)
  }

  /** The camera opens a moment later; starting the encoder before that would open it twice. */
  private fun goOnWhenCameraRuns(tries: Int) {
    if (!changing) return
    if (!controller.stream.videoSource.isRunning() && tries < 60) {
      main.postDelayed({ goOnWhenCameraRuns(tries + 1) }, 50)
      return
    }
    changing = false
    runCatching {
      controller.goOnLive()
      recorder.goOn()
    }.onFailure { pushToast("The live could not go on after the change. Tap LIVE again.", true) }
    pushState()
  }

  override fun installUpdate(apkUrl: String) {
    if (busy()) {
      pushToast("Stop the live stream and recording before updating.", false)
      return
    }
    updater.start(apkUrl)
  }

  private companion object {
    const val JS_NAME = "NexoraNative"
    const val PREFS = "nxl_screen"
    const val PREVIEW_LINES = 720
    /** Not live, not recording and not touched for this long: the phone may switch its screen off as usual. */
    const val IDLE_SCREEN_MS = 10 * 60_000L
    const val REQ_PERMS = 1
    const val REQ_STORAGE = 2
    const val REQ_FILE = 3
    const val REQ_SCREEN = 4
    const val REQ_MUSIC = 5
    const val MAX_SCENE_CHARS = 64_000
  }
}
