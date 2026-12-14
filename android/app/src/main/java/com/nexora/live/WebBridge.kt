package com.nexora.live

import android.webkit.JavascriptInterface

/**
 * `window.NexoraNative` for the NEXORA Live web app. Contract: web/src/lib/bridge.ts.
 *
 * Calls arrive on a WebView background thread. Every call first checks that the page currently
 * loaded in the UI WebView is on our own Firebase domain; otherwise it does nothing.
 * The stream key only travels web -> phone (saveStreamKey); it is never returned to JS.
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

  private fun guarded(block: () -> Unit) {
    if (!host.isTrustedPage()) return
    host.onUi(block)
  }
}
