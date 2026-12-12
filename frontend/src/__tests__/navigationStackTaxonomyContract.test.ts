import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * NAVIGATION STACK CONTRACTS — taxonomy drill-down and product detail identity.
 *
 * Three P1/P2 navigation defects are pinned here because each one is silent in
 * normal use:
 *   1. the browse surface had no entry into CategoryTree;
 *   2. CategoryTree leaf taps replaced the tree with Browse (Back lost the
 *      tree) and the tree could keep pushing copies of itself;
 *   3. repeated PDP pushes stacked duplicate screens because the detail routes
 *      had no `getId` identity.
 *
 * Reading the source files keeps the contract independent of the RN renderer,
 * matching the repository's other route/ledger tests.
 */

const SRC = join(__dirname, '..');
const read = (file: string): string => readFileSync(join(SRC, file), 'utf8');

describe('Browse refinement rail exposes the category taxonomy', () => {
  it('keeps a labelled All categories chip that navigates to CategoryTree', () => {
    const filterBar = read('components/browse/BrowseFilterBar.tsx');
    expect(filterBar, 'BrowseFilterBar lost its category entry').toContain(
      "t('header.allCategories')",
    );
    expect(filterBar, 'the category entry must navigate to CategoryTree').toMatch(
      /navigate\('CategoryTree'\)/,
    );
    // The entry must stay an accessible control, not a bare glyph.
    expect(filterBar).toContain("accessibilityLabel={t('header.allCategories')}");
  });

  it('does not spend a second full-width heading band on the same destination', () => {
    const header = read('components/browse/BrowseHeader.tsx');
    // The 56pt "All categories" disclosure row repeated the screen title; the
    // capability now lives in the refinement rail (above). Pinning the removal
    // stops the duplicate heading from returning.
    expect(header).not.toContain('FlagshipNavigationRow');
  });
});

describe('CategoryTree drill-down stays bounded and Back-preserving', () => {
  const tree = read('screens/CategoryTreeScreen.tsx');

  it('caps self-push at three tree screens', () => {
    expect(tree, 'CategoryTree needs an explicit depth cap').toMatch(/const MAX_TREE_DEPTH = 3/);
    expect(tree, 'the tile push must be gated by the cap').toContain('canPushTree');
    expect(tree, 'the gate must compare the current depth to the cap').toContain(
      'depth < MAX_TREE_DEPTH',
    );
  });

  it('pushes CategoryDetail from the tree instead of replacing it with Browse', () => {
    expect(tree, 'leaf selection must open CategoryDetail').toMatch(
      /navigation\.push\('CategoryDetail'/,
    );
    expect(tree, 'leaf selection must not navigate to Browse').not.toMatch(
      /navigation\.navigate\('Browse'/,
    );
  });

  it('presents branch categories as accessible compact chips that preserve their section route', () => {
    expect(tree).toContain('renderSectionChips(prefixNode, sections)');
    expect(tree).toContain('style={styles.sectionChip}');
    expect(tree).toContain("accessibilityRole=\"button\"");
    expect(tree).toContain("accessibilityHint={t('category.railNarrowHint'");
    expect(tree).toContain('openCategoryDetail(category, row.id)');
    expect(tree).toContain("navigation.push('CategoryDetail'");
    expect(tree).not.toMatch(/style=\{styles\.sectionChipText\}[\s\S]{0,100}numberOfLines=\{1\}/);
    expect(tree).toContain('paddingVertical: Space.xs');
  });
});

describe('Product detail routes carry a stable identity', () => {
  const navigator = read('navigation/AppNavigator.tsx');

  const screenTag = (route: string): string => {
    const start = navigator.indexOf(`name="${route}"`);
    expect(start, `${route} is not registered`).toBeGreaterThan(-1);
    const end = navigator.indexOf('/>', start);
    expect(end, `${route} is not a self-closing screen tag`).toBeGreaterThan(start);
    return navigator.slice(start, end);
  };

  it.each([
    ['ItemDetail', 'itemId'],
    ['AuctionDetail', 'auctionId'],
    ['AssetDetail', 'assetId'],
  ])('%s reuses a pushed screen by %s', (route, param) => {
    expect(screenTag(route)).toContain(`getId={({ params }) => String(params.${param})}`);
  });
});
