import { describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { svgSolidColor } from '../lib/media/svgSolidColor.js';

describe('authored solid SVG colors', () => {
  it.each([
    ['#0f0', [0, 255, 0, 255]],
    ['#00ff0080', [0, 255, 0, 128]],
    ['rgba(0, 255, 0, 0.5)', [0, 255, 0, 128]],
    ['hsl(120, 100%, 50%)', [0, 255, 0, 255]],
    ['lime', [0, 255, 0, 255]],
    ['transparent', [0, 0, 0, 0]],
  ] as const)('renders the authored pixels for %s', async (color, expected) => {
    const safe = svgSolidColor(color, '#ffffff');
    const pixels = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">`
      + `<rect width="1" height="1" fill="${safe}"/></svg>`)).ensureAlpha().raw().toBuffer();
    expect([...pixels]).toEqual(expected);
  });

  it.each([
    'url(#foreign)', 'url(https://example.com/paint.svg#pattern)',
    'none', 'currentColor', 'inherit', 'notacolor', '#12', 'rgb(nope)',
    '#fff"/><rect width="100%" height="100%" fill="red',
    '#fff&#34; stroke=&#34;red', 'red\u0000', '', null, 1,
  ])('refuses unsupported paint without falling back: %s', color => {
    expect(() => svgSolidColor(color, '#ffffff')).toThrow();
  });

  it('allows absent optional colors and explicit unfilled decorative shapes', async () => {
    const color = svgSolidColor(undefined, '#ffffff');
    const noFill = svgSolidColor('none', '#ffffff', true);
    const pixels = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="3" height="3">`
      + `<rect width="3" height="3" fill="${noFill}" stroke="${color}"/></svg>`)).ensureAlpha().raw().toBuffer();
    expect(pixels[(1 * 3 + 1) * 4 + 3]).toBe(0);
    expect(pixels[3]).toBeGreaterThan(0);
  });
});
