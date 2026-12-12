/**
 * Paging triggers are named rungs or registered pass-throughs — never bare numbers.
 *
 * The references name their paging layer instead of restating trigger
 * distances at call sites: the fresh 4 Nov harvest declares eBay `Pagination`
 * and `PaginationData` types with a `loadMoreListings` method on every list
 * view-model (.flagship/rea-20261104/probes/ebay-*.json — 86,109 unique
 * names from the engine's paged partial observations; the class-search call
 * itself trips the duplicate-inventory guard, so this is a bounded sample), and
 * Depop types its paging contract as `PaginationMeta`/`PaginationStatus`
 * (probes/depop-*.json). A bare `onEndReachedThreshold={0.5}` restates a
 * product decision at a call site where it can drift; the ladder in
 * `constants/listPrefetch.ts` names it.
 *
 * Wave-37 (2026-11-04) measured this tree (.flagship/rea-20261104/
 * pagination-threshold-inventory.json): 24 files carried explicit numeric
 * thresholds in four clusters (0.25/0.3/0.4/0.5), all renamed in place to the
 * matching rung (ledger list-prefetch-sweep-ledger.json) — values unchanged,
 * no behaviour touched. The measurement also corrected an assumption worth
 * recording: 10 further files pass `onEndReached` to a child component without
 * naming a threshold, but every one of those children already names its own
 * rung, so no list in this app currently runs on the platform default — and
 * the platform default is a big one: RN 0.86 resolves an unset threshold to 2
 * render-heights (`@react-native/virtualized-lists/Lists/
 * VirtualizedListProps.js`, `onEndReachedThresholdOrDefault`). Keeping that
 * default unreachable is what this gate protects.
 *
 * What is checked:
 *   1. No raw numeric `onEndReachedThreshold` literal exists in src outside
 *      `constants/listPrefetch.ts`. The count is zero and may not rise.
 *   2. Every file that passes `onEndReached` names a threshold itself or
 *      appears on the pass-through register below with the leaf component that
 *      owns its threshold. New wrappers fail; a register entry whose file no
 *      longer passes `onEndReached`, or whose named leaf no longer names its
 *      own rung, fails until the register is corrected — it shrinks with the
 *      code.
 *   3. The rung values published in constants/listPrefetch.ts have not drifted
 *      from the measured ladder the wave recorded (0.25/0.3/0.4/0.5 keyed to
 *      the four rung names). A rung may be re-tuned deliberately — then this
 *      test is the place that decision is made visible.
 *
 * What this test does not claim: it reads source text. It sees thresholds
 * written as literals or `ListPrefetch.*`; a threshold computed from a
 * variable is invisible to it (and would need its own audit). Nothing here was
 * observed on a device; there is no device in this environment, so no claim is
 * made about perceived loading.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { ListPrefetch } from '../constants/listPrefetch';

const testFile = fileURLToPath(import.meta.url);
const SRC = path.dirname(path.dirname(testFile));

const walk = (dir: string, acc: string[] = []): string[] => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!['__tests__', '__mocks__', 'coverage', '__screenshots__'].includes(entry.name)) walk(full, acc);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(entry.name)) continue;
    if (/\.test\.(ts|tsx)$/.test(entry.name)) continue;
    acc.push(full);
  }
  return acc;
};

interface PassThroughEntry {
  /** File passing `onEndReached` down. */
  file: string;
  /** Terminal list component that names the threshold. */
  leaf: string;
  /** Intermediate hop, when the chain has one — documentation, not checked. */
  via?: string;
}

// Measured 2026-11-04 (wave-37): every wrapper found, each verified by reading
// the JSX that receives its `onEndReached`. The leaf columns are the files
// that carry `ListPrefetch.*` for these lists.
const PASS_THROUGH: PassThroughEntry[] = [
  { file: 'screens/HomeScreen.tsx', leaf: 'components/home/HomeMasonryFeed.tsx' },
  { file: 'components/browse/BrowseResults.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx' },
  { file: 'screens/ExploreCollectionScreen.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx' },
  { file: 'screens/BrowseScreen.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx', via: 'components/browse/BrowseResults.tsx' },
  { file: 'components/discovery/DiscoveryFeedView.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx' },
  { file: 'components/discovery/DiscoverySearchResultsView.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx' },
  { file: 'screens/CategoryDetailScreen.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx' },
  { file: 'screens/UnifiedDiscoveryScreen.tsx', leaf: 'components/discover/PinterestMasonryGrid.tsx', via: 'components/discovery/DiscoveryFeedView.tsx' },
  { file: 'screens/AuctionHomeScreen.tsx', leaf: 'components/auctionhome/ScopeComposition.tsx' },
  { file: 'screens/NotificationsScreen.tsx', leaf: 'components/notifications/NotificationsList.tsx' },
  { file: 'screens/InventoryManagementScreen.tsx', leaf: 'components/inventory/InventoryList.tsx' },
  { file: 'screens/InboxScreen.tsx', leaf: 'components/inbox/InboxList.tsx' },
  { file: 'creator/surfaces/pickers/MediaPicker.tsx', leaf: 'creator/surfaces/pickers/MediaPickerGrid.tsx' },
  { file: 'creator/tools/MediaBrowser/MediaBrowserSheet.tsx', leaf: 'creator/tools/MediaBrowser/MediaGrid.tsx' },
];

const relPath = (full: string) => path.relative(SRC, full).replace(/\\/g, '/');

describe('listPrefetchContract — paging thresholds are named, not restated', () => {
  const files = walk(SRC);

  it('no raw numeric onEndReachedThreshold literal exists outside the ladder', () => {
    const offenders: string[] = [];
    for (const full of files) {
      const rel = relPath(full);
      if (rel === 'constants/listPrefetch.ts') continue;
      const src = readFileSync(full, 'utf8');
      if (/onEndReachedThreshold=\{0?\.\d+\}/.test(src) || /onEndReachedThreshold = 0?\.\d+[,)]/.test(src)) offenders.push(rel);
    }
    expect(
      offenders,
      `Numeric paging thresholds restated at call sites (${offenders.join(', ')}). Import ListPrefetch and name the rung, or re-tune the ladder deliberately.`,
    ).toEqual([]);
  });

  it('every onEndReached pass-through is explicit or registered with its leaf', () => {
    const registered = new Map(PASS_THROUGH.map((p) => [p.file, p.leaf]));
    const unregistered: string[] = [];
    for (const full of files) {
      const rel = relPath(full);
      const src = readFileSync(full, 'utf8');
      if (!/onEndReached=\{/.test(src)) continue;
      if (/onEndReachedThreshold[={ ]/.test(src)) continue; // names its own threshold
      if (!registered.has(rel)) unregistered.push(rel);
    }
    expect(
      unregistered,
      `Files passing onEndReached without naming a threshold and without a register entry (${unregistered.join(', ')}). They run on the platform default (RN 0.86: 2 render-heights). Name the rung at the leaf and register the wrapper.`,
    ).toEqual([]);
  });

  it('the register stays true to the code — dead or broken entries fail', () => {
    const stale: string[] = [];
    for (const entry of PASS_THROUGH) {
      const fullPath = path.join(SRC, entry.file);
      if (!existsSync(fullPath) || !readFileSync(fullPath, 'utf8').includes('onEndReached={')) {
        stale.push(`${entry.file} no longer passes onEndReached`);
        continue;
      }
      const leafPath = path.join(SRC, entry.leaf);
      if (!existsSync(leafPath) || !readFileSync(leafPath, 'utf8').includes('ListPrefetch.')) {
        stale.push(`${entry.file} → ${entry.leaf} no longer names its rung`);
      }
    }
    expect(stale, `Pass-through register entries are stale (${stale.join('; ')}). Correct or delete them — the register mirrors the tree, not the other way round.`).toEqual([]);
  });

  it('the published ladder matches the measured wave-37 values', () => {
    expect(ListPrefetch.searchOverlay, 'searchOverlay rung drifted from the measured 0.25').toBe(0.25);
    expect(ListPrefetch.history, 'history rung drifted from the measured 0.3').toBe(0.3);
    expect(ListPrefetch.roster, 'roster rung drifted from the measured 0.4').toBe(0.4);
    expect(ListPrefetch.feed, 'feed rung drifted from the measured 0.5').toBe(0.5);
  });
});
