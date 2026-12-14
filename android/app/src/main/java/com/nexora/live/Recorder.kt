package com.nexora.live

import android.content.ContentValues
import android.content.Context
import android.media.MediaScannerConnection
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import com.pedro.library.base.recording.RecordController
import com.pedro.library.generic.GenericStream
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors

/**
 * Records the same picture that goes live (camera + filters + overlay) to an MP4 on the phone.
 * Works with or without a live stream. When it stops, the file is moved to
 * Gallery › Movies › NEXORA Live.
 */
class Recorder(
  private val context: Context,
  private val stream: GenericStream,
  private val onChange: () -> Unit,
  private val onToast: (String, Boolean) -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val io = Executors.newSingleThreadExecutor()
  private var file: File? = null

  @Volatile var recording = false; private set
  @Volatile var since = 0L; private set

  fun start(): Boolean {
    if (recording || stream.isRecording) return true
    val dir = context.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: context.filesDir
    dir.mkdirs()
    val name = "NEXORA_" + SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date()) + ".mp4"
    val f = File(dir, name)
    return try {
      stream.startRecord(f.absolutePath, listener = object : RecordController.Listener {
        override fun onStatusChange(status: RecordController.Status) {}
        override fun onError(e: Exception?) {
          main.post { onToast("Recording error. The part recorded so far is kept.", true) }
        }
      })
      file = f
      recording = true
      since = System.currentTimeMillis()
      onChange()
      true
    } catch (_: Exception) {
      onToast("Could not start recording.", true)
      false
    }
  }

  fun stop() {
    if (!recording) return
    runCatching { stream.stopRecord() }
    recording = false
    since = 0
    onChange()
    val f = file ?: return
    file = null
    io.execute { publish(f) }
  }

  /** Copies the finished file into the shared Movies folder so it shows in the Gallery. */
  private fun publish(f: File) {
    if (!f.exists() || f.length() == 0L) {
      main.post { onToast("Recording was empty and was not saved.", true) }
      return
    }
    val ok = runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        val values = ContentValues().apply {
          put(MediaStore.Video.Media.DISPLAY_NAME, f.name)
          put(MediaStore.Video.Media.MIME_TYPE, "video/mp4")
          put(MediaStore.Video.Media.RELATIVE_PATH, Environment.DIRECTORY_MOVIES + "/NEXORA Live")
          put(MediaStore.Video.Media.IS_PENDING, 1)
        }
        val resolver = context.contentResolver
        val uri = resolver.insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, values) ?: error("no uri")
        resolver.openOutputStream(uri)?.use { out -> f.inputStream().use { it.copyTo(out) } } ?: error("no stream")
        values.clear()
        values.put(MediaStore.Video.Media.IS_PENDING, 0)
        resolver.update(uri, values, null, null)
      } else {
        @Suppress("DEPRECATION")
        val dir = File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES), "NEXORA Live")
        dir.mkdirs()
        val dest = File(dir, f.name)
        f.copyTo(dest, overwrite = true)
        MediaScannerConnection.scanFile(context, arrayOf(dest.absolutePath), arrayOf("video/mp4"), null)
      }
      f.delete()
    }.isSuccess
    main.post {
      if (ok) onToast("Recording saved: Gallery › Movies › NEXORA Live", false)
      else onToast("Could not move the recording to the Gallery. It is kept inside the app's folder.", true)
    }
  }

  fun release() {
    stop()
    io.shutdown()
  }
}
