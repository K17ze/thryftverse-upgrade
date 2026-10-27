import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { jsExportImage, type ExportIntentRequest } from '../../../../modules/thryft-media-export/src';
import { collectImageResources, loadImageResources } from '../../../../modules/thryft-media-export/src/imageResources';
import { writeImageArtifact } from '../../../../modules/thryft-media-export/src/writeImageArtifact';
import { gradientEndpoints } from '../../../../modules/thryft-media-export/src/backgroundGeometry';
import { drawingPaintPasses, traceDrawingPath } from '../../../../modules/thryft-media-export/src/drawingGeometry';

const read = (relative: string) => readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const state = vi.hoisted(() => ({
  files: new Map<string, Uint8Array>(),
  missing: new Set<string>(),
  images: new Map<string, { uri: string; width: () => number; height: () => number; dispose: ReturnType<typeof vi.fn> }>(),
  truncateWrite: false,
  decode: vi.fn(),
  drawImageRect: vi.fn(), drawPaint: vi.fn(), saveLayer: vi.fn(), restore: vi.fn(), clipRect: vi.fn(),
  drawPath: vi.fn(),
  drawSvg: vi.fn(), svgDecode: vi.fn(), svgs: [] as Array<{ dispose: ReturnType<typeof vi.fn> }>,
  snapshotDispose: vi.fn(), surfaceDispose: vi.fn(), gradient: vi.fn(),
  paragraphLayout: vi.fn(), paragraphPaint: vi.fn(), paragraphStyle: vi.fn(), paragraphAddText: vi.fn(), fontRegister: vi.fn(),
  paragraphDispose: vi.fn(), providerDispose: vi.fn(),
}));

vi.mock('react-native', () => ({ Image: { resolveAssetSource: (id: number) => ({ uri: `font://${id}` }) } }));
vi.mock('../../../../modules/thryft-media-export/src/textFonts', () => ({ TEXT_FONT_MODULES: {
  Inter_400Regular: () => 1, Inter_600SemiBold: () => 3, Inter_700Bold_Italic: () => 2,
} }));
vi.mock('react-native-nitro-modules', () => ({ getHybridObjectConstructor: () => { throw new Error('Not linked'); } }));
vi.mock('@shopify/react-native-skia', () => {
  const paint = () => ({
    blend: 'srcOver',
    alpha: 1, strokeWidth: 0,
    setBlendMode(value: string) { this.blend = value; },
    setAntiAlias: vi.fn(), setAlphaf(value: number) { this.alpha = value; }, setColor: vi.fn(), setShader: vi.fn(), setImageFilter: vi.fn(),
    setStyle: vi.fn(), setStrokeWidth(value: number) { this.strokeWidth = value; },
    setStrokeCap: vi.fn(), setStrokeJoin: vi.fn(), dispose: vi.fn(),
  });
  const canvas = { save: vi.fn(), rotate: vi.fn(), restore: state.restore, saveLayer: state.saveLayer,
    clipRect: state.clipRect, drawImageRect: state.drawImageRect, drawPaint: state.drawPaint, drawRRect: vi.fn(), drawPath: state.drawPath,
    drawSvg: state.drawSvg, translate: vi.fn() };
  return {
    BlendMode: { Src: 'src', SrcOver: 'srcOver', DstIn: 'dstIn', DstOut: 'dstOut', Plus: 'plus', Multiply: 'multiply' }, TileMode: { Clamp: 'clamp' },
    ImageFormat: { PNG: 'png' }, PaintStyle: {}, StrokeCap: {}, StrokeJoin: {}, ClipOp: { Intersect: 'intersect' },
    TextAlign: { Left: 'left', Center: 'center', Right: 'right', Justify: 'justify' },
    TextDecoration: { Underline: 'underline', NoDecoration: 'none' },
    Skia: {
      Paint: paint, Path: { Make: () => ({ moveTo: vi.fn(), lineTo: vi.fn(), cubicTo: vi.fn(), dispose: vi.fn() }) }, Color: (color: string) => color,
      SVG: { MakeFromString: state.svgDecode },
      Data: { fromURI: state.decode },
      Typeface: { MakeFreeTypeFaceFromData: (uri: string) => ({ uri, dispose: vi.fn() }) },
      TypefaceFontProvider: { Make: () => ({ registerFont: state.fontRegister, dispose: state.providerDispose }) },
      ParagraphBuilder: { Make: () => ({ pushStyle: state.paragraphStyle, addText: state.paragraphAddText, pop: vi.fn(), dispose: vi.fn(),
        build: () => ({ layout: state.paragraphLayout, getHeight: () => 80, paint: state.paragraphPaint, dispose: state.paragraphDispose }) }) },
      Image: { MakeImageFromEncoded: (uri: string) => {
        const image = { uri, width: () => 400, height: () => 600, dispose: vi.fn() };
        state.images.set(uri, image);
        return image;
      } },
      ImageFilter: { MakeBlur: vi.fn(() => ({})) },
      Shader: { MakeLinearGradient: state.gradient },
      Surface: { MakeOffscreen: () => ({ getCanvas: () => canvas, flush: vi.fn(), dispose: state.surfaceDispose,
        makeImageSnapshot: () => ({ encodeToBytes: () => new Uint8Array([1, 2, 3]), dispose: state.snapshotDispose }) }) },
    },
  };
});

vi.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///cache' } },
  File: class {
    uri: string;
    constructor(directory: { uri: string }, filename: string) { this.uri = `${directory.uri}/${filename}`; }
    create() { state.files.set(this.uri, new Uint8Array()); }
    write(bytes: Uint8Array) { state.files.set(this.uri, state.truncateWrite ? bytes.slice(0, -1) : bytes); }
    get exists() { return state.files.has(this.uri); }
    get size() { return state.files.get(this.uri)?.length ?? 0; }
    delete() { state.files.delete(this.uri); }
  },
}));

const intent: ExportIntentRequest = {
  surface: 'look_card', format: 'png', codec: 'jpeg', maxWidth: 1080, maxHeight: 1350, fps: null,
  bitrateBps: null, hdrPolicy: 'tone_map_sdr', audioCodec: 'aac', audioBitrateBps: 0,
  muteAudio: true, burnOverlays: true, optimizeForNetworkUse: false,
};
const layer = (id = 'photo') => ({ id, type: 'media', hidden: false, opacity: 1,
  x: 0.5, y: 0.5, width: 0.5, height: 0.6, rotation: 0, scale: 1, zIndex: 1,
  payload: { mediaUri: 'file:///photo.jpg', mediaType: 'image', contentFit: 'contain', opacity: 1 } });
const document = () => ({ id: 'composition', type: 'look',
  canvas: { aspectRatio: 0.8, background: { type: 'color', value: 'transparent' } },
  pages: [{ id: 'page', layers: [layer()] }] });

describe('offscreen image export contract', () => {
  it('renders scaled, smoothed strokes with user alpha and an isolated eraser before persisting an image', async () => {
    const stroke = { tool: 'pen', color: '#ffffff', width: 10, sourceWidth: 270, opacity: 0.25,
      points: [{ x: 0.1, y: 0.1 }, { x: 0.5, y: 0.9 }, { x: 0.9, y: 0.1 }] };
    const drawing = { ...layer('draw'), type: 'draw', opacity: 0.8,
      payload: { strokes: [stroke, { ...stroke, tool: 'eraser' }], opacity: 0.5 } };
    const result = await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [layer(), drawing] }] }), 'page', intent, 'job');
    expect(state.files.has(result.uri)).toBe(true);
    expect(state.drawPath).toHaveBeenCalledTimes(2);
    expect(state.drawPath.mock.calls[0][0].cubicTo).toHaveBeenCalledTimes(2);
    expect(state.drawPath.mock.calls[0][1]).toMatchObject({ alpha: 0.25, strokeWidth: 20, blend: 'srcOver' });
    expect(state.drawPath.mock.calls[1][1]).toMatchObject({ alpha: 1, strokeWidth: 40, blend: 'dstOut' });
    expect(state.saveLayer).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.4 }));
    expect(state.drawPath.mock.calls.every(([path, paint]) => path.dispose.mock.calls.length === 1 && paint.dispose.mock.calls.length === 1)).toBe(true);
  });

  it('refuses an unavailable emoji artwork version rather than writing a substituted drawing', async () => {
    const drawing = { ...layer('draw'), type: 'draw', payload: {
      strokes: [{ tool: 'emoji', color: '#ffffff', width: 4, emoji: '🔥', emojiArtworkId: 'unavailable', points: [{ x: 0.5, y: 0.5 }] }] } };
    await expect(jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [layer(), drawing] }] }), 'page', intent, 'job'))
      .rejects.toThrow('full export renderer');
    expect(state.files.size).toBe(0); expect(state.drawPath).not.toHaveBeenCalled();
  });
  it('refuses unsupported visible stickers without writing a partial image', async () => {
    const doc = document();
    doc.pages[0].layers.push({ ...layer('vote'), type: 'vote' });
    await expect(jsExportImage(JSON.stringify(doc), 'page', intent, 'job')).rejects.toThrow('full export renderer');
    expect(state.files.size).toBe(0);
    expect(state.drawImageRect).not.toHaveBeenCalled();
  });
  beforeEach(() => {
    vi.clearAllMocks(); state.files.clear(); state.images.clear(); state.missing.clear(); state.truncateWrite = false;
    state.svgs = [];
    state.svgDecode.mockImplementation((xml: string) => {
      const svg = { xml, dispose: vi.fn() }; state.svgs.push(svg); return svg;
    });
    state.decode.mockImplementation(async (uri: string) => {
      if (state.missing.has(uri)) throw new Error('Media missing');
      return uri;
    });
    state.gradient.mockReturnValue({});
  });

  it('renders bundled vector emoji at authored spacing, alpha and proportions before a later eraser', async () => {
    const emoji = { tool: 'emoji', color: '#ffffff', width: 4, emoji: '🍉', emojiSize: 32, emojiSpacing: 48,
      sourceWidth: 270, emojiRotation: 0, opacity: 0.5, points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] };
    const drawing = { ...layer('draw'), type: 'draw', payload: { strokes: [emoji, { ...emoji, tool: 'eraser' }] } };
    const result = await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [layer(), drawing] }] }), 'page', intent, 'job');
    expect(state.files.has(result.uri)).toBe(true);
    expect(state.drawSvg).toHaveBeenCalledTimes(4);
    expect(state.drawSvg.mock.calls[0][1]).toBe(64);
    expect(state.drawSvg.mock.calls[0][2]).toBeCloseTo(64 * 25.22 / 36);
    expect(state.saveLayer).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.5 }));
    expect(state.drawPath.mock.calls[0][1].blend).toBe('dstOut');
    expect(state.drawSvg.mock.invocationCallOrder.at(-1)).toBeLessThan(state.drawPath.mock.invocationCallOrder[0]);
    expect(state.svgs).toHaveLength(1); expect(state.svgs[0].dispose).toHaveBeenCalledOnce();
  });

  it('cleans already decoded resources and writes no artifact when required emoji decoding fails', async () => {
    state.svgDecode.mockReturnValueOnce({ dispose: vi.fn() }).mockReturnValueOnce(null);
    const strokes = ['🔥', '❤️'].map(emoji => ({ tool: 'emoji', emoji, color: '#ffffff', width: 4,
      points: [{ x: 0.5, y: 0.5 }] }));
    const drawing = { ...layer('draw'), type: 'draw', payload: { strokes } };
    await expect(jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [layer(), drawing] }] }), 'page', intent, 'job'))
      .rejects.toThrow('Emoji artwork could not be rendered');
    expect(state.svgDecode.mock.results[0].value.dispose).toHaveBeenCalledOnce();
    expect(state.files.size).toBe(0); expect(state.images.get('file:///photo.jpg')?.dispose).toHaveBeenCalledOnce();
  });

  it('renders an image background and an isolated alpha mask before returning persisted PNG bytes', async () => {
    const doc = { ...document(), canvas: { aspectRatio: 0.8, background: { type: 'image', value: 'file:///background.jpg' } },
      pages: [{ id: 'page', layers: [{ ...layer(), maskRef: 'file:///mask.png' }] }] };
    const result = await jsExportImage(JSON.stringify(doc), 'page', intent, 'job');
    expect(state.drawImageRect.mock.calls.map((call) => call[0].uri)).toEqual([
      'file:///background.jpg', 'file:///photo.jpg', 'file:///mask.png',
    ]);
    expect(state.saveLayer).toHaveBeenCalledTimes(2);
    expect(state.saveLayer.mock.calls[1][0].blend).toBe('dstIn');
    expect(state.clipRect).toHaveBeenCalledWith({ x: 270, y: 270, width: 540, height: 810 }, 'intersect', true);
    expect(state.files.get(result.uri)).toEqual(new Uint8Array([1, 2, 3]));
    expect(state.snapshotDispose).toHaveBeenCalledOnce();
    expect(state.surfaceDispose).toHaveBeenCalledOnce();
    for (const image of state.images.values()) expect(image.dispose).toHaveBeenCalledOnce();
  });

  it('rejects missing source media without writing or announcing a completed export', async () => {
    state.missing.add('file:///photo.jpg');
    const progress = vi.fn();
    await expect(jsExportImage(JSON.stringify(document()), 'page', intent, 'job', progress)).rejects.toThrow('media could not be loaded');
    expect(state.files.size).toBe(0);
    expect(progress).not.toHaveBeenCalledWith(1);
    expect(state.drawImageRect).not.toHaveBeenCalled();
  });

  it('rejects a missing cutout mask and releases already decoded media', async () => {
    const doc = { ...document(), pages: [{ id: 'page', layers: [{ ...layer(), maskRef: 'file:///missing-mask.png' }] }] };
    state.missing.add('file:///missing-mask.png');
    await expect(jsExportImage(JSON.stringify(doc), 'page', intent, 'job')).rejects.toThrow('mask could not be loaded');
    expect(state.images.get('file:///photo.jpg')!.dispose).toHaveBeenCalledOnce();
    expect(state.files.size).toBe(0);
  });

  it('resolves blur and mask asset IDs and decodes a shared URI once', async () => {
    const doc = { ...document(), canvas: { aspectRatio: 0.8, background: { type: 'blur', value: '#000', blurAssetId: 'backdrop' } },
      assetRegistry: { backdrop: { uri: 'file:///photo.jpg' }, cutout: { uri: 'file:///mask.png' } },
      pages: [{ id: 'page', layers: [{ ...layer(), maskRef: 'cutout' }] }] };
    await jsExportImage(JSON.stringify(doc), 'page', intent, 'job');
    expect(state.decode.mock.calls.map((call) => call[0])).toEqual(['file:///photo.jpg', 'file:///mask.png']);
    expect(state.images.get('file:///photo.jpg')!.dispose).toHaveBeenCalledOnce();
  });

  it('uses the same gradient endpoints for preview and export', async () => {
    const doc = { ...document(), canvas: { aspectRatio: 0.8, background: { type: 'gradient', value: '#000', secondaryValue: '#fff', gradientAngle: 0 } } };
    await jsExportImage(JSON.stringify(doc), 'page', intent, 'job');
    const points = gradientEndpoints(1080, 1350, 0);
    expect(state.gradient).toHaveBeenCalledWith({ x: points.start.x * 1080, y: points.start.y * 1350 },
      { x: points.end.x * 1080, y: points.end.y * 1350 }, ['#000', '#fff'], [0, 1], 'clamp');
  });

  it('the published frame still computes its own gradient axis — pinned until it shares this one', () => {
    /* `gradientEndpoints` mirrors its endpoints through the canvas centre and stretches the axis
     * past the shorter edge, so the default 90° wash is vertical. `compositionRenderer.ts` anchors
     * one end at the top-left *corner* and pushes the other a half-box along the angle — at 90°
     * that is the direction (0.5, 1.0), a wash tilted ~26.6° off vertical, and it agrees with the
     * shared formula only along the 45° diagonal. Fixing it is the backend's change; these
     * assertions state both formulas so the difference is visible rather than guessed at. */
    const server = read('../../../../../backend/api/src/lib/media/compositionRenderer.ts');
    expect(server).toContain('const x2 = (Math.cos(rad) * 0.5 + 0.5) * 100;');
    expect(server).toContain('x1="0%" y1="0%"');
    const shared = gradientEndpoints(1080, 1350, 90);
    expect(shared.start.x).toBeCloseTo(0.5, 6);
    expect(shared.end.x).toBeCloseTo(0.5, 6);          // vertical: x holds at the centre
    const rad = (90 * Math.PI) / 180;
    const publishedDir = { x: Math.cos(rad) * 0.5 + 0.5, y: Math.sin(rad) * 0.5 + 0.5 }; // from the corner (0,0)
    const sharedDir = { x: shared.end.x - shared.start.x, y: shared.end.y - shared.start.y };
    // Not parallel: (0.5, 1.0) against (0, 1) leaves a nonzero cross product.
    expect(Math.abs(publishedDir.x * sharedDir.y - publishedDir.y * sharedDir.x)).toBeGreaterThan(0.01);
  });

  it('cleans up a truncated filesystem write and retains an incomplete progress state', async () => {
    state.truncateWrite = true;
    const progress = vi.fn();
    await expect(jsExportImage(JSON.stringify(document()), 'page', intent, 'job', progress)).rejects.toThrow('saved completely');
    expect(state.files.size).toBe(0);
    expect(progress).not.toHaveBeenCalledWith(1);
    expect(state.snapshotDispose).toHaveBeenCalledOnce();
    expect(state.surfaceDispose).toHaveBeenCalledOnce();
  });

  it('does not use an arbitrary default typeface for an unknown selected text style', async () => {
    const doc = { ...document(), pages: [{ id: 'page', layers: [{ ...layer(), type: 'text',
      payload: { text: 'Authored text', textStyle: 'missing-style' } }] }] };
    await expect(jsExportImage(JSON.stringify(doc), 'page', intent, 'job')).rejects.toThrow('text style is unavailable');
    expect(state.files.size).toBe(0);
  });

  it('lays out authored text at output scale with spacing, wrapping, underline and the selected face', async () => {
    const doc = { ...document(), pages: [{ id: 'page', layers: [{ ...layer(), type: 'text',
      payload: { text: 'First line\nSecond line', textStyle: 'clean', fontReferenceWidth: 360,
        fontSize: 20, lineHeight: 1.4, letterSpacing: 1, underline: true, bold: true, italic: true,
        alignment: 'right', opacity: 1 } }] }] };
    await jsExportImage(JSON.stringify(doc), 'page', intent, 'text');
    expect(state.fontRegister).toHaveBeenCalledWith(expect.objectContaining({ uri: 'font://2' }), 'Inter_700Bold_Italic');
    expect(state.paragraphStyle).toHaveBeenCalledWith(expect.objectContaining({ fontSize: 60, heightMultiplier: 1.4,
      letterSpacing: 3, decoration: 'underline', fontFamilies: ['Inter_700Bold_Italic'] }), undefined);
    // Box 540 wide with the published inset (8 * unit 3 = 24) reserved on each
    // side: 492, and the glyphs start 24 inside the box edge. Before this the
    // export reserved 10 per side and laid the same text out at 480 inside a
    // box the canvas had wrapped at a different width.
    expect(state.paragraphLayout).toHaveBeenCalledWith(492);
    expect(state.paragraphPaint).toHaveBeenCalledWith(expect.anything(), 294, 635);
    expect(state.paragraphDispose).toHaveBeenCalledOnce();
    expect(state.providerDispose).toHaveBeenCalledOnce();
  });

  it('exports structured text fill alpha ahead of the legacy color and applies both opacity levels', async () => {
    const caption = { ...layer('caption'), type: 'text', opacity: 0.4,
      payload: { text: 'Half-alpha fill', textStyle: 'clean',
        fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 0.5 },
        textColor: '#00ff00', opacity: 0.6 } };
    await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [caption] }] }), 'page', intent, 'text-opacity');

    expect(state.paragraphStyle).toHaveBeenCalledWith(expect.objectContaining({ color: 'rgba(255,0,0,0.5)' }), undefined);
    expect(state.saveLayer).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.24 }));
  });

  it('renders source-offset color ranges after uppercase expansion without tinting outline or shadow', async () => {
    const caption = { ...layer('caption'), type: 'text', opacity: 0.4,
      payload: { text: 'aßb', textStyle: 'compact', textColor: '#ffffff', opacity: 0.6,
        colorRanges: [{ start: 2, end: 3, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 0.5 } }],
        stroke: { color: { space: 'srgb', r: 0, g: 0, b: 0, a: 1 }, width: 1 },
        shadow: { color: { space: 'srgb', r: 0, g: 0, b: 0, a: 0.4 }, blur: 2, offsetX: 1, offsetY: 1 } } };
    await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [caption] }] }), 'page', intent, 'text-ranges');

    // Source offset 2 selects only `b`; uppercasing the preceding `ß` expands
    // `aß` to `ASS` without moving that source-indexed range onto another glyph.
    expect(state.paragraphAddText.mock.calls.map(([text]) => text)).toEqual(['ASS', 'B', 'ASS', 'B']);
    const styles = state.paragraphStyle.mock.calls.map(([style]) => style);
    expect(styles).toHaveLength(4);
    expect(styles.map(style => style.color)).toEqual(['#ffffff', 'rgba(255,0,0,0.5)', '#ffffff', '#ffffff']);
    expect(styles.slice(0, 2).every(style => style.shadows.length === 1)).toBe(true);
    expect(styles.slice(2).every(style => style.shadows.length === 0 && style.decoration === 'none')).toBe(true);
    expect(state.saveLayer).toHaveBeenCalledWith(expect.objectContaining({ alpha: 0.24 }));
  });

  it('scales a historical text layer by the layer scale the canvas applies to it', async () => {
    // No `fontReferenceWidth`, so the size comes from the published style —
    // the same thing `TextLayerContent` composes on screen. `layerScalesContent`
    // reports that a text layer's content scales with the layer, the preview
    // applies that through the container transform, and the backend passes
    // `layer.scale` into the resolver; drawing 1.5x box with 1.0x glyphs here
    // is what made an exported frame disagree with the editor.
    const legacy = { ...layer(), type: 'text', scale: 1.5,
      payload: { text: 'Historical caption', textStyle: 'clean', alignment: 'center', opacity: 1 } };
    await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [legacy] }] }), 'page', intent, 'legacy');
    expect(state.fontRegister).toHaveBeenCalledWith(expect.objectContaining({ uri: 'font://1' }), 'Inter_400Regular');
    expect(state.paragraphStyle).toHaveBeenCalledWith(expect.objectContaining({
      fontSize: 15 * (1080 / 360) * 1.5, heightMultiplier: 1.35, letterSpacing: 0,
      fontFamilies: ['Inter_400Regular'],
    }), undefined);
  });

  it('wraps a caption at the width the canvas wraps it at, not at a renderer-local inset', async () => {
    // The width handed to `paragraph.layout` is the box minus the inset
    // reserved around the text, and it is the number that decides where a
    // caption breaks. The canvas, the server renderer and this one now take
    // that inset from one published place (`TEXT_BOX_DEFAULTS`, whose values
    // are the document schema's own defaults). Case: a box 0.8 of a
    // 1080-wide frame at scale 1, with unit 3 (= 1080 / 360) and the default
    // inset of 8, so the layout width is 864 - 48.
    const caption = { ...layer('caption'), type: 'text', width: 0.8, height: 0.12,
      payload: { text: 'A caption with nothing behind it at all', textStyle: 'clean', alignment: 'center', opacity: 1 } };
    await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [caption] }] }), 'page', intent, 'inset');
    const [layoutWidth] = state.paragraphLayout.mock.calls[0];
    expect(layoutWidth).toBeCloseTo(0.8 * 1080 - 2 * 8 * 3, 6);

    // The document still wins over the default: a layer that states its own
    // padding is laid out at that padding, not at the shared one.
    const boxed = { ...caption, payload: { ...caption.payload,
      background: { color: { r: 0, g: 0, b: 0, a: 1 }, radius: 4, paddingX: 20, paddingY: 10 } } };
    state.paragraphLayout.mockClear();
    await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [boxed] }] }), 'page', intent, 'inset-boxed');
    const [boxedWidth] = state.paragraphLayout.mock.calls[0];
    expect(boxedWidth).toBeCloseTo(0.8 * 1080 - 2 * 20 * 3, 6);
  });

  it('draws the underline a document asks for on a layer that was never authored', async () => {
    // The flag lives on the text payload, not on the authoring record. The
    // edit surface (`InlineTextEditor`) and the server renderer
    // (`creatorTextRenderer`) paint it from the payload alone; reading it
    // only from layers that carry an `fontReferenceWidth` left a migrated or
    // imported document underlined in one renderer and not another.
    const legacy = { ...layer(), type: 'text',
      payload: { text: 'Underlined caption', textStyle: 'clean', underline: true, alignment: 'center', opacity: 1 } };
    await jsExportImage(JSON.stringify({ ...document(), pages: [{ id: 'page', layers: [legacy] }] }), 'page', intent, 'underline');
    expect(state.paragraphStyle).toHaveBeenCalledWith(expect.objectContaining({
      fontFamilies: ['Inter_400Regular'], decoration: 'underline',
    }), undefined);
  });

  it('renders an explicit GIF still frame with contain geometry and rejects a missing still', async () => {
    const gif = { ...layer('gif'), type: 'gif', payload: { gifUrl: 'file:///animated.gif', stillUrl: 'file:///still.png', opacity: 1 } };
    const doc = { ...document(), pages: [{ id: 'page', layers: [gif] }] };
    await jsExportImage(JSON.stringify(doc), 'page', intent, 'gif');
    expect(state.drawImageRect).toHaveBeenCalledWith(expect.objectContaining({ uri: 'file:///still.png' }),
      { x: 0, y: 0, width: 400, height: 600 }, { x: 270, y: 270, width: 540, height: 810 }, expect.anything());
    expect(state.decode).not.toHaveBeenCalledWith('file:///animated.gif');
    expect(() => collectImageResources(doc, [{ ...gif, payload: { gifUrl: 'file:///animated.gif' } }])).toThrow('full export renderer');
  });

  it('ignores hidden video media but refuses to decode a visible video as a still', () => {
    const video = { ...layer(), payload: { mediaUri: 'file:///clip.mp4', mediaType: 'video' } };
    expect(collectImageResources(document(), [{ ...video, hidden: true }])).toEqual([]);
    expect(() => collectImageResources(document(), [video])).toThrow('full export renderer');
  });

  it('reports the role of a decoder failure and releases partial results', async () => {
    const resource = { dispose: vi.fn() };
    const decode = vi.fn().mockResolvedValueOnce(resource).mockResolvedValueOnce(null);
    await expect(loadImageResources([{ key: 'a', role: 'media', uri: 'a' }, { key: 'b', role: 'mask', uri: 'b' }], decode,
      (image: typeof resource) => image.dispose())).rejects.toThrow('mask could not be loaded');
    expect(resource.dispose).toHaveBeenCalledOnce();
  });

  it('refuses empty encodings and filenames outside the cache artifact namespace', async () => {
    await expect(writeImageArtifact(new Uint8Array(), 'image.png')).rejects.toThrow('empty image');
    await expect(writeImageArtifact(new Uint8Array([1]), '../outside.png')).rejects.toThrow('filename');
    expect(state.files.size).toBe(0);
  });
});

/* A brush stroke is painted three times: live on the UI thread (`LiveStrokePath`), replayed on the
 * canvas (`StrokePath`, also what `DrawLayerContent` composes), and exported (`drawingRenderer.ts`).
 * The export reads the shared table `drawingPaintPasses`; the preview writes the same table out
 * twice as literal JSX. Three copies of one table agree today - this block is what fails when one
 * of them stops agreeing. */
describe('a stroke is painted with the same passes on every surface', () => {
  const preview = read('../../tools/drawing/drawingSkia.tsx');
  const renderer = read('../../../../modules/thryft-media-export/src/drawingRenderer.ts');

  it('the export reads the shared table and the preview states it, pass for pass', () => {
    expect(renderer).toContain('drawingPaintPasses(stroke.tool, stroke.opacity)');
    expect(drawingPaintPasses('pen', 0.5)).toEqual([{ width: 1, alpha: 0.5, blend: 'srcOver' }]);
    expect(drawingPaintPasses('marker', 1)).toEqual([{ width: 1.25, alpha: 0.6, blend: 'srcOver' }]);
    expect(drawingPaintPasses('highlighter', 1)).toEqual([{ width: 1.8, alpha: 0.3, blend: 'multiply' }]);
    expect(drawingPaintPasses('neon', 1)).toEqual([
      { width: 3, alpha: 0.15, blend: 'plus' },
      { width: 2, alpha: 0.3, blend: 'plus' },
      { width: 1, alpha: 1, blend: 'srcOver' },
    ]);
    // An eraser ignores the author's opacity - it always clears at full strength.
    expect(drawingPaintPasses('eraser', 0.4)).toEqual([{ width: 2, alpha: 1, blend: 'dstOut' }]);

    // Each tuple above appears as literal JSX in the preview's two copies of the
    // table - the committed stroke and the live one - so the counts are two.
    for (const [variable, paint] of [['stroke', 'StrokePath'], ['meta', 'LiveStrokePath']] as const) {
      expect(preview, paint).toContain(`strokeWidth={${variable}.size * 2}`);
      expect(preview, paint).toContain(`strokeWidth={${variable}.size * 3}`);
      expect(preview, paint).toContain(`strokeWidth={${variable}.size * 1.8}`);
      expect(preview, paint).toContain(`strokeWidth={${variable}.size * 1.25}`);
    }
    expect(preview.match(/blendMode="dstOut"/g)).toHaveLength(2);
    expect(preview.match(/blendMode="multiply"/g)).toHaveLength(2);
    // Neon is three passes - two additive and the core - under a group that adds again.
    expect(preview.match(/blendMode="plus"/g)).toHaveLength(6);
    expect(preview.match(/opacity=\{0\.15 \* userOpacity\}/g)).toHaveLength(2);
    // `0.3 * userOpacity` is the highlighter's whole pass *and* neon's middle one.
    expect(preview.match(/opacity=\{0\.3 \* userOpacity\}/g)).toHaveLength(4);
    expect(preview.match(/opacity=\{0\.6 \* userOpacity\}/g)).toHaveLength(2);
  });

  it('the caps and joins the passes are stroked with are the same on both sides', () => {
    // A highlighter is butt-capped so its chisel edge reads flat; everything
    // else is round, and every join is round.
    expect(renderer).toContain("stroke.tool === 'highlighter' ? StrokeCap.Butt : StrokeCap.Round");
    expect(renderer).toContain('setStrokeJoin(StrokeJoin.Round)');
    expect(preview.match(/strokeCap="butt"/g)).toHaveLength(2);
    expect(preview.match(/strokeCap="round"/g)).toHaveLength(12);
    expect(preview.match(/strokeJoin="round"/g)).toHaveLength(14);
  });

  it('the path both sides smooth is one function, and a tap is a tap on every surface', () => {
    // `traceDrawingPath` is imported, not re-stated: `smoothPathToSkia` calls it and the export
    // calls it. The one-point lineTo is what makes a single tap visible on all three surfaces.
    expect(preview).toContain("from '../../../../modules/thryft-media-export/src/drawingGeometry'");
    expect(preview).toContain('traceDrawingPath(path, points, tension)');
    expect(renderer).toContain('traceDrawingPath(path, points)');
    const traced: string[] = [];
    const writer = {
      moveTo: (x: number, y: number) => traced.push(`M${x},${y}`),
      lineTo: (x: number, y: number) => traced.push(`L${x},${y}`),
      cubicTo: (x1: number, y1: number, x2: number, y2: number, x: number, y: number) =>
        traced.push(`C${x1},${y1} ${x2},${y2} ${x},${y}`),
    };
    traceDrawingPath(writer, [{ x: 0.5, y: 0.5 }]);
    expect(traced).toEqual(['M0.5,0.5', 'L0.501,0.501']);
    traceDrawingPath(writer, []);
    traced.length = 0;
    expect(traced).toEqual([]);
  });

  it('an emoji stroke stamps by the same walk on every surface', () => {
    // Authoring, replay and export all call `layoutEmojiStamps` - there is no second
    // implementation to drift - and every surface seeds a stroke by its index in the stack,
    // so the seeded jitter lands identically. These assertions pin the contract, not a copy.
    const workspace = read('../../tools/drawing/DrawingWorkspace.tsx');
    const layerContent = read('../../studio/layers/DrawLayerContent.tsx');
    expect(workspace).toContain('seed={i}');                            // committed strokes
    expect(workspace).toContain('seed={strokes.length}');               // the live one is the next index
    expect(read('../../tools/drawing/EmojiStroke.tsx')).toContain('layoutEmojiStamps(points, spacing, jitter, size, seed, rotation)');
    expect(layerContent).toContain('seed={index}');
    expect(layerContent).toContain('stroke.emojiRotation ?? 15');
    expect(renderer).toContain('layoutEmojiStamps(points, (stroke.emojiSpacing ?? 24) * scale');
    expect(renderer).toContain('stroke.emojiRotation ?? 15');
  });
});
