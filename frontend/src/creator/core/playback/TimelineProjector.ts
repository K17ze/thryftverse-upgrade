/**
 * TimelineProjector — projects the composition document into a canonical
 * timeline.
 *
 * Per the Zero-Gap audit (09_POSTER_TIMELINE_CAMERA_AUDIO §1–§2), the
 * timeline must be derived from canonical sequence data, not from pages/
 * layers with inconsistent timing semantics. This projector iterates pages
 * in order, extracts media layers as clips (with trim/speed-adjusted
 * durations), and extracts non-media layers as overlays with correct time
 * ranges.
 *
 * Key correctness fixes over the legacy derivation:
 *   - Clip duration = (trimEnd - trimStart) / speed, NOT page duration
 *   - Speed curves use averageSpeed() for duration calculation
 *   - timelineStartMs = cumulative sum of previous clip durations
 *   - Overlays use layer.timeRange if present, otherwise the clip's range
 *   - All layers are processed (no break-after-video-layer)
 *
 * Design references:
 *   - composition.ts: CreatorDocument, CreatorPage, CreatorLayer
 *   - modules/thryft-media-export/src/speedCurve.ts: the speed bounds and averageSpeed
 *     (the contract the backend mirrors; see `projectTimeline`'s clip-duration note)
 *   - TimelineTypes.ts: PosterClip, OverlayLayer
 */
import type { CreatorDocument, CreatorPage, CreatorLayer } from '../projectStore/composition';
import { averageSpeed, type SpeedCurve } from '../../../../modules/thryft-media-export/src/speedCurve';
import { effectiveBoundaryWindowMs } from './transitionTiming';

// ── Projected types ─────────────────────────────────────────────────

export type ProjectedClip = {
  layerId: string;
  assetId: string;
  sourceUri: string;
  /** Media kind — 'image' pages are static clips; 'video' pages are trimmable. */
  mediaType: 'image' | 'video';
  /** Trim start in the source asset (ms). */
  sourceStartMs: number;
  /** Trim end in the source asset (ms). */
  sourceEndMs: number;
  /** Full source asset duration (ms) — bounds slip editing. */
  sourceDurationMs: number;
  /** Where in the timeline this clip plays (ms, absolute). */
  timelineStartMs: number;
  /** Speed-adjusted duration (ms). */
  durationMs: number;
  /** Playback speed multiplier (constant or average of a speed curve). */
  speed: number;
  /** Variable speed curve (optional — absent for constant-speed clips). */
  speedCurve?: SpeedCurve;
  /** Audio volume (0..1). */
  volume: number;
  /** Reverse playback. */
  reversed: boolean;
  /** Freeze frame timestamp (ms from clip start). */
  freezeFrameMs?: number;
  /** Freeze frame duration (ms). */
  freezeDurationMs?: number;
  /** Thumbnail URI for timeline strip display. */
  thumbnailUri?: string;
  /** The page this clip was derived from. */
  pageId: string;
};

export type ProjectedOverlayType = 'text' | 'sticker' | 'product' | 'drawing';

export type ProjectedOverlay = {
  layerId: string;
  type: ProjectedOverlayType;
  /** Time range within the timeline (absolute ms). */
  timeRange: { startMs: number; endMs: number };
  /** The page this overlay was derived from. */
  pageId: string;
};

export type ProjectedTimeline = {
  clips: ProjectedClip[];
  overlays: ProjectedOverlay[];
  totalDurationMs: number;
};

// ── Projection ──────────────────────────────────────────────────────

/**
 * Project a composition document into a canonical timeline.
 *
 * Algorithm:
 * 1. Iterate pages in order.
 * 2. For each page, find the media layer → create a ProjectedClip:
 *    - Use trimStartMs/trimEndMs from payload (default to 0..videoDurationMs)
 *    - Compute durationMs = (trimEnd - trimStart) / speed
 *    - If speedCurve present, use averageSpeed() for duration
 *    - timelineStartMs = cumulative position, MINUS the window the
 *      preceding boundary's transition consumes (see below)
 * 3. For each page, find non-media layers → create ProjectedOverlays:
 *    - Use layer.timeRange if present, otherwise assign to the clip's range
 * 4. Compute totalDurationMs = folded accumulation end (sum of clip
 *    durations minus consumed transition windows)
 *
 * Page-boundary transitions consume real timeline — the same window math
 * the backend `buildXfadeChain` emits as `xfade offset/duration`: the
 * blend overlaps the outgoing page's tail with the incoming page's head,
 * so each boundary shortens the sequence by its effective window
 * (`effectiveBoundaryWindowMs` — the strict `< accumulated` / `< incoming
 * span` gate mirrors the chain's concat degrade). Clip starts therefore
 * equal the chain's input offsets and `totalDurationMs` equals its
 * `totalDurationSec` — the preview timeline and the exported sequence are
 * the same math, never a divergence. During a window both boundary clips
 * are on the timeline (overlapping): `findActiveClip` returns the
 * outgoing clip first, so its video keeps advancing through its tail
 * until the solo hand-off at the outgoing end — xfade's exact beat.
 */
export function projectTimeline(document: CreatorDocument): ProjectedTimeline {
  // Pass 1 — each page's own span (media clip duration, else authored
  // durationMs). The boundary fold needs the incoming span before the
  // page can be placed, so spans are computed ahead of placement.
  const pageSpans = document.pages.map((page) => {
    const mediaLayer = findMediaLayer(page);
    const clip = mediaLayer ? projectClip(mediaLayer, page, 0) : null;
    return {
      page,
      clip,
      span: clip ? clip.durationMs : (page.durationMs ?? 0),
    };
  });

  // Pass 2 — place pages with the boundary fold. `acc` is the folded
  // output end of the previous page (the chain's accumulated stream
  // length); the boundary's effective window pulls the incoming start
  // back by exactly the consumed overlap.
  const clips: ProjectedClip[] = [];
  const overlays: ProjectedOverlay[] = [];
  let acc = 0;

  pageSpans.forEach(({ page, clip, span }, i) => {
    const outgoing = document.pages[i - 1];
    const consumed = i === 0
      ? 0
      : effectiveBoundaryWindowMs({
          transitionId: outgoing?.transitionId,
          transitionDurationMs: outgoing?.transitionDurationMs,
          accumulatedOutputMs: acc,
          incomingSpanMs: span,
        });
    const clipStartMs = acc - consumed;
    acc = clipStartMs + span;

    if (clip) {
      clips.push({ ...clip, timelineStartMs: clipStartMs });
    }

    // Project non-media layers as overlays
    for (const layer of page.layers) {
      if (layer.type === 'media') continue;
      if (layer.hidden) continue;

      const overlay = projectOverlay(layer, page, clipStartMs, span);
      if (overlay) {
        overlays.push(overlay);
      }
    }
  });

  return {
    clips,
    overlays,
    totalDurationMs: acc,
  };
}

// ── Clip projection ─────────────────────────────────────────────────

/**
 * Find the first visible media layer in a page.
 * A page should have at most one media layer (the background video/image).
 */
function findMediaLayer(page: CreatorPage): Extract<CreatorLayer, { type: 'media' }> | null {
  for (const layer of page.layers) {
    if (layer.type === 'media' && !layer.hidden) {
      return layer;
    }
  }
  return null;
}

/**
 * Project a media layer into a ProjectedClip.
 */
function projectClip(
  layer: Extract<CreatorLayer, { type: 'media' }>,
  page: CreatorPage,
  timelineStartMs: number,
): ProjectedClip {
  const { payload } = layer;
  const mediaType = payload.mediaType === 'video' ? 'video' : 'image';

  // Still-image pages have no source-time semantics: their wall-clock
  // duration is the authored page duration (the hold time), not a trim
  // window over a media source.
  if (mediaType !== 'video') {
    const durationMs = Math.max(0, page.durationMs ?? 5000);
    return {
      layerId: layer.id,
      assetId: layer.id,
      sourceUri: payload.mediaUri,
      mediaType,
      sourceStartMs: 0,
      sourceEndMs: durationMs,
      sourceDurationMs: durationMs,
      timelineStartMs,
      durationMs,
      speed: 1,
      volume: payload.volume ?? 1,
      reversed: false,
      thumbnailUri: payload.thumbnailUri,
      pageId: page.id,
    };
  }

  // Determine trim range
  const sourceStartMs = payload.trimStartMs ?? 0;
  // Default trim end to videoDurationMs if available, else use a reasonable default
  const defaultEnd = payload.videoDurationMs ?? page.durationMs ?? 5000;
  const sourceEndMs = payload.trimEndMs ?? defaultEnd;
  const sourceDurationMs = Math.max(0, sourceEndMs - sourceStartMs);

  // Compute speed (constant or average of a speed curve)
  let speed = payload.speed ?? 1;
  let speedCurve: SpeedCurve | undefined;

  if (payload.speedCurve) {
    // No cast. The document field and the curve this module samples are the same
    // declaration now, so a renamed or narrowed field in the schema is a type
    // error here rather than something the projector papers over.
    speedCurve = payload.speedCurve;
    speed = averageSpeed(speedCurve);
  }

  // Speed-adjusted duration
  const durationMs = speed > 0 ? sourceDurationMs / speed : sourceDurationMs;

  return {
    layerId: layer.id,
    assetId: layer.id, // The layer ID serves as the asset ID in the current schema
    sourceUri: payload.mediaUri,
    mediaType,
    sourceStartMs,
    sourceEndMs,
    sourceDurationMs: payload.videoDurationMs ?? sourceEndMs,
    timelineStartMs,
    durationMs,
    speed,
    speedCurve,
    volume: payload.volume ?? 1,
    reversed: payload.reversed ?? false,
    freezeFrameMs: payload.freezeFrameMs,
    freezeDurationMs: payload.freezeDurationMs,
    thumbnailUri: payload.thumbnailUri,
    pageId: page.id,
  };
}

// ── Overlay projection ──────────────────────────────────────────────

/**
 * Map a CreatorLayer type to a ProjectedOverlayType.
 */
function mapOverlayType(layerType: CreatorLayer['type']): ProjectedOverlayType | null {
  switch (layerType) {
    case 'text':
      return 'text';
    case 'draw':
      return 'drawing';
    case 'product':
      return 'product';
    case 'mention':
    case 'look':
    case 'vote':
    case 'quiz':
    case 'question':
    case 'emojiSlider':
    case 'countdown':
    case 'decorative':
    case 'gif':
    case 'music':
    case 'link':
    case 'location':
    case 'hashtag':
    case 'time':
    case 'weather':
      return 'sticker';
    default:
      return null;
  }
}

/**
 * Project a non-media layer into a ProjectedOverlay.
 */
function projectOverlay(
  layer: CreatorLayer,
  page: CreatorPage,
  clipStartMs: number,
  clipDurationMs: number,
): ProjectedOverlay | null {
  const overlayType = mapOverlayType(layer.type);
  if (!overlayType) return null;

  // Use the layer's timeRange if present, otherwise assign to the clip's range.
  // The timeRange is stored in ABSOLUTE timeline coordinates (matching
  // OverlayTrack's onMove commit and CreatorCanvas's visibility check).
  // Previously this treated timeRange as clip-relative and added
  // clipStartMs, causing a double-offset that made overlays appear at
  // the wrong time during playback.
  let startMs: number;
  let endMs: number;

  if (layer.timeRange) {
    startMs = layer.timeRange.startMs;
    endMs = layer.timeRange.endMs;
  } else {
    startMs = clipStartMs;
    endMs = clipStartMs + clipDurationMs;
  }

  return {
    layerId: layer.id,
    type: overlayType,
    timeRange: { startMs, endMs },
    pageId: page.id,
  };
}

// ── Helpers ─────────────────────────────────────────────────────────

/**
 * The timeline span a page occupies in the canonical projection — the
 * same value `projectTimeline` assigns the page's clip (its projected
 * `durationMs` for media pages, the authored `durationMs` for media-less
 * pages). Document-level timeline ops (overlay reflow, page-start folds,
 * clip duplication) delegate here so their boundary math can never drift
 * from playback or the exported sequence — previously each consumer
 * re-implemented the span and they disagreed on hidden media layers,
 * image pages, and missing-duration fallbacks.
 */
export function projectedPageSpanMs(page: CreatorPage): number {
  const mediaLayer = findMediaLayer(page);
  const clip = mediaLayer ? projectClip(mediaLayer, page, 0) : null;
  return clip ? clip.durationMs : (page.durationMs ?? 0);
}

/**
 * Find the active clip at a given timeline position.
 *
 * @param timeline  The projected timeline.
 * @param timeMs    The absolute timeline position.
 * @returns The active clip, or null if the position is outside all clips.
 */
export function findActiveClip(
  timeline: ProjectedTimeline,
  timeMs: number,
): ProjectedClip | null {
  for (const clip of timeline.clips) {
    const clipEnd = clip.timelineStartMs + clip.durationMs;
    if (timeMs >= clip.timelineStartMs && timeMs < clipEnd) {
      return clip;
    }
  }
  // If we're exactly at the end, return the last clip
  if (timeline.clips.length > 0 && timeMs >= timeline.totalDurationMs) {
    return timeline.clips[timeline.clips.length - 1];
  }
  return null;
}

/**
 * Find all overlays visible at a given timeline position.
 *
 * @param timeline  The projected timeline.
 * @param timeMs    The absolute timeline position.
 * @returns Array of overlays whose time range contains the position.
 */
export function findVisibleOverlays(
  timeline: ProjectedTimeline,
  timeMs: number,
): ProjectedOverlay[] {
  return timeline.overlays.filter(
    (o) => timeMs >= o.timeRange.startMs && timeMs < o.timeRange.endMs,
  );
}

/**
 * Compute the source-time position within a clip for a given timeline position.
 *
 * This accounts for speed and (optionally) speed curves. For constant-speed
 * clips, sourceTime = sourceStart + (timelinePos - clipStart) * speed.
 * For speed-curve clips, the source time is integrated from the curve.
 *
 * @param clip       The projected clip.
 * @param timeMs     The absolute timeline position.
 * @returns Source time in ms, or null if the position is outside the clip.
 */
export function computeSourceTime(
  clip: ProjectedClip,
  timeMs: number,
): number | null {
  const clipEnd = clip.timelineStartMs + clip.durationMs;
  if (timeMs < clip.timelineStartMs || timeMs > clipEnd) return null;

  const offsetMs = timeMs - clip.timelineStartMs;

  // Freeze-aware forward-position mapping. Skip-under semantics — identical
  // to the export segment graph: the freeze hold consumes output time while
  // the source window beneath it (freezeDurationMs * speed of source) is
  // skipped. Freeze position is source-relative to the trim start.
  const speed = clip.speed > 0 ? clip.speed : 1;
  const forwardSourceTime = (forwardOffsetMs: number): number => {
    if (
      clip.freezeFrameMs !== undefined &&
      clip.freezeDurationMs !== undefined &&
      clip.freezeDurationMs > 0
    ) {
      const freezeTimelineStart = clip.freezeFrameMs / speed;
      const freezeTimelineEnd = freezeTimelineStart + clip.freezeDurationMs;
      if (forwardOffsetMs >= freezeTimelineStart && forwardOffsetMs < freezeTimelineEnd) {
        // Inside the hold — show the frozen source frame.
        return clip.sourceStartMs + clip.freezeFrameMs;
      }
      if (forwardOffsetMs >= freezeTimelineEnd) {
        // Post-freeze source resumes at freezeFrame + freezeDur*speed —
        // the frozen window's source content is skipped so the clip's
        // total output duration is unchanged.
        const skipMs = clip.freezeDurationMs * speed;
        return (
          clip.sourceStartMs +
          clip.freezeFrameMs +
          skipMs +
          (forwardOffsetMs - freezeTimelineEnd) * speed
        );
      }
      return clip.sourceStartMs + forwardOffsetMs * speed;
    }
    return clip.sourceStartMs + forwardOffsetMs * speed;
  };

  // Reversed playback mirrors the forward output: output offset 0 shows
  // the clip's final frame. Map the offset to its forward output position
  // and apply the same freeze-aware mapping — this keeps parity with the
  // export pipeline, which builds segments forward and reverses their
  // concat order (a reversed clip's freeze hold still freezes the frame
  // at freezeFrameMs, mirrored to the symmetric output position).
  if (clip.reversed) {
    const forwardOffset = Math.max(0, clip.durationMs - offsetMs);
    const src = forwardSourceTime(forwardOffset);
    // Clamp into the trim window — forwardOffset=durationMs at offset 0
    // can exceed sourceEndMs under float rounding.
    return Math.min(clip.sourceEndMs, Math.max(clip.sourceStartMs, src));
  }

  // For constant-speed clips (no curve), the forward mapping is linear.
  // For speed-curve clips the preview approximates via the average speed —
  // the export pipeline performs the precise piecewise integration.
  return forwardSourceTime(offsetMs);
}
