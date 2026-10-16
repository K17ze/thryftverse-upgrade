/**
 * Public bid/ask market book — route-layer tests.
 *
 * The book is a per-listing aggregate read (Thryftverse listings are
 * one-offs; there is no repeatable-SKU catalog to aggregate across). These
 * tests pin the privacy contract: public aggregates only — pending offer
 * amounts/identity, bidder identity, proxy ceilings and reserve prices must
 * never appear in the payload — and the honest-empty contract: a listing
 * with no market activity returns zeroed aggregates, not fabricated data.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerListingMarketRoutes } from './listingMarket.js';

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

function buildApp(pool: ReturnType<typeof fakeReadDb>) {
  const app = Fastify();
  registerListingMarketRoutes({ app, readDb: pool as unknown as Pool });
  return app;
}

test('unknown listings return 404 rather than an empty book', async () => {
  const pool = fakeReadDb([]);
  const app = buildApp(pool);
  const res = await app.inject({ method: 'GET', url: '/listings/nope/market' });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().ok, false);
  await app.close();
});

test('non-public listings (draft/paused/deleted/risk_pending) are invisible', async () => {
  for (const status of ['draft', 'paused', 'deleted', 'risk_pending']) {
    const pool = fakeReadDb([
      {
        match: /FROM listings/,
        rows: [
          {
            status,
            price_gbp: '10.00',
            original_price_gbp: null,
            sale_type: null,
            created_at: '2026-01-01T00:00:00.000Z',
          },
        ],
      },
    ]);
    const app = buildApp(pool);
    const res = await app.inject({
      method: 'GET',
      url: `/listings/l_${status}/market`,
    });
    assert.equal(res.statusCode, 404, `status ${status} must not resolve`);
    await app.close();
  }
});

test('empty market returns honest zeros — never fabricated activity', async () => {
  const pool = fakeReadDb([
    {
      match: /FROM listings/,
      rows: [
        {
          status: 'active',
          price_gbp: '145.00',
          original_price_gbp: '180.00',
          sale_type: null,
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({ method: 'GET', url: '/listings/l_1/market' });
  assert.equal(res.statusCode, 200);
  const { book } = res.json();
  assert.equal(book.listingId, 'l_1');
  assert.equal(book.ask.priceGbp, 145);
  assert.equal(book.ask.originalPriceGbp, 180);
  assert.equal(book.bid.openOfferCount, 0);
  assert.equal(book.bid.auction, null);
  assert.equal(book.bid.recentBids.length, 0);
  assert.equal(book.sales.platformSaleCount, 0);
  assert.equal(book.sales.lastSale, null);
  assert.equal(book.sales.soldOffPlatform, false);
  await app.close();
});

test('populated book aggregates bids and sales without leaking identity', async () => {
  const pool = fakeReadDb([
    {
      match: /FROM listings/,
      rows: [
        {
          status: 'sold',
          price_gbp: '96.00',
          original_price_gbp: null,
          sale_type: 'platform',
          created_at: '2025-12-01T00:00:00.000Z',
        },
      ],
    },
    { match: /FROM listing_offers/, rows: [{ open_offer_count: '2' }] },
    {
      match: /FROM auctions/,
      rows: [
        {
          id: 'a_1',
          status: 'ended',
          starts_at: '2026-01-01T00:00:00.000Z',
          ends_at: '2026-01-07T00:00:00.000Z',
          starting_bid_gbp: '40.00',
          current_bid_gbp: '96.00',
          buy_now_price_gbp: null,
          bid_count: 7,
          reserve_price_gbp: '80.00',
          settled_at: '2026-01-08T00:00:00.000Z',
          paid_at: '2026-01-08T00:00:00.000Z',
          auction_count: '1',
        },
      ],
    },
    {
      match: /FROM auction_bids/,
      rows: [
        // The fake deliberately carries private columns — the contract is
        // that the serializer drops them, not that the query omits them.
        { amount_gbp: '96.00', created_at: '2026-01-07T12:00:00.000Z', retracted_at: null, bidder_id: 'u_win', max_bid_gbp: '120.00' },
        { amount_gbp: '90.00', created_at: '2026-01-07T11:00:00.000Z', retracted_at: '2026-01-07T11:30:00.000Z', bidder_id: 'u_2' },
      ],
    },
    {
      match: /FROM orders/,
      rows: [
        {
          subtotal_gbp: '96.00',
          paid_at: '2026-01-08T00:00:00.000Z',
          created_at: '2026-01-07T12:05:00.000Z',
          auction_id: 'a_1',
        },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({ method: 'GET', url: '/listings/l_9/market' });
  assert.equal(res.statusCode, 200);
  const { book } = res.json();

  assert.equal(book.bid.openOfferCount, 2);
  assert.equal(book.bid.auction.auctionId, 'a_1');
  assert.equal(book.bid.auction.currentBidGbp, 96);
  assert.equal(book.bid.auction.bidCount, 7);
  assert.equal(book.bid.auction.reserveMet, true);
  assert.equal(book.bid.recentBids.length, 2);
  assert.equal(book.bid.recentBids[1].retracted, true);
  assert.equal(book.sales.platformSaleCount, 1);
  assert.equal(book.sales.lastSale.priceGbp, 96);
  assert.equal(book.sales.lastSale.channel, 'auction');

  // Privacy: no bidder identity, no proxy ceilings, no reserve amount
  // anywhere in the serialized payload.
  const payload = JSON.stringify(book);
  for (const forbidden of [
    'bidder_id', 'bidderId', 'bidderUsername', 'username',
    'max_bid_gbp', 'maxBidGbp', 'reserve_price_gbp', 'reservePriceGbp',
    'u_win', 'u_2', '80.00',
  ]) {
    assert.ok(!payload.includes(forbidden), `payload leaks ${forbidden}`);
  }

  // Pending offers surface as a count only — the offers query must never
  // select amounts or identities for the public read.
  const offerQuery = pool.calls.find((c) => /FROM listing_offers/.test(c.text));
  assert.ok(offerQuery, 'offer aggregate query was issued');
  assert.ok(/COUNT\(\*\)/.test(offerQuery!.text));
  assert.ok(!/offer_price_gbp|buyer_id/.test(offerQuery!.text));
  await app.close();
});

test('a sold-off-platform listing reports the fact without a price', async () => {
  const pool = fakeReadDb([
    {
      match: /FROM listings/,
      rows: [
        {
          status: 'sold',
          price_gbp: '60.00',
          original_price_gbp: null,
          sale_type: 'external',
          created_at: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
  ]);
  const app = buildApp(pool);
  const res = await app.inject({ method: 'GET', url: '/listings/l_ext/market' });
  assert.equal(res.statusCode, 200);
  const { book } = res.json();
  assert.equal(book.sales.soldOffPlatform, true);
  assert.equal(book.sales.platformSaleCount, 0);
  assert.equal(book.sales.lastSale, null);
  await app.close();
});
