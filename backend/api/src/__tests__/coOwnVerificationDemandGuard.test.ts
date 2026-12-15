/**
 * Co-Own verification-demand duplicate guard (2026-12-15 audit closure).
 *
 * POST /co-own/assets/:assetId/verification-demand was a bare INSERT — a
 * double-tap created two pending demands for the same (holder, asset,
 * type), each bumping the asset's active_verification_demands counter,
 * opening a recourse event and notifying the issuer twice. The route now
 * serializes creations for the same triple with an advisory xact lock and
 * answers a duplicate pending demand with a named 409
 * (VERIFICATION_DEMAND_ALREADY_PENDING). A different demand type is a
 * distinct intent and still creates.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerCoOwnRoutes } = await import('../routes/coOwn.js');

type RouteHandler = (request: unknown, reply: unknown) => Promise<unknown>;

function setup(options: { seededPending?: Array<{ id: string; demandType: string }> } = {}) {
  const pending: Array<{ id: string; demand_type: string }> = (options.seededPending ?? []).map(
    (row) => ({ id: row.id, demand_type: row.demandType })
  );
  const statements: string[] = [];
  let nextDemandId = 700;

  const client = {
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      statements.push(norm);

      if (norm.includes('pg_advisory_xact_lock')) {
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('FROM coown_verification_demands') && norm.includes("status = 'pending'")) {
        const [, , demandType] = params as [string, string, string];
        const match = pending.find((row) => row.demand_type === demandType);
        return {
          rows: match ? [{ id: match.id }] : [],
          rowCount: match ? 1 : 0,
        };
      }
      if (norm.includes('INSERT INTO coown_verification_demands')) {
        const [, , demandType] = params as [string, string, string];
        nextDemandId += 1;
        pending.push({ id: String(nextDemandId), demand_type: demandType });
        return {
          rows: [
            {
              id: String(nextDemandId),
              requested_by: params[1],
              demand_type: demandType,
              deadline: '2026-12-29T00:00:00.000Z',
              status: 'pending',
              responded_at: null,
              evidence_url: null,
              evidence_urls: null,
              evidence_notes: null,
              inspector_verdict: null,
              created_at: '2026-12-15T00:00:00.000Z',
            },
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };

  const db = {
    connect: async () => client,
    async query(sql: string) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      statements.push(norm);
      if (norm.includes('FROM coOwn_assets')) {
        return { rows: [{ issuer_id: 'issuer_1', title: 'Vintage Denim' }], rowCount: 1 };
      }
      if (norm.includes('FROM coOwn_holdings')) {
        return { rows: [{ units_owned: 5 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const handlers = new Map<string, RouteHandler>();
  const app = {
    get() {},
    post(path: string, optionsOrHandler: unknown, handler?: RouteHandler) {
      handlers.set(`POST ${path}`, (handler ?? optionsOrHandler) as RouteHandler);
    },
    patch() {},
    put() {},
    delete() {},
    log: { error() {}, warn() {}, info() {} },
  };

  registerCoOwnRoutes({
    app: app as never,
    db: db as never,
    resolveAuthenticatedUserId: () => 'holder_1',
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code, statusCode: 409 }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    parseQueryBoolean: () => false,
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => 'notification_test',
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });

  return { handlers, statements, pending };
}

function replyCapture() {
  return {
    statusCode: 200,
    code(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

const demandRequest = (demandType: string) => ({
  authUser: { userId: 'holder_1', role: 'user' },
  params: { assetId: 'asset_1' },
  body: { demandType },
  log: { error() {}, warn() {} },
});

test('a fresh demand creates one row under the advisory-lock guard', async () => {
  const { handlers, statements } = setup();
  const handler = handlers.get('POST /co-own/assets/:assetId/verification-demand');
  assert.ok(handler);

  const reply = replyCapture();
  const result = (await handler(demandRequest('authenticity'), reply)) as {
    ok: boolean;
    demand: { status: string };
  };

  assert.equal(reply.statusCode, 200);
  assert.equal(result.ok, true);
  assert.equal(result.demand.status, 'pending');

  // The advisory lock runs inside the transaction, before the pending check
  // and the insert — a read-then-insert alone races under READ COMMITTED.
  const lockIdx = statements.findIndex((s) => s.includes('pg_advisory_xact_lock'));
  const pendingIdx = statements.findIndex((s) => s.includes("status = 'pending'"));
  const insertIdx = statements.findIndex((s) => s.includes('INSERT INTO coown_verification_demands'));
  assert.ok(lockIdx >= 0 && pendingIdx > lockIdx && insertIdx > pendingIdx);
});

test('a duplicate pending demand is a named 409 and inserts nothing', async () => {
  const { handlers, pending } = setup({ seededPending: [{ id: '700', demandType: 'authenticity' }] });
  const handler = handlers.get('POST /co-own/assets/:assetId/verification-demand');
  assert.ok(handler);

  const reply = replyCapture();
  const result = (await handler(demandRequest('authenticity'), reply)) as {
    ok: boolean;
    code?: string;
    demandId?: number;
  };

  assert.equal(reply.statusCode, 409);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'VERIFICATION_DEMAND_ALREADY_PENDING');
  assert.equal(result.demandId, 700);
  assert.equal(pending.length, 1, 'the duplicate must not create a second demand');
});

test('sequential retry after a committed demand answers 409 — one effect per triple', async () => {
  const { handlers } = setup();
  const handler = handlers.get('POST /co-own/assets/:assetId/verification-demand');
  assert.ok(handler);

  const first = replyCapture();
  const firstResult = (await handler(demandRequest('possession'), first)) as { ok: boolean };
  assert.equal(first.statusCode, 200);
  assert.equal(firstResult.ok, true);

  const retry = replyCapture();
  const retryResult = (await handler(demandRequest('possession'), retry)) as {
    ok: boolean;
    code?: string;
  };
  assert.equal(retry.statusCode, 409);
  assert.equal(retryResult.code, 'VERIFICATION_DEMAND_ALREADY_PENDING');
});

test('a different demand type is a distinct intent and still creates', async () => {
  const { handlers, pending } = setup({ seededPending: [{ id: '700', demandType: 'authenticity' }] });
  const handler = handlers.get('POST /co-own/assets/:assetId/verification-demand');
  assert.ok(handler);

  const reply = replyCapture();
  const result = (await handler(demandRequest('inspection'), reply)) as { ok: boolean };

  assert.equal(reply.statusCode, 200);
  assert.equal(result.ok, true);
  assert.equal(pending.length, 2);
});