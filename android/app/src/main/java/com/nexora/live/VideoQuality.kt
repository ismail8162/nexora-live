package com.nexora.live

import android.content.Context

/**
 * Video settings chosen in the web app. Keep the table in step with BITRATE_KBPS in web/src/lib/settings.ts.
 *
 * auto   = 720p 30fps; the bitrate moves between AUTO_MIN and AUTO_MAX with the network.
 * manual = fixed size, fps and bitrate.
 */
data class VideoQuality(val auto: Boolean, val height: Int, val fps: Int) {

  val width: Int get() = SIZES[height] ?: 1280

  /** Video bitrate in bits per second (the starting/maximum value in auto mode). */
  val bitrate: Int
    get() = if (auto) AUTO_MAX_BPS else (TABLE_KBPS[height]?.get(fps) ?: 2500) * 1000

  val mode: String get() = if (auto) "auto" else "manual"

  fun save(context: Context) {
    prefs(context).edit().putBoolean("auto", auto).putInt("height", height).putInt("fps", fps).apply()
  }

  companion object {
    /** Widths are multiples of 16 where possible; some phone encoders need that. */
    val SIZES = mapOf(240 to 432, 360 to 640, 480 to 848, 720 to 1280, 1080 to 1920)
    val TABLE_KBPS = mapOf(
      240 to mapOf(30 to 400, 60 to 600),
      360 to mapOf(30 to 800, 60 to 1200),
      480 to mapOf(30 to 1200, 60 to 1800),
      720 to mapOf(30 to 2500, 60 to 3800),
      1080 to mapOf(30 to 4500, 60 to 6000),
    )
    const val AUTO_MAX_BPS = 3_000_000
    const val AUTO_MIN_BPS = 500_000

    val AUTO = VideoQuality(auto = true, height = 720, fps = 30)
    val SAFE = VideoQuality(auto = false, height = 720, fps = 30)

    /** Builds a valid setting from web input; anything unknown becomes Auto. */
    fun from(mode: String, height: Int, fps: Int): VideoQuality {
      if (mode != "manual") return AUTO
      if (height !in SIZES || fps !in setOf(30, 60)) return AUTO
      return VideoQuality(auto = false, height = height, fps = fps)
    }

    fun load(context: Context): VideoQuality {
      val p = prefs(context)
      if (!p.contains("height")) return AUTO
      return from(if (p.getBoolean("auto", true)) "auto" else "manual", p.getInt("height", 720), p.getInt("fps", 30))
    }

    private fun prefs(context: Context) = context.getSharedPreferences("nxl_video", Context.MODE_PRIVATE)
  }
}
