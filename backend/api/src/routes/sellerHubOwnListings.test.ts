/**
 * GET /seller/listings — the owner-scoped inventory read.
 *
 * The auction launch picker used to read the buyer home feed and filter it
 * client-side, which silently loses a seller's own pieces whenever ranking,
 * dedupe or pagination drops them. This route is the seller's own inventory:
 * it answers one question — "what does the CALLER own" — with
 * `seller_id = <caller>` and no buyer-side predicate, so a piece the feed
 * never served is still there to be auctioned.
 *
 * What these tests hold:
 *  1. unauthenticated reads are refused (401) — inventory is private;
 *  2. the read is owner-scoped: the query pins `seller_id = $1` to the
 *     caller's own id and excludes deleted rows; the wire emits the caller's
 *     rows in the camelCase shape the shared listing mapper reads;
 *  3. a row's own status is emitted verbatim — the eligibility decision
 *     (drafts and pauses cannot carry a lot) belongs to the picker's shared
 *     vocabulary and the lot engine, not to this read.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

import { registerSellerHubRoutes } from './sellerHub.js';

const SELLER = 'seller_1';

function fakeReadDb(listingRows: Array<Record<string, unknown>>) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const pool = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      const normalized = text.replace(/\s+/g, ' ');
      if (normalized.includes('FROM listings')) {
        const rows = listingRows as T[];
        return { rows, rowCount: rows.length } as QueryResult<T>;
      }
      // Media projection (listing_images / media assets): the fake has none.
      return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
    },
  };
  return pool;
}

async function buildApp(pool: ReturnType<typeof fakeReadDb>) {
  const app = Fastify();
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    (request as { authUser?: { userId: string } }).authUser = {
      userId: SELLER,
    };
  });
  registerSellerHubRoutes({ app, readDb: pool as unknown as Pool, db: pool as unknown as Pool });
  await app.ready();
  return app;
}

const OWN_ROW = {
  id: 'lst_mine',
  seller_id: SELLER,
  title: 'Vintage camera',
  description: 'A fine camera.',
  price_gbp: '145.00',
  image_url: 'https://example.test/camera.jpg',
  status: 'active',
  category: 'electronics',
  subcategory: null,
  brand: 'Leica',
  size: null,
  condition: 'very_good',
  original_price_gbp: '180.00',
  created_at: '2026-12-01T00:00:00.000Z',
};

test('unauthenticated reads of the seller inventory are refused', async () => {
  const app = await buildApp(fakeReadDb([OWN_ROW]));
  const res = await app.inject({ method: 'GET', url: '/seller/listings' });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test('the read is owner-scoped — seller_id is pinned to the caller, deleted rows excluded', async () => {
  const pool = fakeReadDb([OWN_ROW]);
  const app = await buildApp(pool);
  const res = await app.inject({
    method: 'GET',
    url: '/seller/listings',
    headers: { authorization: 'Bearer test' },
  });
  assert.equal(res.statusCode, 200);

  const listingQuery = pool.calls.find((call) =>
    call.text.replace(/\s+/g, ' ').includes('FROM listings'));
  assert.ok(listingQuery, 'the route must read the listings table');
  const sql = listingQuery.text.replace(/\s+/g, ' ');
  assert.match(sql, /l\.seller_id = \$1/, 'the read must pin the owner column');
  assert.deepEqual(listingQuery.params, [SELLER], 'the owner parameter must be the caller id');
  assert.match(sql, /!= 'deleted'/, 'deleted rows are not a seller inventory');
  // A buyer-side predicate would re-create the very loss this route exists to
  // prevent: a published/ranked filter can omit the seller's own rows.
  assert.doesNotMatch(sql, /status = 'active'\s+AND/, 'no buyer-side status predicate');
  await app.close();
});

test('the wire emits the caller rows in the shared mapper shape', async () => {
  const app = await buildApp(fakeReadDb([OWN_ROW]));
  const res = await app.inject({
    method: 'GET',
    url: '/seller/listings',
    headers: { authorization: 'Bearer test' },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.ok, true);
  assert.equal(body.items.length, 1);
  const item = body.items[0];
  assert.equal(item.id, 'lst_mine');
  assert.equal(item.sellerId, SELLER);
  assert.equal(item.priceGbp, 145, 'price_gbp arrives as the wire number the mapper reads');
  assert.equal(item.status, 'active');
  assert.equal(item.brand, 'Leica');
  // The fake has no media rows, so the images array honestly falls back to
  // the row's own cover URL — never a fabricated media record.
  assert.deepEqual(item.images, ['https://example.test/camera.jpg']);
  await app.close();
});

test('a row status is emitted verbatim — eligibility is the picker rule, not this read', async () => {
  const draftRow = { ...OWN_ROW, id: 'lst_draft', status: 'draft' };
  const app = await buildApp(fakeReadDb([draftRow]));
  const res = await app.inject({
    method: 'GET',
    url: '/seller/listings',
    headers: { authorization: 'Bearer test' },
  });
  assert.equal(res.statusCode, 200);
  const item = res.json().items[0];
  assert.equal(item.status, 'draft', 'the inventory read states the row; it does not decide eligibility');
  await app.close();
});