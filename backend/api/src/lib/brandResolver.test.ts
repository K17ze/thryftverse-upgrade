/**
 * lib/brandResolver.ts — unit locks for the taxonomy brand vocabulary.
 *
 * The resolver is the single grammar every brand consumer converges on
 * (search endpoint now; write-path normaliser and client vocabularies in
 * wave 80). These tests lock:
 *   - the three match tiers (exact > normalized > synonym) and what each
 *     covers: case, accent (NFKD diacritic strip), punctuation/spacing,
 *   - the synonym-shadowing rule (a synonym never shadows a brand's own
 *     normalized name),
 *   - lenient pass-through for unknown brands (the marketplace is open —
 *     the resolver reports, it never rejects or rewrites),
 *   - search ranking exact > prefix > contains with brand-order ties,
 *     synonym hits after name hits, and the empty-query contract.
 *
 * Fixture brands mirror the seeded vocabulary (migrations 171 + 413) so the
 * grammar is proven against the shapes that actually exist in the table.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createBrandResolver,
  normalizeBrandToken,
  resolveBrand,
  searchBrands,
  type TaxonomyBrandNode,
} from './brandResolver.js';

const BRANDS: TaxonomyBrandNode[] = [
  { id: 'brand-nike', name: 'Nike' },
  { id: 'brand-hermes', name: 'Hermès' },
  { id: 'brand-stussy', name: 'Stussy', synonyms: ['stüssy'] },
  { id: 'brand-hm', name: 'H&M', synonyms: ['hm'] },
  { id: 'brand-levis', name: "Levi's", synonyms: ['levi', 'levis', 'levi strauss'] },
  { id: 'brand-the-north-face', name: 'The North Face', synonyms: ['north face', 'tnf'] },
  { id: 'brand-louis-vuitton', name: 'Louis Vuitton', synonyms: ['lv'] },
  { id: 'brand-calvin-klein', name: 'Calvin Klein' },
  { id: 'brand-dr-martens', name: 'Dr. Martens', synonyms: ['docs'] },
  { id: 'brand-celine', name: 'Celine', synonyms: ['céline'] },
  { id: 'brand-other', name: 'Other' },
];

// ── normalizeBrandToken ────────────────────────────────────────────────────

test('normalizeBrandToken folds case, accents, punctuation and spacing', () => {
  assert.equal(normalizeBrandToken('H&M'), 'hm');
  assert.equal(normalizeBrandToken("Levi's"), 'levis');
  assert.equal(normalizeBrandToken('Dr. Martens'), 'drmartens');
  assert.equal(normalizeBrandToken('dr martens'), 'drmartens');
  assert.equal(normalizeBrandToken('Stüssy'), 'stussy');
  assert.equal(normalizeBrandToken('Hermès'), 'hermes');
  assert.equal(normalizeBrandToken('Céline'), 'celine');
  assert.equal(normalizeBrandToken('Off-White'), 'offwhite');
  assert.equal(normalizeBrandToken('  '), '');
  assert.equal(normalizeBrandToken('!!!'), '');
});

// ── resolveBrand: match tiers ──────────────────────────────────────────────

test('canonical name matches exactly, byte-equal', () => {
  const r = resolveBrand('Nike', BRANDS);
  assert.equal(r.resolved, true);
  assert.equal(r.match, 'exact');
  assert.equal(r.nodeId, 'brand-nike');
  assert.equal(r.canonicalName, 'Nike');
});

test('case variants resolve through the normalized tier', () => {
  for (const input of ['NIKE', 'nike', 'NiKe']) {
    const r = resolveBrand(input, BRANDS);
    assert.equal(r.resolved, true, input);
    assert.equal(r.match, 'normalized', input);
    assert.equal(r.nodeId, 'brand-nike', input);
  }
});

test('accent variants resolve through the normalized tier', () => {
  const hermes = resolveBrand('Hermes', BRANDS);
  assert.equal(hermes.nodeId, 'brand-hermes');
  assert.equal(hermes.match, 'normalized');

  const accented = resolveBrand('HERMÈS', BRANDS);
  assert.equal(accented.nodeId, 'brand-hermes');
  assert.equal(accented.match, 'normalized');

  const stussy = resolveBrand('Stüssy', BRANDS);
  assert.equal(stussy.nodeId, 'brand-stussy');
  assert.equal(stussy.match, 'normalized');
});

test('punctuation and spacing variants resolve through the normalized tier', () => {
  const cases: Array<[string, string]> = [
    ['levis', 'brand-levis'],
    ["LEVI'S", 'brand-levis'],
    ['calvin-klein', 'brand-calvin-klein'],
    ['CALVIN KLEIN', 'brand-calvin-klein'],
    ['drmartens', 'brand-dr-martens'],
  ];
  for (const [input, nodeId] of cases) {
    const r = resolveBrand(input, BRANDS);
    assert.equal(r.resolved, true, input);
    assert.equal(r.nodeId, nodeId, input);
  }
});

test('synonyms resolve for genuinely different words', () => {
  const cases: Array<[string, string]> = [
    ['tnf', 'brand-the-north-face'],
    ['north face', 'brand-the-north-face'],
    ['lv', 'brand-louis-vuitton'],
    ['levi strauss', 'brand-levis'],
    ['docs', 'brand-dr-martens'],
  ];
  for (const [input, nodeId] of cases) {
    const r = resolveBrand(input, BRANDS);
    assert.equal(r.resolved, true, input);
    assert.equal(r.nodeId, nodeId, input);
    assert.equal(r.match, 'synonym', input);
  }

  // 'céline' normalizes to the brand's own name token, so the name tier
  // wins over the synonym tier — the accented spelling resolves, just
  // through 'normalized' rather than 'synonym'.
  const celine = resolveBrand('céline', BRANDS);
  assert.equal(celine.nodeId, 'brand-celine');
  assert.equal(celine.match, 'normalized');
});

test("a brand's own normalized name is never shadowed by its synonym", () => {
  // 'hm' is both the normalized form of 'H&M' and a listed synonym; the
  // name tier must win so the reported match is honest.
  const r = resolveBrand('hm', BRANDS);
  assert.equal(r.nodeId, 'brand-hm');
  assert.equal(r.match, 'normalized');
});

// ── Lenient pass-through ───────────────────────────────────────────────────

test('unknown brands pass through leniently, reported as not in taxonomy', () => {
  for (const input of ['Chanel 22', 'Vintage Denim Co', 'Unbranded', 'Nikee']) {
    const r = resolveBrand(input, BRANDS);
    assert.equal(r.resolved, false, input);
    assert.equal(r.match, null, input);
    assert.equal(r.nodeId, null, input);
    assert.equal(r.canonicalName, null, input);
    // The caller keeps the original value — the resolver never rewrites.
    assert.equal(r.input, input, input);
  }
});

test('empty, null and punctuation-only inputs are unresolved, never thrown', () => {
  for (const input of ['', '   ', null, undefined, '---', '...']) {
    const r = resolveBrand(input, BRANDS);
    assert.equal(r.resolved, false, String(input));
    assert.equal(r.match, null);
  }
});

test('an empty brand set resolves nothing without throwing', () => {
  const r = resolveBrand('Nike', []);
  assert.equal(r.resolved, false);
});

// ── createBrandResolver reuse ──────────────────────────────────────────────

test('createBrandResolver builds the index once and reuses it', () => {
  const resolver = createBrandResolver(BRANDS);
  const first = resolver.resolve('HERMÈS');
  const second = resolver.resolve("Levi's");
  const third = resolver.resolve('levi strauss');
  assert.equal(first.nodeId, 'brand-hermes');
  assert.equal(first.match, 'normalized');
  assert.equal(second.nodeId, 'brand-levis');
  assert.equal(second.match, 'exact');
  assert.equal(third.nodeId, 'brand-levis');
  assert.equal(third.match, 'synonym');
});

// ── searchBrands ───────────────────────────────────────────────────────────

test('search ranks exact > prefix > contains', () => {
  const brands: TaxonomyBrandNode[] = [
    { id: 'x-gamma', name: 'Gamma Alpha' },
    { id: 'x-alpha', name: 'Alpha' },
    { id: 'x-alphabeta', name: 'Alpha Beta' },
  ];
  const hits = searchBrands('alpha', brands);
  assert.deepEqual(
    hits.map((h) => [h.id, h.match]),
    [
      ['x-alpha', 'exact'],
      ['x-alphabeta', 'prefix'],
      ['x-gamma', 'contains'],
    ],
  );
});

test('search matches accents and punctuation-insensitively', () => {
  const hits = searchBrands('hermes', BRANDS);
  assert.deepEqual(hits.map((h) => h.id), ['brand-hermes']);

  const punctuated = searchBrands('dr martens', BRANDS);
  assert.ok(punctuated.some((h) => h.id === 'brand-dr-martens'));
});

test('search ranks by relationship tier; ties keep detection order (name before synonym)', () => {
  // 'alph' prefix-matches 'Alpha' by name, contains-matches 'Zeta Alpha'
  // by name, and prefix-matches the synonym 'alphabet' of an unrelated
  // brand. The relationship tier dominates: both prefix hits rank above
  // the contains hit, and within the prefix tier the name hit was detected
  // (and therefore ordered) before the synonym hit.
  const mixed = searchBrands('alph', [
    { id: 'm1', name: 'Alpha' },
    { id: 'm2', name: 'Zeta Alpha' },
    { id: 'm3', name: 'Gamma', synonyms: ['alphabet'] },
  ]);
  assert.deepEqual(
    mixed.map((h) => [h.id, h.match]),
    [
      ['m1', 'prefix'],
      ['m3', 'prefix'],
      ['m2', 'contains'],
    ],
  );

  // A synonym-only relationship still surfaces the canonical brand.
  const synonymOnly = searchBrands('tnf', BRANDS);
  assert.deepEqual(synonymOnly.map((h) => h.id), ['brand-the-north-face']);
});

test('a brand is returned at most once', () => {
  const hits = searchBrands('docs', [
    { id: 'd1', name: 'Docs', synonyms: ['docs'] },
  ]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 'd1');
});

test('search respects the limit and returns nothing for an empty query', () => {
  const many: TaxonomyBrandNode[] = BRANDS.map((b, i) => ({ ...b, id: `${b.id}-${i}` }));
  const hits = searchBrands('e', many, 3);
  assert.ok(hits.length <= 3);
  assert.deepEqual(searchBrands('', BRANDS), []);
  assert.deepEqual(searchBrands('   ', BRANDS), []);
});
