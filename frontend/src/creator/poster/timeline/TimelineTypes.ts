// ───────────────────────────────────────────────────────────────────────────
// Poster Timeline Types — the timeline editor's projection vocabulary.
//
// The canonical document is pages + layers (core/projectStore/composition);
// the timeline is a pure projection of it (TimelineProjector.projectTimeline)
// and every edit writes back through the document's commit/history path.
// Nothing in this module stores timeline state — a second temporal model
// beside the document is how two definitions start disagreeing, which is why
// the old `PosterSequence` "canonical schema" (declared authoritative, never
// wired to a single caller) was removed rather than maintained.
// ───────────────────────────────────────────────────────────────────────────

import type { SpeedCurve } from '../../core/projectStore/composition';

export interface TimeRange {
  startMs: number;
  endMs: number;
}

// A speed curve on the timeline is the document's own record — `SpeedCurve`,
// control points anchored to normalized 0..1 clip positions — and the maths that
// turns it into a duration is `averageSpeed` / `sampleSpeedAtPosition` in
// `modules/thryft-media-export/src/speedCurve.ts`. Until 2026-11-11 this file
// also declared a `SpeedCurvePoint` anchored to absolute source-media
// milliseconds. Nothing ever used it: every operation that needed a curve read
// the payload's record, and the projector is what converts normalized positions
// into media time. A second, unused unit for the same object is how two
// definitions start disagreeing, so it is gone; there is no
// `SpeedCurveEvaluator` either — that name lived only in these comments, which
// is how a model outlives its implementation.

export interface PosterClip {
  id: string;
  assetId: string;
  sourceUri: string;
  /** Media kind — trim eligibility and the render pipeline read it. */
  mediaType?: 'image' | 'video';
  trimStartMs: number;
  trimEndMs: number;
  /**
   * Full duration of the source asset (ms) — the bound for slip editing.
   * Sourced from `payload.videoDurationMs`; absent when unknown (slip is
   * then bounded by the current window end only).
   */
  sourceDurationMs?: number;
  speed: number; // 0.25 to 4.0
  volume: number; // 0.0 to 1.0
  thumbnailUri?: string;
  /** Computed: (trimEnd - trimStart) adjusted for speed. */
  durationMs: number;
  /**
   * Computed: absolute timeline start of this clip (cumulative sum of
   * preceding clips' wall-clock durations). Sourced from the projection —
   * more reliable than summing durations, which diverges when media-less
   * pages occupy timeline span.
   */
  timelineStartMs?: number;
  /**
   * Variable speed curve (normalized-position model — the authored payload
   * shape, `MediaLayerPayloadSchema.speedCurve`). When present, the
   * projection uses {@link averageSpeed} over the curve for the wall-clock
   * duration and `speed` holds that average for display.
   */
  speedCurve?: SpeedCurve;
  /** Reverse playback. */
  reversed?: boolean;
  /** Freeze frame timestamp (ms from clip start). */
  freezeFrameMs?: number;
  /**
   * Locked clips reject all mutating timeline operations (trim, split,
   * duplicate, delete, replace, speed, volume, reorder). Mirrors
   * `CreatorLayer.locked`, which canvas gestures already enforce — the
   * timeline must honor the same invariant. (Instagram Edits clip-lock
   * parity.)
   */
  locked?: boolean;
}

export interface OverlayLayer {
  id: string;
  type: 'text' | 'sticker' | 'product' | 'music' | 'drawing';
  timeRange: TimeRange;
  label: string;
  color?: string;
}

/**
 * An analyzed beat grid bound to one media source (GAP-EDT-07, wave 33).
 *
 * NOT document state: the beat grid is derived edit-time analysis produced
 * by `creator/core/audio` (`useBeatGrid` over the document's derived audio
 * source), never authored and never persisted — same standing as waveform
 * lane data, and for the same reason (the analysis is a function of the
 * media, and the media is the source of truth). Nothing in a document can
 * disagree with it, because nothing stores it.
 *
 * The `sourceUri` binding is what keeps snapping truthful: markers are
 * instants in THAT source's time, so only clips whose `sourceUri` matches
 * may snap to them — the same same-source rule the neighbour-boundary snap
 * already enforces. Timeline-space snapping (a music layer's beats moving
 * video trims) needs the layer's `startOffsetMs` mapped into OverlayLayer
 * semantics first; that is a separate contract act, not this type.
 */
export interface PosterBeatMarkers {
  /** The analyzed audio source these instants belong to. */
  sourceUri: string;
  /** Length of the analyzed window (ms) — normalizes instants for drawing. */
  durationMs: number;
  /** Beat instants in source time (ms, ascending). Empty when the analysis
   *  declined to produce a grid — presence here means presence of a grid. */
  markersMs: readonly number[];
}

export interface TimelineState {
  clips: PosterClip[];
  overlays: OverlayLayer[];
  playheadMs: number;
  totalDurationMs: number;
  isPlaying: boolean;
}

export type TimelineOperation =
  | { type: 'trim'; clipId: string; edge: 'start' | 'end'; deltaMs: number; snapped?: boolean }
  | { type: 'slip'; clipId: string; deltaMs: number }
  | { type: 'split'; clipId: string; atMs: number }
  | { type: 'delete'; clipId: string }
  | { type: 'duplicate'; clipId: string }
  | { type: 'reorder'; fromIndex: number; toIndex: number }
  | { type: 'replace'; clipId: string; newAssetId: string; newUri: string }
  | { type: 'speed'; clipId: string; speed: number }
  | { type: 'volume'; clipId: string; volume: number }
  | { type: 'moveOverlay'; overlayId: string; timeRange: TimeRange }
  | { type: 'seek'; ms: number }
  | { type: 'play' }
  | { type: 'pause' };

// formatTimecode moved to creator/core/playback/timecode.ts: the a11y label builder in the
// capability layer speaks the same time to a screen reader, and a capability file may not import
// a feature to describe a duration.
//
// The wall-clock total is NOT summed here: the projector (TimelineProjector)
// computes `totalDurationMs` with transition-boundary overlap folded in, and
// a second sum over raw clip durations would disagree with it the moment a
// transition exists. One computation, one owner.
