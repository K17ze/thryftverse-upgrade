import { describe, it, expect } from 'vitest';
import {
  splitPageClip,
  duplicateClipPage,
  deleteClipPage,
  retimePageOverlays,
  pageSpanMs,
  pageStartMsById,
} from '../timeline/TimelineDocOps';
import { projectTimeline } from '../../core/playback';
import type {
  CreatorDocument,
  CreatorLayer,
  CreatorPage,
} from '../../core/projectStore/composition';

// ── Factories ────────────────────────────────────────────────────────
// Structurally plausible document objects — the doc ops don't run schema
// validation, so only the fields they read/write need to be real.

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

function makeTextLayer(id: string, overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id,
    type: 'text',
    x: 0.5, y: 0.5, width: 0.5, height: 0.1,
    scale: 1, rotation: 0, zIndex: 2,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'hello' },
    ...overrides,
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

// ── splitPageClip ────────────────────────────────────────────────────

describe('splitPageClip', () => {
  it('trims the owning page media layer and inserts a second-half page', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const result = splitPageClip(doc, 0, 'm1', 4000);
    expect(result).not.toBeNull();
    const { document: next } = result!;

    expect(next.pages).toHaveLength(2);

    const firstLayer = next.pages[0].layers[0];
    expect(firstLayer.id).toBe('m1');
    expect(firstLayer.type).toBe('media');
    if (firstLayer.type === 'media') {
      expect(firstLayer.payload.trimStartMs).toBe(0);
      expect(firstLayer.payload.trimEndMs).toBe(4000);
    }
    expect(next.pages[0].durationMs).toBe(4000);

    const secondLayer = next.pages[1].layers[0];
    expect(secondLayer.type).toBe('media');
    expect(secondLayer.id).toBe(result!.secondClipLayerId);
    expect(secondLayer.id).not.toBe('m1');
    if (secondLayer.type === 'media') {
      expect(secondLayer.payload.trimStartMs).toBe(4000);
      expect(secondLayer.payload.trimEndMs).toBe(10000);
      expect(secondLayer.payload.thumbnailUri).toBeUndefined();
    }
    expect(next.pages[1].durationMs).toBe(6000);
  });

  it('moves the page transitionId to the new second-half page', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')], { transitionId: 'fade' }),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    const result = splitPageClip(doc, 0, 'm1', 4000);
    expect(result).not.toBeNull();
    const pages = result!.document.pages;
    // transitionId marks the boundary AFTER the page — after the split
    // the original boundary sits after the second-half page.
    expect(pages[0].transitionId).toBeUndefined();
    expect(pages[1].transitionId).toBe('fade');
    expect(pages[2].transitionId).toBeUndefined();
    expect(pages[2].id).toBe('p2');
  });

  it('recomputes page durations speed-adjusted', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { speed: 2 })]),
    ]);
    const result = splitPageClip(doc, 0, 'm1', 4000);
    const pages = result!.document.pages;
    // (4000-0)/2 = 2000 ; (10000-4000)/2 = 3000
    expect(pages[0].durationMs).toBe(2000);
    expect(pages[1].durationMs).toBe(3000);
  });

  it('re-anchors keyframes past the split and drops earlier ones', () => {
    const layer = makeMediaLayer('m1') as Extract<CreatorLayer, { type: 'media' }>;
    const withKeyframes = {
      ...layer,
      keyframes: [
        { timeMs: 500, x: 0.2, y: 0.5 },
        { timeMs: 6000, x: 0.8, y: 0.5 },
      ],
    } as unknown as CreatorLayer;
    const doc = makeDoc([makePage('p1', [withKeyframes])]);
    const result = splitPageClip(doc, 0, 'm1', 4000);
    const second = result!.document.pages[1].layers[0];
    expect(second.keyframes).toEqual([{ timeMs: 2000, x: 0.8, y: 0.5 }]);
  });

  it('clears a freeze offset inside the discarded first half, shifts the rest', () => {
    const inside = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { freezeFrameMs: 2000, freezeDurationMs: 500 })]),
    ]);
    const r1 = splitPageClip(inside, 0, 'm1', 4000);
    const l1 = r1!.document.pages[1].layers[0];
    if (l1.type === 'media') expect(l1.payload.freezeFrameMs).toBeUndefined();

    const past = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { freezeFrameMs: 7000, freezeDurationMs: 500 })]),
    ]);
    const r2 = splitPageClip(past, 0, 'm1', 4000);
    const l2 = r2!.document.pages[1].layers[0];
    if (l2.type === 'media') expect(l2.payload.freezeFrameMs).toBe(3000);
  });

  it('does not duplicate non-media overlays onto the second half', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1')]),
    ]);
    const result = splitPageClip(doc, 0, 'm1', 4000);
    expect(result!.document.pages[0].layers).toHaveLength(2);
    expect(result!.document.pages[1].layers).toHaveLength(1);
  });

  it('returns null for out-of-range splits, missing layers, non-media layers', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    expect(splitPageClip(doc, 0, 'm1', 0)).toBeNull();
    expect(splitPageClip(doc, 0, 'm1', 10000)).toBeNull();
    expect(splitPageClip(doc, 0, 'nope', 4000)).toBeNull();
    expect(splitPageClip(doc, 9, 'm1', 4000)).toBeNull();
    const textDoc = makeDoc([makePage('p1', [makeTextLayer('t1')])]);
    expect(splitPageClip(textDoc, 0, 't1', 4000)).toBeNull();
  });
});

// ── duplicateClipPage ────────────────────────────────────────────────

describe('duplicateClipPage', () => {
  it('clones the owning page with fresh layer ids (no ghost media layer)', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1')]),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    const result = duplicateClipPage(doc, 0, 'm1', 'x1');
    expect(result).not.toBeNull();
    const pages = result!.document.pages;
    expect(pages).toHaveLength(3);

    const clone = pages[1];
    expect(clone.id).toBe(result!.newPageId);
    expect(clone.layers).toHaveLength(2);
    // The cloned media layer carries the returned clip id — one media
    // layer per page, so the duplicate is a real visible clip.
    expect(clone.layers[0].id).toBe(result!.duplicateClipLayerId);
    expect(clone.layers[0].type).toBe('media');
    expect(clone.layers[1].id).toBe('t1_dup_x1');
    // Source page untouched.
    expect(pages[0].layers[0].id).toBe('m1');
    expect(pages[2].layers[0].id).toBe('m2');
  });

  it('returns null when the clip layer is missing or not media', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    expect(duplicateClipPage(doc, 0, 'nope')).toBeNull();
    const textDoc = makeDoc([makePage('p1', [makeTextLayer('t1')])]);
    expect(duplicateClipPage(textDoc, 0, 't1')).toBeNull();
  });

  it('shifts cloned overlay timeRanges by the projected span, not stale page.durationMs', () => {
    // page.durationMs (5000) is a denormalized field that trim/speed ops
    // leave stale — the media layer's real projected span is the 10000ms
    // trim window. The clone's overlays must shift by the projected span
    // or they land halfway inside the wrong window.
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeTextLayer('t1', { timeRange: { startMs: 1000, endMs: 2000 } }),
      ], { durationMs: 5000 }),
    ]);
    const result = duplicateClipPage(doc, 0, 'm1', 'x1');
    expect(result).not.toBeNull();
    const clone = result!.document.pages[1];
    const clonedText = clone.layers.find((l) => l.id === 't1_dup_x1')!;
    expect(clonedText.timeRange).toEqual({ startMs: 11000, endMs: 12000 });
  });
});

// ── deleteClipPage ───────────────────────────────────────────────────

describe('deleteClipPage', () => {
  it('removes the owning page so no dead duration gap remains', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')]),
      makePage('p2', [makeMediaLayer('m2')]),
      makePage('p3', [makeMediaLayer('m3')]),
    ]);
    const next = deleteClipPage(doc, 1);
    expect(next).not.toBeNull();
    expect(next!.pages.map((p) => p.id)).toEqual(['p1', 'p3']);
  });

  it('refuses to remove the last page (document requires ≥1 page)', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    expect(deleteClipPage(doc, 0)).toBeNull();
  });

  it('returns null for an out-of-range index', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')]),
      makePage('p2', [makeMediaLayer('m2')]),
    ]);
    expect(deleteClipPage(doc, 5)).toBeNull();
  });
});

// ── retimePageOverlays ───────────────────────────────────────────────

describe('retimePageOverlays', () => {
  const layerRange = (doc: CreatorDocument, pageId: string, layerId: string) =>
    doc.pages.find((p) => p.id === pageId)!.layers.find((l) => l.id === layerId)!.timeRange;

  it('scale: remaps overlay windows linearly when the page speeds up', () => {
    const prev = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1', { timeRange: { startMs: 6000, endMs: 9000 } })]),
    ]);
    // Same clip at 2× — page span 10000 → 5000.
    const next = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { speed: 2 }), makeTextLayer('t1', { timeRange: { startMs: 6000, endMs: 9000 } })]),
    ]);
    const out = retimePageOverlays(prev, next, 'p1', 'scale');
    expect(layerRange(out, 'p1', 't1')).toEqual({ startMs: 3000, endMs: 4500 });
  });

  it('scale: re-times relative to the re-timed page start and leaves other pages alone', () => {
    const prev = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1', { timeRange: { startMs: 1000, endMs: 2000 } })]),
      // p2 starts at 10000 (p1's 10s span); overlay at [11000, 14000].
      makePage('p2', [makeMediaLayer('m2'), makeTextLayer('t2', { timeRange: { startMs: 11000, endMs: 14000 } })]),
    ]);
    const next = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1', { timeRange: { startMs: 1000, endMs: 2000 } })]),
      makePage('p2', [makeMediaLayer('m2', { speed: 2 }), makeTextLayer('t2', { timeRange: { startMs: 11000, endMs: 14000 } })]),
    ]);
    const out = retimePageOverlays(prev, next, 'p2', 'scale');
    // p2's window is still [10000, 15000] → the range halves around its start.
    expect(layerRange(out, 'p2', 't2')).toEqual({ startMs: 10500, endMs: 12000 });
    expect(layerRange(out, 'p1', 't1')).toEqual({ startMs: 1000, endMs: 2000 });
  });

  it('fit: slides a clipped tail into the window preserving length, leaves in-window ranges alone', () => {
    const prev = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeTextLayer('t_tail', { timeRange: { startMs: 6000, endMs: 9000 } }),
        makeTextLayer('t_in', { timeRange: { startMs: 1000, endMs: 2000 } }),
      ]),
    ]);
    // Trimmed 10000 → 5000.
    const next = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1', { trimEndMs: 5000 }),
        makeTextLayer('t_tail', { timeRange: { startMs: 6000, endMs: 9000 } }),
        makeTextLayer('t_in', { timeRange: { startMs: 1000, endMs: 2000 } }),
      ]),
    ]);
    const out = retimePageOverlays(prev, next, 'p1', 'fit');
    expect(layerRange(out, 'p1', 't_tail')).toEqual({ startMs: 2000, endMs: 5000 });
    expect(layerRange(out, 'p1', 't_in')).toEqual({ startMs: 1000, endMs: 2000 });
  });

  it('fit: an overlay longer than the window fills the window', () => {
    const prev = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1', { timeRange: { startMs: 2000, endMs: 9000 } })]),
    ]);
    const next = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { trimEndMs: 5000 }), makeTextLayer('t1', { timeRange: { startMs: 2000, endMs: 9000 } })]),
    ]);
    const out = retimePageOverlays(prev, next, 'p1', 'fit');
    expect(layerRange(out, 'p1', 't1')).toEqual({ startMs: 0, endMs: 5000 });
  });

  it('removes a timeRange that collapses below 1ms instead of persisting an invisible sliver', () => {
    const prev = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1', { timeRange: { startMs: 9000, endMs: 9001 } })]),
    ]);
    const next = makeDoc([
      makePage('p1', [makeMediaLayer('m1', { speed: 2 }), makeTextLayer('t1', { timeRange: { startMs: 9000, endMs: 9001 } })]),
    ]);
    const out = retimePageOverlays(prev, next, 'p1', 'scale');
    // [9000,9001] scales to [4500,4500.5] — under 1ms, so the range drops.
    const layer = out.pages[0].layers.find((l) => l.id === 't1')!;
    expect(layer.timeRange).toBeUndefined();
  });

  it('returns next unchanged when the page is missing or nothing moved', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1', { timeRange: { startMs: 1000, endMs: 2000 } })]),
    ]);
    expect(retimePageOverlays(doc, doc, 'missing', 'scale')).toBe(doc);
    // Same doc — nothing changed.
    expect(retimePageOverlays(doc, doc, 'p1', 'scale')).toBe(doc);
  });
});

// ── Canonical span parity ────────────────────────────────────────────
// pageSpanMs/pageStartMsById must agree with projectTimeline — the
// projector is the single source of truth for clip positions. These
// tests pin the cases where the old local span re-implementation
// diverged: hidden media layers, image pages, and missing-duration
// fallbacks.

describe('pageSpanMs / pageStartMsById — projector parity', () => {
  it('matches the projected clip duration for video, image, hidden-media and media-less pages', () => {
    // `hidden` is a layer-level field, not payload — build it explicitly.
    const hiddenMedia = { ...makeMediaLayer('m3'), hidden: true } as CreatorLayer;
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')]), // video → 10000ms trim window
      // Image media pages hold for the authored duration, not a trim
      // window — the projector ignores trim fields for stills.
      makePage('p2', [makeMediaLayer('m2', { mediaType: 'image' })], { durationMs: 3000 }),
      // A hidden media layer is not a clip — the page is media-less and
      // occupies its authored durationMs.
      makePage('p3', [hiddenMedia], { durationMs: 2000 }),
      makePage('p4', [makeTextLayer('t1')], { durationMs: 4000 }),
    ]);
    const projected = projectTimeline(doc);
    const clipSpanByPage = new Map(projected.clips.map((c) => [c.pageId, c.durationMs]));

    expect(clipSpanByPage.get('p1')).toBe(10000);
    expect(clipSpanByPage.get('p2')).toBe(3000);
    expect(clipSpanByPage.has('p3')).toBe(false);
    expect(clipSpanByPage.has('p4')).toBe(false);

    expect(pageSpanMs(doc.pages[0])).toBe(clipSpanByPage.get('p1'));
    expect(pageSpanMs(doc.pages[1])).toBe(clipSpanByPage.get('p2'));
    expect(pageSpanMs(doc.pages[2])).toBe(2000);
    expect(pageSpanMs(doc.pages[3])).toBe(4000);
  });

  it('folds page starts identically to the projector across transition boundaries', () => {
    const doc = makeDoc([
      makePage('p1', [makeMediaLayer('m1')], { transitionId: 'fade', transitionDurationMs: 500 }),
      makePage('p2', [makeMediaLayer('m2')]),
      makePage('p3', [makeMediaLayer('m3')]),
    ]);
    const projected = projectTimeline(doc);
    const starts = pageStartMsById(doc);
    for (const clip of projected.clips) {
      expect(starts.get(clip.pageId)).toBe(clip.timelineStartMs);
    }
    // The folded walk's end equals the projector's total duration.
    const last = doc.pages[doc.pages.length - 1];
    expect((starts.get(last.id) ?? 0) + pageSpanMs(last)).toBe(projected.totalDurationMs);
  });
});

// ── split overlay partition ──────────────────────────────────────────

describe('splitPageClip — overlay windows', () => {
  it('moves overlays authored in the second half, clamps spanning ones, keeps earlier ones', () => {
    const doc = makeDoc([
      makePage('p1', [
        makeMediaLayer('m1'),
        makeTextLayer('t_second', { timeRange: { startMs: 7000, endMs: 9000 }, clipId: 'm1' }),
        makeTextLayer('t_span', { timeRange: { startMs: 4000, endMs: 6000 } }),
        makeTextLayer('t_first', { timeRange: { startMs: 1000, endMs: 2000 } }),
      ]),
    ]);
    // Split at source 5000 → absolute boundary at 5000 (page start 0).
    const result = splitPageClip(doc, 0, 'm1', 5000)!;
    expect(result).not.toBeNull();
    const [first, second] = result.document.pages;

    // Second-half overlay moved to the new page, range and z-order kept,
    // clipId re-pointed at the new clip layer.
    const moved = second.layers.find((l) => l.id === 't_second')!;
    expect(moved).toBeDefined();
    expect(moved.timeRange).toEqual({ startMs: 7000, endMs: 9000 });
    expect(moved.clipId).toBe(result.secondClipLayerId);
    // Placed after the media layer in the new page's stack.
    expect(second.layers[0].id).toBe(result.secondClipLayerId);
    expect(second.layers.indexOf(moved)).toBeGreaterThan(0);

    // Spanning overlay stays on the first page, clamped at the split.
    const spanning = first.layers.find((l) => l.id === 't_span')!;
    expect(spanning.timeRange).toEqual({ startMs: 4000, endMs: 5000 });

    // Earlier overlay untouched.
    const earlier = first.layers.find((l) => l.id === 't_first')!;
    expect(earlier.timeRange).toEqual({ startMs: 1000, endMs: 2000 });
    expect(first.layers.find((l) => l.id === 't_second')).toBeUndefined();
  });
});
