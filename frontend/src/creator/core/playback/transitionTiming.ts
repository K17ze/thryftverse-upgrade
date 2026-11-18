/**
 * transitionTiming — map the playback clock onto transition windows.
 *
 * Boundaries consume real timeline — identical semantics to FFmpeg
 * `xfade` and the backend's `buildXfadeChain`: a transition window is the
 * OVERLAP of the outgoing page's tail and the incoming page's head, so
 * every boundary shortens the sequence by its effective duration and the
 * incoming page's span opens `duration` before the outgoing page ends
 * (xfade offset = accumulated output − duration).
 *
 * Page spans replicate the TimelineProjector accumulation exactly — the
 * projector folds the same boundary windows into clip positions and the
 * clock's total duration — so transition windows can never drift from
 * clip boundaries, and the preview's timeline is byte-for-byte the export
 * chain's: a 500 ms transition between two 2 s pages yields a 3.5 s
 * sequence, never 4 s (overlap ignored) or 4.5 s (window appended).
 *
 * Placement: the window rule belongs to the playback layer, because
 * `TimelineProjector` and `posterPlayback` fold these boundaries into the
 * timeline and the canvas composites them. It used to live inside the Poster
 * feature and the engine imported a feature — measured as inverted edges in
 * `.flagship/metrics/inverted-edges-wave18.json`. The pure render table it
 * resolves against now sits with the other contracts the backend vendors
 * verbatim, at `modules/thryft-media-export/src/transitionGraph.ts`, beside
 * `colorPipeline.ts`, `brushGraph.ts` and `chromaKey.ts`.
 */

import type { CreatorDocument } from '../projectStore/composition';
import type { ProjectedTimeline } from './TimelineProjector';
import {
  evaluateTransition,
  resolveTransitionDurationMs,
  resolveTransitionSpec,
  type TransitionFrameSpec,
} from '../../../../modules/thryft-media-export/src/transitionGraph';

// ── Types ────────────────────────────────────────────────────────────

/** A page's absolute footprint on the timeline. */
export interface PageSpan {
  pageIndex: number;
  pageId: string;
  startMs: number;
  endMs: number;
}

/** The transition currently inside its window, ready to composite. */
export interface ActiveTransition {
  /** Index of the outgoing (source) page. */
  fromPageIndex: number;
  /** Index of the incoming page. */
  toPageIndex: number;
  /** The resolved preset id. */
  presetId: string;
  /** Effective window length (ms) after preset clamping + span capping. */
  durationMs: number;
  /** Transition progress ∈ [0,1] within the window. */
  progress: number;
  /** The evaluated frame spec for this progress. */
  spec: TransitionFrameSpec;
}

// ── Boundary windows ─────────────────────────────────────────────────

/**
 * The time a page boundary consumes on the output timeline — the exact
 * rule `buildXfadeChain` applies on the backend:
 *
 *   - the boundary only exists when `transitionId` resolves to a known
 *     non-cut preset (unknown ids degrade to a plain concat — never a
 *     fake), and
 *   - the resolved window (preset default or the authored
 *     `transitionDurationMs` override, engine-clamped) must fit STRICTLY
 *     inside both the accumulated output so far (the outgoing side's
 *     folded end — xfade offsets are measured against the running stream,
 *     not the outgoing page's own span) and the incoming page's span.
 *     A window that reaches an input edge is not renderable — the chain
 *     emits a concat there, so the preview treats the boundary as a cut
 *     rather than silently clamping to a different transition.
 *
 * Returns 0 for every boundary the export renders as a plain cut.
 */
export function effectiveBoundaryWindowMs(params: {
  transitionId: string | undefined | null;
  transitionDurationMs?: number;
  /** Folded output end of the outgoing page (the chain's accDurationSec). */
  accumulatedOutputMs: number;
  /** The incoming page's own span (the chain's clipSec). */
  incomingSpanMs: number;
}): number {
  const spec = resolveTransitionSpec(params.transitionId);
  if (!spec || spec.family === 'cut') return 0;
  const resolved = resolveTransitionDurationMs(
    params.transitionId,
    params.transitionDurationMs,
  );
  // The strict `<` mirrors `durationSec < accDurationSec && durationSec
  // < clipSec` — an edge-touching window is a concat on both surfaces.
  if (
    resolved <= 0
    || resolved >= params.accumulatedOutputMs
    || resolved >= params.incomingSpanMs
  ) {
    return 0;
  }
  return resolved;
}

// ── Page spans ───────────────────────────────────────────────────────

/**
 * Compute each page's absolute timeline span by replaying the projector's
 * accumulation: media pages occupy their projected clip duration,
 * media-less pages occupy `durationMs`, and every rendered transition
 * boundary overlaps the two neighbours by its effective window — page i+1
 * opens at `end(i) − window`, the xfade offset, so the last span's end is
 * exactly the chain's `totalDurationSec` (sum of spans minus consumed
 * windows). This is the same walk `usePosterTimeline` performs for
 * overlay offsets — one boundary model.
 */
export function computePageSpans(
  document: CreatorDocument,
  projectedTimeline: ProjectedTimeline,
): PageSpan[] {
  const clipDurationByPageId = new Map<string, number>();
  for (const clip of projectedTimeline.clips) {
    clipDurationByPageId.set(clip.pageId, clip.durationMs);
  }
  const spans: PageSpan[] = [];
  let acc = 0;
  document.pages.forEach((page, i) => {
    const span = clipDurationByPageId.get(page.id) ?? page.durationMs ?? 0;
    const outgoing = document.pages[i - 1];
    const consumed = i === 0
      ? 0
      : effectiveBoundaryWindowMs({
          transitionId: outgoing?.transitionId,
          transitionDurationMs: outgoing?.transitionDurationMs,
          accumulatedOutputMs: acc,
          incomingSpanMs: span,
        });
    const start = acc - consumed;
    acc = start + span;
    spans.push({ pageIndex: i, pageId: page.id, startMs: start, endMs: acc });
  });
  return spans;
}

// ── Window resolution ────────────────────────────────────────────────

/**
 * Resolve the transition active at `timeMs`, or null when the playhead is
 * outside every transition window. Driven by the same PlaybackClock
 * snapshot as media seek, overlays, and keyframes — one clock.
 *
 * A boundary activates when:
 *   - the source page carries a `transitionId` that resolves to a known
 *     preset (unknown ids degrade to a plain cut — never a fake),
 *   - the effective window is > 0 — the same rule the export chain
 *     applies, so a window that doesn't fit strictly inside both sides
 *     is a concat (cut) here too, never a clamped fake, and
 *   - `timeMs` falls inside [end − duration, end) of the source page.
 */
export function computeActiveTransition(
  document: CreatorDocument,
  projectedTimeline: ProjectedTimeline,
  timeMs: number,
): ActiveTransition | null {
  const spans = computePageSpans(document, projectedTimeline);
  for (let i = 0; i < document.pages.length - 1; i++) {
    const page = document.pages[i];
    const span = spans[i];
    const incomingSpan = spans[i + 1];
    const durationMs = effectiveBoundaryWindowMs({
      transitionId: page.transitionId,
      transitionDurationMs: page.transitionDurationMs,
      accumulatedOutputMs: span.endMs,
      incomingSpanMs: incomingSpan.endMs - incomingSpan.startMs,
    });
    if (durationMs <= 0) continue;
    const windowStart = span.endMs - durationMs;
    if (timeMs < windowStart || timeMs >= span.endMs) continue;
    const progress = (timeMs - windowStart) / durationMs;
    return {
      fromPageIndex: i,
      toPageIndex: i + 1,
      presetId: page.transitionId!,
      durationMs,
      progress,
      spec: evaluateTransition(page.transitionId, progress),
    };
  }
  return null;
}
