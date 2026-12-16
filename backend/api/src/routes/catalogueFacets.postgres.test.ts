import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerSearchExtendedRoutes } from './searchExtended.js';
import { createMockRedis } from '../lib/searchCache.js';
import type { CatalogueFacets } from '../lib/catalogueFacets.js';

// Opt-in real PostgreSQL SQL execution without a server or Docker. Point
// CATALOGUE_FACET_PGLITE_ROOT to an externally installed @electric-sql/pglite
// package root. This does not add a production or test dependency to the app.
const pgliteRoot = process.env.CATALOGUE_FACET_PGLITE_ROOT;
interface EmbeddedPostgres {
  exec(sql: string): Promise<unknown>;
  query(sql: string, args?: unknown[]): Promise<{ rows: QueryResultRow[] }>;
  close(): Promise<void>;
}

test('embedded PostgreSQL proves catalogue counts and search/browse filter semantics', {
  skip: !pgliteRoot && 'Set CATALOGUE_FACET_PGLITE_ROOT to run embedded PostgreSQL validation',
}, async (t) => {
  const moduleUrl = (relative: string) => pathToFileURL(join(pgliteRoot!, relative)).href;
  const { PGlite }: { PGlite: new (options: { extensions: Record<string, unknown> }) => EmbeddedPostgres } =
    await import(moduleUrl('dist/index.js'));
  const { pg_trgm } = await import(moduleUrl('dist/contrib/pg_trgm.js'));
  const { unaccent } = await import(moduleUrl('dist/contrib/unaccent.js'));
  const postgres = new PGlite({ extensions: { pg_trgm, unaccent } });
  t.after(() => postgres.close());
  await postgres.exec(`
    CREATE EXTENSION pg_trgm;
    CREATE EXTENSION unaccent;
    CREATE FUNCTION f_unaccent(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT
      AS 'SELECT unaccent(''unaccent'', $1)';
    CREATE TABLE users (id text PRIMARY KEY, reach_state text);
    INSERT INTO users VALUES ('seller', 'normal'), ('blocked', 'suspended');
    CREATE TABLE taxonomy_nodes (
      id text, display_key text, name text, synonyms text[], type text, is_active boolean
    );
    INSERT INTO taxonomy_nodes VALUES ('women', 'Women', 'Womenswear', ARRAY['Ladies'], 'category', true);
    CREATE TABLE listings (
      id text PRIMARY KEY, seller_id text, title text, description text,
      brand text, size text, category text, subcategory text, condition text,
      price_gbp numeric, status text, sustainability_grade text, search_vector tsvector
    );
    INSERT INTO listings
      SELECT 'coat_' || n, 'seller', 'Cotton coat', '', 'Nike', 'S',
        CASE WHEN n % 2 = 0 THEN 'women' ELSE 'Womenswear' END,
        'Outerwear', 'good', 50, 'active', 'A', to_tsvector('simple', 'Cotton coat')
      FROM generate_series(1, 30) n;
    INSERT INTO listings VALUES
      ('golf', 'seller', 'Cotton coat', '', 'Nike Golf', 'XS', 'women', 'Outerwear', 'good', 40, 'active', 'B', to_tsvector('simple', 'Cotton coat')),
      ('lowercase', 'seller', 'Cotton coat', '', 'nike', 'S', 'women', 'Outerwear', 'good', 40, 'active', 'A', to_tsvector('simple', 'Cotton coat')),
      ('adidas', 'seller', 'Cotton coat', '', 'Adidas', 'M', 'women', 'Outerwear', 'good', 40, 'active', 'A', to_tsvector('simple', 'Cotton coat')),
      ('sold', 'seller', 'Cotton coat', '', 'Nike', 'S', 'women', 'Outerwear', 'good', 40, 'sold', 'A', to_tsvector('simple', 'Cotton coat')),
      ('draft', 'seller', 'Cotton coat', '', 'Nike', 'S', 'women', 'Outerwear', 'good', 40, 'draft', 'A', to_tsvector('simple', 'Cotton coat')),
      ('suspended', 'blocked', 'Cotton coat', '', 'Nike', 'S', 'women', 'Outerwear', 'good', 40, 'active', 'A', to_tsvector('simple', 'Cotton coat')),
      ('grade_c', 'seller', 'Cotton coat', '', 'Nike', 'S', 'women', 'Outerwear', 'good', 40, 'active', 'C', to_tsvector('simple', 'Cotton coat')),
      ('shoes', 'seller', 'Trainers', '', 'Nike', 'S', 'shoes', 'Trainers', 'good', 40, 'active', 'A', to_tsvector('simple', 'Trainers')),
      ('nulls', 'seller', 'Cotton coat', '', NULL, NULL, 'women', 'Outerwear', 'good', 40, 'active', 'A', to_tsvector('simple', 'Cotton coat')),
      ('blanks', 'seller', 'Cotton coat', '', ' ', ' ', 'women', 'Outerwear', 'good', 40, 'active', 'A', to_tsvector('simple', 'Cotton coat'));
  `);
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  const db = {
    async query<T extends QueryResultRow>(sql: string, args: unknown[] = []): Promise<QueryResult<T>> {
      calls.push({ sql, args });
      const result = await postgres.query(sql, args);
      return { rows: result.rows, rowCount: result.rows.length } as QueryResult<T>;
    },
  } as unknown as Pool;
  const app = Fastify();
  t.after(() => app.close());
  registerSearchExtendedRoutes({ app, db, readDb: db, redis: createMockRedis() });
  await app.ready();
  const read = async (query = '') => {
    const response = await app.inject(`/search/facets${query ? `?${query}` : ''}`);
    assert.equal(response.statusCode, 200, response.body);
    return response.json<CatalogueFacets>();
  };
  const counts = (group: CatalogueFacets['groups']['brands']) =>
    Object.fromEntries(group.options.map(({ value, count }) => [value, count]));

  await t.test('browse counts overlap according to real ILIKE and include all pages', async () => {
    const body = await read();
    assert.deepEqual(counts(body.groups.brands), { Nike: 34, nike: 34, 'Nike Golf': 1, Adidas: 1 });
    assert.deepEqual(counts(body.groups.sizes), { S: 34, XS: 1, M: 1 });
    // The conditions group: every fixture row carries condition 'good', so
    // the count is the fixture's whole visible set — 40 inserted rows minus
    // sold, draft and the suspended seller's row (37), blanks and null-brand
    // rows included (the condition filter never looks at brand).
    assert.deepEqual(counts(body.groups.conditions), { good: 37 });
    assert.equal(body.groups.brands.matchLeg, 'browse');
    assert.equal(body.groups.brands.truncated, false);
    assert.deepEqual(await read('page=99&limit=1&sort=price_desc&cursor=ignored'), body);
  });
  const scope = 'category=Ladies&conditions=good&priceMin=10&priceMax=90&sustainableOnly=true&brands=Nike&sizes=S';
  await t.test('self-relaxation preserves aliases, other filters and mode-specific matching', async () => {
    const search = await read(`q=coat&${scope}`);
    assert.deepEqual(counts(search.groups.brands), { Nike: 30, nike: 1 });
    assert.deepEqual(counts(search.groups.sizes), { S: 30 });
    assert.equal(search.groups.brands.matchLeg, 'primary');
    const browse = await read(scope);
    assert.deepEqual(counts(browse.groups.brands), { Nike: 32, nike: 32, 'Nike Golf': 1 });
    assert.deepEqual(counts(browse.groups.sizes), { S: 32, XS: 1 });
    const orSelection = await read(`q=coat&${scope.replace('sizes=S', 'sizes=S,M')}`);
    assert.deepEqual(counts(orSelection.groups.brands), { Nike: 30, Adidas: 1, nike: 1 });
  });
  await t.test('scalar/plural precedence is inherited from each result contract', async () => {
    const search = await read(`q=coat&${scope}&size=XS&brand=Adidas&subcategory=Unmatched`);
    assert.deepEqual(search.groups.brands.options, []);
    assert.equal(search.groups.brands.matchLeg, 'fallback');
    assert.deepEqual(counts(search.groups.sizes), { S: 30 });
    const browse = await read(`${scope}&size=M&brand=Adidas`);
    assert.deepEqual(counts(browse.groups.brands), { Nike: 32, nike: 32, 'Nike Golf': 1 });
    assert.deepEqual(counts(browse.groups.sizes), { S: 32, XS: 1 });
  });
  await t.test('genuinely zero primary switches to real trigram or substring fallback', async () => {
    const typo = await read(`q=nikee&${scope}`);
    assert.equal(typo.groups.brands.matchLeg, 'fallback');
    assert.deepEqual(counts(typo.groups.brands), { Nike: 30, nike: 1 });
    assert.deepEqual(counts(typo.groups.sizes), { S: 30 });
    calls.splice(0);
    const short = await read(`q=oa&${scope}`);
    assert.equal(short.groups.brands.matchLeg, 'fallback');
    assert.deepEqual(counts(short.groups.brands), { Nike: 30, nike: 1 });
    assert.ok(calls.every(({ sql }) => !sql.includes('similarity(')));
  });
  await t.test('explicit false, sold visibility, missing values and invalid scope stay truthful', async () => {
    const falseScope = await read(`${scope.replace('sustainableOnly=true', 'sustainableOnly=false')}&includeSold=false`);
    assert.deepEqual(counts(falseScope.groups.brands), { Nike: 33, nike: 33, 'Nike Golf': 1 });
    const withSold = await read(`${scope}&includeSold=true`);
    assert.deepEqual(counts(withSold.groups.sizes), { S: 33, XS: 1 });
    const missing = await read('brands=Unknown&category=Ladies');
    assert.deepEqual(missing.groups.sizes.options, []);
    assert.ok(missing.groups.brands.options.length > 0);
    const subcategory = await read('subcategory=Unmatched');
    assert.deepEqual(subcategory.groups.brands.options, []);
    const noMatch = await read('q=unfindablezzzz');
    assert.deepEqual(noMatch.groups.brands.options, []);
  });
  await t.test('observing a 201st raw option makes truncation truthful', async () => {
    await postgres.exec(`
      INSERT INTO listings
        SELECT 'extra_' || n, 'seller', 'Bag', '', 'Label ' || n, 'M', 'accessories',
          '', 'good', 20, 'active', 'A', to_tsvector('simple', 'Bag')
        FROM generate_series(1, 205) n;
    `);
    const body = await read('q=bag');
    assert.equal(body.groups.brands.options.length, 200);
    assert.equal(body.groups.brands.truncated, true);
    assert.equal(body.groups.sizes.truncated, false);
    assert.deepEqual(counts(body.groups.sizes), { M: 205 });
  });
  await t.test('encoded comma and padded raw values remain selectable without changing legacy CSV', async () => {
    await postgres.exec(`
      INSERT INTO listings VALUES
        ('comma', 'seller', 'Rare coat', '', 'Levi, Strauss', 'S, Tall', 'women', 'Outerwear', 'good', 50, 'active', 'A', to_tsvector('simple', 'Rare coat')),
        ('padded', 'seller', 'Rare coat', '', ' Nike ', ' S ', 'women', 'Outerwear', 'good', 50, 'active', 'A', to_tsvector('simple', 'Rare coat'));
    `);
    const csvParam = (raw: string) => encodeURIComponent(encodeURIComponent(raw));
    const comma = await read(`q=rare&facetEncoding=uri&brands=${csvParam('Levi, Strauss')}&sizes=${csvParam('S, Tall')}`);
    assert.deepEqual(counts(comma.groups.brands), { 'Levi, Strauss': 1 });
    assert.deepEqual(counts(comma.groups.sizes), { 'S, Tall': 1 });
    const padded = await read(`q=rare&facetEncoding=uri&brands=${csvParam(' Nike ')}&sizes=${csvParam(' S ')}`);
    assert.deepEqual(padded.groups.brands.options, [{ value: ' Nike ', label: 'Nike', count: 1 }]);
    assert.deepEqual(padded.groups.sizes.options, [{ value: ' S ', label: 'S', count: 1 }]);
    const legacy = await read('q=coat&brands=%20Nike%20&sizes=%20S%20');
    assert.deepEqual(counts(legacy.groups.sizes), { S: 31 });
    const browseComma = await read(`facetEncoding=uri&brands=${csvParam('Levi, Strauss')}`);
    assert.deepEqual(counts(browseComma.groups.sizes), { 'S, Tall': 1 });
  });
  await t.test('legacy literal valid-percent values differ from opt-in encoded spaces', async () => {
    await postgres.exec(`
      INSERT INTO listings VALUES
        ('percent', 'seller', 'Percent coat', '', 'AC%20Brand', 'Percent%20Size', 'women', 'Outerwear', 'good', 50, 'active', 'A', to_tsvector('simple', 'Percent coat')),
        ('space', 'seller', 'Percent coat', '', 'AC Brand', 'Percent Size', 'women', 'Outerwear', 'good', 60, 'active', 'A', to_tsvector('simple', 'Percent coat'));
    `);
    const legacy = new URLSearchParams({ q: 'percent', brands: 'AC%20Brand', sizes: 'Percent%20Size' });
    const raw = await read(legacy.toString());
    assert.deepEqual(counts(raw.groups.brands), { 'AC%20Brand': 1 });
    assert.deepEqual(counts(raw.groups.sizes), { 'Percent%20Size': 1 });
    const encoded = new URLSearchParams({
      q: 'percent', facetEncoding: 'uri',
      brands: encodeURIComponent('AC%20Brand'), sizes: encodeURIComponent('Percent%20Size'),
    });
    assert.deepEqual(await read(encoded.toString()), raw);
    const spaces = new URLSearchParams({ q: 'percent', facetEncoding: 'uri', brands: 'AC%20Brand', sizes: 'Percent%20Size' });
    assert.deepEqual(counts((await read(spaces.toString())).groups.brands), { 'AC Brand': 1 });
    const browseLegacy = await read(new URLSearchParams({ brands: 'AC%20Brand' }).toString());
    assert.deepEqual(counts(browseLegacy.groups.sizes), { 'Percent%20Size': 1 });
  });
  await t.test('browse weights retain wildcard contributions and bound candidate work before counting', async (subtest) => {
    await postgres.exec(`
      INSERT INTO listings
        SELECT 'weighted_' || n, 'seller', 'Weighted item', '', 'Value ' || (n % 300), 'S', 'weighted',
          '', 'good', 20, 'active', 'A', to_tsvector('simple', 'Weighted item')
        FROM generate_series(1, 3000) n;
      INSERT INTO listings
        SELECT 'wildcard_' || n, 'seller', 'Weighted item', '',
          CASE WHEN n <= 20 THEN '%' WHEN n <= 35 THEN '_'
            WHEN n <= 42 THEN '' WHEN n <= 49 THEN ' ' ELSE NULL END,
          CASE WHEN n <= 20 THEN 'XS' WHEN n <= 35 THEN '_'
            WHEN n <= 42 THEN '' WHEN n <= 49 THEN ' ' ELSE NULL END,
          'weighted', '', 'good', 20, 'active', 'A', to_tsvector('simple', 'Weighted item')
        FROM generate_series(1, 56) n;
    `);
    calls.splice(0);
    const body = await read('category=weighted');
    assert.equal(body.groups.brands.truncated, true);
    assert.equal(body.groups.brands.options.length, 200);
    assert.equal(body.groups.sizes.truncated, false);
    const byBrand = counts(body.groups.brands);
    assert.equal(byBrand['%'], 3049, 'wildcards include blank and whitespace groups, but not null');
    assert.equal(byBrand['_'], 3042, 'single-character wildcard excludes the empty raw group');
    assert.deepEqual(counts(body.groups.sizes), { _: 3042, S: 3020, XS: 20 });
    for (const { value, count } of body.groups.brands.options.slice(0, 10)) {
      const naive = await postgres.query(`
        SELECT COUNT(DISTINCT l.id)::int AS count
        FROM listings l LEFT JOIN users u ON u.id = l.seller_id
        WHERE LOWER(l.category) = 'weighted' AND l.status = 'active'
          AND COALESCE(u.reach_state, 'normal') <> 'suspended'
          AND l.brand ILIKE ('%' || $1 || '%')`, [value]);
      assert.equal(count, naive.rows[0].count, `full-catalogue contribution for ${value}`);
    }
    const aggregate = calls.find(({ sql }) =>
      sql.includes('WITH filtered AS MATERIALIZED') && sql.includes('GROUP BY l.brand'))!;
    const explanation = await postgres.query(`EXPLAIN (ANALYZE, FORMAT JSON, TIMING OFF) ${aggregate.sql}`, aggregate.args);
    interface PlanNode {
      'Node Type': string;
      'Relation Name'?: string;
      'CTE Name'?: string;
      'Actual Loops': number;
      'Actual Rows': number;
      'Group Key'?: string[];
      Plans?: PlanNode[];
    }
    const root = (explanation.rows[0]['QUERY PLAN'] as Array<{ Plan: PlanNode }>)[0].Plan;
    const nodes: PlanNode[] = [];
    const visit = (node: PlanNode) => { nodes.push(node); node.Plans?.forEach(visit); };
    visit(root);
    const listingScans = nodes.filter((node) => node['Relation Name'] === 'listings');
    assert.equal(listingScans.length, 1);
    assert.equal(listingScans[0]['Actual Loops'], 1);
    const grouping = nodes.find((node) => node['Group Key']?.includes('l.brand'))!;
    assert.equal(grouping['Actual Loops'], 1);
    assert.equal(grouping['Actual Rows'], 305);
    const scans = nodes.filter((node) => node['CTE Name'] === 'filtered');
    assert.ok(scans.every((node) => node['Actual Loops'] <= 201));
    assert.ok(scans.some((node) => node['Actual Loops'] === 201));
    const candidateLimit = nodes.find((node) => node['Node Type'] === 'Limit')!;
    assert.equal(candidateLimit['Actual Rows'], 201);
    subtest.diagnostic(JSON.stringify({
      fixtureListingRows: 3056,
      groupedRawValues: grouping['Actual Rows'],
      listingScanLoops: listingScans[0]['Actual Loops'],
      candidateRows: candidateLimit['Actual Rows'],
      weightedScanLoops: scans.map((node) => node['Actual Loops']),
    }));
  });
});
