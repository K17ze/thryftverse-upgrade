import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { renderDrawingLayer } from '../lib/media/drawingRenderer.js';

const stroke = (tool = 'pen') => ({ tool, color: '#ff0000', width: 10, sourceWidth: 100, opacity: 1,
  points: [{ x: 0.2, y: 0.5 }, { x: 0.8, y: 0.5 }] });
const layer = (strokes: unknown[]) => ({ width: 1, height: 1, scale: 1, opacity: 1, payload: { strokes, opacity: 1 } });
async function pixels(buffer: Buffer) { return sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true }); }
describe('real drawing pixel rendering', () => {
  it('retains pen brush and user opacity', async () => {
    const result = await pixels(await renderDrawingLayer(layer([{ ...stroke('pen'), opacity: 0.5 }]), 100, 100));
    expect(result.data[(50 * 100 + 50) * 4 + 3]).toBeCloseTo(128, -1);
  });
  // Stamped brushes texture the stroke, so a single pixel can sit in a
  // grain gap or an overlap — assert the row's ink statistics instead:
  // ink is present but less opaque than the pen's solid coverage, and the
  // highlighter's multiply-lightness keeps it well below the marker.
  it.each([['marker', 10, 120], ['highlighter', 5, 70]] as const)('retains %s brush and user opacity', async (tool, minMean, maxMean) => {
    const result = await pixels(await renderDrawingLayer(layer([{ ...stroke(tool), opacity: 0.5 }]), 100, 100));
    const row = Array.from({ length: 60 }, (_, x) => result.data[(50 * 100 + 20 + x) * 4 + 3]!);
    const nz = row.filter(a => a > 0);
    expect(nz.length).toBeGreaterThan(10);
    const mean = nz.reduce((a, b) => a + b, 0) / nz.length;
    expect(mean).toBeGreaterThan(minMean);
    expect(mean).toBeLessThan(maxMean);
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
    expect(neon.data[(38 * 100 + 50) * 4 + 3]).toBeLessThan(150);
  });
  it('renders a tap and produces identical bytes for an unchanged curve', async () => {
    const tap = await pixels(await renderDrawingLayer(layer([{ ...stroke(), points: [{ x: 0.5, y: 0.5 }] }]), 100, 100));
    expect(tap.data[(50 * 100 + 50) * 4 + 3]).toBeGreaterThan(200);
    const curve = layer([{ ...stroke(), points: [{ x: 0.2, y: 0.8 }, { x: 0.5, y: 0.2 }, { x: 0.8, y: 0.8 }] }]);
    expect(await renderDrawingLayer(curve, 100, 100)).toEqual(await renderDrawingLayer(curve, 100, 100));
  });
  // `tool: 'emoji'` is no longer in this list: emoji became a supported
  // tool, and a stroke whose emoji fields were never stored renders at the
  // documented defaults (pinned in emojiDrawingRenderer.test.ts — legacy
  // strokes must keep drawing, not refuse).
  it.each([{ sourceWidth: 0 }, { points: [{}] }])('refuses invalid or unsupported brush input %j', async invalid => {
    await expect(renderDrawingLayer(layer([{ ...stroke(), ...invalid }]), 100, 100)).rejects.toThrow();
  });
});

describe('brush graph rendering', () => {
  it('a neon stroke has a halo outside the core while a pen stroke does not', async () => {
    const horizontal = (tool: string) => ({ tool, color: '#ff0000', width: 10, sourceWidth: 100, opacity: 1,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] });
    // 200x200 layer, stroke width 20 px → core covers y=90..110. The halo
    // extends ~21 px + blur — a point 14 px off-centre (y=86) is outside the
    // core but inside the halo for neon, and empty for pen.
    const justOutsideCore = (114 * 200 + 100) * 4 + 3;
    const inHalo = (86 * 200 + 100) * 4 + 3;
    const neon = await pixels(await renderDrawingLayer(layer([horizontal('neon')]), 200, 200));
    const pen = await pixels(await renderDrawingLayer(layer([horizontal('pen')]), 200, 200));
    expect(neon.data[inHalo]!).toBeGreaterThan(0);
    expect(pen.data[inHalo]!).toBe(0);
    expect(neon.data[justOutsideCore]!).toBeGreaterThan(0);
    expect(pen.data[justOutsideCore]!).toBe(0);
  });

  it('marker and chalk strokes carry tooth (paper grain) — the stroke is not solid', async () => {
    const horizontal = (tool: string) => ({ tool, color: '#ff0000', width: 30, sourceWidth: 100, opacity: 1,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] });
    // A wide stroke has tooth gaps somewhere along the line; scan the centre
    // row for sub-opaque pixels inside the stroke band.
    for (const tool of ['marker', 'chalk']) {
      const img = await pixels(await renderDrawingLayer(layer([horizontal(tool)]), 400, 400));
      const row = 200 * 400 * 4;
      const alphas = Array.from({ length: 300 }, (_, x) => img.data[row + (50 + x) * 4 + 3]!);
      expect(Math.min(...alphas), tool).toBeLessThan(200);
      expect(Math.max(...alphas), tool).toBeGreaterThan(0);
    }
  });

  it('stamp brushes render textured elliptical stamps along the stroke', async () => {
    const horizontal = (tool: string) => ({ tool, color: '#ff0000', width: 30, sourceWidth: 100, opacity: 1,
      points: [{ x: 0.1, y: 0.5 }, { x: 0.9, y: 0.5 }] });
    for (const tool of ['marker', 'highlighter', 'chalk']) {
      const img = await pixels(await renderDrawingLayer(layer([horizontal(tool)]), 400, 400));
      const row = 200 * 400 * 4;
      const alphas = Array.from({ length: 300 }, (_, x) => img.data[row + (50 + x) * 4 + 3]!);
      // Ink present along the run…
      expect(Math.max(...alphas), tool).toBeGreaterThan(0);
      // …and texture/stamp gaps make some pixels less opaque than a solid fill.
      expect(Math.min(...alphas), tool).toBeLessThan(230);
    }
  });

  it('a single-point tap still stamps once for a textured brush', async () => {
    const tap = { tool: 'chalk', color: '#ff0000', width: 30, sourceWidth: 100, opacity: 1,
      points: [{ x: 0.5, y: 0.5 }] };
    const img = await pixels(await renderDrawingLayer(layer([tap]), 400, 400));
    expect(img.data[(200 * 400 + 200) * 4 + 3]!).toBeGreaterThan(0);
  });

  it('an unsupported tool still fails closed', async () => {
    await expect(renderDrawingLayer(layer([{ ...stroke(), tool: 'spray' }]), 100, 100)).rejects.toThrow();
  });
});
