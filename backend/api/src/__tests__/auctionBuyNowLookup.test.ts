import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerAuctionLifecycleRoutes } = await import('../routes/auctions.js');

type RouteHandler = (request: any, reply: any) => Promise<any>;

const LOOKUP_PATH = 'GET /users/me/auction-purchases/lookup-by-key/:idempotencyKey';

function createHarness(db: Pool) {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) {
      handlers.set(`GET ${path}`, handler);
    },
    post(path: string, _opts: unknown, handler: RouteHandler) {
      handlers.set(`POST ${path}`, handler);
    },
    patch() {},
    put() {},
    delete() {},
    inject: async () => ({ statusCode: 200, json: () => ({}) }),
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;

  registerAuctionLifecycleRoutes({
    app,
    db,
    queueUserNotification: async () => 'notification_test',
  });
  return handlers;
}

function reply() {
  return {
    statusCode: 200,
    code(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

describe('GET /users/me/auction-purchases/lookup-by-key/:idempotencyKey', () => {
  it('is authenticated before it reads anything', async () => {
    const queries: unknown[][] = [];
    const db = {
      async query(_sql: string, params: unknown[]) {
        queries.push(params);
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Pool;
    const handler = createHarness(db).get(LOOKUP_PATH);
    assert.ok(handler, 'the Buy Now lookup route is not registered');

    const result = await handler({ authUser: null, params: { idempotencyKey: 'command-key-123' } }, reply());

    assert.deepEqual(result, { ok: false, error: 'Unauthorized' });
    assert.equal(queries.length, 0, 'an unauthenticated read still queried the ledger');
  });

  it('asks the ledger only about this buyers own Buy Now claims', async () => {
    const seen: { sql: string; params: unknown[] }[] = [];
    const db = {
      async query(sql: string, params: unknown[]) {
        seen.push({ sql, params });
        return { rows: [], rowCount: 0 };
      },
    } as unknown as Pool;
    const handler = createHarness(db).get(LOOKUP_PATH);
    assert.ok(handler);

    const result = await handler(
      { authUser: { userId: 'buyer_1' }, params: { idempotencyKey: 'command-key-123' } },
      reply(),
    );

    assert.equal(seen.length, 1);
    const { sql, params } = seen[0];
    assert.match(sql, /auction_transaction_idempotency/);
    assert.match(sql, /operation_type = 'buy_now'/);
    assert.match(sql, /t\.user_id = \$1/);
    assert.deepEqual(params, ['buyer_1', 'buy_now:command-key-123']);
    // Absence is never proof: the buy-now POST writes its claim inside the
    // transaction, ahead of the auction FOR UPDATE lock a concurrent bid or
    // settlement can hold past the client's timeout — an invisible claim
    // while the purchase still commits is 'processing', never a safe-retry
    // claim that invites a fresh-key second purchase.
    assert.deepEqual(result, { ok: true, status: 'processing' });
  });

  it('reports the purchase from the ledger and the lot from the live row', async () => {
    const db = {
      async query() {
        return {
          rows: [
            {
              auction_id: 'auc_live_01',
              created_at: '2026-11-26T17:58:04.000Z',
              order_id: 'auc-auc_live_01-7f3c9a21b0d4',
              order_status: 'created',
              amount_gbp: '148.00',
              current_bid_gbp: '148.00',
              bid_count: 7,
              ends_at: '2026-11-26T18:00:00.000Z',
              settled_at: null,
              winner_bidder_id: 'buyer_1',
            },
          ],
          rowCount: 1,
        };
      },
    } as unknown as Pool;
    const handler = createHarness(db).get(LOOKUP_PATH);
    assert.ok(handler);

    const result = await handler(
      { authUser: { userId: 'buyer_1' }, params: { idempotencyKey: 'command-key-123' } },
      reply(),
    );

    assert.equal(result.ok, true);
    assert.equal(result.status, 'acknowledged');
    assert.deepEqual(result.purchase, {
      auctionId: 'auc_live_01',
      orderId: 'auc-auc_live_01-7f3c9a21b0d4',
      orderStatus: 'created',
      amountGbp: 148,
      committedAt: '2026-11-26T17:58:04.000Z',
    });
    // The lot is reported as it is now, not as it was when the purchase was made.
    assert.equal(result.auction.settledAt, null);
    assert.equal(result.auction.currentBidGbp, 148);
  });

  it('still confirms a purchase whose recorded response predates order provisioning', async () => {
    const db = {
      async query() {
        return {
          rows: [
            {
              auction_id: 'auc_live_01',
              created_at: '2026-11-26T17:58:04.000Z',
              order_id: null,
              order_status: null,
              amount_gbp: null,
              current_bid_gbp: '160.00',
              bid_count: 8,
              ends_at: '2026-11-26T18:00:00.000Z',
              settled_at: '2026-11-27T09:00:00.000Z',
              winner_bidder_id: 'other_bidder',
            },
          ],
          rowCount: 1,
        };
      },
    } as unknown as Pool;
    const handler = createHarness(db).get(LOOKUP_PATH);
    assert.ok(handler);

    const result = await handler(
      { authUser: { userId: 'buyer_1' }, params: { idempotencyKey: 'command-key-123' } },
      reply(),
    );

    assert.equal(result.status, 'acknowledged');
    assert.equal(result.purchase.orderId, null);
    assert.equal(result.purchase.amountGbp, null);
    // The lot moved on after the attempt: the reader is told the current truth,
    // not the state the purchase left behind. The winner id is served only to
    // the winning buyer (fail-closed identity projection — pinned in
    // bidderIdentityPrivacy.test.ts); this reader lost, so it is null.
    assert.equal(result.auction.winnerBidderId, null);
    assert.equal(result.auction.settledAt, '2026-11-27T09:00:00.000Z');
  });
});
