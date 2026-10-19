//
//  ExportOutputVerification.kt
//  thryft-video-export
//
//  Whether the file an export produced is a video before it is returned as one.
//
//  Both paths end the same way: the pipeline builds a `VideoExportResult` by
//  reading metadata back out of the file it wrote. MediaMuxer can be stopped with
//  samples written and still leave a truncated container, and Media3 has reported
//  completion for an output that a reader cannot open. In both cases the old code
//  returned whatever it read — a result with width 0, height 0 and duration 0 as
//  a success — and the caller passed that to the editor, the upload and the
//  publish as though an export had happened.
//
//  The app's own standard is the relevant one here: a generated artefact is not
//  presented as successful until the backend — or, for a local file, the file
//  itself — has confirmed it. A result that describes nothing is a failure with
//  better manners, not a success.
//
//  Kept pure and free of Android so the rule can be tested directly.
//

package com.margelo.nitro.videoexport

sealed class OutputVerdict {
  data class Accept(
    val width: Int,
    val height: Int,
    val durationMs: Long,
  ) : OutputVerdict()

  /** [reason] names which part of the file failed to describe a video. It goes
   *  into the error detail and the log, never into UI copy. */
  data class Reject(val reason: String) : OutputVerdict()
}

object ExportOutputVerification {

  /**
   * [width], [height] and [durationMs] are what reading the produced file
   * reported; null is "the file would not say".
   */
  fun verdict(
    fileExists: Boolean,
    sizeBytes: Long,
    width: Int?,
    height: Int?,
    durationMs: Long?,
  ): OutputVerdict {
    if (!fileExists) {
      return OutputVerdict.Reject("the exporter reported completion but left no file")
    }
    if (sizeBytes <= 0L) {
      return OutputVerdict.Reject("the exporter wrote an empty file")
    }
    if (width == null || height == null || width <= 0 || height <= 0) {
      return OutputVerdict.Reject(
        "the file at ${sizeBytes}B does not describe a video track " +
          "(width=${width ?: "unreadable"}, height=${height ?: "unreadable"})")
    }
    if (durationMs == null || durationMs <= 0L) {
      return OutputVerdict.Reject(
        "the ${width}x${height} file reports ${durationMs ?: "unreadable"} ms of content")
    }
    return OutputVerdict.Accept(width, height, durationMs)
  }
}
