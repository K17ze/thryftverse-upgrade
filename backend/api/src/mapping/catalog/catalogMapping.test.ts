/**
 * mapping/catalog — wave-80 unit locks for the import mapping layer.
 *
 * This layer had ZERO test coverage before wave 80 while carrying the
 * versioned contracts the import pipeline trusts. The rebuild converges its
 * canonical targets on taxonomy_nodes (migrations 171 + 413 + 414), so the
 * locks prove the contract against the seed that actually exists:
 *
 *   1. Canonical convergence (parity locks) — every EBAY_CATEGORY_MAP
 *      target is a seeded category node id; every CONDITION_RANK key and
 *      eBay condition target is a seeded condition name; every group-size
 *      map canonical has a seeded size row (the grammar's orphaned-vocabulary
 *      era is over — taxonomySeedParity locks the same for sizes; asserted
 *      here so this suite stands alone).
 *   2. seller_package — the CSV's free-text category/condition/size columns
 *      resolve through the taxonomy vocabulary; without a vocabulary (or
 *      with an unrecognised value) the honest answer is null + a reason
 *      code, never a guess.
 *   3. Brand resolver integration — known brands converge to canonical
 *      display names through lib/brandResolver's grammar; unknown brands
 *      land verbatim with marketplace provenance.
 *   4. Anti-guess guard — an unmappable required field surfaces as
 *      missing/low-confidence so the item lands needs_input downstream,
 *      and the publication readiness path can never invent a value.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  EBAY_CATEGORY_MAP,
  CATEGORY_MAPPING_VERSION,
  PROHIBITED_CATEGORIES,
  mapCategory,
} from './categoryMapping.js';
import {
  CONDITION_RANK,
  EBAY_CONDITION_MAP,
  CONDITION_MAPPING_VERSION,
  assertNoConditionUpgrade,
  mapCondition,
} from './conditionMapping.js';
import {
  TOP_SIZE_MAP,
  BOTTOM_SIZE_MAP,
  SHOE_SIZE_MAP,
  DRESS_SIZE_MAP,
  SIZE_MAPPING_VERSION,
  mapSize,
} from './sizeMapping.js';
import { BRAND_MAPPING_VERSION, mapBrand } from './brandMapping.js';
import {
  fromMarketplace,
  validateCanonicalCandidate,
} from './canonicalListingSchema.js';
import type { CanonicalListingCandidate } from '../../domain/catalogImports/catalogImportTypes.js';
import { buildSeededTaxonomy, seededVocabulary } from '../../__tests__/taxonomySeedFixture.js';
import type { TaxonomyBrandNode } from '../../lib/brandResolver.js';

const SEED = buildSeededTaxonomy();
const VOCAB = seededVocabulary();

const CATEGORY_IDS = new Set(
  [...SEED.values()].filter((n) => n.type === 'category').map((n) => n.id),
);
const CONDITION_NAMES = new Set(
  [...SEED.values()].filter((n) => n.type === 'condition').map((n) => n.name),
);
const SIZE_NAMES = new Set(
  [...SEED.values()].filter((n) => n.type === 'size').map((n) => n.name),
);
const BRAND_ROWS: TaxonomyBrandNode[] = [...SEED.values()]
  .filter((n) => n.type === 'brand')
  .map((n) => ({ id: n.id, name: n.name, synonyms: n.synonyms }));

// ── 1. Canonical convergence — parity against the seed ───────────────────

test('every eBay category target is a seeded taxonomy node id', () => {
  assert.ok(Object.keys(EBAY_CATEGORY_MAP).length >= 10, 'the eBay table kept its reviewed coverage');
  for (const [leaf, entry] of Object.entries(EBAY_CATEGORY_MAP)) {
    assert.ok(
      CATEGORY_IDS.has(entry.canonical),
      `EBAY_CATEGORY_MAP['${leaf}'] → '${entry.canonical}' has no taxonomy category row`,
    );
    assert.ok(!PROHIBITED_CATEGORIES.has(entry.canonical), `eBay leaf '${leaf}' maps to a prohibited category`);
  }
});

test('the ambiguous eBay leaves are deliberately unmapped, not guessed', () => {
  // Gender/type-ambiguous source leaves with no single taxonomy home stay
  // out of the table — they land unmapped_category → needs_input instead
  // of a coin-flip target. (Documented in categoryMapping.ts's header.)
  for (const leaf of ['93427', '58000', '58003', '58004']) {
    assert.equal(EBAY_CATEGORY_MAP[leaf], undefined, `leaf ${leaf} must not carry a guessed target`);
    const field = mapCategory('ebay', leaf);
    assert.equal(field.value, null);
    assert.equal(field.reasonCode, 'unmapped_category');
  }
});

test('every condition target is a seeded canonical condition name', () => {
  for (const [id, entry] of Object.entries(EBAY_CONDITION_MAP)) {
    assert.ok(
      CONDITION_NAMES.has(entry.canonical),
      `EBAY_CONDITION_MAP['${id}'] → '${entry.canonical}' has no taxonomy condition row`,
    );
  }
  for (const name of Object.keys(CONDITION_RANK)) {
    assert.ok(CONDITION_NAMES.has(name), `CONDITION_RANK key '${name}' has no taxonomy condition row`);
  }
});

test('every group-size map canonical has a seeded size row (the orphaned grammar is converged)', () => {
  const maps: Array<[string, Record<string, { canonical: string }>]> = [
    ['TOP_SIZE_MAP', TOP_SIZE_MAP],
    ['BOTTOM_SIZE_MAP', BOTTOM_SIZE_MAP],
    ['SHOE_SIZE_MAP', SHOE_SIZE_MAP],
    ['DRESS_SIZE_MAP', DRESS_SIZE_MAP],
  ];
  for (const [mapName, map] of maps) {
    for (const [sourceLabel, entry] of Object.entries(map)) {
      assert.ok(
        SIZE_NAMES.has(entry.canonical),
        `${mapName}['${sourceLabel}'] → '${entry.canonical}' has no taxonomy size row`,
      );
    }
  }
});

// ── 2. eBay table behaviour (retargeted, same grammar) ────────────────────

test('mapCategory resolves eBay leaves to node ids with the table version', () => {
  const jackets = mapCategory('ebay', '57988');
  assert.equal(jackets.value, 'women-clothing');
  assert.equal(jackets.confidence, 'high');
  assert.equal(jackets.sourceKind, 'deterministic_map');
  assert.equal(jackets.mappingVersion, CATEGORY_MAPPING_VERSION);
  assert.equal(jackets.sourceValue, '57988');

  const watches = mapCategory('ebay', '58002');
  assert.equal(watches.value, 'designer-jewellery');
  assert.equal(watches.confidence, 'medium');
  assert.equal(watches.reasonCode, 'taxonomy_single_jewellery_node');

  // Unknown / missing leaves stay honest.
  assert.equal(mapCategory('ebay', '00000').value, null);
  assert.equal(mapCategory('ebay', null).reasonCode, 'unmapped_category');
  assert.equal(mapCategory('depop', 'anything').value, null);
});

test('mapCondition keeps the eBay table and the anti-upgrade guard', () => {
  assert.equal(mapCondition('ebay', '4000').value, 'Very good');
  assert.equal(mapCondition('ebay', '1000').value, 'New with tags');
  assert.equal(mapCondition('ebay', '6000').value, 'Satisfactory');
  assert.equal(mapCondition('ebay', '9999').reasonCode, 'unmapped_condition');
  assert.equal(mapCondition('ebay', null).value, null);

  // The guard refuses any mapping that would improve a recognisable
  // canonical source label.
  assert.equal(assertNoConditionUpgrade('Very good', 'New with tags'), false);
  assert.equal(assertNoConditionUpgrade('New with tags', 'Good'), true);
  const upgrade = mapCondition('seller_package', 'New with tags', VOCAB);
  // A canonical source label resolving to itself is not an upgrade —
  // the vocabulary tier returns it directly (rank-neutral).
  assert.equal(upgrade.value, 'New with tags');
});

// ── 3. seller_package — vocabulary resolution, never a guess ──────────────

test('seller_package categories resolve through the taxonomy vocabulary', () => {
  const cases: Array<[string, string | null]> = [
    ['Women', 'women'],
    ['women', 'women'],
    ['WOMEN', 'women'],
    ['Hobbies & collectables', 'hobbies'],
    ['Sportswear', 'sports'],
    ['women-clothing', 'women-clothing'],
    // Unrecognised free text — honest null, never a guess.
    ['My Stuff', null],
    ['Clothing', null], // ambiguous child name, no parent in the category column
  ];
  for (const [input, expected] of cases) {
    const field = mapCategory('seller_package', input, VOCAB);
    assert.equal(field.value, expected, `seller_package category '${input}'`);
    if (expected === null) {
      assert.equal(field.reasonCode, 'unmapped_category');
      assert.equal(field.confidence, 'low');
    } else {
      assert.equal(field.confidence, 'high');
    }
  }
});

test('seller_package without a vocabulary degrades to honest unmapped, never a guess', () => {
  const withVocab = mapCategory('seller_package', 'Women', VOCAB);
  const withoutVocab = mapCategory('seller_package', 'Women');
  assert.equal(withVocab.value, 'women');
  assert.equal(withoutVocab.value, null);
  assert.equal(withoutVocab.reasonCode, 'unmapped_category');
});

test('seller_package conditions resolve through the seeded synonyms', () => {
  const cases: Array<[string, string | null]> = [
    ['Used - Very Good', 'Very good'],
    ['used - fair', 'Satisfactory'],
    ['GOOD', 'Good'],
    ['nwt', 'New with tags'],
    ['New', null], // bare 'new' is ambiguous — migration 414 refuses it
    ['mint', null],
  ];
  for (const [input, expected] of cases) {
    const field = mapCondition('seller_package', input, VOCAB);
    assert.equal(field.value, expected, `seller_package condition '${input}'`);
    if (expected === null) {
      assert.equal(field.reasonCode, 'unmapped_condition');
    }
  }
  // No vocabulary → honest unmapped.
  assert.equal(mapCondition('seller_package', 'Good').value, null);
});

test('seller_package sizes resolve vocabulary-first, grammar for numerals', () => {
  // Vocabulary tier: a seeded size converges WITHOUT a category.
  const alpha = mapSize('seller_package', '2xl', null, VOCAB);
  assert.equal(alpha.size.value, 'XXL');
  assert.equal(alpha.size.confidence, 'high');
  assert.equal(alpha.originalLabel.value, '2xl');
  assert.equal(alpha.originalLabel.sourceValue, '2xl');

  const uk = mapSize('seller_package', 'uk 7', 'women-shoes', VOCAB);
  assert.equal(uk.size.value, 'UK 7');

  // Grammar tier: bare numerals need the category group.
  const shoe = mapSize('seller_package', '8', 'women-shoes', VOCAB);
  assert.equal(shoe.size.value, 'UK 8');

  const dress = mapSize('seller_package', '10', 'Evening gowns', VOCAB);
  assert.equal(dress.size.value, 'UK 10');

  // A numeral with no resolvable category stays honest.
  const unknownCat = mapSize('seller_package', '8', null, VOCAB);
  assert.equal(unknownCat.size.value, null);
  assert.equal(unknownCat.size.reasonCode, 'size_category_unknown');

  // Unmatched labels stay honest; the original label is ALWAYS preserved.
  const free = mapSize('seller_package', 'FREE', 'women-shoes', VOCAB);
  assert.equal(free.size.value, null);
  assert.equal(free.size.reasonCode, 'unmapped_size');
  assert.equal(free.originalLabel.value, 'FREE');

  // Missing size keeps the unmapped_size contract.
  assert.equal(mapSize('seller_package', null, 'women-shoes', VOCAB).size.reasonCode, 'unmapped_size');
});

// ── 4. Brand resolver integration ─────────────────────────────────────────

test('mapBrand converges known brands and passes unknown ones verbatim', () => {
  const nike = mapBrand('NIKE', BRAND_ROWS);
  assert.equal(nike.value, 'Nike');
  assert.equal(nike.sourceKind, 'deterministic_map');
  assert.equal(nike.mappingVersion, BRAND_MAPPING_VERSION);
  assert.equal(nike.sourceValue, 'NIKE');

  assert.equal(mapBrand('hermes', BRAND_ROWS).value, 'Hermès');
  assert.equal(mapBrand('levi strauss', BRAND_ROWS).value, "Levi's");
  assert.equal(mapBrand('docs', BRAND_ROWS).value, 'Dr. Martens');
  assert.equal(mapBrand('tommy', BRAND_ROWS).value, 'Tommy Hilfiger');

  // Unknown brand — verbatim, marketplace provenance, never rewritten.
  const unknown = mapBrand('OffBrand Ltd', BRAND_ROWS);
  assert.equal(unknown.value, 'OffBrand Ltd');
  assert.equal(unknown.sourceKind, 'marketplace');
  assert.equal(unknown.confidence, 'high');

  // Missing brand — null with low confidence (the previous shape).
  const missing = mapBrand(null, BRAND_ROWS);
  assert.equal(missing.value, null);
  assert.equal(missing.confidence, 'low');
  assert.equal(mapBrand('  ', BRAND_ROWS).value, null);
});

// ── 5. Anti-guess guard — needs_input flows through validation ────────────

test('an unmappable required field flags the candidate for seller review', () => {
  // The mapping layer's nulls must reach the readiness pipeline as
  // blocking issues — validateCanonicalCandidate is the gate that turns
  // them into needs_input. An invented value would pass silently; that
  // is the fabrication this lock forbids.
  const sizeMapping = mapSize('seller_package', null, null, VOCAB);
  const candidate: CanonicalListingCandidate = {
    title: fromMarketplace('Vintage Wool Coat', 'Vintage Wool Coat', 'high'),
    description: fromMarketplace('Proper description', 'Proper description', 'high'),
    priceGbp: fromMarketplace(45, '45.00', 'high'),
    currency: fromMarketplace('GBP', 'GBP', 'high'),
    category: mapCategory('seller_package', 'My Stuff', VOCAB),
    brand: mapBrand(null, BRAND_ROWS),
    size: sizeMapping.size,
    originalSizeLabel: sizeMapping.originalLabel,
    condition: mapCondition('seller_package', 'mint', VOCAB),
    quantity: fromMarketplace(1, '1', 'high'),
    sku: fromMarketplace<string | null>(null, undefined, 'low'),
    sourceUrl: fromMarketplace<string | null>(null, null, 'high'),
    tags: fromMarketplace<string[]>([], undefined, 'medium'),
  };

  const result = validateCanonicalCandidate(candidate);
  assert.equal(result.valid, false);
  assert.ok(result.missingFields.includes('category'), 'unmapped category blocks publication');
  assert.ok(result.missingFields.includes('condition'), 'unmapped condition blocks publication');
});

test('a fully-resolved seller_package item passes validation with no blocking issues', () => {
  const sizeMapping = mapSize('seller_package', 'M', 'women-clothing', VOCAB);
  const candidate: CanonicalListingCandidate = {
    title: fromMarketplace('Wool coat', 'Wool coat', 'high'),
    description: fromMarketplace('Proper description', 'Proper description', 'high'),
    priceGbp: fromMarketplace(45, '45.00', 'high'),
    currency: fromMarketplace('GBP', 'GBP', 'high'),
    category: mapCategory('seller_package', 'Women', VOCAB),
    brand: mapBrand('NIKE', BRAND_ROWS),
    size: sizeMapping.size,
    originalSizeLabel: sizeMapping.originalLabel,
    condition: mapCondition('seller_package', 'Used - Very good', VOCAB),
    quantity: fromMarketplace(1, '1', 'high'),
    sku: fromMarketplace<string | null>(null, undefined, 'low'),
    sourceUrl: fromMarketplace<string | null>(null, null, 'high'),
    tags: fromMarketplace<string[]>([], undefined, 'medium'),
  };

  const result = validateCanonicalCandidate(candidate);
  assert.equal(result.valid, true, `unexpected issues: ${JSON.stringify(result)}`);
  assert.equal(candidate.category.value, 'women');
  assert.equal(candidate.condition.value, 'Very good');
  assert.equal(candidate.size.value, 'M');
});

// ── Version bumps (reprocessing reproducibility) ──────────────────────────

test('the rebuilt tables carry v2 mapping versions', () => {
  assert.equal(CATEGORY_MAPPING_VERSION, '2.0.0');
  assert.equal(CONDITION_MAPPING_VERSION, '2.0.0');
  assert.equal(SIZE_MAPPING_VERSION, '2.0.0');
  assert.equal(BRAND_MAPPING_VERSION, '1.0.0');
});
