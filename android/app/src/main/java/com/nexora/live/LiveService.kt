package com.nexora.live

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager

/**
 * Keeps the app alive while live or recording: foreground notification (camera + microphone type),
 * a partial wake lock so the CPU keeps encoding with the screen off, and a Wi-Fi lock.
 * Started only from the visible app (Android requires that for camera access in the background).
 */
class LiveService : Service() {

  private var wakeLock: PowerManager.WakeLock? = null
  private var wifiLock: WifiManager.WifiLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val text = intent?.getStringExtra(EXTRA_TEXT) ?: "NEXORA Live is running"
    val screen = intent?.getBooleanExtra(EXTRA_SCREEN, false) == true
    val notification = buildNotification(text)
    projectionReady = false
    try {
      val projection = if (screen) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION else 0
      when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> startForeground(
          NOTIFICATION_ID, notification,
          ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE or projection,
        )
        // Android 10: only the screen type exists, and it is required for screen capture.
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && screen ->
          startForeground(NOTIFICATION_ID, notification, projection)
        else -> startForeground(NOTIFICATION_ID, notification)
      }
      projectionReady = screen
    } catch (_: Exception) {
      // Android refused (for example the app was not on screen): streaming still works while the app is open.
      stopSelf()
      return START_NOT_STICKY
    }
    acquireLocks()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    projectionReady = false
    releaseLocks()
    super.onDestroy()
  }

  @SuppressLint("WakelockTimeout")
  private fun acquireLocks() {
    if (wakeLock == null) {
      wakeLock = (getSystemService(POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NexoraLive:stream")
        .apply { setReferenceCounted(false); acquire() }
    }
    if (wifiLock == null) {
      @Suppress("DEPRECATION")
      val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WifiManager.WIFI_MODE_FULL_LOW_LATENCY
      else WifiManager.WIFI_MODE_FULL_HIGH_PERF
      wifiLock = (applicationContext.getSystemService(WIFI_SERVICE) as WifiManager)
        .createWifiLock(mode, "NexoraLive:stream")
        .apply { setReferenceCounted(false); acquire() }
    }
  }

  private fun releaseLocks() {
    wakeLock?.let { if (it.isHeld) it.release() }
    wifiLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
    wifiLock = null
  }

  private fun buildNotification(text: String): Notification {
    val nm = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      nm.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Live status", NotificationManager.IMPORTANCE_LOW),
      )
    }
    val open = PendingIntent.getActivity(
      this, 0,
      Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, CHANNEL_ID)
    else @Suppress("DEPRECATION") Notification.Builder(this)
    return builder
      .setContentTitle("NEXORA Live")
      .setContentText(text)
      .setSmallIcon(R.drawable.ic_stat_live)
      .setContentIntent(open)
      .setOngoing(true)
      .build()
  }

  companion object {
    private const val CHANNEL_ID = "live"
    private const val NOTIFICATION_ID = 7
    private const val EXTRA_TEXT = "text"
    private const val EXTRA_SCREEN = "screen"

    /** True once the service runs as a screen-capture service (needed before using MediaProjection). */
    @Volatile var projectionReady = false
      private set

    fun start(context: Context, text: String, screen: Boolean = false) {
      val i = Intent(context, LiveService::class.java).putExtra(EXTRA_TEXT, text).putExtra(EXTRA_SCREEN, screen)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(i) else context.startService(i)
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, LiveService::class.java))
    }
  }
}
