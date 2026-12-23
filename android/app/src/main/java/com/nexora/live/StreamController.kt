package com.nexora.live

import java.io.File
import com.pedro.encoder.input.sources.OrientationConfig
import com.pedro.encoder.input.sources.video.VideoFileSource
import android.net.Uri
import android.content.Context
import android.media.projection.MediaProjection
import android.os.Handler
import android.os.Looper
import android.view.SurfaceView
import com.pedro.common.ConnectChecker
import com.pedro.common.StreamingStatsReport
import com.pedro.encoder.input.sources.video.Camera2Source
import com.pedro.encoder.input.sources.video.ScreenSource
import com.pedro.library.generic.GenericStream
import com.pedro.library.util.QueueAwareBitrateAdapter

/**
 * Camera + mic -> H.264/AAC -> RTMPS, using RootEncoder's GenericStream.
 * All state changes happen on the main thread; [onChange] is called after each one.
 */
class StreamController(
  private val context: Context,
  private val onChange: () -> Unit,
  private val onToast: (text: String, isError: Boolean) -> Unit,
) : ConnectChecker {

  private val main = Handler(Looper.getMainLooper())

  /** Background music mixed into the microphone (see MusicMixer.kt). */
  val music = MusicDecoder(
    context.applicationContext,
    onEnded = { main.post { onChange() } },
    onError = { text -> main.post { onToast(text, true); onChange() } },
  )

  val stream = GenericStream(context, this, Camera2Source(context), MusicAudioSource(music)).apply {
    getGlInterface().autoHandleOrientation = true
    getStreamClient().setReTries(RETRIES)
    // RootEncoder logs can include the full URL, and the URL contains the stream key.
    getStreamClient().setLogs(false)
  }

  @Volatile var status = "idle"; private set
  @Volatile var muted = false; private set
  @Volatile var camera = "back"; private set
  /** "camera" or "screen" (screen cast). */
  @Volatile var videoSourceName = "camera"; private set
  @Volatile var bitrateKbps = 0L; private set
  @Volatile var liveSince = 0L; private set
  @Volatile var message = ""; private set

  /** The video setting actually in use (may differ from the request if the phone could not do it). */
  @Volatile var quality: VideoQuality = VideoQuality.AUTO; private set
  /** The video is upright (9:16). Only [prepare] changes it, so it cannot change while live or recording. */
  @Volatile var portrait = false; private set
  /** Current target video bitrate in kbps (moves in auto mode). */
  @Volatile var targetKbps = 0; private set

  var prepared = false; private set
  private var audioPrepared = false
  private var userStopped = false
  private var reconnectAttempts = 0
  /** Held only while streaming, to scrub it out of error text. */
  private var activeKey: String? = null
  /** Where the running stream goes, with the key; held only while streaming. */
  private var activeUrl: String? = null

  /** Auto mode: lowers the bitrate when the upload queue grows, raises it again when the network recovers. */
  private val bitrateAdapter = QueueAwareBitrateAdapter(
    VideoQuality.AUTO_MAX_BPS + AUDIO_BITRATE,
    VideoQuality.AUTO_MIN_BPS + AUDIO_BITRATE,
  ) { total ->
    val video = (total - AUDIO_BITRATE).coerceAtLeast(VideoQuality.AUTO_MIN_BPS)
    runCatching { stream.setVideoBitrateOnFly(video) }
    targetKbps = video / 1000
  }

  /**
   * Sets up camera, encoder and mic for [wanted], upright or landscape. Stops the preview.
   * Falls back to 720p 30fps when the phone cannot do the requested size/fps.
   * Returns the quality actually used, or null when even the fallback failed.
   */
  fun prepare(wanted: VideoQuality, upright: Boolean): VideoQuality? {
    if (stream.isStreaming || stream.isRecording) return quality
    stopPreview()
    portrait = upright
    val used = listOf(wanted, VideoQuality.SAFE).distinct().firstOrNull { tryPrepareVideo(it) }
    if (used != null && !audioPrepared) {
      audioPrepared = runCatching { stream.prepareAudio(AUDIO_SAMPLE_RATE, true, AUDIO_BITRATE) }.getOrDefault(false)
    }
    prepared = used != null && audioPrepared
    if (prepared) {
      // A manual 720p30 fallback still behaves like the user's choice of mode when that was auto.
      quality = if (wanted.auto && used == VideoQuality.SAFE) VideoQuality.AUTO else used!!
      targetKbps = quality.bitrate / 1000
    }
    onChange()
    return if (prepared) quality else null
  }

  private fun tryPrepareVideo(q: VideoQuality): Boolean = try {
    stream.prepareVideo(q.width, q.height, q.bitrate, fps = q.fps, iFrameInterval = KEYFRAME_SECONDS, rotation = if (portrait) 90 else 0)
  } catch (_: Exception) {
    false
  }

  fun startPreview(view: SurfaceView) {
    if (prepared && !stream.isOnPreview) stream.startPreview(view)
  }

  fun setPreviewSize(width: Int, height: Int) {
    stream.getGlInterface().setPreviewResolution(width, height)
  }

  fun stopPreview() {
    if (stream.isOnPreview) stream.stopPreview()
  }

  /** [serverUrl] like rtmps://live-api-s.facebook.com:443/rtmp/ and the key saved on the phone. */
  fun start(serverUrl: String, key: String) {
    if (!prepared || stream.isStreaming) return
    userStopped = false
    reconnectAttempts = 0
    activeKey = key
    status = "connecting"
    message = ""
    liveSince = 0
    bitrateKbps = 0
    onChange()
    val url = serverUrl.trim().trimEnd('/') + "/" + key
    activeUrl = url
    stream.startStream(url)
  }

  /** Another bitrate for the same size and frame rate: works at once, also while live, without a break. */
  fun changeBitrate(q: VideoQuality) {
    quality = q
    targetKbps = q.bitrate / 1000
    bitrateAdapter.reset()
    if (stream.isStreaming || stream.isRecording) runCatching { stream.setVideoBitrateOnFly(q.bitrate) }
    onChange()
  }

  /** Leaves the server for a moment, to set the video up again. The live goes on with [goOnLive]. */
  fun pauseLive() {
    if (!stream.isStreaming) return
    status = "reconnecting"
    bitrateKbps = 0
    runCatching { stream.stopStream() }
    onChange()
  }

  /** Goes on with the same live after [pauseLive], unless it was stopped meanwhile. */
  fun goOnLive() {
    val url = activeUrl ?: return
    if (userStopped || status != "reconnecting" || stream.isStreaming) return
    reconnectAttempts = 0
    stream.startStream(url)
  }

  /** The video could not be set up again: the live ends here. */
  fun failLive(text: String) {
    if (status != "reconnecting") return
    status = "error"
    message = text
    activeKey = null
    activeUrl = null
    onChange()
  }

  fun stop() {
    userStopped = true
    if (stream.isStreaming) stream.stopStream()
    activeKey = null
    activeUrl = null
    status = "idle"
    bitrateKbps = 0
    liveSince = 0
    onChange()
  }

  /** Sends the phone screen instead of the camera. Returns false if the phone refused. */
  fun useScreen(projection: MediaProjection, onStopped: () -> Unit): Boolean {
    val callback = object : MediaProjection.Callback() {
      override fun onStop() {
        main.post(onStopped)
      }
    }
    return try {
      stream.changeVideoSource(ScreenSource(context, projection, callback))
      videoSourceName = "screen"
      onChange()
      true
    } catch (_: Exception) {
      false
    }
  }

  /**
   * Plays [clip] on the stream instead of the camera (a replay), then goes back to the camera
   * that was in use and calls [onDone]. Only from the camera, and not while a replay plays.
   */
  fun playReplay(clip: File, onDone: () -> Unit): Boolean {
    if (videoSourceName != "camera") return false
    val wasFront = camera == "front"
    return try {
      val source = VideoFileSource(context, Uri.fromFile(clip), false) { _ ->
        main.post {
          endReplay(wasFront)
          onDone()
        }
      }
      stream.changeVideoSource(source)
      // The library plays files as landscape; an upright recording has to fill the upright picture.
      if (portrait) stream.getGlInterface().setOrientationConfig(OrientationConfig(cameraOrientation = 0, isPortrait = true))
      videoSourceName = "replay"
      onChange()
      true
    } catch (_: Exception) {
      false
    }
  }

  /** Back to the camera after a replay (also when it is stopped early). */
  fun endReplay(front: Boolean = false) {
    if (videoSourceName != "replay") return
    runCatching { stream.changeVideoSource(Camera2Source(context)) }
    videoSourceName = "camera"
    camera = "back"
    if (front) switchCamera()
    onChange()
  }

  /** Back to the (back) camera after a screen cast. */
  fun useCamera() {
    if (videoSourceName == "camera") return
    runCatching { stream.changeVideoSource(Camera2Source(context)) }
    videoSourceName = "camera"
    camera = "back"
    onChange()
  }

  fun switchCamera() {
    (stream.videoSource as? Camera2Source)?.let {
      it.switchCamera()
      camera = if (camera == "back") "front" else "back"
      onChange()
    }
  }

  fun setMuted(mute: Boolean) {
    (stream.audioSource as? MusicAudioSource)?.let {
      if (mute) it.mute() else it.unMute()
      muted = mute
      onChange()
    }
  }

  fun release() {
    userStopped = true
    music.stop()
    if (stream.isRecording) runCatching { stream.stopRecord() }
    if (stream.isStreaming) stream.stopStream()
    stopPreview()
    stream.release()
    activeKey = null
    activeUrl = null
  }

  private fun scrub(text: String): String {
    val key = activeKey
    val clean = if (key.isNullOrEmpty()) text else text.replace(key, "••••")
    return clean.take(120)
  }

  // ---- ConnectChecker (called from RootEncoder threads) ----

  override fun onConnectionStarted(url: String) = main.postSafe {
    bitrateAdapter.reset()
    // Every stream starts at full quality; auto mode lowers it from there if needed.
    runCatching { stream.setVideoBitrateOnFly(quality.bitrate) }
    targetKbps = quality.bitrate / 1000
  }

  override fun onConnectionSuccess() = main.postSafe {
    reconnectAttempts = 0
    status = "live"
    if (liveSince == 0L) liveSince = System.currentTimeMillis()
    message = ""
    onChange()
  }

  override fun onConnectionFailed(reason: String) = main.postSafe {
    if (userStopped) return@postSafe
    // Back off 2 s, 4 s, ... up to 10 s between tries: about 10 minutes before giving up.
    reconnectAttempts++
    val delay = minOf(RETRY_STEP_MS * reconnectAttempts, RETRY_MAX_DELAY_MS)
    if (stream.getStreamClient().reTry(delay, reason, null)) {
      status = "reconnecting"
      onChange()
    } else {
      stream.stopStream()
      status = "error"
      message = "Connection failed: " + scrub(reason)
      bitrateKbps = 0
      activeKey = null
      activeUrl = null
      onChange()
      onToast(message, true)
    }
  }

  override fun onDisconnect() = main.postSafe {
    if (userStopped) {
      status = "idle"
      onChange()
    }
  }

  override fun onAuthError() = main.postSafe {
    stream.stopStream()
    status = "error"
    message = "Facebook did not accept the stream key."
    activeKey = null
    activeUrl = null
    onChange()
    onToast(message, true)
  }

  override fun onAuthSuccess() {}

  override fun onStreamingStats(report: StreamingStatsReport) = main.postSafe {
    if (quality.auto) bitrateAdapter.onStreamingStats(report)
    bitrateKbps = report.smoothedBitrate / 1000
    onChange()
  }

  private fun Handler.postSafe(block: () -> Unit) {
    post { runCatching(block) }
  }

  companion object {
    const val KEYFRAME_SECONDS = 2
    const val AUDIO_SAMPLE_RATE = 44_100
    const val AUDIO_BITRATE = 128_000
    const val RETRIES = 60
    const val RETRY_STEP_MS = 2_000L
    const val RETRY_MAX_DELAY_MS = 10_000L
  }
}
