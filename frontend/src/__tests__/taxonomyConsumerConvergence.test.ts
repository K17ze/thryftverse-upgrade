/**
 * Wave 81 — the catalogue's consumer-side convergence.
 *
 * Two contracts, pinned together because they are one decision:
 *
 *  1. CATEGORY-AWARE SIZE ROUTING (contracts/taxonomy). migration 413 tagged
 *     every size row with its family (size_system) so a composer can offer the
 *     sizes a listing's category actually uses — shoes pick UK/EU, clothing
 *     picks alpha — instead of one flat 38-item list. The routing table lives
 *     beside the taxonomy contract (not in a screen), and these tests hold
 *     both halves: the pure routing behaviour, and the wiring that makes the
 *     three taxonomy-editing surfaces (composer, Bulk List, import workbench)
 *     actually ask it.
 *
 *  2. PICKER CONVERGENCE on the same surfaces. Brand/size edits go through
 *     the BottomSheetPicker grammar over the canonical vocabulary — Bulk
 *     List's former free-text fields and the workbench's former free-text
 *     modal — with the open-vocabulary escape hatch (brand/size stay
 *     enterable off-taxonomy) and the workbench's display resolution (a
 *     stored category node id never renders raw).
 *
 * The wiring assertions are source contracts in the grammar this suite's
 * siblings use (sellScreenF2, sellflowF3): the screens are orchestrators over
 * hooks/sections that no test mounts, so a reverted wiring (the flat size
 * list coming back, a free-text field returning) would otherwise be silent.
 * Each assertion names the behaviour it protects, not an implementation
 * trivia string.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  routeSizeSystemsForCategory,
  sizesForCategoryRoute,
  TAXONOMY_SEED,
  type TaxonomyNode,
} from '../contracts/taxonomy';

const readSrc = (path: string) =>
  readFileSync(new URL(path, import.meta.url), 'utf8');

const { categories, sizes, brands, conditions } = TAXONOMY_SEED;

const namesOf = (nodes: TaxonomyNode[]) => nodes.map((n) => n.name);

// ── 1. The routing table ───────────────────────────────────────────────────

describe('routeSizeSystemsForCategory — category → size family', () => {
  it('routes every shoes leaf to the UK/EU families', () => {
    for (const id of ['women-shoes', 'men-shoes', 'kids-shoes', 'designer-shoes']) {
      expect(routeSizeSystemsForCategory(categories, id)).toEqual(['uk', 'eu']);
    }
  });

  it('routes every clothing leaf to alpha (One size rides in alpha)', () => {
    for (const id of ['women-clothing', 'men-clothing', 'kids-clothing', 'designer-clothing']) {
      expect(routeSizeSystemsForCategory(categories, id)).toEqual(['alpha']);
    }
  });

  it('routes nothing for a root, an unknown value, or no category at all', () => {
    // A root ('Women') proves nothing about which family its sizes belong
    // to — the leaf is the honest signal.
    expect(routeSizeSystemsForCategory(categories, 'women')).toBeNull();
    expect(routeSizeSystemsForCategory(categories, 'not-a-node')).toBeNull();
    expect(routeSizeSystemsForCategory(categories, null)).toBeNull();
    expect(routeSizeSystemsForCategory(categories, undefined)).toBeNull();
    expect(routeSizeSystemsForCategory(categories, '')).toBeNull();
  });

  it('routes nothing for categories the taxonomy carries no size family for', () => {
    // Bags, electronics, home, cars… — the full list stays, because the
    // family genuinely cannot be resolved from what the seller picked.
    expect(routeSizeSystemsForCategory(categories, 'home', 'home-cookware')).toBeNull();
    expect(routeSizeSystemsForCategory(categories, 'electronics', 'elec-gaming')).toBeNull();
    expect(routeSizeSystemsForCategory(categories, 'women', 'women-bags')).toBeNull();
    expect(routeSizeSystemsForCategory(categories, 'cars', 'cars-luxury')).toBeNull();
  });

  it('resolves leaf-first — the subcategory beats the root', () => {
    // Root 'women' alone is unrouted; with the Shoes leaf the draft is a
    // shoes listing and routes UK/EU.
    expect(
      routeSizeSystemsForCategory(categories, 'women', 'women-shoes'),
    ).toEqual(['uk', 'eu']);
    expect(
      routeSizeSystemsForCategory(categories, 'men', 'men-clothing'),
    ).toEqual(['alpha']);
  });

  it('accepts display-name values (the surfaces that store names)', () => {
    // Bulk List holds 'Women'/'Shoes' display names; every node sharing a
    // routing-relevant name routes the same way, so the ambiguity is safe.
    expect(routeSizeSystemsForCategory(categories, 'Women', 'Shoes')).toEqual(['uk', 'eu']);
    expect(routeSizeSystemsForCategory(categories, 'Women', 'Clothing')).toEqual(['alpha']);
    expect(routeSizeSystemsForCategory(categories, 'Women')).toBeNull();
  });
});

describe('sizesForCategoryRoute — the picker vocabulary', () => {
  it('offers exactly the UK/EU sizes for a shoes category', () => {
    const routed = namesOf(sizesForCategoryRoute(sizes, categories, 'women', 'women-shoes'));
    const expected = sizes
      .filter((n) => n.sizeSystem === 'uk' || n.sizeSystem === 'eu')
      .map((n) => n.name);
    expect(routed).toEqual(expected);
    expect(routed).toHaveLength(16); // 10 UK + 6 EU
    expect(routed).not.toContain('M');
    expect(routed).not.toContain('One size');
  });

  it('offers exactly the alpha sizes (incl. One size) for a clothing category', () => {
    const routed = namesOf(sizesForCategoryRoute(sizes, categories, 'women', 'women-clothing'));
    const expected = sizes.filter((n) => n.sizeSystem === 'alpha').map((n) => n.name);
    expect(routed).toEqual(expected);
    expect(routed).toContain('One size');
    expect(routed).toContain('XXL');
    expect(routed).toHaveLength(9);
    expect(routed).not.toContain('UK 8');
    expect(routed).not.toContain('28');
  });

  it('keeps the full list when no family resolves', () => {
    // No category picked yet — honest, since size can't be resolved yet.
    expect(namesOf(sizesForCategoryRoute(sizes, categories, ''))).toHaveLength(38);
    expect(namesOf(sizesForCategoryRoute(sizes, categories, null))).toHaveLength(38);
    // A picked category with no family (bags) keeps the full list too.
    expect(namesOf(sizesForCategoryRoute(sizes, categories, 'home', 'home-cookware'))).toHaveLength(38);
  });

  it('falls back to the full list when a routed family has no rows', () => {
    // A taxonomy missing the uk/eu rows must not offer an empty picker.
    const noNumeric = sizes.filter((n) => n.sizeSystem !== 'uk' && n.sizeSystem !== 'eu');
    const routed = sizesForCategoryRoute(noNumeric, categories, 'women', 'women-shoes');
    expect(routed).toHaveLength(noNumeric.length);
  });

  it('keeps taxonomy order inside a routed family', () => {
    const routed = namesOf(sizesForCategoryRoute(sizes, categories, 'men', 'men-shoes'));
    const expectedOrder = sizes
      .filter((n) => n.sizeSystem === 'uk' || n.sizeSystem === 'eu')
      .map((n) => n.name);
    expect(routed).toEqual(expectedOrder);
  });

  it('only ever offers sizes tagged with the routed family', () => {
    // Consistency lock: routing and the size_system tags are one system —
    // a routed list may never contain a size outside the routed families.
    for (const [categoryId, subcategoryId] of [
      ['women', 'women-shoes'],
      ['men', 'men-clothing'],
      ['kids', 'kids-shoes'],
      ['designer', 'designer-clothing'],
    ] as const) {
      const systems = routeSizeSystemsForCategory(categories, categoryId, subcategoryId)!;
      for (const node of sizesForCategoryRoute(sizes, categories, categoryId, subcategoryId)) {
        expect(systems).toContain(node.sizeSystem);
      }
    }
  });
});

// ── 2. Composer wiring — the Size picker asks the router ───────────────────

describe('composer size routing wiring', () => {
  const src = readSrc('../hooks/sell/useSellScreenData.ts');

  it('routes the Size picker vocabulary through the taxonomy router', () => {
    // The regression this protects: pickerTaxonomy.size reverting to the
    // flat `sizes.map(...)` list. The routed call must carry BOTH the picked
    // category and subcategory — the leaf is the honest signal.
    expect(src).toContain('sizesForCategoryRoute(sizes, categories, category, subcategory)');
    expect(src).not.toMatch(/size:\s*sizes\.map\(\(n\) => n\.name\)/);
  });
});

// ── 3. Bulk List wiring — brand/size through the picker grammar ────────────

describe('BulkListingScreen picker convergence wiring', () => {
  const src = readSrc('../screens/BulkListingScreen.tsx');
  // The draft form lives in components/bulkListing/ after the decomposition —
  // the picker requests are raised there and fulfilled by the screen's sheet.
  const sheetSrc = readSrc('../components/bulkListing/BulkDraftSheet.tsx');

  it('opens brand and size through the picker, not free-text fields', () => {
    expect(sheetSrc).toContain("onOpenPicker('Brand')");
    expect(sheetSrc).toContain("onOpenPicker('Size')");
    // The former free-text fields are gone — no AppInput in the draft form
    // carries the brand/size labels any more; they are picker rows.
    const appInputBlocks = sheetSrc.match(/<AppInput[\s\S]*?\/>/g) ?? [];
    expect(
      appInputBlocks.some((block) =>
        block.includes("bulkListing.field.brand") || block.includes("bulkListing.field.size"),
      ),
    ).toBe(false);
    expect(sheetSrc).toContain("SellPickerRow");
  });

  it('routes the size vocabulary by the draft category and keeps the escape hatch', () => {
    expect(src).toContain('sizesForCategoryRoute(sizes, categories, form.category, form.subcategory)');
    // Brand and size are the vocabulary's open fields — the typed query stays
    // enterable; category/condition (closed) do not get the row.
    expect(src).toContain("pickerMode === 'Brand' || pickerMode === 'Size'");
    expect(src).toContain("t('bulkListing.pickerUseCustom'");
  });

  it('searches the 55-brand vocabulary like the category picker', () => {
    expect(src).toContain("searchable={pickerMode === 'Category' || pickerMode === 'Brand'}");
  });
});

// ── 4. Import workbench wiring — pickers + display resolution ──────────────

describe('CatalogImportItemScreen picker convergence wiring', () => {
  const src = readSrc('../screens/CatalogImportItemScreen.tsx');

  it('edits the taxonomy fields through the picker, the rest through the modal', () => {
    // The picker set is exactly the four taxonomy-typed fields.
    expect(src).toMatch(
      /TAXONOMY_FIELD_KEYS[^=]*=\s*new Set\(\[\s*'category',\s*'brand',\s*'size',\s*'condition',\s*\]\)/,
    );
    // The modal is gated so taxonomy fields never reach the free text.
    expect(src).toContain('visible={editing !== null && taxonomyPicker === null}');
    expect(src).toContain('visible={editing !== null && taxonomyPicker !== null}');
  });

  it('writes the canonical form — node id for category, name otherwise', () => {
    // A category pick writes the node id through the label→id map; brand/
    // size/condition write the canonical name (or the typed custom value).
    expect(src).toContain('categoryPicker.labelToId.get(label) ?? label');
    expect(src).toContain('sizesForCategoryRoute(');
  });

  it('resolves a stored category node id to its display name for rendering', () => {
    // Wave 80's flagged polish: 'women-clothing' must not render raw.
    expect(src).toContain('resolveTaxonomyName(rawResolved, categories)');
    // The imported (source) side stays verbatim — only the resolved side
    // resolves.
    expect(src).toContain('spec.key === \'category\' && rawResolved');
  });

  it('keeps the free-text escape for the open vocabularies only', () => {
    expect(src).toContain('customEntryLabel: customBrandOrSize');
    // Category and condition offer vocabulary only.
    expect(src).toMatch(/case 'category':[\s\S]*?customEntryLabel: undefined/);
    expect(src).toMatch(/case 'condition':[\s\S]*?customEntryLabel: undefined/);
  });
});

// ── 5. The vocabulary the pickers converge on ──────────────────────────────

describe('the converged vocabulary', () => {
  it('carries the full brand set with the picker tail intact', () => {
    expect(brands.length).toBeGreaterThanOrEqual(55);
    expect(brands.some((b) => b.id === 'brand-other')).toBe(true);
    expect(brands[brands.length - 1]?.id).toBe('brand-other');
  });

  it('carries every routed size family in the seed', () => {
    const families = new Set(sizes.map((n) => n.sizeSystem));
    expect(families).toEqual(new Set(['alpha', 'uk', 'us', 'eu', 'waist']));
  });

  it('carries the four canonical conditions', () => {
    expect(conditions.map((n) => n.name)).toEqual([
      'New with tags', 'Very good', 'Good', 'Satisfactory',
    ]);
  });
});