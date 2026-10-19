import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerCoOwnRoutes } = await import('../routes/coOwn.js');

/**
 * Voting-deadline honesty — regression coverage.
 *
 * `coown_corporate_actions.voting_deadline` exists in the schema (migration
 * 279) and the client hides the ballot once it passes, but nothing
 * auto-transitions `status` away from 'open' at the deadline. Before the
 * fix, POST /co-own/corporate-actions/:actionId/vote only checked
 * `status = 'open'`, so a vote could be cast indefinitely after the ballot
 * closed — a stale or manipulated client would succeed where the honest UI
 * hides the ballot.
 *
 * Invariants under test (each fails on pre-fix behaviour):
 *   - POST /vote rejects with 400 when voting_deadline has passed even
 *     though status is still 'open'.
 *   - POST /vote still accepts while the deadline is in the future.
 *   - GET /votes reports the caller ineligible with a named reason once
 *     the deadline has passed, and eligible while it is in the future.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    post(path: string, handler: RouteHandler) {
      handlers.set(`POST ${path}`, handler);
    },
    get(path: string, handler: RouteHandler) {
      handlers.set(`GET ${path}`, handler);
    },
    patch(path: string, handler: RouteHandler) {
      handlers.set(`PATCH ${path}`, handler);
    },
    put(path: string, handler: RouteHandler) {
      handlers.set(`PUT ${path}`, handler);
    },
    delete(path: string, handler: RouteHandler) {
      handlers.set(`DELETE ${path}`, handler);
    },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

function createReply() {
  return {
    statusCode: 200,
    code(statusCode: number) {
      this.statusCode = statusCode;
      return this;
    },
    send(payload: unknown) {
      return payload;
    },
  };
}

interface FakeAction {
  status: string;
  action_type: string;
  asset_id: string;
  record_date: string | null;
  voting_deadline: string | null;
}

function register(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerCoOwnRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'user_1',
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    parseQueryBoolean: () => false,
    appendComplianceAuditSafe: async () => {},
    queueUserNotification: async () => 'notif_1',
    getOnezeMintBurnHaltState: async () => ({ halted: false }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });
  return handlers;
}

/** Fake pool discriminating on the SQL the vote handlers issue. */
function buildDb(opts: { action: FakeAction; holdingsUnits?: number }) {
  const statements: string[] = [];
  const db = {
    async query(sql: string, _params?: unknown[]) {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      statements.push(normalized);

      // POST /vote upsert
      if (normalized.startsWith('INSERT INTO coown_governance_votes')) {
        return { rows: [{ created_at: '2026-01-02T00:00:00.000Z' }], rowCount: 1 };
      }
      // resolveCoOwnMarketStatus — asset row (allocated → trading)
      if (normalized.includes('FROM coOwn_assets')) {
        return {
          rows: [{ is_open: true, available_units: 0, effective_lockup_end: null }],
          rowCount: 1,
        };
      }
      // resolveCoOwnMarketStatus — exit-action probe
      if (normalized.includes('FROM coown_corporate_actions') && normalized.includes("action_type = 'exit'")) {
        return { rows: [], rowCount: 0 };
      }
      // Action record (GET /votes eligibility + POST /vote gate)
      if (normalized.includes('FROM coown_corporate_actions')) {
        return { rows: [opts.action], rowCount: 1 };
      }
      // GET /votes — my ballot (has AND user_id) vs tally (GROUP BY)
      if (normalized.includes('FROM coown_governance_votes') && normalized.includes('user_id')) {
        return { rows: [], rowCount: 0 };
      }
      if (normalized.includes('FROM coown_governance_votes')) {
        return { rows: [], rowCount: 0 };
      }
      // Holdings → voting power
      if (normalized.includes('FROM coown_holdings')) {
        return { rows: [{ units: opts.holdingsUnits ?? 5 }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
  return { db, statements };
}

const PAST = new Date(Date.now() - 60_000).toISOString();
const FUTURE = new Date(Date.now() + 60 * 60 * 1000).toISOString();

// ── POST /co-own/corporate-actions/:actionId/vote ──

test('vote is rejected when the voting deadline has passed even though status stays open', async () => {
  const { db } = buildDb({
    action: {
      status: 'open',
      action_type: 'governance',
      asset_id: 'asset_1',
      record_date: null,
      voting_deadline: PAST,
    },
  });
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/corporate-actions/:actionId/vote');
  assert.ok(handler);

  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'user_1', role: 'user' },
      params: { actionId: 'action_1' },
      body: { assetId: 'asset_1', vote: 'for' },
      log: { error() {} },
    },
    reply,
  );

  assert.equal(reply.statusCode, 400);
  assert.equal(result.ok, false);
  assert.match(result.error, /deadline/i);
});

test('vote is accepted while the voting deadline is in the future', async () => {
  const { db } = buildDb({
    action: {
      status: 'open',
      action_type: 'governance',
      asset_id: 'asset_1',
      record_date: null,
      voting_deadline: FUTURE,
    },
  });
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/corporate-actions/:actionId/vote');
  assert.ok(handler);

  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'user_1', role: 'user' },
      params: { actionId: 'action_1' },
      body: { assetId: 'asset_1', vote: 'for' },
      log: { error() {} },
    },
    reply,
  );

  assert.equal(reply.statusCode, 200);
  assert.equal(result.ok, true);
  assert.equal(result.vote.vote, 'for');
  assert.equal(result.vote.votingPowerUnits, 5);
});

test('vote is accepted when the action carries no deadline', async () => {
  const { db } = buildDb({
    action: {
      status: 'open',
      action_type: 'governance',
      asset_id: 'asset_1',
      record_date: null,
      voting_deadline: null,
    },
  });
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/corporate-actions/:actionId/vote');
  assert.ok(handler);

  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'user_1', role: 'user' },
      params: { actionId: 'action_1' },
      body: { assetId: 'asset_1', vote: 'against' },
      log: { error() {} },
    },
    reply,
  );

  assert.equal(reply.statusCode, 200);
  assert.equal(result.ok, true);
});

// ── GET /co-own/corporate-actions/:actionId/votes ──

test('eligibility reports the deadline reason once the ballot has closed by time', async () => {
  const { db } = buildDb({
    action: {
      status: 'open',
      action_type: 'governance',
      asset_id: 'asset_1',
      record_date: null,
      voting_deadline: PAST,
    },
  });
  const handlers = register(db);
  const handler = handlers.get('GET /co-own/corporate-actions/:actionId/votes');
  assert.ok(handler);

  const result = await handler(
    {
      authUser: { userId: 'user_1', role: 'user' },
      params: { actionId: 'action_1' },
      log: { error() {} },
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.eligibility.eligible, false);
  assert.match(result.eligibility.reason, /deadline/i);
});

test('eligibility holds while the deadline is in the future', async () => {
  const { db } = buildDb({
    action: {
      status: 'open',
      action_type: 'governance',
      asset_id: 'asset_1',
      record_date: null,
      voting_deadline: FUTURE,
    },
  });
  const handlers = register(db);
  const handler = handlers.get('GET /co-own/corporate-actions/:actionId/votes');
  assert.ok(handler);

  const result = await handler(
    {
      authUser: { userId: 'user_1', role: 'user' },
      params: { actionId: 'action_1' },
      log: { error() {} },
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.eligibility.eligible, true);
  assert.equal(result.eligibility.votingPowerUnits, 5);
});
