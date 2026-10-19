/**
 * offerFloor — coverage for the seller-declared minimum-offer floor
 * (migration 362, Depop-parity: "To make an offer lower than X% of the
 * current price, message the seller"):
 *
 *  1. computeOfferFloorGbp — the single function the detail payload, the
 *     quote endpoint and the POST-offer enforcement all read. 0/null =
 *     no floor; the floor is a % of the CURRENT price so it tracks
 *     repricing.
 *  2. GET /listings/:id/offer-quote — runtime mount on a fake pool:
 *     below-floor → accepted:false + floorPriceGbp + messageSeller;
 *     at/above-floor → accepted:true; missing listing → 404.
 *  3. POST /listings/:id/offers — a below-floor amount is refused with
 *     422 OFFER_BELOW_FLOOR before any offer row is written.
 *  4. Source guards — the write contract (POST/PATCH listing) accepts
 *     minOfferPct and the detail payload emits minOfferPct +
 *     offerFloorGbp so clients never recompute.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResultRow } from 'pg';
import { ZodError } from 'zod';

import {
  computeOfferFloorGbp,
  registerListingOfferRoutes,
} from '../routes/listingOffers.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), 'utf8').replace(/\s+/g, ' ');

const BUYER = 'buyer_1';
const AUTH = { authorization: 'Bearer test' };

// ── computeOfferFloorGbp ─────────────────────────────────────────────

test('computeOfferFloorGbp returns null when no floor is configured', () => {
  assert.equal(computeOfferFloorGbp(100, null), null);
  assert.equal(computeOfferFloorGbp(100, undefined), null);
  assert.equal(computeOfferFloorGbp(100, 0), null);
});

test('computeOfferFloorGbp is a % of the current price, rounded to pence', () => {
  assert.equal(computeOfferFloorGbp(100, 80), 80);
  assert.equal(computeOfferFloorGbp(50, 80), 40);
  assert.equal(computeOfferFloorGbp(33.33, 50), 16.67); // half-pence rounds up
  assert.equal(computeOfferFloorGbp(19.99, 75), 14.99);
});

test('computeOfferFloorGbp clamps above-100 input and rejects bad prices', () => {
  // The column CHECK bounds 0..100; the helper stays defensive anyway.
  assert.equal(computeOfferFloorGbp(100, 140), 100);
  assert.equal(computeOfferFloorGbp(0, 80), null);
  assert.equal(computeOfferFloorGbp(Number.NaN, 80), null);
});

// ── Route mount over a fake pool ─────────────────────────────────────

type FakeListing = {
  id?: string;
  seller_id?: string;
  price_gbp: string;
  status: string;
  min_offer_pct: number | null;
};

function fakeDb(listing: FakeListing | null) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow>(text: string, params?: unknown[]) => {
    calls.push({ text, params });
    const normalized = text.replace(/\s+/g, ' ');
    if (normalized.includes('FROM listings')) {
      const rows = listing ? [listing] : [];
      return { rows: rows as unknown as T[], rowCount: rows.length };
    }
    return { rows: [] as T[], rowCount: 0 };
  };
  const client = { query, release() {} };
  return {
    calls,
    query,
    async connect() {
      return client;
    },
  };
}

async function buildOffersApp(listing: FakeListing | null) {
  const db = fakeDb(listing);
  const app = Fastify();
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    (request as { authUser?: { userId: string } }).authUser = {
      userId: BUYER,
    };
  });
  // Mirrors production: schema (zod) violations surface as 400s.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZodError) {
      reply.code(400).send({ ok: false, error: 'Invalid request' });
      return;
    }
    reply.code(500).send({ ok: false, error: 'Internal error' });
  });
  registerListingOfferRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: (request) =>
      (request as { authUser?: { userId: string } }).authUser?.userId ?? BUYER,
    calculatePlatformChargeGbp: (s) => Math.round(s * 0.1 * 100) / 100,
    authorizeInternalServiceRequest: () => false,
    enqueueOutboxDrain: async () => {},
  });
  await app.ready();
  return { app, db };
}

const FLOORED: FakeListing = {
  id: 'lst_1',
  seller_id: 'seller_1',
  price_gbp: '100.00',
  status: 'active',
  min_offer_pct: 80,
};

test('offer-quote rejects below-floor amounts with the computed floor', async () => {
  const { app } = await buildOffersApp(FLOORED);
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/listings/lst_1/offer-quote?amount=70',
      headers: AUTH,
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accepted, false);
    assert.equal(body.reason, 'below_floor');
    assert.equal(body.floorPriceGbp, 80);
    assert.equal(body.messageSeller, true);
  } finally {
    await app.close();
  }
});

test('offer-quote accepts amounts at and above the floor', async () => {
  const { app } = await buildOffersApp(FLOORED);
  try {
    for (const amount of [80, 95, 200]) {
      const res = await app.inject({
        method: 'GET',
        url: `/listings/lst_1/offer-quote?amount=${amount}`,
        headers: AUTH,
      });
      const body = res.json() as Record<string, unknown>;
      assert.equal(body.accepted, true, `amount ${amount} should be accepted`);
      assert.equal(body.floorPriceGbp, 80);
      assert.equal(body.messageSeller, undefined);
    }
  } finally {
    await app.close();
  }
});

test('offer-quote accepts any positive amount when the listing has no floor', async () => {
  const { app } = await buildOffersApp({ ...FLOORED, min_offer_pct: null });
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/listings/lst_1/offer-quote?amount=5',
      headers: AUTH,
    });
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accepted, true);
    assert.equal(body.floorPriceGbp, undefined);
  } finally {
    await app.close();
  }
});

test('offer-quote reports an unavailable listing and 404s unknown ids', async () => {
  const paused = await buildOffersApp({ ...FLOORED, status: 'paused' });
  try {
    const res = await paused.app.inject({
      method: 'GET',
      url: '/listings/lst_1/offer-quote?amount=90',
      headers: AUTH,
    });
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accepted, false);
    assert.equal(body.reason, 'listing_unavailable');
  } finally {
    await paused.app.close();
  }

  const missing = await buildOffersApp(null);
  try {
    const res = await missing.app.inject({
      method: 'GET',
      url: '/listings/lst_404/offer-quote?amount=90',
      headers: AUTH,
    });
    assert.equal(res.statusCode, 404);
  } finally {
    await missing.app.close();
  }
});

test('offer-quote validates the amount parameter', async () => {
  const { app } = await buildOffersApp(FLOORED);
  try {
    const res = await app.inject({
      method: 'GET',
      url: '/listings/lst_1/offer-quote?amount=-5',
      headers: AUTH,
    });
    assert.equal(res.statusCode, 400);
  } finally {
    await app.close();
  }
});

test('POST offer rejects below-floor amounts with OFFER_BELOW_FLOOR', async () => {
  const { app, db } = await buildOffersApp(FLOORED);
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/lst_1/offers',
      headers: { ...AUTH, 'content-type': 'application/json' },
      payload: JSON.stringify({ offerPriceGbp: 70, expiryHours: 48 }),
    });
    assert.equal(res.statusCode, 422);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.code, 'OFFER_BELOW_FLOOR');
    assert.equal(body.floorPriceGbp, 80);
    assert.equal(body.messageSeller, true);
    // The rejection must happen before any offer row is written — the
    // transaction rolls back and no listing_offers INSERT is issued.
    assert.ok(
      !db.calls.some((c) => c.text.includes('INSERT INTO listing_offers')),
      'below-floor offer must never reach the insert',
    );
    assert.ok(db.calls.some((c) => c.text.includes('ROLLBACK')));
  } finally {
    await app.close();
  }
});

test('POST offer accepts an amount at exactly the floor', async () => {
  const { app, db } = await buildOffersApp(FLOORED);
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/listings/lst_1/offers',
      headers: { ...AUTH, 'content-type': 'application/json' },
      payload: JSON.stringify({ offerPriceGbp: 80, expiryHours: 48 }),
    });
    // The floor check is a < comparison — an exact-floor offer passes it.
    // The fake pool cannot complete the full write (away/reach checks and
    // the INSERT return empty), so anything OTHER than the floor 422 is
    // the assertion.
    assert.notEqual(res.statusCode, 422);
    const body = res.json() as Record<string, unknown>;
    assert.notEqual(body.code, 'OFFER_BELOW_FLOOR');
    assert.ok(
      db.calls.some((c) => c.text.includes('FROM listings')),
      'listing row must be read for the floor check',
    );
  } finally {
    await app.close();
  }
});

// ── Write-contract and read-payload source guards ────────────────────

test('migration 362 adds min_offer_pct with a 0..100 CHECK bound', () => {
  const migration = repoSrc('db/migrations/362_listing_min_offer_floor.sql');
  assert.ok(migration.includes('min_offer_pct INTEGER'));
  assert.ok(migration.includes('min_offer_pct >= 0 AND min_offer_pct <= 100'));
});

test('listing write contract accepts minOfferPct on create and patch', () => {
  const index = repoSrc('index.ts');
  // POST /listings body + INSERT column.
  assert.ok(index.includes('minOfferPct'));
  assert.ok(index.includes('min_offer_pct = EXCLUDED.min_offer_pct'));
  // PATCH /listings/:id field whitelist entry.
  assert.ok(index.includes("add('min_offer_pct', payload.minOfferPct)"));

  const patch = repoSrc('lib/listingPatch.ts');
  assert.ok(patch.includes('minOfferPct'));
  assert.ok(patch.includes("minOfferPct: 'min_offer_pct'"));
});

test('GET /listings/:id emits both the pct and the computed GBP floor', () => {
  const index = repoSrc('index.ts');
  assert.ok(index.includes('minOfferPct: row.min_offer_pct'));
  assert.ok(index.includes('offerFloorGbp: computeOfferFloorGbp(itemPrice, row.min_offer_pct)'));
});

test('offer routes enforce the floor and expose the advisory quote', () => {
  const routes = repoSrc('routes/listingOffers.ts');
  assert.ok(routes.includes('OFFER_BELOW_FLOOR'));
  assert.ok(routes.includes("'/listings/:listingId/offer-quote'"));
  assert.ok(routes.includes('messageSeller: true'));
});
