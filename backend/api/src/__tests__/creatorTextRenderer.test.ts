import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { renderAuthoredText, type AuthoredTextLayer } from '../lib/media/creatorTextRenderer.js';

const layer = (): AuthoredTextLayer => ({ width: 0.8, height: 0.4, scale: 1, opacity: 1,
  payload: { text: 'Your words', textStyle: 'clean', fontReferenceWidth: 360, fontFamilyId: 'Inter_400Regular',
    fontSize: 24, lineHeight: 1.3, letterSpacing: 0, textColor: '#ffffff', alignment: 'center', opacity: 1 } });
async function alphaBounds(buffer: Buffer) {
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  let minX = info.width, maxX = -1, minY = info.height, maxY = -1, visible = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[(y * info.width + x) * info.channels + 3]! > 30) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); visible++;
    }
  }
  return { width: maxX - minX + 1, height: maxY - minY + 1, minX, maxX, minY, maxY, visible };
}

describe('authored text server pixels', () => {
  it('scales actual glyphs with output resolution rather than keeping device point size', async () => {
    const small = await alphaBounds(await renderAuthoredText(layer(), 360, 450));
    const large = await alphaBounds(await renderAuthoredText(layer(), 1080, 1350));
    expect(small.visible).toBeGreaterThan(100);
    expect(large.width / small.width).toBeGreaterThan(2.8);
    expect(large.width / small.width).toBeLessThan(3.2);
    expect(large.height / small.height).toBeGreaterThan(2.7);
  });

  it('wraps multiline content within the authored layer instead of exporting one long line', async () => {
    const single = await alphaBounds(await renderAuthoredText(layer(), 360, 450));
    const wrapped = layer(); wrapped.width = 0.35;
    wrapped.payload.text = 'Your words\nAnother line';
    const bounds = await alphaBounds(await renderAuthoredText(wrapped, 360, 450));
    expect(bounds.width).toBeLessThanOrEqual(126);
    expect(bounds.height).toBeGreaterThan(single.height * 2);
  });

  it('uses real selected faces and deterministic bytes while honoring spacing and underline', async () => {
    const doc = layer(); const regular = await renderAuthoredText(doc, 360, 450);
    expect(await renderAuthoredText(doc, 360, 450)).toEqual(regular);
    doc.payload.fontFamilyId = 'Inter_700Bold_Italic';
    expect(await renderAuthoredText(doc, 360, 450)).not.toEqual(regular);
    doc.payload.fontFamilyId = 'Inter_400Regular'; doc.payload.letterSpacing = 2;
    expect((await alphaBounds(await renderAuthoredText(doc, 360, 450))).width)
      .toBeGreaterThan((await alphaBounds(regular)).width);
    doc.payload.letterSpacing = 0; doc.payload.underline = true;
    expect(await renderAuthoredText(doc, 360, 450)).not.toEqual(regular);
  });

  it('rejects unregistered font paths and escapes markup as literal user content', async () => {
    const doc = layer(); doc.payload.fontFamilyId = '../../../outside';
    await expect(renderAuthoredText(doc, 360, 450)).rejects.toThrow('font is unavailable');
    doc.payload.fontFamilyId = 'Inter_400Regular'; doc.payload.text = '<span foreground="red">Your words</span>';
    expect((await alphaBounds(await renderAuthoredText(doc, 360, 450))).visible).toBeGreaterThan(100);
  });
  it('rejects an undersized authoring reference before it can inflate glyph allocations', async () => {
    const doc = layer(); doc.payload.fontReferenceWidth = 0.000001;
    await expect(renderAuthoredText(doc, 1080, 1350)).rejects.toThrow('authoring width');
  });

  it('retains an outline when the fill is transparent and applies opacity once', async () => {
    const doc = layer(); doc.payload.fill = { r: 1, g: 1, b: 1, a: 0 };
    doc.payload.stroke = { color: { r: 1, g: 0, b: 0, a: 1 }, width: 2 };
    const pixels = await alphaBounds(await renderAuthoredText(doc, 360, 450));
    expect(pixels.visible).toBeGreaterThan(100);
    doc.opacity = 0.5; doc.payload.opacity = 0.5;
    const { data, info } = await sharp(await renderAuthoredText(doc, 360, 450)).raw().toBuffer({ resolveWithObject: true });
    let max = 0; for (let i = 3; i < data.length; i += info.channels) max = Math.max(max, data[i]!);
    expect(max).toBeGreaterThanOrEqual(60); expect(max).toBeLessThanOrEqual(65);
  });
});
