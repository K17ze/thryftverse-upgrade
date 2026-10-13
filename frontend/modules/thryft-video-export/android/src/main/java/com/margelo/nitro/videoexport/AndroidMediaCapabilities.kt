//
//  AndroidMediaCapabilities.kt
//  thryft-video-export
//
//  Reads what this handset actually offers, and asks it the size question
//  directly. Everything decided over this inventory lives in MediaCapabilities,
//  which is pure and unit-tested; this file only talks to Android.
//
//  API surface used here, all measured against android.jar (platform android-36):
//    MediaCodecList(REGULAR_CODECS) . getCodecInfos()                — API 21
//    MediaCodecInfo . getName / getCanonicalName / isAlias / isEncoder /
//                   getSupportedTypes / getCapabilitiesForType       — API 21
//    MediaCodecInfo . isHardwareAccelerated()                        — API 21
//    MediaCodecInfo . isSoftwareOnly()                               — API 29
//    MediaCodecInfo.CodecCapabilities . isFormatSupported(MediaFormat) — API 23
//  `getSupportedFormats()` is hidden in this platform; `getSupportedTypes()` is
//  the public one. There is also no public accessor for a component's maximum
//  width or height — CodecCapabilities exposes profileLevels,
//  getMaxSupportedInstances and isFormatSupported, nothing else size-shaped — so
//  "can this component take these coded pixels?" is asked of the component
//  itself rather than inferred from a table we would have to guess at.
//

package com.margelo.nitro.videoexport

import android.media.MediaCodecList
import android.media.MediaFormat
import android.os.Build
import android.util.Log

@androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)
object AndroidMediaCapabilities {

  private const val TAG = "ThryftVideoExport"

  /**
   * A device's components do not change while the process lives, so the
   * MediaCodecList walk happens once and is kept: the described inventory the
   * decision runs over, and the framework objects the size questions are asked
   * of. Two exports in a row must not re-enumerate the device between them.
   */
  @Volatile
  private var cachedInventory: Inventory? = null

  @Volatile
  private var cachedList: MediaCodecList? = null

  private fun codecList(): MediaCodecList {
    cachedList?.let { return it }
    val built = MediaCodecList(MediaCodecList.REGULAR_CODECS)
    cachedList = built
    return built
  }

  fun inventory(): Inventory {
    cachedInventory?.let { return it }
    val built = buildInventory(codecList())
    cachedInventory = built
    return built
  }

  private fun buildInventory(list: MediaCodecList): Inventory {
    val decoders = ArrayList<MediaComponent>()
    val encoders = ArrayList<MediaComponent>()
    for (info in list.codecInfos) {
      // Aliases are the same component under a second name; keeping them would
      // report one capability twice and make the chosen name arbitrary.
      if (info.isAlias) continue
      val softwareOnly = softwareOnly(info)
      for (mime in info.supportedTypes ?: arrayOfNulls<String>(0)) {
        if (mime == null) continue
        if (!mime.startsWith("video/") && !mime.startsWith("audio/")) continue
        val component = MediaComponent(
          name = info.name,
          mimeType = mime,
          softwareOnly = softwareOnly,
        )
        if (info.isEncoder) encoders.add(component) else decoders.add(component)
      }
    }
    Log.d(TAG, "device media components: ${decoders.size} decoders, ${encoders.size} encoders")
    return Inventory(decoders = decoders, encoders = encoders)
  }

  /**
   * `isSoftwareOnly()` is API 29. Below that the public signal available is
   * `isHardwareAccelerated()`, so software is inferred as its absence. Both are
   * the framework's own statements; neither is a guess about a component's name.
   */
  private fun softwareOnly(info: android.media.MediaCodecInfo): Boolean {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return info.isSoftwareOnly
    return !info.isHardwareAccelerated
  }

  /**
   * Ask the component whether it can handle these coded pixels.
   *
   * Audio is size-independent, so it is accepted. A capability query that throws
   * is treated as supported: refusing an export because a question failed would
   * invent a wall the device may not have.
   */
  fun supports(track: SourceTrack, component: MediaComponent): Boolean {
    if (!track.isVideo) return true
    if (track.codedWidth <= 0 || track.codedHeight <= 0) return true
    return try {
      val info = codecList().codecInfos.firstOrNull { it.name == component.name }
        ?: return true
      val format = MediaFormat.createVideoFormat(component.mimeType, track.codedWidth, track.codedHeight)
      info.getCapabilitiesForType(component.mimeType).isFormatSupported(format)
    } catch (e: Throwable) {
      Log.w(TAG, "capability query failed for ${component.name}: ${e.message}")
      true
    }
  }

  /** The tracks of the file we were asked to export, as stored in the container. */
  fun probeSource(path: String): List<SourceTrack> {
    val extractor = android.media.MediaExtractor()
    try {
      extractor.setDataSource(path)
      val tracks = ArrayList<SourceTrack>()
      for (i in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(i)
        val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
        if (!mime.startsWith("video/") && !mime.startsWith("audio/")) continue
        tracks.add(
          SourceTrack(
            mimeType = mime,
            codedWidth = dimensionOf(format, MediaFormat.KEY_WIDTH),
            codedHeight = dimensionOf(format, MediaFormat.KEY_HEIGHT),
          ),
        )
      }
      return tracks
    } finally {
      extractor.release()
    }
  }

  private fun dimensionOf(format: MediaFormat, key: String): Int = try {
    format.getInteger(key)
  } catch (_: Throwable) {
    // Some containers report the frame size only through the HEVC max-size keys.
    try {
      val alt = if (key == MediaFormat.KEY_WIDTH) MediaFormat.KEY_MAX_WIDTH else MediaFormat.KEY_MAX_HEIGHT
      format.getInteger(alt)
    } catch (_: Throwable) {
      0
    }
  }
}
