//
//  HybridVideoExportModule.swift
//  thryft-video-export
//
//  AVFoundation implementation of the `VideoExportModule` HybridObject.
//  Registered under the Nitro name "VideoExportModule" via the generated
//  `ThryftVideoExportAutolinking.swift` — `getVideoExportModule()` on the
//  JS side resolves this instance.
//
//  Execution paths (see VideoExportRequestAnalysis.swift):
//    remux     → AVAssetExportSession(passthrough)
//    transcode → AVMutableComposition + AVAssetExportSession(preset)
//    compose   → AVMutableComposition + AVMutableVideoComposition +
//                VideoOverlayCompositor + AVAssetExportSession
//
//  Serialisation: the process-wide registry admits one export at a time.
//  The overlay compositor stages its overlays on a class-level slot
//  (AVFoundation instantiates the compositor class itself — there is no
//  per-request injection point), so concurrent exports would race on
//  that slot. Serial export keeps staging correct and also matches the
//  encoder: VideoToolbox is a shared resource, parallel exports would
//  contend rather than speed up.
//

import Foundation
import AVFoundation
import NitroModules

class HybridVideoExportModule: HybridVideoExportModuleSpec {

  private static let sharedRegistry = VideoExportSessionRegistry()
  private var registry: VideoExportSessionRegistry { Self.sharedRegistry }

  /// Serial queue — one export at a time. See the file header for why.
  private let exportQueue = DispatchQueue(
    label: "com.thryftverse.videoexport.pipeline", qos: .userInitiated)

  // MARK: - HybridVideoExportModuleSpec

  func isAvailable() throws -> Bool {
    // AVFoundation export is always present on iOS — availability gates on
    // the module being *linked*, which `isVideoExportAvailable()` on the JS
    // side already checks via `NitroModules.hasHybridObject`.
    true
  }

  func exportVideo(request: VideoExportRequest) throws -> Promise<VideoExportResult> {
    let session = VideoExportSession(sessionId: request.sessionId)
    guard registry.register(session) else {
      throw VideoExportFailure.invalidInput("Another video export is already running. Try again when it finishes.")
    }
    return Promise.async {
      // The registry guards the complete async lifetime; a serial dispatch
      // queue alone does not serialize Tasks after their first suspension.
      try await withCheckedThrowingContinuation { continuation in
        self.exportQueue.async {
          let task = Task {
            defer { session.clearTaskCancellation() }
            do {
              let result = try await self.performExport(request, session: session)
              continuation.resume(returning: result)
            } catch {
              if session.isCancelled {
                continuation.resume(throwing: VideoExportFailure.cancelled)
              } else {
                continuation.resume(throwing: error)
              }
            }
          }
          session.attachTaskCancellation { task.cancel() }
        }
      }
    }
  }

  func cancelExport(sessionId: String) throws {
    registry.session(for: sessionId)?.cancel()
  }

  func getExportProgress(sessionId: String) throws -> Double {
    registry.session(for: sessionId)?.progress ?? 0
  }

  // MARK: - Pipeline

  private func performExport(_ request: VideoExportRequest, session: VideoExportSession) async throws -> VideoExportResult {
    defer {
      // The compositor slot is class-level — clear it so no overlay set
      // outlives its export. Keep the registry occupied until clearing is
      // complete so a new export cannot stage overlays between these steps.
      VideoOverlayCompositor.stage([])
      registry.unregister(session)
    }
    let analysed = try VideoExportRequestAnalysis.analyse(request)

    guard let sourceURL = resolvedFileURL(request.sourceUri) else {
      throw VideoExportFailure.invalidInput(
        "sourceUri '\(request.sourceUri)' is not a readable local file URI.")
    }
    guard FileManager.default.fileExists(atPath: sourceURL.path) else {
      throw VideoExportFailure.invalidInput(
        "Source file does not exist at '\(sourceURL.path)'.")
    }

    let asset = AVURLAsset(url: sourceURL)
    let tracks = try await asset.load(.tracks)
    guard let videoTrack = tracks.first(where: { $0.mediaType == .video }) else {
      throw VideoExportFailure.invalidInput("Source asset has no video track.")
    }
    let audioTrack = tracks.first(where: { $0.mediaType == .audio })
    let sourceDuration = try await asset.load(.duration)
    let frameDuration = try await videoTrack.load(.minFrameDuration)

    if session.isCancelled { throw VideoExportFailure.cancelled }

    // Device-capability preflight — refuse a source this device cannot
    // decode before the composition work is spent. Remux is exempt: it
    // stream-copies the tracks, so an undecodable file still exports.
    // Mirrors Android's requireDeviceCanRun (see VideoExportPreflight).
    if analysed.path != .remux {
      try await VideoExportPreflight.requireDecodableTracks(
        videoTrack: videoTrack,
        audioTrack: audioTrack,
        includeAudio: !analysed.isMuted && !analysed.isReversed)
    }

    // Output URL — a fresh temp file per session; deleted on cancel/fail.
    let outputURL = FileManager.default.temporaryDirectory
      .appendingPathComponent("thryft-export-\(UUID().uuidString).mp4")
    session.outputURL = outputURL
    var outputDelivered = false
    defer {
      if !outputDelivered { cleanup(outputURL) }
    }

    let segments = VideoCompositionBuilder.buildSegments(
      request: analysed,
      sourceDuration: sourceDuration,
      frameDuration: frameDuration)

    // Build the exportable asset. Remux uses the asset directly (with an
    // audio-dropped composition when muted); transcode/compose always build
    // a composition.
    let exportAsset: AVAsset
    var videoComposition: AVMutableVideoComposition?

    switch analysed.path {
    case .remux:
      if analysed.isMuted, audioTrack != nil {
        // Drop the audio track without re-encoding video.
        let composition = AVMutableComposition()
        if let videoOut = composition.addMutableTrack(
          withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid) {
          try videoOut.insertTimeRange(
            CMTimeRange(start: .zero, duration: sourceDuration),
            of: videoTrack, at: .zero)
        }
        exportAsset = composition
      } else {
        exportAsset = asset
      }

    case .transcode, .compose:
      let composition = try await VideoCompositionBuilder.buildComposition(
        asset: asset,
        videoTrack: videoTrack,
        audioTrack: audioTrack,
        segments: segments,
        request: analysed)
      exportAsset = composition

      if analysed.path == .compose {
        // Stage unconditionally — the compositor slot is class-level, so a
        // compose export without overlays must clear any staged set from a
        // previous export rather than inherit it.
        VideoOverlayCompositor.stage(request.overlays ?? [])
        videoComposition = try await VideoCompositionBuilder.buildVideoComposition(
          videoTrack: videoTrack,
          composition: composition,
          request: analysed)
      }
    }

    if session.isCancelled { throw VideoExportFailure.cancelled }

    let preset = exportPreset(for: analysed)
    guard let exportSession = AVAssetExportSession(
      asset: exportAsset, presetName: preset) else {
      // A nil session means the preset cannot write this asset — the
      // encoder-side half of the capability probe. List what the device
      // *can* do so the error is actionable rather than a bare failure.
      let compatible = VideoExportPreflight.compatiblePresets(for: exportAsset)
      throw VideoExportFailure.unsupported(
        "encoder_unavailable: preset '\(preset)' cannot export this asset" +
          (compatible.isEmpty
            ? " — no export presets are compatible with it."
            : " — compatible presets: \(compatible.joined(separator: ", "))."))
    }
    exportSession.outputURL = outputURL
    exportSession.outputFileType = .mp4
    exportSession.shouldOptimizeForNetworkUse = true
    if let videoComposition {
      exportSession.videoComposition = videoComposition
    }
    session.attach(exportSession)

    if session.isCancelled { throw VideoExportFailure.cancelled }

    try await run(exportSession, session: session, outputURL: outputURL)
    if session.isCancelled { throw VideoExportFailure.cancelled }

    // Output verification — read the produced file back before calling it
    // a result. AVAssetExportSession can report completion for a file a
    // reader cannot open, and returning 0s as a success hands the editor,
    // the upload and the publish a failure wearing better manners.
    // Mirrors Android's ExportOutputVerification.
    guard FileManager.default.fileExists(atPath: outputURL.path) else {
      throw VideoExportFailure.renderFailed(
        "the export produced a file that is not a playable video — " +
          "the exporter reported completion but left no file")
    }
    let attributes = try FileManager.default.attributesOfItem(atPath: outputURL.path)
    let sizeBytes = (attributes[.size] as? NSNumber)?.doubleValue ?? 0
    guard sizeBytes > 0 else {
      cleanup(outputURL)
      throw VideoExportFailure.renderFailed(
        "the export produced a file that is not a playable video — " +
          "the exporter wrote an empty file")
    }
    let outputAsset = AVURLAsset(url: outputURL)
    let outputDuration: CMTime
    let outputTrack: AVAssetTrack?
    do {
      outputDuration = try await outputAsset.load(.duration)
      outputTrack = try await outputAsset.load(.tracks)
        .first(where: { $0.mediaType == .video })
    } catch {
      cleanup(outputURL)
      throw VideoExportFailure.renderFailed(
        "the export produced a file that is not a playable video — " +
          "the file cannot be read back (\(error.localizedDescription))")
    }
    var width = Double(exportSession.videoComposition?.renderSize.width ?? 0)
    var height = Double(exportSession.videoComposition?.renderSize.height ?? 0)
    if width == 0 || height == 0, let outputTrack {
      let natural = try await outputTrack.load(.naturalSize)
      let transform = try await outputTrack.load(.preferredTransform)
      let size = natural.applying(transform)
      width = Double(abs(size.width))
      height = Double(abs(size.height))
    }
    guard width > 0, height > 0 else {
      cleanup(outputURL)
      throw VideoExportFailure.renderFailed(
        "the export produced a file that is not a playable video — " +
          "the \(Int(sizeBytes))B file does not describe a video track")
    }
    guard outputDuration.seconds > 0, outputDuration.seconds.isFinite else {
      cleanup(outputURL)
      throw VideoExportFailure.renderFailed(
        "the export produced a file that is not a playable video — " +
          "the file reports \(outputDuration.seconds * 1000) ms of content")
    }

    // Requested-vs-measured reporting. The preferred measurement is the
    // video track's own `estimatedDataRate` (bits/sec); when the produced
    // file won't report one, the container average — size over duration,
    // which folds in audio and container overhead — is the honest fallback.
    var measuredBitrateKbps: Double?
    if let outputTrack,
       let rate = try? await outputTrack.load(.estimatedDataRate),
       rate.isFinite, rate > 0 {
      measuredBitrateKbps = Double(rate) / 1000.0
    }
    if measuredBitrateKbps == nil {
      let durationSeconds = outputDuration.seconds
      if durationSeconds.isFinite, durationSeconds > 0 {
        measuredBitrateKbps = sizeBytes * 8.0 / durationSeconds / 1000.0
      }
    }
    if let requested = request.outputBitrateKbps {
      NSLog("[ThryftVideoExport] bitrate: requested=%.0fkbps measured=%@kbps preset=%@",
            requested,
            measuredBitrateKbps.map { String(format: "%.0f", $0) } ?? "n/a",
            exportSession.presetName)
    }

    guard session.commitSuccess() else { throw VideoExportFailure.cancelled }
    outputDelivered = true
    return VideoExportResult(
      uri: outputURL.absoluteString,
      width: width,
      height: height,
      durationMs: outputDuration.seconds * 1000,
      sizeBytes: sizeBytes,
      mimeType: "video/mp4",
      requestedBitrateKbps: request.outputBitrateKbps,
      measuredBitrateKbps: measuredBitrateKbps)
  }

  /// Bridge `AVAssetExportSession`'s callback/completion into async/await.
  /// On iOS 18+ uses the async `export(to:as:)` API; earlier releases use
  /// `exportAsynchronously` and inspect terminal status.
  private func run(
    _ exportSession: AVAssetExportSession,
    session: VideoExportSession,
    outputURL: URL
  ) async throws {
    do {
      if #available(iOS 18.0, *) {
        try await exportSession.export(to: outputURL, as: .mp4)
      } else {
        try await withCheckedThrowingContinuation { continuation in
          exportSession.exportAsynchronously {
            switch exportSession.status {
            case .completed:
              continuation.resume()
            case .cancelled:
              continuation.resume(throwing: VideoExportFailure.cancelled)
            default:
              let message = exportSession.error?.localizedDescription
                ?? "Export failed with status \(exportSession.status.rawValue)."
              continuation.resume(
                throwing: VideoExportFailure.renderFailed(message))
            }
          }
        }
      }
    } catch is CancellationError {
      cleanup(outputURL)
      throw VideoExportFailure.cancelled
    } catch let failure as VideoExportFailure {
      cleanup(outputURL)
      throw failure
    } catch {
      cleanup(outputURL)
      // `export(to:as:)` throws AVError.operationInterrupted on cancel —
      // honour the session flag over the raw error text.
      if session.isCancelled { throw VideoExportFailure.cancelled }
      throw VideoExportFailure.renderFailed(error.localizedDescription)
    }
  }

  private func cleanup(_ outputURL: URL) {
    try? FileManager.default.removeItem(at: outputURL)
  }

  /// Pick the export preset. Passthrough for remux; a quality tier for
  /// re-encode paths.
  ///
  /// `outputBitrateKbps` cannot be a real bitrate on this pipeline:
  /// `AVAssetExportSession` exposes presets, not encoder settings — true
  /// `kVTCompressionPropertyKey_AverageBitRate` control needs an
  /// AVAssetReader/Writer path that does not exist here. So the request is
  /// mapped to the closest honest tier:
  ///
  ///   requested < ~1.2 Mbps → Low, < ~5 Mbps → Medium, else Highest.
  ///
  /// The thresholds bucket the request, they do not describe the tier's
  /// output — Apple does not publish preset bitrates, and the produced rate
  /// depends on resolution, codec and content. Callers that need the truth
  /// read `measuredBitrateKbps` off the result. One honest caveat: Apple's
  /// quality tiers may also constrain output dimensions, so a low target on
  /// a transcode (no explicit `outputWidth`/`outputHeight`) can produce a
  /// smaller frame, not just a lighter one.
  private func exportPreset(for request: AnalysedVideoExportRequest) -> String {
    switch request.path {
    case .remux:
      return AVAssetExportPresetPassthrough
    case .transcode, .compose:
      guard let bitrateKbps = request.request.outputBitrateKbps else {
        return AVAssetExportPresetHighestQuality
      }
      switch bitrateKbps {
      case ..<1200: return AVAssetExportPresetLowQuality
      case ..<5000: return AVAssetExportPresetMediumQuality
      default: return AVAssetExportPresetHighestQuality
      }
    }
  }

  /// Accept `file://` URIs and bare filesystem paths.
  private func resolvedFileURL(_ uri: String) -> URL? {
    if uri.hasPrefix("file://") { return URL(string: uri) }
    if uri.hasPrefix("/") { return URL(fileURLWithPath: uri) }
    return nil
  }
}
