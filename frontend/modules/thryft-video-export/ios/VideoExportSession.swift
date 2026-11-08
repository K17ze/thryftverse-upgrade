//
//  VideoExportSession.swift
//  thryft-video-export
//
//  Per-export session state + a small thread-safe registry. One session per
//  `sessionId` from the JS `VideoExportRequest` — the registry backs the
//  module's `cancelExport` / `getExportProgress` surface.
//
//  Progress: `AVAssetExportSession.progress` is updated by the export
//  session itself on its internal queue, so `getExportProgress` reads it
//  live rather than requiring a separate progress channel. During the
//  pre-export composition phase (decoding/asset loads) the registry keeps
//  the session at a nominal 0.05 so callers see the job as "started".
//

import Foundation
import AVFoundation

final class VideoExportSession {
  let sessionId: String

  /// The live export session — set once the pipeline reaches the encode
  /// phase. `exportSession.progress` is the source of truth for progress.
  var exportSession: AVAssetExportSession?

  /// Nominal progress while composition/asset-loading runs before the
  /// export session exists.
  var pendingProgress: Double = 0.05

  var cancelled = false

  /// URL of the partial output file — deleted on cancel/failure so a
  /// half-written MP4 never leaks into the caller's pipeline.
  var outputURL: URL?

  private let lock = NSLock()
  private var cancelTask: (() -> Void)?
  private var taskFinished = false
  private var successCommitted = false

  init(sessionId: String) {
    self.sessionId = sessionId
  }

  var progress: Double {
    lock.lock()
    defer { lock.unlock() }
    if let exportSession {
      return min(1.0, max(0.0, Double(exportSession.progress)))
    }
    return pendingProgress
  }

  var isCancelled: Bool {
    lock.lock()
    defer { lock.unlock() }
    return cancelled
  }

  func attach(_ session: AVAssetExportSession) {
    lock.lock()
    exportSession = session
    lock.unlock()
  }

  /// Register the asynchronous export task. If cancellation arrived before
  /// the task was available, forward it as soon as it is attached.
  func attachTaskCancellation(_ action: @escaping () -> Void) {
    lock.lock()
    let alreadyCancelled = cancelled
    let finished = taskFinished
    if !alreadyCancelled && !finished { cancelTask = action }
    lock.unlock()
    if alreadyCancelled && !finished { action() }
  }

  func clearTaskCancellation() {
    lock.lock()
    taskFinished = true
    cancelTask = nil
    lock.unlock()
  }

  /// Decide cancellation versus delivery atomically. After delivery wins,
  /// a late cancel must not revoke the output handed to the caller.
  func commitSuccess() -> Bool {
    lock.lock()
    defer { lock.unlock() }
    guard !cancelled else { return false }
    successCommitted = true
    return true
  }

  func cancel() {
    lock.lock()
    if successCommitted {
      lock.unlock()
      return
    }
    cancelled = true
    let session = exportSession
    let cancelTask = self.cancelTask
    self.cancelTask = nil
    lock.unlock()
    // Task cancellation is the supported path for the async export API;
    // cancelExport also handles the legacy callback-based export.
    cancelTask?()
    session?.cancelExport()
  }
}

final class VideoExportSessionRegistry {
  private var sessions: [String: VideoExportSession] = [:]
  private let lock = NSLock()

  func register(_ session: VideoExportSession) -> Bool {
    lock.lock()
    defer { lock.unlock() }
    // The compositor's overlay slot is process-wide. Until overlays are
    // carried by each composition, overlapping exports would mix projects.
    guard sessions.isEmpty else { return false }
    sessions[session.sessionId] = session
    return true
  }

  func session(for sessionId: String) -> VideoExportSession? {
    lock.lock()
    defer { lock.unlock() }
    return sessions[sessionId]
  }

  func unregister(_ session: VideoExportSession) {
    lock.lock()
    if sessions[session.sessionId] === session {
      sessions.removeValue(forKey: session.sessionId)
    }
    lock.unlock()
  }
}
