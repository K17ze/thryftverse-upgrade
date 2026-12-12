import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { globSync } from 'node:fs';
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

/**
 * Every app source file that can host a grid. Tests are excluded because they
 * legitimately state literal counts to prove the ladder's rungs; `numColumns` in a
 * test is an assertion, not a layout decision.
 */
function gridSourceFiles(root: URL): string[] {
  const found: string[] = [];
  for (const entry of globSync('**/*.{ts,tsx}', { cwd: fileURLToPath(root), exclude: ['**/*.test.*', '**/__tests__/**'] })) {
    found.push(entry.split('\\').join('/'));
  }
  return found.sort();
}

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

  it('no window-sized grid passes a column count the ladder did not resolve', () => {
    /* The rule this contract exists to hold, enforced across the source tree instead
       of against a list of files. A named-file allowlist is how ten surfaces drifted:
       the guard only looked at the four that were fixed first.

       A literal column count is not automatically wrong. A bounded picker — a sheet
       whose job is to let someone choose one thing from many small tiles — has a
       density that belongs to that tool, and reading it off the window ladder would
       change tile size when the *sheet* didn't change. What is wrong is a grid that
       fills the window deciding its own density: the ladder already says what that
       window gets, and a literal means one rung was chosen while every other window
       inherited it.

       So the guard separates them by evidence: a surface that reads the window is a
       window-sized grid and must resolve through the ladder; a surface that declares
       a fixed count states its reason in the name. */
    const root = new URL('..', import.meta.url);
    const offenders: string[] = [];
    for (const rel of gridSourceFiles(root)) {
      const source = readFileSync(fileURLToPath(new URL(rel, root)), 'utf8');
      const literals = [...source.matchAll(/numColumns=\{(\d+)\}/g)].map((m) => m[0]);
      if (!literals.length) continue;
      const readsWindow = /useWindowDimensions|Dimensions\.get\('window'\)/.test(source);
      // Bounded surfaces state their fixed density in a named constant rather than
      // inlining a number into JSX; that name is what marks the decision as deliberate.
      const declaresFixedDensity = /(PICKER_GRID_COLUMNS|GRID_COLUMNS|_COLUMNS\s*=)/.test(source);
      if (readsWindow && !declaresFixedDensity) {
        offenders.push(`${rel}: ${literals.join(', ')}`);
      } else if (!readsWindow && !declaresFixedDensity) {
        // Neither a window reading nor a named decision: an unexplained number.
        offenders.push(`${rel}: ${literals.join(', ')} (no resolved count and no declared density)`);
      }
    }
    expect(offenders, `grid surfaces with an unresolved column count:\n${offenders.join('\n')}`).toEqual([]);
  });

  it('no surface invents its own gutter model', () => {
    /* A surface that computes its own card width invents its own gutters. Two grids
       at the same window then render tiles of different sizes, and nothing in either
       file says which one is correct — the media browser used an edge inset four times
       the published value and a gap half of it, and its skeleton measured from the
       window while the grid measured from the sheet.

       This held a frozen backlog of twelve such surfaces as a ratchet: it failed the
       moment a thirteenth appeared, and shrinking the list meant deleting a name.
       The list is now empty — every grid surface in the app sizes its tiles through
       `FeedLayout.tileWidth` (or, for the picker family, `pickerTileWidth` /
       `pickerColumnsFor`, which are the same gutter model pointed at a sheet's
       content width). The assertion no longer describes outstanding work; it is the
       guard that keeps a new private formula from appearing again. */
    const KNOWN_PRIVATE_GUTTER_SURFACES: string[] = [];

    const root = new URL('..', import.meta.url);
    const found: string[] = [];
    for (const rel of gridSourceFiles(root)) {
      const source = readFileSync(fileURLToPath(new URL(rel, root)), 'utf8');
      // `(WIDTH - <spacing>) / <n>` is the private-gutter shape.
      if (!/\(\s*(SCREEN_W|windowWidth|viewportWidth|sheetContentWidth|screenWidth|contentWidth)\s*-\s*Space\.\w+[^)]*\)\s*\/\s*/.test(source)) continue;
      if (/FeedLayout\.tileWidth|pickerTileWidth/.test(source)) continue;
      found.push(rel);
    }

    const drifted = found.filter((rel) => !KNOWN_PRIVATE_GUTTER_SURFACES.includes(rel));
    expect(drifted, `new surfaces inventing a gutter model:\n${drifted.join('\n')}`).toEqual([]);

    // The backlog may only shrink. A name returning after it was fixed is a regression.
    const retired = KNOWN_PRIVATE_GUTTER_SURFACES.filter((rel) => !found.includes(rel));
    if (retired.length) {
      expect(KNOWN_PRIVATE_GUTTER_SURFACES, `retire these from the backlog:\n${retired.join('\n')}`).not.toContain(retired[0]);
    }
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
