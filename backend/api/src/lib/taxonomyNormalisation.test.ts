/**
 * lib/taxonomyValidation.ts — wave-80 write-path normalisation locks.
 *
 * The normaliser is the convergence grammar every listing write path runs
 * before the INSERT/UPDATE (POST /listings, PATCH + revisions, batch edit,
 * import publication, sync push, clone/relist — the call sites are locked
 * in __tests__/listingTaxonomyWriteWiring.test.ts). These tests lock the
 * PURE grammar against the vocabulary that actually exists:
 *
 *   1. Seed-driven given/expected tables — EVERY canonical spelling the
 *      seed knows (node id, display_key, name, synonyms from migrations
 *      171 + 413 + 414, plus case variants) resolves to its canonical
 *      form. This is the "every spelling that MEANS a value collapses to
 *      it" guarantee, proven over the real seed, not a fixture.
 *   2. Grammar edges — root-first category resolution ('Sports' is the
 *      root, not 'cars-sports'), parent-aware subcategory disambiguation
 *      ('Clothing' resolves only with a parent), the folded-token size
 *      tier ('uk 7' == 'UK7' == 'UK 7'), and the condition anti-upgrade
 *      rule (bare 'new' is NOT a synonym — migration 414's header).
 *   3. Lenient pass-through — unmatched values survive verbatim; an empty
 *      vocabulary is the identity; a taxonomy outage degrades to
 *      pass-through (the async wiring contract).
 *
 * ORDERING NOTE: the module caches the loaded vocabulary for 60s. The
 * degradation test (throwing executor) is declared FIRST — it must run
 * before any test populates the cache, because a cache hit skips the
 * query entirely. node:test runs top-level tests sequentially in
 * declaration order.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  loadListingTaxonomyVocabulary,
  normaliseListingTaxonomyValues,
  normaliseListingWriteFields,
  resolveBrandCanonical,
  resolveCategoryNodeId,
  resolveConditionName,
  resolveSizeName,
  resolveSubcategoryNodeId,
  type TaxonomyExecutor,
} from './taxonomyValidation.js';
import { normalizeBrandToken } from './brandResolver.js';
import {
  buildSeededTaxonomy,
  seededVocabulary,
} from '../__tests__/taxonomySeedFixture.js';

const VOCAB = seededVocabulary();
const SEED = buildSeededTaxonomy();

// ── 0. Degradation (must run before the cache is populated) ──────────────

test('a taxonomy outage degrades the wiring helper to pass-through', async () => {
  const throwing: TaxonomyExecutor = {
    async query() {
      throw new Error('connection refused');
    },
  };
  const fields = { category: 'sportswear', brand: 'NIKE', size: '2xl' };
  const result = await normaliseListingWriteFields(throwing, fields);
  assert.deepEqual(result, fields);
  // The failure must not poison the cache — a later load still works.
  const loaded = await loadListingTaxonomyVocabulary(throwing);
  assert.deepEqual(loaded, []);
});

// ── 1. Seed-driven given/expected tables ──────────────────────────────────

test('every seeded category spelling converges to its node id', () => {
  const categories = [...SEED.values()].filter((n) => n.type === 'category');
  assert.ok(categories.length >= 60, `expected the full seeded category set, got ${categories.length}`);

  for (const node of categories) {
    // Root nodes own the l.category column's vocabulary: every spelling —
    // id, display key, name, synonyms — resolves through the category
    // resolver, in any case.
    if (node.parentId === null) {
      for (const spelling of [node.id, node.displayKey, node.name, ...node.synonyms]) {
        if (!spelling) continue;
        assert.equal(
          resolveCategoryNodeId(spelling, VOCAB),
          node.id,
          `root category spelling '${spelling}' (node ${node.id})`,
        );
        assert.equal(
          resolveCategoryNodeId(spelling.toUpperCase(), VOCAB),
          node.id,
          `root category spelling '${spelling.toUpperCase()}' (node ${node.id})`,
        );
      }
    }

    // Non-root nodes: id/display_key spellings converge through the
    // category resolver (globally unique). Their NAMES are parent-scoped
    // by design — a unique name ('Trading cards') resolves through the
    // subcategory resolver without context; an ambiguous one ('Clothing')
    // resolves only with a parent and must NOT be guessable here.
    for (const spelling of [node.id, node.displayKey]) {
      if (!spelling || node.parentId === null) continue;
      assert.equal(
        resolveCategoryNodeId(spelling, VOCAB),
        node.id,
        `subcategory id spelling '${spelling}' (node ${node.id})`,
      );
      assert.equal(
        resolveCategoryNodeId(spelling.toUpperCase(), VOCAB),
        node.id,
        `subcategory id spelling '${spelling.toUpperCase()}' (node ${node.id})`,
      );
    }

    // Unique child names resolve via the subcategory tier; ambiguous ones
    // (a name shared across parents) stay null without a parent hint.
    if (node.parentId !== null) {
      const nameOwners = categories.filter(
        (c) => c.name.toLowerCase() === node.name.toLowerCase() || c.id === node.id,
      );
      const viaSubcategory = resolveSubcategoryNodeId(node.name, null, VOCAB);
      if (nameOwners.length === 1) {
        assert.equal(viaSubcategory, node.id, `unique child name '${node.name}' (${node.id})`);
      } else {
        assert.equal(viaSubcategory, null, `ambiguous child name '${node.name}' must not guess (${node.id})`);
      }
    }
  }
});

test('the documented drift examples converge (the P2 #25 leak, closed)', () => {
  // The exact drift the dead normaliser's header claimed to fix.
  assert.equal(resolveCategoryNodeId('sportswear', VOCAB), 'sports');
  assert.equal(resolveCategoryNodeId('Sportswear', VOCAB), 'sports');
  assert.equal(resolveCategoryNodeId('hobbies & collectables', VOCAB), 'hobbies');
  assert.equal(resolveCategoryNodeId('Hobbies & collectables', VOCAB), 'hobbies');
});

test('every seeded condition spelling converges to its canonical name', () => {
  const conditions = [...SEED.values()].filter((n) => n.type === 'condition');
  assert.equal(conditions.length, 4, 'the canonical condition set is exactly four');

  for (const node of conditions) {
    for (const spelling of [node.name, node.name.toUpperCase(), node.name.toLowerCase(), ...node.synonyms]) {
      assert.equal(
        resolveConditionName(spelling, VOCAB),
        node.name,
        `condition spelling '${spelling}' (node ${node.id})`,
      );
    }
  }

  // Migration 414's used-market labels.
  assert.equal(resolveConditionName('Used - Very Good', VOCAB), 'Very good');
  assert.equal(resolveConditionName('used - fair', VOCAB), 'Satisfactory');
  assert.equal(resolveConditionName('NWT', VOCAB), 'New with tags');
});

test('the condition anti-upgrade rule holds at the vocabulary tier', () => {
  // 'New' alone is ambiguous between NWT and new-without-tags — migration
  // 414 deliberately does not seed it, so it must NOT converge.
  assert.equal(resolveConditionName('New', VOCAB), null);
  assert.equal(resolveConditionName('new', VOCAB), null);
  // Unrecognised marketing copy never converges either.
  assert.equal(resolveConditionName('mint condition', VOCAB), null);
});

test('every seeded size spelling and folded variant converges to its name', () => {
  const sizes = [...SEED.values()].filter((n) => n.type === 'size');
  assert.ok(sizes.length >= 38, `expected 38+ seeded sizes, got ${sizes.length}`);

  for (const node of sizes) {
    const spellings = [
      node.name,
      node.name.toLowerCase(),
      node.name.toUpperCase(),
      ...node.synonyms,
      ...node.synonyms.map((s) => s.toUpperCase()),
    ];
    for (const spelling of spellings) {
      assert.equal(
        resolveSizeName(spelling, VOCAB),
        node.name,
        `size spelling '${spelling}' (node ${node.id})`,
      );
    }
  }

  // Folded-token tier: spaces/punctuation dropped.
  assert.equal(resolveSizeName('uk 7', VOCAB), 'UK 7');
  assert.equal(resolveSizeName('UK7', VOCAB), 'UK 7');
  assert.equal(resolveSizeName('UK-10', VOCAB), 'UK 10');
  assert.equal(resolveSizeName('us 8', VOCAB), 'US 8');
  assert.equal(resolveSizeName('eu 42', VOCAB), 'EU 42');
  assert.equal(resolveSizeName('28 W', VOCAB), '28');
  assert.equal(resolveSizeName('2XL', VOCAB), 'XXL');
  assert.equal(resolveSizeName('2x', VOCAB), 'XXL');
  assert.equal(resolveSizeName('One Size', VOCAB), 'One size');

  // Bare numerals are NOT vocabulary-resolvable — they need the category
  // grammar ('8' is a dress or a shoe size only once the category says).
  assert.equal(resolveSizeName('8', VOCAB), null);
  // Unmatched sizes stay honest.
  assert.equal(resolveSizeName('FREE SIZE', VOCAB), null);
});

test('size folded tokens carry no cross-node collisions in the seed', () => {
  // A collision would make resolution order-dependent between two
  // different canonical names — the seed must stay collision-free.
  const byToken = new Map<string, string[]>();
  for (const node of [...SEED.values()].filter((n) => n.type === 'size')) {
    for (const spelling of [node.name, ...node.synonyms]) {
      const token = normalizeBrandToken(spelling);
      if (!token) continue;
      const targets = byToken.get(token) ?? [];
      if (!targets.includes(node.name)) targets.push(node.name);
      byToken.set(token, targets);
    }
  }
  for (const [token, targets] of byToken) {
    assert.equal(targets.length, 1, `folded token '${token}' collides: ${targets.join(' vs ')}`);
  }
});

test('every seeded brand canonical name resolves, and the drift examples converge', () => {
  const brands = [...SEED.values()].filter((n) => n.type === 'brand');
  assert.ok(brands.length >= 55, `expected 55+ seeded brands, got ${brands.length}`);

  for (const node of brands) {
    assert.equal(resolveBrandCanonical(node.name, VOCAB), node.name, `brand '${node.id}'`);
  }

  // The recorded drift examples (wave 79 header + migration 413 decisions).
  assert.equal(resolveBrandCanonical('NIKE', VOCAB), 'Nike');
  assert.equal(resolveBrandCanonical('hermes', VOCAB), 'Hermès');
  assert.equal(resolveBrandCanonical('HERMÈS', VOCAB), 'Hermès');
  assert.equal(resolveBrandCanonical('levis', VOCAB), "Levi's");
  assert.equal(resolveBrandCanonical('levi strauss', VOCAB), "Levi's");
  assert.equal(resolveBrandCanonical('hm', VOCAB), 'H&M');
  assert.equal(resolveBrandCanonical('docs', VOCAB), 'Dr. Martens');
  assert.equal(resolveBrandCanonical('tnf', VOCAB), 'The North Face');
  assert.equal(resolveBrandCanonical('tommy', VOCAB), 'Tommy Hilfiger');
  assert.equal(resolveBrandCanonical('calvin-klein', VOCAB), 'Calvin Klein');
  // Unknown brands are reported unresolved — callers keep the raw value.
  assert.equal(resolveBrandCanonical('OffBrand Ltd', VOCAB), null);
});

// ── 2. Category / subcategory grammar edges ───────────────────────────────

test('category resolution is root-first and never guesses a child', () => {
  // 'Sports' is the ROOT node; 'cars-sports' is also named 'Sports' but
  // the root wins — l.category historically stores root spellings.
  assert.equal(resolveCategoryNodeId('Sports', VOCAB), 'sports');
  // A child's NAME without a parent context is ambiguous — no guess.
  assert.equal(resolveCategoryNodeId('Clothing', VOCAB), null);
  assert.equal(resolveCategoryNodeId('Shoes', VOCAB), null);
  // Child ids and display keys still converge (globally unique).
  assert.equal(resolveCategoryNodeId('women-clothing', VOCAB), 'women-clothing');
  assert.equal(resolveCategoryNodeId('WOMEN-CLOTHING', VOCAB), 'women-clothing');
  assert.equal(resolveCategoryNodeId('hob-trading', VOCAB), 'hob-trading');
  // Unmatched values stay null (write path keeps the raw value).
  assert.equal(resolveCategoryNodeId('Vintage', VOCAB), null);
  assert.equal(resolveCategoryNodeId('', VOCAB), null);
  assert.equal(resolveCategoryNodeId(null, VOCAB), null);
});

test('subcategory resolution is parent-aware and refuses ambiguous names', () => {
  // Parent-aware: the same name resolves exactly when the write says which
  // parent it means.
  assert.equal(resolveSubcategoryNodeId('Clothing', 'women', VOCAB), 'women-clothing');
  assert.equal(resolveSubcategoryNodeId('Clothing', 'men', VOCAB), 'men-clothing');
  assert.equal(resolveSubcategoryNodeId('clothing', 'women', VOCAB), 'women-clothing');
  assert.equal(resolveSubcategoryNodeId('Classic', 'cars', VOCAB), 'cars-classic');
  assert.equal(resolveSubcategoryNodeId('Classic', 'yachts', VOCAB), 'yachts-classic');
  // No parent hint: ambiguous names pass through (null), never guessed.
  assert.equal(resolveSubcategoryNodeId('Clothing', null, VOCAB), null);
  assert.equal(resolveSubcategoryNodeId('Classic', null, VOCAB), null);
  // Globally unique names resolve without context.
  assert.equal(resolveSubcategoryNodeId('Trading cards', null, VOCAB), 'hob-trading');
  assert.equal(resolveSubcategoryNodeId('trading cards', null, VOCAB), 'hob-trading');
  assert.equal(resolveSubcategoryNodeId('Board games', null, VOCAB), 'hob-board');
  // Exact ids always win.
  assert.equal(resolveSubcategoryNodeId('women-shoes', null, VOCAB), 'women-shoes');
  assert.equal(resolveSubcategoryNodeId('women-shoes', 'men', VOCAB), 'women-shoes');
  // A parent hint that itself does not resolve disables the parent tier.
  assert.equal(resolveSubcategoryNodeId('Clothing', 'not-a-category', VOCAB), null);
});

// ── 3. Pure field normaliser ──────────────────────────────────────────────

test('normaliseListingTaxonomyValues converges the whole field set leniently', () => {
  const result = normaliseListingTaxonomyValues(
    {
      category: 'Sportswear',
      subcategory: 'Cycling',
      brand: 'NIKE',
      size: '2xl',
      condition: 'good',
    },
    VOCAB,
  );
  assert.equal(result.category, 'sports');
  assert.equal(result.subcategory, 'spt-cycling');
  assert.equal(result.brand, 'Nike');
  assert.equal(result.size, 'XXL');
  assert.equal(result.condition, 'Good');
});

test('the normaliser chains the write category into the subcategory parent tier', () => {
  // A create carrying both converges both — the subcategory's ambiguous
  // name resolves through the normalised category.
  const result = normaliseListingTaxonomyValues(
    { category: 'Women', subcategory: 'Clothing' },
    VOCAB,
  );
  assert.equal(result.category, 'women');
  assert.equal(result.subcategory, 'women-clothing');

  const men = normaliseListingTaxonomyValues(
    { category: 'Men', subcategory: 'Clothing' },
    VOCAB,
  );
  assert.equal(men.category, 'men');
  assert.equal(men.subcategory, 'men-clothing');
});

test('undefined, null and unmatched values survive the round trip untouched', () => {
  const result = normaliseListingTaxonomyValues(
    {
      category: 'Vintage', // unmatched — verbatim
      subcategory: undefined,
      brand: null,
      size: 'FREE SIZE', // unmatched — verbatim
      condition: 'mint', // unmatched — verbatim
    },
    VOCAB,
  );
  assert.equal(result.category, 'Vintage');
  assert.equal(result.subcategory, undefined);
  assert.equal(result.brand, null);
  assert.equal(result.size, 'FREE SIZE');
  assert.equal(result.condition, 'mint');

  // Empty vocabulary is the identity — the lenient floor.
  const identity = normaliseListingTaxonomyValues(
    { category: 'sportswear', brand: 'NIKE', size: '2xl', condition: 'good' },
    [],
  );
  assert.deepEqual(identity, {
    category: 'sportswear',
    subcategory: undefined,
    brand: 'NIKE',
    size: '2xl',
    condition: 'good',
  });
});

// ── 4. Wiring helper over seeded rows ─────────────────────────────────────

function seededExecutor(): TaxonomyExecutor {
  const rows = [...SEED.values()]
    .filter((n) => ['category', 'condition', 'size', 'brand'].includes(n.type))
    .map((n) => ({
      id: n.id,
      name: n.name,
      display_key: n.displayKey,
      type: n.type,
      parent_id: n.parentId,
      sort_order: n.sortOrder,
      synonyms: n.synonyms,
    }));
  return {
    async query() {
      return { rows, rowCount: rows.length };
    },
  } as unknown as TaxonomyExecutor;
}

test('normaliseListingWriteFields converges a create-shaped payload end to end', async () => {
  const result = await normaliseListingWriteFields(seededExecutor(), {
    category: 'sportswear',
    subcategory: 'cycling',
    brand: 'HERMÈS',
    size: 'uk 7',
    condition: 'Used - Very good',
  });
  assert.equal(result.category, 'sports');
  assert.equal(result.subcategory, 'spt-cycling');
  assert.equal(result.brand, 'Hermès');
  assert.equal(result.size, 'UK 7');
  assert.equal(result.condition, 'Very good');

  // Lenient pass-through at the wiring tier too.
  const passthrough = await normaliseListingWriteFields(seededExecutor(), {
    category: 'Vintage',
    size: 'FREE',
  });
  assert.equal(passthrough.category, 'Vintage');
  assert.equal(passthrough.size, 'FREE');
});
