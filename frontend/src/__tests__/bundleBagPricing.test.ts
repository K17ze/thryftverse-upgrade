import { describe, expect, it } from 'vitest';
import {
  BUNDLE_DISCOUNT_MIN_ITEMS,
  BUNDLE_LISTING_IDS_MAX,
  projectBundleSaving,
} from '../utils/bundleBagPricing';

/**
 * The projection must mirror the server's anchor rule: the first
 * (minItems − 1) items checked out price at list because no qualifying
 * sibling order evidence exists at their write; the saving lands on the
 * items checked out alongside them.
 */
describe('projectBundleSaving', () => {
  it('returns 0 when the seller published no offer', () => {
    expect(projectBundleSaving([{ price: 10 }, { price: 20 }], 0)).toBe(0);
    expect(projectBundleSaving([{ price: 10 }, { price: 20 }], -5)).toBe(0);
    expect(projectBundleSaving([{ price: 10 }, { price: 20 }], Number.NaN)).toBe(0);
  });

  it('returns 0 below the item minimum', () => {
    expect(projectBundleSaving([{ price: 10 }], 15)).toBe(0);
    expect(
      projectBundleSaving([{ price: 10 }, { price: 20 }, { price: 30 }], 15, 4),
    ).toBe(0);
  });

  it('anchors the first minItems−1 items at list for the default minimum', () => {
    // minItems = 2 → first item anchors; the rest earn pct off their own price.
    const saving = projectBundleSaving(
      [{ price: 10 }, { price: 20 }, { price: 30 }],
      10,
    );
    // 10% of (£20 + £30) = £5.00 — the £10 anchor is never discounted.
    expect(saving).toBeCloseTo(5, 2);
  });

  it('honours a seller-published minimum above the default', () => {
    // minItems = 3 → first TWO items anchor; only the third is discounted.
    const saving = projectBundleSaving(
      [{ price: 10 }, { price: 20 }, { price: 30 }, { price: 40 }],
      10,
      3,
    );
    // 10% of (£30 + £40) = £7.00.
    expect(saving).toBeCloseTo(7, 2);
  });

  it('rounds per item in integer pence like the backend', () => {
    // £33.33 at 15% → round(3333 * 15 / 100) = round(499.95) = 500 pence = £5.00.
    const saving = projectBundleSaving([{ price: 5 }, { price: 33.33 }], 15);
    expect(saving).toBeCloseTo(5, 2);
  });

  it('clamps the percent to the server maximum', () => {
    const saving = projectBundleSaving([{ price: 10 }, { price: 20 }], 80);
    // Clamped to 50% → 50% of £20 = £10.
    expect(saving).toBeCloseTo(10, 2);
  });

  it('exposes the server constants the bag relies on', () => {
    expect(BUNDLE_DISCOUNT_MIN_ITEMS).toBe(2);
    expect(BUNDLE_LISTING_IDS_MAX).toBe(24);
  });
});
