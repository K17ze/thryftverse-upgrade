import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { renderDrawingLayer } from '../lib/media/drawingRenderer.js';

const stroke = (tool = 'pen') => ({ tool, color: '#ff0000', width: 10, sourceWidth: 100, opacity: 1,
  points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] });
const layer = (strokes: unknown[]) => ({ width: 1, height: 1, scale: 1, opacity: 1, payload: { strokes, opacity: 1 } });
async function pixels(buffer: Buffer) { return sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); }
describe('real drawing pixel rendering', () => {
  it.each([['pen', 1], ['marker', 0.6], ['highlighter', 0.3]] as const)('retains %s brush and user opacity', async (tool, factor) => {
    const result = await pixels(await renderDrawingLayer(layer([{ ...stroke(tool), opacity: 0.5 }]), 100, 100));
    expect(result.data[(50 * 100 + 50) * 4 + 3]).toBeCloseTo(Math.round(255 * 0.5 * factor), -1);
  });
  it('erases earlier ink while preserving later ink and the underlying media', async () => {
    const eraser = { ...stroke('eraser'), width: 10, points: [{ x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }] };
    const png = await renderDrawingLayer(layer([stroke(), eraser]), 100, 100);
    const result = await pixels(png);
    expect(result.data[(50 * 100 + 50) * 4 + 3]).toBe(0);
    expect(result.data[(50 * 100 + 30) * 4 + 3]).toBe(255);
    const base = await sharp({ create: { width: 100, height: 100, channels: 4, background: '#0000ff' } })
      .composite([{ input: png }]).raw().toBuffer();
    expect([...base.subarray((50 * 100 + 50) * 4, (50 * 100 + 50) * 4 + 4)]).toEqual([0, 0, 255, 255]);
    const repainted = await pixels(await renderDrawingLayer(layer([stroke(), eraser,
      { ...stroke(), color: '#00ff00', width: 4 }]), 100, 100));
    expect(repainted.data[(50 * 100 + 50) * 4 + 1]).toBe(255);
  });
  it('scales the authored brush width with output resolution', async () => {
    const small = await pixels(await renderDrawingLayer(layer([stroke()]), 100, 100));
    const large = await pixels(await renderDrawingLayer(layer([stroke()]), 300, 300));
    const thickness = (image: typeof small) => Array.from({ length: image.info.height }, (_, y) =>
      image.data[(y * image.info.width + image.info.width / 2) * 4 + 3]).filter(a => a > 127).length;
    expect(thickness(large)).toBe(thickness(small) * 3);
  });
  it('applies layer alpha once after overlapping strokes and renders neon halos', async () => {
    const doc = layer([stroke(), stroke()]); doc.opacity = 0.5;
    const result = await pixels(await renderDrawingLayer(doc, 100, 100));
    expect(result.data[(50 * 100 + 50) * 4 + 3]).toBe(128);
    const neon = await pixels(await renderDrawingLayer(layer([stroke('neon')]), 100, 100));
    expect(neon.data[(50 * 100 + 50) * 4 + 3]).toBe(255);
    expect(neon.data[(38 * 100 + 50) * 4 + 3]).toBeGreaterThan(0);
    expect(neon.data[(38 * 100 + 50) * 4 + 3]).toBeLessThan(100);
  });
  it('renders a tap and produces identical bytes for an unchanged curve', async () => {
    const tap = await pixels(await renderDrawingLayer(layer([{ ...stroke(), points: [{ x: 0.5, y: 0.5 }] }]), 100, 100));
    expect(tap.data[(50 * 100 + 50) * 4 + 3]).toBeGreaterThan(200);
    const curve = layer([{ ...stroke(), points: [{ x: 0.2, y: 0.8 }, { x: 0.5, y: 0.2 }, { x: 0.8, y: 0.8 }] }]);
    expect(await renderDrawingLayer(curve, 100, 100)).toEqual(await renderDrawingLayer(curve, 100, 100));
  });
  it.each([{ tool: 'emoji' }, { sourceWidth: 0 }, { points: [{}] }])('refuses invalid or unsupported brush input %j', async invalid => {
    await expect(renderDrawingLayer(layer([{ ...stroke(), ...invalid }]), 100, 100)).rejects.toThrow();
  });
});
