import { describe, expect, it } from 'vitest';
import { collageSlots } from './collageSlots';

/**
 * The board-cover collage must tile its box exactly — a hole or an overlap
 * is a visible seam defect on the surface where the board IS the object.
 * These assertions check the geometry a person would see: full coverage,
 * uniform seams, no overlap, and the composition ladder (1 full bleed,
 * 2 stacked halves, 3 L-arrangement, 4 quadrants).
 */

const W = 168;
const H = 184;
const GAP = 2;

function slotsFor(count: number) {
  return collageSlots(count, W, H, GAP);
}

function overlaps(a: { left: number; top: number; width: number; height: number },
  b: { left: number; top: number; width: number; height: number }) {
  return a.left < b.left + b.width && b.left < a.left + a.width &&
    a.top < b.top + b.height && b.top < a.top + a.height;
}

describe('collageSlots', () => {
  it('returns no slots for an empty or degenerate board', () => {
    expect(collageSlots(0, W, H, GAP)).toEqual([]);
    expect(collageSlots(-3, W, H, GAP)).toEqual([]);
    expect(collageSlots(2, 0, H, GAP)).toEqual([]);
  });

  it('clamps to four slots for boards with more items', () => {
    expect(slotsFor(9)).toHaveLength(4);
  });

  it('renders one item as a full-bleed cover', () => {
    const [slot] = slotsFor(1);
    expect(slot).toEqual({ index: 0, left: 0, top: 0, width: W, height: H });
  });

  it('splits two items into full-width stacked halves (no empty cell)', () => {
    const slots = slotsFor(2);
    expect(slots).toHaveLength(2);
    for (const slot of slots) expect(slot.width).toBe(W);
    expect(slots[0].height + slots[1].height + GAP).toBeCloseTo(H);
    expect(slots[1].top).toBeCloseTo(slots[0].height + GAP);
  });

  it('composes three items as one full-height tile beside two stacked tiles', () => {
    const slots = slotsFor(3);
    expect(slots).toHaveLength(3);
    expect(slots[0].height).toBe(H);
    expect(slots[1].top).toBe(0);
    expect(slots[2].top).toBeCloseTo(slots[1].height + GAP);
    expect(slots[1].left).toBeCloseTo(slots[0].width + GAP);
  });

  it('never overlaps and never escapes the box for any count', () => {
    for (const count of [1, 2, 3, 4]) {
      const slots = slotsFor(count);
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          expect(overlaps(slots[i], slots[j])).toBe(false);
        }
        for (const slot of slots) {
          expect(slot.left).toBeGreaterThanOrEqual(0);
          expect(slot.top).toBeGreaterThanOrEqual(0);
          expect(slot.left + slot.width).toBeLessThanOrEqual(W + 1e-9);
          expect(slot.top + slot.height).toBeLessThanOrEqual(H + 1e-9);
        }
      }
    }
  });

  it('covers the box exactly minus uniform seams (area accounting)', () => {
    // Total covered area + the seam strips must account for the whole box.
    // 2 items: one horizontal seam of W×g. 3/4 items: one horizontal +
    // one vertical seam (the 3-slot L has a partial vertical seam).
    const coveredArea = (count: number) =>
      slotsFor(count).reduce((sum, s) => sum + s.width * s.height, 0);
    // 4 quadrants: box minus one full cross seam = W*H - (W+H)*g + g^2
    expect(coveredArea(4)).toBeCloseTo(W * H - (W + H) * GAP + GAP * GAP, 6);
    // 2 halves: box minus one horizontal seam
    expect(coveredArea(2)).toBeCloseTo(W * H - W * GAP, 6);
  });

  it('assigns slot indices 0..n-1 in order', () => {
    for (const count of [1, 2, 3, 4]) {
      expect(slotsFor(count).map((s) => s.index)).toEqual(
        Array.from({ length: count }, (_, i) => i),
      );
    }
  });
});