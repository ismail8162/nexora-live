package com.nexora.live

import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.provider.Settings

/**
 * One-tap update: downloads a newer APK from this project's GitHub releases with the system
 * DownloadManager, then opens Android's own "Update app?" screen. Android installs it over the
 * current app only if it is signed with the same key, so settings and the saved stream key stay.
 */
class AppUpdater(
  private val activity: Activity,
  private val onToast: (text: String, isError: Boolean) -> Unit,
) {
  private var downloadId = -1L
  private var receiver: BroadcastReceiver? = null

  fun start(url: String) {
    if (!isAllowedUrl(url)) {
      onToast("Update link was not accepted.", true)
      return
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {
      onToast("Turn on “Allow from this source” for NEXORA Live, come back and tap Update again.", false)
      runCatching {
        activity.startActivity(
          Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}")),
        )
      }
      return
    }
    if (downloadId != -1L) {
      onToast("Update is already downloading.", false)
      return
    }
    val dm = activity.getSystemService(DownloadManager::class.java) ?: return
    val request = DownloadManager.Request(Uri.parse(url))
      .setTitle("NEXORA Live update")
      .setMimeType(APK_MIME)
      .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
    downloadId = dm.enqueue(request)
    listen(dm)
    onToast("Downloading update… The install screen opens when it is ready.", false)
  }

  private fun listen(dm: DownloadManager) {
    stopListening()
    val r = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        val id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1)
        if (id != downloadId) return
        downloadId = -1
        stopListening()
        val uri = if (succeeded(dm, id)) dm.getUriForDownloadedFile(id) else null
        if (uri == null) {
          onToast("Update download failed. Check the internet and try again.", true)
          return
        }
        val install = Intent(Intent.ACTION_VIEW)
          .setDataAndType(uri, APK_MIME)
          .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { activity.startActivity(install) }
          .onFailure { onToast("Could not open the installer.", true) }
      }
    }
    val filter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // The "download complete" broadcast comes from the system Downloads app.
      activity.registerReceiver(r, filter, Context.RECEIVER_EXPORTED)
    } else {
      @Suppress("UnspecifiedRegisterReceiverFlag")
      activity.registerReceiver(r, filter)
    }
    receiver = r
  }

  private fun succeeded(dm: DownloadManager, id: Long): Boolean {
    dm.query(DownloadManager.Query().setFilterById(id))?.use { c ->
      if (c.moveToFirst()) {
        val col = c.getColumnIndex(DownloadManager.COLUMN_STATUS)
        return col >= 0 && c.getInt(col) == DownloadManager.STATUS_SUCCESSFUL
      }
    }
    return false
  }

  private fun stopListening() {
    receiver?.let { runCatching { activity.unregisterReceiver(it) } }
    receiver = null
  }

  fun release() = stopListening()

  companion object {
    private const val APK_MIME = "application/vnd.android.package-archive"
    /** Only APKs attached to this project's own GitHub releases. */
    private const val ALLOWED_PREFIX = "https://github.com/ismail8162/nexora-live/releases/download/"

    fun isAllowedUrl(url: String): Boolean {
      val u = url.trim()
      return u.startsWith(ALLOWED_PREFIX) && u.endsWith(".apk", ignoreCase = true) && !u.contains("..")
    }
  }
}
