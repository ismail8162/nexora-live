package com.nexora.live

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/**
 * Cuts and joins MP4 recordings without re-encoding (fast, and the picture stays as recorded).
 * Used for: the highlights video (every marked moment), the replay clip (the last seconds), and
 * joining the parts of a recording that was split for replays back into one file.
 *
 * All parts must come from the same encoder (same size and codec), which is true for one recording.
 * Each piece starts on a video key frame at or before the asked start.
 */
object HighlightCutter {
  /** Highlights: this long before the scorer's tap (they tap a few seconds after the ball)… */
  const val BEFORE_MS = 18_000L
  /** …and this long after it. */
  const val AFTER_MS = 4_000L

  /** One source file and the pieces of it to keep, in microseconds; null keeps the whole file. */
  class Part(val file: File, val windowsUs: List<Pair<Long, Long>>?)

  /** Highlight windows (µs) for marks given in ms from the start of their file; overlapping ones joined. */
  fun highlightWindows(marksMs: List<Long>): List<Pair<Long, Long>> {
    val out = mutableListOf<Pair<Long, Long>>()
    for (mark in marksMs.sorted()) {
      val w = (mark - BEFORE_MS).coerceAtLeast(0) * 1000 to (mark + AFTER_MS) * 1000
      val last = out.lastOrNull()
      if (last != null && w.first <= last.second) out[out.size - 1] = last.first to maxOf(last.second, w.second)
      else out.add(w)
    }
    return out
  }

  /** Writes the pieces of [parts], one after another, to [out]. Returns how many pieces were written. */
  fun join(parts: List<Part>, out: File): Int {
    var muxer: MediaMuxer? = null
    var pieces = 0
    try {
      val m = MediaMuxer(out.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      muxer = m
      // output tracks by kind, taken from the first file that has them
      var outVideo = -1
      var outAudio = -1
      var started = false
      var outStartUs = 0L
      var maxSize = 1 shl 20
      for (part in parts) {
        if (!part.file.exists() || part.file.length() == 0L) continue
        val ex = MediaExtractor()
        try {
          ex.setDataSource(part.file.absolutePath)
          var inVideo = -1
          var inAudio = -1
          for (i in 0 until ex.trackCount) {
            val f = ex.getTrackFormat(i)
            val mime = f.getString(MediaFormat.KEY_MIME) ?: continue
            if (f.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) maxSize = maxOf(maxSize, f.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE))
            if (mime.startsWith("video/") && inVideo < 0) {
              inVideo = i
              if (!started) {
                outVideo = m.addTrack(f)
                if (f.containsKey(MediaFormat.KEY_ROTATION)) m.setOrientationHint(f.getInteger(MediaFormat.KEY_ROTATION))
              }
            } else if (mime.startsWith("audio/") && inAudio < 0) {
              inAudio = i
              if (!started) outAudio = m.addTrack(f)
            }
          }
          if (inVideo < 0) continue
          if (!started) {
            m.start()
            started = true
          }
          ex.selectTrack(inVideo)
          if (inAudio >= 0 && outAudio >= 0) ex.selectTrack(inAudio)
          val buf = ByteBuffer.allocate(maxSize)
          val info = MediaCodec.BufferInfo()
          val windows = part.windowsUs ?: listOf(0L to Long.MAX_VALUE)
          for ((startUs, endUs) in windows) {
            ex.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
            var firstUs = -1L
            var lastUs = 0L
            while (true) {
              val size = ex.readSampleData(buf, 0)
              if (size < 0) break
              val t = ex.sampleTime
              if (t > endUs) break
              val track = ex.sampleTrackIndex
              val isKey = ex.sampleFlags and MediaExtractor.SAMPLE_FLAG_SYNC != 0
              // every piece opens on a video key frame; audio before it is dropped
              if (firstUs < 0 && !(track == inVideo && isKey)) { ex.advance(); continue }
              if (firstUs < 0) firstUs = t
              if (t < firstUs) { ex.advance(); continue }
              val outTrack = if (track == inVideo) outVideo else if (track == inAudio) outAudio else -1
              if (outTrack >= 0) {
                info.set(0, size, outStartUs + (t - firstUs), if (isKey) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0)
                m.writeSampleData(outTrack, buf, info)
                lastUs = maxOf(lastUs, t)
              }
              ex.advance()
            }
            if (firstUs >= 0) {
              outStartUs += (lastUs - firstUs) + 40_000
              pieces++
            }
          }
        } finally {
          ex.release()
        }
      }
      return pieces
    } finally {
      runCatching { if (pieces > 0) muxer?.stop() }
      runCatching { muxer?.release() }
      if (pieces == 0) out.delete()
    }
  }

  /** Length of a recording in microseconds, 0 when unknown. */
  fun durationUs(f: File): Long {
    val ex = MediaExtractor()
    return try {
      ex.setDataSource(f.absolutePath)
      (0 until ex.trackCount).maxOfOrNull {
        val fmt = ex.getTrackFormat(it)
        if (fmt.containsKey(MediaFormat.KEY_DURATION)) fmt.getLong(MediaFormat.KEY_DURATION) else 0L
      } ?: 0L
    } catch (_: Exception) {
      0L
    } finally {
      ex.release()
    }
  }
}
