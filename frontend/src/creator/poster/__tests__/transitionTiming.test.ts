/**
 * transitionTiming — unit tests for the playback→transition-window
 * projection. Boundaries overlap the two neighbours by the effective
 * window (FFmpeg xfade offset/duration semantics — the same math the
 * backend `buildXfadeChain` emits), and spans replicate the
 * TimelineProjector's folded accumulation so windows can never drift
 * from clip boundaries or the exported sequence.
 */
import { describe, it, expect } from 'vitest';
import {
  computeActiveTransition,
  computePageSpans,
} from '../transitions/engine/transitionTiming';
import { projectTimeline, type ProjectedTimeline } from '../../core/playback/TimelineProjector';
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
} from '../../core/projectStore/composition';

// ── Factories (structurally plausible — timing reads spans, not schema) ──

function makeMediaLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id,
    type: 'media',
    x: 0, y: 0, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 1,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: `file:///media/${id}.mp4`,
      mediaType: 'video',
      videoDurationMs: 10000,
      trimStartMs: 0,
      trimEndMs: 10000,
      speed: 1,
      volume: 1,
      ...overrides,
    },
  } as CreatorLayer;
}

function makePage(id: string, layers: CreatorLayer[], extra: Partial<CreatorPage> = {}): CreatorPage {
  return { id, layers, durationMs: 5000, ...extra };
}

function makeDoc(pages: CreatorPage[]): CreatorDocument {
  return {
    id: 'doc-1',
    type: 'poster',
    canvas: { width: 1080, height: 1920, fps: 30 },
    pages,
    metadata: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CreatorDocument;
}

function timeline(doc: CreatorDocument): ProjectedTimeline {
  return projectTimeline(doc);
}

// ── Page spans ───────────────────────────────────────────────────────

describe('computePageSpans', () => {
  it('accumulates projected clip durations back-to-back', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })]),
      makePage('p2', [makeMediaLayer('m2', { trimEndMs: 3000 })]),
      makePage('p3', [makeMediaLayer('m3', { trimEndMs: 2000 })]),
    ]);
    const spans = computePageSpans(doc, timeline(doc));
    expect(spans).toEqual([
      { pageIndex: 0, pageId: 'p1', startMs: 0, endMs: 4000 },
      { pageIndex: 1, pageId: 'p2', startMs: 4000, endMs: 7000 },
      { pageIndex: 2, pageId: 'p3', startMs: 7000, endMs: 9000 },
    ]);
  });

  it('uses authored durationMs for media-less pages', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })]),
      makePage('p2', [], { durationMs: 2500 }),
    ]);
    const spans = computePageSpans(doc, timeline(doc));
    expect(spans[1]).toEqual({ pageIndex: 1, pageId: 'p2', startMs: 4000, endMs: 6500 });
  });

  it('overlaps neighbours by each boundary window — byte-for-byte the xfade offsets', () => {
    // fade = 300ms default on p1→p2, wipe = 400ms on p2→p3.
    // Chain math: acc0=4000; offset1=4000−300=3700, acc1=3700+3000=6700;
    // offset2=6700−400=6300, acc2=6300+2000=8300. Total = 8.3s, never 9s.
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], { transitionId: 'fade' }),
      makePage('p2', [makeMediaLayer('m2', { trimEndMs: 3000 })], { transitionId: 'wipe' }),
      makePage('p3', [makeMediaLayer('m3', { trimEndMs: 2000 })]),
    ]);
    const spans = computePageSpans(doc, timeline(doc));
    expect(spans).toEqual([
      { pageIndex: 0, pageId: 'p1', startMs: 0, endMs: 4000 },
      { pageIndex: 1, pageId: 'p2', startMs: 3700, endMs: 6700 },
      { pageIndex: 2, pageId: 'p3', startMs: 6300, endMs: 8300 },
    ]);
  });

  it('does not consume when the window reaches an input edge (concat degrade)', () => {
    // fade resolves to 300ms; incoming span is exactly 300 → strict `<`
    // fails, the chain concats, and the preview must not consume either.
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], { transitionId: 'fade' }),
      makePage('p2', [makeMediaLayer('m2', { trimEndMs: 300 })]),
    ]);
    const spans = computePageSpans(doc, timeline(doc));
    expect(spans[1].startMs).toBe(4000);
  });
});

// ── Active transition ────────────────────────────────────────────────

describe('computeActiveTransition', () => {
  const doc = () =>
    makeDoc([
      // fade = 300ms default → window [3700, 4000)
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], { transitionId: 'fade' }),
      makePage('p2', [makeMediaLayer('m2', { trimEndMs: 3000 })]),
    ]);

  it('is inactive before the window opens', () => {
    expect(computeActiveTransition(doc(), timeline(doc()), 3699)).toBeNull();
  });

  it('activates at the window start and reports progress 0', () => {
    const t = computeActiveTransition(doc(), timeline(doc()), 3700);
    expect(t).not.toBeNull();
    expect(t!.fromPageIndex).toBe(0);
    expect(t!.toPageIndex).toBe(1);
    expect(t!.presetId).toBe('fade');
    expect(t!.durationMs).toBe(300);
    expect(t!.progress).toBeCloseTo(0, 5);
  });

  it('reports midpoint progress and the evaluated frame spec', () => {
    const t = computeActiveTransition(doc(), timeline(doc()), 3850);
    expect(t!.progress).toBeCloseTo(0.5, 5);
    expect(t!.spec.b.opacity).toBeGreaterThan(0);
  });

  it('ends at the page boundary (exclusive)', () => {
    expect(computeActiveTransition(doc(), timeline(doc()), 4000)).toBeNull();
    expect(computeActiveTransition(doc(), timeline(doc()), 4100)).toBeNull();
  });

  it('is inert for cut and unset transitions', () => {
    const cutDoc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], { transitionId: 'cut' }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    expect(computeActiveTransition(cutDoc, timeline(cutDoc), 3950)).toBeNull();

    const noneDoc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })]),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    expect(computeActiveTransition(noneDoc, timeline(noneDoc), 3950)).toBeNull();
  });

  it('degrades unknown ids to a cut (never a fake transition)', () => {
    const bogus = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], { transitionId: 'nope' }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    expect(computeActiveTransition(bogus, timeline(bogus), 3950)).toBeNull();
  });

  it('honors the authored transitionDurationMs override', () => {
    const authored = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], {
        transitionId: 'fade',
        transitionDurationMs: 600,
      }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    // 600ms window → opens at 3400, not 3700.
    expect(computeActiveTransition(authored, timeline(authored), 3399)).toBeNull();
    const t = computeActiveTransition(authored, timeline(authored), 3400);
    expect(t!.durationMs).toBe(600);
    expect(t!.progress).toBeCloseTo(0, 5);
  });

  it('degrades to a cut when the window reaches the accumulated output (xfade concat rule)', () => {
    const short = makeDoc([
      // 1000ms clip with a 1500ms authored window — the chain concats a
      // window that doesn't fit strictly inside the accumulated stream,
      // so the preview mirrors it: no clamped fake, a plain cut.
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 1000 })], {
        transitionId: 'fade',
        transitionDurationMs: 1500,
      }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    expect(computeActiveTransition(short, timeline(short), 10)).toBeNull();
    expect(computeActiveTransition(short, timeline(short), 999)).toBeNull();
  });

  it('ignores a transition on the last page (no boundary)', () => {
    const trailing = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })]),
      makePage('p2', [makeMediaLayer('m2', { trimEndMs: 3000 })], { transitionId: 'fade' }),
    ]);
    expect(computeActiveTransition(trailing, timeline(trailing), 6800)).toBeNull();
  });

  it('picks the correct boundary when several transitions exist', () => {
    const multi = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 4000 })], { transitionId: 'fade' }),
      makePage('p2', [makeMediaLayer('m2', { trimEndMs: 3000 })], { transitionId: 'wipe' }),
      makePage('p3', [makeMediaLayer('m3', { trimEndMs: 2000 })]),
    ]);
    // Folded spans: p1 [0,4000), p2 [3700,6700), p3 [6300,8300).
    // wipe = 400ms → second window [6300, 6700).
    const t = computeActiveTransition(multi, timeline(multi), 6500);
    expect(t!.fromPageIndex).toBe(1);
    expect(t!.toPageIndex).toBe(2);
    expect(t!.presetId).toBe('wipe');
    expect(t!.progress).toBeCloseTo(0.5, 5);
  });
});
