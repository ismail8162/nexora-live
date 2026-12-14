package com.nexora.live

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.SurfaceView
import com.pedro.common.ConnectChecker
import com.pedro.common.StreamingStatsReport
import com.pedro.encoder.input.sources.audio.MicrophoneSource
import com.pedro.encoder.input.sources.video.Camera2Source
import com.pedro.library.generic.GenericStream

/**
 * Camera + mic -> H.264/AAC -> RTMPS, using RootEncoder's GenericStream.
 * All state changes happen on the main thread; [onChange] is called after each one.
 */
class StreamController(
  context: Context,
  private val onChange: () -> Unit,
  private val onToast: (text: String, isError: Boolean) -> Unit,
) : ConnectChecker {

  val stream = GenericStream(context, this).apply {
    getGlInterface().autoHandleOrientation = true
    getStreamClient().setReTries(RETRIES)
    // RootEncoder logs can include the full URL, and the URL contains the stream key.
    getStreamClient().setLogs(false)
  }

  private val main = Handler(Looper.getMainLooper())

  @Volatile var status = "idle"; private set
  @Volatile var muted = false; private set
  @Volatile var camera = "back"; private set
  @Volatile var bitrateKbps = 0L; private set
  @Volatile var liveSince = 0L; private set
  @Volatile var message = ""; private set

  var prepared = false; private set
  private var userStopped = false
  /** Held only while streaming, to scrub it out of error text. */
  private var activeKey: String? = null

  fun prepare(): Boolean {
    prepared = try {
      stream.prepareVideo(VIDEO_W, VIDEO_H, VIDEO_BITRATE, fps = FPS, iFrameInterval = KEYFRAME_SECONDS, rotation = 0) &&
        stream.prepareAudio(AUDIO_SAMPLE_RATE, true, AUDIO_BITRATE)
    } catch (_: Exception) {
      false
    }
    return prepared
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
    activeKey = key
    status = "connecting"
    message = ""
    liveSince = 0
    bitrateKbps = 0
    onChange()
    stream.startStream(serverUrl.trim().trimEnd('/') + "/" + key)
  }

  fun stop() {
    userStopped = true
    if (stream.isStreaming) stream.stopStream()
    activeKey = null
    status = "idle"
    bitrateKbps = 0
    liveSince = 0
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
    (stream.audioSource as? MicrophoneSource)?.let {
      if (mute) it.mute() else it.unMute()
      muted = mute
      onChange()
    }
  }

  fun release() {
    userStopped = true
    if (stream.isStreaming) stream.stopStream()
    stopPreview()
    stream.release()
    activeKey = null
  }

  private fun scrub(text: String): String {
    val key = activeKey
    val clean = if (key.isNullOrEmpty()) text else text.replace(key, "••••")
    return clean.take(120)
  }

  // ---- ConnectChecker (called from RootEncoder threads) ----

  override fun onConnectionStarted(url: String) {}

  override fun onConnectionSuccess() = main.postSafe {
    status = "live"
    if (liveSince == 0L) liveSince = System.currentTimeMillis()
    message = ""
    onChange()
  }

  override fun onConnectionFailed(reason: String) = main.postSafe {
    if (userStopped) return@postSafe
    if (stream.getStreamClient().reTry(RETRY_DELAY_MS, reason, null)) {
      status = "reconnecting"
      onChange()
    } else {
      stream.stopStream()
      status = "error"
      message = "Connection failed: " + scrub(reason)
      bitrateKbps = 0
      activeKey = null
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
    onChange()
    onToast(message, true)
  }

  override fun onAuthSuccess() {}

  override fun onStreamingStats(report: StreamingStatsReport) = main.postSafe {
    bitrateKbps = report.smoothedBitrate / 1000
    onChange()
  }

  private fun Handler.postSafe(block: () -> Unit) {
    post { runCatching(block) }
  }

  companion object {
    const val VIDEO_W = 1280
    const val VIDEO_H = 720
    const val FPS = 30
    const val VIDEO_BITRATE = 2_500_000
    const val KEYFRAME_SECONDS = 2
    const val AUDIO_SAMPLE_RATE = 44_100
    const val AUDIO_BITRATE = 128_000
    const val RETRIES = 10
    const val RETRY_DELAY_MS = 5_000L
  }
}
