package com.nexora.live

import android.content.Context
import android.content.pm.PackageManager
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import com.pedro.encoder.input.sources.video.Camera2Source
import com.pedro.library.generic.GenericStream
import org.json.JSONObject
import kotlin.math.roundToInt

/**
 * Zoom, torch, focus, exposure and stabilization for the current camera.
 * The camera forgets these when it restarts (switching camera, changing quality), so
 * [reapply] puts exposure and stabilization back after each start.
 */
class CameraControls(private val context: Context, private val stream: GenericStream) {

  private val source get() = stream.videoSource as? Camera2Source

  var zoom = 1f; private set
  var zoomMin = 1f; private set
  var zoomMax = 1f; private set
  var torch = false; private set
  var autoFocus = true; private set
  /** -100..100, 0 = camera's own choice. */
  var exposure = 0; private set
  var stabilization = false; private set
  var facingBack = true

  private val hasFlash = context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_FLASH)
  val torchAvailable get() = hasFlash && facingBack

  /** Call shortly after the camera (re)starts. Returns false if the camera is not running yet. */
  fun reapply(): Boolean {
    val s = source ?: return false
    if (!s.isRunning()) return false
    runCatching {
      val r = s.getZoomRange()
      zoomMin = r.lower
      zoomMax = r.upper
    }
    zoom = runCatching { s.getZoom() }.getOrDefault(zoomMin)
    // Coming back from the background the camera kept running, so read what it is doing now.
    torch = runCatching { s.isLanternEnabled() }.getOrDefault(false)
    autoFocus = runCatching { s.isAutoFocusEnabled() }.getOrDefault(true)
    if (exposure != 0) setExposure(exposure)
    if (stabilization) setStabilization(true)
    return true
  }

  fun setZoom(level: Float) {
    val s = source ?: return
    val z = level.coerceIn(zoomMin, zoomMax)
    runCatching { s.setZoom(z) }
    zoom = z
  }

  fun setTorch(on: Boolean): Boolean {
    val s = source ?: return false
    if (!torchAvailable) return false
    runCatching { if (on) s.enableLantern() else s.disableLantern() }
    torch = runCatching { s.isLanternEnabled() }.getOrDefault(false)
    return torch == on
  }

  fun setAutoFocus(on: Boolean) {
    val s = source ?: return
    runCatching { if (on) s.enableAutoFocus() else s.disableAutoFocus() }
    autoFocus = on
  }

  /** [fx], [fy]: 0..1 across the video picture. */
  fun focusAt(view: View, fx: Double, fy: Double) {
    val s = source ?: return
    val x = (fx.coerceIn(0.0, 1.0) * view.width).toFloat()
    val y = (fy.coerceIn(0.0, 1.0) * view.height).toFloat()
    val now = SystemClock.uptimeMillis()
    val ev = MotionEvent.obtain(now, now, MotionEvent.ACTION_DOWN, x, y, 0)
    runCatching { s.tapToFocus(view, ev) }
    ev.recycle()
    autoFocus = true
  }

  fun setExposure(value: Int) {
    val s = source ?: return
    val v = value.coerceIn(-100, 100)
    val range = runCatching {
      val id = s.getCurrentCameraId()
      context.getSystemService(CameraManager::class.java)
        .getCameraCharacteristics(id)
        .get(CameraCharacteristics.CONTROL_AE_COMPENSATION_RANGE)
    }.getOrNull()
    if (range != null) {
      val level = if (v >= 0) (v / 100f * range.upper).roundToInt() else (v / 100f * -range.lower).roundToInt()
      runCatching { s.setExposure(level) }
    }
    exposure = v
  }

  /** Optical stabilization when the phone has it, otherwise electronic. */
  fun setStabilization(on: Boolean): Boolean {
    val s = source ?: return false
    if (on) {
      val ok = runCatching { s.enableOpticalVideoStabilization() || s.enableVideoStabilization() }.getOrDefault(false)
      stabilization = ok
      return ok
    }
    runCatching { s.disableOpticalVideoStabilization() }
    runCatching { s.disableVideoStabilization() }
    stabilization = false
    return true
  }

  fun toJson(): JSONObject = JSONObject()
    .put("zoom", zoom.toDouble())
    .put("zoomMin", zoomMin.toDouble())
    .put("zoomMax", zoomMax.toDouble())
    .put("torch", torch)
    .put("torchAvailable", torchAvailable)
    .put("autoFocus", autoFocus)
    .put("exposure", exposure)
    .put("stabilization", stabilization)
}
