/**
 * feedDiversity (O12) — unit tests for the sliding-window intra-list
 * diversity metric. The metric is pure: all assertions are over
 * deterministic synthetic lists.
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { feedDiversity, type FeedDiversityItem } from './feedDiversity.js';

function item(
  id: string,
  overrides: Partial<FeedDiversityItem> = {},
): FeedDiversityItem & { id: string } {
  return {
    id,
    sellerId: `seller-${id}`,
    brand: `brand-${id}`,
    category: `cat-${id}`,
    ...overrides,
  };
}

function monotone(n: number): FeedDiversityItem[] {
  return Array.from({ length: n }, (_, i) => ({
    sellerId: 'seller-same',
    brand: 'Nike',
    category: 'sneakers',
    id: `m-${i}`,
  }));
}

function diverse(n: number): FeedDiversityItem[] {
  return Array.from({ length: n }, (_, i) => item(`d-${i}`));
}

describe('feedDiversity: collapse detection', () => {
  it('monotone list — one seller/brand/category — scores near zero', () => {
    const report = feedDiversity(monotone(20));
    assert.equal(report.itemCount, 20);
    assert.equal(report.topSellerShare, 1);
    assert.equal(report.topBrandShare, 1);
    assert.equal(report.topCategoryShare, 1);
    assert.equal(report.maxConsecutiveSameSeller, 20);
    assert.equal(report.maxConsecutiveSameBrand, 20);
    assert.equal(report.maxConsecutiveSameCategory, 20);
    assert.equal(report.meanSellerDiversity, 0);
    assert.equal(report.meanBrandDiversity, 0);
    assert.equal(report.meanCategoryDiversity, 0);
    assert.equal(report.meanSellerClusterPenalty, 1);
    assert.ok(report.score !== null && report.score <= 0.001,
      `expected ~0 composite, got ${report.score}`);
    assert.ok(
      report.worstWindowScore !== null && report.worstWindowScore <= 0.001,
    );
  });

  it('fully diverse list — every facet distinct — scores near one', () => {
    const report = feedDiversity(diverse(20));
    assert.equal(report.topSellerShare, 1 / 20);
    assert.equal(report.maxConsecutiveSameSeller, 1);
    assert.equal(report.meanSellerClusterPenalty, 0);
    assert.equal(report.meanSellerDiversity, 1);
    assert.equal(report.meanBrandDiversity, 1);
    assert.equal(report.meanCategoryDiversity, 1);
    assert.ok(report.score === 1, `expected composite 1, got ${report.score}`);
    assert.equal(report.worstWindowScore, 1);
  });

  it('windowing localises collapse — a diverse head does not hide a monotone tail', () => {
    const items = [...diverse(15), ...monotone(15)];
    const report = feedDiversity(items, { windowSize: 10 });
    assert.ok(report.windowCount > 1);
    const worst = report.worstWindowScore!;
    assert.ok(
      worst <= 0.15,
      `expected worst window to catch the monotone tail, got ${worst}`,
    );
    assert.ok(
      report.score! > worst,
      'mean should stay above worst window — the tail must not drag the head to zero',
    );
    assert.equal(report.maxConsecutiveSameSeller, 15);
  });

  it('seller cluster penalty: brand-diverse single-seller dump still fails', () => {
    // Every item a different brand/category but ALL from one seller —
    // distribution stats look diverse on brand, the seller axis collapses.
    const items = Array.from({ length: 10 }, (_, i) =>
      item(`x-${i}`, { sellerId: 'seller-one' }),
    );
    const report = feedDiversity(items);
    assert.equal(report.topSellerShare, 1);
    assert.equal(report.meanSellerDiversity, 0);
    assert.equal(report.meanSellerClusterPenalty, 1);
    assert.ok(
      report.score! < 0.4,
      `a one-seller window must score low even with perfect brand diversity, got ${report.score}`,
    );
  });
});

describe('feedDiversity: metadata coverage', () => {
  it('null brand/category are excluded from distributions, not counted as a value', () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      sellerId: `seller-${i}`,
      brand: null,
      category: null,
    }));
    const report = feedDiversity(items);
    assert.equal(report.coverage.brand, 0);
    assert.equal(report.coverage.category, 0);
    assert.equal(report.coverage.seller, 1);
    assert.equal(report.meanBrandDiversity, null);
    assert.equal(report.meanCategoryDiversity, null);
    // Score is driven by the seller facet alone — all distinct → 1.
    assert.equal(report.score, 1);
    assert.equal(report.topBrandShare, 0);
  });

  it('partial coverage contributes proportional weight', () => {
    // 10 items: all distinct sellers, but half share brand 'Nike' and the
    // rest are unbranded — brand facet is known on 5/10.
    const items = Array.from({ length: 10 }, (_, i) => ({
      sellerId: `seller-${i}`,
      brand: i < 5 ? 'Nike' : null,
      category: `cat-${i}`,
    }));
    const report = feedDiversity(items);
    assert.equal(report.coverage.brand, 0.5);
    assert.equal(report.windows[0].distinctBrands, 1);
    assert.ok(report.score! < 1, 'half-monotone brand facet must pull the composite down');
    assert.ok(report.score! > 0.5, 'distinct sellers/categories still carry the score');
  });
});

describe('feedDiversity: shape and determinism', () => {
  it('empty input returns a null-score report with zero windows', () => {
    const report = feedDiversity([]);
    assert.equal(report.itemCount, 0);
    assert.equal(report.windowCount, 0);
    assert.equal(report.score, null);
    assert.equal(report.worstWindowScore, null);
    assert.deepEqual(report.windows, []);
  });

  it('list shorter than the window is measured as one partial window', () => {
    const report = feedDiversity(diverse(4), { windowSize: 10 });
    assert.equal(report.windowCount, 1);
    assert.equal(report.windows[0].size, 4);
    assert.equal(report.windows[0].start, 0);
  });

  it('deterministic — same input, identical report', () => {
    const items = [...diverse(8), ...monotone(8), ...diverse(4)];
    assert.deepEqual(feedDiversity(items), feedDiversity(items));
  });

  it('windows slide by one across the full list', () => {
    const report = feedDiversity(diverse(25), { windowSize: 10 });
    assert.equal(report.windowCount, 25 - 10 + 1);
    assert.equal(report.windows[0].start, 0);
    assert.equal(report.windows[report.windowCount - 1].start, 15);
  });

  it('slot labels produce a per-slice breakdown (feed-vs-holdout seam)', () => {
    const items = [
      ...diverse(8).map((d) => ({ ...d, slot: 'exploit' })),
      ...monotone(4).map((m) => ({ ...m, slot: 'explore' })),
    ];
    const report = feedDiversity(items);
    assert.ok(report.slots, 'expected slots breakdown');
    assert.equal(report.slots!.exploit.itemCount, 8);
    assert.equal(report.slots!.explore.itemCount, 4);
    assert.equal(report.slots!.exploit.score, 1);
    assert.equal(report.slots!.explore.topSellerShare, 1);
  });

  it('no slot labels → no slots field', () => {
    const report = feedDiversity(diverse(6));
    assert.equal(report.slots, undefined);
  });
});
