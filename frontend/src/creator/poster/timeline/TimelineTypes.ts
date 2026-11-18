// ───────────────────────────────────────────────────────────────────────────
// Poster Timeline Types — genuine video timeline model for the Poster
// composer (spec: Poster timeline foundation).
//
// The legacy Poster composer used "frames" (pages) instead of a real video
// timeline. This module introduces a true timeline editor model: clips with
// trim ranges, speed, volume, and timed overlay layers, plus the operation
// vocabulary used to mutate the timeline state.
//
// Per the Zero-Gap audit (09_POSTER_TIMELINE_CAMERA_AUDIO §1), the timeline
// must be derived from canonical sequence data (PosterSequence), not from
// pages/layers with inconsistent timing semantics.
// ───────────────────────────────────────────────────────────────────────────

import type { CreatorDocument, CreatorLayer, SpeedCurve } from '../../core/projectStore/composition';
import { resolveTransitionDurationMs } from '../../../../modules/thryft-media-export/src/transitionGraph';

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

/**
 * The set of transition styles supported by the timeline operations and the
 * {@link TransitionEvaluator}. This is the timeline-native subset; the
 * broader {@link ../transitions/TransitionTypes.TransitionType} includes
 * additional preset styles (zoom, flash, spin) used by the frame-preset rail.
 */
export type TransitionType = 'cut' | 'fade' | 'dissolve' | 'slide' | 'wipe';

/**
 * A transition between two clips on the timeline. Stored on the timeline
 * state and evaluated by the {@link TransitionEvaluator} during playback
 * and export.
 */
export interface Transition {
  id: string;
  fromClipId: string;
  toClipId: string;
  type: TransitionType;
  durationMs: number;
}

/**
 * A crop rectangle applied to a clip's source media. Coordinates are
 * normalized (0..1) relative to the source frame dimensions, matching the
 * Skia draw-rect contract used by the render pipeline.
 */
export interface ClipCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PosterClip {
  id: string;
  assetId: string;
  sourceUri: string;
  /** Media kind — used by replaceClipAsset and the render pipeline. */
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
   * shape, matching {@link PosterClipRef.speedCurve} and
   * `MediaLayerPayloadSchema.speedCurve`). When present, the projection
   * uses {@link averageSpeed} over the curve for the wall-clock duration
   * and `speed` holds that average for display.
   */
  speedCurve?: SpeedCurve;
  /** Crop rectangle (normalized 0..1) applied to the source frame. */
  cropRect?: ClipCropRect;
  /** Rotation in degrees — one of 0, 90, 180, 270. */
  rotation?: number;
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
  /** Transitions between adjacent clips. Evaluated by TransitionEvaluator. */
  transitions?: Transition[];
  playheadMs: number;
  totalDurationMs: number;
  isPlaying: boolean;
}

export type TimelineOperation =
  | { type: 'trim'; clipId: string; edge: 'start' | 'end'; deltaMs: number }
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

/**
 * Sum of all clip durations (already speed-adjusted). This is the timeline
 * wall-clock length — the value the playhead scrubs against.
 */
export function computeTotalDuration(clips: PosterClip[]): number {
  return clips.reduce((sum, c) => sum + c.durationMs, 0);
}

// formatTimecode moved to creator/core/playback/timecode.ts: the a11y label builder in the
// capability layer speaks the same time to a screen reader, and a capability file may not import
// a feature to describe a duration.

// ── Canonical sequence schema (Zero-Gap audit §1) ───────────────────
// The PosterSequence is the authoritative temporal schema that replaces
// page-based derivation. It is migrated once from a page-based document
// and then serves as the single source of truth for the timeline editor,
// playback clock, and export pipeline.

/**
 * A reference to a clip in the canonical sequence. Unlike PosterClip
 * (which stores computed durationMs), PosterClipRef stores only the
 * source parameters — the duration is derived from trim + speed.
 */
export interface PosterClipRef {
  id: string;
  assetId: string;
  sourceUri: string;
  trimStartMs: number;
  trimEndMs: number;
  speed: number;
  volume: number;
  /** Variable speed curve (optional — absent for constant-speed clips). */
  speedCurve?: SpeedCurve;
  /** Reverse playback. */
  reversed?: boolean;
  /** Freeze frame timestamp (ms from clip start). */
  freezeFrameMs?: number;
  /** Freeze frame duration (ms). */
  freezeDurationMs?: number;
  /** Thumbnail URI for timeline strip display. */
  thumbnailUri?: string;
}

/**
 * A reference to an audio track in the canonical sequence.
 */
export interface AudioTrackRef {
  id: string;
  trackId: string | null;
  volume: number;
  startOffsetMs: number;
  originalVolume: number;
  fadeInMs: number;
  fadeOutMs: number;
}

/**
 * A reference to a transition between two clips in the canonical sequence.
 */
export interface TransitionRef {
  fromClipId: string;
  toClipId: string;
  presetId: string;
  durationMs: number;
}

/**
 * The canonical temporal schema for a Poster composition.
 *
 * Per the Zero-Gap audit, this replaces page-based derivation as the
 * authoritative timeline data. The timeline editor, playback clock, and
 * export pipeline all read from this sequence.
 */
export interface PosterSequence {
  clips: PosterClipRef[];
  audioTracks: AudioTrackRef[];
  transitions: TransitionRef[];
}

// ── Migration from page-based document ──────────────────────────────

/**
 * Migrate a page-based CreatorDocument into a canonical PosterSequence.
 *
 * This is a one-time migration performed when a legacy document is opened
 * in the timeline editor. Each page's media layer becomes a clip; non-media
 * layers become overlays (stored separately in the timeline state, not in
 * the sequence). Transitions between pages become TransitionRefs.
 *
 * Per the Zero-Gap audit §2, this fixes the correctness issues with the
 * legacy derivation:
 *   - Clip duration = (trimEnd - trimStart) / speed, NOT page duration
 *   - Speed curves use averageSpeed() for duration
 *   - All layers are processed (no break-after-video-layer)
 */
export function migrateDocumentToSequence(document: CreatorDocument): PosterSequence {
  const clips: PosterClipRef[] = [];
  const transitions: TransitionRef[] = [];

  for (let pageIdx = 0; pageIdx < document.pages.length; pageIdx++) {
    const page = document.pages[pageIdx];

    // Find the media layer (first visible media layer in the page)
    const mediaLayer = page.layers.find(
      (l): l is Extract<CreatorLayer, { type: 'media' }> =>
        l.type === 'media' && !l.hidden,
    );

    if (mediaLayer) {
      const payload = mediaLayer.payload;
      const trimStartMs = payload.trimStartMs ?? 0;
      const trimEndMs = payload.trimEndMs ?? (payload.videoDurationMs ?? 5000);

      clips.push({
        id: mediaLayer.id,
        assetId: mediaLayer.id,
        sourceUri: payload.mediaUri,
        trimStartMs,
        trimEndMs,
        speed: payload.speed ?? 1,
        volume: payload.volume ?? 1,
        speedCurve: payload.speedCurve as SpeedCurve | undefined,
        reversed: payload.reversed,
        freezeFrameMs: payload.freezeFrameMs,
        freezeDurationMs: payload.freezeDurationMs,
        thumbnailUri: payload.thumbnailUri,
      });
    }

    // Transition from this page to the next
    if (pageIdx < document.pages.length - 1 && page.transitionId) {
      const nextMediaLayer = document.pages[pageIdx + 1].layers.find(
        (l): l is Extract<CreatorLayer, { type: 'media' }> =>
          l.type === 'media' && !l.hidden,
      );
      if (mediaLayer && nextMediaLayer) {
        transitions.push({
          fromClipId: mediaLayer.id,
          toClipId: nextMediaLayer.id,
          presetId: page.transitionId,
          // The resolved window length — preset default or the page's
          // authored transitionDurationMs override (engine-clamped).
          durationMs: resolveTransitionDurationMs(page.transitionId, page.transitionDurationMs),
        });
      }
    }
  }

  // Audio tracks: extract from music layers across all pages
  const audioTracks: AudioTrackRef[] = [];
  for (const page of document.pages) {
    for (const layer of page.layers) {
      if (layer.type === 'music' && !layer.hidden) {
        const musicPayload = layer.payload;
        audioTracks.push({
          id: layer.id,
          trackId: musicPayload.trackId ?? null,
          volume: musicPayload.volume ?? 1,
          startOffsetMs: musicPayload.startOffsetMs ?? 0,
          originalVolume: musicPayload.originalVolume ?? 1,
          fadeInMs: musicPayload.fadeInMs ?? 0,
          fadeOutMs: musicPayload.fadeOutMs ?? 0,
        });
      }
    }
  }

  return {
    clips,
    audioTracks,
    transitions,
  };
}
