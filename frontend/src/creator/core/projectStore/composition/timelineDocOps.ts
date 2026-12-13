// ───────────────────────────────────────────────────────────────────────────
// TimelineDocOps — pure document-level timeline mutations.
//
// This module was `creator/poster/timeline/TimelineDocOps.ts`. Everything here is page surgery on
// the record model: it imports the record types, the playback capability's boundary maths and the
// export speed curve, and no Poster type at all. The editor session needs it — adding, removing or
// reordering a page re-times the overlays of every other page — and while this file sat inside the
// Poster feature that forced a capability to import a feature. Here the edge runs the allowed way,
// beside `duplicatePage.ts`, which performs the same class of surgery on the same record model.
// The Poster feature's own timeline behaviour (clip trimming, the gesture registry, the track
// views) stayed where it belongs.
//
// The page model stores one clip per page (the projector renders only the
// first visible media layer on each page), so clip-level operations —
// split, duplicate, delete — must perform page surgery on the document.
// These functions encapsulate that surgery so it is unit-testable without
// hook plumbing, and so the owning-page mapping lives in exactly one place.
//
// Invariants each op preserves:
//   - one media layer per page (no invisible ghost clips)
//   - page.durationMs tracks the clip's speed-adjusted wall-clock length
//   - transitionId sits on the boundary AFTER a page — a split moves it
//     to the new second-half page, not the trimmed first half
//   - keyframe timeMs is clip-relative — second-half keyframes are
//     re-anchored by the split offset
//   - a freeze offset inside the discarded first half is cleared on the
//     second half
//
// Every function is immutable and returns `null` on invalid input rather
// than producing a corrupt document.
// ───────────────────────────────────────────────────────────────────────────

import type { CreatorDocument, CreatorLayer, CreatorPage } from './index';
import { updateLayerInPage } from './index';
import {
  remapCoverForInsertion,
  remapCoverForRemoval,
} from './coverSelection';
import { projectedPageSpanMs } from '../../playback/TimelineProjector';
import { createStableId } from '../../../../utils/createStableId';
import {
  averageSpeed,
  clampSpeed,
  sampleSpeedAtPosition,
} from '../../../../../modules/thryft-media-export/src/speedCurve';
import type { SpeedCurve, SpeedPoint } from './index';
import { effectiveBoundaryWindowMs } from '../../playback/transitionTiming';

type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;
type MediaPayload = MediaLayer['payload'];

/** Wall-clock speed of a media payload: curve average or constant speed. */
function effectiveSpeed(payload: MediaPayload): number {
  if (payload.speedCurve) {
    const avg = averageSpeed(payload.speedCurve);
    if (avg > 0 && Number.isFinite(avg)) return avg;
  }
  const speed = payload.speed ?? 1;
  return speed > 0 ? speed : 1;
}

/** Find the media layer on a page by id. */
function findMediaLayer(
  page: CreatorPage | undefined,
  layerId: string,
): MediaLayer | null {
  const layer = page?.layers.find((l) => l.id === layerId);
  return layer?.type === 'media' ? layer : null;
}

/**
 * Slice a normalized-domain speed curve into the [from, to] window and
 * rescale it back to [0,1]. A boundary point is inserted at each end with
 * the curve's interpolated speed so the segment replays faithfully.
 */
function sliceSpeedCurve(curve: SpeedCurve, from: number, to: number): SpeedCurve {
  const span = to - from;
  const rescale = (pos: number) => Math.min(1, Math.max(0, (pos - from) / span));
  const points: SpeedPoint[] = [
    { id: 'p_start', position: 0, speed: clampSpeed(sampleSpeedAtPosition(curve, from)) },
    ...curve.points
      .filter((pt) => pt.position > from && pt.position < to)
      .map((pt) => ({ ...pt, position: rescale(pt.position) })),
    { id: 'p_end', position: 1, speed: clampSpeed(sampleSpeedAtPosition(curve, to)) },
  ];
  return { points, easing: curve.easing };
}

export interface DocSplitResult {
  document: CreatorDocument;
  /** Layer id of the new second-half clip. */
  secondClipLayerId: string;
  /** Page id of the inserted second-half page. */
  newPageId: string;
}

/**
 * Split the clip on `pageIndex` at `splitAtSourceMs` (source-media time).
 *
 * The owning page's media layer is trimmed to [trimStart, splitAt) and a
 * new page holding the second half [splitAt, trimEnd) is inserted
 * immediately after. The page's transitionId moves to the new page (it
 * marks the boundary after the original clip). Page durations are
 * recomputed to each half's speed-adjusted wall-clock length.
 *
 * Returns null when the page/layer is missing, not media, or the split
 * point is outside the trim window. Callers must guard the page cap
 * before calling.
 */
export function splitPageClip(
  doc: CreatorDocument,
  pageIndex: number,
  layerId: string,
  splitAtSourceMs: number,
): DocSplitResult | null {
  const page = doc.pages[pageIndex];
  const layer = findMediaLayer(page, layerId);
  if (!page || !layer) return null;

  const trimStart = layer.payload.trimStartMs ?? 0;
  const trimEnd = layer.payload.trimEndMs ?? layer.payload.videoDurationMs ?? 0;
  if (splitAtSourceMs <= trimStart || splitAtSourceMs >= trimEnd) return null;

  const offsetInClip = splitAtSourceMs - trimStart;
  const speed = effectiveSpeed(layer.payload);
  // Keyframes and freeze offsets are authored in clip-relative
  // WALL-CLOCK ms (keyframe timeMs counts against page.durationMs, the
  // speed-adjusted length), so the split boundary in their units is the
  // source offset divided by the effective speed — not the raw source
  // delta. For speed-curve clips this uses the curve average, matching
  // how the projector maps wall-clock duration.
  const offsetWallMs = offsetInClip / speed;

  // Partition keyframes: the first half keeps keyframes at or before the
  // boundary (stale tail data would resurface if the clip is re-extended);
  // the second half keeps keyframes after it, re-anchored to zero.
  const firstKeyframes = layer.keyframes?.filter((kf) => kf.timeMs <= offsetWallMs);
  const secondKeyframes = layer.keyframes
    ?.filter((kf) => kf.timeMs > offsetWallMs)
    .map((kf) => ({ ...kf, timeMs: kf.timeMs - offsetWallMs }));

  // Slice the speed curve at the normalized split position so each half
  // replays only its own segment rescaled to [0,1] — copying the whole
  // curve onto both halves would replay the entire ramp twice.
  const curve = layer.payload.speedCurve as SpeedCurve | undefined;
  const splitNorm = (trimEnd - trimStart) > 0
    ? Math.min(1, Math.max(0, offsetInClip / (trimEnd - trimStart)))
    : 0;
  const firstCurve = curve ? sliceSpeedCurve(curve, 0, splitNorm) : undefined;
  const secondCurve = curve ? sliceSpeedCurve(curve, splitNorm, 1) : undefined;

  const secondClipLayerId = createStableId('clip');
  const secondLayer: CreatorLayer = {
    ...layer,
    id: secondClipLayerId,
    zIndex: 0, // new page, fresh z-stack
    keyframes: secondKeyframes && secondKeyframes.length > 0
      ? secondKeyframes
      : undefined,
    payload: {
      ...layer.payload,
      trimStartMs: splitAtSourceMs,
      trimEndMs: trimEnd,
      speedCurve: secondCurve,
      // A freeze offset inside the discarded first half is meaningless
      // on the second half. freezeFrameMs is clip-start-relative
      // wall-clock ms (see FreezeFramePicker), so compare against the
      // wall-clock boundary, not the source offset.
      freezeFrameMs:
        layer.payload.freezeFrameMs != null && layer.payload.freezeFrameMs > offsetWallMs
          ? layer.payload.freezeFrameMs - offsetWallMs
          : undefined,
      // The second half starts mid-clip — an authored fade-in would
      // produce an audible dip at the cut.
      fadeInMs: 0,
      // Clear the thumbnail so it regenerates for the new clip.
      thumbnailUri: undefined,
    },
  };

  const newPageId = createStableId('page');
  const newPage: CreatorPage = {
    id: newPageId,
    layers: [secondLayer],
    durationMs: Math.max(100, (trimEnd - splitAtSourceMs) / speed),
    transitionId: page.transitionId,
    // The authored window travels with the boundary it belongs to —
    // same semantics as transitionId (it is meaningless without one).
    transitionDurationMs: page.transitionDurationMs,
  };

  let next = updateLayerInPage(doc, pageIndex, layerId, {
    type: 'media',
    keyframes: firstKeyframes && firstKeyframes.length > 0
      ? firstKeyframes
      : undefined,
    payload: {
      ...layer.payload,
      trimEndMs: splitAtSourceMs,
      speedCurve: firstCurve,
      // The first half now ends mid-clip — an authored fade-out would
      // produce an audible dip at the cut.
      fadeOutMs: 0,
    },
  });
  // Overlays on the split page keep absolute timeRanges — and the split
  // point in absolute terms is the page start + the first half's span.
  // The page start comes from the projected spans, not stored durationMs,
  // so it agrees with every other timeline consumer.
  const firstSpanMs = Math.max(100, (splitAtSourceMs - trimStart) / speed);
  const splitAbs = (pageStartMsById(doc).get(page.id) ?? 0) + firstSpanMs;
  const firstPage = next.pages[pageIndex];
  if (firstPage) {
    const kept: CreatorLayer[] = [];
    const moved: CreatorLayer[] = [];
    for (const l of firstPage.layers) {
      if (l.type !== 'media' && l.timeRange && l.timeRange.startMs >= splitAbs) {
        // Authored wholly inside the second half — it belongs to the new
        // page at the same absolute window (which starts at splitAbs),
        // re-anchored to the second clip when it was pinned to this one.
        moved.push(l.clipId === layerId ? { ...l, clipId: secondClipLayerId } : l);
      } else if (l.type !== 'media' && l.timeRange && l.timeRange.endMs > splitAbs) {
        // Spanning the split — stays on the first page, clamped at the
        // boundary so the strip doesn't float a bar outside the page it
        // is bounded by.
        kept.push({ ...l, timeRange: { startMs: l.timeRange.startMs, endMs: splitAbs } });
      } else {
        kept.push(l);
      }
    }
    next = {
      ...next,
      pages: next.pages.map((p, i) =>
        i !== pageIndex ? p : { ...p, layers: kept },
      ),
    };
    // Moved overlays keep their relative order and sit after the second
    // page's media layer in the new page's stack.
    newPage.layers = [...newPage.layers, ...moved];
  }
  const pages = [...next.pages];
  pages[pageIndex] = {
    ...pages[pageIndex],
    durationMs: Math.max(100, (splitAtSourceMs - trimStart) / speed),
    transitionId: undefined,
    transitionDurationMs: undefined,
  };
  pages.splice(pageIndex + 1, 0, newPage);
  // The split inserts a page at pageIndex + 1 — the cover index shifts
  // with its page so it keeps naming the page the user chose.
  next = {
    ...next,
    pages,
    metadata: {
      ...next.metadata,
      coverPageIndex: remapCoverForInsertion(next.metadata.coverPageIndex, pageIndex + 1),
    },
  };

  return { document: next, secondClipLayerId, newPageId };
}

export interface DocDuplicateResult {
  document: CreatorDocument;
  /** Layer id of the duplicated clip's media layer. */
  duplicateClipLayerId: string;
  /** Page id of the cloned page. */
  newPageId: string;
}

/**
 * Duplicate the clip on `pageIndex` by cloning the whole page.
 *
 * One media layer per page means duplicating a clip is a page clone —
 * adding a second media layer to the same page would produce an
 * invisible ghost the projector never renders. Every layer on the page
 * gets a fresh id so the clone shares no identity with the source.
 *
 * `idSuffix` disambiguates non-clip layer ids deterministically (the
 * hook passes a timestamp; tests can pass a fixed string).
 */
export function duplicateClipPage(
  doc: CreatorDocument,
  pageIndex: number,
  clipLayerId: string,
  idSuffix: string = Date.now().toString(36),
): DocDuplicateResult | null {
  const page = doc.pages[pageIndex];
  const layer = findMediaLayer(page, clipLayerId);
  if (!page || !layer) return null;

  const duplicateClipLayerId = createStableId('clip');
  // The clone lands immediately after the source page, so its absolute
  // overlay timeRanges shift by the source page's wall-clock span, and
  // clipId anchors re-point at the duplicated clip (not the original).
  // The span MUST be the projected one — page.durationMs is a
  // denormalized field that trim/speed ops leave stale, so preferring
  // it here would shift the clone's overlays by the wrong amount.
  const sourceSpanMs = pageSpanMs(page);
  const clonedLayers = page.layers.map((l) => ({
    ...l,
    id: l.id === clipLayerId ? duplicateClipLayerId : `${l.id}_dup_${idSuffix}`,
    clipId: l.clipId === clipLayerId ? duplicateClipLayerId : l.clipId,
    timeRange: l.timeRange
      ? { startMs: l.timeRange.startMs + sourceSpanMs, endMs: l.timeRange.endMs + sourceSpanMs }
      : l.timeRange,
  }));
  const newPageId = createStableId('page');
  const newPage: CreatorPage = {
    ...page,
    id: newPageId,
    layers: clonedLayers,
  };

  const pages = [...doc.pages];
  pages.splice(pageIndex + 1, 0, newPage);
  return {
    document: {
      ...doc,
      pages,
      // The clone lands at pageIndex + 1 — the cover index shifts with
      // its page past the insertion point.
      metadata: {
        ...doc.metadata,
        coverPageIndex: remapCoverForInsertion(doc.metadata.coverPageIndex, pageIndex + 1),
      },
    },
    duplicateClipLayerId,
    newPageId,
  };
}

/**
 * Delete the clip on `pageIndex` by removing its owning page.
 *
 * The clip's media layer IS the page's content — removing only the
 * layer would leave an empty page holding its durationMs as a dead gap
 * in the timeline. Refuses to remove the last page (a document requires
 * at least one page — the caller falls back to a layer-only delete).
 */
export function deleteClipPage(
  doc: CreatorDocument,
  pageIndex: number,
): CreatorDocument | null {
  if (doc.pages.length <= 1) return null;
  const page = doc.pages[pageIndex];
  if (!page) return null;
  return {
    ...doc,
    pages: doc.pages.filter((_, i) => i !== pageIndex),
    // Deleting the cover page clears the choice — the read-side resolver
    // falls back to the first page instead of a stale index.
    metadata: {
      ...doc.metadata,
      coverPageIndex: remapCoverForRemoval(doc.metadata.coverPageIndex, pageIndex),
    },
  };
}

/**
 * A page's timeline span — delegated to `projectedPageSpanMs`, the
 * projector's own span computation. This is the same span the
 * projector assigns the clip, so overlay windows computed against it
 * match what actually plays. (The previous local re-implementation
 * diverged: it ignored `hidden` on the media layer, treated image
 * pages as video trims, and dropped the projector's duration fallbacks,
 * so reflow math could disagree with playback.)
 */
export function pageSpanMs(page: CreatorPage): number {
  return projectedPageSpanMs(page);
}

// The denormalized page.durationMs invariant ("tracks the clip's
// speed-adjusted wall-clock length") is enforced at the single write
// funnel — `updateLayerInPage` in operations.ts refreshes the copy from
// the projector's span on every layer write — so no caller-level helper
// is needed here, and structural ops below set the field explicitly as
// part of their page surgery.

/** Absolute timeline start of each page, keyed by page id — the same
 *  fold the projector performs: every rendered transition boundary
 *  overlaps the two neighbours by its effective window, so page i's
 *  start sits `window` ms before the outgoing page's end (the xfade
 *  offset). One boundary model — reflowed overlay ranges can never
 *  drift from clip positions or the exported sequence. */
export function pageStartMsById(doc: CreatorDocument): Map<string, number> {
  const map = new Map<string, number>();
  let acc = 0;
  doc.pages.forEach((p, i) => {
    const span = pageSpanMs(p);
    const outgoing = doc.pages[i - 1];
    const consumed = i === 0
      ? 0
      : effectiveBoundaryWindowMs({
          transitionId: outgoing?.transitionId,
          transitionDurationMs: outgoing?.transitionDurationMs,
          accumulatedOutputMs: acc,
          incomingSpanMs: span,
        });
    map.set(p.id, acc - consumed);
    acc = acc - consumed + span;
  });
  return map;
}

/**
 * Reflow absolute overlay timeRanges after a structural edit.
 *
 * `layer.timeRange` is stored in ABSOLUTE timeline ms (the projector and
 * OverlayTrack both read it verbatim). Any op that shifts a page's
 * timeline window — trim, speed change, delete, reorder — leaves stored
 * ranges pointing at their old absolute positions, so overlays would
 * render outside their page's active window while the strip bar floats
 * at the stale spot. For every page present in both documents (matched
 * by page id), shift each non-media layer's stored range by that page's
 * start delta. Newly inserted pages (split/duplicate) are skipped — the
 * ops themselves place their layers.
 *
 * Layers without a stored timeRange need no shift: the strip derives
 * their default range from the owning page/clip anchor each projection.
 */
export function reflowOverlayTimeRanges(
  prev: CreatorDocument,
  next: CreatorDocument,
): CreatorDocument {
  const prevStarts = pageStartMsById(prev);
  const nextStarts = pageStartMsById(next);
  let changed = false;
  const pages = next.pages.map((p) => {
    const prevStart = prevStarts.get(p.id);
    const nextStart = nextStarts.get(p.id);
    if (prevStart == null || nextStart == null || prevStart === nextStart) return p;
    const delta = nextStart - prevStart;
    let layerChanged = false;
    const layers = p.layers.map((l) => {
      if (l.type === 'media' || !l.timeRange) return l;
      layerChanged = true;
      return {
        ...l,
        timeRange: { startMs: l.timeRange.startMs + delta, endMs: l.timeRange.endMs + delta },
      };
    });
    if (!layerChanged) return p;
    changed = true;
    return { ...p, layers };
  });
  return changed ? { ...next, pages } : next;
}

/**
 * Re-time one page's overlay windows after that page's own span changed.
 *
 * `reflowOverlayTimeRanges` only shifts overlays on OTHER pages when page
 * starts move — it cannot fix a page whose own window shrank or
 * stretched, because the page's start is unchanged. This is the
 * complementary op:
 *
 * - 'scale' maps both ends linearly into the new window — used for speed
 *   changes, where the whole wall-clock axis the overlay was authored
 *   against is re-scaled.
 * - 'fit' keeps the authored shape but slides/clips the range into the
 *   new window, preserving its length where possible — used for trims,
 *   where only the tail the user cut away should be lost.
 *
 * A range that collapses below 1ms has its `timeRange` removed rather
 * than persisted as an invisible sliver — the layer falls back to the
 * full-page default and can be re-timed.
 *
 * Returns `next` unchanged when the page is missing in either document,
 * its previous span was not positive, or nothing moved (same convention
 * as `reflowOverlayTimeRanges`).
 */
export function retimePageOverlays(
  prev: CreatorDocument,
  next: CreatorDocument,
  pageId: string,
  mode: 'scale' | 'fit',
): CreatorDocument {
  const prevPage = prev.pages.find((p) => p.id === pageId);
  const nextPage = next.pages.find((p) => p.id === pageId);
  if (!prevPage || !nextPage) return next;
  const prevStart = pageStartMsById(prev).get(pageId) ?? 0;
  const nextStart = pageStartMsById(next).get(pageId) ?? 0;
  const prevSpan = pageSpanMs(prevPage);
  const nextSpan = pageSpanMs(nextPage);
  if (prevSpan <= 0) return next;

  const windowStart = nextStart;
  const windowEnd = nextStart + nextSpan;
  let changed = false;
  const layers = nextPage.layers.map((l) => {
    if (l.type === 'media' || !l.timeRange) return l;
    let startMs: number;
    let endMs: number;
    if (mode === 'scale') {
      const ratio = nextSpan / prevSpan;
      startMs = windowStart + (l.timeRange.startMs - prevStart) * ratio;
      endMs = windowStart + (l.timeRange.endMs - prevStart) * ratio;
    } else {
      // Shift with the page start, then slide into the new window keeping
      // the authored length — clipped at whichever edge it crosses first.
      const len = Math.min(l.timeRange.endMs - l.timeRange.startMs, nextSpan);
      let s = l.timeRange.startMs + (windowStart - prevStart);
      let e = l.timeRange.endMs + (windowStart - prevStart);
      if (e > windowEnd) {
        e = windowEnd;
        s = e - len;
      }
      if (s < windowStart) {
        s = windowStart;
        e = s + len;
      }
      startMs = s;
      endMs = e;
    }
    startMs = Math.max(windowStart, Math.min(windowEnd, startMs));
    endMs = Math.max(windowStart, Math.min(windowEnd, endMs));
    if (endMs - startMs < 1) {
      const { timeRange: _collapsed, ...rest } = l;
      changed = true;
      return rest;
    }
    if (startMs === l.timeRange.startMs && endMs === l.timeRange.endMs) return l;
    changed = true;
    return { ...l, timeRange: { startMs, endMs } };
  });
  if (!changed) return next;
  return {
    ...next,
    pages: next.pages.map((p) => (p.id === pageId ? { ...p, layers } : p)),
  };
}
