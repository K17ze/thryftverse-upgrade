/**
 * taxonomySeedParity — seeding-parity lock for taxonomy_nodes (migrations
 * 171 + 413 + 414).
 *
 * The taxonomy is the source of truth three other layers already key on,
 * and the 171-era drift (cars/yachts ids the attribute registry uses but no
 * row carries; size grammar canonicals with no vocabulary row) proved the
 * seed can silently fall behind. This lock parses the migration SQL and
 * proves the seeded rows agree with the code that consumes them:
 *
 *   1. Node integrity — every row's type is in the CHECK set and every
 *      parent_id resolves to a seeded row.
 *   2. Cars/yachts — the seven subcategory ids in taxonomy_nodes are
 *      exactly the ids lib/categoryAttributes.ts keys its CARS/YACHTS
 *      schemas on (proven via resolveCategoryAttributeSchema membership,
 *      which falls through to the permissive default for unknown keys),
 *      and the backend listingCategoryPolicy resolves them to the same
 *      cars/yachts policies the frontend contract carries.
 *   3. Sizes — every canonical value the orphaned sizeMapping grammar
 *      (TOP/BOTTOM/SHOE/DRESS maps) emits has a seeded size row, every
 *      family is complete, and every size row carries a size_system that
 *      agrees with its name.
 *   4. Materials — the declared-then-empty dimension now has rows.
 *   5. Brands — the 171 set is intact, the expansion landed, 'Other' kept
 *      the picker tail, and the synonym additions for genuinely-different
 *      spellings are present.
 *   6. Contract mirror smoke — both client taxonomy contracts (mobile +
 *      web) carry the new ids, so the three copies cannot drift apart the
 *      way 171 and the registries did.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { resolveCategoryAttributeSchema } from '../lib/categoryAttributes.js';
import { resolveListingCategoryPolicy } from '../lib/listingCategoryPolicy.js';
import {
  BOTTOM_SIZE_MAP,
  DRESS_SIZE_MAP,
  SHOE_SIZE_MAP,
  TOP_SIZE_MAP,
  type SizeSystemMap,
} from '../mapping/catalog/sizeMapping.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(here, '../db/migrations');
const readMigration = (file: string) => readFileSync(path.join(migrationsDir, file), 'utf8');

// ── SQL seed parser ────────────────────────────────────────────────────────

interface SeedRow {
  id: string;
  name: string;
  displayKey: string;
  type: string;
  parentId: string | null;
  sortOrder: number;
  synonyms: string[];
  sizeSystem: string | null;
}

const unescape = (s: string) => s.replace(/''/g, "'");

const INSERT_ROW =
  /^\s*\(\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*'((?:[^']|'')*)'\s*,\s*(NULL|'(?:[^']|'')*')\s*,\s*(\d+)\s*,\s*'((?:[^']|'')*)'::jsonb(?:\s*,\s*'((?:[^']|'')*)')?\s*\)\s*,?\s*$/;

function parseInserts(sql: string): SeedRow[] {
  const out: SeedRow[] = [];
  for (const line of sql.split(/\r?\n/)) {
    const m = line.match(INSERT_ROW);
    if (!m) continue;
    const synonymsJson = unescape(m[7] ?? '[]');
    let synonyms: string[] = [];
    try {
      const parsed = JSON.parse(synonymsJson);
      synonyms = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      synonyms = [];
    }
    // Group 5 captures the SQL quotes themselves (NULL|'…'); the others
    // capture content only.
    out.push({
      id: unescape(m[1]),
      name: unescape(m[2]),
      displayKey: unescape(m[3]),
      type: unescape(m[4]),
      parentId: m[5] === 'NULL' ? null : unescape(m[5].slice(1, -1)),
      sortOrder: Number(m[6]),
      synonyms,
      sizeSystem: m[8] ? unescape(m[8]) : null,
    });
  }
  return out;
}

/** Final seeded state: 171 inserts + 413 (inserts + updates) + 414 updates. */
function buildFinalState(): Map<string, SeedRow> {
  const sql171 = readMigration('171_taxonomy.sql');
  const sql413 = readMigration('413_taxonomy_depth_sizes_brands_materials.sql');
  const sql414 = readMigration('414_condition_synonyms.sql');

  const rows171 = parseInserts(sql171);
  const rows413 = parseInserts(sql413);
  assert.ok(rows171.length > 0, '171 parser found no rows — the INSERT_ROW grammar rotted');
  assert.ok(rows413.length >= 65, `413 parser found only ${rows413.length} rows — expected 26 sizes + 7 subcategories + 16 materials + 16 brands`);

  const nodes = new Map<string, SeedRow>();
  for (const row of rows171) nodes.set(row.id, { ...row });
  for (const row of rows413) nodes.set(row.id, { ...row });

  // 413: size_system backfill groups.
  const backfill = /UPDATE taxonomy_nodes SET size_system = '([a-z]+)'\s*WHERE id IN \(([^)]*)\)/g;
  let bm: RegExpExecArray | null;
  while ((bm = backfill.exec(sql413))) {
    const system = bm[1];
    for (const quoted of bm[2].match(/'[^']+'/g) ?? []) {
      const node = nodes.get(unescape(quoted.slice(1, -1)));
      if (node) node.sizeSystem = system;
    }
  }

  // 413 + 414: synonym rewrites (413: size-xxl, brand-levis, brand-stussy;
  // 414: the four condition rows).
  const synonymsUpdate =
    /UPDATE taxonomy_nodes\s+SET synonyms = '((?:[^']|'')*)'::jsonb\s+WHERE id = '((?:[^']|'')*)'/g;
  let sm: RegExpExecArray | null;
  for (const sql of [sql413, sql414]) {
    synonymsUpdate.lastIndex = 0;
    while ((sm = synonymsUpdate.exec(sql))) {
      const node = nodes.get(unescape(sm[2]));
      if (!node) continue;
      node.synonyms = JSON.parse(unescape(sm[1])) as string[];
    }
  }

  // 413: 'Other' moves to the picker tail.
  const sortUpdate = /UPDATE taxonomy_nodes SET sort_order = (\d+) WHERE id = '((?:[^']|'')*)' AND sort_order = \d+/g;
  let om: RegExpExecArray | null;
  while ((om = sortUpdate.exec(sql413))) {
    const node = nodes.get(unescape(om[2]));
    if (node) node.sortOrder = Number(om[1]);
  }

  return nodes;
}

const FINAL = buildFinalState();
const byType = (type: string) => [...FINAL.values()].filter((n) => n.type === type);

// ── 1. Node integrity ──────────────────────────────────────────────────────

test('every seeded node has a CHECK-valid type and a resolvable parent', () => {
  const VALID_TYPES = new Set(['category', 'condition', 'size', 'brand', 'colour', 'material']);
  for (const node of FINAL.values()) {
    assert.ok(VALID_TYPES.has(node.type), `${node.id}: type '${node.type}' violates the CHECK`);
    if (node.parentId !== null) {
      assert.ok(FINAL.has(node.parentId), `${node.id}: parent '${node.parentId}' is not seeded`);
    }
  }
});

// ── 2. Cars / yachts drift resolution ──────────────────────────────────────

const CAR_SUBCATEGORY_IDS = ['cars-luxury', 'cars-sports', 'cars-classic', 'cars-electric'];
const YACHT_SUBCATEGORY_IDS = ['yachts-motor', 'yachts-sailing', 'yachts-classic'];

test('cars/yachts subcategory ids in the seed are exactly the ids the registries key on', () => {
  const childrenOf = (parent: string) =>
    byType('category')
      .filter((n) => n.parentId === parent)
      .map((n) => n.id)
      .sort();

  assert.deepEqual(childrenOf('cars'), [...CAR_SUBCATEGORY_IDS].sort());
  assert.deepEqual(childrenOf('yachts'), [...YACHT_SUBCATEGORY_IDS].sort());

  // Registry membership, proven through the public resolver: an id the
  // registry does not know falls through to the permissive default schema
  // (empty requiredAttributes), so this only passes when the subcategory
  // key genuinely exists in lib/categoryAttributes.ts.
  for (const id of CAR_SUBCATEGORY_IDS) {
    const schema = resolveCategoryAttributeSchema(null, id);
    assert.ok(
      schema.requiredAttributes.includes('mileageKm'),
      `${id} does not resolve to the CARS attribute schema`,
    );
  }
  for (const id of YACHT_SUBCATEGORY_IDS) {
    const schema = resolveCategoryAttributeSchema(null, id);
    assert.ok(
      schema.requiredAttributes.includes('lengthM'),
      `${id} does not resolve to the YACHTS attribute schema`,
    );
  }
});

test('backend listing policy resolves cars/yachts to dedicated policies, not the default', () => {
  const carsFallback = resolveListingCategoryPolicy('cars');
  const yachtsFallback = resolveListingCategoryPolicy('yachts');

  // The default policy is recognisable by its size-recommending shape; the
  // cars/yachts policies must not be it.
  assert.notEqual(carsFallback, resolveListingCategoryPolicy('some-unknown-category'));
  assert.notEqual(yachtsFallback, resolveListingCategoryPolicy('some-unknown-category'));

  for (const id of CAR_SUBCATEGORY_IDS) {
    const policy = resolveListingCategoryPolicy('cars', id);
    assert.equal(policy, carsFallback, `${id} must resolve to the CARS policy`);
    assert.equal(policy.brandlessValid, false, `${id}: cars always have a make/brand`);
    assert.ok(!policy.searchable.includes('size'), `${id}: cars do not search by size`);
  }
  for (const id of YACHT_SUBCATEGORY_IDS) {
    const policy = resolveListingCategoryPolicy('yachts', id);
    assert.equal(policy, yachtsFallback, `${id} must resolve to the YACHTS policy`);
    assert.equal(policy.brandlessValid, false, `${id}: yachts always have a make/brand`);
  }
});

// ── 3. Size families ───────────────────────────────────────────────────────

test('every canonical value the import size grammar emits has a seeded row', () => {
  const sizeNames = new Set(byType('size').map((n) => n.name));
  const maps: Array<[string, SizeSystemMap]> = [
    ['TOP_SIZE_MAP', TOP_SIZE_MAP],
    ['BOTTOM_SIZE_MAP', BOTTOM_SIZE_MAP],
    ['SHOE_SIZE_MAP', SHOE_SIZE_MAP],
    ['DRESS_SIZE_MAP', DRESS_SIZE_MAP],
  ];
  for (const [mapName, map] of maps) {
    for (const [sourceLabel, entry] of Object.entries(map)) {
      assert.ok(
        sizeNames.has(entry.canonical),
        `${mapName}['${sourceLabel}'] → '${entry.canonical}' has no taxonomy size row`,
      );
    }
  }
});

test('each size family is complete and every row carries a consistent size_system', () => {
  const sizes = byType('size');
  const names = new Set(sizes.map((n) => n.name));

  const expected: Array<[string, string[]]> = [
    ['waist', ['28', '30', '32', '34', '36', '38', '40', '42']],
    ['uk', ['UK 6', 'UK 7', 'UK 8', 'UK 9', 'UK 10', 'UK 11', 'UK 12', 'UK 14', 'UK 16', 'UK 18']],
    ['us', ['US 2', 'US 4', 'US 6', 'US 8', 'US 10']],
    ['eu', ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44']],
    ['alpha', ['XXS', 'XS', 'S', 'M', 'L', 'XL', 'XXL', '3XL', 'One size']],
  ];
  for (const [system, expectedNames] of expected) {
    for (const name of expectedNames) {
      assert.ok(names.has(name), `missing seeded size '${name}' (${system} family)`);
    }
  }

  const ALLOWED_SYSTEMS = new Set(['alpha', 'uk', 'us', 'eu', 'waist']);
  for (const node of sizes) {
    assert.ok(
      node.sizeSystem && ALLOWED_SYSTEMS.has(node.sizeSystem),
      `${node.id}: size_system '${node.sizeSystem}' missing or invalid`,
    );
    // The system must agree with the name — a 'UK x' row tagged 'us' would
    // route the composer to the wrong picker.
    if (/^UK \d/.test(node.name)) assert.equal(node.sizeSystem, 'uk', node.id);
    else if (/^US \d/.test(node.name)) assert.equal(node.sizeSystem, 'us', node.id);
    else if (/^EU \d/.test(node.name)) assert.equal(node.sizeSystem, 'eu', node.id);
    else if (/^\d{2}$/.test(node.name)) assert.equal(node.sizeSystem, 'waist', node.id);
    else assert.equal(node.sizeSystem, 'alpha', node.id);
  }
});

// ── 4. Materials ───────────────────────────────────────────────────────────

test('the material dimension is seeded (the CHECK allowed it; 171 left it empty)', () => {
  const materials = byType('material');
  const names = new Set(materials.map((n) => n.name));
  for (const required of [
    'Leather', 'Denim', 'Cotton', 'Cashmere', 'Wool', 'Silver', 'Gold',
    '18k Gold', 'Stainless steel', 'Silk', 'Nylon', 'Polyester',
  ]) {
    assert.ok(names.has(required), `missing material '${required}'`);
  }
  for (const node of materials) {
    assert.equal(node.parentId, null, `${node.id}: materials are flat`);
  }
});

// ── 5. Brands ──────────────────────────────────────────────────────────────

test('the 171 brand set is intact and the expansion landed', () => {
  const sql171 = readMigration('171_taxonomy.sql');
  const original = parseInserts(sql171).filter((n) => n.type === 'brand');
  assert.equal(original.length, 39, '171 seeded 39 brands — the baseline moved');

  for (const row of original) {
    const current = FINAL.get(row.id);
    assert.ok(current, `brand '${row.id}' from 171 disappeared`);
    assert.equal(current.name, row.name, `brand '${row.id}' was renamed`);
  }

  const expanded: Array<[string, string]> = [
    ['brand-lacoste', 'Lacoste'],
    ['brand-tommy-hilfiger', 'Tommy Hilfiger'],
    ['brand-calvin-klein', 'Calvin Klein'],
    ['brand-armani', 'Armani'],
    ['brand-superdry', 'Superdry'],
    ['brand-fred-perry', 'Fred Perry'],
    ['brand-barbour', 'Barbour'],
    ['brand-dr-martens', 'Dr. Martens'],
    ['brand-timberland', 'Timberland'],
    ['brand-champion', 'Champion'],
    ['brand-canada-goose', 'Canada Goose'],
    ['brand-moncler', 'Moncler'],
    ['brand-michael-kors', 'Michael Kors'],
    ['brand-coach', 'Coach'],
    ['brand-fendi', 'Fendi'],
    ['brand-celine', 'Celine'],
  ];
  for (const [id, name] of expanded) {
    const node = FINAL.get(id);
    assert.ok(node, `expanded brand '${id}' missing`);
    assert.equal(node.name, name, `expanded brand '${id}' name drift`);
  }

  assert.equal(byType('brand').length, 55, 'expected 39 original + 16 expanded brands');

  // Canonical display names are unique — duplicate rows are the fork the
  // resolver exists to prevent.
  const brandNames = byType('brand').map((n) => n.name);
  assert.equal(new Set(brandNames).size, brandNames.length, 'duplicate canonical brand names');

  // 'Other' keeps the picker tail; genuinely-different spellings are
  // synonyms (case/accent/punctuation variants resolve without them).
  assert.equal(FINAL.get('brand-other')?.sortOrder, 55);
  assert.ok(FINAL.get('brand-levis')?.synonyms.includes('levi strauss'));
  assert.ok(FINAL.get('brand-stussy')?.synonyms.includes('stüssy'));
  assert.ok(FINAL.get('brand-celine')?.synonyms.includes('céline'));
  assert.ok(FINAL.get('size-xxl')?.synonyms.includes('2xl'));
});

// ── 6. Client contract mirror smoke ────────────────────────────────────────

test('both client taxonomy contracts mirror the new rows', () => {
  // __tests__ → src → api → backend → repo root.
  const repoRoot = path.resolve(here, '../../../..');
  const contracts = [
    path.join(repoRoot, 'frontend/src/contracts/taxonomy.ts'),
    path.join(repoRoot, 'web/src/lib/contracts/taxonomy.ts'),
  ];
  const markers = [
    'sizeSystem',
    "'size-uk-7'",
    "'size-waist-42'",
    "'cars-luxury'",
    "'yachts-classic'",
    "'brand-lacoste'",
    "'brand-celine'",
    "'material-18k-gold'",
  ];
  for (const file of contracts) {
    const source = readFileSync(file, 'utf8');
    for (const marker of markers) {
      assert.ok(source.includes(marker), `${path.basename(path.dirname(file))} contract is missing ${marker}`);
    }
  }
});
