import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { Pool } from 'pg';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { registerUserRoutes } from '../routes/users.js';
import { closeBackgroundQueues } from '../lib/queues.js';
import { closeRedis } from '../lib/redis.js';
import { closeRedisClient } from '../lib/redisClient.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse', max: 2 });
const suffix = `${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
const userId = `coown_statement_${suffix}`;
const sellerId = `coown_statement_seller_${suffix}`;
const mainListingId = `coown_statement_listing_${suffix}`;
const holdingListingId = `coown_statement_hold_listing_${suffix}`;
const mainAssetId = `coown_statement_asset_${suffix}`;
const holdingAssetId = `coown_statement_hold_asset_${suffix}`;

function handlers() {
  const routes = new Map<string, (request: any, reply: any) => Promise<any>>();
  const app = {
    get(path: string, handler: (request: any, reply: any) => Promise<any>) { routes.set(`GET ${path}`, handler); },
    post() {}, patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerUserRoutes({
    app, db: pool, readDb: pool,
    resolveAuthenticatedUserId: (request: FastifyRequest) => (request as any).authUser.userId,
    ensureUserExists: async () => {},
    toProfilePayload: (row) => row as unknown as Record<string, unknown>,
    toPublicProfilePayload: (row) => row as unknown as Record<string, unknown>,
    queueUserNotification: async () => null,
  });
  return routes;
}

async function createAsset(listingId: string, assetId: string, title: string) {
  await pool.query(`INSERT INTO listings (id, seller_id, title, description, price_gbp, status)
                    VALUES ($1, $2, $3, 'Statement regression', 100, 'active')`, [listingId, sellerId, title]);
  await pool.query(`INSERT INTO coOwn_assets (id, listing_id, issuer_id, title, total_units, available_units,
                    unit_price_gbp, unit_price_stable, settlement_mode, is_open)
                    VALUES ($1, $2, $3, $4, 20, 20, 10, 10, 'ONEZE', TRUE)`, [assetId, listingId, sellerId, title]);
}

async function trade(assetId: string, buyer: string, seller: string, units: number, price: number, date: string) {
  await pool.query(`INSERT INTO coOwn_trades (asset_id, buyer_id, seller_id, units, unit_price_gbp, notional_gbp, fee_gbp, settlement_status, created_at, settled_at)
                    VALUES ($1, $2, $3, $4, $5, $6, 0, 'settled', $7::timestamptz, $7::timestamptz)`,
  [assetId, buyer, seller, units, price, units * price, date]);
}

describe('Co-Own annual statement against migrated ledger schema', () => {
  before(async () => {
    await pool.query(`INSERT INTO users (id, username) VALUES ($1, $2), ($3, $4)`, [userId, `statement_${suffix}`, sellerId, `statement_seller_${suffix}`]);
    await createAsset(mainListingId, mainAssetId, 'Cost basis item');
    await createAsset(holdingListingId, holdingAssetId, 'Hold only item');
    // UK tax year 2025-26: London midnight on 6 April is 23:00Z on April 5.
    // Include the lower instant and the last moment of April 5 London time;
    // 23:00Z Apr 5 is already April 6 in London and belongs to next year.
    // The hold-only buy must not be reported as realized loss.
    await trade(mainAssetId, userId, sellerId, 10, 10, '2025-04-05T23:00:00Z');
    await trade(mainAssetId, sellerId, userId, 4, 15, '2026-04-05T22:59:59Z');
    await trade(mainAssetId, sellerId, userId, 1, 20, '2026-04-05T23:30:00Z');
    await trade(holdingAssetId, userId, sellerId, 2, 30, '2025-04-05T23:00:00Z');
  });

  after(async () => {
    await pool.query(`DELETE FROM coOwn_assets WHERE id = ANY($1::text[])`, [[mainAssetId, holdingAssetId]]);
    await pool.query(`DELETE FROM listings WHERE id = ANY($1::text[])`, [[mainListingId, holdingListingId]]);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::text[])`, [[userId, sellerId]]);
    await pool.end();
    await closeBackgroundQueues();
    await closeRedis();
    await closeRedisClient();
  });

  it('uses settled trades, weighted cost basis, and the half-open April 6 boundary', async () => {
    const route = handlers().get('GET /users/me/co-own/tax-documents');
    assert.ok(route, 'annual statement route is registered');
    const result = await route({ authUser: { userId }, query: { taxYear: '2025-2026' } }, { code() { return this; } });
    assert.equal(result.ok, true);
    assert.equal(result.taxDocument.startDate, '2025-04-06');
    assert.equal(result.taxDocument.endDate, '2026-04-06');
    assert.equal(result.taxDocument.timezone,'Europe/London');
    assert.equal(result.taxDocument.summary.totalPurchasesGbpMinor, 16_000);
    assert.equal(result.taxDocument.summary.totalSalesGbpMinor, 6_000);
    assert.equal(result.taxDocument.summary.realizedPnlGbpMinor, 2_000);
    assert.deepEqual(result.taxDocument.purchases.map((row: { assetId: string }) => row.assetId).sort(), [mainAssetId, holdingAssetId].sort());
    assert.equal(result.taxDocument.sales.length, 1, 'the April 6 sale belongs to the next tax year');
  });
});
