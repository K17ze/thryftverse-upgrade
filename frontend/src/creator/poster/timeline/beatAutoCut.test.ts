import { describe, it, expect } from 'vitest';
import { planBeatAutoCuts, AUTO_CUT_MIN_SEGMENT_MS, AUTO_CUT_MAX_PAGES } from './beatAutoCut';
import { splitPageClip } from '../../core/projectStore/composition/timelineDocOps';
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
} from '../../core/projectStore/composition';
import type { PosterBeatMarkers } from './TimelineTypes';

// ── Factories (same shape as timelineDocOps.test.ts) ────────────────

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

function makeMusicLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id,
    type: 'music',
    x: 0, y: 0, width: 0, height: 0,
    scale: 1, rotation: 0, zIndex: 3,
    locked: false, hidden: false, opacity: 1,
    payload: {
      trackName: 'beat-track',
      previewUrl: 'file:///audio/beat.mp3',
      trimStartMs: 0,
      trimEndMs: 10000,
      startOffsetMs: 0,
      durationMs: 10000,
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

function markers(sourceUri: string, markersMs: number[], durationMs = 10000): PosterBeatMarkers {
  return { sourceUri, durationMs, markersMs };
}

// ── planBeatAutoCuts ─────────────────────────────────────────────────

describe('planBeatAutoCuts', () => {
  it('returns an empty plan for null or marker-less grids', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    expect(planBeatAutoCuts(doc, null).cuts).toHaveLength(0);
    expect(planBeatAutoCuts(doc, markers('file:///media/m1.mp4', [])).cuts).toHaveLength(0);
    expect(planBeatAutoCuts(doc, markers('file:///media/m1.mp4', [500], 0)).cuts).toHaveLength(0);
  });

  it('cuts a same-source clip at beats inside its trim window', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const plan = planBeatAutoCuts(doc, markers('file:///media/m1.mp4', [2000, 5000, 8000]));
    expect(plan.cuts).toEqual([
      { pageIndex: 0, layerId: 'm1', sourceMs: 8000 },
      { pageIndex: 0, layerId: 'm1', sourceMs: 5000 },
      { pageIndex: 0, layerId: 'm1', sourceMs: 2000 },
    ]);
    expect(plan.candidates).toBe(3);
    expect(plan.droppedByBudget).toBe(0);
  });

  it('enforces min-segment margins at trim edges and between neighbours', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    // 50ms from start edge, 60ms from end edge, and a 50ms-spaced pair —
    // all must be rejected so no sliver page can form.
    const plan = planBeatAutoCuts(
      doc,
      markers('file:///media/m1.mp4', [
        AUTO_CUT_MIN_SEGMENT_MS - 50,          // too close to trimStart
        2000, 2050,                            // neighbours < min segment
        10000 - AUTO_CUT_MIN_SEGMENT_MS + 40,  // too close to trimEnd
      ]),
    );
    expect(plan.cuts.map((c) => c.sourceMs)).toEqual([2000]);
  });

  it('ignores beats outside the trim window', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimStartMs: 2000, trimEndMs: 8000 })]),
    ]);
    const plan = planBeatAutoCuts(doc, markers('file:///media/m1.mp4', [500, 2000, 4000, 8000, 9500]));
    expect(plan.cuts.map((c) => c.sourceMs)).toEqual([4000]);
  });

  it('skips locked clips and non-video clips', () => {
    const locked = makeMediaLayer('m1', { locked: true });
    const image = makeMediaLayer('m2', { mediaType: 'image' });
    const doc = makeDoc([
      makePage('p1', [locked]),
      makePage('p2', [image]),
      makePage('p3', [makeMediaLayer('m3')]),
    ]);
    const plan = planBeatAutoCuts(doc, markers('file:///media/m3.mp4', [2000, 5000]));
    // Only m3's page has a matching sourceUri anyway — locked/image layers
    // are skipped before source matching matters.
    expect(plan.cuts.every((c) => c.layerId === 'm3')).toBe(true);
    expect(plan.cuts).toHaveLength(2);
  });

  it('maps music beats through the page contract into clip source time', () => {
    // Music trim window [2000,8000] file-time, delayed 1000ms into the
    // page; clip plays [0,10000] source at speed 1.
    // Beat B=4000 sounds at T = 1000 + (4000-2000) = 3000 → source 3000.
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeMusicLayer('mu1', { trimStartMs: 2000, trimEndMs: 8000, startOffsetMs: 1000 }),
      ]),
    ]);
    const plan = planBeatAutoCuts(doc, markers('file:///audio/beat.mp3', [4000, 6000]));
    expect(plan.cuts.map((c) => c.sourceMs)).toEqual([5000, 3000]);
  });

  it('scales music-beat mapping by clip speed', () => {
    // speed=2: source consumes 2ms per timeline ms → sourceMs = 2*T.
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1', { speed: 2, trimEndMs: 20000, videoDurationMs: 20000 }),
        makeMusicLayer('mu1'),
      ]),
    ]);
    // Beat 4000 → T=4000 → sourceMs = 0 + 4000*2 = 8000.
    const plan = planBeatAutoCuts(doc, markers('file:///audio/beat.mp3', [4000]));
    expect(plan.cuts.map((c) => c.sourceMs)).toEqual([8000]);
  });

  it('skips the music path for speed-curve clips but keeps same-source cuts', () => {
    const curve = { points: [{ id: 'a', position: 0, speed: 1 }, { id: 'b', position: 1, speed: 2 }], easing: 'linear' };
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1', { speedCurve: curve, speed: 1.5 }),
        makeMusicLayer('mu1'),
      ]),
    ]);
    // Music beats must NOT cut a curve clip (no wall→source inverse).
    expect(planBeatAutoCuts(doc, markers('file:///audio/beat.mp3', [4000])).cuts).toHaveLength(0);
    // Same-source beats still cut — source instants are speed-independent.
    const own = makeDoc([makePage('p1', [makeMediaLayer('m1', { mediaUri: 'file:///media/m1.mp4', speedCurve: curve })])]);
    expect(planBeatAutoCuts(own, markers('file:///media/m1.mp4', [4000])).cuts).toHaveLength(1);
  });

  it('orders cuts descending by page then source for stable application', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { mediaUri: 'file:///media/a.mp4' })]),
      makePage('p2', [makeMediaLayer('m2', { mediaUri: 'file:///media/b.mp4' })]),
    ]);
    // Two grids can't coexist — markers carry ONE sourceUri, so use the
    // music path or per-source runs. Same-source only hits m1's page.
    const plan = planBeatAutoCuts(doc, markers('file:///media/a.mp4', [2000, 5000]));
    expect(plan.cuts.map((c) => c.pageIndex)).toEqual([0, 0]);
    expect(plan.cuts.map((c) => c.sourceMs)).toEqual([5000, 2000]);
  });

  it('respects the page budget and reports dropped candidates', () => {
    // 9 pages + 3 candidate cuts but only 1 page of headroom.
    const pages = Array.from({ length: 9 }, (_, i) =>
      makePage(`p${i}`, [makeMediaLayer(`m${i}`, { mediaUri: `file:///media/m${i}.mp4` })]));
    const doc = makeDoc(pages);
    const plan = planBeatAutoCuts(doc, markers('file:///media/m0.mp4', [2000, 4000, 6000]), { maxPages: 10 });
    expect(plan.cuts).toHaveLength(1);
    expect(plan.candidates).toBe(3);
    expect(plan.droppedByBudget).toBe(2);
    expect(AUTO_CUT_MAX_PAGES).toBe(10);
  });

  it('applies cleanly through splitPageClip as one sequential batch', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const plan = planBeatAutoCuts(doc, markers('file:///media/m1.mp4', [2000, 5000, 8000]));
    let next = doc;
    for (const cut of plan.cuts) {
      const res = splitPageClip(next, cut.pageIndex, cut.layerId, cut.sourceMs);
      expect(res).not.toBeNull();
      next = res!.document;
    }
    // 3 cuts → 4 pages; trim windows partition [0,10000] at the beats.
    expect(next.pages).toHaveLength(4);
    const windows = next.pages.map((p) => {
      const l = p.layers.find((x) => x.type === 'media') as Extract<CreatorLayer, { type: 'media' }>;
      return [l.payload.trimStartMs ?? 0, l.payload.trimEndMs ?? 0];
    });
    expect(windows).toEqual([[0, 2000], [2000, 5000], [5000, 8000], [8000, 10000]]);
  });
});
