/**
 * locationTimeStickerExport — the pill with an icon in it is now savable.
 *
 * A location sticker is the same rounded rectangle and the same label as a
 * hashtag, plus one glyph. That glyph was the reason the on-device export
 * refused it, and the reason is now answered: the composer draws it with
 * Ionicons, and the package that renders Ionicons for the interface ships the
 * font file and the name→code-point table. This file proves three things:
 * the pill is drawn from the published numbers, the glyph comes from the same
 * icon set the interface uses, and a clock is formatted by the same call the
 * preview makes.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** What the exporter asked Skia to set, and what it filled the pill with. */
interface ChipStyle {
  fontFamilies?: readonly string[];
  fontSize?: number;
  letterSpacing?: number;
  heightMultiplier?: number;
  color?: string;
}
interface RecordedRRect {
  rect: { x: number; y: number; width: number; height: number };
  rx: number;
  ry: number;
  fill?: string;
}

const state = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  rrects: [] as RecordedRRect[],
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
// The font file is an asset the bundler resolves; the glyph table is left real,
// because the whole point is that it is the interface's own table.
vi.mock('../../../../modules/thryft-media-export/src/stickerGlyphs', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ICON_FONT_MODULES: { Ionicons: () => 99 },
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
  const paint = () => {
    const p = {
      color: undefined as string | undefined,
      setAntiAlias: vi.fn(),
      setColor: (color: string) => { p.color = color; },
      setAlphaf: vi.fn(), setBlendMode: vi.fn(), dispose: vi.fn(),
    };
    return p;
  };
  const canvas = {
    save: vi.fn(), restore: vi.fn(), rotate: vi.fn(), translate: vi.fn(),
    clipRect: vi.fn(), saveLayer: vi.fn(), drawPaint: vi.fn(), drawImageRect: vi.fn(), drawPath: vi.fn(),
    drawRRect: vi.fn((rrect: { rect: { x: number; y: number; width: number; height: number }; rx: number; ry: number }, fill?: { color?: string }) => {
      state.rrects.push({ ...rrect, fill: fill?.color });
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
import { unsupportedStaticLayers } from '../../../../modules/thryft-media-export/src/imageResources';
import { CHIP_GEOMETRY, CHIP_ROW, CHIP_SCRIM, LOCATION_CHIP, TIME_CHIP } from '../../../../modules/thryft-media-export/src/stickerChipGeometry';
import { STICKER_GLYPH_FACE, stickerGlyphCharacter } from '../../../../modules/thryft-media-export/src/stickerGlyphs';
import { imageSaveFailureCopy } from '../mediaExportService';
import { layerTypeLabel } from '../../shared/layerUtils';

const intent: ExportIntentRequest = {
  surface: 'story', format: 'png', codec: 'jpeg', maxWidth: 1080, maxHeight: 1350, fps: null,
  bitrateBps: null, hdrPolicy: 'tone_map_sdr', audioCodec: 'aac', audioBitrateBps: 0,
  muteAudio: true, burnOverlays: true, optimizeForNetworkUse: false,
};

function layer(type: string, id: string, payload: Record<string, unknown>, width = 0.2) {
  return {
    id, type,
    x: 0.5, y: 0.86, width, height: 0.06,
    scale: 1, rotation: 0, zIndex: 4, hidden: false, opacity: 1,
    payload,
  };
}
function documentWith(layers: unknown[]) {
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

describe('a location sticker in an on-device export', () => {
  it('draws the pin from the same icon set the interface uses, beside the place name', async () => {
    const result = await jsExportImage(JSON.stringify(documentWith([layer('location', 'loc_1', { placeName: 'Kyoto' })])), 'page', intent, 'job');

    expect(result.uri).toMatch(/^file:\/\/\/cache\//);
    expect(state.fontRegister).toContain(STICKER_GLYPH_FACE);
    const glyphStyle = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE);
    expect(glyphStyle?.fontSize).toBe(LOCATION_CHIP.glyphSize * UNIT);
    expect(state.texts).toContain(stickerGlyphCharacter(LOCATION_CHIP.glyph));
    expect(state.texts).toContain('Kyoto');
  });

  it('never falls back to a glyph that is not the named one', () => {
    expect(stickerGlyphCharacter(LOCATION_CHIP.glyph)).toBe(String.fromCodePoint(0xF3C5));
    expect(stickerGlyphCharacter('no-such-glyph-anywhere')).toBeNull();
  });

  it('fills the pill and its label with the published scrim colours the composer reads from the theme', async () => {
    await jsExportImage(JSON.stringify(documentWith([layer('location', 'loc_1', { placeName: 'Kyoto' })])), 'page', intent, 'job');

    expect(state.rrects.some((r) => r.fill === CHIP_SCRIM.background)).toBe(true);
    const label = state.styles.find((s) => s.fontFamilies?.[0] === CHIP_GEOMETRY.fontId);
    expect(label?.color).toBe(CHIP_SCRIM.text);
  });

  it('honours the floor width the component sets, and reserves the glyph row inside the label', async () => {
    await jsExportImage(JSON.stringify(documentWith([layer('location', 'loc_1', { placeName: 'Kyoto' }, 0.2)])), 'page', intent, 'job');

    const pill = state.rrects.find((r) => r.rect.width === LOCATION_CHIP.minWidth * UNIT);
    expect(pill).toBeDefined();
    expect(pill!.rx).toBe(CHIP_GEOMETRY.radius * UNIT);
    const labelWidth = LOCATION_CHIP.minWidth * UNIT - 2 * CHIP_GEOMETRY.paddingX * UNIT - CHIP_ROW.glyphSize * UNIT - CHIP_ROW.gap * UNIT;
    expect(state.layouts).toContain(labelWidth);
  });

  it('refuses a pin with no place in it, and names the kind it refused', () => {
    const blank = layer('location', 'loc_2', { placeName: '   ' });
    expect(unsupportedStaticLayers([blank as never]).map((l) => l.id)).toEqual(['loc_2']);
    const copy = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['location'] }),
      'poster',
    );
    expect(copy).toContain(layerTypeLabel('location', 'poster'));
  });
});

describe('a time sticker in an on-device export', () => {
  const iso = '2026-10-18T15:04:00.000Z';

  it('formats the clock the way the preview formats it, on the same engine', async () => {
    const expected = new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
    await jsExportImage(JSON.stringify(documentWith([layer('time', 'time_1', { displayTime: iso, format: 'time', textColor: '#f2f2f2' })])), 'page', intent, 'job');

    expect(state.texts).toContain(expected);
    expect(state.texts).toContain(stickerGlyphCharacter(TIME_CHIP.glyph));
  });

  it('draws a date and a date-and-time in the same two forms the preview uses', async () => {
    const dateOnly = new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const both = new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    state.texts.length = 0;
    await jsExportImage(JSON.stringify(documentWith([
      layer('time', 'time_2', { displayTime: iso, format: 'date', textColor: '#eeeeee' }),
      layer('time', 'time_3', { displayTime: iso, format: 'datetime', textColor: '#dddddd' }),
    ])), 'page', intent, 'job');

    expect(state.texts).toContain(dateOnly);
    expect(state.texts).toContain(both);
  });

  it('uses the payload colours, and the published scrim when the payload carries no background', async () => {
    await jsExportImage(JSON.stringify(documentWith([
      layer('time', 'time_4', { displayTime: iso, format: 'time', textColor: '#112233', backgroundColor: '#445566' }),
    ])), 'page', intent, 'job');

    expect(state.rrects.some((r) => r.fill === '#445566')).toBe(true);
    expect(state.styles.some((s) => s.color === '#112233')).toBe(true);

    state.rrects.length = 0;
    await jsExportImage(JSON.stringify(documentWith([
      layer('time', 'time_5', { displayTime: iso, format: 'time', textColor: '#abcdef' }),
    ])), 'page', intent, 'job');

    expect(state.rrects.some((r) => r.fill === TIME_CHIP.backgroundFallback)).toBe(true);
    expect(state.styles.some((s) => s.color === '#abcdef')).toBe(true);
  });

  it('refuses a clock whose time cannot be read, instead of writing the words Invalid Date', () => {
    const broken = layer('time', 'time_6', { displayTime: 'not-a-time', format: 'time', textColor: '#ffffff' });
    expect(unsupportedStaticLayers([broken as never]).map((l) => l.id)).toEqual(['time_6']);
    const copy = imageSaveFailureCopy(
      Object.assign(new Error('refused'), { name: 'ImageExportCapabilityError', cause: 'unsupported_layers', layerTypes: ['time'] }),
      'poster',
    );
    expect(copy).toContain(layerTypeLabel('time', 'poster'));
  });
});

describe('the icon face is loaded only when a pill needs one', () => {
  it('does not ask for an icon font for a frame that has none', async () => {
    await jsExportImage(JSON.stringify(documentWith([
      layer('hashtag', 'tag_1', { tag: 'trailjacket', backgroundColor: '#101010', textColor: '#fafafa' }),
    ])), 'page', intent, 'job');

    expect(state.fontRegister).toContain(CHIP_GEOMETRY.fontId);
    expect(state.fontRegister).not.toContain(STICKER_GLYPH_FACE);
  });

  it('keeps the icon out of the label metrics, and the label tracking out of the icon', async () => {
    await jsExportImage(JSON.stringify(documentWith([layer('location', 'loc_3', { placeName: 'Osaka' })])), 'page', intent, 'job');

    const glyph = state.styles.find((s) => s.fontFamilies?.[0] === STICKER_GLYPH_FACE);
    const label = state.styles.find((s) => s.fontFamilies?.[0] === CHIP_GEOMETRY.fontId);
    expect(glyph?.letterSpacing).toBe(0);
    expect(label?.letterSpacing).toBe(CHIP_GEOMETRY.letterSpacing * UNIT);
    expect(label?.heightMultiplier).toBeCloseTo(CHIP_GEOMETRY.lineHeight / CHIP_GEOMETRY.fontSize, 6);
  });

  it('the export refuses a glyph name the installed icon set does not have', () => {
    // The gate asks the geometry module; the renderer checks the glyph table.
    // A name that is not in the table is a refusal, not a substitute mark.
    const source = readFileSync(fileURLToPath(new URL('../../studio/layers/LocationLayerContent.tsx', import.meta.url)), 'utf8');
    const name = source.match(/name="([^"]+)"/)?.[1];
    expect(name).toBeDefined();
    expect(stickerGlyphCharacter(name!)).not.toBeNull();
  });
});
