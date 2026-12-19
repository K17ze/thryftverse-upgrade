/**
 * routes/taxonomy.ts — route tests for the wave-79 additions.
 *
 * Registers the real `registerTaxonomyRoutes` against a minimal Fastify app
 * with a scripted `pg.Pool` (same pattern as priceHistogram.test.ts). The
 * pool answers the taxonomy SELECTs from scripts and records every SQL
 * statement so tests can assert which query ran.
 *
 * Covered:
 *   - GET /taxonomy/brand/search ranking reaches the wire in resolver
 *     order (exact > prefix > contains)
 *   - the q contract: missing → 400 MISSING_QUERY, empty/whitespace → 400,
 *     invalid limit → 400, no-match → 200 with an empty list (honest)
 *   - the taxonomy table unavailable → 503 TAXONOMY_UNAVAILABLE
 *   - GET /taxonomy now carries size_system through as sizeSystem, and
 *     non-size rows report null (migration 413 wire addition)
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import { registerTaxonomyRoutes } from './taxonomy.js';

interface BrandRow extends QueryResultRow {
  id: string;
  name: string;
  display_key: string;
  type: string;
  parent_id: string | null;
  sort_order: number;
  synonyms: string[];
  size_system: string | null;
}

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

const isBrandQuery = (text: string) =>
  text.includes("type = 'brand'") && text.includes('FROM taxonomy_nodes');
const isAllNodesQuery = (text: string) =>
  text.includes('FROM taxonomy_nodes') && !text.includes("type = 'brand'");

function fakeDb(options: {
  brands?: BrandRow[];
  allNodes?: BrandRow[];
  fail?: boolean;
}) {
  const calls: string[] = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
    ): Promise<QueryResult<T>> {
      calls.push(text.replace(/\s+/g, ' '));
      if (options.fail) throw new Error('relation does not exist');
      if (isBrandQuery(text)) return rows(options.brands ?? []) as unknown as QueryResult<T>;
      if (isAllNodesQuery(text)) return rows(options.allNodes ?? []) as unknown as QueryResult<T>;
      return empty<T>();
    },
  };
  return db;
}

async function buildApp(db: ReturnType<typeof fakeDb>) {
  const app = Fastify();
  registerTaxonomyRoutes({ app, db: db as unknown as Pool });
  await app.ready();
  return app;
}

function brandRow(
  id: string,
  name: string,
  sortOrder: number,
  synonyms: string[] = [],
): BrandRow {
  return {
    id,
    name,
    display_key: name,
    type: 'brand',
    parent_id: null,
    sort_order: sortOrder,
    synonyms,
    size_system: null,
  };
}

const BRAND_FIXTURE: BrandRow[] = [
  brandRow('brand-nike', 'Nike', 0),
  brandRow('brand-levis', "Levi's", 7, ['levi', 'levis', 'levi strauss']),
  brandRow('brand-vintage-levi', 'Vintage Levi Academy', 8),
  brandRow('brand-dr-martens', 'Dr. Martens', 46, ['docs']),
];

interface SearchBody {
  ok: boolean;
  query?: string;
  results?: Array<{ id: string; name: string; match: string }>;
  error?: string;
  code?: string;
}

// ── Happy path + ranking ───────────────────────────────────────────────────

test('brand search returns resolver-ordered results over the seeded vocabulary', async () => {
  const db = fakeDb({ brands: BRAND_FIXTURE });
  const app = await buildApp(db);

  const response = await app.inject('/taxonomy/brand/search?q=levi');
  assert.equal(response.statusCode, 200);
  const body = response.json() as SearchBody;
  assert.equal(body.ok, true);
  assert.equal(body.query, 'levi');
  // "Levi's" prefix-matches by normalized name; 'Vintage Levi Academy'
  // only contains-matches; ranking is exact > prefix > contains.
  assert.deepEqual(
    body.results?.map((r) => [r.id, r.match]),
    [
      ['brand-levis', 'prefix'],
      ['brand-vintage-levi', 'contains'],
    ],
  );

  // Accent/punctuation insensitivity reaches the wire: 'docs' hits the
  // synonym of 'Dr. Martens'.
  const docs = (await app.inject('/taxonomy/brand/search?q=docs')).json() as SearchBody;
  assert.deepEqual(docs.results?.map((r) => r.id), ['brand-dr-martens']);

  await app.close();
});

test('brand search defaults the limit to 10 and honours an explicit limit', async () => {
  const many: BrandRow[] = Array.from({ length: 12 }, (_, i) =>
    brandRow(`brand-x-${i}`, `Xpress ${i}`, i),
  );
  const db = fakeDb({ brands: many });
  const app = await buildApp(db);

  const defaulted = (await app.inject('/taxonomy/brand/search?q=xpress')).json() as SearchBody;
  assert.equal(defaulted.results?.length, 10);

  const capped = (await app.inject('/taxonomy/brand/search?q=xpress&limit=3')).json() as SearchBody;
  assert.equal(capped.results?.length, 3);

  await app.close();
});

// ── Honest failures ────────────────────────────────────────────────────────

test('a missing q is a 400 MISSING_QUERY, not an empty list', async () => {
  const db = fakeDb({ brands: BRAND_FIXTURE });
  const app = await buildApp(db);

  const response = await app.inject('/taxonomy/brand/search');
  assert.equal(response.statusCode, 400);
  const body = response.json() as SearchBody;
  assert.equal(body.code, 'MISSING_QUERY');

  await app.close();
});

test('an empty or whitespace q is a 400, never fabricated results', async () => {
  const db = fakeDb({ brands: BRAND_FIXTURE });
  const app = await buildApp(db);

  const empty = await app.inject('/taxonomy/brand/search?q=');
  assert.equal(empty.statusCode, 400);
  const blank = await app.inject('/taxonomy/brand/search?q=%20%20');
  assert.equal(blank.statusCode, 400);

  await app.close();
});

test('an out-of-range limit is a 400 INVALID_QUERY_PARAMS', async () => {
  const db = fakeDb({ brands: BRAND_FIXTURE });
  const app = await buildApp(db);

  const zero = await app.inject('/taxonomy/brand/search?q=nike&limit=0');
  assert.equal(zero.statusCode, 400);
  assert.equal((zero.json() as SearchBody).code, 'INVALID_QUERY_PARAMS');

  const huge = await app.inject('/taxonomy/brand/search?q=nike&limit=500');
  assert.equal(huge.statusCode, 400);

  const notANumber = await app.inject('/taxonomy/brand/search?q=nike&limit=abc');
  assert.equal(notANumber.statusCode, 400);

  await app.close();
});

test('a query that matches nothing returns an honest empty list', async () => {
  const db = fakeDb({ brands: BRAND_FIXTURE });
  const app = await buildApp(db);

  const response = await app.inject('/taxonomy/brand/search?q=zzzzz');
  assert.equal(response.statusCode, 200);
  const body = response.json() as SearchBody;
  assert.equal(body.ok, true);
  assert.deepEqual(body.results, []);

  await app.close();
});

test('a missing taxonomy table is a 503 TAXONOMY_UNAVAILABLE, not a 500', async () => {
  const db = fakeDb({ fail: true });
  const app = await buildApp(db);

  const response = await app.inject('/taxonomy/brand/search?q=nike');
  assert.equal(response.statusCode, 503);
  const body = response.json() as SearchBody;
  assert.equal(body.code, 'TAXONOMY_UNAVAILABLE');

  await app.close();
});

// ── size_system wire addition (migration 413) ──────────────────────────────

test('GET /taxonomy carries sizeSystem and reports null for non-size rows', async () => {
  const nodes: BrandRow[] = [
    {
      id: 'size-uk-8',
      name: 'UK 8',
      display_key: 'UK 8',
      type: 'size',
      parent_id: null,
      sort_order: 8,
      synonyms: [],
      size_system: 'uk',
    },
    {
      id: 'brand-nike',
      name: 'Nike',
      display_key: 'Nike',
      type: 'brand',
      parent_id: null,
      sort_order: 0,
      synonyms: [],
      size_system: null,
    },
  ];
  const db = fakeDb({ allNodes: nodes });
  const app = await buildApp(db);

  const response = await app.inject('/taxonomy');
  assert.equal(response.statusCode, 200);
  const body = response.json() as { ok: boolean; nodes: Array<{ id: string; sizeSystem: string | null }> };
  const size = body.nodes.find((n) => n.id === 'size-uk-8');
  const brand = body.nodes.find((n) => n.id === 'brand-nike');
  assert.equal(size?.sizeSystem, 'uk');
  assert.equal(brand?.sizeSystem, null);

  // The SELECT must actually request the column — a fake that silently
  // answers a legacy column list would hide a wiring regression.
  assert.ok(
    db.calls.some((c) => c.includes('size_system')),
    'GET /taxonomy must select size_system',
  );

  await app.close();
});
