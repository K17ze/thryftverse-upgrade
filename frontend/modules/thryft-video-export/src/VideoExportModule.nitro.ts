/**
 * VideoExportModule — Nitro HybridObject spec for on-device video export.
 *
 * This is the single source of truth for the native video export module's JS
 * interface. Nitrogen codegen consumes this `.nitro.ts` file to generate
 * `HybridVideoExportModule.swift` (AVFoundation) and
 * `HybridVideoExportModule.kt` (Media3 Transformer) bindings.
 *
 * Unlike `ThryftMediaExport` (which consumes the full CreatorDocument JSON),
 * this module operates on a flattened, single-clip `VideoExportRequest` — a
 * local file URI plus a set of deterministic edits (trim, speed, reverse,
 * freeze-frame, mute, overlays). This mirrors the flagship path used by
 * CapCut, VN and Instagram Edits: a native module driving AVFoundation
 * (iOS) + Media3 Transformer (Android) via Nitro Modules, with three
 * execution paths the native side picks between:
 *
 *   1. remux    — no edits, same codec/container → stream-copy (no re-encode).
 *   2. transcode — edits that only touch container/timing (trim, mute, speed
 *                  on a single track) → re-encode video, passthrough or
 *                  re-encode audio.
 *   3. compose  — edits that require compositing (overlays, reverse,
 *                  freeze-frame, resolution change) → full re-encode through
 *                  a composition pipeline.
 *
 * Progress is polled via `getExportProgress(sessionId)` (0..1) so the JS side
 * can drive a progress bar on its own cadence. Cancellation is via
 * `cancelExport(sessionId)`.
 *
 * Reference implementations:
 *   - react-native-video-pipeline (nightlybuildgroup)
 *   - react-native-nitro-video-editor (fullsnack-DEV)
 */
import type { HybridObject } from 'react-native-nitro-modules';

// ── Speed curve (type-only import — erased at runtime) ──────────────
// The shape comes from the shared media contract in the sibling module
// (`thryft-media-export/src/speedCurve.ts`), which is the same record the creator
// document validates (`SpeedCurveSchema` in `core/projectStore/composition/layers.ts`)
// and the same one the backend mirrors. Until 2026-11-10 (wave 20) this line
// pointed at `src/creator/poster/speedcurves/SpeedCurveTypes.ts` — a native export
// contract depending on a Poster feature, and the only import from
// `frontend/modules/**` into `frontend/src/**` anywhere in the tree; wave 21 removed
// that upward edge by pointing it at its own tree. Whether a Nitro ABI should reach
// outside its own package at all is a packaging question still open, recorded in
// docs/audits/2026-11-10-full-reference-parity/10-editor-creator-reference-anatomy.md.
import type { SpeedCurve } from '../../thryft-media-export/src/speedCurve';

// ── Overlays ────────────────────────────────────────────────────────

/**
 * A text or sticker overlay burned into the output video. The shape mirrors
 * the backend's overlay layer model in `compositionRenderer.ts` (text via
 * `drawtext`/SVG, stickers via rasterised SVG → PNG composite) so the native
 * render matches the FFmpeg render pixel-for-pixel.
 *
 * Geometry is normalised 0..1 relative to the output frame, matching the
 * backend's `layerTopLeft` convention.
 */
/**
 * Overlay discriminator. A string union (not a single literal) so Nitrogen
 * can lower it to a C++ enum — bare single literals are ambiguous between
 * `std::string` and a discriminating enum at the JSI boundary.
 */
export type VideoOverlayKind = 'text' | 'sticker';

/** Horizontal text alignment within a text overlay's box. Named (not
 *  inline) because Nitrogen requires unions to be extracted types. */
export type VideoTextAlignment = 'left' | 'center' | 'right';

export interface VideoTextOverlay {
  id: string;
  kind: VideoOverlayKind;
  /** Top-left X in normalised 0..1 output-frame space. */
  x: number;
  /** Top-left Y in normalised 0..1 output-frame space. */
  y: number;
  /** Width in normalised 0..1 output-frame space. */
  width: number;
  /** Height in normalised 0..1 output-frame space. */
  height: number;
  /** Rotation in degrees around the overlay centre. */
  rotationDeg: number;
  /** Opacity 0..1. */
  opacity: number;
  /** The text string to render. */
  text: string;
  /** Font size in output-frame pixels. */
  fontSize: number;
  /** Text fill colour (CSS hex, e.g. '#ffffff'). */
  textColor: string;
  /** Optional background colour behind the text (CSS hex). */
  backgroundColor?: string;
  /** Horizontal text alignment within the overlay box. */
  alignment?: VideoTextAlignment;
  /** Visible window in output-timeline milliseconds (after trim/speed/freeze — the timeline the viewer sees). Omitted start = 0, omitted end = until the clip ends. The overlay is drawn when startMs <= t < endMs. */
  startMs?: number;
  /** Visible window in output-timeline milliseconds (after trim/speed/freeze — the timeline the viewer sees). Omitted start = 0, omitted end = until the clip ends. The overlay is drawn when startMs <= t < endMs. */
  endMs?: number;
}

export interface VideoStickerOverlay {
  id: string;
  kind: VideoOverlayKind;
  /** Top-left X in normalised 0..1 output-frame space. */
  x: number;
  /** Top-left Y in normalised 0..1 output-frame space. */
  y: number;
  /** Width in normalised 0..1 output-frame space. */
  width: number;
  /** Height in normalised 0..1 output-frame space. */
  height: number;
  /** Rotation in degrees around the overlay centre. */
  rotationDeg: number;
  /** Opacity 0..1. */
  opacity: number;
  /**
   * The sticker SVG markup. Matches the backend's sticker overlay path in
   * `compositionRenderer.ts` (`buildStickerLayerSvg`). Kept for provenance —
   * neither AVFoundation nor Media3 can rasterise SVG natively, so the JS
   * adapter rasterises it via Skia (`Skia.SVG.MakeFromString`) to a temp PNG
   * and passes `stickerImageUri`. Exactly one of `stickerSvg` /
   * `stickerImageUri` must be set; the native side prefers the image.
   */
  stickerSvg?: string;
  /** file:// URI of the pre-rasterised sticker bitmap (PNG). Preferred by
   *  the native implementations — avoids shipping an SVG rasteriser. */
  stickerImageUri?: string;
  /** Visible window in output-timeline milliseconds (after trim/speed/freeze — the timeline the viewer sees). Omitted start = 0, omitted end = until the clip ends. The overlay is drawn when startMs <= t < endMs. */
  startMs?: number;
  /** Visible window in output-timeline milliseconds (after trim/speed/freeze — the timeline the viewer sees). Omitted start = 0, omitted end = until the clip ends. The overlay is drawn when startMs <= t < endMs. */
  endMs?: number;
}

/**
 * Discriminated union of overlay kinds. Today only 'text' and 'sticker' are
 * supported — the two overlay types the backend burns in for video.
 */
export type VideoOverlay = VideoTextOverlay | VideoStickerOverlay;

// ── Request ─────────────────────────────────────────────────────────

/**
 * A single-clip video export request. The native module picks one of three
 * execution paths (remux / transcode / compose) based on which fields are
 * populated — see the module README for the decision matrix.
 */
export interface VideoExportRequest {
  /** Local file:// URI of the source video. */
  sourceUri: string;
  /** Trim window start in milliseconds. Omit for the source start. */
  trimStartMs?: number;
  /** Trim window end in milliseconds. Omit for the source end. */
  trimEndMs?: number;
  /** Constant playback speed (0.25..4). Ignored when `speedCurve` is set. */
  speed?: number;
  /** Optional variable speed curve. Takes precedence over `speed`. */
  speedCurve?: SpeedCurve;
  /** Reverse the clip playback direction. */
  reversed?: boolean;
  /** Timestamp (ms) of the frame to freeze. */
  freezeFrameMs?: number;
  /** Duration (ms) to hold the freeze frame. */
  freezeDurationMs?: number;
  /** Mute the source audio track entirely. */
  muteAudio?: boolean;
  /** Text/sticker overlays to burn into the output. */
  overlays?: VideoOverlay[];
  /** Output container. Only 'mp4' is supported today; typed as string for
   *  the same Nitro literal-ambiguity reason as `mimeType`. */
  outputFormat?: string;
  /** Target output width in pixels. Omit for source-native. */
  outputWidth?: number;
  /** Target output height in pixels. Omit for source-native. */
  outputHeight?: number;
  /**
   * Target video bitrate in kbps. Omit for the platform default. The value
   * is a *target* — the platforms enforce it with different fidelity, so a
   * caller that needs to know what was produced should read
   * `VideoExportResult.measuredBitrateKbps` rather than assume this number:
   *
   * - **Android (Media3 Transformer):** routed into the video encoder via
   *   `DefaultEncoderFactory` → `VideoEncoderSettings.bitrate` on both
   *   re-encode paths (transcode, compose). The codec then owns it: the
   *   hardware encoder clamps the request into its supported range, and
   *   Media3 may deviate from requested settings to avoid a codec-config
   *   failure. Treated as an average-rate target under the encoder's own
   *   rate-control mode.
   * - **iOS (AVAssetExportSession):** the session API has no per-bitrate
   *   control — real `kVTCompressionPropertyKey_AverageBitRate` control
   *   would require an AVAssetReader/Writer pipeline this module does not
   *   have. The value selects the closest `AVAssetExportPreset` quality
   *   tier (Low < ~1.2 Mbps ≤ Medium < ~5 Mbps ≤ Highest). Tolerance is
   *   wide: the tier is the honest statement, not the number. Apple's
   *   quality tiers can also constrain output dimensions when
   *   `outputWidth`/`outputHeight` are unset.
   * - **Remux:** a stream copy cannot change an elementary stream's rate,
   *   so setting this field always selects a re-encode path.
   *
   * Must be finite and > 0 — non-positive or non-finite values reject as
   * `invalid_input` rather than being silently dropped.
   */
  outputBitrateKbps?: number;
  /** Stable id for cancellation + progress polling. */
  sessionId: string;
}

// ── Result ──────────────────────────────────────────────────────────

/**
 * The rendered output. `uri` is a local file:// URI ready for upload via the
 * existing mediaUploadPipeline.
 */
export interface VideoExportResult {
  /** Local file:// URI of the rendered output. */
  uri: string;
  /** Output width in pixels. */
  width: number;
  /** Output height in pixels. */
  height: number;
  /** Output duration in milliseconds. */
  durationMs: number;
  /** Output file size in bytes. */
  sizeBytes: number;
  /** Output MIME type. Only 'video/mp4' today; typed as string because a
   *  bare string literal cannot cross the Nitro boundary unambiguously. */
  mimeType: string;
  /**
   * Echo of `VideoExportRequest.outputBitrateKbps` when the request set a
   * target — present so a caller can compare requested vs produced without
   * threading the request through the result. Absent when no target was
   * requested (and always absent on remux, where a bitrate request would
   * have forced a re-encode instead).
   */
  requestedBitrateKbps?: number;
  /**
   * The produced output's measured average bitrate in kbps. What is being
   * measured differs by what the platform reports:
   *
   * - **Android re-encode paths:** the video-track average reported by
   *   Media3's `ExportResult.averageVideoBitrate` (bits/sec ÷ 1000).
   * - **Android remux:** the source video track's declared rate
   *   (`MediaFormat.KEY_BIT_RATE`) — the copy preserves it bit-for-bit.
   * - **iOS:** the output video track's `estimatedDataRate`.
   * - **Fallback on every path** (no per-track rate reported): the overall
   *   container rate `sizeBytes` × 8 ÷ `durationMs`, which includes the
   *   audio track and container overhead and therefore reads slightly
   *   above the video-only rate.
   *
   * Absent only when the verified file reports no usable duration.
   */
  measuredBitrateKbps?: number;
}

// ── Errors ──────────────────────────────────────────────────────────

/**
 * Why a device declined. These strings are the contract with the native
 * capability probe (`MediaCapabilities.CapabilityReason` in the Android module);
 * the prose that travels beside them is for logs, never for UI. The app renders
 * its own localised copy from the code, which is why the code is carried here at
 * all instead of being folded into a message a user might have to read in a
 * language it was not written in.
 */
export type VideoExportUnsupportedReason =
  | 'codec_unavailable'
  | 'decoder_resolution_unavailable'
  | 'encoder_unavailable';

/**
 * Discriminated union of export failures. The JS wrapper (`exportVideoViaNative`)
 * normalises native throws into this shape so callers can switch on `type`
 * without parsing error strings.
 */
export type VideoExportError =
  | { type: 'cancelled' }
  /**
   * Two different situations carry this tag and the distinction matters to the
   * caller. No `reason` means the native module is not linked — the documented
   * fallback is the backend render path. A `reason` means this device declined
   * this specific job for a stated capability cause, which the backend path may
   * still be able to do on a server that has its own decoders.
   */
  | { type: 'unsupported'; reason?: VideoExportUnsupportedReason; message?: string }
  | { type: 'render_failed'; message: string }
  | { type: 'invalid_input'; message: string };

// ── HybridObject spec ──────────────────────────────────────────────

/**
 * Nitro HybridObject for on-device video export.
 *
 * Nitrogen codegen generates `HybridVideoExportModule.swift` (AVFoundation)
 * and `HybridVideoExportModule.kt` (Media3 Transformer) from this interface.
 */
export interface VideoExportModule
  extends HybridObject<{ ios: 'swift'; android: 'kotlin' }> {
  /**
   * Returns true only when the native module is linked and the underlying
   * platform pipeline (AVFoundation / Media3 Transformer) is available.
   * On web, Expo Go, or a build without the native module, returns false.
   */
  isAvailable(): boolean;

  /**
   * Export a video according to the request. The native side picks one of
   * three execution paths (remux / transcode / compose) based on the request
   * fields. Resolves with the rendered output's local file URI + metadata.
   *
   * Rejects with a `VideoExportError`-shaped object on failure.
   */
  exportVideo(request: VideoExportRequest): Promise<VideoExportResult>;

  /**
   * Cancel an in-progress export by session id. Aborts the native pipeline
   * (AVAssetExportSession / Media3 Transformer) and causes the corresponding
   * `exportVideo` promise to reject with `{ type: 'cancelled' }`.
   */
  cancelExport(sessionId: string): void;

  /**
   * Poll the progress of an in-progress export by session id. Returns a
   * value in 0..1. Returns 0 for an unknown / completed / cancelled session.
   */
  getExportProgress(sessionId: string): number;
}
