import { describe, expect, it } from 'vitest';
import { simplifyStrokePoints, STROKE_SIMPLIFY_TOLERANCE } from './drawingSmoothing';

describe('simplifyStrokePoints', () => {
  it('returns a copy of 0–2 point inputs unchanged', () => {
    expect(simplifyStrokePoints([])).toEqual([]);
    const one = [{ x: 5, y: 5 }];
    const two = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    expect(simplifyStrokePoints(one)).toEqual(one);
    expect(simplifyStrokePoints(two)).toEqual(two);
    expect(simplifyStrokePoints(one)).not.toBe(one);
  });

  it('always preserves the first and last point', () => {
    const points = Array.from({ length: 40 }, (_, i) => ({ x: i * 4, y: Math.sin(i / 4) * 30 }));
    const simplified = simplifyStrokePoints(points);
    expect(simplified[0]).toEqual(points[0]);
    expect(simplified[simplified.length - 1]).toEqual(points[points.length - 1]);
  });

  it('drops collinear midpoints on a straight stroke', () => {
    const points = Array.from({ length: 50 }, (_, i) => ({ x: i * 3, y: i * 3 }));
    expect(simplifyStrokePoints(points)).toEqual([points[0], points[points.length - 1]]);
  });

  it('keeps corners that exceed the tolerance', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 50, y: 0 },
      { x: 50, y: 50 },
      { x: 100, y: 50 },
    ];
    expect(simplifyStrokePoints(points)).toEqual(points);
  });

  it('removes sub-tolerance jitter but keeps the macro shape', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 0.5 },   // jitter
      { x: 20, y: -0.4 },  // jitter
      { x: 30, y: 0.3 },   // jitter
      { x: 40, y: 0 },
      { x: 40, y: 40 },    // real corner
      { x: 80, y: 40 },
    ];
    const simplified = simplifyStrokePoints(points);
    expect(simplified).toContainEqual({ x: 40, y: 40 });
    expect(simplified.length).toBeLessThan(points.length);
    expect(simplified[0]).toEqual(points[0]);
  });

  it('returns a subset of the input in original order — no invented points', () => {
    const points = Array.from({ length: 80 }, (_, i) => ({
      x: i * 5,
      y: Math.sin(i / 3) * 40 + Math.cos(i / 7) * 10,
    }));
    const simplified = simplifyStrokePoints(points);
    let cursor = 0;
    for (const point of simplified) {
      const found = points.indexOf(point, cursor);
      expect(found).toBeGreaterThanOrEqual(cursor);
      cursor = found + 1;
    }
  });

  it('respects a larger tolerance', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 8 },   // 8px off the chord
      { x: 20, y: 0 },
    ];
    expect(simplifyStrokePoints(points, 2).length).toBe(3);
    expect(simplifyStrokePoints(points, 10).length).toBe(2);
  });

  it('handles strokes that backtrack over themselves', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 50, y: 0 },   // backtrack — a real direction change
      { x: 0, y: 0 },
    ];
    const simplified = simplifyStrokePoints(points);
    expect(simplified.length).toBeGreaterThanOrEqual(3);
  });

  it('survives very long strokes without recursion', () => {
    const points = Array.from({ length: 20000 }, (_, i) => ({ x: i, y: (i % 20) * 2 }));
    expect(() => simplifyStrokePoints(points)).not.toThrow();
  });

  it('ships a sub-pixel-render tolerance the spline already hides', () => {
    expect(STROKE_SIMPLIFY_TOLERANCE).toBeGreaterThan(0);
    expect(STROKE_SIMPLIFY_TOLERANCE).toBeLessThan(2);
  });
});
