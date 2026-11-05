import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { parseCoOwnIssuanceResponse } from '../../../../packages/contracts/coown.js';
import { registerCoOwnRoutes } from '../routes/coOwn.js';
import { closeBackgroundQueues } from '../lib/queues.js';
import { closeRedis } from '../lib/redis.js';
import { closeRedisClient } from '../lib/redisClient.js';

const pool = new Pool({ connectionString: process.env.DATABASE_URL ?? 'postgresql://thryftverse:thryftverse@localhost:5432/thryftverse', max: 2 });
const suffix = `${Date.now()}_${Math.floor(Math.random() * 1_000_000)}`;
const issuerId = `coown_issuance_${suffix}`;
const listingId = `coown_issuance_listing_${suffix}`;
const assetId = `coown_issuance_asset_${suffix}`;

function createHandlers() {
  const handlers = new Map<string, (request: any, reply: any) => Promise<any>>();
  const app = {
    post(path: string, handler: (request: any, reply: any) => Promise<any>) { handlers.set(`POST ${path}`, handler); },
    get(path: string, handler: (request: any, reply: any) => Promise<any>) { handlers.set(`GET ${path}`, handler); },
    patch(path: string, handler: (request: any, reply: any) => Promise<any>) { handlers.set(`PATCH ${path}`, handler); },
    put(path: string, handler: (request: any, reply: any) => Promise<any>) { handlers.set(`PUT ${path}`, handler); },
    delete(path: string, handler: (request: any, reply: any) => Promise<any>) { handlers.set(`DELETE ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerCoOwnRoutes({
    app, db: pool,
    resolveAuthenticatedUserId: (request: any) => request.authUser?.userId,
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) => Object.assign(new Error(message), { code }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_${suffix}`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => Math.round(value * 10 ** decimals) / 10 ** decimals,
    parseQueryBoolean: () => false,
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => null,
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });
  return handlers;
}

describe('Co-Own issuance response contract on migrated database', () => {
  before(async () => {
    await pool.query(`INSERT INTO users (id, username) VALUES ($1, $2)`, [issuerId, `issuer_${suffix}`]);
    await pool.query(`INSERT INTO coown_issuer_verification_profile (user_id, verification_tier) VALUES ($1, 'id')`, [issuerId]);
    await pool.query(`INSERT INTO listings (id, seller_id, title, description, price_gbp, status)
                      VALUES ($1, $2, 'Response contract item', 'Fixture', 99, 'active')`, [listingId, issuerId]);
  });

  after(async () => {
    await pool.query(`DELETE FROM coOwn_assets WHERE id = $1`, [assetId]);
    await pool.query(`DELETE FROM listings WHERE id = $1`, [listingId]);
    await pool.query(`DELETE FROM users WHERE id = $1`, [issuerId]);
    await pool.end();
    await closeBackgroundQueues(); await closeRedis(); await closeRedisClient();
  });

  it('creates and replays the real { ok, asset: { id } } response without issuing a second asset', async () => {
    const route = createHandlers().get('POST /co-own/assets');
    assert.ok(route);
    const body = {
      id: assetId, listingId, issuerId, title: 'Response contract item', totalUnits: 4,
      unitPriceGbp: 12.3456, unitPriceStable: 15.6286, settlementMode: 'ONEZE',
      legalVehicleType: 'none', issuerJurisdiction: 'England and Wales',
    };
    const request = { body, params: {}, query: {}, authUser: { userId: issuerId } };
    const reply = { statusCode: 200, code(statusCode: number) { this.statusCode = statusCode; return this; } };
    const created = await route(request, reply);
    const first = parseCoOwnIssuanceResponse(JSON.parse(JSON.stringify(created)));
    assert.equal(first.asset.id, assetId);
    assert.equal(first.asset.issuerJurisdiction, 'England and Wales');

    const replay = parseCoOwnIssuanceResponse(JSON.parse(JSON.stringify(await route(request, reply))));
    assert.equal(replay.asset.id, assetId);
    const count = await pool.query(`SELECT COUNT(*)::int AS count FROM coOwn_assets WHERE listing_id = $1`, [listingId]);
    assert.equal(count.rows[0]?.count, 1);
  });
});
