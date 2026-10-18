/**
 * textExportParity — the contract that an exported frame draws the text the
 * editor composed.
 *
 * Four renderers read one document here: the preview (`TextLayerContent`,
 * which composes at the on-screen canvas and multiplies the result by
 * `layer.scale` through the container transform because `layerScalesContent`
 * says a text layer's content scales with the layer), the backend renderer
 * (`creatorTextRenderer`, which passes `layer.scale` into the resolver), the
 * Skia exporter (`textRenderer`) and the on-device video overlay
 * (`videoExportAdapter`). They agree only if they all reach the resolver the
 * same way, so this file tests the agreement rather than the pixels — pixels
 * need a device, and there is no device in this environment.
 *
 * `jsExportAvailable` is mocked false on purpose: the non-Skia branch is the
 * path where the overlay record is assembled by hand, and it is the path that
 * had its own private idea of how big text should be.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../../modules/thryft-media-export/src', () => ({
  isJsExportAvailable: vi.fn(() => false),
  jsExportImage: vi.fn(async () => ({ uri: 'file:///unused.png' })),
}));

import {
  buildSingleClipVideoRequest,
  planSingleClipVideo,
} from '../videoExportAdapter';
import {
  resolveTextTypography,
  textStyleDefinition,
  TEXT_REFERENCE_WIDTH,
  type TextTypographyPayload,
} from '../../../../modules/thryft-media-export/src/textTypography';
import type { CreatorDocument, CreatorLayer } from '../../core/projectStore/composition';
import type { VideoTextOverlay } from '../../../../modules/thryft-video-export/src';

/** `VideoOverlay` is a union whose `kind` is the same union type on both
 * members, so it cannot be narrowed by comparison; ask for the member that
 * carries a size instead. */
function textOverlay(layers: readonly unknown[] | undefined): VideoTextOverlay | undefined {
  return (layers as readonly VideoTextOverlay[] | undefined)?.find((overlay) => overlay.kind === 'text');
}

const OUTPUT = { width: 1080, height: 1920 };

function mediaLayer(): CreatorLayer {
  return {
    id: 'media_1', type: 'media',
    x: 0.5, y: 0.5, width: 1, height: 1,
    scale: 1, rotation: 0, zIndex: 0, locked: false, hidden: false, opacity: 1,
    payload: { mediaUri: 'file:///cache/clip.mp4', mediaType: 'video', contentFit: 'cover', opacity: 1 },
  } as unknown as CreatorLayer;
}

/** A historical text layer: no frozen face, no authoring width. */
function legacyTextLayer(overrides: Record<string, unknown> = {}): CreatorLayer {
  return {
    id: 'text_legacy', type: 'text',
    x: 0.5, y: 0.2, width: 0.8, height: 0.1,
    scale: 1, rotation: 0, zIndex: 10, locked: false, hidden: false, opacity: 1,
    payload: { text: 'Hello', textColor: '#ffffff', alignment: 'center', opacity: 1, textStyle: 'poster' },
    ...overrides,
  } as unknown as CreatorLayer;
}

function doc(layers: CreatorLayer[]): CreatorDocument {
  return {
    id: 'doc_1', type: 'poster', version: 1,
    canvas: { aspectRatio: 9 / 16, background: { type: 'color', value: 'transparent' } },
    pages: [{ id: 'page_1', layers }],
    metadata: { caption: '', title: '', visibility: 'public', allowReplies: true, allowReactions: true, expiresInHours: 24, allowRemix: false },
    updatedAt: new Date().toISOString(),
  } as unknown as CreatorDocument;
}

describe('the resolver is the only source of a text size', () => {
  const payload: TextTypographyPayload = { textStyle: 'poster' };

  it('is proportional to the canvas it is drawn into', () => {
    const authored = { ...payload, fontReferenceWidth: 720, fontSize: 24 };
    for (const width of [360, 720, 1080, 1440]) {
      expect(resolveTextTypography(authored, width).fontSize / width)
        .toBeCloseTo(resolveTextTypography(authored, TEXT_REFERENCE_WIDTH).fontSize / TEXT_REFERENCE_WIDTH, 9);
    }
  });

  it('applies the layer scale exactly as the preview multiplies it', () => {
    // The preview reaches this value by composing at the reference size and
    // multiplying the container transform by `layer.scale`. The renderers
    // must reach the same number through the resolver's third argument.
    for (const scale of [1, 1.6, 2.5]) {
      expect(resolveTextTypography(payload, OUTPUT.width, scale).fontSize)
        .toBeCloseTo(resolveTextTypography(payload, OUTPUT.width).fontSize * scale, 9);
    }
  });
});

describe('the on-device video overlay burns in that same size', () => {
  it('sizes a legacy layer from the published style, not from its box', async () => {
    const built = await buildSingleClipVideoRequest(doc([mediaLayer(), legacyTextLayer()]), 'page_1', OUTPUT, 'p1');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const overlay = textOverlay(built.request.overlays);
    expect(overlay?.kind).toBe('text');
    if (!overlay) return;
    // The published `poster` face is 22pt on the 360-point authoring
    // reference; a 1080-wide frame is 3x that reference.
    const expected = textStyleDefinition('poster').size * (OUTPUT.width / TEXT_REFERENCE_WIDTH);
    expect(overlay.fontSize).toBeCloseTo(expected, 6);
    expect(overlay.fontSize).toBeCloseTo(
      resolveTextTypography(legacyTextLayer().payload as TextTypographyPayload, OUTPUT.width, 1).fontSize, 6);
  });

  it('carries the layer scale that the canvas applies to the text', async () => {
    const scaled = legacyTextLayer({ scale: 1.5 });
    const built = await buildSingleClipVideoRequest(doc([mediaLayer(), scaled]), 'page_1', OUTPUT, 'p2');
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const overlay = textOverlay(built.request.overlays);
    expect(overlay?.kind).toBe('text');
    if (!overlay) return;
    expect(overlay.fontSize).toBeCloseTo(
      textStyleDefinition('poster').size * (OUTPUT.width / TEXT_REFERENCE_WIDTH) * 1.5, 6);
    // The box follows the same rule the rest of the pipeline uses, and the
    // centre-stored layer is converted to the top-left origin the overlay
    // contract asks for.
    expect(overlay.width).toBeCloseTo(0.8 * 1.5, 9);
    expect(overlay.x).toBeCloseTo(0.5 - (0.8 * 1.5) / 2, 9);
  });

  it('refuses an authored face instead of drawing it in the system face', async () => {
    const authored = legacyTextLayer({
      payload: {
        text: 'Hello', alignment: 'center', opacity: 1, textStyle: 'poster',
        fontReferenceWidth: 720, fontFamilyId: 'BebasNeue_400Regular', fontSize: 24,
        lineHeight: 1.1, letterSpacing: -0.5,
      },
    });
    const built = await buildSingleClipVideoRequest(doc([mediaLayer(), authored]), 'page_1', OUTPUT, 'p3');
    expect(built).toEqual({ ok: false, cause: 'overlay_unsupported' });
  });
});

describe('a text layer nothing can draw is refused before the work starts', () => {
  it('names the cause for a style id no renderer knows', async () => {
    const broken = legacyTextLayer({ payload: { text: 'x', alignment: 'center', opacity: 1, textStyle: 'shattered' } });
    expect(planSingleClipVideo(doc([mediaLayer(), broken]), 'page_1'))
      .toEqual({ ok: false, cause: 'overlay_unsupported' });
    await expect(buildSingleClipVideoRequest(doc([mediaLayer(), broken]), 'page_1', OUTPUT, 'p4'))
      .resolves.toEqual({ ok: false, cause: 'overlay_unsupported' });
  });

  it('names the cause for an authoring width outside the supported range', async () => {
    const broken = legacyTextLayer({
      payload: { text: 'x', alignment: 'center', opacity: 1, textStyle: 'poster', fontReferenceWidth: 64, fontSize: 24 },
    });
    await expect(buildSingleClipVideoRequest(doc([mediaLayer(), broken]), 'page_1', OUTPUT, 'p5'))
      .resolves.toEqual({ ok: false, cause: 'overlay_unsupported' });
  });

  it('still accepts a document whose text resolves normally', () => {
    expect(planSingleClipVideo(doc([mediaLayer(), legacyTextLayer()]), 'page_1').ok).toBe(true);
  });
});

/**
 * With Skia mocked unavailable — the configuration where the overlay record is
 * assembled by hand and the platform compositor does the drawing — only what
 * `VideoTextOverlay` can carry may be burned in. iOS fills a rectangle and
 * draws a string; Android rasterises a string onto a rectangle. Neither pads
 * or rounds a background, draws an outline or a shadow, or underlines. The
 * alternative to refusing them is a saved video whose caption lost the thing
 * the user added, which this file's whole subject is against.
 */
describe('only what the platform compositor can draw is burned in', () => {
  const cases: Array<[string, Record<string, unknown>]> = [
    ['a background box', { background: { color: { r: 0.42, g: 0.196, b: 0.27, a: 1 }, radius: 4, paddingX: 8, paddingY: 4 } }],
    ['the legacy background field', { backgroundColor: '#6B3245' }],
    ['an outline', { stroke: { color: { r: 0, g: 0, b: 0, a: 1 }, width: 2 } }],
    ['a shadow', { shadow: { color: { r: 0, g: 0, b: 0, a: 0.6 }, blur: 4, offsetX: 0, offsetY: 2 } }],
    ['an underline', { underline: true }],
    ['a frozen face', { fontReferenceWidth: 720, fontFamilyId: 'BebasNeue_400Regular', fontSize: 24 }],
  ];
  for (const [label, additions] of cases) {
    it(`refuses a caption carrying ${label} rather than saving one without it`, async () => {
      const layer = legacyTextLayer({
        payload: { text: 'Hello', alignment: 'center', opacity: 1, textStyle: 'poster', ...additions },
      });
      expect(planSingleClipVideo(doc([mediaLayer(), layer]), 'page_1'))
        .toEqual({ ok: false, cause: 'overlay_unsupported' });
      await expect(buildSingleClipVideoRequest(doc([mediaLayer(), layer]), 'page_1', OUTPUT, 'n1'))
        .resolves.toEqual({ ok: false, cause: 'overlay_unsupported' });
    });
  }

  it('colours the overlay from the document, the way every other renderer does', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), legacyTextLayer({
        payload: { text: 'Hello', alignment: 'center', opacity: 1, textStyle: 'poster',
          fill: { r: 0.42, g: 0.196, b: 0.27, a: 0.5 } },
      })]), 'page_1', OUTPUT, 'n2');
    if (!built.ok) throw new Error(`expected an accepted request, got ${built.cause}`);
    const overlay = textOverlay(built.request.overlays);
    expect(overlay).toBeDefined();
    // The canonical `fill` beats the default white, as it does in the preview
    // (`payload.fill ? toRgbaString(payload.fill) : payload.textColor`), the
    // Skia exporter and the server renderer. Before this the overlay read
    // `p.textColor ?? '#ffffff'` only, so a caption whose colour lives in the
    // field the editor writes came back white.
    expect(overlay!.textColor).toMatch(/^#[0-9a-f]{6}$/);
    const channels = [1, 3, 5].map((i) => parseInt(overlay!.textColor.slice(i, i + 2), 16) / 255);
    expect(channels[0]).toBeCloseTo(0.42, 2);
    expect(channels[1]).toBeCloseTo(0.196, 2);
    expect(channels[2]).toBeCloseTo(0.27, 2);
    // Its alpha goes to the opacity both compositors apply — `setAlpha` on
    // iOS, `setAlphaScale` on Android — rather than into an eight-digit hex
    // neither platform parser is known to accept.
    expect(overlay!.opacity).toBeCloseTo(0.5, 9);
  });

  it('a legacy colour string still reaches the overlay as a colour', async () => {
    const built = await buildSingleClipVideoRequest(doc([mediaLayer(), legacyTextLayer()]), 'page_1', OUTPUT, 'n3');
    if (!built.ok) throw new Error('a plain legacy caption must still burn in');
    expect(textOverlay(built.request.overlays)?.textColor).toBe('#ffffff');
    expect(textOverlay(built.request.overlays)?.opacity).toBeCloseTo(1, 9);
  });

  it('falls back to white when nothing can parse the colour, as both compositors do', async () => {
    const built = await buildSingleClipVideoRequest(
      doc([mediaLayer(), legacyTextLayer({
        payload: { text: 'Hello', alignment: 'center', opacity: 1, textStyle: 'poster', textColor: 'not-a-colour' },
      })]), 'page_1', OUTPUT, 'n4');
    if (!built.ok) throw new Error('expected acceptance');
    expect(textOverlay(built.request.overlays)?.textColor).toBe('#ffffff');
    expect(textOverlay(built.request.overlays)?.opacity).toBeCloseTo(1, 9);
  });
});
