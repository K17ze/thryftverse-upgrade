/**
 * Spatial sampling acceptance — criterion (a): the pixel read under the
 * finger matches the rendered pixel within 1/255 per channel on ≥10
 * sampled fixture points.
 *
 * The fixture is a synthetic RGBA snapshot with a known pixel at every
 * sampled location. "Within 1/255" is exact equality here: the sampler
 * reads bytes, it never interpolates, so any deviation would be a mapping
 * bug (wrong fit, off-by-one, DPR confusion) — which is precisely what
 * this gate exists to catch.
 */
import { describe, expect, it } from 'vitest';
import {
  createSnapshotSampler,
  sampledPixelToColor,
  type PixelSnapshot,
} from '../spatialSampling';

/**
 * Build a snapshot whose pixel at (x, y) encodes its own coordinates —
 * r = x, g = y, b = (x + y) mod 256, a = 255 — so every sampled value is
 * independently verifiable arithmetic, not a copied constant.
 */
function coordinateFixture(width: number, height: number): PixelSnapshot {
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      pixels[offset] = x % 256;
      pixels[offset + 1] = y % 256;
      pixels[offset + 2] = (x + y) % 256;
      pixels[offset + 3] = 255;
    }
  }
  return { pixels, width, height };
}

describe('createSnapshotSampler — 1:1 surface (no scaling)', () => {
  // Surface equals the image: identity mapping, the simplest exact case.
  const snapshot = coordinateFixture(64, 48);
  const sampler = createSnapshotSampler(snapshot, 64, 48);

  it('reads the exact fixture pixel at 12 sampled points', () => {
    // ≥10 fixture points across the frame, including the edges.
    const points: Array<[number, number]> = [
      [0, 0], [31, 23], [63, 47], [1, 1], [17, 40], [62, 0],
      [0, 47], [32, 24], [10, 10], [50, 5], [5, 30], [63, 23],
    ];
    expect(points.length).toBeGreaterThanOrEqual(10);
    for (const [x, y] of points) {
      const pixel = sampler.sampleAt(x + 0.5, y + 0.5);
      expect(pixel, `point (${x}, ${y})`).toEqual({
        r: x % 256,
        g: y % 256,
        b: (x + y) % 256,
        a: 255,
      });
    }
  });

  it('maps a surface point to the pixel area containing it (floor, not round)', () => {
    // 10.9 sits in pixel column 10; rounding would read column 11.
    expect(sampler.viewToImage(10.9, 20.2)).toEqual({ x: 10.9, y: 20.2 });
    expect(sampler.sampleAt(10.9, 20.2)).toEqual({ r: 10, g: 20, b: 30, a: 255 });
  });
});

describe('createSnapshotSampler — contain fit (letterboxed surface)', () => {
  // A 100x50 image centered in a 100x100 surface: 25px letterbox bands
  // top and bottom, scale 1.
  const snapshot = coordinateFixture(100, 50);
  const sampler = createSnapshotSampler(snapshot, 100, 100);

  it('reads exact pixels through the centered fit at 12 sampled points', () => {
    // Surface y = 25..75 is the image; image row = surface y - 25.
    const points: Array<[number, number, number, number]> = [
      // [surfaceX, surfaceY, expectedImageX, expectedImageY]
      [0.5, 25.5, 0, 0],
      [50.5, 50.5, 50, 25],
      [99.5, 74.5, 99, 49],
      [10.5, 30.5, 10, 5],
      [80.5, 70.5, 80, 45],
      [33.5, 60.5, 33, 35],
      [66.5, 40.5, 66, 15],
      [2.5, 74.5, 2, 49],
      [97.5, 25.5, 97, 0],
      [45.5, 55.5, 45, 30],
      [12.5, 66.5, 12, 41],
      [88.5, 33.5, 88, 8],
    ];
    expect(points.length).toBeGreaterThanOrEqual(10);
    for (const [sx, sy, ex, ey] of points) {
      const pixel = sampler.sampleAt(sx, sy);
      expect(pixel, `surface (${sx}, ${sy})`).toEqual({
        r: ex % 256,
        g: ey % 256,
        b: (ex + ey) % 256,
        a: 255,
      });
    }
  });

  it('rejects letterbox points instead of clamping to an edge pixel', () => {
    // The top and bottom bands show no image — a sample there is null.
    expect(sampler.sampleAt(50, 10)).toBeNull();
    expect(sampler.sampleAt(50, 90)).toBeNull();
    expect(sampler.viewToImage(50, 10)).toBeNull();
  });

  it('scales uniformly when the image is upscaled into the surface', () => {
    // 100x50 image in a 200x150 surface: scale 2, drawn 200x100, with
    // 25px letterbox bands top and bottom.
    const scaled = createSnapshotSampler(coordinateFixture(100, 50), 200, 150);
    // Surface (100.5, 25.5) → image (50.25, 0.25) → pixel (50, 0).
    expect(scaled.sampleAt(100.5, 25.5)).toEqual({ r: 50, g: 0, b: 50, a: 255 });
    // Surface (199.5, 124.5) → image (99.75, 49.75) → pixel (99, 49).
    expect(scaled.sampleAt(199.5, 124.5)).toEqual({ r: 99, g: 49, b: 148, a: 255 });
    // Letterbox remains null under scaling.
    expect(scaled.sampleAt(100, 10)).toBeNull();
    expect(scaled.sampleAt(100, 140)).toBeNull();
  });
});

describe('createSnapshotSampler — alpha and conversion', () => {
  it('reads the alpha channel as stored (no compositing invented)', () => {
    const pixels = new Uint8Array(4 * 4);
    // One translucent pixel at (1, 1): semi-transparent red.
    pixels[(1 * 2 + 1) * 4] = 255;
    pixels[(1 * 2 + 1) * 4 + 3] = 128;
    const sampler = createSnapshotSampler({ pixels, width: 2, height: 2 }, 2, 2);
    expect(sampler.sampleAt(1.5, 1.5)).toEqual({ r: 255, g: 0, b: 0, a: 128 });
  });

  it('converts a sampled pixel to the canonical 0..1 CreatorColor', () => {
    const color = sampledPixelToColor({ r: 255, g: 128, b: 0, a: 255 });
    expect(color.space).toBe('srgb');
    expect(color.r).toBeCloseTo(1, 5);
    expect(color.g).toBeCloseTo(128 / 255, 5);
    expect(color.b).toBe(0);
    expect(color.a).toBe(1);
  });
});

describe('createSnapshotSampler — invalid snapshots fail loudly', () => {
  it('throws on a buffer that does not match the dimensions', () => {
    expect(() =>
      createSnapshotSampler({ pixels: new Uint8Array(10), width: 2, height: 2 }, 10, 10),
    ).toThrow(/does not match/);
  });

  it('throws on non-positive dimensions', () => {
    expect(() =>
      createSnapshotSampler({ pixels: new Uint8Array(0), width: 0, height: 4 }, 10, 10),
    ).toThrow(/positive/);
    expect(() =>
      createSnapshotSampler({ pixels: new Uint8Array(16), width: 2, height: 2 }, 0, 10),
    ).toThrow(/positive/);
  });
});