//
//  MediaCapabilitiesTest.kt
//  thryft-video-export
//
//  The capability decision, exercised against described devices. No handset is
//  involved: the inventory is written here and the size answer is supplied, which
//  is exactly what the pure decision needs to be testable.
//

package com.margelo.nitro.videoexport

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaCapabilitiesTest {

  private val hevcTrack = SourceTrack("video/hevc", 1920, 1080)
  private val avcTrack = SourceTrack("video/avc", 1280, 720)
  private val aacTrack = SourceTrack("audio/mp4a-latm", 0, 0)

  private fun component(name: String, mime: String, software: Boolean = false) =
    MediaComponent(name, mime, software)

  // MARK: - Decoding

  @Test
  fun refusesAFormatTheDeviceHasNoDecoderFor() {
    val device = listOf(component("c2.android.avc.decoder", "video/avc"))
    val plan = MediaCapabilities.decideDecode(device, hevcTrack)

    assertTrue("expected NoDecoder, got $plan", plan is DecodePlan.NoDecoder)
    assertEquals("video/hevc", (plan as DecodePlan.NoDecoder).mimeType)
    val (reason, detail) = MediaCapabilities.describe(plan)
    assertEquals("codec_unavailable", reason.code)
    assertTrue("detail should name the format: $detail", detail.contains("video/hevc"))
  }

  @Test
  fun prefersTheHardwareDecoderWhenBothExist() {
    val device = listOf(
      component("c2.android.hevc.decoder", "video/hevc", software = true),
      component("c2.qti.hevc.decoder", "video/hevc"),
    )
    val plan = MediaCapabilities.decideDecode(device, hevcTrack)

    assertTrue(plan is DecodePlan.Available)
    plan as DecodePlan.Available
    assertEquals("c2.qti.hevc.decoder", plan.decoderName)
    assertFalse("a hardware component must not be reported as a fallback", plan.softwareFallback)
  }

  @Test
  fun stillAcceptsASoftwareDecoderButRecordsThatItHappened() {
    // Declining a software decoder would refuse exports that do complete. The
    // reason an export is slow has to survive into the log instead.
    val device = listOf(component("c2.android.hevc.decoder", "video/hevc", software = true))
    val plan = MediaCapabilities.decideDecode(device, hevcTrack)

    assertTrue(plan is DecodePlan.Available)
    plan as DecodePlan.Available
    assertEquals("c2.android.hevc.decoder", plan.decoderName)
    assertTrue(plan.softwareFallback)
  }

  @Test
  fun hardwareIsNotPreferredOverAHardwareComponentThatCannotTakeTheSize() {
    // Order matters here: the hardware component is first in the list and is
    // rejected by the device's own answer, so the decision must move on rather
    // than pick the first entry it liked for the format.
    val device = listOf(
      component("hw.max1080", "video/avc"),
      component("hw.full", "video/avc"),
    )
    val plan = MediaCapabilities.decideDecode(device, avcTrack) { _, component ->
      component.name != "hw.max1080"
    }
    assertTrue(plan is DecodePlan.Available)
    assertEquals("hw.full", (plan as DecodePlan.Available).decoderName)
  }

  @Test
  fun reportsASizeWallWithTheNumberItExamined() {
    val device = listOf(
      component("hw.a", "video/hevc"),
      component("sw.b", "video/hevc", software = true),
    )
    val plan = MediaCapabilities.decideDecode(device, hevcTrack) { _, _ -> false }

    assertTrue(plan is DecodePlan.SizeUnsupported)
    plan as DecodePlan.SizeUnsupported
    assertEquals(2, plan.candidates)
    val (reason, detail) = MediaCapabilities.describe(plan)
    assertEquals("decoder_resolution_unavailable", reason.code)
    assertTrue(detail.contains("1920x1080"))
    assertTrue("the count belongs in the log line: $detail", detail.contains("2 components"))
  }

  @Test
  fun aSizeAnswerThatIsNotAvailableIsNotATreatedAsAWall() {
    // MediaCapabilities.decideDecode's default is "yes": an unknown answer must
    // not become a refusal the device may not have given.
    val plan = MediaCapabilities.decideDecode(
      listOf(component("c2.qti.avc.decoder", "video/avc")),
      avcTrack,
    )
    assertTrue(plan is DecodePlan.Available)
  }

  @Test
  fun decodingIsDecidedPerTrackAndNotPerFile() {
    // A device with a video decoder and no audio decoder is a real combination
    // (an AC3-only clip on a phone without AC3 decode), and the reason has to
    // name the track that is missing, not the container.
    val device = listOf(component("c2.android.avc.decoder", "video/avc"))
    assertTrue(MediaCapabilities.decideDecode(device, avcTrack) is DecodePlan.Available)
    val audio = MediaCapabilities.decideDecode(device, aacTrack)
    assertTrue(audio is DecodePlan.NoDecoder)
    assertEquals("audio/mp4a-latm", (audio as DecodePlan.NoDecoder).mimeType)
  }

  // MARK: - Encoding

  @Test
  fun refusesWhenNoVideoEncoderTakesTheRequestedSize() {
    val device = listOf(
      component("c2.android.avc.encoder", "video/avc"),
      component("c2.android.aac.encoder", "audio/mp4a-latm"),
    )
    val plan = MediaCapabilities.decideVideoEncoder(device, 3840, 2160) { _, _ -> false }

    assertTrue(plan is EncodePlan.NoEncoderAtSize)
    plan as EncodePlan.NoEncoderAtSize
    assertEquals(1, plan.considered)
    val (reason, detail) = MediaCapabilities.describe(plan)
    assertEquals("encoder_unavailable", reason.code)
    assertTrue(detail.contains("3840x2160"))
  }

  @Test
  fun audioEncodersDoNotCountAsVideoEncoders() {
    val plan = MediaCapabilities.decideVideoEncoder(
      listOf(component("c2.android.aac.encoder", "audio/mp4a-latm")),
      1280,
      720,
    )
    assertTrue(plan is EncodePlan.NoEncoderAtSize)
    assertEquals("no video encoder was examined: $plan", 0, (plan as EncodePlan.NoEncoderAtSize).considered)
  }

  @Test
  fun prefersTheHardwareEncoderAndNamesTheCodecItChoseForTheLog() {
    val plan = MediaCapabilities.decideVideoEncoder(
      listOf(
        component("c2.android.avc.encoder", "video/avc", software = true),
        component("c2.qti.avc.encoder", "video/avc"),
      ),
      1280,
      720,
    )
    assertTrue(plan is EncodePlan.Available)
    plan as EncodePlan.Available
    assertEquals("c2.qti.avc.encoder", plan.encoderName)
    val (_, detail) = MediaCapabilities.describe(plan)
    assertTrue("the codec Media3 ends up using is not decided here; the log says who: $detail",
      detail.contains("video/avc"))
  }

  // MARK: - The seam

  @Test
  fun reasonCodesAreTheStablePartOfTheContract() {
    // The front end maps these strings. Prose changes; these do not.
    assertEquals("codec_unavailable", CapabilityReason.NO_DECODER.code)
    assertEquals("decoder_resolution_unavailable", CapabilityReason.DECODE_SIZE.code)
    assertEquals("encoder_unavailable", CapabilityReason.NO_ENCODER.code)
  }

  @Test
  fun aDecodableTrackDescribesWhatWillRunRatherThanAProblem() {
    val plan = MediaCapabilities.decideDecode(
      listOf(component("c2.qti.avc.decoder", "video/avc")),
      avcTrack,
    )
    val (reason, detail) = MediaCapabilities.describe(plan)
    assertEquals("codec_unavailable", reason.code)
    assertTrue("an accepted plan names what runs: $detail", detail.startsWith("decoded by"))
  }
}
