/**
 * skiaExportHarness — the stand-ins an on-device export test needs, once.
 *
 * `jsExportImage` reaches for Skia, an icon font, the app's font modules, the
 * Nitrogen bridge and the filesystem. Every test that exercises what the
 * exporter *draws* therefore has to stand all of those in, and each one asks
 * the same question: which rectangles, which strings, which faces, at which
 * sizes did the renderer ask for. Written per file that answer gets a private
 * copy of the same stand-in every time - the same duplication this campaign
 * keeps naming elsewhere. Here the stand-ins live once and each test keeps only
 * its own assertions.
 *
 * What the harness records:
 * - `state.rrects` - every rounded rectangle, with the colour its paint was
 *   given and whether that paint was told to fill or stroke it, so a pill's fill
 *   and a card's outline are checked rather than assumed.
 * - `state.circles` - every circle, for the same reason: a card's send ring is a
 *   control, and a control that is filled with its own background colour is not
 *   visible.
 * - `state.texts` - every string handed to a paragraph, in draw order.
 * - `state.styles` - every paragraph style, so a face, a size, a line box and a
 *   tracking value can be asserted at the requested output width.
 * - `state.layouts` - the width each paragraph was laid out to.
 * - `state.fontRegister` - which faces the renderer asked to register, so a test
 *   can prove an unnecessary face was not loaded.
 */
import { vi } from 'vitest';

export interface ChipStyle {
  fontFamilies?: readonly string[];
  fontSize?: number;
  letterSpacing?: number;
  heightMultiplier?: number;
  color?: string;
}

export interface RecordedRRect {
  rect: { x: number; y: number; width: number; height: number };
  rx: number;
  ry: number;
  fill?: string;
  /** What the paint was told to do with that colour: `fill` or `stroke`. */
  style?: string;
  strokeWidth?: number;
}

export interface RecordedCircle {
  cx: number;
  cy: number;
  r: number;
  fill?: string;
  style?: string;
  strokeWidth?: number;
}

/**
 * What the canvas was told to clip to. A card is allowed to be bigger than the box the author placed, so
 * the only way to see whether a renderer cuts the card it just grew is to keep the clip it issued and
 * compare it against the rectangle that card was drawn at.
 */
export interface RecordedClip {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ExportState {
  files: Map<string, Uint8Array>;
  rrects: RecordedRRect[];
  circles: RecordedCircle[];
  clips: RecordedClip[];
  texts: string[];
  styles: ChipStyle[];
  layouts: number[];
  paragraphStyles: Record<string, unknown>[];
  fontRegister: string[];
}

function newState(): ExportState {
  return {
    files: new Map(),
    rrects: [],
    circles: [],
    clips: [],
    texts: [],
    styles: [],
    layouts: [],
    paragraphStyles: [],
    fontRegister: [],
  };
}

/** A 0.8 canvas asked at a 1080-wide cap is 1080 x 1350, and the module scales
 * its authored geometry against a 360-wide canvas: one unit is 3 pixels. */
export const EXPORT_UNIT = 1080 / 360;

export const storyIntent = {
  surface: 'story', format: 'png', codec: 'jpeg', maxWidth: 1080, maxHeight: 1350, fps: null,
  bitrateBps: null, hdrPolicy: 'tone_map_sdr', audioCodec: 'aac', audioBitrateBps: 0,
  muteAudio: true, burnOverlays: true, optimizeForNetworkUse: false,
} as const;

/** A poster document with the given layers on one page, sized for a story. */
export function posterDocument(layers: unknown[]) {
  return {
    id: 'composition', type: 'poster',
    canvas: { aspectRatio: 0.8, background: { type: 'color', value: '#ffffff' } },
    pages: [{ id: 'page', layers }],
  };
}

/** A visible sticker layer, positioned and sized as a composer would place one. */
export function stickerLayer(type: string, id: string, payload: Record<string, unknown>, width = 0.2) {
  return {
    id, type,
    x: 0.5, y: 0.86, width, height: 0.06,
    scale: 1, rotation: 0, zIndex: 4, hidden: false, opacity: 1,
    payload,
  };
}

/**
 * The harness a test file uses. Importing this module is what initialises it, so
 * a `vi.mock` factory in a test file may call into it: `vi.mock` is hoisted
 * above the imports, but its factory only runs when the mocked module is first
 * requested, which is after this module has been evaluated.
 */
export const exportHarness = createExportHarness();

/**
 * The per-file harness. Each test file gets its own instance because vitest
 * gives every test file its own module graph; nothing leaks between them.
 */
export interface ExportHarness {
  state: ExportState;
  reset(): void;
  reactNative(): Record<string, unknown>;
  textFonts(): Record<string, unknown>;
  stickerGlyphs(importOriginal: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown>>;
  nitro(): Record<string, unknown>;
  fileSystem(): Record<string, unknown>;
  skia(): Record<string, unknown>;
}

export function createExportHarness(): ExportHarness {
  const state = newState();


  const paint = () => {
    const p = {
      color: undefined as string | undefined,
      style: undefined as string | undefined,
      strokeWidth: undefined as number | undefined,
      setAntiAlias: vi.fn(),
      setColor: (color: string) => { p.color = color; },
      setStyle: (style: string) => { p.style = style; },
      setStrokeWidth: (width: number) => { p.strokeWidth = width; },
      setAlphaf: vi.fn(), setBlendMode: vi.fn(), dispose: vi.fn(),
    };
    return p;
  };

  const canvas = {
    save: vi.fn(), restore: vi.fn(), rotate: vi.fn(), translate: vi.fn(),
    clipRect: (rect: { x: number; y: number; width: number; height: number }) => { state.clips.push({ ...rect }); },
    saveLayer: vi.fn(), drawPaint: vi.fn(), drawImageRect: vi.fn(), drawPath: vi.fn(),
    /* A sticker's album cover is clipped to its tile's corners; a canvas that
     * cannot answer a rounded clip fails the code it stands in for. */
    clipRRect: vi.fn(),
    drawRRect: (
      rrect: { rect: { x: number; y: number; width: number; height: number }; rx: number; ry: number },
      paint?: { color?: string; style?: string; strokeWidth?: number },
    ) => { state.rrects.push({ ...rrect, fill: paint?.color, style: paint?.style, strokeWidth: paint?.strokeWidth }); },
    drawCircle: (
      cx: number, cy: number, r: number,
      paint?: { color?: string; style?: string; strokeWidth?: number },
    ) => { state.circles.push({ cx, cy, r, fill: paint?.color, style: paint?.style, strokeWidth: paint?.strokeWidth }); },
  };

  return {
    state,
    reset() {
      state.files.clear();
      state.rrects.length = 0;
      state.circles.length = 0;
      state.clips.length = 0;
      state.texts.length = 0;
      state.styles.length = 0;
      state.layouts.length = 0;
      state.paragraphStyles.length = 0;
      state.fontRegister.length = 0;
    },
    reactNative: () => ({ Image: { resolveAssetSource: (id: number) => ({ uri: `font://${id}` }) } }),
    textFonts: () => ({
      TEXT_FONT_MODULES: { Inter_500Medium: () => 11, Inter_400Regular: () => 10, Inter_600SemiBold: () => 12, BebasNeue_400Regular: () => 13, Anton_400Regular: () => 14 },
    }),
    // The font file is an asset the bundler resolves, so the thunk is stood in.
    // The glyph table is left real: the point is that it is the interface's own.
    stickerGlyphs: async (importOriginal) => ({
      ...(await importOriginal()),
      ICON_FONT_MODULES: { Ionicons: () => 99 },
    }),
    nitro: () => ({ getHybridObjectConstructor: () => { throw new Error('Not linked'); } }),
    fileSystem: () => ({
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
    }),
    skia: () => ({
      BlendMode: { Src: 'src', SrcOver: 'srcOver', DstIn: 'dstIn', DstOut: 'dstOut', Plus: 'plus', Multiply: 'multiply' },
      ClipOp: { Intersect: 'intersect' }, ImageFormat: { PNG: 'png' }, PaintStyle: { Fill: 'fill', Stroke: 'stroke' },
      StrokeCap: {}, StrokeJoin: {},
      TextAlign: { Left: 'left', Center: 'center', Right: 'right', Justify: 'justify' },
      TextDecoration: { Underline: 'underline', NoDecoration: 'none' },
      Skia: {
        Paint: paint,
        // `checkJsAvailability` asks for these four before it will render at all.
        Path: { Make: () => ({ moveTo: vi.fn(), lineTo: vi.fn(), cubicTo: vi.fn(), close: vi.fn(), dispose: vi.fn() }) },
        Color: (color: string) => color,
        Data: { fromURI: vi.fn((uri: string) => uri) },
        /* A decoded image has dimensions - a cover crop asks for them - so the
         * stand-in answers that question too. The numbers are arbitrary; the
         * ratio is not, because a 4:3 source cropped into a square is the case
         * the crop function is actually asked about. */
        Image: { MakeImageFromEncoded: (uri: string) => ({
          uri, width: () => 640, height: () => 480, dispose: vi.fn(),
        }) },
        Typeface: { MakeFreeTypeFaceFromData: (uri: string) => ({ uri, dispose: vi.fn() }) },
        TypefaceFontProvider: { Make: () => ({
          registerFont: (_face: unknown, id: string) => { state.fontRegister.push(id); },
          dispose: vi.fn(),
        }) },
        ParagraphBuilder: { Make: (...made: unknown[]) => {
          let pushed: ChipStyle | null = null;
          let text = '';
          const style = made[0];
          if (style && typeof style === 'object') state.paragraphStyles.push(style as Record<string, unknown>);
          return {
            pushStyle: (style: ChipStyle) => { pushed = style; state.styles.push(style); },
            addText: (value: string) => { text = value; state.texts.push(value); },
            pop: vi.fn(), dispose: vi.fn(),
            build: () => ({
              layout: (width: number) => { state.layouts.push(width); },
              /* A paragraph is as tall as the line box it was asked for: the
               * size it was set at, times the multiple it was given. A card's
               * height is built from those heights, so the stand-in has to
               * answer the same question the real one does. */
              getHeight: () => (pushed?.fontSize ?? 12) * (pushed?.heightMultiplier ?? 1),
              /* This stand-in has no font tables, so it cannot know how wide a
               * string truly is. It answers in proportion to what it was handed,
               * which is enough for a test to check the relationships a layout
               * produces - a group centred inside its card, a badge that begins
               * where the text beside it ends - and never a measured pixel
               * width, which is not this harness's claim to make. */
              getMaxWidth: () => text.length * (pushed?.fontSize ?? 12) * 0.55,
              paint: vi.fn(), dispose: vi.fn(),
            }),
          };
        } },
        Surface: { MakeOffscreen: () => ({
          getCanvas: () => canvas, flush: vi.fn(), dispose: vi.fn(),
          makeImageSnapshot: () => ({ encodeToBytes: () => new Uint8Array([1, 2, 3]), dispose: vi.fn() }),
        }) },
      },
    }),
  };
}
