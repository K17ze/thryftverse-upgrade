import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerConversationalSearchRoutes } from './conversationalSearch.js';

interface ConversationalResponse {
  ok: boolean;
  query: string;
  method: string;
  retrievalMeta: { method: string };
  parsedFilters: {
    brands?: string[];
    categories?: string[];
    sizes?: string[];
    conditions?: string[];
    priceRange?: { min?: number; max?: number };
    colors?: string[];
    styles?: string[];
    sustainableOnly?: boolean;
  };
  items?: unknown[];
  total?: number;
}

/**
 * The parse-only contract's guard fixture. The route performs no retrieval —
 * every database query the fixture records is a retrieval leg creeping back
 * in, which is exactly the dead compute this contract removed.
 */
async function fixture() {
  const queries: string[] = [];
  const db = {
    async query<T extends QueryResultRow>(sql: string): Promise<QueryResult<T>> {
      queries.push(sql);
      return { rows: [] as QueryResultRow[], rowCount: 0 } as QueryResult<T>;
    },
  } as unknown as Pool;
  const app = Fastify();
  registerConversationalSearchRoutes({ app, db, readDb: db });
  await app.ready();
  return { app, queries };
}

const parse = (app: FastifyInstance, payload: Record<string, unknown>) =>
  app.inject({ method: 'POST', url: '/search/conversational', payload });

test('the conversational route is parse-only — parsed filters, no computed page', async (t) => {
  const { app, queries } = await fixture();
  t.after(() => app.close());
  const response = await parse(app, { query: 'Black leather jacket under £80' });
  assert.equal(response.statusCode, 200);
  const body = response.json<ConversationalResponse>();
  assert.equal(body.ok, true);
  assert.equal(body.query, 'Black leather jacket under £80');
  assert.deepEqual(body.parsedFilters, {
    categories: ['Jacket'],
    colors: ['Black'],
    priceRange: { max: 80 },
  });
  // The parse-only shape: no result page, no unlabeled total. `total` used to
  // be `results.length` — a page length wearing a total's name.
  assert.equal('items' in body, false);
  assert.equal('total' in body, false);
  // Honest capability disclosure survives the contract change.
  assert.equal(body.method, 'heuristic keyword matching, not AI');
  assert.equal(body.retrievalMeta.method, 'keyword_parser');
  // And no retrieval happened: the route read the database zero times.
  assert.deepEqual(queries, []);
});

test('colours and styles stay in the parse contract for the client to act on', async (t) => {
  const { app, queries } = await fixture();
  t.after(() => app.close());
  const response = await parse(app, { query: 'Black vintage Nike jacket' });
  assert.equal(response.statusCode, 200);
  const body = response.json<ConversationalResponse>();
  // The parser keeps every dimension it understands — including the ones the
  // Browse handoff has no filter slot for. Dropping them here would erase
  // information the client may still disclose; the handoff (not the parser)
  // decides what is actionable.
  assert.deepEqual(body.parsedFilters.brands, ['Nike']);
  assert.deepEqual(body.parsedFilters.categories, ['Jacket']);
  assert.deepEqual(body.parsedFilters.colors, ['Black']);
  assert.deepEqual(body.parsedFilters.styles, ['Vintage']);
  assert.deepEqual(queries, []);
});

test('body validation is the only rejection path', async (t) => {
  const { app, queries } = await fixture();
  t.after(() => app.close());
  for (const payload of [{}, { query: '' }, { query: '   ' }, { query: 42 }, { query: 'x'.repeat(301) }]) {
    const response = await parse(app, payload);
    assert.equal(response.statusCode, 400, JSON.stringify(payload));
    assert.equal(response.json<{ ok: boolean }>().ok, false);
  }
  assert.deepEqual(queries, []);
});

test('an older client still sending limit is unaffected', async (t) => {
  const { app, queries } = await fixture();
  t.after(() => app.close());
  // `limit` bounded the adapter page that no longer exists; the schema drops
  // it and zod strips unknown keys, so a shipped client sending the old body
  // still parses.
  const response = await parse(app, { query: 'Nike jacket', limit: 24 });
  assert.equal(response.statusCode, 200);
  const body = response.json<ConversationalResponse>();
  assert.deepEqual(body.parsedFilters.brands, ['Nike']);
  assert.deepEqual(queries, []);
});

test('the curated suggestions endpoint keeps serving', async (t) => {
  const { app } = await fixture();
  t.after(() => app.close());
  const response = await app.inject('/search/conversational/suggestions');
  assert.equal(response.statusCode, 200);
  const body = response.json<{ ok: boolean; items: unknown[] }>();
  assert.equal(body.ok, true);
  assert.equal(body.items.length, 6);
});