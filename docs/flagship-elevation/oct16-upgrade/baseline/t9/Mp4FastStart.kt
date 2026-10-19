//
//  Mp4FastStart.kt
//  thryft-video-export
//
//  Move the `moov` box ahead of the media data in the MP4s this module
//  produces, so playback can start from the head of the file.
//
//  Why this exists here and not as a library setting (measured against the
//  jars in the Gradle cache, not from documentation):
//    - `androidx.media3.muxer.Mp4Muxer.Builder` DOES have
//      `setAttemptStreamableOutputEnabled`, `setMp4AtFileParameters` and
//      `experimentalSetFreeSpaceAfterFileTypeBox`, in both 1.8.0 and 1.9.0.
//    - `Transformer.Builder` exposes no equivalent. Measured public setters:
//      audio/video mime type, portrait encoding, trim optimisation, MP4
//      edit-list trim, max frames in encoder, ensure-file-starts-on-video-
//      frame, max delay between muxer samples, and the component factories.
//    - `Transformer.Builder.setMuxerFactory` is public, but Transformer's
//      own `InAppMp4Muxer` wraps a `Mp4Muxer` built inside its factory
//      (its constructor is package-private), so handing over a factory means
//      giving up InAppMp4Muxer's metadata and duration handling.
//    - The remux path uses `android.media.MediaMuxer`, which has no fast-
//      start control at all.
//  So the rewrite happens once, after the file exists, for both paths. The
//  backend's own FFmpeg exports already pass `-movflags +faststart`; this
//  establishes the same property for files produced on the device.
//
//  Deliberately conservative: only files whose layout it can fully account
//  for are rewritten. Anything else is left byte-for-byte untouched and
//  reported through `Outcome.Unchanged(reason)` — a file that starts
//  playing later is acceptable, a file whose samples point at the wrong
//  bytes is not.
//
//  No Android APIs here on purpose: the algorithm is plain ISO BMFF byte
//  handling, so `Mp4FastStartTest` runs on a JVM without a device.
//

package com.margelo.nitro.videoexport

import java.io.File
import java.io.IOException
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.channels.FileChannel
import java.nio.charset.StandardCharsets
import java.nio.file.Files
import java.nio.file.StandardCopyOption

object Mp4FastStart {

  sealed interface Outcome {
    /** Human-readable explanation; safe to log, never user-facing copy. */
    val reason: String

    data class Applied(
      override val reason: String,
      /** Bytes every `stco`/`co64` entry was advanced by. */
      val shiftBytes: Long,
    ) : Outcome

    data class Unchanged(override val reason: String) : Outcome
  }

  /**
   * Box types that may sit before the `moov` box and be copied as-is.
   * `ftyp` is the file type header; `free`/`skip` are padding.
   */
  private val SAFE_BEFORE_MOOV = setOf("ftyp", "free", "skip")

  /**
   * Box types that may follow a moved `moov` without carrying absolute file
   * offsets of their own. `mdat` holds media bytes, and its data offsets
   * are reachable only through `stco`/`co64`, which this rewrite patches.
   */
  private val SAFE_AFTER_MOOV = setOf("mdat", "free", "skip")

  /** Container boxes that have to be walked to reach `stco`/`co64`. */
  private val CONTAINERS = setOf(
    "moov", "trak", "mdia", "minf", "stbl", "dinf", "edts", "udta", "mvex",
    "sinf", "schi",
  )

  /** Largest `moov` this rewrite will hold in memory. */
  private const val DEFAULT_MOOV_BYTE_LIMIT = 32 * 1024 * 1024

  /** Buffer for the parts of the file that are copied unchanged. */
  private const val COPY_BUFFER_BYTES = 1 shl 20

  private const val UNSIGNED_32_MAX = 0xFFFFFFFFL

  private data class Box(
    val type: String,
    val start: Long,
    /** Total box length including its own header. */
    val length: Long,
    /** 8 for a normal header, 16 when `size == 1` (64-bit largesize). */
    val headerSize: Int,
  ) {
    val end: Long get() = start + length
  }

  private class OffsetStats {
    var stco: Int = 0
    var co64: Int = 0
    var overflow: Boolean = false
  }

  // MARK: - Entry point

  fun apply(file: File): Outcome = apply(file, DEFAULT_MOOV_BYTE_LIMIT)

  /**
   * Rewrites [file] in place so that `moov` precedes `mdat`. Returns
   * [Outcome.Unchanged] — with the reason — when the file is not a plain,
   * non-fragmented MP4 this rewrite can account for; the file is then not
   * modified at all.
   */
  fun apply(file: File, moovByteLimit: Int): Outcome {
    if (!file.isFile) return Outcome.Unchanged("output file is not present")
    val fileSize = file.length()
    if (fileSize < 16) return Outcome.Unchanged("file is smaller than a box header")

    val boxes = ArrayList<Box>()
    var scanFailure: String? = null
    RandomAccessFile(file, "r").use { raf ->
      var pos = 0L
      while (pos < fileSize && scanFailure == null) {
        val box = readBoxHeader(raf, pos, fileSize)
        if (box == null) {
          scanFailure = "malformed box header at byte $pos"
          break
        }
        if (box.length <= 0L || box.end > fileSize) {
          scanFailure = "box '${box.type}' at byte $pos overruns the file"
          break
        }
        boxes.add(box)
        pos = box.end
      }
    }
    if (scanFailure != null) return Outcome.Unchanged(scanFailure)

    val moovPositions = ArrayList<Int>()
    for (i in boxes.indices) if (boxes[i].type == "moov") moovPositions.add(i)
    if (moovPositions.isEmpty()) {
      return Outcome.Unchanged("no moov box — not an MP4 this rewrite understands")
    }
    if (moovPositions.size > 1) return Outcome.Unchanged("more than one moov box")
    val moovIndex = moovPositions[0]
    val moov = boxes[moovIndex]

    var firstMdatIndex = -1
    for (i in boxes.indices) {
      if (boxes[i].type == "mdat") { firstMdatIndex = i; break }
    }
    if (firstMdatIndex < 0) return Outcome.Unchanged("no mdat box — nothing to precede")
    if (moovIndex < firstMdatIndex) {
      return Outcome.Unchanged("moov already precedes mdat — nothing to do")
    }

    // Boxes ahead of the first mdat are the file header and padding.
    for (i in 0 until firstMdatIndex) {
      val type = boxes[i].type
      if (!SAFE_BEFORE_MOOV.contains(type)) {
        return Outcome.Unchanged("box '$type' before mdat is not understood")
      }
    }
    // Everything from the first mdat to the moov is re-emitted after the
    // moov; it may only be media data and padding, because absolute file
    // offsets live only in stco/co64.
    for (i in firstMdatIndex until boxes.size) {
      if (i == moovIndex) continue
      val type = boxes[i].type
      if (!SAFE_AFTER_MOOV.contains(type)) {
        return Outcome.Unchanged(
          "box '$type' around moov is not understood (fragmented or extended layout)")
      }
    }

    val moovLength = moov.length
    if (moovLength > moovByteLimit) {
      return Outcome.Unchanged(
        "moov is ${moovLength}B, above the ${moovByteLimit}B in-memory limit")
    }

    val moovBytes = ByteArray(moovLength.toInt())
    RandomAccessFile(file, "r").use { raf ->
      raf.seek(moov.start)
      raf.readFully(moovBytes)
    }

    // Putting moov ahead of the first mdat advances every byte at or after
    // that point, so chunk offsets grow by exactly one moov.
    val shift = moovLength
    val stats = OffsetStats()
    if (!patchChunkOffsets(moovBytes, 0, moovBytes.size, shift, stats)) {
      return Outcome.Unchanged("moov box is malformed — chunk offsets were not rewritten")
    }
    if (stats.overflow) {
      return Outcome.Unchanged(
        "chunk offsets would exceed 32 bits after the shift; a stco-to-co64 upgrade is not performed")
    }
    if (stats.stco + stats.co64 == 0) {
      return Outcome.Unchanged("moov carries no stco/co64 — the rewrite would leave stale offsets")
    }

    val temp = File(file.parentFile, "${file.name}.faststart.tmp")
    try {
      RandomAccessFile(file, "r").use { source ->
        val sourceChannel = source.channel
        RandomAccessFile(temp, "rw").use { target ->
          val targetChannel = target.channel
          var written = 0L
          for (i in 0 until firstMdatIndex) {
            written += copyFrom(sourceChannel, boxes[i].start, boxes[i].length,
              targetChannel, written)
          }
          written += writeBytes(targetChannel, moovBytes, written)
          for (i in firstMdatIndex until boxes.size) {
            if (i == moovIndex) continue
            written += copyFrom(sourceChannel, boxes[i].start, boxes[i].length,
              targetChannel, written)
          }
          targetChannel.force(true)
        }
      }
      if (temp.length() != fileSize) {
        // A moved box does not change the file's length. If the length
        // changed, something was dropped or duplicated — and the offsets
        // just advanced would be wrong.
        return Outcome.Unchanged("rewritten size ${temp.length()} != original $fileSize")
      }
      if (!installReplaced(file, temp)) {
        return Outcome.Unchanged("rewritten file could not be installed")
      }
    } catch (e: IOException) {
      temp.delete()
      return Outcome.Unchanged("rewrite failed: ${e.javaClass.simpleName} ${e.message ?: ""}")
    }

    return Outcome.Applied(
      reason = "moov moved before mdat (${stats.stco} stco, ${stats.co64} co64 entries advanced)",
      shiftBytes = shift,
    )
  }

  // MARK: - Header scan

  private fun readBoxHeader(raf: RandomAccessFile, start: Long, fileSize: Long): Box? {
    if (fileSize - start < 8) return null
    raf.seek(start)
    val header = ByteArray(8)
    raf.readFully(header)
    val declared = u32(header, 0)
    val type = String(header, 4, 4, StandardCharsets.ISO_8859_1)
    if (!isFourcc(type)) return null
    if (declared == 1L) {
      if (fileSize - start < 16) return null
      val wide = ByteArray(8)
      raf.readFully(wide)
      val large = u64(wide, 0)
      if (large < 16L) return null
      return Box(type, start, large, 16)
    }
    if (declared == 0L) return Box(type, start, fileSize - start, 8)
    if (declared < 8L) return null
    return Box(type, start, declared, 8)
  }

  private fun isFourcc(value: String): Boolean {
    if (value.length != 4) return false
    for (ch in value.toCharArray()) {
      val ok = (ch in 'A'..'Z') || (ch in 'a'..'z') || (ch in '0'..'9')
      if (!ok) return false
    }
    return true
  }

  // MARK: - Offset patching

  /**
   * Walks the container boxes inside a `moov`, advancing every `stco` and
   * `co64` entry by [shift]. Returns false when a box's declared size
   * disagrees with its contents: that moov is not trustworthy enough to
   * rewrite.
   */
  private fun patchChunkOffsets(
    bytes: ByteArray,
    start: Int,
    limit: Int,
    shift: Long,
    stats: OffsetStats,
  ): Boolean {
    var pos = start
    while (pos < limit) {
      if (limit - pos < 8) return false
      val declared = u32(bytes, pos)
      val type = String(bytes, pos + 4, 4, StandardCharsets.ISO_8859_1)
      var headerSize = 8
      var end: Long = when {
        declared == 0L -> limit.toLong()
        declared == 1L -> {
          if (limit - pos < 16) return false
          headerSize = 16
          pos + u64(bytes, pos + 8)
        }
        declared < 8L -> return false
        else -> pos + declared
      }
      if (end > limit) return false
      if (type == "stco") {
        if (!patchEntries(bytes, pos + headerSize, end.toInt(), 4, shift, stats)) return false
      } else if (type == "co64") {
        if (!patchEntries(bytes, pos + headerSize, end.toInt(), 8, shift, stats)) return false
      } else if (CONTAINERS.contains(type)) {
        if (!patchChunkOffsets(bytes, pos + headerSize, end.toInt(), shift, stats)) return false
      }
      // Everything else inside a moov (mvhd, trak/tkhd, mdhd, stsd, stts,
      // stsz, stsc, ctts, elst, …) describes samples in time or size,
      // never in file bytes, so it is left alone.
      if (end <= pos) return false
      pos = end.toInt()
    }
    return pos == limit
  }

  /** Advances the entries of one `stco` (4-byte) or `co64` (8-byte) box. */
  private fun patchEntries(
    bytes: ByteArray,
    bodyStart: Int,
    boxEnd: Int,
    entrySize: Int,
    shift: Long,
    stats: OffsetStats,
  ): Boolean {
    // FullBox header: version(1) + flags(3), then entry_count(4).
    if (boxEnd - bodyStart < 8) return false
    val entryCount = u32(bytes, bodyStart + 4)
    if (entryCount <= 0L || entryCount > 1_000_000L) return false
    val dataStart = bodyStart + 8
    if (dataStart.toLong() + entryCount * entrySize != boxEnd.toLong()) return false
    var i = 0
    while (i < entryCount.toInt()) {
      val at = dataStart + i * entrySize
      val value = if (entrySize == 4) u32(bytes, at) else u64(bytes, at)
      val updated = value + shift
      if (entrySize == 4) {
        if (updated > UNSIGNED_32_MAX) {
          stats.overflow = true
          return true
        }
        putU32(bytes, at, updated)
      } else {
        putU64(bytes, at, updated)
      }
      i++
    }
    if (entrySize == 4) stats.stco += entryCount.toInt() else stats.co64 += entryCount.toInt()
    return true
  }

  // MARK: - File assembly

  private fun copyFrom(
    source: FileChannel,
    sourcePosition: Long,
    count: Long,
    target: FileChannel,
    targetPosition: Long,
  ): Long {
    val buffer = ByteBuffer.allocate(COPY_BUFFER_BYTES)
    var done = 0L
    while (done < count) {
      buffer.clear()
      val remaining = count - done
      buffer.limit(if (remaining < buffer.capacity().toLong()) remaining.toInt() else buffer.capacity())
      val read = source.read(buffer, sourcePosition + done)
      if (read <= 0) throw IOException("read stalled after $done of $count bytes")
      buffer.flip()
      done += writeBuffer(target, buffer, targetPosition + done)
    }
    return done
  }

  private fun writeBytes(target: FileChannel, bytes: ByteArray, targetPosition: Long): Long =
    writeBuffer(target, ByteBuffer.wrap(bytes), targetPosition)

  private fun writeBuffer(target: FileChannel, buffer: ByteBuffer, targetPosition: Long): Long {
    var written = 0L
    while (buffer.hasRemaining()) {
      val step = target.write(buffer, targetPosition + written)
      if (step <= 0) throw IOException("write stalled after $written bytes")
      written += step
    }
    return written
  }

  private fun installReplaced(target: File, temp: File): Boolean {
    return try {
      Files.move(temp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING)
      true
    } catch (_: Exception) {
      // Fallback: Android's java.nio.file support is a subset, and an
      // atomic move is not guaranteed there.
      target.delete() && temp.renameTo(target)
    }
  }

  // MARK: - Unsigned integer access

  private fun u32(bytes: ByteArray, at: Int): Long {
    return ((bytes[at].toLong() and 0xFFL) shl 24) or
      ((bytes[at + 1].toLong() and 0xFFL) shl 16) or
      ((bytes[at + 2].toLong() and 0xFFL) shl 8) or
      (bytes[at + 3].toLong() and 0xFFL)
  }

  private fun u64(bytes: ByteArray, at: Int): Long {
    var value = 0L
    for (i in 0 until 8) {
      value = (value shl 8) or (bytes[at + i].toLong() and 0xFFL)
    }
    return value
  }

  private fun putU32(bytes: ByteArray, at: Int, value: Long) {
    bytes[at] = ((value shr 24) and 0xFF).toByte()
    bytes[at + 1] = ((value shr 16) and 0xFF).toByte()
    bytes[at + 2] = ((value shr 8) and 0xFF).toByte()
    bytes[at + 3] = (value and 0xFF).toByte()
  }

  private fun putU64(bytes: ByteArray, at: Int, value: Long) {
    for (i in 0 until 8) {
      bytes[at + 7 - i] = ((value shr (8 * i)) and 0xFF).toByte()
    }
  }
}
