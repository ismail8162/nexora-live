package com.nexora.live

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import com.pedro.encoder.Frame
import com.pedro.encoder.input.audio.GetMicrophoneData
import com.pedro.encoder.input.sources.audio.AudioSource
import com.pedro.encoder.input.sources.audio.MicrophoneSource
import java.nio.ByteOrder
import kotlin.math.min

/**
 * Background music for the stream: decodes a song the user picked (their own or royalty-free)
 * to PCM and mixes it into the microphone sound, so viewers hear both. Nothing plays on the
 * phone speaker (that would echo back into the mic).
 *
 * The decoder thread fills a ring buffer; the microphone thread takes exactly as much as it
 * needs for each mic frame, so the music runs at real speed only while the mic is running
 * (live or recording) and waits otherwise.
 */
class MusicDecoder(
  private val context: Context,
  private val onEnded: () -> Unit,
  private val onError: (String) -> Unit,
) {
  private val lock = Object()
  private val ring = ShortArray(RING_SAMPLES)
  private var readPos = 0
  private var count = 0
  private var thread: Thread? = null
  @Volatile private var running = false
  @Volatile private var decodeFinished = false

  /** Output format, set from the microphone configuration. */
  @Volatile var outRate = 44_100
  @Volatile var outChannels = 2

  /** 0..1 */
  @Volatile var volume = 0.4f
  @Volatile var loop = true
  @Volatile var playingId: String = ""; private set

  fun play(id: String, uri: Uri) {
    stop()
    running = true
    decodeFinished = false
    playingId = id
    thread = Thread({ decode(uri) }, "nxl-music").apply {
      isDaemon = true
      start()
    }
  }

  fun stop() {
    running = false
    synchronized(lock) { lock.notifyAll() }
    thread?.join(800)
    thread = null
    playingId = ""
    synchronized(lock) {
      readPos = 0
      count = 0
    }
  }

  /** Mic thread: adds the music to 16-bit PCM in place. */
  fun mixInto(buf: ByteArray, offset: Int, size: Int) {
    if (playingId.isEmpty()) return
    val vol = volume
    var finished = false
    synchronized(lock) {
      val n = min(size / 2, count)
      var r = readPos
      var idx = offset
      for (i in 0 until n) {
        val mic = (buf[idx].toInt() and 0xff) or (buf[idx + 1].toInt() shl 8)
        val mixed = (mic + ring[r] * vol).toInt().coerceIn(-32768, 32767)
        buf[idx] = mixed.toByte()
        buf[idx + 1] = (mixed shr 8).toByte()
        idx += 2
        r = if (r + 1 == RING_SAMPLES) 0 else r + 1
      }
      readPos = r
      count -= n
      lock.notifyAll()
      if (decodeFinished && count == 0) finished = true
    }
    if (finished && playingId.isNotEmpty()) {
      playingId = ""
      onEnded()
    }
  }

  private fun push(samples: ShortArray, n: Int) {
    var i = 0
    synchronized(lock) {
      while (i < n && running) {
        while (count == RING_SAMPLES && running) lock.wait(200)
        if (!running) return
        val k = min(RING_SAMPLES - count, n - i)
        var w = (readPos + count) % RING_SAMPLES
        for (j in 0 until k) {
          ring[w] = samples[i + j]
          w = if (w + 1 == RING_SAMPLES) 0 else w + 1
        }
        count += k
        i += k
      }
    }
  }

  private fun decode(uri: Uri) {
    val extractor = MediaExtractor()
    var codec: MediaCodec? = null
    try {
      extractor.setDataSource(context, uri, null)
      val track = (0 until extractor.trackCount).firstOrNull {
        extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true
      } ?: throw IllegalArgumentException("no audio")
      val format = extractor.getTrackFormat(track)
      extractor.selectTrack(track)
      val c = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
      codec = c
      c.configure(format, null, null, 0)
      c.start()

      var srcRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
      var srcChannels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
      var resampler = Resampler(srcRate, outRate)
      val info = MediaCodec.BufferInfo()
      var inputDone = false
      var pcm = ShortArray(0)
      var out = ShortArray(0)

      while (running) {
        if (!inputDone) {
          val i = c.dequeueInputBuffer(10_000)
          if (i >= 0) {
            val n = extractor.readSampleData(c.getInputBuffer(i)!!, 0)
            if (n < 0) {
              c.queueInputBuffer(i, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
              inputDone = true
            } else {
              c.queueInputBuffer(i, 0, n, extractor.sampleTime, 0)
              extractor.advance()
            }
          }
        }
        val o = c.dequeueOutputBuffer(info, 10_000)
        if (o == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
          srcRate = c.outputFormat.getInteger(MediaFormat.KEY_SAMPLE_RATE)
          srcChannels = c.outputFormat.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
          resampler = Resampler(srcRate, outRate)
          continue
        }
        if (o < 0) continue
        val bb = c.getOutputBuffer(o)!!
        bb.position(info.offset)
        bb.limit(info.offset + info.size)
        val sb = bb.order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
        val total = sb.remaining()
        if (pcm.size < total) pcm = ShortArray(total)
        sb.get(pcm, 0, total)
        c.releaseOutputBuffer(o, false)

        val frames = if (srcChannels > 0) total / srcChannels else 0
        val need = resampler.maxOut(frames) * outChannels
        if (out.size < need) out = ShortArray(need)
        val produced = resampler.process(pcm, frames, srcChannels, out, outChannels)
        push(out, produced * outChannels)

        if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) {
          if (loop && running) {
            extractor.seekTo(0, MediaExtractor.SEEK_TO_CLOSEST_SYNC)
            c.flush()
            inputDone = false
          } else {
            break
          }
        }
      }
      decodeFinished = true
    } catch (_: Exception) {
      if (running) {
        running = false
        playingId = ""
        onError("This audio file could not be played. Try an MP3 or M4A file.")
      }
    } finally {
      runCatching { codec?.stop() }
      runCatching { codec?.release() }
      runCatching { extractor.release() }
    }
  }

  /** Linear resampler + channel mapping, keeping its position between chunks. */
  private class Resampler(srcRate: Int, dstRate: Int) {
    private val step = srcRate.toDouble() / dstRate
    private var pos = 0.0
    private var carryL = 0f
    private var carryR = 0f
    private var hasCarry = false

    fun maxOut(frames: Int) = ((frames + 2) / step).toInt() + 2

    fun process(input: ShortArray, frames: Int, inCh: Int, out: ShortArray, outCh: Int): Int {
      if (frames <= 0) return 0
      val off = if (hasCarry) 1 else 0
      val total = frames + off
      fun left(i: Int): Float = if (i < off) carryL else input[(i - off) * inCh].toFloat()
      fun right(i: Int): Float = if (i < off) carryR else input[(i - off) * inCh + if (inCh > 1) 1 else 0].toFloat()
      var n = 0
      while (pos + 1 < total) {
        val i = pos.toInt()
        val f = (pos - i).toFloat()
        val l = left(i) + (left(i + 1) - left(i)) * f
        val r = right(i) + (right(i + 1) - right(i)) * f
        if (outCh == 2) {
          out[n * 2] = l.toInt().toShort()
          out[n * 2 + 1] = r.toInt().toShort()
        } else {
          out[n] = ((l + r) / 2).toInt().toShort()
        }
        n++
        pos += step
      }
      carryL = left(total - 1)
      carryR = right(total - 1)
      hasCarry = true
      pos -= (total - 1)
      return n
    }
  }

  private companion object {
    /** About 1.5 s of 44.1 kHz stereo. */
    const val RING_SAMPLES = 44_100 * 3
  }
}

/** The microphone, with the background music mixed in. Mute affects only the microphone. */
class MusicAudioSource(private val music: MusicDecoder) : AudioSource() {
  private val mic = MicrophoneSource()
  private val relay = object : GetMicrophoneData {
    override fun inputPCMData(frame: Frame) {
      music.mixInto(frame.buffer, frame.offset, frame.size)
      getMicrophoneData?.inputPCMData(frame)
    }
  }

  override fun create(sampleRate: Int, isStereo: Boolean, echoCanceler: Boolean, noiseSuppressor: Boolean): Boolean {
    music.outRate = sampleRate
    music.outChannels = if (isStereo) 2 else 1
    return mic.init(sampleRate, isStereo, echoCanceler, noiseSuppressor)
  }

  override fun start(getMicrophoneData: GetMicrophoneData) {
    this.getMicrophoneData = getMicrophoneData
    mic.start(relay)
  }

  override fun stop() {
    mic.stop()
    getMicrophoneData = null
  }

  override fun isRunning(): Boolean = mic.isRunning()

  override fun release() = mic.release()

  fun mute() = mic.mute()

  fun unMute() = mic.unMute()
}
