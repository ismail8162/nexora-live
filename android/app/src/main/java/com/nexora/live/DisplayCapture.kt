package com.nexora.live

import android.app.Activity
import android.app.Presentation
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.ColorDrawable
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import java.nio.ByteBuffer

/**
 * Shows one view on a private virtual display of our own (never seen, no permission needed) and
 * reads back what the GPU drew there.
 *
 * This is the normal, on-screen way a WebView is drawn, so the page looks exactly as in a browser.
 * Drawing a WebView that is never on screen with draw(Canvas) instead got animations, blurred
 * glass, cards and the like wrong on the owner's phone (the scoreboard strip was drawn squashed).
 *
 * Throws when this phone cannot make the display; the caller then draws the old way.
 */
class DisplayCapture(activity: Activity, private val view: View, name: String, width: Int, height: Int, onDrawn: () -> Unit = {}) {
  private val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
  private val display: VirtualDisplay
  private val presentation: Presentation
  private val h = height
  private var copy: ByteBuffer? = null
  private val started = SystemClock.uptimeMillis()

  /** The latest picture (may be a little wider than asked: rows can be padded). Null until the first one. */
  var frame: Bitmap? = null
    private set

  init {
    // told the moment the page draws something, so an animation is followed from its first picture
    reader.setOnImageAvailableListener({ onDrawn() }, Handler(Looper.getMainLooper()))
    val dm = activity.getSystemService(DisplayManager::class.java)
    val dpi = activity.resources.displayMetrics.densityDpi
    display = dm.createVirtualDisplay("nexora-$name", width, height, dpi, reader.surface, 0)
      ?: run {
        reader.close()
        throw IllegalStateException("no virtual display")
      }
    try {
      presentation = Presentation(activity, display.display).apply {
        window?.apply {
          setBackgroundDrawable(ColorDrawable(Color.TRANSPARENT))
          setFormat(PixelFormat.TRANSLUCENT)
          addFlags(
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
              WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE or
              WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
          )
        }
        (view.parent as? ViewGroup)?.removeView(view)
        view.setLayerType(View.LAYER_TYPE_NONE, null)
        setContentView(
          FrameLayout(context).apply {
            setBackgroundColor(Color.TRANSPARENT)
            addView(view, FrameLayout.LayoutParams(width, height))
          },
        )
        show()
      }
    } catch (e: Exception) {
      (view.parent as? ViewGroup)?.removeView(view)
      display.release()
      reader.close()
      throw e
    }
  }

  /** Takes the newest picture if there is one; true when [frame] changed. */
  fun pull(): Boolean {
    val image = runCatching { reader.acquireLatestImage() }.getOrNull() ?: return false
    try {
      val plane = image.planes[0]
      val src = plane.buffer
      val w = plane.rowStride / plane.pixelStride
      val bytes = w * h * 4
      val buf = copy?.takeIf { it.capacity() == bytes } ?: ByteBuffer.allocateDirect(bytes).also { copy = it }
      buf.clear()
      src.limit(minOf(src.limit(), bytes))
      buf.put(src)
      buf.rewind()
      val bmp = frame?.takeIf { it.width == w } ?: Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { frame = it }
      bmp.copyPixelsFromBuffer(buf)
      return true
    } catch (_: Exception) {
      return false
    } finally {
      image.close()
    }
  }

  /** Nothing ever arrived, though the page has had time to draw. */
  fun silent(afterMs: Long) = frame == null && SystemClock.uptimeMillis() - started > afterMs

  /** All four corners solid: this phone fills the display instead of keeping it see-through. */
  fun opaqueCorners(width: Int): Boolean {
    val f = frame ?: return false
    val xs = intArrayOf(0, minOf(width, f.width) - 1)
    val ys = intArrayOf(0, h - 1)
    return xs.all { x -> ys.all { y -> Color.alpha(f.getPixel(x, y)) == 255 } }
  }

  fun release() {
    runCatching { presentation.dismiss() }
    (view.parent as? ViewGroup)?.removeView(view)
    runCatching { display.release() }
    runCatching { reader.close() }
  }
}
