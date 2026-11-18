import { describe, expect, it } from 'vitest';
import { canvasItemHalfExtents, clampCanvasItemCenter, clampCanvasItemPosition } from './canvasGeometry';

describe('canvasItemHalfExtents', () => {
  it('preserves the media box extents when unrotated', () => {
    expect(canvasItemHalfExtents(120, 80, 1, 0)).toEqual({ halfWidth: 60, halfHeight: 40 });
  });

  it('swaps the extents for a quarter-turn', () => {
    const footprint = canvasItemHalfExtents(120, 80, 1, 90);
    expect(footprint.halfWidth).toBeCloseTo(40);
    expect(footprint.halfHeight).toBeCloseTo(60);
  });

  it('accounts for scale and diagonal rotation', () => {
    const footprint = canvasItemHalfExtents(100, 100, 2, 45);
    expect(footprint.halfWidth).toBeCloseTo(Math.SQRT2 * 100);
    expect(footprint.halfHeight).toBeCloseTo(Math.SQRT2 * 100);
  });
});

describe('clampCanvasItemCenter', () => {
  it('keeps the full footprint inside the board', () => {
    expect(clampCanvasItemCenter(2, 300, 40)).toBe(40);
    expect(clampCanvasItemCenter(298, 300, 40)).toBe(260);
  });

  it('centers an item when its footprint is larger than the board', () => {
    expect(clampCanvasItemCenter(280, 300, 180)).toBe(150);
  });

  it('uses the rotated footprint when clamping a canvas position', () => {
    const position = clampCanvasItemPosition(10, 10, 300, 300, 120, 80, 1, 90);
    expect(position.x).toBeCloseTo(40);
    expect(position.y).toBe(60);
  });
});
