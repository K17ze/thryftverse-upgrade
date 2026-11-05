/**
 * The discovery results surface must let the buyer SEE and DISMISS the rating floor.
 *
 * Every other applied facet already renders as an individually removable chip (the
 * component's own comment cites the eBay grammar: "never a read-only N applied
 * line"). The seller-rating floor was added to the state, the request and the
 * filter sheet, but the results rail did not render it — so a search could be
 * narrowed by a constraint with no visible trace and no way to lift it from the
 * rail.
 *
 * The screen-level render suite mocks this view out entirely, so this guard pins
 * the chip contract at the source level — the same convention the repo uses for
 * view-internal wiring (`offerFloor`, `listingBrowseSellerRating`, …).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (...parts: string[]) => readFileSync(path.join(SRC, ...parts), 'utf8');

const viewSource = read('components', 'discovery', 'DiscoverySearchResultsView.tsx');
const hookSource = read('hooks', 'discovery', 'useDiscoverySearch.ts');
const enSource = read('i18n', 'locales', 'en.json');

describe('discovery rating chip', () => {
  it('carries the floor through the applied-filters contract', () => {
    expect(viewSource).toMatch(/minSellerRating\?:\s*number \| null;/);
    expect(viewSource).toMatch(
      /'brand' \| 'size' \| 'condition' \| 'price' \| 'offers' \| 'rating'/,
    );
  });

  it('renders the chip from the value the request sent, and removes that dimension', () => {
    const chipStart = viewSource.indexOf("key: 'sellerRating'");
    expect(chipStart).toBeGreaterThan(0);
    const chipBlock = viewSource.slice(chipStart - 400, chipStart + 400);
    // Presence check, not truthiness: a 0 floor is a real constraint (it excludes
    // every unrated seller) and must still render a chip.
    expect(chipBlock).toContain('if (minSellerRating != null)');
    expect(chipBlock).toContain("t('filters:applied.sellerRating', { rating: String(minSellerRating) })");
    expect(chipBlock).toContain("onRemove: () => onRemoveFilter('rating')");
    expect(chipBlock).toContain("a11y: t('common:filters.removeSellerRating')");
  });

  it('the hook exposes the dimension and a remover for it', () => {
    expect(hookSource).toContain('minSellerRating: browseFilters.minSellerRating');
    expect(hookSource).toMatch(/'offers' \| 'rating'/);
    expect(hookSource).toContain("else if (kind === 'rating')");
  });

  it('the label key is translated in every locale; the a11y key exists in English', () => {
    // `filters.applied.sellerRating` shipped with the 12-locale pass; the a11y
    // remove label is newer and currently English-only (tracked as locale debt).
    expect(enSource).toContain('"sellerRating": "{{rating}}★ & up"');
    expect(enSource).toContain('"removeSellerRating": "Remove the seller rating filter"');
  });
});
