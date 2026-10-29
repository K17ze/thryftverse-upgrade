/**
 * videoExportAdapter tests — the decision and the request for the
 * single-clip on-device video path.
 *
 * Two things are tested separately because they are two separate products:
 * `planSingleClipVideo` is what an interface asks before it offers a save,
 * so its answer must be exact and its refusal must name itself;
 * `buildSingleClipVideoRequest` is what the pipeline runs, and it is the
 * only place that touches the overlay rasteriser.
 *
 * `thryft-media-export`'s `jsExportImage` is mocked — the adapter calls it
 * to rasterise overlay layers to a transparent PNG.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const jsExportImageMock = vi.fn();
vi.mock('../../../../modules/thryft-media-export/src', () => ({
  isJsExportAvailable: vi.fn(() => true),
  jsExportImage: (...args: unknown[]) => jsExportImageMock(...args),
}));

import {
  buildSingleClipVideoRequest,
  planSingleClipVideo,
  type OnDeviceVideoSaveCause,
} from '../videoExportAdapter';
import type { VideoTextOverlay } from '../../../../modules/thryft-video-export/src/VideoExportModule.nitro';
import { isJsExportAvailable } from '../../../../modules/thryft-media-export/src';
import { treatmentCopies } from '../../../../modules/thryft-media-export/src/textTreatments';
import type { CreatorDocument, CreatorLayer } from '../../core/projectStore/composition';

const OUTPUT = { width: 1080, height: 1920 };

function mediaLayer(overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id: 'media_1',
    type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0,
    locked: false, hidden: false, opacity: 1,
    payload: {
      mediaUri: 'file:///cache/clip.mp4',
      mediaType: 'video',
      contentFit: 'cover',
      opacity: 1,
      ...overrides,
    },
  } as CreatorLayer;
}

function textLayer(id = 'text_1'): CreatorLayer {
  return {
    id,
    type: 'text',
    x: 0.5, y: 0.2, width: 0.8, height: 0.1,
    scale: 1, rotation: 0, zIndex: 10,
    locked: false, hidden: false, opacity: 1,
    payload: {
      text: 'Hello', textColor: '#ffffff', alignment: 'center',
      opacity: 1, fontSize: 48,
    },
  } as CreatorLayer;
}

function doc(layers: CreatorLayer[], pages?: number, pageId = 'page_1'): CreatorDocument {
  const page = { id: pageId, layers };
  return {
    id: 'doc_1',
    type: 'poster',
    version: 1,
    canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
    pages: pages && pages > 1 ? [page, { id: `${pageId}_2`, layers }] : [page],
    metadata: { caption: '', title: '', visibility: 'public', allowReplies: true, allowReactions: true, expiresInHours: 24, allowRemix: false },
    updatedAt: new Date().toISOString(),
  } as CreatorDocument;
}

function keyframed(layer: CreatorLayer): CreatorLayer {
  return {
    ...layer,
    keyframes: [{
      id: 'kf_1', layerId: layer.id,
      property: 'opacity', timeMs: 0, value: 1, easing: 'linear',
    }],
  } as CreatorLayer;
}

function timed(id: string, startMs: number, endMs: number): CreatorLayer {
  return { ...textLayer(id), timeRange: { startMs, endMs } } as CreatorLayer;
}

/** Layer ids the rasteriser saw, one entry per jsExportImage call. */
function rasterisedRunIds(): string[][] {
  return jsExportImageMock.mock.calls.map((call) =>
    (JSON.parse(call[0] as string).pages[0].layers as { id: string }[]).map((l) => l.id));
}

function decline(document: CreatorDocument, cause: OnDeviceVideoSaveCause, queriedPageId = 'page_1') {
  const plan = planSingleClipVideo(document, queriedPageId);
  expect(plan.ok).toBe(false);
  if (!plan.ok) expect(plan.cause).toBe(cause);
}

describe('planSingleClipVideo — the answer an interface asks before it offers a save', () => {
  it('accepts a bare video clip', () => {
    const plan = planSingleClipVideo(doc([mediaLayer()]), 'page_1');
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.mediaLayer.id).toBe('media_1');
      expect(plan.overlayLayers).toEqual([]);
    }
  });

  it('accepts text overlays and a hidden layer that must not be burned in', () => {
    const hidden = { ...textLayer('text_hidden'), hidden: true };
    const plan = planSingleClipVideo(doc([mediaLayer(), textLayer(), hidden]), 'page_1');
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.overlayLayers.map((l) => l.id)).toEqual(['text_1']);
    }
  });

  it('mutes rather than refuses a fully muted clip', () => {
    const plan = planSingleClipVideo(doc([mediaLayer({ volume: 0 })]), 'page_1');
    expect(plan.ok).toBe(true);
  });

  it('does no I/O and never touches the overlay rasteriser', () => {
    planSingleClipVideo(doc([mediaLayer(), textLayer()]), 'page_1');
    expect(jsExportImageMock).not.toHaveBeenCalled();
  });

  it.each([
    ['a second page', () => { const d = doc([mediaLayer()], 2); return d; }, 'multi_page'],
    ['an unknown page', () => doc([mediaLayer()], 1, 'other_page'), 'no_page'],
    ['a gradient background', () => {
      const d = doc([mediaLayer()]);
      d.canvas.background = { type: 'gradient', value: '#ffffff' } as never;
      return d;
    }, 'background_not_supported'],
    ['two clips on one page', () => doc([mediaLayer(), mediaLayer({ id: 'media_2' })]), 'media_layer_count'],
    ['a masked clip', () => { const l = mediaLayer(); l.maskRef = 'file:///mask.png'; return doc([l]); }, 'media_masked'],
    ['an image layer', () => doc([mediaLayer({ mediaType: 'image', mediaUri: 'file:///cache/pic.jpg' })]), 'media_not_video'],
    ['a clip that is not on this device', () => doc([mediaLayer({ mediaUri: 'https://cdn.example.com/clip.mp4' })]), 'media_source_remote'],
    ['authored partial volume', () => doc([mediaLayer({ volume: 0.5 })]), 'audio_edit_unsupported'],
    ['an audio fade', () => doc([mediaLayer({ fadeInMs: 300 })]), 'audio_edit_unsupported'],
    ['a filter preset', () => doc([mediaLayer({ filterId: 'mono' })]), 'video_edit_unsupported'],
    ['an effects recipe', () => doc([mediaLayer({ effects: [{ id: 'grain' }] })]), 'video_edit_unsupported'],
    ['a focal-point reframe', () => doc([mediaLayer({ focalPoint: { x: 0.4, y: 0.4 } })]), 'video_edit_unsupported'],
    ['an animated sticker', () => doc([mediaLayer(), { ...textLayer('gif_1'), type: 'gif' } as CreatorLayer]), 'gif_overlay'],
    ['a layer the rasteriser cannot draw', () => doc([mediaLayer(), { ...textLayer('vote_1'), type: 'vote' } as CreatorLayer]), 'overlay_unsupported'],
    ['a keyframed overlay', () => doc([mediaLayer(), keyframed(textLayer('text_1'))]), 'overlay_animated'],
    ['a pinned overlay', () => doc([mediaLayer(), { ...textLayer('text_1'), pin: { layerId: 'media_1', anchor: { x: 0.5, y: 0.5 } } } as CreatorLayer]), 'overlay_animated'],
    ['a keyframed clip', () => doc([keyframed(mediaLayer())]), 'overlay_animated'],
  ] as const)('refuses %s by name, not as a null', (_label, build, cause) => {
    decline(build(), cause);
  });

  it('a refusal never reaches the request builder either', async () => {
    const result = await buildSingleClipVideoRequest(doc([mediaLayer({ filterId: 'mono' })]), 'page_1', OUTPUT, 's');
    expect(result).toEqual({ ok: false, cause: 'video_edit_unsupported' });
  });
});

describe('buildSingleClipVideoRequest — the request the pipeline runs', () => {
  beforeEach(() => {
    jsExportImageMock.mockReset();
    jsExportImageMock.mockResolvedValue({ uri: 'file:///cache/overlay.png' });
  });

  it('maps a bare video clip with no overlays', async () => {
    const built = await buildSingleClipVideoRequest(doc([mediaLayer()]), 'page_1', OUTPUT, 's1');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request.sourceUri).toBe('file:///cache/clip.mp4');
    expect(built.request.overlays).toBeUndefined();
    expect(built.request.outputWidth).toBe(1080);
    expect(built.request.outputHeight).toBe(1920);
    expect(built.request.sessionId).toBe('s1');
  });

  it('forwards trim/speed/reverse/freeze edits', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer({
        trimStartMs: 1000, trimEndMs: 5000, speed: 2,
        reversed: true, freezeFrameMs: 500, freezeDurationMs: 800,
      })]),
      'page_1', OUTPUT, 's2');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request).toMatchObject({
      trimStartMs: 1000, trimEndMs: 5000, speed: 2,
      reversed: true, freezeFrameMs: 500, freezeDurationMs: 800,
    });
  });

  it('rasterises overlay layers to a full-frame sticker PNG', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), textLayer()]), 'page_1', OUTPUT, 's3');
    expect(jsExportImageMock).toHaveBeenCalledOnce();
    // The overlay document must strip the media layer + background.
    const overlayDoc = JSON.parse(jsExportImageMock.mock.calls[0]![0] as string);
    expect(overlayDoc.pages[0].layers).toHaveLength(1);
    expect(overlayDoc.pages[0].layers[0].type).toBe('text');
    expect(overlayDoc.canvas.background.value).toBe('transparent');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request.overlays).toHaveLength(1);
    expect(built.request.overlays![0]).toMatchObject({
      kind: 'sticker', x: 0, y: 0, width: 1, height: 1,
      stickerImageUri: 'file:///cache/overlay.png',
    });
  });

  it('names a failed overlay rasterisation instead of returning nothing', async () => {
    jsExportImageMock.mockResolvedValue(null);
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), textLayer()]), 'page_1', OUTPUT, 's4');
    expect(built).toEqual({ ok: false, cause: 'overlay_render_failed' });
  });

  it('mutes audio when volume is 0', async () => {
    const built = await buildSingleClipVideoRequest(doc([mediaLayer({ volume: 0 })]), 'page_1', OUTPUT, 's5');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.request.muteAudio).toBe(true);
  });

  it('never renders an overlay stack it has already refused', async () => {
    const rejected = doc([mediaLayer(), { ...textLayer('vote_1'), type: 'vote' } as CreatorLayer]);
    const built = await buildSingleClipVideoRequest(rejected, 'page_1', OUTPUT, 's6');
    expect(built).toEqual({ ok: false, cause: 'overlay_unsupported' });
    expect(jsExportImageMock).not.toHaveBeenCalled();
  });
});

/**
 * Timed overlays — a layer's `timeRange` becomes a native visible window
 * on the output timeline. The clip's default duration in these fixtures
 * is 5000ms (no trim, no explicit videoDurationMs), so a window past
 * 5000 clamp-empties and the layer drops; {0, 5000} is the whole clip
 * and stays untimed.
 */
describe('buildSingleClipVideoRequest — timed overlay windows', () => {
  beforeEach(() => {
    jsExportImageMock.mockReset();
    jsExportImageMock.mockResolvedValue({ uri: 'file:///cache/overlay.png' });
  });

  it('splits overlays into contiguous runs of identical window, preserving z-order', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), textLayer('a'), timed('b', 1000, 3000), textLayer('c')]),
      'page_1', OUTPUT, 's7');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(jsExportImageMock).toHaveBeenCalledTimes(3);
    expect(rasterisedRunIds()).toEqual([['a'], ['b'], ['c']]);
    const overlays = built.request.overlays!;
    expect(overlays.map((o) => o.id)).toEqual([
      'media_1-overlays-0', 'media_1-overlays-1', 'media_1-overlays-2',
    ]);
    expect(overlays[0]).not.toHaveProperty('startMs');
    expect(overlays[0]).not.toHaveProperty('endMs');
    expect(overlays[1]).toMatchObject({ startMs: 1000, endMs: 3000 });
    expect(overlays[2]).not.toHaveProperty('startMs');
  });

  it('rasterises adjacent layers sharing one window as a single run', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), timed('a', 1000, 3000), timed('b', 1000, 3000)]),
      'page_1', OUTPUT, 's8');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(jsExportImageMock).toHaveBeenCalledOnce();
    expect(rasterisedRunIds()).toEqual([['a', 'b']]);
    expect(built.request.overlays).toHaveLength(1);
    expect(built.request.overlays![0]).toMatchObject({
      id: 'media_1-overlays-0', startMs: 1000, endMs: 3000,
    });
  });

  it('keeps a window covering the whole clip untimed — same shape as before', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), timed('a', 0, 5000)]),
      'page_1', OUTPUT, 's9');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(jsExportImageMock).toHaveBeenCalledOnce();
    const overlay = built.request.overlays![0]!;
    expect(overlay.id).toBe('media_1-overlays-0');
    expect(overlay).not.toHaveProperty('startMs');
    expect(overlay).not.toHaveProperty('endMs');
  });

  it('drops a layer whose window never intersects the clip', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), timed('late', 6000, 9000), textLayer('visible')]),
      'page_1', OUTPUT, 's10');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(rasterisedRunIds()).toEqual([['visible']]);
    expect(built.request.overlays).toHaveLength(1);
  });

  it('puts the window on the native text overlay when Skia is unavailable', async () => {
    // Both the plan and the build consult isJsExportAvailable, so the
    // unavailability must persist across calls, not just the first one.
    vi.mocked(isJsExportAvailable).mockReturnValue(false);
    try {
      const built = await buildSingleClipVideoRequest(
        doc([mediaLayer(), timed('text_1', 1000, 3000)]),
        'page_1', OUTPUT, 's11');
      expect(jsExportImageMock).not.toHaveBeenCalled();
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      expect(built.request.overlays![0]).toMatchObject({
        kind: 'text', startMs: 1000, endMs: 3000,
      });
    } finally {
      vi.mocked(isJsExportAvailable).mockReturnValue(true);
    }
  });
});

/**
 * Treated text on the flat overlay path — `textTreatment` is a silhouette
 * stack, and the overlay record already carries everything a stack member
 * needs (a run of glyphs, a colour, a position, an alpha). The request
 * therefore expands a treated layer into one text overlay per copy beneath
 * the fill rather than refusing it — the same back-to-front order the
 * canvas underlay, the Skia raster and the server renderer paint. A copy's
 * gaussian blur is the one attribute the flat run cannot carry and is the
 * documented degrade; the layer itself always renders.
 */
describe('buildSingleClipVideoRequest — treated text without Skia', () => {
  beforeEach(() => {
    jsExportImageMock.mockReset();
    jsExportImageMock.mockResolvedValue({ uri: 'file:///cache/overlay.png' });
  });

  function treated(treatment: string, extra: Record<string, unknown> = {}): CreatorLayer {
    return {
      ...textLayer('text_1'),
      payload: { ...textLayer().payload, textTreatment: treatment, ...extra },
    } as CreatorLayer;
  }

  function withoutSkia<T>(fn: () => T): T {
    vi.mocked(isJsExportAvailable).mockReturnValue(false);
    try {
      return fn();
    } finally {
      vi.mocked(isJsExportAvailable).mockReturnValue(true);
    }
  }

  it('plans a treated text layer instead of refusing it', () => {
    withoutSkia(() => {
      const plan = planSingleClipVideo(doc([mediaLayer(), treated('offset')]), 'page_1');
      expect(plan.ok).toBe(true);
    });
  });

  it('accepts a treated layer on the rasterised path too', () => {
    const plan = planSingleClipVideo(doc([mediaLayer(), treated('extrude')]), 'page_1');
    expect(plan.ok).toBe(true);
  });

  it('expands the treatment into copy overlays beneath the fill run', async () => {
    await withoutSkia(async () => {
      const built = await buildSingleClipVideoRequest(
        doc([mediaLayer(), treated('offset')]), 'page_1', OUTPUT, 's20');
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const ovs = built.request.overlays! as VideoTextOverlay[];
      // 'offset' = an 8-copy dilation ring plus a centre copy beneath the
      // fill run — nine flat overlays, the fill last in painter's order.
      expect(ovs).toHaveLength(10);
      const fill = ovs[9]!;
      expect(fill).toMatchObject({ id: 'text_1', kind: 'text', textColor: '#ffffff' });
      for (const copy of ovs.slice(0, 9)) {
        expect(copy).toMatchObject({ kind: 'text', text: 'Hello', textColor: '#000000' });
        expect(copy.fontSize).toBe(fill.fontSize);
        // The offset copies share the fill's box, moved by their own dx/dy.
        expect(copy.width).toBe(fill.width);
        expect(copy.height).toBe(fill.height);
      }
      // A white fill's 'offset' edge is near-black — the copies are the
      // silhouette the flat overlay path used to refuse outright.
      const moved = ovs.slice(0, 9).some((c) => c.x !== fill.x || c.y !== fill.y);
      expect(moved).toBe(true);
    });
  });

  it('places copies at the evaluator offsets in output-frame space and carries the window', async () => {
    await withoutSkia(async () => {
      const layer = { ...treated('chromatic'), timeRange: { startMs: 1000, endMs: 3000 } } as CreatorLayer;
      const built = await buildSingleClipVideoRequest(
        doc([mediaLayer(), layer]), 'page_1', OUTPUT, 's21');
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const ovs = built.request.overlays! as VideoTextOverlay[];
      // 'chromatic' = one complementary-hue copy plus the fill.
      expect(ovs).toHaveLength(2);
      const [copy, fill] = ovs as [typeof ovs[number], typeof ovs[number]];
      const [expected] = treatmentCopies(
        'chromatic',
        { space: 'srgb', r: 1, g: 1, b: 1, a: 1 },
        fill.fontSize,
      );
      expect(copy.x).toBeCloseTo(fill.x + expected!.dx / OUTPUT.width, 6);
      expect(copy.y).toBeCloseTo(fill.y + expected!.dy / OUTPUT.height, 6);
      expect(copy).toMatchObject({ kind: 'text', startMs: 1000, endMs: 3000 });
      expect(fill).toMatchObject({ startMs: 1000, endMs: 3000 });
    });
  });

  it('still refuses a treated layer the flat path cannot draw (underline)', () => {
    withoutSkia(() => {
      decline(doc([mediaLayer(), treated('offset', { underline: true })]), 'overlay_unsupported');
    });
  });

  it('draws an animated text layer at its rest state, like every other path', () => {
    withoutSkia(() => {
      const animated = {
        ...textLayer(),
        payload: { ...textLayer().payload, textAnimation: 'wave' },
      } as CreatorLayer;
      const plan = planSingleClipVideo(doc([mediaLayer(), animated]), 'page_1');
      expect(plan.ok).toBe(true);
    });
  });
});
