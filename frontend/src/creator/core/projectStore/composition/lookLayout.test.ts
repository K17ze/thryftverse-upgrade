import { describe, expect, it } from 'vitest';

import { computeLookLayout } from './operations';
import { LOOK_DEFAULT_ASPECT_RATIO } from './constants';
import type { CreatorLayer } from './layers';

function mediaLayer(id: string): CreatorLayer {
  return {
    type: 'media',
    id,
    x: 0.5,
    y: 0.5,
    width: 1,
    height: 1,
    scale: 1,
    rotation: 0,
    zIndex: 0,
    locked: false,
    hidden: false,
    opacity: 1,
    payload: { mediaUri: `file:///${id}.jpg`, mediaType: 'image', contentFit: 'cover', opacity: 1 },
  } as CreatorLayer;
}

/** The layer box's aspect in real pixels: (w·canvasW)/(h·canvasH). */
const pixelAspect = (layer: CreatorLayer) =>
  (layer.width / layer.height) * LOOK_DEFAULT_ASPECT_RATIO;

const LANDSCAPE = { width: 1600, height: 900 }; // 16:9  ≈ 1.778
const PORTRAIT = { width: 1080, height: 1920 }; // 9:16  = 0.5625
const SQUARE = { width: 1000, height: 1000 };   // 1:1   = 1

describe('computeLookLayout with mediaSourceDims', () => {
  it('fits a landscape hero inside the 0.9×0.9 cell at natural aspect', () => {
    const [hero] = computeLookLayout([mediaLayer('a')], [LANDSCAPE]);
    expect(hero.x).toBe(0.5);
    expect(hero.y).toBe(0.5);
    expect(hero.width).toBeCloseTo(0.9, 5);
    expect(hero.height).toBeCloseTo((0.9 * 0.8) / (16 / 9), 5); // ≈ 0.405
    // In canvas terms the box is wider than it is tall — not a square.
    expect(hero.width).toBeGreaterThan(hero.height);
    // The box matches the image aspect so cover crops nothing.
    expect(pixelAspect(hero)).toBeCloseTo(16 / 9, 3);
  });

  it('height-limits a portrait image taller than the cell', () => {
    const [hero] = computeLookLayout([mediaLayer('a')], [PORTRAIT]);
    expect(hero.height).toBeCloseTo(0.9, 5);
    expect(hero.width).toBeCloseTo((0.9 * (9 / 16)) / 0.8, 5); // ≈ 0.633
    expect(pixelAspect(hero)).toBeCloseTo(9 / 16, 3);
  });

  it('keeps a square image at the full cell width (square in pixels)', () => {
    const [hero] = computeLookLayout([mediaLayer('a')], [SQUARE]);
    expect(hero.width).toBeCloseTo(0.9, 5);
    expect(hero.height).toBeCloseTo(0.9 * 0.8, 5);
    expect(pixelAspect(hero)).toBeCloseTo(1, 3);
  });

  it('leaves a canvas-ratio image at the full cell', () => {
    const [hero] = computeLookLayout([mediaLayer('a')], [{ width: 800, height: 1000 }]);
    expect(hero.width).toBeCloseTo(0.9, 5);
    expect(hero.height).toBeCloseTo(0.9, 5);
  });

  it('fits each layer to its own dims in a multi-select pair', () => {
    const [a, b] = computeLookLayout(
      [mediaLayer('a'), mediaLayer('b')],
      [LANDSCAPE, PORTRAIT],
    );
    // Both cells stay 0.44×0.8 centered at x=0.27/0.73 — only the boxes
    // inside the cells shrink to natural aspect.
    expect(a.x).toBe(0.27);
    expect(b.x).toBe(0.73);
    expect(pixelAspect(a)).toBeCloseTo(16 / 9, 3);
    expect(pixelAspect(b)).toBeCloseTo(9 / 16, 3);
    // Pair cells are narrow (real aspect 0.44): both images are wider
    // than the cell, so both keep the cell width and shrink in height.
    expect(a.width).toBeCloseTo(0.44, 5);
    expect(a.height).toBeCloseTo((0.44 * 0.8) / (16 / 9), 5);
    expect(b.width).toBeCloseTo(0.44, 5);
    expect(b.height).toBeCloseTo((0.44 * 0.8) / (9 / 16), 5);
  });

  it('keeps the cell box for layers without dims while fitting the rest', () => {
    const [a, b, c] = computeLookLayout(
      [mediaLayer('a'), mediaLayer('b'), mediaLayer('c')],
      [LANDSCAPE, undefined, SQUARE],
    );
    expect(pixelAspect(a)).toBeCloseTo(16 / 9, 3);
    // No dims → the original triad cell is untouched.
    expect(b).toMatchObject({ x: 0.82, y: 0.26, width: 0.28, height: 0.44 });
    expect(pixelAspect(c)).toBeCloseTo(1, 3);
    expect(c.x).toBe(0.82);
    expect(c.y).toBe(0.74);
  });

  it('produces the legacy geometry when dims are absent entirely', () => {
    const four = [mediaLayer('a'), mediaLayer('b'), mediaLayer('c'), mediaLayer('d')];
    expect(computeLookLayout(four)).toEqual(computeLookLayout(four, [undefined, undefined, undefined, undefined]));
    const [hero] = computeLookLayout([mediaLayer('a')]);
    expect(hero).toMatchObject({ width: 0.9, height: 0.9, x: 0.5, y: 0.5 });
    const pair = computeLookLayout([mediaLayer('a'), mediaLayer('b')]);
    expect(pair[0]).toMatchObject({ width: 0.44, height: 0.8 });
    expect(pair[1]).toMatchObject({ width: 0.44, height: 0.8 });
  });

  it('ignores unusable dims', () => {
    const [hero] = computeLookLayout([mediaLayer('a')], [{ width: 0, height: 900 }]);
    expect(hero).toMatchObject({ width: 0.9, height: 0.9 });
  });
});
