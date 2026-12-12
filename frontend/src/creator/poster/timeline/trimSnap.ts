// ───────────────────────────────────────────────────────────────────────────
// trimSnap — live snap targets for timeline trim drags.
//
// The commit path (useClipOps.handleTrim) already snaps a released trim to
// the playhead (±150ms), to a same-source neighbour's trim boundary, and
// quantizes to the project frame grid. This module computes the SAME targets
// up front, expressed in the drag's pixel space, so ClipThumb can pull the
// edge magnetically and fire a detent haptic while the finger is still
// down — the CapCut/Edits feel. The commit path stays the authority: a
// snapped release lands exactly on its target, where the commit-time snap
// is idempotent.
//
// Targets are `trimDeltaSV` pixel deltas (0 = no drag). Conversion mirrors
// handleTrim exactly:
//   timelineDeltaMs = px / pxPerMs          (wall-clock ms)
//   sourceDeltaMs   = timelineDeltaMs * speed (source ms)
// ───────────────────────────────────────────────────────────────────────────

/** Finger-precision snap radius in px — independent of zoom level. */
export const TRIM_SNAP_PX = 10;

/**
 * The clip fields the snap math reads. `PosterClip` satisfies this
 * structurally; the narrow shape keeps the module unit-testable.
 */
export interface TrimSnapClip {
  sourceUri: string;
  /** Absolute folded-timeline start (ProjectedClip.timelineStartMs). */
  timelineStartMs?: number;
  /** Wall-clock (speed-adjusted) duration. */
  durationMs: number;
  trimStartMs: number;
  trimEndMs: number;
  /** Full source length — bounds the end-edge source snap when known. */
  sourceDurationMs?: number;
  speed: number;
}

export interface TrimSnapTargets {
  /** Snap deltas (px) for the start handle, in trimDeltaSV space. */
  start: number[];
  /** Snap deltas (px) for the end handle, in trimDeltaSV space. */
  end: number[];
}

/**
 * A placed music layer's timeline geometry — the seam the music-driven
 * beat snap maps source-time beats through (GAP-EDT-07 timeline half).
 */
export interface MusicBeatPlacement {
  /** Absolute folded-timeline start of the music track (ms). */
  startTimelineMs: number;
  /** Absolute timeline end of the audible window; null when unbounded. */
  endTimelineMs: number | null;
  /** Where playback begins inside the source track (ms). */
  sourceStartMs: number;
}

/**
 * Map beat instants in the MUSIC track's source time to absolute timeline
 * ms. Markers arrive ascending and the mapping is a constant offset, so
 * the output stays ascending. Beats landing outside the track's audible
 * window (before its timeline start, or past its end) are dropped — a
 * snap to an inaudible instant would pull the edge somewhere the user
 * can never hear the beat.
 */
export function mapMusicBeatsToTimelineMs(
  markersMs: readonly number[],
  placement: MusicBeatPlacement,
): number[] {
  const out: number[] = [];
  for (const markerMs of markersMs) {
    if (!Number.isFinite(markerMs)) continue;
    const timelineMs = placement.startTimelineMs + (markerMs - placement.sourceStartMs);
    if (timelineMs < placement.startTimelineMs) continue;
    if (placement.endTimelineMs != null && timelineMs > placement.endTimelineMs) continue;
    out.push(timelineMs);
  }
  return out;
}

const EMPTY: TrimSnapTargets = { start: [], end: [] };

/**
 * Compute the live snap targets for one clip's two trim handles.
 *
 * `pxPerMs` is the track's pixel-per-timeline-ms scale (the same value
 * ClipThumb's pxToMs consumes). Returns empty arrays when the scale is not
 * yet measurable — snapping simply stays off until first layout.
 */
export function computeTrimSnapTargetsPx(
  clip: TrimSnapClip,
  clips: readonly TrimSnapClip[],
  clipIndex: number,
  playheadMs: number,
  pxPerMs: number,
  beatMarkersMs?: readonly number[],
  musicBeatTimelineMs?: readonly number[],
): TrimSnapTargets {
  if (!Number.isFinite(pxPerMs) || pxPerMs <= 0) return EMPTY;
  const speed = clip.speed > 0 ? clip.speed : 1;
  const clipStartMs = clip.timelineStartMs ?? 0;
  // Source ms → drag px: sourceDelta = (px / pxPerMs) * speed  ⇒  px = sourceDelta * pxPerMs / speed.
  const sourceDeltaToPx = (sourceDeltaMs: number) => (sourceDeltaMs * pxPerMs) / speed;
  // Timeline ms → drag px: timelineDelta = px / pxPerMs  ⇒  px = timelineDelta * pxPerMs.
  const timelineDeltaToPx = (timelineDeltaMs: number) => timelineDeltaMs * pxPerMs;

  const start: number[] = [];
  const end: number[] = [];

  // ── Playhead snap (both edges) ──────────────────────────────────────
  // The dragged edge's timeline position is edgeStartMs + px/pxPerMs;
  // snapping to the playhead means px = (playheadMs - edgeStartMs) * pxPerMs.
  start.push(timelineDeltaToPx(playheadMs - clipStartMs));
  end.push(timelineDeltaToPx(playheadMs - (clipStartMs + clip.durationMs)));

  // ── Same-source neighbour boundary snap ─────────────────────────────
  // Mirrors handleTrim: only meaningful when the neighbour shares the
  // source asset, since trim values are source-time, not timeline-time.
  if (clipIndex > 0) {
    const prev = clips[clipIndex - 1];
    if (prev && prev.sourceUri === clip.sourceUri) {
      start.push(sourceDeltaToPx(prev.trimEndMs - clip.trimStartMs));
    }
  }
  if (clipIndex >= 0 && clipIndex < clips.length - 1) {
    const next = clips[clipIndex + 1];
    if (next && next.sourceUri === clip.sourceUri) {
      end.push(sourceDeltaToPx(next.trimStartMs - clip.trimEndMs));
    }
  }

  // ── Beat grid snap (GAP-EDT-07) ───────────────────────────────────────
  // Markers are instants in this clip's own SOURCE time — callers pass
  // them only when the analyzed audio belongs to this clip's source
  // (same-source rule, like the neighbour snap above). In source time a
  // beat target converts exactly like a neighbour target.
  if (beatMarkersMs && beatMarkersMs.length > 0) {
    for (const markerMs of beatMarkersMs) {
      start.push(sourceDeltaToPx(markerMs - clip.trimStartMs));
      end.push(sourceDeltaToPx(markerMs - clip.trimEndMs));
    }
  }

  // ── Music beat snap (GAP-EDT-07 timeline half) ──────────────────────
  // Markers here are ABSOLUTE timeline instants — callers map them from
  // the placed music track's geometry (mapMusicBeatsToTimelineMs) before
  // passing them in. Timeline-space targets use the same conversion as
  // the playhead snap, for every clip regardless of source.
  if (musicBeatTimelineMs && musicBeatTimelineMs.length > 0) {
    for (const beatMs of musicBeatTimelineMs) {
      start.push(timelineDeltaToPx(beatMs - clipStartMs));
      end.push(timelineDeltaToPx(beatMs - (clipStartMs + clip.durationMs)));
    }
  }

  // ── Source edges ────────────────────────────────────────────────────
  // trimStart → 0 and trimEnd → sourceDurationMs coincide with the
  // worklet's hard clamps; listing them here turns the boundary into a
  // detent (the pull lands exactly on the clamp value).
  start.push(sourceDeltaToPx(-clip.trimStartMs));
  if (clip.sourceDurationMs != null && clip.sourceDurationMs > 0) {
    end.push(sourceDeltaToPx(clip.sourceDurationMs - clip.trimEndMs));
  }

  return { start: dedupeFinite(start), end: dedupeFinite(end) };
}

/** Drop non-finite values and near-duplicates (two targets can coincide
 *  — e.g. the playhead sitting on a clip boundary). */
function dedupeFinite(values: number[]): number[] {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    const key = Math.round(v * 100) / 100;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(v);
  }
  return out;
}

/**
 * Nearest snap target within `radiusPx` of `deltaPx`, or -1.
 *
 * Worklet-safe (plain loop, no closures) — called inside the trim pan
 * worklets on the UI thread. Targets outside [minPx, maxPx] are ignored:
 * the worklet's headroom clamp already forbids them, so a snap there
 * could never commit.
 */
export function nearestTrimSnapIndex(
  targets: readonly number[],
  deltaPx: number,
  radiusPx: number,
  minPx: number,
  maxPx: number,
): number {
  'worklet';
  let best = -1;
  let bestDist = radiusPx;
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!Number.isFinite(t) || t < minPx || t > maxPx) continue;
    const d = Math.abs(t - deltaPx);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

/**
 * Commit-path beat snap (GAP-EDT-07): nearest beat marker to
 * `targetSourceMs` within `radiusMs`, or null.
 *
 * This mirrors handleTrim's existing snap family (playhead ±SNAP_MS,
 * same-source neighbour ±SNAP_MS, then frame quantization): the radius is
 * the same wall-clock-style constant in SOURCE ms, the comparison is
 * strict (`< radius`, same as the playhead snap), and ties keep the
 * earlier marker because markers are ascending. The live drag path needs
 * no equivalent helper — beat targets already ride the pixel-space target
 * arrays via `computeTrimSnapTargetsPx`'s optional `beatMarkersMs`.
 */
/**
 * Commit-path music beat snap (GAP-EDT-07 timeline half): nearest
 * TIMELINE-space beat marker to `targetMs` within `radiusMs`, or null.
 * Same contract as `nearestBeatSourceMs` (strict `< radius`, ties keep
 * the earlier marker because markers are ascending) — only the space
 * differs: these instants are absolute timeline ms mapped from the
 * placed music track, so the comparison happens where the finger moves.
 */
export function nearestTimelineBeatMs(
  markers: readonly number[],
  targetMs: number,
  radiusMs: number,
): number | null {
  let best: number | null = null;
  let bestDist = radiusMs;
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    if (!Number.isFinite(m)) continue;
    const d = Math.abs(m - targetMs);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}

export function nearestBeatSourceMs(
  markers: readonly number[],
  targetSourceMs: number,
  radiusMs: number,
): number | null {
  let best: number | null = null;
  let bestDist = radiusMs;
  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    if (!Number.isFinite(m)) continue;
    const d = Math.abs(m - targetSourceMs);
    if (d < bestDist) {
      bestDist = d;
      best = m;
    }
  }
  return best;
}
