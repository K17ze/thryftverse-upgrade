/**
 * GET /listings/price-guidance — route-layer tests (BE3).
 *
 * The endpoint is on the public-route allowlist by URL shape, so auth is
 * enforced inside the handler — these tests pin that gate plus the wire
 * contract: flat {median,min,max,sampleSize,currency,windowDays,basis,
 * freshness,competitiveBand,pricePosition}, the orders→listings basis
 * fallback under thin sale evidence, the ≥3 guard on band verdicts, and
 * honest empties (sampleSize:0 / nulls — never fabricated guidance).
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import type { AuthenticatedUser } from '../lib/auth.js';
import { registerListingPricingRoutes } from './listingPricing.js';

type Row = Record<string, unknown>;

function fakeReadDb(handlers: Array<{ match: RegExp; rows: Row[] }>) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const pool = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      const handler = handlers.find((h) => h.match.test(text));
      const rows = (handler?.rows ?? []) as T[];
      return { rows, rowCount: rows.length } as QueryResult<T>;
    },
  };
  return pool;
}

// Mirrors index.ts's optionalAuthenticate — populates authUser only when
// a Bearer token is presented; anonymous requests stay unauthenticated.
const optionalAuthenticate = async (request: {
  headers: Record<string, string | string[] | undefined>;
  authUser?: AuthenticatedUser;
}) => {
  const header = request.headers.authorization;
  const token = Array.isArray(header) ? header[0] : header;
  if (token === 'Bearer test-token') {
    request.authUser = { userId: 'u_seller', role: 'user', sessionId: 's_1' };
  }
};

function buildApp(pool: ReturnType<typeof fakeReadDb>) {
  const app = Fastify();
  registerListingPricingRoutes({
    app,
    readDb: pool as unknown as Pool,
    optionalAuthenticate,
  });
  return app;
}

const AUTH = { authorization: 'Bearer test-token' };

// ── Auth gate ──────────────────────────────────────────────────────────

test('anonymous requests get 401 — guidance is a seller tool, not a browse read', async () => {
  const pool = fakeReadDb([]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes',
  });
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().ok, false);
  // The gate must run before any comp query executes.
  assert.equal(pool.calls.length, 0);
  await app.close();
});

// ── Input validation ───────────────────────────────────────────────────

test('a filterless query answers honest empties without touching the DB', async () => {
  const pool = fakeReadDb([]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance',
    headers: AUTH,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.ok, true);
  assert.equal(body.sampleSize, 0);
  assert.equal(body.median, null);
  assert.equal(body.min, null);
  assert.equal(body.max, null);
  assert.equal(body.basis, 'orders');
  assert.equal(body.freshness, 'stale');
  assert.equal(body.competitiveBand, null);
  assert.equal(body.pricePosition, null);
  assert.equal(pool.calls.length, 0, 'no comp query may run unfiltered');
  await app.close();
});

test('empty-string params mean absent — the GAP ?category=&brand=… call shape', async () => {
  const recent = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const pool = fakeReadDb([
    {
      match: /FROM orders/,
      rows: [
        { price_gbp: '10.00', occurred_at: recent },
        { price_gbp: '20.00', occurred_at: recent },
        { price_gbp: '30.00', occurred_at: recent },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=&subcategory=&brand=Nike&condition=',
    headers: AUTH,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.sampleSize, 3);
  assert.equal(body.median, 20);
  // The lone supplied dimension binds; empties collapse to NULL-safe.
  const orderCall = pool.calls.find((c) => /FROM orders/.test(c.text));
  assert.deepEqual(orderCall?.params?.slice(1, 5), [null, null, 'Nike', null]);
  await app.close();
});

test('malformed price and attributes params are 400s, not silent filters', async () => {
  const app = buildApp(fakeReadDb([]));
  for (const url of [
    '/listings/price-guidance?category=Shoes&price=abc',
    '/listings/price-guidance?category=Shoes&price=-5',
    '/listings/price-guidance?category=Shoes&attributes=not-json',
    '/listings/price-guidance?category=Shoes&attributes=%5B1%2C2%5D',
  ]) {
    const res = await app.inject({ method: 'GET', url, headers: AUTH });
    assert.equal(res.statusCode, 400, `${url} must 400`);
    assert.equal(res.json().ok, false);
  }
  await app.close();
});

// ── Orders basis ───────────────────────────────────────────────────────

test('≥3 sold-order comps drive the numbers: median, range, live freshness', async () => {
  const recent = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
  const pool = fakeReadDb([
    {
      match: /FROM orders/,
      rows: [
        { price_gbp: '30.00', occurred_at: recent },
        { price_gbp: '45.00', occurred_at: recent },
        { price_gbp: '80.00', occurred_at: recent },
        { price_gbp: '20.00', occurred_at: recent },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes&brand=Nike',
    headers: AUTH,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.basis, 'orders');
  assert.equal(body.sampleSize, 4);
  assert.equal(body.median, 37.5);
  assert.equal(body.min, 20);
  assert.equal(body.max, 80);
  assert.equal(body.freshness, 'live');
  assert.equal(body.currency, 'GBP');
  assert.equal(body.windowDays, 90);
  // Filters bind the supplied dimensions; the rest stay NULL-safe.
  const orderCall = pool.calls.find((c) => /FROM orders/.test(c.text));
  assert.deepEqual(orderCall?.params?.slice(1, 5), ['Shoes', null, 'Nike', null]);
  // Orders were sufficient — the listings fallback must not have run.
  assert.equal(pool.calls.filter((c) => /FROM listings l/.test(c.text)).length, 0);
  await app.close();
});

test('the ?price= param earns position + band verdicts on a sufficient sample', async () => {
  const recent = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const pool = fakeReadDb([
    {
      match: /FROM orders/,
      rows: [
        { price_gbp: '20.00', occurred_at: recent },
        { price_gbp: '50.00', occurred_at: recent },
        { price_gbp: '80.00', occurred_at: recent },
      ],
    },
  ]);
  const app = buildApp(pool);

  const below = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes&price=15',
    headers: AUTH,
  });
  assert.equal(below.json().pricePosition, 'below');
  assert.equal(below.json().competitiveBand, 'extremely');

  const inside = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes&price=50',
    headers: AUTH,
  });
  assert.equal(inside.json().pricePosition, 'in');
  assert.equal(inside.json().competitiveBand, 'very');

  const above = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes&price=95',
    headers: AUTH,
  });
  assert.equal(above.json().pricePosition, 'above');
  assert.equal(above.json().competitiveBand, 'low');

  // No price → no verdict fields populated.
  const noPrice = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes',
    headers: AUTH,
  });
  assert.equal(noPrice.json().competitiveBand, null);
  assert.equal(noPrice.json().pricePosition, null);
  await app.close();
});

// ── Listings fallback basis ────────────────────────────────────────────

test('thin order comps fall back to basis:listings when asks outnumber sales', async () => {
  const recent = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
  const pool = fakeReadDb([
    {
      match: /FROM orders/,
      rows: [{ price_gbp: '40.00', occurred_at: recent }],
    },
    {
      match: /FROM listings l/,
      rows: [
        { price_gbp: '35.00', occurred_at: recent },
        { price_gbp: '42.00', occurred_at: recent },
        { price_gbp: '55.00', occurred_at: recent },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Bags&price=60',
    headers: AUTH,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.basis, 'listings');
  assert.equal(body.sampleSize, 3);
  assert.equal(body.median, 42);
  assert.equal(body.min, 35);
  assert.equal(body.max, 55);
  assert.equal(body.pricePosition, 'above');
  assert.equal(body.competitiveBand, 'low');
  await app.close();
});

test('real sales keep basis:orders on ties — thin but true beats asking prices', async () => {
  const recent = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString();
  const pool = fakeReadDb([
    {
      match: /FROM orders/,
      rows: [
        { price_gbp: '40.00', occurred_at: recent },
        { price_gbp: '60.00', occurred_at: recent },
      ],
    },
    {
      match: /FROM listings l/,
      rows: [{ price_gbp: '50.00', occurred_at: recent }],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes&price=45',
    headers: AUTH,
  });
  const body = res.json();
  assert.equal(body.basis, 'orders');
  assert.equal(body.sampleSize, 2);
  assert.equal(body.median, 50);
  // Positional fact survives a thin sample…
  assert.equal(body.pricePosition, 'in');
  // …but the band verdict requires ≥3 — a 2-row band would be fabricated.
  assert.equal(body.competitiveBand, null);
  await app.close();
});

// ── Freshness ─────────────────────────────────────────────────────────

test('a market whose newest comp is older than half the window reads stale', async () => {
  const old = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString();
  const pool = fakeReadDb([
    {
      match: /FROM orders/,
      rows: [
        { price_gbp: '30.00', occurred_at: old },
        { price_gbp: '40.00', occurred_at: old },
        { price_gbp: '50.00', occurred_at: old },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes',
    headers: AUTH,
  });
  const body = res.json();
  assert.equal(body.sampleSize, 3);
  assert.equal(body.freshness, 'stale');
  await app.close();
});

test('an empty market answers sampleSize:0 — 404-safe, never a fabricated median', async () => {
  const pool = fakeReadDb([]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=NonexistentCategory',
    headers: AUTH,
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.sampleSize, 0);
  assert.equal(body.median, null);
  assert.equal(body.basis, 'orders');
  assert.equal(body.freshness, 'stale');
  await app.close();
});

// ── Attributes filter ──────────────────────────────────────────────────

test('attributes JSON binds as a jsonb containment param on both comp queries', async () => {
  const pool = fakeReadDb([]);
  const app = buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/listings/price-guidance?category=Shoes&attributes=%7B%22boxIncluded%22%3Atrue%7D',
    headers: AUTH,
  });
  assert.equal(res.statusCode, 200);
  const orderCall = pool.calls.find((c) => /FROM orders/.test(c.text));
  assert.equal(orderCall?.params?.[5], '{"boxIncluded":true}');
  await app.close();
});
