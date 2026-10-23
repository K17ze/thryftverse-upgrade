import { beforeEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';

const fetchMedia = vi.hoisted(() => vi.fn());
vi.mock('../lib/safeRemoteMediaFetch.js', () => ({ fetchPinnedRemoteMedia: fetchMedia }));
vi.mock('../lib/s3.js', () => ({ createMultipartUpload: vi.fn(), uploadPartObject: vi.fn(),
  completeMultipartUpload: vi.fn(), abortMultipartUpload: vi.fn(), putBinaryObject: vi.fn() }));

import { renderComposition, isCompositionNonTrivial, stickerChromePalette } from '../lib/media/compositionRenderer.js';
import { fileURLToPath, pathToFileURL } from 'node:url';

type ThemeTokens = Record<string, string>;
// Loaded at run time: the compiled tokens live outside this package's rootDir.
const loadThemeTokens = async (): Promise<Record<'dark' | 'light', ThemeTokens>> => {
  const file = fileURLToPath(new URL('../../../../packages/tokens/dist/coreTokens.generated.ts', import.meta.url));
  const tokens = await import(pathToFileURL(file).href) as { CORE_TOKENS: { color: Record<'dark' | 'light', ThemeTokens> } };
  return tokens.CORE_TOKENS.color;
};

const photo = 'https://cdn.example.com/photo.png';
const mask = 'https://cdn.example.com/mask.png';
const background = 'https://cdn.example.com/background.png';
const layer = (id = 'photo', url = photo) => ({ id, type: 'media', hidden: false, opacity: 1,
  x: 0.5, y: 0.5, width: 1, height: 1, scale: 1, rotation: 0, zIndex: 0,
  payload: { mediaUri: url, mediaType: 'image', contentFit: 'contain' } });
const document = () => ({ type: 'look', canvas: { aspectRatio: 1, background: { type: 'color', value: '#0000ff' } },
  pages: [{ id: 'page', layers: [layer()] }] });
const options = { allowedSourceUrls: new Set([photo, mask, background]) };
const fixtures = new Map<string, Buffer>();

describe('composition image integrity with real pixel compositing', () => {
  beforeEach(async () => {
    vi.clearAllMocks(); fixtures.clear();
    fixtures.set(photo, await sharp({ create: { width: 100, height: 100, channels: 4, background: '#ff0000' } }).png().toBuffer());
    fixtures.set(background, await sharp({ create: { width: 100, height: 100, channels: 4, background: '#00ff00' } }).png().toBuffer());
    const pixels = Buffer.alloc(100 * 100 * 4);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 50; x++) pixels[(y * 100 + x) * 4 + 3] = 255;
    fixtures.set(mask, await sharp(pixels, { raw: { width: 100, height: 100, channels: 4 } }).png().toBuffer());
    fetchMedia.mockImplementation(async ({ url }: { url: string }) => {
      const buffer = fixtures.get(url);
      return buffer ? { ok: true, buffer } : { ok: false, code: 'FETCH_FAILED', message: 'Missing fixture' };
    });
  });

  it('preserves the alpha mask rather than publishing the uncut image', async () => {
    const doc = document();
    Object.assign(doc.pages[0].layers[0], { maskRef: mask });
    expect(isCompositionNonTrivial(doc)).toBe(true);
    const result = await renderComposition(doc, photo, options);
    expect(result).not.toBeNull();
    const { data, info } = await sharp(result!.buffer).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number) => [...data.subarray((540 * info.width + x) * info.channels, (540 * info.width + x) * info.channels + 3)];
    expect(pixel(100)[0]).toBeGreaterThan(240);
    expect(pixel(900)[2]).toBeGreaterThan(240);
    expect(pixel(900)[0]).toBeLessThan(15);
  });

  it('rejects a missing mask instead of returning an uncut render', async () => {
    const doc = document(); Object.assign(doc.pages[0].layers[0], { maskRef: mask });
    fixtures.delete(mask);
    expect(await renderComposition(doc, photo, options)).toBeNull();
  });

  it('crops cover media and its mask with the same normalized alignment', async () => {
    const rgba = Buffer.alloc(300 * 100 * 4);
    const alpha = Buffer.alloc(300 * 100 * 4);
    for (let y = 0; y < 100; y++) for (let x = 0; x < 300; x++) {
      const offset = (y * 300 + x) * 4;
      rgba[offset + Math.floor(x / 100)] = 255;
      rgba[offset + 3] = 255;
      alpha[offset + 3] = x >= 100 ? 255 : 0;
    }
    fixtures.set(photo, await sharp(rgba, { raw: { width: 300, height: 100, channels: 4 } }).png().toBuffer());
    fixtures.set(mask, await sharp(alpha, { raw: { width: 300, height: 100, channels: 4 } }).png().toBuffer());
    const doc = document(); Object.assign(doc.pages[0].layers[0], { maskRef: mask });
    Object.assign(doc.pages[0].layers[0].payload, { contentFit: 'cover', focalPoint: { x: 0.25, y: 0.5 } });
    const result = await renderComposition(doc, photo, options);
    expect(result).not.toBeNull();
    const { data, info } = await sharp(result!.buffer).raw().toBuffer({ resolveWithObject: true });
    const channel = (x: number, c: number) => data[(540 * info.width + x) * info.channels + c];
    expect(channel(100, 2)).toBeGreaterThan(240); // transparent mask reveals blue background
    expect(channel(650, 1)).toBeGreaterThan(240); // aligned crop reveals the green source region
  });

  it('rejects a missing background instead of replacing it with a color', async () => {
    const doc = document(); doc.canvas.background = { type: 'image', value: background };
    fixtures.delete(background);
    expect(await renderComposition(doc, photo, options)).toBeNull();
  });

  it('rejects a failed secondary media layer instead of skipping it', async () => {
    const doc = document(); doc.pages[0].layers.push(layer('secondary', mask));
    fixtures.delete(mask);
    expect(await renderComposition(doc, photo, options)).toBeNull();
  });

  it('refuses a required drawing layer without a renderable document instead of returning only the photo', async () => {
    const doc = document();
    const drawing = layer('draw'); Object.assign(drawing, { type: 'draw', zIndex: 1, payload: {} });
    doc.pages[0].layers.push(drawing);
    expect(await renderComposition(doc, photo, options)).toBeNull();
  });

  it('composites scaled ink and erasing through the canonical image path without erasing the photo', async () => {
    const doc = document(); const drawing = layer('draw');
    const strokes = [{ tool: 'pen', color: '#ffffff', width: 10, sourceWidth: 100, opacity: 1,
      points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] },
    { tool: 'eraser', color: '#000000', width: 10, sourceWidth: 100, opacity: 1,
      points: [{ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }] }];
    Object.assign(drawing, { type: 'draw', zIndex: 1, payload: { strokes, opacity: 1 } });
    doc.pages[0].layers.push(drawing);
    const result = await renderComposition(doc, photo, options);
    expect(result).not.toBeNull();
    const { data, info } = await sharp(result!.buffer).raw().toBuffer({ resolveWithObject: true });
    const pixel = (x: number) => [...data.subarray((540 * info.width + x) * info.channels, (540 * info.width + x) * info.channels + 3)];
    expect(pixel(300).every(channel => channel > 240)).toBe(true);
    expect(pixel(540)[0]).toBeGreaterThan(240); expect(pixel(540)[1]).toBeLessThan(15);
  });

  it('produces deterministic bytes for an unchanged masked composition and captures a changed edit', async () => {
    const doc = document(); Object.assign(doc.pages[0].layers[0], { maskRef: mask });
    const first = await renderComposition(doc, photo, options);
    const repeated = await renderComposition(doc, photo, options);
    // `buffer` is optional on the result type (the streamed-to-storage path
    // carries url/sizeBytes instead); narrow it before comparing bytes.
    const firstBytes = first?.buffer;
    expect(firstBytes?.length).toBeGreaterThan(0);
    expect(repeated?.buffer).toEqual(firstBytes);
    doc.pages[0].layers[0].rotation = 90;
    const edited = await renderComposition(doc, photo, options);
    expect(edited).not.toBeNull();
    expect(edited?.buffer).not.toEqual(firstBytes);
  });

  it('rejects corrupt decoded media even when its URL is receipt-bound', async () => {
    fixtures.set(photo, Buffer.from('Not an encoded image'));
    expect(await renderComposition(document(), photo, options)).toBeNull();
  });

  it('rejects a color that inserts an unauthored shape into an overlay', async () => {
    const doc = document();
    const shape = layer('shape');
    Object.assign(shape, { type: 'decorative', zIndex: 1, payload: {
      shape: 'square', fillColor: 'none',
      color: '#ffffff"/><rect width="1080" height="1080" fill="#00ff00"/><path stroke="none',
    } });
    doc.pages[0].layers.push(shape);
    const result = await renderComposition(doc, photo, options);
    expect(result === null).toBe(true);
  });

  it.each([
    ['text', 'textColor'], ['text', 'backgroundColor'],
    ['question', 'backgroundColor'], ['question', 'textColor'],
    ['countdown', 'color'], ['countdown', 'textColor'],
    ['link', 'backgroundColor'], ['link', 'textColor'],
    ['hashtag', 'backgroundColor'], ['hashtag', 'textColor'],
    ['decorative', 'fillColor'],
  ])('refuses a paint-server reference in %s.%s instead of publishing a partial image', async (type, field) => {
    const doc = document();
    const overlay = layer('overlay');
    Object.assign(overlay, { type, zIndex: 1, payload: {
      text: 'Caption', shape: 'square', [field]: 'url(https://example.com/paint.svg#pattern)',
    } });
    doc.pages[0].layers.push(overlay);
    expect(await renderComposition(doc, photo, options)).toBeNull();
  });

  it.each(['color', 'gradient'])('refuses external paint in the %s background', async type => {
    const doc = document();
    Object.assign(doc.canvas.background, { type,
      value: type === 'color' ? 'url(#foreign)' : '#0000ff',
      gradientStops: [{ position: 0, color: '#0000ff' }, { position: 1, color: 'url(#foreign)' }],
    });
    expect(await renderComposition(doc, photo, options)).toBeNull();
    expect(fetchMedia).not.toHaveBeenCalled();
  });

  it('preserves a valid translucent authored color over receipt-bound media', async () => {
    const doc = document(); const shape = layer('shape');
    Object.assign(shape, { type: 'decorative', zIndex: 1,
      payload: { shape: 'square', fillColor: 'rgba(0,255,0,0.5)', color: 'transparent' } });
    doc.pages[0].layers.push(shape);
    const result = await renderComposition(doc, photo, options);
    expect(result).not.toBeNull();
    const { data, info } = await sharp(result!.buffer).raw().toBuffer({ resolveWithObject: true });
    const pixel = [...data.subarray((540 * info.width + 540) * info.channels, (540 * info.width + 540) * info.channels + 3)];
    expect(pixel[0]).toBeGreaterThan(120); expect(pixel[0]).toBeLessThan(140);
    expect(pixel[1]).toBeGreaterThan(120); expect(pixel[1]).toBeLessThan(140);
    expect(pixel[2]).toBeLessThan(10);
  });

  it('resolves registry blur and mask sources while retaining the receipt allowlist', async () => {
    const doc = { ...document(), assetRegistry: { bg: { uri: background }, cutout: { uri: mask } } };
    Object.assign(doc.canvas.background, { type: 'blur', value: '#1a1a1a', blurAssetId: 'bg', blurRadius: 10 });
    Object.assign(doc.pages[0].layers[0], { maskRef: 'cutout' });
    const result = await renderComposition(doc, photo, options);
    expect(result?.contentType).toBe('image/jpeg');
    expect(fetchMedia.mock.calls.map(([request]) => request.url)).toEqual([background, photo, mask]);
    fetchMedia.mockClear();
    expect(await renderComposition(doc, photo)).toBeNull();
    expect(fetchMedia).not.toHaveBeenCalled();
  });

  it('refuses video backgrounds unsupported by the current video compositor', async () => {
    const doc = document(); doc.canvas.background = { type: 'gradient', value: '#0000ff' };
    doc.pages[0].layers[0].payload.mediaType = 'video';
    expect(await renderComposition(doc, photo, options)).toBeNull();
    expect(fetchMedia).not.toHaveBeenCalled();
  });

  describe('sticker chrome follows the theme the document was composed in', () => {
    // A mention pill centred on a full-canvas photo; the sample point sits inside the pill,
    // left of the handle text, so it reads the card surface and nothing else.
    const withMention = (chromeTheme?: string) => {
      const doc = document();
      if (chromeTheme !== undefined) Object.assign(doc.canvas, { chromeTheme });
      doc.pages[0].layers.push({ id: 'mention', type: 'mention', hidden: false, opacity: 1,
        x: 0.5, y: 0.5, width: 0.6, height: 0.12, scale: 1, rotation: 0, zIndex: 1,
        payload: { username: 'a' } } as never);
      return doc;
    };
    const surfaceAt = async (chromeTheme?: string) => {
      const result = await renderComposition(withMention(chromeTheme), photo, options);
      expect(result).not.toBeNull();
      const { data, info } = await sharp(result!.buffer).raw().toBuffer({ resolveWithObject: true });
      const offset = (540 * info.width + 260) * info.channels;
      return [data[offset]!, data[offset + 1]!, data[offset + 2]!];
    };
    const near = (actual: number[], hex: string) => {
      const expected = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      actual.forEach((channel, i) => expect(Math.abs(channel - expected[i]!)).toBeLessThanOrEqual(6));
    };

    it('carries the published token values for both themes', async () => {
      // The renderer's palette is a copy of the compiled tokens; drift would publish chrome the app never shows.
      const color = await loadThemeTokens();
      for (const theme of ['dark', 'light'] as const) {
        const token = color[theme];
        const palette = stickerChromePalette(theme);
        expect({ ...palette }).toEqual({
          surface: token.surface, surfaceAlt: token.surfaceAlt, border: token.border,
          text: token.textPrimary, textSecondary: token.textSecondary, textMuted: token.textMuted,
          brand: token.brand, success: token.success, successSubtle: token.successSubtle,
          successBorder: token.successBorder, successText: token.successText, dangerText: token.dangerText,
        });
      }
    });

    it('paints the light surface for a document composed in the light theme', async () => {
      near(await surfaceAt('light'), '#F5F5F5');
    });

    it('paints the dark surface for a dark document, a legacy document and an unknown value', async () => {
      near(await surfaceAt('dark'), '#141414');
      near(await surfaceAt(undefined), '#141414');
      near(await surfaceAt('sepia'), '#141414');
    });
  });
});
