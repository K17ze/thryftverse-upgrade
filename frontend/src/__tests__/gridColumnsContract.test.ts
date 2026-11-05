import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { FeedLayout } from '../theme/designTokens';
import {
  DISCOVERY_FEED_COLUMNS,
  resolveDiscoveryFeedColumns,
} from '../utils/discoveryFeedAssembly';

/**
 * Published grid-columns contract (wave-34 item 4).
 *
 * Evidence (active 2026-11-01 wave): Vinted keeps its grid density as a
 * qualified resource — `R$integer.grid_columns` = 2 default, 3 at sw600dp,
 * 4 at sw720dp — read through a span-aware adapter roster so banners and
 * no-results rows span the whole row (VNT-024, VNT-038). VNT-059's verdict
 * on our own state: "their mechanism is on-target and better … our browse
 * surfaces take column counts from code." Depop could not show its column
 * grammar at all (DEP-016 `[unknown]`).
 *
 * The contract pins the fix: ONE ladder (FeedLayout) resolves columns for
 * every grid surface; tile width is the published formula; delegates hold
 * no private copy of the ladder or of the density switch; authored spans
 * can only mean "the whole row".
 */

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const LADDER_PROBES: Array<[number, number]> = [
  [320, 2], [360, 2], [390, 2], [412, 2], [589, 2],
  [590, 3], [592, 3], [768, 3], [899, 3],
  [900, 4], [1199, 4],
  [1200, 5], [1600, 5],
];

describe('grid columns are a published width-qualified token (VNT-024/VNT-038)', () => {
  it('the ladder resolves monotonically and stays bounded', () => {
    for (const [width, columns] of LADDER_PROBES) {
      expect(FeedLayout.columnsFor(width), `${width} dp`).toBe(columns);
    }
    let previous = 0;
    for (let width = 200; width <= 1800; width += 13) {
      const columns = FeedLayout.columnsFor(width);
      expect(columns).toBeGreaterThanOrEqual(FeedLayout.feedColumns);
      expect(columns).toBeLessThanOrEqual(5);
      expect(columns).toBeGreaterThanOrEqual(previous);
      previous = columns;
    }
  });

  it('no consumer keeps a private copy of the ladder — delegates agree with the token', () => {
    for (const [width] of LADDER_PROBES) {
      expect(resolveDiscoveryFeedColumns(width), `${width} dp`).toBe(FeedLayout.columnsFor(width));
    }
    expect(DISCOVERY_FEED_COLUMNS).toBe(FeedLayout.feedColumns);
    // The assembler used to carry its own thresholds; code may not again.
    const assembly = read('../utils/discoveryFeedAssembly.ts');
    expect(assembly).not.toMatch(/containerWidth\s*>=\s*\d/);
    expect(assembly).toMatch(/FeedLayout\.columnsFor\(containerWidth\)/);
  });

  it('tile width is stated once and matches what the masonry renderer applies', () => {
    // The renderer's own formula (edge rails twice, one gutter between
    // neighbours), checked against the published function at the exact
    // windows the grids are tested at.
    const rendererFormula = (w: number, n: number) =>
      Math.max(1, Math.floor((w - FeedLayout.gridEdgeMargin * 2 - FeedLayout.gridGap * (n - 1)) / n));
    for (const [width, columns] of LADDER_PROBES) {
      expect(FeedLayout.tileWidth(width, columns), `${width} dp`).toBe(rendererFormula(width, columns));
    }
    expect(FeedLayout.tileWidth(390, 2)).toBe(175); // the phone truth: two 175pt tiles
    expect(FeedLayout.tileWidth(200, 2)).toBe(80); // a tiny window narrows, never goes negative
    expect(FeedLayout.tileWidth(60, 5)).toBe(1); // the floor is one point, never 0 or less
  });

  it('no surface hard-codes a column count or the retired density switch', () => {
    const browse = read('../screens/BrowseScreen.tsx');
    expect(browse).toMatch(/FeedLayout\.columnsFor\(windowWidth\)/);
    expect(browse).toMatch(/FeedLayout\.tileWidth\(windowWidth, gridColumns\)/);
    expect(browse).not.toMatch(/Space\.xl - Space\.sm\) \/ 2/);

    const results = read('../components/browse/BrowseResults.tsx');
    expect(results).not.toMatch(/'compact' \? 3 : 2/);
    expect(results).toMatch(/numColumns=\{columns\}/);

    const home = read('../components/home/HomeMasonryFeed.tsx');
    expect(home).not.toMatch(/numColumns=\{2\}/);
    expect(home).not.toMatch(/layout\.span = 2;/);
    expect(home).toMatch(/FeedLayout\.columnsFor\(windowWidth\)/);

    const view = read('../components/discovery/DiscoveryFeedView.tsx');
    expect(view).not.toMatch(/numColumns=\{DISCOVERY_FEED_COLUMNS\}/);
    expect(view).toMatch(/FeedLayout\.columnsFor\(viewportWidth\)/);
  });

  it('full-span inserts are expressed against the resolved count, not a literal pair', () => {
    // VNT-038: banners/no-results rows occupy ALL columns. A span literal
    // tuned to one rung of the ladder would strand on the next.
    const home = read('../components/home/HomeMasonryFeed.tsx');
    expect(home).toMatch(/layout\.span = feedColumns/);
    const clamp = read('../components/discover/PinterestMasonryGrid.tsx');
    expect(clamp).toMatch(/Math\.min\(span, numColumns\)/);
  });
});
