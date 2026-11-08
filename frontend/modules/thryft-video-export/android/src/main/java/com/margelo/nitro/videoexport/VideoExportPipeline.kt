//
//  VideoExportPipeline.kt
//  thryft-video-export
//
//  Media3 Transformer implementation of the export pipeline.
//
//  The edit pipeline is modelled as an ordered list of `Segment`s — the
//  same model as the iOS `VideoCompositionBuilder`:
//
//      trim window → freeze insertion → speed / speed-curve → reverse
//
//  Each segment becomes an `EditedMediaItem` inside an
//  `EditedMediaItemSequence`:
//    - normal chunk:  clipping window + optional SpeedChangeEffect /
//                     SonicAudioProcessor pair
//    - freeze chunk:  a still frame extracted via MediaMetadataRetriever,
//                     fed as an image EditedMediaItem with a fixed
//                     duration — exact hold semantics, audio padded silent
//    - reverse:       segments are emitted in reverse order; the audio
//                     track is dropped (chunked audio reversal would
//                     stutter — each chunk still plays forward)
//
//  The no-edit case bypasses Transformer entirely: `remux` stream-copies
//  the tracks through MediaExtractor + MediaMuxer — no decode/encode,
//  near-instant, matching the flagship behaviour (CapCut/VN passthrough).
//
//  Transformer runs its encode on a background looper internally. This
//  module does NOT claim OS-level background continuation — if the app is
//  killed the export dies with it. Progress + cancel are durable against
//  JS-side teardown (they key off sessionId, not a JS callback).
//

package com.margelo.nitro.videoexport

import android.content.Context
import android.graphics.Bitmap
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.media.MediaMuxer
import android.net.Uri
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.SpeedChangeEffect
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import com.google.common.collect.ImmutableList
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import java.util.concurrent.atomic.AtomicReference
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

@androidx.annotation.OptIn(UnstableApi::class)
object VideoExportPipeline {

  /** ~1 frame at 30fps — fine enough that per-chunk forward playback is
   *  visually indistinguishable from true frame reversal / curve easing. */
  private const val CHUNK_MS = 33.0

  private const val PROGRESS_POLL_MS = 250L

  /**
   * What progress reports once the frames are encoded but the file is not yet
   * final. The fast-start rewrite streams the whole file after the encode, and a
   * caller shown 100% at that moment is watching a bar that is already lying: the
   * artefact does not exist yet and can still be cancelled. 1.0 is reserved for
   * the point where a verified file is about to be returned.
   */
  private const val RENDERING_DONE_PROGRESS = 0.99

  private const val TAG = "ThryftVideoExport"

  /** A slice of the output timeline. */
  data class Segment(
    val sourceStartMs: Double,
    val sourceDurationMs: Double,
    val outputDurationMs: Double,
    val isFreeze: Boolean = false,
  )

  // MARK: - Entry point

  suspend fun export(
    context: Context,
    request: AnalysedVideoExportRequest,
    session: VideoExportSession,
  ): VideoExportResult {
    val outputFile = File(
      context.cacheDir, "thryft-export-${UUID.randomUUID()}.mp4")
    session.outputFile = outputFile

    if (session.cancelled.get()) throw VideoExportException.cancelled()

    // Remux needs `MediaExtractor.sampleFlags` (API 26+) for correct sync
    // sample metadata. Below that, take the Transformer path — a re-encode
    // is slower but correct.
    val canRemux = request.path == VideoExportPath.REMUX &&
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
    return if (canRemux) {
      remux(request, session, outputFile)
    } else {
      transform(context, request, session, outputFile)
    }
  }

  // MARK: - Remux (stream copy)

  /**
   * No-edit fast path: copy the video (+ audio unless muted) elementary
   * streams into a fresh MP4 without decoding. Near-instant.
   */
  private fun remux(
    request: AnalysedVideoExportRequest,
    session: VideoExportSession,
    outputFile: File,
  ): VideoExportResult {
    val sourcePath = filePathOf(request.request.sourceUri)
    val extractor = MediaExtractor()
    var muxer: MediaMuxer? = null
    var completed = false
    // The stream copy preserves the source's elementary streams, so the
    // output's video rate is whatever the source track declares — read it
    // while the format is in hand for `measuredBitrateKbps` reporting.
    var sourceVideoBitrateBps: Int? = null
    try {
      try {
        extractor.setDataSource(sourcePath)
      } catch (e: Exception) {
        throw VideoExportException.invalidInput(
          "Source file cannot be opened at '$sourcePath'.")
      }
      val outputMuxer = MediaMuxer(outputFile.absolutePath, MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4)
      muxer = outputMuxer
      val trackMap = linkedMapOf<Int, Int>()
      var videoTrackIndex = -1
      for (i in 0 until extractor.trackCount) {
        val format = extractor.getTrackFormat(i)
        val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
        val isVideo = mime.startsWith("video/")
        val isAudio = mime.startsWith("audio/")
        if (!isVideo && !(isAudio && !request.isMuted)) continue
        if (isVideo) {
          videoTrackIndex = i
          sourceVideoBitrateBps = try {
            if (format.containsKey(MediaFormat.KEY_BIT_RATE)) {
              format.getInteger(MediaFormat.KEY_BIT_RATE)
            } else {
              null
            }
          } catch (_: Throwable) {
            null
          }
        }
        trackMap[i] = outputMuxer.addTrack(format)
      }
      if (videoTrackIndex < 0) {
        throw VideoExportException.invalidInput("Source asset has no video track.")
      }
      val rotation = sourceRotationDegrees(request.request.sourceUri)
      if (rotation != null) outputMuxer.setOrientationHint(rotation)
      outputMuxer.start()

      val buffer = java.nio.ByteBuffer.allocate(8 * 1024 * 1024)
      val info = android.media.MediaCodec.BufferInfo()
      var totalUs = 0L
      try {
        val format = extractor.getTrackFormat(videoTrackIndex)
        totalUs = format.getLong(MediaFormat.KEY_DURATION)
      } catch (_: Throwable) { /* duration unknown — progress stays nominal */ }

      var wroteVideo = false
      for ((trackIndex, track) in trackMap.entries.withIndex()) {
        val (srcTrack, dstTrack) = track
        extractor.selectTrack(srcTrack)
        // Each track is copied independently. The extractor remains at end
        // of stream after the previous track, so seek after selecting the new
        // one or audio and other later tracks can be silently omitted.
        extractor.seekTo(0, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)
        while (true) {
          if (session.cancelled.get()) {
            throw VideoExportException.cancelled()
          }
          buffer.clear()
          val size = extractor.readSampleData(buffer, 0)
          if (size < 0) break
          info.offset = 0
          info.size = size
          info.presentationTimeUs = extractor.sampleTime
          val flags = extractor.sampleFlags
          if (flags and (MediaExtractor.SAMPLE_FLAG_ENCRYPTED or MediaExtractor.SAMPLE_FLAG_PARTIAL_FRAME) != 0) {
            throw VideoExportException.invalidInput("Encrypted or partial samples cannot be copied into an MP4 export.")
          }
          // Extractor and codec flags are distinct bit sets: only the sync
          // bit has the same meaning for the muxer.
          info.flags = if (flags and MediaExtractor.SAMPLE_FLAG_SYNC != 0) android.media.MediaCodec.BUFFER_FLAG_KEY_FRAME else 0
          outputMuxer.writeSampleData(dstTrack, buffer, info)
          if (srcTrack == videoTrackIndex) wroteVideo = true
          if (totalUs > 0) {
            val trackProgress = (extractor.sampleTime / totalUs.toDouble()).coerceIn(0.0, 1.0)
            val copyProgress = RENDERING_DONE_PROGRESS * (trackIndex + trackProgress) / trackMap.size
            session.progress = max(session.progress, copyProgress)
          }
          extractor.advance()
        }
        extractor.unselectTrack(srcTrack)
      }
      if (!wroteVideo) throw VideoExportException.invalidInput(
        "Source asset produced no video samples — cannot remux.")
      outputMuxer.stop()
      completed = true
    } finally {
      try {
        muxer?.release()
      } catch (error: Throwable) {
        completed = false
        throw error
      } finally {
        try { extractor.release() } finally {
          if (!completed) outputFile.delete()
        }
      }
    }
    if (session.cancelled.get()) {
      // Same rule as the encode path: a copy the user stopped is not an export,
      // even one that had already reached the end of the source.
      outputFile.delete()
      throw VideoExportException.cancelled()
    }
    applyFastStart(outputFile)
    val result = buildResult(outputFile, request, sourceVideoBitrateBps)
    session.progress = 1.0
    return result
  }

  /**
   * Makes the finished file start with its `moov` box. Never fails an
   * export: whatever [Mp4FastStart] declines to do, the file the muxer or
   * transformer produced is returned unchanged and the reason is logged.
   */
  private fun applyFastStart(outputFile: File) {
    when (val outcome = Mp4FastStart.apply(outputFile)) {
      is Mp4FastStart.Outcome.Applied ->
        Log.i(TAG, "fast-start applied: ${outcome.reason} (offsets +${outcome.shiftBytes})")
      is Mp4FastStart.Outcome.Unchanged ->
        Log.i(TAG, "fast-start skipped: ${outcome.reason}")
    }
  }

  // MARK: - Transcode / compose (Media3 Transformer)

  private suspend fun transform(
    context: Context,
    request: AnalysedVideoExportRequest,
    session: VideoExportSession,
    outputFile: File,
  ): VideoExportResult {
    val sourceDurationMs = sourceDurationMs(request.request.sourceUri)
    val frameSize = sourceFrameSize(request.request.sourceUri)
    requireDeviceCanRun(request, frameSize)
    val segments = buildSegments(request, sourceDurationMs)
    val composition = buildComposition(context, request, segments, frameSize)

    if (session.cancelled.get()) throw VideoExportException.cancelled()

    // The poller runs as a sibling coroutine in the ambient scope — when
    // `transform` returns (or is cancelled) the poller is torn down with it,
    // so nothing leaks.
    return coroutineScope {
      val progressHolder = ProgressHolder()
      // Captured so the result can report the measured video bitrate —
      // `ExportResult.averageVideoBitrate` is the muxer's accounting of the
      // track the encoder actually produced, which is the honest answer to
      // "what rate did the request get".
      val exportResult = AtomicReference<ExportResult?>(null)
      val poller = launch {
        while (isActive) {
          // `Transformer.getProgress` must run on the transformer's
          // looper — the transformer was built on the main thread, so
          // poll from there.
          withContext(Dispatchers.Main) {
            session.transformer.get()?.let { transformer ->
              if (transformer.getProgress(progressHolder) ==
                  Transformer.PROGRESS_STATE_AVAILABLE) {
                session.progress = max(
                  session.progress, progressHolder.progress / 100.0)
              }
            }
          }
          delay(PROGRESS_POLL_MS)
        }
      }

      try {
        // Transformer must be driven from a thread with a Looper — the
        // main dispatcher guarantees one.
        withContext(Dispatchers.Main) {
          suspendCancellableCoroutine<Unit> { continuation ->
            val transformerBuilder = Transformer.Builder(context)
              // Media3 1.5+ replaced the single setListener with a listener
              // list; addListener is the only supported registration.
              .addListener(object : Transformer.Listener {
                override fun onCompleted(c: Composition, result: ExportResult) {
                  session.clearCancelAction()
                  session.transformer.set(null)
                  exportResult.set(result)
                  // The encode is done; the file is not. See RENDERING_DONE_PROGRESS.
                  session.progress = max(session.progress, RENDERING_DONE_PROGRESS)
                  // Only the completion is resumed here. The file rewrite
                  // below must not run on the transformer's looper thread.
                  continuation.resume(Unit)
                }

                override fun onError(
                  c: Composition,
                  result: ExportResult,
                  exception: ExportException,
                ) {
                  session.clearCancelAction()
                  session.transformer.set(null)
                  outputFile.delete()
                  continuation.resumeWithException(
                    if (session.cancelled.get()) VideoExportException.cancelled()
                    else VideoExportException.renderFailed(
                      exception.message ?: "Media3 export failed."))
                }
              })
            requestedEncoderFactory(context, request)?.let {
              transformerBuilder.setEncoderFactory(it)
            }
            val transformer = transformerBuilder.build()

            session.transformer.set(transformer)
            transformer.start(composition, outputFile.absolutePath)

            // Media3 requires cancel() on its application looper, and does
            // not call its listener after cancellation. Settle the suspended
            // export ourselves so the JS promise cannot hang indefinitely.
            val mainHandler = Handler(Looper.getMainLooper())
            session.installCancelAction {
              mainHandler.post {
                if (continuation.isActive) {
                  transformer.cancel()
                  outputFile.delete()
                  continuation.resumeWithException(VideoExportException.cancelled())
                }
              }
            }

            continuation.invokeOnCancellation {
              session.clearCancelAction()
              mainHandler.post {
                transformer.cancel()
                outputFile.delete()
              }
            }
          }
        }

        // A cancellation that arrives after the encode is still a cancellation.
        // The transformer has finished and the file is complete-but-unrewritten;
        // the user asked to stop, so the job ends here and the file is removed
        // rather than handed to a caller who asked not to have it.
        if (session.cancelled.get()) {
          outputFile.delete()
          throw VideoExportException.cancelled()
        }

        // Fast-start rewrite. Deliberately outside the main-dispatcher
        // block: it streams the whole file, and the transformer's looper
        // thread is not where that belongs.
        withContext(Dispatchers.IO) { applyFastStart(outputFile) }
        val result = buildResult(
          outputFile, request, exportResult.get()?.averageVideoBitrate)
        // Only now is there something finished to report.
        session.progress = 1.0
        result
      } finally {
        session.clearCancelAction()
        session.transformer.set(null)
        poller.cancel()
      }
    }
  }

  /**
   * The encoder factory carrying the request's bitrate target, or null when
   * none was asked for — in which case Transformer keeps its default factory
   * untouched rather than being handed an equivalent one for no reason.
   *
   * `VideoEncoderSettings.bitrate` is a *request*: Media3 documents that
   * requested values may be adjusted or ignored to keep codec configuration
   * from failing, and the hardware encoder clamps the value into its own
   * supported range. The produced rate is reported back through
   * `ExportResult.averageVideoBitrate` → `measuredBitrateKbps`, so a caller
   * sees what it actually got instead of what it asked for.
   */
  private fun requestedEncoderFactory(
    context: Context,
    request: AnalysedVideoExportRequest,
  ): DefaultEncoderFactory? {
    val kbps = request.request.outputBitrateKbps ?: return null
    // Analysis guarantees a finite value > 0. The remaining hazard is
    // magnitude: kbps → bps must fit the Int the settings carry.
    val bps = (kbps * 1000.0).coerceAtMost(Int.MAX_VALUE.toDouble()).toInt()
    return DefaultEncoderFactory.Builder(context)
      .setRequestedVideoEncoderSettings(
        VideoEncoderSettings.DEFAULT.buildUpon()
          .setBitrate(bps)
          .build())
      .build()
  }

  // MARK: - Device capability

  /**
   * Ask this device whether it can do the job before doing the job.
   *
   * Only the paths that decode are checked. The stream-copy path asks the handset
   * for neither a decoder nor an encoder, so it has no business being refused on
   * capability grounds — a file the phone could not decode is still a file it can
   * copy. The paths that re-encode ask for both: a decoder for every track fed
   * into Transformer, and a video encoder for the frame size that comes out.
   *
   * Failing here produces a specific, machine-readable reason and costs nothing.
   * Failing inside Transformer costs the user the whole export and returns a render
   * error with no explanation in it.
   */
  private fun requireDeviceCanRun(
    request: AnalysedVideoExportRequest,
    frameSize: Pair<Int, Int>,
  ) {
    val tracks = try {
      AndroidMediaCapabilities.probeSource(filePathOf(request.request.sourceUri))
    } catch (e: Throwable) {
      // The probe is the extra step here, not a gate on the ordinary path. If it
      // cannot run, the export proceeds and whatever actually fails is reported.
      Log.w(TAG, "source capability probe failed: ${e.message}")
      return
    }

    val inventory = AndroidMediaCapabilities.inventory()
    // Mirrors buildComposition's dropAudio: a track that is never fed in does not
    // need a decoder for it.
    val keepAudio = !request.isMuted && !request.isReversed

    for (track in tracks) {
      if (!track.isVideo && !keepAudio) continue
      val plan = MediaCapabilities.decideDecode(
        inventory.decoders,
        track,
        AndroidMediaCapabilities::supports,
      )
      if (plan is DecodePlan.Available) {
        // Not a wall, but the reason an export is slow, worth having on record.
        if (plan.softwareFallback) {
          Log.i(TAG, "only a software decoder exists for ${track.mimeType}: ${plan.decoderName}")
        }
        continue
      }
      val (reason, detail) = MediaCapabilities.describe(plan)
      Log.w(TAG, "export refused: $detail")
      throw VideoExportException.unsupported("${reason.code}:$detail")
    }

    val width = request.request.outputWidth?.toInt() ?: frameSize.first
    val height = request.request.outputHeight?.toInt() ?: frameSize.second
    if (width <= 0 || height <= 0) return

    when (val plan = MediaCapabilities.decideVideoEncoder(
      inventory.encoders,
      width,
      height,
      AndroidMediaCapabilities::supports,
    )) {
      is EncodePlan.Available ->
        Log.d(TAG, "encoder for ${width}x$height: ${plan.encoderName} (${plan.mimeType})")
      else -> {
        val (reason, detail) = MediaCapabilities.describe(plan)
        Log.w(TAG, "export refused: $detail")
        throw VideoExportException.unsupported("${reason.code}:$detail")
      }
    }
  }

  // MARK: - Segment pipeline

  fun buildSegments(
    request: AnalysedVideoExportRequest,
    sourceDurationMs: Double,
  ): List<Segment> {
    val r = request.request
    val trimEnd = min(
      if (request.trimEndMs.isFinite()) request.trimEndMs else sourceDurationMs,
      sourceDurationMs)
    var segments = listOf(
      Segment(request.trimStartMs, trimEnd - request.trimStartMs,
        trimEnd - request.trimStartMs))

    // Freeze insertion — split at the clip-relative freeze point and add a
    // hold segment rendered as a still frame. Skip-under semantics mirror
    // `computeSourceTime` in TimelineProjector.ts: the hold consumes
    // output time while the source window beneath it
    // (holdMs × effective speed) is skipped, so total duration is
    // unchanged.
    if (request.hasFreeze) {
      val freezeMs = r.freezeFrameMs ?: 0.0
      val freezePoint = request.trimStartMs + freezeMs
      val holdMs = r.freezeDurationMs ?: 0.0
      val skipMs = holdMs * effectiveSpeed(request)
      val withFreeze = ArrayList<Segment>()
      for (segment in segments) {
        val segEnd = segment.sourceStartMs + segment.sourceDurationMs
        if (freezePoint > segment.sourceStartMs && freezePoint < segEnd) {
          withFreeze.add(Segment(
            segment.sourceStartMs, freezePoint - segment.sourceStartMs,
            freezePoint - segment.sourceStartMs))
          withFreeze.add(Segment(
            freezePoint, CHUNK_MS, holdMs, isFreeze = true))
          val postStart = freezePoint + skipMs
          if (postStart < segEnd) {
            withFreeze.add(Segment(
              postStart, segEnd - postStart, segEnd - postStart))
          }
        } else {
          withFreeze.add(segment)
        }
      }
      segments = withFreeze
    }

    // Speed — resample into chunks with per-chunk speed. Constant speed
    // collapses to a single chunk per segment; a curve samples the speed
    // at each chunk's clip-relative midpoint.
    if (request.hasSpeedCurve || request.hasConstantSpeed) {
      val windowStart = request.trimStartMs
      val windowLength = max(1.0, trimEnd - windowStart)
      val scaled = ArrayList<Segment>()
      for (segment in segments) {
        if (segment.isFreeze) { scaled.add(segment); continue }
        var cursor = segment.sourceStartMs
        val segEnd = segment.sourceStartMs + segment.sourceDurationMs
        while (cursor < segEnd) {
          val chunkLen = min(CHUNK_MS, segEnd - cursor)
          val speed = speedAt(request, cursor, windowStart, windowLength)
          scaled.add(Segment(cursor, chunkLen, chunkLen / speed))
          cursor += chunkLen
        }
      }
      segments = scaled
    }

    if (request.isReversed) {
      segments = segments.asReversed()
    }
    return segments
  }

  /** Instantaneous speed at a source time, honouring the curve easing —
   *  mirrors `sampleSpeedAtPosition` in SpeedCurveTypes.ts. */
  private fun speedAt(
    request: AnalysedVideoExportRequest,
    sourceTimeMs: Double,
    windowStartMs: Double,
    windowLengthMs: Double,
  ): Double {
    val r = request.request
    val curve = r.speedCurve ?: return r.speed ?: 1.0
    if (curve.points.isEmpty()) return r.speed ?: 1.0
    val position = min(1.0, max(0.0, (sourceTimeMs - windowStartMs) / windowLengthMs))
    return curveSpeed(curve, position)
  }

  /** Speed at a normalised 0..1 position along the trimmed window —
   *  mirrors `sampleSpeedAtPosition` in SpeedCurveTypes.ts. */
  private fun curveSpeed(curve: SpeedCurve, position: Double): Double {
    val sorted = curve.points.sortedBy { it.position }
    if (sorted.size == 1) return sorted[0].speed

    var before = sorted[0]
    var after = sorted[sorted.size - 1]
    for (i in 0 until sorted.size - 1) {
      if (position >= sorted[i].position && position <= sorted[i + 1].position) {
        before = sorted[i]
        after = sorted[i + 1]
        break
      }
    }
    if (curve.easing == SpeedCurveEasing.HOLD) return before.speed
    val t = (position - before.position) / max(0.001, after.position - before.position)
    return when (curve.easing) {
      SpeedCurveEasing.SMOOTH -> {
        val s = t * t * (3 - 2 * t)
        before.speed + (after.speed - before.speed) * s
      }
      else -> before.speed + (after.speed - before.speed) * t
    }
  }

  /** The clip's effective speed — constant speed, or the curve's mean
   *  (mirroring `averageSpeed` in SpeedCurveTypes.ts: 100 samples of
   *  `sampleSpeedAtPosition`). Used for the freeze skip-under window. */
  private fun effectiveSpeed(request: AnalysedVideoExportRequest): Double {
    val r = request.request
    val curve = r.speedCurve
    if (curve == null || curve.points.isEmpty()) return r.speed ?: 1.0
    val samples = 100
    var sum = 0.0
    for (i in 0 until samples) {
      sum += curveSpeed(curve, i.toDouble() / (samples - 1))
    }
    return max(0.01, sum / samples)
  }

  // MARK: - Composition construction

  private fun buildComposition(
    context: Context,
    request: AnalysedVideoExportRequest,
    segments: List<Segment>,
    frameSize: Pair<Int, Int>,
  ): Composition {
    val r = request.request
    val items = ArrayList<EditedMediaItem>()
    val dropAudio = request.isMuted || request.isReversed

    for (segment in segments) {
      val builder: EditedMediaItem.Builder = if (segment.isFreeze) {
        // Freeze hold: extract the frame as a still and feed it as an
        // image item with the hold duration.
        val frameUri = extractFreezeFrame(context, r.sourceUri, segment.sourceStartMs)
        EditedMediaItem.Builder(
          MediaItem.Builder()
            .setUri(frameUri)
            .setImageDurationMs(segment.outputDurationMs.toLong())
            .build())
          .setFrameRate(30)
          .setRemoveAudio(true)
      } else {
        val clipping = MediaItem.ClippingConfiguration.Builder()
          .setStartPositionMs(segment.sourceStartMs.toLong())
          .setEndPositionMs((segment.sourceStartMs + segment.sourceDurationMs).toLong())
          .build()
        EditedMediaItem.Builder(
          MediaItem.Builder()
            .setUri(filePathOf(r.sourceUri))
            .setClippingConfiguration(clipping)
            .build())
          .setRemoveAudio(dropAudio)
      }

      val speed = segment.sourceDurationMs / max(1.0, segment.outputDurationMs)
      if (!segment.isFreeze && abs(speed - 1.0) > 0.001) {
        builder.setEffects(Effects(
          ImmutableList.of<androidx.media3.common.audio.AudioProcessor>(
            audioSpeedProcessor(speed.toFloat())),
          ImmutableList.of<androidx.media3.common.Effect>(
            SpeedChangeEffect(speed.toFloat()))))
      }
      items.add(builder.build())
    }

    // Overlay + resize effects apply at the composition level — they
    // composite onto the concatenated frame stream regardless of which
    // segment produced each frame.
    val compositionEffects = ArrayList<androidx.media3.common.Effect>()
    if (request.hasOverlays) {
      val overlays = VideoOverlayFactory.build(
        context, r.overlays, frameSize.first, frameSize.second)
      if (!overlays.isEmpty()) {
        compositionEffects.add(OverlayEffect(overlays))
      }
    }
    val targetW = r.outputWidth?.toInt()
    val targetH = r.outputHeight?.toInt()
    if (targetW != null || targetH != null) {
      compositionEffects.add(
        Presentation.createForWidthAndHeight(
          targetW ?: frameSize.first,
          targetH ?: frameSize.second,
          Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP))
    }
    if (compositionEffects.isNotEmpty()) {
      items.replaceAll { item ->
        // EditedMediaItem.Builder(EditedMediaItem) is private in Media3 1.5+;
        // buildUpon() is the supported copy path.
        item.buildUpon()
          .setEffects(Effects(
            item.effects.audioProcessors,
            ImmutableList.builder<androidx.media3.common.Effect>()
              .addAll(item.effects.videoEffects)
              .addAll(compositionEffects)
              .build()))
          .build()
      }
    }

    val sequenceBuilder = EditedMediaItemSequence.Builder()
    items.forEach { sequenceBuilder.addItem(it) }
    return Composition.Builder(ImmutableList.of(sequenceBuilder.build()))
      .setTransmuxVideo(false)
      .build()
  }

  private fun audioSpeedProcessor(speed: Float): SonicAudioProcessor {
    val processor = SonicAudioProcessor()
    processor.setSpeed(speed)
    return processor
  }

  // MARK: - Media probing + freeze frames

  private fun filePathOf(uri: String): String =
    if (uri.startsWith("file://")) uri.removePrefix("file://") else uri

  private fun retrieverFor(uri: String): MediaMetadataRetriever {
    val retriever = MediaMetadataRetriever()
    try {
      retriever.setDataSource(filePathOf(uri))
    } catch (e: Exception) {
      retriever.release()
      throw VideoExportException.invalidInput(
        "Source file cannot be opened at '${filePathOf(uri)}'.")
    }
    return retriever
  }

  private fun sourceDurationMs(uri: String): Double {
    val retriever = retrieverFor(uri)
    return try {
      retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
        ?.toDouble() ?: 0.0
    } finally {
      retriever.release()
    }
  }

  private fun sourceFrameSize(uri: String): Pair<Int, Int> {
    val retriever = retrieverFor(uri)
    return try {
      val w = retriever.extractMetadata(
        MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toInt() ?: 1080
      val h = retriever.extractMetadata(
        MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toInt() ?: 1920
      val rotation = retriever.extractMetadata(
        MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toInt() ?: 0
      if (rotation == 90 || rotation == 270) Pair(h, w) else Pair(w, h)
    } finally {
      retriever.release()
    }
  }

  private fun sourceRotationDegrees(uri: String): Int? {
    val retriever = retrieverFor(uri)
    return try {
      val value = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toIntOrNull()
      value?.takeIf { it == 0 || it == 90 || it == 180 || it == 270 }
    } finally {
      retriever.release()
    }
  }

  /** Extract the frame at `sourceTimeMs` to a temp PNG for the freeze
   *  hold segment. */
  private fun extractFreezeFrame(
    context: Context,
    sourceUri: String,
    sourceTimeMs: Double,
  ): Uri {
    val retriever = retrieverFor(sourceUri)
    try {
      val bitmap = retriever.getFrameAtTime(
        (sourceTimeMs * 1000).toLong(),
        MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
        ?: throw VideoExportException.renderFailed(
          "Could not decode a frame at ${sourceTimeMs}ms for the freeze hold.")
      val file = File(context.cacheDir, "thryft-freeze-${sourceTimeMs.toLong()}.png")
      FileOutputStream(file).use { out ->
        bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)
      }
      bitmap.recycle()
      return Uri.fromFile(file)
    } finally {
      retriever.release()
    }
  }

  /**
   * Describe the produced file, or refuse it.
   *
   * Reading metadata back out is how this pipeline knows what it made — there is
   * no better source for the width, height and duration a caller needs. The old
   * version returned whatever it read, so a MediaMuxer output left truncated after
   * `stop()`, or a Media3 output that a reader cannot open, came back as a
   * successful result carrying 0 for everything that makes a video a video. The
   * caller then handed that to the editor, the upload and the publish.
   *
   * A result that describes nothing is a failure, and saying so is what lets the
   * app show a failure instead of an empty clip.
   */
  private fun buildResult(
    outputFile: File,
    request: AnalysedVideoExportRequest,
    videoBitrateBps: Int?,
  ): VideoExportResult {
    val read = readOutputMetadata(outputFile)
    when (val verdict = ExportOutputVerification.verdict(
      fileExists = outputFile.exists(),
      sizeBytes = outputFile.length(),
      width = read.width,
      height = read.height,
      durationMs = read.durationMs,
    )) {
      is OutputVerdict.Reject -> {
        Log.w(TAG, "export output rejected: ${verdict.reason}")
        outputFile.delete()
        throw VideoExportException.renderFailed(
          "the export produced a file that is not a playable video — ${verdict.reason}")
      }
      is OutputVerdict.Accept -> {
        // Preferred measurement is the video track's own average rate
        // (Media3's muxer accounting on re-encode paths; the preserved
        // source track's declared rate on remux). When no per-track rate is
        // reported, fall back to the container average — file size over
        // duration, which folds in audio and muxing overhead and so reads
        // slightly above the video-only rate.
        val measuredBitrateKbps = videoBitrateBps
          ?.takeIf { it > 0 }
          ?.toDouble()
          ?.div(1000.0)
          ?: run {
            // bytes × 8 ÷ ms = bits per millisecond = kbit per second.
            val sizeBytes = outputFile.length()
            if (sizeBytes > 0) sizeBytes * 8.0 / verdict.durationMs else null
          }
        request.request.outputBitrateKbps?.let {
          Log.i(TAG, "bitrate: requested=${it}kbps measured=${measuredBitrateKbps ?: "n/a"}kbps")
        }
        return VideoExportResult(
          uri = "file://${outputFile.absolutePath}",
          width = verdict.width.toDouble(),
          height = verdict.height.toDouble(),
          durationMs = verdict.durationMs.toDouble(),
          sizeBytes = outputFile.length().toDouble(),
          mimeType = "video/mp4",
          requestedBitrateKbps = request.request.outputBitrateKbps,
          measuredBitrateKbps = measuredBitrateKbps,
        )
      }
    }
  }

  private data class OutputMetadata(
    val width: Int?,
    val height: Int?,
    val durationMs: Long?,
  )

  private fun readOutputMetadata(outputFile: File): OutputMetadata {
    if (!outputFile.exists()) return OutputMetadata(null, null, null)
    val retriever = MediaMetadataRetriever()
    return try {
      retriever.setDataSource(outputFile.absolutePath)
      OutputMetadata(
        width = intMetadata(retriever, MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH),
        height = intMetadata(retriever, MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT),
        durationMs = longMetadata(retriever, MediaMetadataRetriever.METADATA_KEY_DURATION),
      )
    } catch (_: Throwable) {
      // A reader that cannot open the file is the finding, not an error to raise
      // here — the verdict says which part of the file failed to describe a video.
      OutputMetadata(null, null, null)
    } finally {
      retriever.release()
    }
  }

  private fun intMetadata(retriever: MediaMetadataRetriever, key: Int): Int? = try {
    retriever.extractMetadata(key)?.toInt()
  } catch (_: Throwable) {
    null
  }

  private fun longMetadata(retriever: MediaMetadataRetriever, key: Int): Long? = try {
    retriever.extractMetadata(key)?.toLong()
  } catch (_: Throwable) {
    null
  }
}
