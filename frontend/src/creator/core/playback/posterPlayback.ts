// Playback-state helpers shared by the poster story viewer and the
// highlight viewer. Pure functions so the progression contract
// (segmented progress, auto-advance, veto rules) can be unit-tested
// without a device.
//
// Ownership: this file lives in `creator/core/playback` because it is a consumer of
// the creator timeline — `TimelineProjector`, the composition types and the transition
// engine. It used to sit in `utils/`, which meant a bottom-layer module imported a
// department's engine: the dependency pointed the wrong way, and every viewer that
// imports it (poster story, highlight viewer, archive) reached through `utils/` to get
// to the engine. The reference apps put the timing kernel with the engine it belongs to
// (TikTok's `com.bytedance.ies.nle` / `creationkit.nleeditor`, Instagram's
// `com.instagram.filterkit`) and the surfaces import it. See
// `.flagship/metrics/depop-module-shape.json` and `.flagship/metrics/ebay-module-shape.json`.
//
// Contract (Snapchat story-player managed layer):
//   - image/text frames advance on their authored durationMs;
//   - video frames advance when playback reaches the end — wall-clock
//     durationMs never cuts a video short;
//   - any managed layer above the media (sticker panel, share sheet,
//     options menu, confirm dialog, reply composer), a hold-pause, a
//     media error, or buffering vetoes auto-advance;
//   - progress for video frames tracks real playback position, not a
//     decorative timer.

import type { CreatorDocument } from '../projectStore/composition';
import type { ProjectedClip, ProjectedTimeline } from './TimelineProjector';
import {
  computeActiveTransition,
  type ActiveTransition,
} from './transitionTiming';
import { evaluateTransition } from '../../../../modules/thryft-media-export/src/transitionGraph';

/** End-of-video tolerance: timeUpdate ticks every ~200ms, so the last
 *  reported position can land a tick before the true duration. */
export const VIDEO_END_EPSILON_MS = 250;

/** Progress fraction for a video frame, clamped to 0..1.
 *  Returns 0 until the player reports a positive duration so the
 *  segment stays empty while metadata loads. */
export function videoFrameProgress(positionMs: number, durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  const p = positionMs / durationMs;
  if (!Number.isFinite(p)) return 0;
  return Math.min(1, Math.max(0, p));
}

/** True when playback has reached the end of a video frame. Requires a
 *  positive known duration so a zero-duration metadata gap never fires
 *  a spurious advance. */
export function didVideoReachEnd(positionMs: number, durationMs: number): boolean {
  return Number.isFinite(durationMs) && durationMs > 0 && positionMs >= durationMs - VIDEO_END_EPSILON_MS;
}

export interface AutoAdvanceVeto {
  /** Hold-to-pause (long-press) or any modal layer open above the media. */
  paused: boolean;
  /** Media failed to load — retry overlay is showing. */
  mediaError: boolean;
  /** Video is buffering — progression must not outrun playback. */
  buffering: boolean;
}

/** Whether the auto-advance timer is vetoed for the current frame. */
export function isAutoAdvanceBlocked(veto: AutoAdvanceVeto): boolean {
  return veto.paused || veto.mediaError || veto.buffering;
}

/** A story is live (shows "Nh left") only while it is active AND not yet
 *  expired. The archive endpoint returns expired stories under the
 *  archived bucket even though their status column stays 'active', so a
 *  status check alone would render a dishonest "0h left" pill. */
export function isStoryLive(story: { status: string; expiresAt: string }, nowMs: number): boolean {
  return story.status === 'active' && new Date(story.expiresAt).getTime() > nowMs;
}

/**
 * Honest completion rate: percentage of viewers who saw every frame.
 * Returns null when the story's true frame count is unknown — callers
 * must hide the metric rather than fabricate a denominator (the previous
 * implementation used the max frames any viewer reached, which reported
 * 100% completion whenever nobody finished the story).
 */
export function computeCompletionRate(
  viewers: ReadonlyArray<{ viewedFrameCount: number }>,
  totalFrameCount: number | null | undefined,
): number | null {
  if (!totalFrameCount || totalFrameCount <= 0) return null;
  if (viewers.length === 0) return 0;
  const completed = viewers.filter((v) => v.viewedFrameCount >= totalFrameCount).length;
  return Math.round((completed / viewers.length) * 100);
}

// ── Viewer page transitions ─────────────────────────────────────────
// The published-story viewer doesn't run a PlaybackClock — image/text
// frames advance on a wall-clock durationMs timer and video frames on
// playback end. `computeViewerActiveTransition` mirrors the composer's
// `computeActiveTransition` for that frame-local clock so the SAME
// engine (same preset table, same xfade tail-window semantics, same
// evaluated spec) drives the viewer's composite.

/**
 * Resolve the authored transition active at `elapsedMs` inside the
 * outgoing frame's window, or null outside it.
 *
 * The viewer's clock is frame-local — there is no absolute timeline —
 * so the boundary between `pageIndex` and `pageIndex + 1` is evaluated
 * as a two-page slice whose outgoing span starts at 0 and equals the
 * viewer's effective frame duration (`outgoingSpanMs`). Window math
 * (preset duration clamping, the span cap, the tail window, progress)
 * is delegated to the shared `computeActiveTransition`, then the
 * slice-local indices are remapped onto the real page pair.
 *
 * Reduced motion keeps the boundary and the authored window but
 * collapses every preset's evaluated spec to the fade family's
 * opacity cross-fade — no directional travel, rotation, strobe, or
 * displacement under the OS reduce-motion flag.
 */
export function computeViewerActiveTransition(params: {
  /** Parsed composition document (safeValidateDocument result). */
  document: CreatorDocument;
  /** Index of the outgoing page — the frame currently on screen. */
  pageIndex: number;
  /** Effective viewer span of the outgoing frame (ms) — the same value
   *  the progress segments advance on (`durationMs || 5000`). */
  outgoingSpanMs: number;
  /** Unblocked elapsed time inside the outgoing frame (ms). */
  elapsedMs: number;
  /** Collapse the motion vocabulary to an opacity cross-fade. */
  reducedMotion?: boolean;
}): ActiveTransition | null {
  const { document, pageIndex, outgoingSpanMs, elapsedMs, reducedMotion } = params;
  const pages = document.pages;
  if (pageIndex < 0 || pageIndex >= pages.length - 1) return null;
  if (!Number.isFinite(outgoingSpanMs) || outgoingSpanMs <= 0) return null;
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return null;
  const outgoing = pages[pageIndex];
  const incoming = pages[pageIndex + 1];
  // A two-page slice pins the outgoing span at 0 — the shared window
  // math is absolute-time based, and a slice makes the frame-local
  // elapsed value the correct absolute position.
  const sliceDocument: CreatorDocument = {
    ...document,
    pages: [outgoing, incoming],
  };
  const clip: ProjectedClip = {
    layerId: `viewer_${outgoing.id}`,
    assetId: `viewer_${outgoing.id}`,
    sourceUri: '',
    mediaType: 'image',
    sourceStartMs: 0,
    sourceEndMs: outgoingSpanMs,
    sourceDurationMs: outgoingSpanMs,
    timelineStartMs: 0,
    durationMs: outgoingSpanMs,
    speed: 1,
    volume: 1,
    reversed: false,
    pageId: outgoing.id,
  };
  // The effective-window rule the export chain applies gates the window
  // on the incoming span too (`duration < incoming clip`). The viewer
  // plays every frame in full, so the honest incoming span is the next
  // frame's own wall-clock length — authored durationMs, else the
  // media's projected length — never a fabricated bound.
  const incomingMedia = incoming.layers.find(
    (l) => l.type === 'media' && !l.hidden,
  );
  const incomingSpanMs = incomingMedia?.type === 'media'
    ? Math.max(
        0,
        ((incomingMedia.payload.trimEndMs ?? incomingMedia.payload.videoDurationMs ?? 0)
          - (incomingMedia.payload.trimStartMs ?? 0))
          / Math.max(incomingMedia.payload.speed ?? 1, 0.001),
      )
    : (incoming.durationMs ?? outgoingSpanMs);
  const incomingClip: ProjectedClip = {
    layerId: `viewer_${incoming.id}`,
    assetId: `viewer_${incoming.id}`,
    sourceUri: '',
    mediaType: 'image',
    sourceStartMs: 0,
    sourceEndMs: incomingSpanMs,
    sourceDurationMs: incomingSpanMs,
    timelineStartMs: outgoingSpanMs,
    durationMs: incomingSpanMs,
    speed: 1,
    volume: 1,
    reversed: false,
    pageId: incoming.id,
  };
  const sliceTimeline: ProjectedTimeline = {
    clips: [clip, incomingClip],
    overlays: [],
    totalDurationMs: outgoingSpanMs + incomingSpanMs,
  };
  const active = computeActiveTransition(sliceDocument, sliceTimeline, elapsedMs);
  if (!active) return null;
  return {
    ...active,
    fromPageIndex: pageIndex,
    toPageIndex: pageIndex + 1,
    spec: reducedMotion
      ? evaluateTransition('fade', active.progress)
      : active.spec,
  };
}
