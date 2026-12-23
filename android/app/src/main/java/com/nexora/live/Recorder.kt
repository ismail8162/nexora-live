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
  /** Size and frame rate of the video now; pieces of different kinds cannot become one file. */
  private val kind: () -> String,
  private val onChange: () -> Unit,
  private val onToast: (String, Boolean) -> Unit,
) {
  private val main = Handler(Looper.getMainLooper())
  private val io = Executors.newSingleThreadExecutor()
  /** One piece of the recording; a replay closes the piece being recorded so its end can be played. */
  private class Segment(val file: File, val startMs: Long, val kind: String) { var endMs = 0L }

  /** Finished pieces of the recording running now, oldest first. */
  private val segments = mutableListOf<Segment>()
  private var current: Segment? = null
  private var baseName = ""

  @Volatile var recording = false; private set
  @Volatile var since = 0L; private set
  /** Highlight marks of the recording running now (wall-clock ms). */
  private val marks = mutableListOf<Long>()
  val markCount: Int get() = synchronized(marks) { marks.size }

  /** Marks a highlight now. False when nothing is recording. */
  fun mark(): Boolean {
    if (!recording) return false
    synchronized(marks) { marks += System.currentTimeMillis() }
    onChange()
    return true
  }

  private fun dir(): File =
    (context.getExternalFilesDir(Environment.DIRECTORY_MOVIES) ?: context.filesDir).also { it.mkdirs() }

  private fun beginSegment(): Boolean {
    val f = File(dir(), "$baseName-part${segments.size + 1}.mp4")
    return try {
      stream.startRecord(f.absolutePath, listener = object : RecordController.Listener {
        override fun onStatusChange(status: RecordController.Status) {}
        override fun onError(e: Exception?) {
          main.post { onToast("Recording error. The part recorded so far is kept.", true) }
        }
      })
      current = Segment(f, System.currentTimeMillis(), kind())
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun endSegment(): Segment? {
    val s = current ?: return null
    runCatching { stream.stopRecord() }
    s.endMs = System.currentTimeMillis()
    current = null
    segments += s
    return s
  }

  fun start(): Boolean {
    if (recording || stream.isRecording) return true
    baseName = "NEXORA_" + SimpleDateFormat("yyyyMMdd_HHmmss", Locale.US).format(Date())
    segments.clear()
    synchronized(marks) { marks.clear() }
    if (!beginSegment()) {
      onToast("Could not start recording.", true)
      return false
    }
    recording = true
    since = System.currentTimeMillis()
    onChange()
    return true
  }

  /**
   * A clip of the last [seconds] for a replay. Closes the piece being recorded (so it can be read)
   * and starts the next piece at once; the full recording is joined again when recording stops.
   * [onReady] gets the clip on the main thread, or null when there is none.
   */
  fun replayClip(seconds: Int, onReady: (File?) -> Unit) {
    if (!recording) return onReady(null)
    val done = endSegment() ?: return onReady(null)
    if (!beginSegment()) {
      onToast("Recording could not go on after the replay; it is saved up to here.", true)
      stop()
      return onReady(null)
    }
    io.execute {
      val dur = HighlightCutter.durationUs(done.file)
      val out = File(dir(), "replay.mp4")
      val pieces = if (dur <= 0) 0 else runCatching {
        HighlightCutter.join(listOf(HighlightCutter.Part(done.file, listOf((dur - seconds * 1_000_000L).coerceAtLeast(0) to dur))), out)
      }.getOrDefault(0)
      main.post { onReady(if (pieces > 0) out else null) }
    }
  }

  /** Closes the piece being recorded, because the video is set up again; [goOn] records the next one. */
  fun cut() {
    if (recording) endSegment()
  }

  fun goOn() {
    if (!recording || current != null) return
    if (beginSegment()) return
    onToast("Recording could not go on after the change; it is saved up to here.", true)
    stop()
  }

  fun stop() {
    if (!recording) return
    endSegment()
    recording = false
    since = 0
    onChange()
    val parts = segments.toList()
    segments.clear()
    val cuts = synchronized(marks) { marks.toList().also { marks.clear() } }
    val name = baseName
    if (parts.isEmpty()) return
    io.execute {
      // one file for each stretch of the same size (normally one: quality is seldom changed on the way)
      val groups = mutableListOf<MutableList<Segment>>()
      for (p in parts) if (groups.lastOrNull()?.last()?.kind == p.kind) groups.last() += p else groups += mutableListOf(p)
      groups.forEachIndexed { i, g ->
        val own = cuts.filter { c -> g.any { c in it.startMs..it.endMs } }
        val n = if (groups.size == 1) name else "${name}_${i + 1}"
        if (own.isNotEmpty()) makeHighlights(n, g, own)
        publishFull(n, g)
      }
    }
  }

  /** One video of every marked moment, saved next to the full recording. */
  private fun makeHighlights(name: String, parts: List<Segment>, cuts: List<Long>) {
    main.post { onToast("Making highlights (${cuts.size} moments)…", false) }
    val pieces = parts.mapNotNull { s ->
      val inPart = cuts.filter { it in s.startMs..s.endMs }.map { it - s.startMs }
      if (inPart.isEmpty()) null else HighlightCutter.Part(s.file, HighlightCutter.highlightWindows(inPart))
    }
    val out = File(dir(), name.replace("NEXORA_", "NEXORA_Highlights_") + ".mp4")
    val clips = if (pieces.isEmpty()) 0 else runCatching { HighlightCutter.join(pieces, out) }.getOrDefault(0)
    if (clips > 0) publish(out, "Highlights saved ($clips clips): Gallery › Movies › NEXORA Live")
    else main.post { onToast("Could not make highlights from this recording.", true) }
  }

  /** The full recording as one file (pieces split by replays are joined back). */
  private fun publishFull(name: String, parts: List<Segment>) {
    val full = File(dir(), "$name.mp4")
    if (parts.size == 1) {
      if (!parts[0].file.renameTo(full)) return publish(parts[0].file)
      return publish(full)
    }
    val joined = runCatching { HighlightCutter.join(parts.map { HighlightCutter.Part(it.file, null) }, full) }.getOrDefault(0)
    if (joined > 0) {
      parts.forEach { it.file.delete() }
      publish(full)
    } else {
      parts.forEach { publish(it.file) } // could not join: keep every piece
    }
  }

  /** Copies the finished file into the shared Movies folder so it shows in the Gallery. */
  private fun publish(f: File, savedText: String = "Recording saved: Gallery › Movies › NEXORA Live") {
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
      if (ok) onToast(savedText, false)
      else onToast("Could not move the recording to the Gallery. It is kept inside the app's folder.", true)
    }
  }

  fun release() {
    stop()
    io.shutdown()
  }
}
