import { describe, expect, it } from 'vitest';
import { buildCaptionHighlightPath } from '../../../../modules/thryft-media-export/src/captionHighlightPath';

const OPTS = { cornerRadius: 4, alignment: 'center' as const, snapUnit: 4 };

const arcs = (d: string, sweep: 0 | 1) => (d.match(new RegExp(`A\\S+ \\S+ 0 0 ${sweep} `, 'g')) ?? []).length;

describe('buildCaptionHighlightPath', () => {
  it('returns an empty path for no lines', () => {
    expect(buildCaptionHighlightPath([], OPTS)).toBe('');
  });

  it('traces a rounded rectangle for a single line', () => {
    const d = buildCaptionHighlightPath([{ left: 10, top: 10, right: 90, bottom: 30 }], OPTS);
    expect(d).toContain('Z');
    // Four convex corners, no concave step corners.
    expect(arcs(d, 1)).toBe(4);
    expect(arcs(d, 0)).toBe(0);
  });

  it('joins equal-width lines into one silhouette without step corners', () => {
    const d = buildCaptionHighlightPath([
      { left: 10, top: 10, right: 90, bottom: 30 },
      { left: 10, top: 30, right: 90, bottom: 50 },
    ], OPTS);
    expect(arcs(d, 1)).toBe(4);
    expect(arcs(d, 0)).toBe(0);
  });

  it('rounds the step where a following line is much wider', () => {
    const d = buildCaptionHighlightPath([
      { left: 30, top: 10, right: 70, bottom: 30 },
      { left: 10, top: 30, right: 90, bottom: 50 },
    ], OPTS);
    // Outer 4 convex corners + 2 convex on the wider line's shoulders,
    // 2 concave at the step transitions (one per edge).
    expect(arcs(d, 1)).toBe(6);
    expect(arcs(d, 0)).toBe(2);
  });

  it('rounds the step where a following line is much narrower', () => {
    const d = buildCaptionHighlightPath([
      { left: 10, top: 10, right: 90, bottom: 30 },
      { left: 30, top: 30, right: 70, bottom: 50 },
    ], OPTS);
    expect(arcs(d, 1)).toBe(6);
    expect(arcs(d, 0)).toBe(2);
  });

  it('equalizes widths that differ by less than the snap tolerance', () => {
    // Center alignment → tolerance = 4 * snapUnit = 16. 8 < 16 → snapped.
    const snapped = buildCaptionHighlightPath([
      { left: 10, top: 10, right: 90, bottom: 30 },
      { left: 14, top: 30, right: 86, bottom: 50 },
    ], OPTS);
    const equal = buildCaptionHighlightPath([
      { left: 10, top: 10, right: 90, bottom: 30 },
      { left: 10, top: 30, right: 90, bottom: 50 },
    ], OPTS);
    expect(snapped).toBe(equal);
  });

  it('keeps real stairs beyond the snap tolerance', () => {
    const d = buildCaptionHighlightPath([
      { left: 10, top: 10, right: 110, bottom: 30 },
      { left: 10, top: 30, right: 80, bottom: 50 },
    ], OPTS);
    // 30px narrower (beyond 16 tolerance) → genuine step on the right edge;
    // left edges are equal so only one concave corner exists.
    expect(arcs(d, 0)).toBe(1);
  });

  it('clamps the corner radius to the smallest line half-extent', () => {
    const d = buildCaptionHighlightPath([{ left: 0, top: 0, right: 6, bottom: 30 }],
      { ...OPTS, cornerRadius: 20 });
    expect(d).toContain('A3 3');
  });
});
