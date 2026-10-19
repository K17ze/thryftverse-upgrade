//
//  MediaCapabilities.kt
//  thryft-video-export
//
//  What this device can decode and encode, and what follows from that.
//
//  Why this exists as separate, dependency-free logic: the export pipeline asks
//  Media3 to decode a file it has never inspected. On a device with no decoder
//  for that format, or no decoder that will take its coded size, the request
//  fails partway through a multi-second export with a generic render error —
//  after the user has waited and the work has been spent. A wall known before
//  starting is a different product behaviour from a wall hit halfway: the first
//  can be stated plainly, the second cannot.
//
//  The reference point, from the pulled Snapchat artifact rather than from
//  assumption: that app ships its own decoder stack in native (libavcodec,
//  libavformat, libswscale, libavutil, a dav1d JNI binding for AV1, and libmesdk
//  for software encoding), so it does not depend on the handset to provide a
//  decoder for everything it handles. Thryftverse does not ship a bundled decoder
//  — a dependency and licensing decision this change deliberately does not make —
//  so the capability of the device in front of the app has to be read and stated
//  instead.
//
//  Nothing here touches Android. The inventory and the size answer come from
//  AndroidMediaCapabilities at run time; these functions decide over that
//  description, which is what makes the decision testable without a handset.
//

package com.margelo.nitro.videoexport

/** One decoder or encoder the device advertises. */
data class MediaComponent(
  val name: String,
  val mimeType: String,
  val softwareOnly: Boolean,
)

/** A track of the file we were asked to export, as stored in the container. */
data class SourceTrack(
  val mimeType: String,
  val codedWidth: Int,
  val codedHeight: Int,
) {
  /** Capability is judged against coded pixels. A frame flagged 90° is coded at
   *  its stored size, and that is what a decoder has to handle. */
  val isVideo: Boolean get() = mimeType.startsWith("video/")
}

/** The device, as described to the decision. */
data class Inventory(
  val decoders: List<MediaComponent>,
  val encoders: List<MediaComponent>,
)

sealed class DecodePlan {
  /** Decoding can run. [softwareFallback] means every decoder present for this
   *  format is a software one — usable, but worth recording when an export is
   *  slow, so the cause is known rather than guessed at. */
  data class Available(
    val decoderName: String,
    val softwareFallback: Boolean,
  ) : DecodePlan()

  data class NoDecoder(val mimeType: String) : DecodePlan()

  data class SizeUnsupported(
    val mimeType: String,
    val candidates: Int,
    val codedWidth: Int,
    val codedHeight: Int,
  ) : DecodePlan()
}

sealed class EncodePlan {
  data class Available(val encoderName: String, val mimeType: String) : EncodePlan()

  /** No video encoder on this device will produce this frame size. */
  data class NoEncoderAtSize(val considered: Int, val width: Int, val height: Int) : EncodePlan()
}

/** Machine-readable half of an unsupported export. The front end maps these to
 *  its own localised copy; the prose in the detail is for logs. */
enum class CapabilityReason(val code: String) {
  NO_DECODER("codec_unavailable"),
  DECODE_SIZE("decoder_resolution_unavailable"),
  NO_ENCODER("encoder_unavailable"),
}

object MediaCapabilities {

  /**
   * Answer for one track.
   *
   * [sizeAnswer] is the device's own reply about whether a component will take
   * these coded pixels — see AndroidMediaCapabilities. It defaults to "yes" so
   * the decision can be exercised without a handset, and so a missing answer
   * never becomes a wall on its own.
   *
   * Hardware is preferred over software: on a mid-range handset, software
   * decoding of a large clip is what makes an export crawl. Software is still
   * accepted — refusing it would reject exports that do complete — but the plan
   * records that it happened.
   */
  fun decideDecode(
    decoders: List<MediaComponent>,
    track: SourceTrack,
    sizeAnswer: (SourceTrack, MediaComponent) -> Boolean = { _, _ -> true },
  ): DecodePlan {
    val candidates = decoders.filter { it.mimeType == track.mimeType }
    if (candidates.isEmpty()) return DecodePlan.NoDecoder(track.mimeType)

    val ordered = candidates.filter { !it.softwareOnly }.ifEmpty { candidates }
    val fitting = ordered.firstOrNull { sizeAnswer(track, it) }
    if (fitting != null) {
      return DecodePlan.Available(
        decoderName = fitting.name,
        softwareFallback = fitting.softwareOnly,
      )
    }
    return DecodePlan.SizeUnsupported(
      mimeType = track.mimeType,
      candidates = candidates.size,
      codedWidth = track.codedWidth,
      codedHeight = track.codedHeight,
    )
  }

  /**
   * Prove that some video encoder on this device will produce this frame size.
   *
   * Deliberately not a codec choice. The pipeline never sets an output codec, so
   * Media3 picks one, and this code neither knows nor cares which. Asking for any
   * video encoder able to take the size is the weaker question, and the one whose
   * answer is safe: if nothing on the device can encode at that size, no codec
   * Media3 chooses will work either. Saying so before starting beats letting
   * Transformer discover it after the user has already waited.
   */
  fun decideVideoEncoder(
    encoders: List<MediaComponent>,
    width: Int,
    height: Int,
    sizeAnswer: (SourceTrack, MediaComponent) -> Boolean = { _, _ -> true },
  ): EncodePlan {
    val target = SourceTrack("video/", width, height)
    val candidates = encoders.filter { it.mimeType.startsWith("video/") }
    if (candidates.isEmpty()) return EncodePlan.NoEncoderAtSize(0, width, height)

    val ordered = candidates.filter { !it.softwareOnly }.ifEmpty { candidates }
    val fitting = ordered.firstOrNull { sizeAnswer(target, it) }
      ?: return EncodePlan.NoEncoderAtSize(ordered.size, width, height)
    return EncodePlan.Available(fitting.name, fitting.mimeType)
  }

  /** A reason in words, for the error detail and the log. Never shown as UI
   *  copy — that lives in the front end, in the user's language. */
  fun describe(plan: DecodePlan): Pair<CapabilityReason, String> = when (plan) {
    is DecodePlan.NoDecoder ->
      CapabilityReason.NO_DECODER to "this device has no decoder for ${plan.mimeType}"
    is DecodePlan.SizeUnsupported ->
      CapabilityReason.DECODE_SIZE to
        "no decoder for ${plan.mimeType} will take ${plan.codedWidth}x${plan.codedHeight} " +
          "(${plan.candidates} components examined)"
    is DecodePlan.Available ->
      CapabilityReason.NO_DECODER to "decoded by ${plan.decoderName}"
  }

  fun describe(plan: EncodePlan): Pair<CapabilityReason, String> = when (plan) {
    is EncodePlan.NoEncoderAtSize ->
      CapabilityReason.NO_ENCODER to
        "no video encoder on this device will produce ${plan.width}x${plan.height} " +
          "(${plan.considered} components examined)"
    is EncodePlan.Available ->
      CapabilityReason.NO_ENCODER to "encoded by ${plan.encoderName} (${plan.mimeType})"
  }
}
