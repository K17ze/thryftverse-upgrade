/**
 * Viewer page-transition derivation — the published-story viewer's
 * transition window, computed through the shared transitionTiming
 * semantics (xfade tail window: last `resolveTransitionDurationMs` of
 * the outgoing frame composites into the next page).
 *
 * These tests pin the viewer-side contract:
 *   - the window opens at (frame span − transition duration), progress
 *     runs 0→1 inside it, and the boundary is exclusive at the end;
 *   - the frame pair that composes is (pageIndex, pageIndex + 1) of the
 *     SAME composition document — never across a story boundary;
 *   - the window is capped at the outgoing frame's effective span;
 *   - cut/unset/unknown transitions and the last page are inert;
 *   - reduced motion collapses every preset to the fade spec while
 *     keeping the authored window.
 */
import { describe, expect, it } from 'vitest';
import { computeViewerActiveTransition } from '../creator/core/playback/posterPlayback';
import type {
  CreatorDocument,
  CreatorPage,
} from '../creator/core/projectStore/composition';
import { evaluateTransition } from '../../modules/thryft-media-export/src/transitionGraph';

// ── Factories (structural — the derivation reads pages, not schema) ──

function makePage(id: string, extra: Partial<CreatorPage> = {}): CreatorPage {
  return { id, layers: [], durationMs: 5000, ...extra } as CreatorPage;
}

function makeDoc(pages: CreatorPage[]): CreatorDocument {
  return {
    id: 'story-1',
    type: 'poster',
    canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#1a1a1a' } },
    pages,
    metadata: {},
    updatedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as CreatorDocument;
}

function transitionAt(
  doc: CreatorDocument,
  pageIndex: number,
  elapsedMs: number,
  opts: { spanMs?: number; reducedMotion?: boolean } = {},
) {
  return computeViewerActiveTransition({
    document: doc,
    pageIndex,
    outgoingSpanMs: opts.spanMs ?? 5000,
    elapsedMs,
    reducedMotion: opts.reducedMotion,
  });
}

// ── Window derivation ────────────────────────────────────────────────

describe('computeViewerActiveTransition', () => {
  const doc = () =>
    makeDoc([
      // fade default = 300ms → window [4700, 5000) on a 5000ms frame
      makePage('p1', { transitionId: 'fade' }),
      makePage('p2'),
    ]);

  it('is inactive before the window opens', () => {
    expect(transitionAt(doc(), 0, 4699)).toBeNull();
  });

  it('opens the window at span − transition duration', () => {
    const t = transitionAt(doc(), 0, 4700);
    expect(t).not.toBeNull();
    expect(t!.fromPageIndex).toBe(0);
    expect(t!.toPageIndex).toBe(1);
    expect(t!.presetId).toBe('fade');
    expect(t!.durationMs).toBe(300);
    expect(t!.progress).toBeCloseTo(0, 5);
  });

  it('reports midpoint progress with the evaluated frame spec', () => {
    const t = transitionAt(doc(), 0, 4850);
    expect(t!.progress).toBeCloseTo(0.5, 5);
    // The incoming frame fades in under spec.b — same spec object the
    // composer's TransitionStage consumes.
    expect(t!.spec.b.opacity).toBeGreaterThan(0);
    expect(t!.spec.b.opacity).toBeLessThan(1);
  });

  it('ends at the frame boundary (exclusive)', () => {
    expect(transitionAt(doc(), 0, 5000)).toBeNull();
  });

  it('remaps the composed pair to the real page indices', () => {
    const three = makeDoc([
      makePage('p1'),
      makePage('p2', { transitionId: 'wipe' }),
      makePage('p3'),
    ]);
    // wipe default = 400ms → window [4600, 5000) on page 1
    const t = transitionAt(three, 1, 4800);
    expect(t).not.toBeNull();
    expect(t!.fromPageIndex).toBe(1);
    expect(t!.toPageIndex).toBe(2);
    expect(t!.presetId).toBe('wipe');
    expect(t!.progress).toBeCloseTo(0.5, 5);
  });

  it('honors the authored transitionDurationMs override', () => {
    const authored = makeDoc([
      makePage('p1', { transitionId: 'fade', transitionDurationMs: 800 }),
      makePage('p2'),
    ]);
    // 800ms window → opens at 4200, not 4700.
    expect(transitionAt(authored, 0, 4199)).toBeNull();
    const t = transitionAt(authored, 0, 4200);
    expect(t!.durationMs).toBe(800);
    expect(t!.progress).toBeCloseTo(0, 5);
  });

  it('degrades to a cut when the window reaches the frame edge (xfade concat rule)', () => {
    const short = makeDoc([
      makePage('p1', { transitionId: 'fade', transitionDurationMs: 1500 }),
      makePage('p2'),
    ]);
    // The 1500ms authored window doesn't fit strictly inside the 1000ms
    // frame — the export chain concats there, so the viewer mirrors it:
    // a plain cut, never a clamped fake.
    expect(transitionAt(short, 0, 10, { spanMs: 1000 })).toBeNull();
    expect(transitionAt(short, 0, 999, { spanMs: 1000 })).toBeNull();
  });

  it('is inert for cut, unset, and unknown transitions', () => {
    const cutDoc = makeDoc([
      makePage('p1', { transitionId: 'cut' }),
      makePage('p2'),
    ]);
    expect(transitionAt(cutDoc, 0, 4950)).toBeNull();

    const noneDoc = makeDoc([makePage('p1'), makePage('p2')]);
    expect(transitionAt(noneDoc, 0, 4950)).toBeNull();

    const bogus = makeDoc([
      makePage('p1', { transitionId: 'not-a-preset' }),
      makePage('p2'),
    ]);
    expect(transitionAt(bogus, 0, 4950)).toBeNull();
  });

  it('returns null on the last page — never composes across a story boundary', () => {
    const last = makeDoc([
      makePage('p1'),
      makePage('p2', { transitionId: 'fade' }),
    ]);
    expect(transitionAt(last, 1, 4950)).toBeNull();
  });

  it('returns null for non-positive or non-finite spans/elapsed', () => {
    expect(transitionAt(doc(), 0, 4700, { spanMs: 0 })).toBeNull();
    expect(transitionAt(doc(), 0, 4700, { spanMs: Number.NaN })).toBeNull();
    expect(transitionAt(doc(), 0, -1)).toBeNull();
    expect(transitionAt(doc(), 0, Number.NaN)).toBeNull();
  });

  it('degrades motion presets to the fade spec under reduced motion', () => {
    const slide = makeDoc([
      makePage('p1', { transitionId: 'slide' }),
      makePage('p2'),
    ]);
    // slide default = 350ms → window [4650, 5000); midpoint = 4825.
    const reduced = transitionAt(slide, 0, 4825, { reducedMotion: true });
    expect(reduced).not.toBeNull();
    // The authored window is preserved but the spec is the fade family's
    // opacity cross-fade — no directional travel under reduced motion.
    expect(reduced!.durationMs).toBe(350);
    expect(reduced!.spec.b.translateX).toBe(0);
    expect(reduced!.spec).toEqual(evaluateTransition('fade', reduced!.progress));

    // Contrast: without reduced motion the same progress carries travel.
    const full = transitionAt(slide, 0, 4825);
    expect(full!.spec.b.translateX).not.toBe(0);
  });
});
