/**
 * beatAutoCut — pure planner for "auto cut on beat" (G4 residual, wave 34).
 *
 * The beat grid (`PosterBeatMarkers`) is derived analysis in the analyzed
 * audio source's own file-time. This module answers one question: given a
 * document and that grid, which source-media instants should become clip
 * splits?
 *
 * Two beat→clip paths, both grounded in shipped contracts:
 *
 * 1. SAME-SOURCE — `beatMarkers.sourceUri === clip.mediaUri`. Beats are
 *    already clip-source instants; a beat inside the trim window is a cut
 *    candidate at that exact source ms. Playback speed and speed curves
 *    cannot move the answer: the beat IS a source instant.
 *
 * 2. MUSIC-DRIVEN — `beatMarkers.sourceUri === musicLayer.previewUrl`. The
 *    export pipeline (`compositionVideoSequence.ts`) pins the playback
 *    contract: `trimStartMs/trimEndMs` are file-time `atrim` bounds,
 *    `startOffsetMs` is a page-timeline `adelay`, speed is 1. So a beat at
 *    file-time B sounds at timeline T = pageStart + startOffsetMs +
 *    (B - trimStartMs) while B stays inside the trimmed window. T is then
 *    mapped back into each video clip's source time via its constant
 *    speed. Speed-curve clips are skipped on this path — there is no
 *    wall→source mapper in the curve contract yet (sampleSpeedAtPosition
 *    is forward-only); guessing would cut off-beat.
 *
 * Output is an application-ordered cut list: descending pageIndex, then
 * descending sourceMs within a page. `splitPageClip` keeps the original
 * layer id on the first half and inserts the second half as a new page
 * right after — so later (higher) page indices must be cut first to keep
 * earlier indices stable, and within one page the largest source point
 * must go first so every subsequent cut still lands inside the surviving
 * first-half window targeting the same stable layer id.
 *
 * Never persisted, never mutates: the caller applies the plan through
 * `splitPageClip` + one `commitDocument` (one history entry).
 */
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
} from '../../core/projectStore/composition';
import {
  pageSpanMs,
  pageStartMsById,
} from '../../core/projectStore/composition/timelineDocOps';
import type { PosterBeatMarkers } from './TimelineTypes';

/** Mirrors `MIN_SPLIT_EDGE_MS` in useClipOps.handleSplit — a split closer
 *  than this to either trim edge produces a sliver page. */
export const AUTO_CUT_MIN_SEGMENT_MS = 100;

/** Mirrors the page cap `handleSplit` enforces (`pages.length >= 10`). */
export const AUTO_CUT_MAX_PAGES = 10;

export interface BeatAutoCut {
  /** Page index in the CURRENT document — stable under the plan's
   *  descending application order. */
  pageIndex: number;
  /** Media layer id on that page (the first-half survivor keeps it). */
  layerId: string;
  /** Cut point in clip SOURCE time (ms) — splitPageClip's units. */
  sourceMs: number;
}

export interface BeatAutoCutPlan {
  /** Application-ordered cuts (descending page, descending sourceMs). */
  cuts: BeatAutoCut[];
  /** Candidate cuts found before the page budget was applied. */
  candidates: number;
  /** Cuts dropped because the page cap left no room. */
  droppedByBudget: number;
}

type MediaLayer = Extract<CreatorLayer, { type: 'media' }>;
type MusicLayer = Extract<CreatorLayer, { type: 'music' }>;

interface MusicBeatMapping {
  pageIndex: number;
  pageStartMs: number;
  pageSpanMs: number;
  /** File-time window the layer plays (atrim bounds, export contract). */
  trimStartMs: number;
  trimEndMs: number;
  /** Page-timeline delay before the track sounds (adelay, export contract). */
  startOffsetMs: number;
}

function isVisible(layer: CreatorLayer): boolean {
  return !layer.hidden;
}

/** The page's media clip layer — same pick the projector/migration use:
 *  first visible media layer. */
function pageMediaLayer(page: CreatorPage): MediaLayer | null {
  const layer = page.layers.find(
    (l): l is MediaLayer => l.type === 'media' && isVisible(l),
  );
  return layer ?? null;
}

/** Music layers whose preview is the analyzed source — each contributes
 *  its own page-scoped playback mapping (export contract above). */
function musicBeatMappings(
  document: CreatorDocument,
  beatMarkers: PosterBeatMarkers,
  pageStarts: Map<string, number>,
): MusicBeatMapping[] {
  const mappings: MusicBeatMapping[] = [];
  document.pages.forEach((page, pageIndex) => {
    const pageStartMs = pageStarts.get(page.id) ?? 0;
    const span = pageSpanMs(page);
    for (const layer of page.layers) {
      if (layer.type !== 'music' || !isVisible(layer)) continue;
      const payload = (layer as MusicLayer).payload;
      if (payload.previewUrl !== beatMarkers.sourceUri) continue;
      const trimStartMs = payload.trimStartMs ?? 0;
      // Export falls back to the declared duration when no trimEnd is
      // authored; an unbounded window would claim beats past the file.
      const trimEndMs = payload.trimEndMs
        ?? (payload.durationMs != null ? trimStartMs + payload.durationMs : Number.POSITIVE_INFINITY);
      mappings.push({
        pageIndex,
        pageStartMs,
        pageSpanMs: span,
        trimStartMs,
        trimEndMs,
        startOffsetMs: payload.startOffsetMs ?? 0,
      });
    }
  });
  return mappings;
}

/**
 * Plan beat-synced splits for a document.
 *
 * Returns cuts in APPLICATION order (see header). `maxPages` defaults to
 * the document page cap; pass a smaller budget to reserve headroom.
 */
export function planBeatAutoCuts(
  document: CreatorDocument,
  beatMarkers: PosterBeatMarkers | null | undefined,
  options?: { maxPages?: number },
): BeatAutoCutPlan {
  const empty: BeatAutoCutPlan = { cuts: [], candidates: 0, droppedByBudget: 0 };
  if (
    !beatMarkers
    || beatMarkers.markersMs.length === 0
    || !(beatMarkers.durationMs > 0)
  ) {
    return empty;
  }

  const maxPages = options?.maxPages ?? AUTO_CUT_MAX_PAGES;
  const pageStarts = pageStartMsById(document);
  const musicMappings = musicBeatMappings(document, beatMarkers, pageStarts);
  const markers = beatMarkers.markersMs;

  // Per-page candidate source instants, ascending.
  const perPage = new Map<number, { layerId: string; cuts: number[] }>();

  document.pages.forEach((page, pageIndex) => {
    const layer = pageMediaLayer(page);
    if (!layer || layer.locked) return;
    const payload = layer.payload;
    // Only video carries a source window that can split — same rule
    // handleSplit enforces on the op path.
    if (payload.mediaType !== 'video') return;

    const trimStart = payload.trimStartMs ?? 0;
    const trimEnd = payload.trimEndMs ?? payload.videoDurationMs ?? page.durationMs ?? 0;
    if (!(trimEnd - trimStart > AUTO_CUT_MIN_SEGMENT_MS * 2)) return;

    const candidates = new Set<number>();

    // Path 1 — same source: beats are already clip-source instants.
    if (payload.mediaUri === beatMarkers.sourceUri) {
      for (const b of markers) {
        if (b > trimStart + AUTO_CUT_MIN_SEGMENT_MS && b < trimEnd - AUTO_CUT_MIN_SEGMENT_MS) {
          candidates.add(b);
        }
      }
    }

    // Path 2 — music-driven beats mapped through the page contract.
    // Constant-speed clips only: the curve contract has no wall→source
    // inverse, and an approximate inverse cuts off-beat.
    const hasSpeedCurve = !!payload.speedCurve;
    if (!hasSpeedCurve) {
      const speed = payload.speed && payload.speed > 0 ? payload.speed : 1;
      const clipStart = pageStarts.get(page.id) ?? 0;
      const clipSpan = pageSpanMs(page);
      for (const m of musicMappings) {
        for (const b of markers) {
          if (b < m.trimStartMs || b >= m.trimEndMs) continue;
          const timelineMs = m.pageStartMs + m.startOffsetMs + (b - m.trimStartMs);
          // The beat must sound inside the music layer's own page span…
          if (timelineMs < m.pageStartMs || timelineMs >= m.pageStartMs + m.pageSpanMs) continue;
          // …and inside THIS clip's timeline window.
          const offsetInClip = timelineMs - clipStart;
          if (offsetInClip < 0 || offsetInClip >= clipSpan) continue;
          const sourceMs = trimStart + offsetInClip * speed;
          if (
            sourceMs > trimStart + AUTO_CUT_MIN_SEGMENT_MS
            && sourceMs < trimEnd - AUTO_CUT_MIN_SEGMENT_MS
          ) {
            candidates.add(sourceMs);
          }
        }
      }
    }

    if (candidates.size === 0) return;

    // Greedy min-segment filter, ascending: every accepted cut keeps
    // >AUTO_CUT_MIN_SEGMENT_MS from the trim edges and from its
    // neighbours, so no split can produce a sliver page.
    const accepted: number[] = [];
    let prev = trimStart;
    for (const c of [...candidates].sort((a, b) => a - b)) {
      if (c - prev <= AUTO_CUT_MIN_SEGMENT_MS) continue;
      if (trimEnd - c <= AUTO_CUT_MIN_SEGMENT_MS) break;
      accepted.push(c);
      prev = c;
    }
    if (accepted.length === 0) return;

    perPage.set(pageIndex, { layerId: layer.id, cuts: accepted });
  });

  // Application order: descending pageIndex, descending sourceMs.
  // Budget fills from the FRONT of the sequence (earliest pages first)
  // so a capped plan still cuts the opening of the edit.
  const pageOrder = [...perPage.keys()].sort((a, b) => a - b);
  const budget = Math.max(0, maxPages - document.pages.length);
  const cuts: BeatAutoCut[] = [];
  let candidates = 0;
  for (const pageIndex of pageOrder) {
    const entry = perPage.get(pageIndex)!;
    candidates += entry.cuts.length;
    for (const sourceMs of entry.cuts) {
      if (cuts.length >= budget) continue;
      cuts.push({ pageIndex, layerId: entry.layerId, sourceMs });
    }
  }
  cuts.sort((a, b) => (b.pageIndex - a.pageIndex) || (b.sourceMs - a.sourceMs));
  return { cuts, candidates, droppedByBudget: candidates - cuts.length };
}
