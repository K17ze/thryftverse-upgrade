//
//  ExportOutputVerificationTest.kt
//  thryft-video-export
//
//  What may be called a successful export. The point of these cases is the one
//  the pipeline used to get wrong: a file that reports nothing was returned as a
//  result with 0 for width, height and duration, and every layer above it treated
//  that as an export that happened.
//

package com.margelo.nitro.videoexport

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ExportOutputVerificationTest {

  @Test
  fun acceptsAFileThatDescribesAVideo() {
    val verdict = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 1_048_576, width = 1080, height = 1920, durationMs = 8_400L)
    assertTrue(verdict is OutputVerdict.Accept)
    verdict as OutputVerdict.Accept
    assertEquals(1080, verdict.width)
    assertEquals(1920, verdict.height)
    assertEquals(8_400L, verdict.durationMs)
  }

  @Test
  fun aFileThatIsNotThereIsNotASuccess() {
    val verdict = ExportOutputVerification.verdict(
      fileExists = false, sizeBytes = 0L, width = null, height = null, durationMs = null)
    assertTrue(verdict is OutputVerdict.Reject)
    assertTrue((verdict as OutputVerdict.Reject).reason.contains("left no file"))
  }

  @Test
  fun anEmptyFileIsNotASuccess() {
    val verdict = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 0L, width = null, height = null, durationMs = null)
    assertTrue(verdict is OutputVerdict.Reject)
    assertTrue((verdict as OutputVerdict.Reject).reason.contains("empty file"))
  }

  @Test
  fun aFileWithNoReadableVideoTrackIsRefusedWithItsSizeInIt() {
    // The case a truncated MediaMuxer output produces: bytes on disk, no track a
    // reader can describe. The byte count belongs in the reason because it is the
    // difference between a truncated write and an unreadable container.
    val verdict = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 2_048L, width = null, height = null, durationMs = null)
    assertTrue(verdict is OutputVerdict.Reject)
    val reason = (verdict as OutputVerdict.Reject).reason
    assertTrue(reason.contains("video track"))
    assertTrue(reason.contains("2048"))
    assertTrue(reason.contains("unreadable"))
  }

  @Test
  fun zeroWidthFromAFileThatHasBytesIsRefused() {
    val verdict = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 4_096L, width = 0, height = 1080, durationMs = 1_000L)
    assertTrue(verdict is OutputVerdict.Reject)
  }

  @Test
  fun aTrackWithNoLengthIsRefusedBecauseNothingPlays() {
    val verdict = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 1_048_576L, width = 1280, height = 720, durationMs = 0L)
    assertTrue(verdict is OutputVerdict.Reject)
    val reason = (verdict as OutputVerdict.Reject).reason
    assertTrue(reason.contains("1280x720"))
    assertTrue(reason.contains("0 ms"))
  }

  @Test
  fun aDurationTheReaderWouldNotSayIsRefusedRatherThanReportedAsUnknown() {
    val verdict = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 1_048_576L, width = 1280, height = 720, durationMs = null)
    assertTrue(verdict is OutputVerdict.Reject)
    assertTrue((verdict as OutputVerdict.Reject).reason.contains("unreadable"))
  }

  @Test
  fun theRejectionSaysWhichPartFailedAndNotThatSomethingFailed() {
    // These strings reach the error detail and the log. "Export failed" would be
    // true of every case here and useful in none of them.
    val truncated = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 512L, width = 1280, height = 720, durationMs = null)
    val empty = ExportOutputVerification.verdict(
      fileExists = true, sizeBytes = 0L, width = 1280, height = 720, durationMs = 1_000L)
    assertTrue(truncated is OutputVerdict.Reject && empty is OutputVerdict.Reject)
    assertTrue((truncated as OutputVerdict.Reject).reason != (empty as OutputVerdict.Reject).reason)
  }
}
