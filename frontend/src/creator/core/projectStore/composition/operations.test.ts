// ── updateLayerInPage — the page.durationMs invariant ───────────────
//
// `page.durationMs` is a denormalized copy of the clip's projected
// wall-clock span, read directly by FrameTray labels, the keyframe
// interpolation base, the pin resolver, and beat auto-cut. The write
// funnel refreshes it on every layer write so the copy and the playback
// truth can never diverge — whichever op wrote the payload (timeline
// trim/speed/curve, the media replace flow, or a future writer).
// These tests pin that invariant at the funnel, including the no-op
// cases that must NOT touch the field.

import { describe, it, expect } from 'vitest';
import { updateLayerInPage } from './operations';
import type { CreatorDocument, CreatorLayer, CreatorPage } from './index';

// ── Factories ────────────────────────────────────────────────────────
// Same structurally-plausible fixture style as timelineDocOps.test.ts —
// the doc ops don't run schema validation, so only the fields they
// read/write need to be real.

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

function makeTextLayer(id: string): CreatorLayer {
  return {
    id,
    type: 'text',
    x: 0.5, y: 0.5, width: 0.5, height: 0.1,
    scale: 1, rotation: 0, zIndex: 2,
    locked: false, hidden: false, opacity: 1,
    payload: { text: 'hello' },
  } as CreatorLayer;
}

function makePage(id: string, layers: CreatorLayer[], extra: Partial<CreatorPage> = {}): CreatorPage {
  return { id, layers, durationMs: 10000, ...extra } as CreatorPage;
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

describe('updateLayerInPage — page.durationMs invariant', () => {
  it('refreshes the cached span when a speed change shortens the clip', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const next = updateLayerInPage(doc, 0, 'm1', {
      type: 'media',
      payload: { ...(doc.pages[0].layers[0] as Extract<CreatorLayer, { type: 'media' }>).payload, speed: 2 },
    });
    // 10s clip at 2× plays for 5s — the copy must follow the projection.
    expect(next.pages[0].durationMs).toBe(5000);
  });

  it('refreshes the cached span when a trim shortens the clip', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const media = doc.pages[0].layers[0] as Extract<CreatorLayer, { type: 'media' }>;
    const next = updateLayerInPage(doc, 0, 'm1', {
      type: 'media',
      payload: { ...media.payload, trimEndMs: 4000 },
    });
    expect(next.pages[0].durationMs).toBe(4000);
  });

  it('follows a replaced clip whose new media has a different length', () => {
    // The media-replace flow (usePosterLayerEditFlow) commits through
    // this funnel; a swapped-in 20s source must move the cached span.
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const media = doc.pages[0].layers[0] as Extract<CreatorLayer, { type: 'media' }>;
    const next = updateLayerInPage(doc, 0, 'm1', {
      type: 'media',
      payload: {
        ...media.payload,
        mediaUri: 'file:///media/other.mp4',
        videoDurationMs: 20000,
        trimEndMs: 20000,
      },
    });
    expect(next.pages[0].durationMs).toBe(20000);
  });

  it('is a no-op for geometry writes that do not change the span', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1'), makeTextLayer('t1')])]);
    const next = updateLayerInPage(doc, 0, 't1', { x: 0.25 });
    expect(next.pages[0].durationMs).toBe(10000);
  });

  it('preserves a media-less page authored duration — undefined stays undefined', () => {
    // The projector falls back to `durationMs ?? 0` for media-less pages;
    // a zero span is not a refresh candidate, so the authored (absent)
    // value must survive a text write.
    const page = makePage('p1', [makeTextLayer('t1')], { durationMs: undefined });
    const next = updateLayerInPage(makeDoc([page]), 0, 't1', { x: 0.6 });
    expect(next.pages[0].durationMs).toBeUndefined();
  });

  it('preserves a media-less page authored duration when set', () => {
    const doc = makeDoc([makePage('p1', [makeTextLayer('t1')])]);
    const next = updateLayerInPage(doc, 0, 't1', { x: 0.6 });
    expect(next.pages[0].durationMs).toBe(10000);
  });

  it('never mutates the input document', () => {
    const doc = makeDoc([makePage('p1', [makeMediaLayer('m1')])]);
    const media = doc.pages[0].layers[0] as Extract<CreatorLayer, { type: 'media' }>;
    updateLayerInPage(doc, 0, 'm1', {
      type: 'media',
      payload: { ...media.payload, speed: 4 },
    });
    expect(doc.pages[0].durationMs).toBe(10000);
    expect((doc.pages[0].layers[0] as Extract<CreatorLayer, { type: 'media' }>).payload.speed).toBe(1);
  });
});