/**
 * hashtagStickerExport — a hashtag sticker is now an object the app can save.
 *
 * Until this file existed, `imageResources.ts` refused every poster sticker, so
 * a frame carrying a hashtag could be published (the server draws it) and could
 * not be saved to the camera roll. A hashtag is a rounded rectangle and one
 * line of text, which the on-device renderer already knows how to draw; the
 * refusal was a table entry, not a limit.
 *
 * These tests run the real Skia exporter against a stubbed Skia, so what they
 * assert are the numbers the exporter asked Skia for — the corner radius, the
 * label, the width the label was laid out to — because a picture of the result
 * needs a device and there is no device here.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

/** What the exporter asked Skia to set the label in. */
interface ChipStyle {
  fontFamilies?: readonly string[];
  fontSize?: number;
  letterSpacing?: number;
  heightMultiplier?: number;
  color?: string;
}

const state = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  rrects: [] as Array<{ rect: { x: number; y: number; width: number; height: number }; rx: number; ry: number }>,
  texts: [] as string[],
  styles: [] as ChipStyle[],
  layouts: [] as number[],
  fontRegister: [] as string[],
  decode: vi.fn(),
}));

vi.mock('react-native', () => ({ Image: { resolveAssetSource: (id: number) => ({ uri: `font://${id}` }) } }));
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => ({
  TEXT_FONT_MODULES: { Inter_500Medium: () => 11, Inter_400Regular: () => 10 },
}));
vi.mock('react-native-nitro-modules', () => ({ getHybridObjectConstructor: () => { throw new Error('Not linked'); } }));
vi.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache' } },
  File: class {
    uri: string;
    constructor(directory: { uri: string }, filename: string) { this.uri = `${directory.uri}/${filename}`; }
    create() { state.files.set(this.uri, new Uint8Array()); }
    write(bytes: Uint8Array) { state.files.set(this.uri, bytes); }
    get exists() { return state.files.has(this.uri); }
    get size() { return state.files.get(this.uri)?.length ?? 0; }
    delete() { state.files.delete(this.uri); }
  },
}));
vi.mock('@shopify/react-native-skia', () => {
  const paint = () => ({
    setAntiAlias: vi.fn(), setColor: vi.fn(), setAlphaf: vi.fn(), setBlendMode: vi.fn(), dispose: vi.fn(),
  });
  const canvas = {
    save: vi.fn(), restore: vi.fn(), rotate: vi.fn(), translate: vi.fn(),
    clipRect: vi.fn(), saveLayer: vi.fn(), drawPaint: vi.fn(), drawImageRect: vi.fn(), drawPath: vi.fn(),
    drawRRect: vi.fn((rrect: { rect: { x: number; y: number; width: number; height: number }; rx: number; ry: number }) => {
      state.rrects.push(rrect);
    }),
  };
  return {
    BlendMode: { Src: 'src', SrcOver: 'srcOver', DstIn: 'dstIn', DstOut: 'dstOut', Plus: 'plus', Multiply: 'multiply' },
    ClipOp: { Intersect: 'intersect' }, ImageFormat: { PNG: 'png' }, PaintStyle: { Fill: 'fill', Stroke: 'stroke' },
    StrokeCap: {}, StrokeJoin: {},
    TextAlign: { Left: 'left', Center: 'center', Right: 'right', Justify: 'justify' },
    TextDecoration: { Underline: 'underline', NoDecoration: 'none' },
    Skia: {
      Paint: paint,
      Path: { Make: () => ({ moveTo: vi.fn(), lineTo: vi.fn(), cubicTo: vi.fn(), close: vi.fn(), dispose: vi.fn() }) },
      Color: (color: string) => color,
      Data: { fromURI: state.decode },
      Typeface: { MakeFreeTypeFaceFromData: (uri: string) => ({ uri, dispose: vi.fn() }) },
      TypefaceFontProvider: { Make: () => ({
        registerFont: (_face: unknown, id: string) => { state.fontRegister.push(id); },
        dispose: vi.fn(),
      }) },
      ParagraphBuilder: { Make: () => ({
        pushStyle: (style: ChipStyle) => { state.styles.push(style); },
        addText: (text: string) => { state.texts.push(text); },
        pop: vi.fn(), dispose: vi.fn(),
        build: () => ({
          layout: (width: number) => { state.layouts.push(width); },
          getHeight: () => 48,
          paint: vi.fn(), dispose: vi.fn(),
        }),
      }) },
      Surface: { MakeOffscreen: () => ({
        getCanvas: () => canvas, flush: vi.fn(), dispose: vi.fn(),
        makeImageSnapshot: () => ({ encodeToBytes: () => new Uint8Array([1, 2, 3]), dispose: vi.fn() }),
      }) },
    },
  };
});

import { jsExportImage, type ExportIntentRequest } from '../../../../modules/thryft-media-export/src';
import { canRenderStaticLayers, unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { HASHTAG_CHIP } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { exportDocumentImage, imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

const intent: ExportIntentRequest = {
  surface: 'story', format: 'png', codec: 'jpeg', maxWidth: 1080, maxHeight: 1350, fps: null,
  bitrateBps: null, hdrPolicy: 'tone_map_sdr', audioCodec: 'aac', audioBitrateBps: 0,
  muteAudio: true, burnOverlays: true, optimizeForNetworkUse: false,
};

function hashtagLayer(overrides: Record<string, unknown> = {}) {
  return {
    id: 'tag_1', type: 'hashtag',
    x: 0.5, y: 0.86, width: 0.3, height: 0.06,
    scale: 1, rotation: 0, zIndex: 4, hidden: false, opacity: 1,
    payload: { tag: 'trailjacket', backgroundColor: '#1f1f1f', textColor: '#f6f6f6', opacity: 1, ...overrides },
  };
}
function posterDocument(layers: unknown[]) {
  return {
    id: 'composition', type: 'poster',
    canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#ffffff' } },
    pages: [{ id: 'page', layers }],
  };
}

/** A 0.8 canvas at a 1080×1350 cap is 1080 wide, so one authored unit is 3 px. */
const UNIT = 1080 / 360;

beforeEach(() => {
  state.rrects.length = 0; state.texts.length = 0; state.styles.length = 0;
  state.layouts.length = 0; state.fontRegister.length = 0; state.files.clear();
});

describe('a hashtag sticker in an on-device export', () => {
  it('is drawn as a pill whose corner is the sticker radius and whose label is the tag with its mark', async () => {
    const result = await jsExportImage(JSON.stringify(posterDocument([hashtagLayer()])), 'page', intent, 'job');

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    const pill = state.rrects.find((r) => Math.abs(r.rect.width - 0.3 * 1080) < 0.001);
    expect(pill).toBeDefined();
    expect(pill!.rx).toBe(HASHTAG_CHIP.radius * UNIT);
    expect(pill!.ry).toBe(HASHTAG_CHIP.radius * UNIT);
    expect(state.texts).toContain('#trailjacket');
  });

  it('lays the label out inside the pill, not across it', async () => {
    await jsExportImage(JSON.stringify(posterDocument([hashtagLayer()])), 'page', intent, 'job');

    const pill = state.rrects.find((r) => Math.abs(r.rect.width - 0.3 * 1080) < 0.001)!;
    const laidOut = state.layouts.find((width) => Math.abs(width - (pill.rect.width - 2 * HASHTAG_CHIP.paddingX * UNIT)) < 0.001);
    expect(laidOut).toBeDefined();
  });

  it('sets the label in the medium face at the role size, in a face this module can actually load', async () => {
    await jsExportImage(JSON.stringify(posterDocument([hashtagLayer()])), 'page', intent, 'job');

    expect(state.fontRegister).toContain(HASHTAG_CHIP.fontId);
    const style = state.styles.find((s) => s.fontFamilies?.[0] === HASHTAG_CHIP.fontId);
    expect(style?.fontFamilies?.[0]).toBe(HASHTAG_CHIP.fontId);
    expect(style!.fontSize).toBe(HASHTAG_CHIP.fontSize * UNIT);
    expect(style!.letterSpacing).toBe(HASHTAG_CHIP.letterSpacing * UNIT);
    expect(style!.heightMultiplier).toBeCloseTo(HASHTAG_CHIP.lineHeight / HASHTAG_CHIP.fontSize, 6);
    expect(style!.color).toBe('#f6f6f6');
  });

  it('offers the export a surface can offer: the gate no longer refuses the sticker', () => {
    expect(unsupportedStaticLayers([hashtagLayer() as never])).toEqual([]);
    expect(canRenderStaticLayers([hashtagLayer() as never])).toBe(true);
  });

  it('refuses a pill with nothing written on it, and says which kind it refused', () => {
    const blank = hashtagLayer({ tag: '   ' });
    expect(unsupportedStaticLayers([blank as never]).map((layer) => layer.id)).toEqual(['tag_1']);
    const message = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['hashtag'] }),
      'poster',
    );
    expect(message).toContain(layerTypeLabel('hashtag', 'poster'));
    expect(message).not.toMatch(/\bhashtag\b/);
  });

  it('does not let an invisible blank sticker block the export', () => {
    const hiddenBlank = { ...hashtagLayer({ tag: '' }), hidden: true };
    expect(unsupportedStaticLayers([hiddenBlank as never])).toEqual([]);
  });

  it('still exports a frame that pairs the sticker with text', async () => {
    const caption = {
      id: 'text_1', type: 'text',
      x: 0.5, y: 0.3, width: 0.6, height: 0.1,
      scale: 1, rotation: 0, zIndex: 2, hidden: false, opacity: 1,
      payload: { text: 'Well kept', textStyle: 'clean', textColor: '#111111', opacity: 1 },
    };
    const result = await jsExportImage(JSON.stringify(posterDocument([caption, hashtagLayer()])), 'page', intent, 'job');
    expect(exportDocumentImage).toBeTypeOf('function');
    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.texts).toContain('#trailjacket');
    expect(state.texts).toContain('Well kept');
  });
});
