import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { renderDrawingLayer } from '../lib/media/drawingRenderer.js';
import { DEFAULT_EMOJI_CHARACTER, DEFAULT_EMOJI_ROTATION_RANGE, DEFAULT_EMOJI_STAMP_JITTER, DEFAULT_EMOJI_STAMP_SIZE, DEFAULT_EMOJI_STAMP_SPACING } from '../lib/media/drawingDefaults.js';
import { creatorEmojiArtwork } from '../lib/media/creatorEmojiArtwork.js';
import { layoutEmojiStamps } from '../lib/media/emojiStampLayout.js';

const stroke = (emoji = '🔥') => ({ tool: 'emoji', color: '#ffffff', width: 4, sourceWidth: 100,
  emoji, emojiSize: 32, emojiSpacing: 48, emojiJitter: 0, emojiRotation: 0, opacity: 1,
  emojiArtworkId: 'twemoji-17.0.3', points: [{ x: 0.5, y: 0.5 }] });
const layer = (strokes: unknown[]) => ({ width: 1, height: 1, scale: 1, opacity: 1, payload: { strokes, opacity: 1 } });
const pixels = async (buffer: Buffer) => sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const catalog = JSON.parse(readFileSync(new URL('../../assets/creator-emoji/catalog.json', import.meta.url), 'utf8')) as {
  assets: Record<string, { width: number; height: number }>
};

describe('emoji drawing with real bundled vector pixels', () => {
  it('renders sub-four-pixel authored spacing identically to explicitly placed tap stamps', async () => {
    const line = { ...stroke(), sourceWidth: 20, emojiSize: 2, emojiSpacing: 2,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] };
    const taps = Array.from({ length: 9 }, (_, index) => ({ ...line, points: [{ x: (2 + index * 2) / 20, y: 0.5 }] }));
    const actual = await pixels(await renderDrawingLayer(layer([line]), 20, 20));
    const expected = await pixels(await renderDrawingLayer(layer(taps), 20, 20));
    expect(actual.data).toEqual(expected.data);
    expect(actual.data.some((value, index) => index % 4 === 3 && value > 0)).toBe(true);
  });
  it.each(Object.keys(catalog.assets))('renders the exposed %s brush artwork as visible RGBA pixels', async emoji => {
    const result = await pixels(await renderDrawingLayer(layer([stroke(emoji)]), 100, 100));
    const visible = Array.from({ length: result.data.length / 4 }, (_, i) => result.data[i * 4 + 3]).filter(alpha => alpha > 0);
    expect(visible.length).toBeGreaterThan(50);
    expect(visible.length).toBeLessThanOrEqual(32 * 32);
  });
  it('retains full color, chosen alpha and deterministic output rather than substituting a font', async () => {
    const doc = layer([{ ...stroke(), opacity: 0.5 }]);
    const bytes = await renderDrawingLayer(doc, 100, 100);
    const { data } = await pixels(bytes);
    const rgba = Array.from({ length: data.length / 4 }, (_, i) => [...data.subarray(i * 4, i * 4 + 4)]).filter(pixel => pixel[3] > 0);
    // The shipped fire artwork uses #FFCC4D and #F4900C, not red.
    for (const color of [[255, 204, 77], [244, 144, 12]]) {
      expect(rgba.some(pixel => color.every((value, channel) => Math.abs(pixel[channel] - value) <= 3))).toBe(true);
    }
    expect(Math.max(...rgba.map(pixel => pixel[3]))).toBe(128);
    expect(await renderDrawingLayer(doc, 100, 100)).toEqual(bytes);
  });
  it('erases earlier emoji and permits later repaint in the same drawing buffer', async () => {
    const pen = { tool: 'pen', color: '#00ff00', width: 4, sourceWidth: 100,
      points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] };
    const eraser = { ...pen, tool: 'eraser', width: 10 };
    const result = await pixels(await renderDrawingLayer(layer([stroke(), eraser]), 100, 100));
    expect(result.data[(50 * 100 + 50) * 4 + 3]).toBe(0);
    const repainted = await pixels(await renderDrawingLayer(layer([stroke(), eraser, pen]), 100, 100));
    expect([...repainted.data.subarray((50 * 100 + 50) * 4, (50 * 100 + 50) * 4 + 4)]).toEqual([0, 255, 0, 255]);
  });
  it('preserves authored rotation, spacing, rectangular fit and partial clipping at the canvas boundary', async () => {
    const base = layer([stroke('🍉')]);
    const upright = await renderDrawingLayer(base, 100, 100);
    const rotated = await renderDrawingLayer(layer([{ ...stroke('🍉'), emojiRotation: 45 }]), 100, 100);
    expect(rotated).not.toEqual(upright);
    const clipped = await pixels(await renderDrawingLayer(layer([{ ...stroke(), points: [{ x: 0, y: 0.5 }] }]), 100, 100));
    expect(clipped.data.some(value => value > 0)).toBe(true);
    const stamps = layoutEmojiStamps([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 30 }], 20, 0, 32, 0, 0);
    const expected = [[0, 0], [20, 0], [30, 10], [30, 30]];
    expect(stamps).toHaveLength(expected.length);
    stamps.forEach((stamp, index) => { expect(stamp.x).toBeCloseTo(expected[index][0], 8);
      expect(stamp.y).toBeCloseTo(expected[index][1], 8); expect(stamp.rotation).toBe(0); });
  });
  it('draws a stroke whose emoji fields were never stored, at the same values the app draws it at', async () => {
    const stored = { tool: 'emoji', points: [{ x: 0.5, y: 0.5 }] };
    const bytes = await renderDrawingLayer(layer([stored]), 100, 100);
    const { data } = await pixels(bytes);
    const visible = Array.from({ length: data.length / 4 }, (_, i) => data[i * 4 + 3]).filter(alpha => alpha > 0);
    expect(visible.length).toBeGreaterThan(50);
    // Writing the recovery values out explicitly must produce the same pixels: the server recovers what the
    // app recovers, so a composition either side can publish what the other side can show.
    const explicit = { ...stored, emoji: DEFAULT_EMOJI_CHARACTER, emojiSize: DEFAULT_EMOJI_STAMP_SIZE,
      emojiSpacing: DEFAULT_EMOJI_STAMP_SPACING, emojiJitter: DEFAULT_EMOJI_STAMP_JITTER,
      emojiRotation: DEFAULT_EMOJI_ROTATION_RANGE };
    expect(await renderDrawingLayer(layer([explicit]), 100, 100)).toEqual(bytes);
    expect(await renderDrawingLayer(layer([{ ...stored, emoji: '' }]), 100, 100)).toEqual(bytes);
  });
  it('refuses an unknown asset version or key without selecting a request-controlled file', async () => {
    await expect(renderDrawingLayer(layer([{ ...stroke(), emojiArtworkId: '../untrusted' }]), 100, 100)).rejects.toThrow('version');
    expect(() => creatorEmojiArtwork('__proto__')).toThrow('unavailable');
  });
});
