import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Facet-sheet grammar contract (wave-34 item 5).
 *
 * Evidence (active 2026-11-01 wave):
 * - VNT-041 — Vinted's filter sheet is ONE row component (`filter_cell`)
 *   included once per facet inside a single container that owns dividers and
 *   spacer (`vinted_divider_type="1"` `vinted_spacer_size="5"`); facet
 *   behaviour is distinguished by id only.
 * - DEP-048 — Depop's facet skeleton puts the current value ON the facet
 *   header row (label left, "current-range value right-aligned"), and its
 *   separators are a container rhythm (`@style/Divider`, marginTop 8 dp,
 *   marginHorizontal keyline), not per-facet decoration.
 *
 * The contract therefore pins four things: the stack owns separators, no
 * facet draws a boundary to the next facet, the header row carries the
 * current value in both disclosure states, and every facet mounts through
 * the shared row component.
 */

const read = (rel: string) =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const SCREEN = read('../screens/FilterScreen.tsx');
const STACK = read('../components/filters/FacetStack.tsx');
const SECTION = read('../components/filters/FilterSection.tsx');
const STYLES = read('../components/filters/filterStyles.ts');
const PRICE = read('../components/filters/FilterPriceRange.tsx');

const FACET_FILES = [
  'FilterSortSection.tsx',
  'FilterBrandSection.tsx',
  'FilterSizeSection.tsx',
  'FilterConditionSection.tsx',
  'FilterPriceRange.tsx',
  'FilterAdvancedSection.tsx',
] as const;

describe('facet sheet — one stack, one row grammar (VNT-041 + DEP-048)', () => {
  it('mounts the facets through the FacetStack container', () => {
    expect(SCREEN).toMatch(/<FacetStack>/);
    expect(SCREEN).toMatch(/from '\.\.\/components\/filters\/FacetStack'/);
  });

  it('leaves separator ownership to the stack — the screen hand-inserts none', () => {
    // The old shape was seven hand-keyed `<View style={filterStyles.sectionDivider} />`
    // lines between the facets. A hand-inserted divider is a divider that can
    // be forgotten when a facet is added or made conditional.
    expect(SCREEN).not.toMatch(/sectionDivider/);
    expect(STACK).toMatch(/index > 0 \? <View style=\{styles\.facetSeparator\} \/>/);
    // Separators follow adjacency, not slots: conditional facets drop out via
    // Children.toArray so a removed facet cannot leave a dangling line.
    expect(STACK).toMatch(/React\.Children\.toArray\(children\)/);
  });

  it('draws the separator with the references\' own row geometry, no literals', () => {
    const block = STYLES.match(/facetSeparator: \{[^}]*\}/)?.[0] ?? '';
    expect(block).toBeTruthy();
    // DEP-048: hairline, 8 dp above, keyline at the sides — Space.sm and
    // Space.md are exactly those rungs.
    expect(block).toMatch(/marginTop: Space\.sm/);
    expect(block).toMatch(/marginHorizontal: Space\.md/);
    expect(block).toMatch(/height: Stroke\.hairline/);
    expect(block).not.toMatch(/:\s*\d/);
  });

  it('no facet section draws a divider to the next facet', () => {
    for (const file of FACET_FILES) {
      const source = read(`../components/filters/${file}`);
      expect(source, file).not.toMatch(/sectionDivider|facetSeparator/);
    }
  });

  it('the facet header owns the current value in BOTH disclosure states', () => {
    // DEP-048 renders the current-range value on the header row outright;
    // the old gate (`!expanded && summary`) hid the state exactly when the
    // user was inside the facet changing it.
    expect(SECTION).not.toMatch(/!expanded && summary/);
    expect(SECTION).toMatch(/\{summary \? \(\s*\n\s*<Text style=\{styles\.sectionHeaderValue\}/);
  });

  it('the price facet echoes its current range on the header row', () => {
    // DEP-048's fullest example is the price facet, whose header shows the
    // current range while the facet is open and being edited.
    expect(PRICE).toMatch(/summary=\{headerSummary\}/);
    expect(PRICE).toMatch(/Under \$\{currencySymbol\}\$\{max\}/);
    expect(PRICE).toMatch(/\$\{currencySymbol\}\$\{min\}\+`/);
  });

  it('every facet mounts through the shared row component (one component, per-facet ids)', () => {
    for (const file of FACET_FILES) {
      const source = read(`../components/filters/${file}`);
      expect(source, file).toMatch(/<FilterSection/);
      expect(source, file).toMatch(/sectionKey="/);
    }
    // The seller-rating facet lives inline in the screen but obeys the same
    // grammar; pin it so a future facet cannot skip the shared header.
    expect(SCREEN).toMatch(/<FilterSection\s+sectionKey="seller rating"/);
  });

  it('a lone boolean facet row keeps the keyline inset (no full-bleed rows)', () => {
    expect(STYLES).toMatch(/facetRowWrap: \{\s*marginHorizontal: Space\.md \}/);
    expect(SCREEN).toMatch(/facetRowWrap/);
  });
});
