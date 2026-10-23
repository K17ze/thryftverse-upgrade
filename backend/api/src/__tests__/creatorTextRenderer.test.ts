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
async function maximumAlpha(buffer: Buffer) {
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  let max = 0;
  for (let i = 3; i < data.length; i += info.channels) max = Math.max(max, data[i]!);
  return max;
}
async function colorCoverage(buffer: Buffer) {
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  const result = { red: { count: 0, maxAlpha: 0, maxX: -1 }, green: { count: 0, maxAlpha: 0, maxX: -1 }, blue: { count: 0, maxAlpha: 0, maxX: -1 } };
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * info.channels;
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!, a = data[i + 3]!;
    const key = r > g * 1.5 && r > b * 1.5 ? 'red' : g > r * 1.5 && g > b * 1.5 ? 'green'
      : b > r * 1.5 && b > g * 1.5 ? 'blue' : null;
    if (!key || a <= 20) continue;
    result[key].count++;
    result[key].maxAlpha = Math.max(result[key].maxAlpha, a);
    result[key].maxX = Math.max(result[key].maxX, x);
  }
  return result;
}
async function maximumColorAlpha(buffer: Buffer, selected: 'red' | 'green' | 'blue') {
  const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true });
  let max = 0;
  for (let i = 0; i + info.channels <= data.length; i += info.channels) {
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    if ((selected === 'red' && r > g * 1.5 && r > b * 1.5)
      || (selected === 'green' && g > r * 1.5 && g > b * 1.5)
      || (selected === 'blue' && b > r * 1.5 && b > g * 1.5)) max = Math.max(max, data[i + 3]!);
  }
  return max;
}

describe('authored text server pixels', () => {
  it('scales legacy text content with layer.scale — the canvas scales every text layer\'s content, not just the box', async () => {
    // Legacy layers (no fontReferenceWidth) get their typography from the
    // published preset; layerScalesContent() makes the canvas scale the
    // whole content view, so the export must scale the font the same way.
    const legacy = layer();
    delete legacy.payload.fontReferenceWidth;
    delete legacy.payload.fontFamilyId;
    delete legacy.payload.fontSize;
    const small = await alphaBounds(await renderAuthoredText({ ...legacy, scale: 1 }, 360, 450));
    const big = await alphaBounds(await renderAuthoredText({ ...legacy, scale: 2 }, 360, 450));
    expect(big.height).toBeGreaterThan(small.height * 1.5);
    expect(big.visible).toBeGreaterThan(small.visible * 1.5);
  });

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

  it('resolves a legacy layer to the published style preset, ignoring the numbers it carries', async () => {
    const legacy = { ...layer(), payload: { text: 'Your words', textColor: '#ffffff', fontSize: 48, lineHeight: 2.4 } };
    delete (legacy.payload as Record<string, unknown>).fontReferenceWidth;
    delete (legacy.payload as Record<string, unknown>).fontFamilyId;
    delete (legacy.payload as Record<string, unknown>).textStyle;

    const published = { ...layer(), payload: { text: 'Your words', textColor: '#ffffff',
      textStyle: 'clean', fontReferenceWidth: 360, fontFamilyId: 'Inter_400Regular',
      fontSize: 15, lineHeight: 1.35, letterSpacing: 0 } };

    // The same pixels the editor previews and the device export writes.
    expect(await renderAuthoredText(legacy, 360, 450)).toEqual(await renderAuthoredText(published, 360, 450));
    // And not the pixels its own stale numbers would have produced.
    const stale = { ...published, payload: { ...published.payload, fontSize: 48 } };
    expect(await renderAuthoredText(legacy, 360, 450)).not.toEqual(await renderAuthoredText(stale, 360, 450));
  });

  it.each(['bubble', 'deco', 'signature', 'poster', 'headline', 'editorial', 'handwritten', 'squeeze', 'compact'])(
    'renders the %s style with the face the published table names', async (textStyle) => {
      const doc = { ...layer(), payload: { text: 'Thrift finds', textColor: '#ffffff', textStyle } };
      const pixels = await alphaBounds(await renderAuthoredText(doc, 360, 450));
      expect(pixels.visible).toBeGreaterThan(200);

      const other = { ...doc, payload: { ...doc.payload, textStyle: textStyle === 'clean' ? 'poster' : 'clean' } };
      const otherPixels = await alphaBounds(await renderAuthoredText(other, 360, 450));
      // A style id that names a different typeface must not draw the same
      // pixels as another one: the faces differ, and so does their set width.
      expect(await renderAuthoredText(doc, 360, 450)).not.toEqual(await renderAuthoredText(other, 360, 450));
      expect(Math.abs(pixels.width - otherPixels.width)).toBeGreaterThan(2);
    },
  );

  it('refuses a style id the published table does not name', async () => {
    const doc = { ...layer(), payload: { ...layer().payload, textStyle: 'superclean' } };
    await expect(renderAuthoredText(doc, 360, 450)).rejects.toThrow('text style is unavailable');
  });

  it('carries the authored colour grammar into the glyphs', async () => {
    const green = { ...layer(), payload: { ...layer().payload, textColor: '#0f0' } };
    const pixels = await sharp(await renderAuthoredText(green, 360, 450)).raw().toBuffer({ resolveWithObject: true });
    let painted = 0;
    for (let i = 0; i + pixels.info.channels <= pixels.data.length; i += pixels.info.channels) {
      if (pixels.data[i + 3]! > 200 && pixels.data[i]! < 40 && pixels.data[i + 1]! > 200 && pixels.data[i + 2]! < 40) painted++;
    }
    expect(painted).toBeGreaterThan(300);

    // A trailing alpha is the colour's own alpha, not the layer's opacity.
    const translucent = { ...green, payload: { ...green.payload, textColor: '#00ff0080' } };
    const faded = await sharp(await renderAuthoredText(translucent, 360, 450)).raw().toBuffer({ resolveWithObject: true });
    let max = 0;
    for (let i = 3; i < faded.data.length; i += faded.info.channels) max = Math.max(max, faded.data[i]!);
    expect(max).toBeGreaterThanOrEqual(125);
    expect(max).toBeLessThanOrEqual(140);

    const malformed = { ...layer(), payload: { ...layer().payload, textColor: 'white' } };
    await expect(renderAuthoredText(malformed, 360, 450)).rejects.toThrow('text colour is unavailable');
    const corrupt = { ...layer(), payload: { ...layer().payload, textColor: '#ff00000' } };
    await expect(renderAuthoredText(corrupt, 360, 450)).rejects.toThrow('text colour is unavailable');
  });

  it('applies structured fill alpha once alongside layer and payload opacity', async () => {
    const opaque = layer();
    opaque.opacity = 0.8;
    opaque.payload.opacity = 0.6;
    opaque.payload.fill = { r: 0.2, g: 0.7, b: 0.4, a: 1 };
    // The legacy mirror conflicts deliberately: canonical structured fill
    // owns the glyph color and its alpha.
    opaque.payload.textColor = '#ff0000';

    const translucent = { ...opaque, payload: { ...opaque.payload,
      fill: { r: 0.2, g: 0.7, b: 0.4, a: 0.5 } } };
    const opaqueAlpha = await maximumAlpha(await renderAuthoredText(opaque, 360, 450));
    const translucentAlpha = await maximumAlpha(await renderAuthoredText(translucent, 360, 450));

    expect(opaqueAlpha).toBeGreaterThan(50);
    // Same glyphs and outer opacity: halving fill alpha should halve pixel
    // coverage. Applying the structured alpha twice produces roughly 25%.
    expect(translucentAlpha / opaqueAlpha).toBeCloseTo(0.5, 1);
  });

  it('renders selected UTF-16 color ranges over the base fill with range alpha applied once', async () => {
    const doc = layer();
    doc.payload.text = 'Base Red Blue';
    doc.payload.fill = { space: 'srgb', r: 0, g: 0.9, b: 0.1, a: 1 };
    doc.payload.colorRanges = [
      { start: 5, end: 8, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } },
      { start: 9, end: 13, fill: { space: 'srgb', r: 0, g: 0, b: 1, a: 0.5 } },
    ];
    const pixels = await colorCoverage(await renderAuthoredText(doc, 360, 450));
    expect(pixels.red.count).toBeGreaterThan(40);
    expect(pixels.green.count).toBeGreaterThan(40);
    expect(pixels.blue.count).toBeGreaterThan(40);
    expect(pixels.red.maxAlpha).toBeGreaterThan(200);
    expect(pixels.blue.maxAlpha).toBeGreaterThanOrEqual(125);
    expect(pixels.blue.maxAlpha).toBeLessThanOrEqual(130);

    doc.payload.colorRanges = [
      { start: 5, end: 8, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 0 } },
    ];
    const transparentRange = await colorCoverage(await renderAuthoredText(doc, 360, 450));
    expect(transparentRange.red.count).toBe(0);
    expect(transparentRange.green.count).toBeGreaterThan(40);

    doc.payload.colorRanges = [
      { start: 5, end: 8, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 0.001 } },
    ];
    const tinyAlpha = await maximumColorAlpha(await renderAuthoredText(doc, 360, 450), 'red');
    expect(tinyAlpha).toBeLessThanOrEqual(1);
  });

  it('segments source offsets before uppercase expansion and escapes each colored markup segment', async () => {
    const doc = layer();
    doc.payload.textStyle = 'compact';
    doc.payload.text = 'ßR';
    doc.payload.fill = { space: 'srgb', r: 0, g: 1, b: 0, a: 1 };
    doc.payload.colorRanges = [{ start: 1, end: 2, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } }];
    const pixels = await colorCoverage(await renderAuthoredText(doc, 360, 450));
    expect(pixels.green.count).toBeGreaterThan(20);
    expect(pixels.red.count).toBeGreaterThan(10);
    expect(pixels.red.maxX).toBeGreaterThan(pixels.green.maxX);

    doc.payload.text = '<tag> & text';
    doc.payload.colorRanges = [{ start: 0, end: 5, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } }];
    const escaped = await colorCoverage(await renderAuthoredText(doc, 360, 450));
    expect(escaped.red.count).toBeGreaterThan(20);
    expect(escaped.green.count).toBeGreaterThan(20);

    doc.payload.colorRanges = [{ start: 0.5, end: 4, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 1 } }];
    await expect(renderAuthoredText(doc, 360, 450)).rejects.toThrow('UTF-16 offset');
  });

  it('combines selected fill alpha with layer and payload opacity exactly once', async () => {
    const doc = layer();
    doc.opacity = 0.4;
    doc.payload.opacity = 0.6;
    doc.payload.text = 'Red Blue';
    doc.payload.fill = { space: 'srgb', r: 0, g: 0, b: 1, a: 1 };
    doc.payload.colorRanges = [{ start: 0, end: 3, fill: { space: 'srgb', r: 1, g: 0, b: 0, a: 0.5 } }];
    const pixels = await colorCoverage(await renderAuthoredText(doc, 360, 450));
    expect(pixels.red.count).toBeGreaterThan(20);
    expect(pixels.blue.count).toBeGreaterThan(20);
    expect(pixels.red.maxAlpha).toBeGreaterThanOrEqual(29);
    expect(pixels.red.maxAlpha).toBeLessThanOrEqual(32);
    expect(pixels.blue.maxAlpha).toBeGreaterThanOrEqual(59);
    expect(pixels.blue.maxAlpha).toBeLessThanOrEqual(63);
  });

  it('keeps an empty range list transparent while retaining a separately authored outline', async () => {
    const doc = layer();
    doc.payload.fill = { space: 'srgb', r: 1, g: 1, b: 1, a: 0 };
    doc.payload.colorRanges = [];
    expect((await alphaBounds(await renderAuthoredText(doc, 360, 450))).visible).toBe(0);
    doc.payload.stroke = { color: { r: 1, g: 0, b: 0, a: 1 }, width: 2 };
    expect((await alphaBounds(await renderAuthoredText(doc, 360, 450))).visible).toBeGreaterThan(100);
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
