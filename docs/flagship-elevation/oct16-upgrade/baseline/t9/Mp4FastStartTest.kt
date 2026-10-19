//
//  Mp4FastStartTest.kt
//  thryft-video-export
//
//  Offline contract for the fast-start rewrite. Every fixture here is a
//  hand-built MP4, and every assertion reads the result back through its
//  own box parser — the test never borrows the implementation's scanner to
//  prove the implementation's scanner.
//
//  What the assertions are really protecting: a chunk offset that points at
//  the wrong bytes is not a cosmetic defect, it is a video that plays the
//  wrong frames or fails to play at all. So the checks do not stop at "the
//  moov moved"; they follow each offset to the byte it now addresses and
//  compare the payload.
//

package com.margelo.nitro.videoexport

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.charset.StandardCharsets

class Mp4FastStartTest {

  @JvmField
  @Rule
  val tmp: TemporaryFolder = TemporaryFolder()

  // MARK: - The property that matters

  @Test
  fun moovMovesAheadOfMdatAndEveryChunkOffsetStillAddressesItsOwnBytes() {
    val payload = ByteArray(4096) { (it % 251).toByte() }
    val ftyp = box("ftyp", ftypBody())
    val mdat = box("mdat", payload)
    // Where the media bytes actually sit in this layout: after ftyp and the
    // mdat header. The fixture derives it instead of hard-coding a number.
    val dataStart = ftyp.size + 8L
    val moov = moovWithChunkOffsets(entrySize = 4, offsets = listOf(dataStart))
    val file = fileOf(ftyp, mdat, moov)

    val originalBytes = file.readBytes()
    val outcome = Mp4FastStart.apply(file)

    assertTrue("expected Applied, got ${outcome.reason}", outcome is Mp4FastStart.Outcome.Applied)
    assertEquals(moov.size.toLong(), (outcome as Mp4FastStart.Outcome.Applied).shiftBytes)
    assertEquals("file length must not change", originalBytes.size.toLong(), file.length())

    assertEquals(listOf("ftyp", "moov", "mdat"), boxTypes(file))

    // Follow the offset to the byte it now names and compare the payload.
    val offset = chunkOffsets(file, "stco").single()
    val data = readAt(file, offset, payload.size)
    assertTrue("chunk offset $offset no longer addresses the mdat payload", data.contentEquals(payload))
  }

  @Test
  fun sixtyFourBitChunkOffsetsAreAdvancedToo() {
    val payload = ByteArray(2048) { ((it * 7) % 256).toByte() }
    val ftyp = box("ftyp", ftypBody())
    val mdat = box("mdat", payload)
    val dataStart = ftyp.size + 8L
    val moov = moovWithChunkOffsets(
      entrySize = 8,
      offsets = listOf(dataStart, dataStart + payload.size / 2),
    )
    val file = fileOf(ftyp, mdat, moov)

    val outcome = Mp4FastStart.apply(file)
    assertTrue("expected Applied, got ${outcome.reason}", outcome is Mp4FastStart.Outcome.Applied)

    assertEquals(listOf("ftyp", "moov", "mdat"), boxTypes(file))
    val offsets = chunkOffsets(file, "co64")
    assertEquals(2, offsets.size)
    assertTrue("64-bit offsets must also be advanced: $offsets", offsets[0] > dataStart)
    val half = payload.size / 2
    assertTrue("first chunk offset ${offsets[0]} does not address payload[0..$half]",
      readAt(file, offsets[0], half).contentEquals(payload.copyOfRange(0, half)))
    assertTrue("second chunk offset ${offsets[1]} does not address payload[$half..${payload.size}]",
      readAt(file, offsets[1], payload.size - half)
        .contentEquals(payload.copyOfRange(half, payload.size)))
  }

  // MARK: - Conservative refusals

  @Test
  fun aFileThatAlreadyStartsWithItsMoovIsNotTouchedAtAll() {
    val payload = ByteArray(1024) { it.toByte() }
    val ftyp = box("ftyp", ftypBody())
    val moov = moovWithChunkOffsets(4, listOf(ftyp.size + 8L))
    val file = fileOf(ftyp, moov, box("mdat", payload))
    val before = file.readBytes()

    val outcome = Mp4FastStart.apply(file)

    assertTrue(outcome is Mp4FastStart.Outcome.Unchanged)
    assertTrue(outcome.reason, outcome.reason.contains("already"))
    assertTrue("file must be byte-identical", file.readBytes().contentEquals(before))
  }

  @Test
  fun aFragmentedFileIsRefusedByNameOfTheBoxThatMadeItUnsafe() {
    val moov = moovWithChunkOffsets(4, listOf(16L))
    val file = fileOf(box("ftyp", ftypBody()), box("mdat", ByteArray(64)), moov, box("moof", ByteArray(24)))
    val before = file.readBytes()

    val outcome = Mp4FastStart.apply(file)

    assertTrue(outcome is Mp4FastStart.Outcome.Unchanged)
    assertTrue("reason should name the offending box: ${outcome.reason}", outcome.reason.contains("moof"))
    assertTrue(file.readBytes().contentEquals(before))
  }

  @Test
  fun aShiftThatWouldOverflowThirtyTwoBitOffsetsIsRefusedRatherThanSilentlyTruncated() {
    val moov = moovWithChunkOffsets(4, listOf(0xFFFF_FFF0L))
    val file = fileOf(box("ftyp", ftypBody()), box("mdat", ByteArray(64)), moov)
    val before = file.readBytes()

    val outcome = Mp4FastStart.apply(file)

    assertTrue("overflow must not be silently truncated: ${outcome.reason}",
      outcome is Mp4FastStart.Outcome.Unchanged)
    assertTrue(outcome.reason, outcome.reason.contains("32"))
    assertTrue(file.readBytes().contentEquals(before))
  }

  @Test
  fun inputThatIsNotAnMp4IsLeftAlone() {
    val junk = fileOf(ByteArray(96) { (it % 17).toByte() })
    val before = junk.readBytes()

    val outcome = Mp4FastStart.apply(junk)

    assertTrue(outcome is Mp4FastStart.Outcome.Unchanged)
    assertTrue("refusal must say why: ${outcome.reason}", outcome.reason.isNotBlank())
    assertTrue(junk.readBytes().contentEquals(before))
  }

  @Test
  fun aMediaFileWithoutAMoovIsRefusedRatherThanRewrittenBlindly() {
    // Valid boxes, but no moov: there is nothing that could be moved, and
    // no chunk offsets that could be corrected.
    val file = fileOf(box("ftyp", ftypBody()), box("mdat", ByteArray(128) { it.toByte() }))
    val before = file.readBytes()

    val outcome = Mp4FastStart.apply(file)

    assertTrue(outcome is Mp4FastStart.Outcome.Unchanged)
    assertTrue("reason should name moov: ${outcome.reason}", outcome.reason.contains("moov"))
    assertTrue(file.readBytes().contentEquals(before))
  }

  @Test
  fun paddingBeforeTheMediaDataSurvivesTheRewrite() {
    val payload = ByteArray(512) { ((it + 3) % 244).toByte() }
    val ftyp = box("ftyp", ftypBody())
    val free = box("free", ByteArray(16) { 0 })
    val mdat = box("mdat", payload)
    // free sits between ftyp and mdat, so the payload starts after both.
    val dataStart = ftyp.size + free.size + 8L
    val moov = moovWithChunkOffsets(4, listOf(dataStart))
    val file = fileOf(ftyp, free, mdat, moov)

    val outcome = Mp4FastStart.apply(file)
    assertTrue("expected Applied, got ${outcome.reason}", outcome is Mp4FastStart.Outcome.Applied)

    assertEquals(listOf("ftyp", "free", "moov", "mdat"), boxTypes(file))
    val offset = chunkOffsets(file, "stco").single()
    // Read the whole payload, not a prefix: a prefix match would also pass
    // if the offset pointed slightly into the media data.
    assertTrue("chunk offset $offset no longer addresses the mdat payload",
      readAt(file, offset, payload.size).contentEquals(payload))
  }

  // MARK: - Fixtures and readers (deliberately independent of Mp4FastStart)

  private fun fileOf(vararg boxes: ByteArray): java.io.File {
    val file = tmp.newFile("fixture-${System.nanoTime()}.mp4")
    file.outputStream().use { out -> boxes.forEach { out.write(it) } }
    return file
  }

  private fun box(type: String, body: ByteArray): ByteArray {
    val out = ByteBuffer.allocate(8 + body.size)
    out.putInt(8 + body.size)
    out.put(type.toByteArray(StandardCharsets.US_ASCII))
    out.put(body)
    return out.array()
  }

  /** FullBox body: version(1) + flags(3) + payload. */
  private fun fullBox(type: String, payload: ByteArray): ByteArray {
    return box(type, ByteArray(4) + payload)
  }

  private fun ftypBody(): ByteArray {
    // major brand + version + one compatible brand: enough to be a real ftyp.
    return "isom".toByteArray(StandardCharsets.US_ASCII) +
      ByteBuffer.allocate(4).putInt(512).array() +
      "isom".toByteArray(StandardCharsets.US_ASCII)
  }

  /** moov > trak > mdia > minf > stbl > (stco|co64) with the given offsets. */
  private fun moovWithChunkOffsets(entrySize: Int, offsets: List<Long>): ByteArray {
    val entries = ByteBuffer.allocate(offsets.size * entrySize)
    for (value in offsets) {
      if (entrySize == 4) entries.putInt(value.toInt()) else entries.putLong(value)
    }
    val table = fullBox(if (entrySize == 4) "stco" else "co64",
      ByteBuffer.allocate(4).putInt(offsets.size).array() + entries.array())
    val stbl = box("stbl", table)
    val minf = box("minf", stbl)
    val mdia = box("mdia", minf)
    val trak = box("trak", mdia)
    return box("moov", trak)
  }

  private fun boxTypes(file: java.io.File): List<String> {
    RandomAccessFile(file, "r").use { raf ->
      val types = ArrayList<String>()
      var pos = 0L
      val size = raf.length()
      while (pos < size) {
        val header = ByteArray(8)
        raf.seek(pos)
        raf.readFully(header)
        val declared = Integer.toUnsignedLong(
          ByteBuffer.wrap(header, 0, 4).int)
        types.add(String(header, 4, 4, StandardCharsets.US_ASCII))
        if (declared < 8L) break
        pos += declared
      }
      return types
    }
  }

  /** Finds the named sample-table box inside the moov region and decodes its entries. */
  private fun chunkOffsets(file: java.io.File, tableName: String): List<Long> {
    val bytes = file.readBytes()
    val moovStart = indexOfBox(bytes, 0, bytes.size, "moov")
      ?: throw AssertionError("no moov box in the rewritten file")
    val moovLength = Integer.toUnsignedLong(
      ByteBuffer.wrap(bytes, moovStart, 4).int).toInt()
    // indexOfBox reports the position whose +4 bytes spell the fourcc, which
    // is the box start: header size at +0, fourcc at +4, FullBox
    // version/flags at +8, entry_count at +12, entries at +16.
    val tableStart = indexOfBox(bytes, moovStart + 8, moovStart + moovLength, tableName)
      ?: throw AssertionError("no $tableName inside moov")
    val entryCount = Integer.toUnsignedLong(
      ByteBuffer.wrap(bytes, tableStart + 12, 4).int).toInt()
    val entrySize = if (tableName == "co64") 8 else 4
    val buffer = ByteBuffer.wrap(bytes, tableStart + 16, entryCount * entrySize)
    val values = ArrayList<Long>()
    repeat(entryCount) {
      values.add(if (entrySize == 4) Integer.toUnsignedLong(buffer.int) else buffer.long)
    }
    return values
  }

  private fun indexOfBox(bytes: ByteArray, from: Int, to: Int, type: String): Int? {
    val needle = type.toByteArray(StandardCharsets.US_ASCII)
    var pos = from
    while (pos + 8 <= to) {
      var matched = true
      for (i in 0 until 4) {
        if (bytes[pos + 4 + i] != needle[i]) { matched = false; break }
      }
      if (matched) return pos
      pos += 1
    }
    return null
  }

  private fun readAt(file: java.io.File, offset: Long, count: Int): ByteArray {
    RandomAccessFile(file, "r").use { raf ->
      raf.seek(offset)
      val out = ByteArray(count)
      raf.readFully(out)
      return out
    }
  }
}
