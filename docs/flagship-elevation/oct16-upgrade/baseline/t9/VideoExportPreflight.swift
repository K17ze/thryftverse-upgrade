//
//  VideoExportPreflight.swift
//  thryft-video-export
//
//  Device-capability preflight — the iOS counterpart of Android's
//  MediaCapabilities.requireDeviceCanRun.
//
//  The same reasoning applies on both platforms: an export that is
//  guaranteed to fail should be refused before the user waits through a
//  multi-second composition, and the refusal should say why. On Android
//  the answer comes from MediaCodecList; on iOS the framework's own
//  statements are AVAssetTrack.isPlayable (can this track be decoded on
//  this device — covers DRM-free but codec-less sources such as an
//  AV1/ProRes variant the handset cannot read) and
//  AVAssetExportSession.exportPresets(compatibleWith:) (can this asset
//  be written with the chosen preset).
//
//  Reference point, from the pulled Snapchat artifact: that app ships its
//  own decoder stack in native (libavcodec/libavformat/dav1d + libmesdk),
//  so it never asks the device. Thryftverse relies on the platform, so the
//  device's capability has to be read and stated instead of discovered
//  halfway through a render.
//
//  Like the Android probe, this is fail-open: if a capability question
//  itself fails, the export proceeds and whatever genuinely fails is
//  reported by the pipeline. A failed question must not invent a wall.
//

import Foundation
import AVFoundation
import CoreMedia

enum VideoExportPreflight {

  // MARK: - Decode preflight

  /// Refuse a source whose tracks this device cannot decode.
  ///
  /// Only call for paths that decode (transcode/compose). The remux path
  /// stream-copies the tracks — a file the device cannot decode is still
  /// a file it can copy, so probing it would invent a refusal.
  ///
  /// - Parameters:
  ///   - includeAudio: whether the audio track will actually be fed into
  ///     the pipeline. Mirrors VideoCompositionBuilder: audio is dropped
  ///     for muted and reversed exports, and an undecodable track that is
  ///     never decoded is not a wall.
  static func requireDecodableTracks(
    videoTrack: AVAssetTrack,
    audioTrack: AVAssetTrack?,
    includeAudio: Bool
  ) async throws {
    try await requirePlayable(videoTrack, role: "video")
    if includeAudio, let audioTrack {
      try await requirePlayable(audioTrack, role: "audio")
    }
  }

  private static func requirePlayable(
    _ track: AVAssetTrack,
    role: String
  ) async throws {
    let playable: Bool
    do {
      playable = try await track.load(.isPlayable)
    } catch {
      // The question failed — that is not evidence of a wall.
      return
    }
    guard !playable else { return }
    let codec = await codecName(for: track)
    throw VideoExportFailure.unsupported(
      "codec_unavailable: this device cannot decode the \(role) track" +
        (codec.map { " (\($0))" } ?? "") +
        ". The file can be exported only on a device that supports its codec.")
  }

  // MARK: - Codec identification

  /// A readable codec name for error detail and logs, from the track's
  /// format descriptions (the media sub-type four-character code).
  /// `nil` when the description cannot be loaded.
  static func codecName(for track: AVAssetTrack) async -> String? {
    let descriptions: [CMFormatDescription]
    do {
      descriptions = try await track.load(.formatDescriptions)
    } catch {
      return nil
    }
    guard let first = descriptions.first else { return nil }
    return fourCCName(CMFormatDescriptionGetMediaSubType(first))
  }

  /// Map a media sub-type four-character code to a readable codec name.
  /// Unknown codes are returned verbatim so the detail is never fabricated.
  static func fourCCName(_ code: FourCharCode) -> String {
    let raw = fourCCString(code)
    switch raw {
    case "avc1", "avc3": return "H.264"
    case "hvc1", "hev1": return "HEVC"
    case "av01": return "AV1"
    case "vp08": return "VP8"
    case "vp09": return "VP9"
    case "mp4v": return "MPEG-4 Visual"
    case "jpeg", "mjpa", "mjpb": return "Motion JPEG"
    case "apcn", "apch", "apcs", "apco", "ap4h", "ap4x": return "ProRes"
    case "mp4a": return "AAC"
    case "ac-3": return "AC-3"
    case "ec-3": return "E-AC-3"
    case "alac": return "ALAC"
    case "Opus": return "Opus"
    case "lpcm": return "LPCM"
    default: return raw.isEmpty ? "unknown codec" : raw
    }
  }

  /// FourCC codes are big-endian: the first byte is the most significant.
  static func fourCCString(_ code: FourCharCode) -> String {
    var chars: [Character] = []
    chars.reserveCapacity(4)
    var shift = 24
    while shift >= 0 {
      let byte = UInt8(truncatingIfNeeded: code >> UInt32(shift))
      guard byte >= 0x20, let scalar = Unicode.Scalar(UInt32(byte)) else {
        return ""  // non-printable sub-type — report nothing rather than garbage
      }
      chars.append(Character(scalar))
      shift -= 8
    }
    return String(chars)
  }

  // MARK: - Preset compatibility

  /// Presets this asset can be written with — used to enrich the failure
  /// detail when session creation rejects the chosen preset.
  ///
  /// `exportPresets(compatibleWith:)` is deprecated as of iOS 18 in favour
  /// of an async variant, but remains functional; it is called only on
  /// the failure path, never in the hot path.
  static func compatiblePresets(for asset: AVAsset) -> [String] {
    AVAssetExportSession.exportPresets(compatibleWith: asset)
  }
}
