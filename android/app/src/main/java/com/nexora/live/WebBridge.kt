package com.nexora.live

import android.webkit.JavascriptInterface

/**
 * `window.NexoraNative` for the NEXORA Live web app. Contract: web/src/lib/bridge.ts.
 *
 * Calls arrive on a WebView background thread. Every call first checks that the page currently
 * loaded in the UI WebView is on our own Firebase domain; otherwise it does nothing.
 * The stream key only travels web -> phone (saveStreamKey); it is never returned to JS.
 * Facebook login tokens never reach JS at all: the page only sees names and ids.
 */
class WebBridge(private val host: Host) {

  interface Host {
    fun isTrustedPage(): Boolean
    fun stateJson(): String
    fun onUi(block: () -> Unit)
    fun startStream(serverUrl: String)
    fun stopStream()
    fun switchCamera()
    fun setMuted(muted: Boolean)
    fun setOverlay(url: String, visible: Boolean)
    fun saveStreamKey(key: String)
    fun clearStreamKey()
    fun setVideoConfig(mode: String, height: Int, fps: Int)
    fun installUpdate(apkUrl: String)
    fun setScene(json: String)
    fun setPicture(json: String)
    fun setZoom(level: Double)
    fun setTorch(on: Boolean)
    fun setAutoFocus(on: Boolean)
    fun focusAt(x: Double, y: Double)
    fun setExposure(value: Int)
    fun setStabilization(on: Boolean)
    fun startRecording()
    fun stopRecording()
    fun startScreenCast()
    fun stopScreenCast()
    fun pickMusic()
    fun playMusic(id: String)
    fun stopMusic()
    fun removeMusic(id: String)
    fun setMusicVolume(value: Int)
    fun setMusicLoop(on: Boolean)
    fun fbConnect()
    fun fbRefresh()
    fun fbDisconnect()
    fun fbSelect(id: String)
    fun fbGoLive(title: String, description: String)
    fun scanQr()
    fun markHighlight(label: String)
    fun playReplay(seconds: Int)
    fun stopReplay()
    fun setScorePad(json: String)
    fun setVideoShape(shape: String)
    fun setYouTubeChat(source: String)
  }

  @JavascriptInterface
  fun getState(): String = if (host.isTrustedPage()) host.stateJson() else "{}"

  @JavascriptInterface
  fun startStream(serverUrl: String) = guarded { host.startStream(serverUrl) }

  @JavascriptInterface
  fun stopStream() = guarded { host.stopStream() }

  @JavascriptInterface
  fun switchCamera() = guarded { host.switchCamera() }

  @JavascriptInterface
  fun setMuted(muted: Boolean) = guarded { host.setMuted(muted) }

  @JavascriptInterface
  fun setOverlay(url: String, visible: Boolean) = guarded { host.setOverlay(url, visible) }

  @JavascriptInterface
  fun saveStreamKey(key: String) = guarded { host.saveStreamKey(key) }

  @JavascriptInterface
  fun clearStreamKey() = guarded { host.clearStreamKey() }

  @JavascriptInterface
  fun setVideoConfig(mode: String, height: Int, fps: Int) = guarded { host.setVideoConfig(mode, height, fps) }

  @JavascriptInterface
  fun installUpdate(apkUrl: String) = guarded { host.installUpdate(apkUrl) }

  @JavascriptInterface
  fun setScene(json: String) = guarded { host.setScene(json) }

  @JavascriptInterface
  fun setPicture(json: String) = guarded { host.setPicture(json) }

  @JavascriptInterface
  fun setZoom(level: Double) = guarded { host.setZoom(level) }

  @JavascriptInterface
  fun setTorch(on: Boolean) = guarded { host.setTorch(on) }

  @JavascriptInterface
  fun setAutoFocus(on: Boolean) = guarded { host.setAutoFocus(on) }

  @JavascriptInterface
  fun focusAt(x: Double, y: Double) = guarded { host.focusAt(x, y) }

  @JavascriptInterface
  fun setExposure(value: Int) = guarded { host.setExposure(value) }

  @JavascriptInterface
  fun setStabilization(on: Boolean) = guarded { host.setStabilization(on) }

  @JavascriptInterface
  fun startRecording() = guarded { host.startRecording() }

  @JavascriptInterface
  fun stopRecording() = guarded { host.stopRecording() }

  @JavascriptInterface
  fun startScreenCast() = guarded { host.startScreenCast() }

  @JavascriptInterface
  fun stopScreenCast() = guarded { host.stopScreenCast() }

  @JavascriptInterface
  fun pickMusic() = guarded { host.pickMusic() }

  @JavascriptInterface
  fun playMusic(id: String) = guarded { host.playMusic(id) }

  @JavascriptInterface
  fun stopMusic() = guarded { host.stopMusic() }

  @JavascriptInterface
  fun removeMusic(id: String) = guarded { host.removeMusic(id) }

  @JavascriptInterface
  fun setMusicVolume(value: Int) = guarded { host.setMusicVolume(value) }

  @JavascriptInterface
  fun setMusicLoop(on: Boolean) = guarded { host.setMusicLoop(on) }

  @JavascriptInterface
  fun fbConnect() = guarded { host.fbConnect() }

  @JavascriptInterface
  fun fbRefresh() = guarded { host.fbRefresh() }

  @JavascriptInterface
  fun fbDisconnect() = guarded { host.fbDisconnect() }

  @JavascriptInterface
  fun fbSelect(id: String) = guarded { host.fbSelect(id) }

  @JavascriptInterface
  fun fbGoLive(title: String, description: String) = guarded { host.fbGoLive(title, description) }

  @JavascriptInterface
  fun scanQr() = guarded { host.scanQr() }

  @JavascriptInterface
  fun markHighlight(label: String) = guarded { host.markHighlight(label) }

  @JavascriptInterface
  fun playReplay(seconds: Int) = guarded { host.playReplay(seconds) }

  @JavascriptInterface
  fun stopReplay() = guarded { host.stopReplay() }

  @JavascriptInterface
  fun setScorePad(json: String) = guarded { host.setScorePad(json.take(2_000)) }

  @JavascriptInterface
  fun setVideoShape(shape: String) = guarded { host.setVideoShape(shape) }

  @JavascriptInterface
  fun setYouTubeChat(source: String) = guarded { host.setYouTubeChat(source.take(300)) }

  private fun guarded(block: () -> Unit) {
    if (!host.isTrustedPage()) return
    host.onUi(block)
  }
}
