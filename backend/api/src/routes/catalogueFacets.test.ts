import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerSearchExtendedRoutes } from './searchExtended.js';
import { createMockRedis } from '../lib/searchCache.js';
import type { CatalogueFacets } from '../lib/catalogueFacets.js';

type Call = { sql: string; args: unknown[] };
const isAggregate = (sql: string) => sql.includes('WITH filtered AS MATERIALIZED') || sql.includes(' AS value, COUNT(DISTINCT l.id)');

async function fixture(
  respond: (call: Call) => QueryResultRow[] = ({ sql }) => isAggregate(sql)
    ? [{ value: 'Nike', count: 3 }] : [{ total: 3 }],
) {
  const calls: Call[] = [];
  const db = {
    async query<T extends QueryResultRow>(sql: string, args: unknown[] = []): Promise<QueryResult<T>> {
      const call = { sql, args };
      calls.push(call);
      return { rows: respond(call), rowCount: 0 } as QueryResult<T>;
    },
  } as unknown as Pool;
  const app = Fastify();
  registerSearchExtendedRoutes({ app, db, readDb: db, redis: createMockRedis() });
  await app.ready();
  return { app, calls };
}

test('facets self-relax only their dimension, retain route scope and raw values', async (t) => {
  const { app, calls } = await fixture(({ sql }) => {
    if (sql.includes('FROM taxonomy_nodes')) return [];
    if (isAggregate(sql)) return [{ value: 'nIkE ', count: 42 }];
    return [{ total: 42 }];
  });
  t.after(() => app.close());
  const response = await app.inject('/search/facets?q=coat&category=Shoes&brands=Nike,Adidas&size=S&sizes=S,XS&conditions=good&priceMin=10&priceMax=90');
  assert.equal(response.statusCode, 200);
  const body = response.json<CatalogueFacets>();
  assert.equal(body.scope, 'filtered_catalogue');
  assert.equal(body.countMeaning, 'all_other_supported_filters');
  assert.deepEqual(body.groups.brands.options, [{ value: 'nIkE ', label: 'nIkE', count: 42 }]);
  assert.equal(body.groups.brands.matchLeg, 'primary');
  assert.equal(body.groups.brands.truncated, false);
  const aggregates = calls.filter(({ sql }) => isAggregate(sql));
  const brand = aggregates.find(({ sql }) => sql.includes('l.brand AS') || sql.includes('GROUP BY l.brand'))!;
  const size = aggregates.find(({ sql }) => (sql.includes('GROUP BY l.size') || sql.includes('l.size AS value')))!;
  const conditions = aggregates.find(({ sql }) => (sql.includes('GROUP BY l.condition') || sql.includes('l.condition AS value')))!;
  const category = aggregates.find(({ sql }) => sql.includes('GROUP BY l.category'))!;
  assert.ok(!brand.sql.includes('l.brand = ANY'));
  assert.match(brand.sql, /l\.size = \$\d+.*AND l\.size = ANY/s);
  assert.ok(brand.args.includes('S'));
  assert.ok(!size.sql.includes('l.size = ANY'));
  assert.ok(!size.args.includes('S'));
  assert.match(size.sql, /l\.brand = ANY/);
  // The conditions group mirrors the same rule on its own dimension.
  assert.ok(!conditions.sql.includes('l.condition = ANY'));
  assert.ok(!conditions.args.includes('good'));
  assert.match(conditions.sql, /l\.brand = ANY/);
  assert.match(conditions.sql, /l\.size = ANY/);
  // The category group self-relaxes its own dimension too — the alias
  // clause never rides its aggregate — while every OTHER scope leg still
  // does (price bounds, reach, query).
  assert.ok(!category.sql.includes('LOWER(l.category) = ANY'));
  assert.ok(!category.args.some((value) => Array.isArray(value) && value.includes('shoes')));
  assert.match(category.sql, /l\.price_gbp >=/);
  assert.match(category.sql, /l\.price_gbp <=/);
  assert.match(category.sql, /reach_state.*<> 'suspended'/);
  assert.ok(category.args.includes('coat'));
  for (const { sql, args } of aggregates.filter(({ sql }) => sql !== conditions.sql && sql !== category.sql)) {
    assert.match(sql, /LOWER\(l\.category\) = ANY/);
    assert.match(sql, /l\.condition = ANY/);
    assert.match(sql, /l\.price_gbp >=/);
    assert.match(sql, /l\.price_gbp <=/);
    assert.match(sql, /reach_state.*<> 'suspended'/);
    assert.ok(args.includes('coat'));
    assert.ok(args.some((value) => Array.isArray(value) && value.includes('shoes')));
  }
  // The fixture's taxonomy query yields no nodes — a degraded vocabulary
  // maps nothing, so the category group honestly reports zero options.
  assert.deepEqual(body.groups.category.options, []);
  for (const { sql, args } of [conditions]) {
    assert.match(sql, /LOWER\(l\.category\) = ANY/);
    assert.match(sql, /l\.price_gbp >=/);
    assert.match(sql, /l\.price_gbp <=/);
    assert.match(sql, /reach_state.*<> 'suspended'/);
    assert.ok(args.includes('coat'));
  }
});

test('the conditions group self-relaxes its own dimension in both modes', async (t) => {
  const { app, calls } = await fixture(({ sql }) => {
    if (sql.includes('FROM taxonomy_nodes')) return [];
    if (isAggregate(sql)) return [{ value: 'Very good', count: 7 }];
    return [{ total: 9 }];
  });
  t.after(() => app.close());

  // Search mode: exact condition grammar, self-relaxed.
  calls.splice(0);
  const search = await app.inject('/search/facets?q=coat&brands=Nike&sizes=S&condition=good&priceMin=10');
  assert.equal(search.statusCode, 200);
  const searchBody = search.json<CatalogueFacets>();
  assert.deepEqual(searchBody.groups.conditions.options, [{ value: 'Very good', label: 'Very good', count: 7 }]);
  assert.equal(searchBody.groups.conditions.matchLeg, 'primary');
  const searchAggregate = calls.find(({ sql }) => isAggregate(sql) && (sql.includes('GROUP BY l.condition') || sql.includes('l.condition AS value')))!;
  assert.ok(!searchAggregate.sql.includes('l.condition = ANY'));
  assert.ok(!searchAggregate.args.includes('good'));
  assert.match(searchAggregate.sql, /l\.brand = ANY/);
  assert.match(searchAggregate.sql, /l\.size = ANY/);
  assert.match(searchAggregate.sql, /l\.price_gbp >=/);
  assert.ok(searchAggregate.args.includes('coat'));

  // Browse mode: the ILIKE grammar the browse condition filter uses, also
  // self-relaxed — the group's counts keep the result route's substring
  // semantics ("Good" counts "Very good" rows exactly as the results do).
  calls.splice(0);
  const browse = await app.inject('/search/facets?brands=Nike&sizes=S&condition=good');
  assert.equal(browse.statusCode, 200);
  const browseBody = browse.json<CatalogueFacets>();
  assert.equal(browseBody.groups.conditions.matchLeg, 'browse');
  const browseAggregate = calls.find(({ sql }) => isAggregate(sql) && sql.includes('GROUP BY l.condition'))!;
  // The condition FILTER (bound as '%good%') is self-relaxed away; the only
  // l.condition ILIKE left is the substring-contribution predicate over the
  // candidate values — the same grammar the browse result filter runs.
  assert.ok(!browseAggregate.args.some((arg) => typeof arg === 'string' && arg.startsWith('%good%')));
  assert.match(browseAggregate.sql, /l\.brand ILIKE ANY/);
  assert.match(browseAggregate.sql, /l\.size ILIKE ANY/);
  assert.match(browseAggregate.sql, /l\.condition ILIKE \('%' \|\| candidates\.value \|\| '%'\)/);
});

test('sorting, pagination and cursors do not affect catalogue facet SQL or results', async (t) => {
  const { app, calls } = await fixture();
  t.after(() => app.close());
  const first = await app.inject('/search/facets?q=nike');
  const firstCalls = calls.splice(0);
  const next = await app.inject('/search/facets?q=nike&page=80&sort=price_desc&cursor=ignored&limit=1');
  assert.deepEqual(next.json(), first.json());
  assert.deepEqual(calls, firstCalls);
  assert.ok(calls.every(({ sql }) => !sql.includes('OFFSET')));
});

test('each group chooses fallback from its complete relaxed total', async (t) => {
  const { app, calls } = await fixture(({ sql }) => {
    if (isAggregate(sql)) return [{ value: 'S', count: 5 }];
    const primary = sql.includes('l.search_vector @@');
    // The size group retains brand, where primary finds no matches;
    // the brand group retains size and keeps a positive primary set.
    return [{ total: primary && sql.includes('l.brand = ANY') ? 0 : 5 }];
  });
  t.after(() => app.close());
  const response = await app.inject('/search/facets?q=nikee&brands=Nike&sizes=S');
  const body = response.json<CatalogueFacets>();
  assert.equal(body.groups.brands.matchLeg, 'primary');
  assert.equal(body.groups.sizes.matchLeg, 'fallback');
  assert.match(calls.find(({ sql }) => isAggregate(sql) && (sql.includes('GROUP BY l.size') || sql.includes('l.size AS value')))!.sql, /similarity.*> 0\.25/s);
});

test('positive primary with no known facet values never broadens retrieval', async (t) => {
  const { app, calls } = await fixture(({ sql }) => isAggregate(sql) ? [] : [{ total: 12 }]);
  t.after(() => app.close());
  const response = await app.inject('/search/facets?q=nike');
  const body = response.json<CatalogueFacets>();
  assert.deepEqual(body.groups.brands.options, []);
  assert.equal(body.groups.brands.matchLeg, 'primary');
  assert.ok(calls.every(({ sql }) => !sql.includes('POSITION(')));
});

test('two-character search fallback omits trigrams and zero sets disclose their leg', async (t) => {
  const { app, calls } = await fixture(() => [{ total: 0 }]);
  t.after(() => app.close());
  const response = await app.inject('/search/facets?q=zz');
  const body = response.json<CatalogueFacets>();
  assert.deepEqual(body.groups.sizes, { options: [], matchLeg: 'fallback', truncated: false });
  // Seven groups × two legs — category, brands, sizes, conditions, colours,
  // materials and shipping each escalate (migration 418 added the declared
  // dimensions; the category wave added the alias-merged department group;
  // the delivery wave added the free-delivery boolean group). A zero set
  // never reaches the aggregate or the vocabulary query, so each group
  // costs exactly its two leg counts.
  assert.equal(calls.length, 14);
  assert.ok(calls.every(({ sql }) => !sql.includes('similarity(')));
});

test('the category group merges stored spellings into one canonical department option', async (t) => {
  const { app } = await fixture(({ sql }) => {
    if (sql.includes('FROM taxonomy_nodes')) {
      // The engine's vocabulary query asks for ROOT nodes only
      // (parent_id IS NULL) — the fixture honours that contract, so the
      // child row below never enters the map and 'Dresses' stays unmapped.
      return sql.includes('parent_id IS NULL')
        ? [{ id: 'women-clothing', display_key: 'women-clothing', name: 'Women', synonyms: ['womens', 'ladies'] }]
        : [
            { id: 'women-clothing', display_key: 'women-clothing', name: 'Women', synonyms: ['womens', 'ladies'] },
            { id: 'women-dresses', display_key: 'dresses', name: 'Dresses', synonyms: [] },
          ];
    }
    if (isAggregate(sql)) {
      return [
        { value: 'women-clothing', count: 10 },
        { value: 'Women', count: 5 },
        { value: 'ladies', count: 2 },
        { value: 'Dresses', count: 7 },      // child spelling — not a department
        { value: 'vintage-coats', count: 3 }, // unmapped legacy free-text
      ];
    }
    return [{ total: 27 }];
  });
  t.after(() => app.close());
  const response = await app.inject('/search/facets?q=coat');
  assert.equal(response.statusCode, 200);
  const body = response.json<CatalogueFacets>();
  // One option per department: the id-stored, display-name and synonym
  // rows all merge onto 'women-clothing' (10 + 5 + 2 = 17). The child
  // spelling and the unmapped legacy value stay out — the rail has always
  // shown department-level options only.
  assert.deepEqual(body.groups.category.options, [
    { value: 'women-clothing', label: 'Women', count: 17 },
  ]);
  assert.equal(body.groups.category.matchLeg, 'primary');
});

test('one-character and blank queries use browse scope and preserve substring option counting', async (t) => {
  const { app, calls } = await fixture();
  t.after(() => app.close());
  for (const q of ['n', '']) {
    calls.splice(0);
    const response = await app.inject(`/search/facets?q=${q}&brands=Nike%25&sizes=S&condition=goo`);
    const body = response.json<CatalogueFacets>();
    assert.equal(body.groups.brands.matchLeg, 'browse');
    assert.ok(calls.every(({ sql }) => !sql.includes('search_vector')));
    const brand = calls.find(({ sql }) => isAggregate(sql) && sql.includes('GROUP BY l.brand'))!;
    assert.match(brand.sql, /l\.brand ILIKE \('%' \|\| candidates\.value \|\| '%'\)/);
    assert.match(brand.sql, /l\.size ILIKE ANY/);
    assert.match(brand.sql, /l\.condition ILIKE/);
    const size = calls.find(({ sql }) => isAggregate(sql) && (sql.includes('GROUP BY l.size') || sql.includes('l.size AS value')))!;
    assert.ok(size.args.some((arg) => Array.isArray(arg) && arg.includes('%Nike%%')));
    if (q) assert.ok(brand.args.includes('%n%'));
    else assert.ok(!brand.args.includes('%%'));
  }
});

test('truncation reflects an observed extra option and preserves stored casing', async (t) => {
  const { app } = await fixture(({ sql }) => isAggregate(sql)
    ? Array.from({ length: 201 }, (_, index) => ({ value: `Brand ${index}`, count: 201 - index }))
    : [{ total: 300 }]);
  t.after(() => app.close());
  const response = await app.inject('/search/facets');
  const body = response.json<CatalogueFacets>();
  assert.equal(body.groups.brands.options.length, 200);
  assert.equal(body.groups.brands.truncated, true);
  assert.equal(body.groups.brands.options[0].value, 'Brand 0');
});

test('an aggregate database failure returns unavailable, never fake zero counts', async (t) => {
  const { app } = await fixture(() => { throw new Error('database unavailable'); });
  t.after(() => app.close());
  const response = await app.inject('/search/facets');
  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json(), {
    ok: false, error: 'Catalogue facets are temporarily unavailable', code: 'FACETS_UNAVAILABLE',
  });
});

test('inverted price aliases and invalid booleans are rejected before aggregation', async (t) => {
  const { app, calls } = await fixture();
  t.after(() => app.close());
  for (const query of ['minPrice=50&maxPrice=10', 'priceMin=50&priceMax=10', 'includeSold=anything']) {
    const response = await app.inject(`/search/facets?${query}`);
    assert.equal(response.statusCode, 400);
  }
  assert.equal(calls.length, 0);
});

test('wire false and zero preserve active, unrestricted scope in facets and search results', async (t) => {
  const { app, calls } = await fixture(({ sql }) => sql.includes('COUNT(DISTINCT l.id)') ? [{ total: 0 }] : []);
  t.after(() => app.close());
  for (const value of ['false', '0']) {
    for (const endpoint of ['facets', 'listings', 'price-histogram']) {
      calls.splice(0);
      const response = await app.inject(`/search/${endpoint}?q=nike${value}&includeSold=${value}&sustainableOnly=${value}`);
      assert.equal(response.statusCode, 200);
      const matching = calls.filter(({ sql }) => sql.includes('FROM listings l'));
      assert.ok(matching.length > 0);
      assert.ok(matching.every(({ sql }) => sql.includes("l.status = 'active'")));
      assert.ok(matching.every(({ sql }) => !sql.includes("sustainability_grade IN")));
    }
  }
});

test('wire true and one widen sold scope and apply sustainable grades', async (t) => {
  const { app, calls } = await fixture();
  t.after(() => app.close());
  for (const value of ['true', '1']) {
    calls.splice(0);
    const response = await app.inject(`/search/facets?includeSold=${value}&sustainableOnly=${value}`);
    assert.equal(response.statusCode, 200);
    // The sold/sustainable assertions are about the LISTINGS queries — the
    // category group's taxonomy-vocabulary read is not a listings query
    // (same filter discipline as the wire-false sibling above).
    const matching = calls.filter(({ sql }) => sql.includes('FROM listings l'));
    assert.ok(matching.length > 0);
    assert.ok(matching.every(({ sql }) => sql.includes("l.status IN ('active', 'sold')")));
    assert.ok(matching.every(({ sql }) => sql.includes("sustainability_grade IN ('A', 'B')")));
  }
});

test('CSV URI decoding is explicit opt-in across facet, result and histogram registrars', async (t) => {
  const { app, calls } = await fixture(({ sql }) => sql.includes('COUNT(DISTINCT l.id)') ? [{ total: 0 }] : []);
  t.after(() => app.close());
  const hasArrayValue = (value: string) => calls.some(({ args }) =>
    args.some((arg) => Array.isArray(arg) && arg.includes(value)));
  for (const endpoint of ['facets', 'listings', 'price-histogram']) {
    for (const encoding of [undefined, 'uri'] as const) {
      calls.splice(0);
      const query = new URLSearchParams({
        q: `percent-${endpoint}-${encoding}`, brands: 'AC%20Brand', sizes: 'Percent%20Size',
      });
      if (encoding) query.set('facetEncoding', encoding);
      const response = await app.inject(`/search/${endpoint}?${query}`);
      assert.equal(response.statusCode, 200);
      assert.ok(hasArrayValue(encoding ? 'AC Brand' : 'AC%20Brand'));
      assert.ok(hasArrayValue(encoding ? 'Percent Size' : 'Percent%20Size'));
    }
  }
});

test('encoding marker does not fragment equivalent normalized result or histogram caches', async (t) => {
  const { app } = await fixture(({ sql }) => sql.includes('COUNT(DISTINCT l.id)') ? [{ total: 0 }] : []);
  t.after(() => app.close());
  for (const endpoint of ['listings', 'price-histogram']) {
    const raw = { q: 'percent-cache', brands: 'AC%20Brand', sizes: 'Percent%20Size' };
    const first = await app.inject(`/search/${endpoint}?${new URLSearchParams(raw)}`);
    assert.equal(first.statusCode, 200);
    assert.equal(first.json().fromCache, false);
    const encoded = new URLSearchParams({
      ...raw, facetEncoding: 'uri',
      brands: encodeURIComponent(raw.brands), sizes: encodeURIComponent(raw.sizes),
    });
    const next = await app.inject(`/search/${endpoint}?${encoded}`);
    assert.equal(next.statusCode, 200);
    assert.equal(next.json().fromCache, true);
  }
});
