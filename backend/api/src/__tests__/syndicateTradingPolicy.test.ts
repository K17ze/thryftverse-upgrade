/**
 * Syndicate trading-policy parity (SEP21-FIN-F extended to the pool money
 * paths, 2026-12-18 compliance wave).
 *
 * The direct order path (coOwn.ts) and the DRIP worker evaluate ONE shared
 * pre-settlement trading policy — halt → exit → market eligibility → wallet
 * capability — before any wallet effect. Syndicate money paths debit the
 * same 1ZE wallet through the same settlement primitive, so they now enforce
 * the same policy in the same precedence. This suite locks the acceptance
 * matrix, route-level through registerCoOwnSyndicateRoutes + inject with the
 * policy injected (the fake DB models no compliance tables and no Redis —
 * the same posture coOwnDripSettlement.test.ts takes):
 *
 *   (a) a contribution by a KYC-unverified member returns the SAME denial
 *       code/shape the order path returns — 403 KYC_REQUIRED — with no
 *       commitment row and no wallet leg;
 *   (b) a contribution during oneze:mint_burn_halted returns 423
 *       CO_OWN_RECONCILIATION_HALT — direct trading is suspended under the
 *       halt, so escrow inflow is too;
 *   (c) /execute re-evaluates the policy INSIDE the pool lock — a halt
 *       declared mid-flight (flipped while the lock is being taken) binds,
 *       and the policy's queries provably run after the FOR UPDATE;
 *   (d) the INFLOW/OUTFLOW asymmetry: a withdrawal (and a dissolution)
 *       releases a member's own escrow even while the halt is up — the
 *       policy doubles are never consulted and the ungated outflow is
 *       AUDITED instead (co-own.syndicate.outflow.refunded);
 *   plus: opening a pool is gated too (a KYC-unverified creator cannot
 *       solicit commitments), and the denial is audited on the gated paths.
 *
 * Fixture note: the escrow fixture stages ZERO settled units on the
 * outflow tests — a refund of un-settled (pending) commitment needs no
 * wallet leg, so the tests pin the route's gating/audit behaviour without
 * standing up the whole wallet ledger. The execute tests stage real
 * settled escrow (12,500 units per £10 at the 1250 units/£ quote) because
 * the affordability scan must find an affordable fill before the policy
 * check runs.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

const { registerCoOwnSyndicateRoutes } = await import('../routes/coOwnSyndicates.js');

// ── Policy doubles ──────────────────────────────────────────────────────

interface PolicyDoubles {
  halted: boolean;
  eligibilityDenied: { code: string; message: string } | null;
  calls: { halt: number; eligibility: number; capability: number };
}

function permissiveDoubles(): PolicyDoubles {
  return {
    halted: false,
    eligibilityDenied: null,
    calls: { halt: 0, eligibility: 0, capability: 0 },
  };
}

function policyDeps(doubles: PolicyDoubles) {
  return {
    getHaltState: async () => {
      doubles.calls.halt += 1;
      return doubles.halted
        ? { halted: true, reason: 'test_reconciliation' }
        : { halted: false };
    },
    evaluateMarketEligibility: async () => {
      doubles.calls.eligibility += 1;
      if (doubles.eligibilityDenied) {
        return { allowed: false, ...doubles.eligibilityDenied };
      }
      return { allowed: true, code: 'ELIGIBLE', message: 'eligible' };
    },
    evaluateWalletCapability: async () => {
      doubles.calls.capability += 1;
      return { allowed: true, code: 'CAPABLE' };
    },
  };
}

interface AuditCall {
  eventType: string;
  subjectUserId?: string | null;
  payload?: Record<string, unknown>;
}

// ── Fake DB ─────────────────────────────────────────────────────────────

const SYNDICATE_ID = 'syn_1';
const ASSET_ID = 'asset_1';
const ORGANIZER_ID = 'user_1';
const JOINED_AT = '2026-12-18T00:00:00.000Z';

interface MemberFixture {
  id: string;
  userId: string;
  role: 'organizer' | 'member';
  contributionGbp: string;
}

interface FakeDbConfig {
  members: MemberFixture[];
  /** Settled escrow units per member — the execute fixtures stage real
   *  escrow; the outflow fixtures stage none (pending commitment). */
  escrowUnits: string;
  escrowGbp: string;
  /** Flipped by the syndicate-lock handler to simulate a halt declared
   *  mid-flight — the acceptance test for "re-evaluates inside the lock". */
  onSyndicateLock?: () => void;
}

interface FakeDbState {
  statements: string[];
  contributionInserts: unknown[][];
  withdrawalInserts: unknown[][];
}

function openSyndicateRow(overrides: Record<string, unknown> = {}) {
  return {
    id: SYNDICATE_ID,
    name: 'Vintage Denim Pool',
    creator_user_id: ORGANIZER_ID,
    asset_id: ASSET_ID,
    member_cap: 10,
    units_target: 2,
    min_contribution_gbp: '5.0000',
    max_contribution_gbp: '500.0000',
    terms_note: null,
    status: 'open',
    created_at: JOINED_AT,
    funding_deadline: '2027-01-01T00:00:00.000Z',
    funded_at: null,
    execution_deadline: null,
    funded_price_gbp: null,
    organizer_username: 'user_1',
    unit_price_gbp: '5.00',
    asset_is_open: true,
    asset_listing_tier: 'listed',
    asset_available_units: 100,
    ...overrides,
  };
}

function createFakeDb(state: FakeDbState, config: FakeDbConfig) {
  const client = {
    async query(sql: string, params: unknown[] = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      state.statements.push(norm);

      // loadSyndicateRow — also the FOR UPDATE lock acquisition. The
      // onSyndicateLock hook simulates a concurrent state change (a halt
      // declared mid-flight) landing exactly while the lock is taken.
      if (norm.includes('FROM coown_syndicates s') && norm.includes('WHERE s.id = $1')) {
        config.onSyndicateLock?.();
        return { rows: [openSyndicateRow()], rowCount: 1 };
      }

      // Idempotency replay lookups (contributions / withdrawals).
      if (norm.includes('FROM coown_syndicate_contributions') && norm.includes('idempotency_key')) {
        return { rows: [], rowCount: 0 };
      }
      if (norm.includes('FROM coown_syndicate_withdrawals') && norm.includes('idempotency_key')) {
        return { rows: [], rowCount: 0 };
      }

      // loadMembers.
      if (norm.includes('FROM coown_syndicate_members m')) {
        return {
          rows: config.members.map((m) => ({
            syndicate_id: SYNDICATE_ID,
            id: m.id,
            user_id: m.userId,
            role: m.role,
            joined_at: JOINED_AT,
            username: m.userId,
            display_name: null,
            avatar: null,
            contribution_gbp: m.contributionGbp,
          })),
          rowCount: config.members.length,
        };
      }

      // The execute route's asset lock (primary allocation FOR UPDATE).
      if (norm.includes('FROM coOwn_assets') && norm.includes('FOR UPDATE')) {
        return {
          rows: [{
            id: ASSET_ID,
            issuer_id: 'issuer_1',
            unit_price_gbp: '5.00',
            available_units: 100,
            is_open: true,
          }],
          rowCount: 1,
        };
      }

      if (norm.includes('INSERT INTO coown_syndicate_contributions')) {
        state.contributionInserts.push(params);
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('INSERT INTO coown_syndicate_withdrawals')) {
        state.withdrawalInserts.push(params);
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('INSERT INTO coown_syndicate_executions')) {
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('INSERT INTO coown_syndicate_members')) {
        return { rows: [], rowCount: 1 };
      }
      if (norm.includes('INSERT INTO domain_outbox')) {
        return { rows: [{ id: 'evt_test' }], rowCount: 1 };
      }
      if (norm.startsWith('UPDATE coown_syndicates') && norm.includes("SET status = 'dissolved'")) {
        return { rows: [{ id: SYNDICATE_ID }], rowCount: 1 };
      }
      if (norm.startsWith('UPDATE coown_syndicate')) {
        return { rows: [], rowCount: 1 };
      }
      if (norm.startsWith('DELETE FROM coown_syndicate_members')) {
        return { rows: [], rowCount: 1 };
      }

      // loadMemberEscrowState.
      if (norm.includes('settled_1ze_units') && norm.includes('coown_syndicate_contributions')) {
        return {
          rows: [{
            contributed_units: config.escrowUnits,
            withdrawn_units: '0',
            contributed_gbp: config.escrowGbp,
            withdrawn_gbp: '0',
          }],
          rowCount: 1,
        };
      }
      // loadMemberEscrowSegmentSplit — refunds split across segments; only
      // reached on money legs that a zero-escrow outflow never takes.
      if (norm.includes('oneze_balance_origin_events')) {
        return { rows: [], rowCount: 0 };
      }
      if (norm.includes('FROM coown_syndicate_executions e')) {
        return { rows: [], rowCount: 0 };
      }

      // The policy's exit check (evaluateCoOwnTradingPolicy gate 2).
      if (norm.includes('FROM coown_corporate_actions')) {
        return { rows: [], rowCount: 0 };
      }

      // ── Pricing engine tables (the execute route's settlement quote) ──
      if (norm.includes('FROM oneze_anchor_config')) {
        return {
          rows: [{
            anchor_currency: 'USD',
            anchor_value: '1',
            notes: null,
            metadata: {},
            updated_at: '2026-01-01T00:00:00.000Z',
          }],
          rowCount: 1,
        };
      }
      if (norm.includes('FROM oneze_country_pricing_profiles')) {
        const profile = {
          country_code: 'GB',
          currency: 'GBP',
          fx_fee_bps: 150,
          load_fee_bps: 200,
          withdraw_fee_bps: 200,
          withdrawal_lock_hours: 168,
          daily_redeem_limit_ize: '500',
          weekly_redeem_limit_ize: '2000',
          is_active: true,
          metadata: {},
          updated_at: '2026-01-01T00:00:00.000Z',
        };
        const key = String(params[0]).toUpperCase();
        const match =
          (norm.includes('WHERE currency = $1') && key === 'GBP') ||
          (norm.includes('WHERE country_code = $1') && key === 'GB');
        return { rows: match ? [profile] : [], rowCount: match ? 1 : 0 };
      }
      if (norm.includes('FROM oneze_internal_fx_rates')) {
        const base = String(params[0]).toUpperCase();
        const quote = String(params[1]).toUpperCase();
        // USD→GBP = 0.8; GBP→USD = 1.25 (the DRIP suite's fixtures) —
        // 1250 1ZE-units per £1.
        const direct = base === 'USD' && quote === 'GBP';
        const inverse = base === 'GBP' && quote === 'USD';
        return {
          rows: direct || inverse ? [{ rate: direct ? '0.8' : '1.25', source: 'test' }] : [],
          rowCount: direct || inverse ? 1 : 0,
        };
      }

      return { rows: [], rowCount: 0 };
    },
    release() {},
  };

  const db = {
    connect: async () => client,
    async query(sql: string) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      state.statements.push(norm);
      // Create-route pre-transaction reads.
      if (norm.includes('FROM coOwn_assets')) {
        return { rows: [{ id: ASSET_ID, total_units: 100 }], rowCount: 1 };
      }
      if (norm.includes('FROM users')) {
        return { rows: [{ username: 'user_1' }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  return { db, client };
}

// An empty pool — a contribution test's stage: the viewer joins as a
// non-member, the pool is unfunded (target 2 × £5 = £10, pooled £0).
const EMPTY_POOL: FakeDbConfig = {
  members: [],
  escrowUnits: '0',
  escrowGbp: '0',
};

// A funded pool for /execute: organizer + member, £10 each (pooled £20 ≥
// £10 target), each with £10 of SETTLED escrow = 12,500 units at the
// 1250 units/£ quote — the affordability scan finds a 2-unit fill.
const FUNDED_POOL: FakeDbConfig = {
  members: [
    { id: 'synm_1', userId: ORGANIZER_ID, role: 'organizer', contributionGbp: '10.0000' },
    { id: 'synm_2', userId: 'user_2', role: 'member', contributionGbp: '10.0000' },
  ],
  escrowUnits: '12500',
  escrowGbp: '10.0000',
};

// An unfunded pool with the viewer's own PENDING commitment — the
// outflow tests' stage: withdrawal/dissolution release it with no wallet
// leg (zero settled escrow), so the suite pins gating/audit behaviour
// without standing up the wallet ledger.
const PENDING_POOL: FakeDbConfig = {
  members: [
    { id: 'synm_1', userId: ORGANIZER_ID, role: 'organizer', contributionGbp: '5.0000' },
  ],
  escrowUnits: '0',
  escrowGbp: '0',
};

// ── Harness ─────────────────────────────────────────────────────────────

function setup(options: {
  doubles: PolicyDoubles;
  pool?: FakeDbConfig;
  onSyndicateLock?: () => void;
  audits?: AuditCall[];
}) {
  const pool = options.pool ?? EMPTY_POOL;
  const state: FakeDbState = {
    statements: [],
    contributionInserts: [],
    withdrawalInserts: [],
  };
  const { db } = createFakeDb(state, { ...pool, onSyndicateLock: options.onSyndicateLock });

  let idCounter = 0;
  const app: FastifyInstance = Fastify();
  registerCoOwnSyndicateRoutes({
    app,
    db: db as never,
    resolveAuthenticatedUserId: () => ORGANIZER_ID,
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code, statusCode: 409 }),
    getApiError: (error: unknown) => {
      if (error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string') {
        return error as never;
      }
      return null;
    },
    createRuntimeId: (prefix: string) => `${prefix}_test${(idCounter += 1)}`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
    tradingPolicy: policyDeps(options.doubles),
    appendComplianceAuditSafe: options.audits
      ? async (_request, input) => { options.audits!.push(input as AuditCall); }
      : undefined,
  });

  return { app, state };
}

const CONTRIBUTION = { amountGbp: 10, idempotencyKey: 'contrib-key-1' };

// ── (a) Contribution denied by market eligibility ───────────────────────

test('(a) a KYC-unverified member gets the order path’s own denial — 403 KYC_REQUIRED, no commitment, no debit', async () => {
  const doubles = permissiveDoubles();
  doubles.eligibilityDenied = {
    code: 'KYC_REQUIRED',
    message: 'Complete identity verification before trading.',
  };
  const audits: AuditCall[] = [];
  const { app, state } = setup({ doubles, audits });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/contributions`,
    payload: CONTRIBUTION,
  });

  // Same code, same shape, same status the order path returns.
  assert.equal(response.statusCode, 403);
  const body = response.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, 'KYC_REQUIRED');
  assert.equal(body.error, 'Complete identity verification before trading.');

  // No commitment row and no wallet leg — the denial precedes the money.
  assert.equal(state.contributionInserts.length, 0);
  assert.equal(
    state.statements.some((s) => s.includes('wallet_ledger')),
    false,
    'a denied contribution must not touch the wallet ledger',
  );

  // The denial is audited on the eligibility event the order path uses,
  // scoped to the syndicate money path.
  const blocked = audits.filter((a) => a.eventType === 'co-own.syndicate.blocked.eligibility');
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0].payload?.code, 'KYC_REQUIRED');
  assert.equal(blocked[0].payload?.path, 'contribution');
  assert.equal(blocked[0].payload?.syndicateId, SYNDICATE_ID);

  await app.close();
});

// ── (b) Contribution during the reconciliation halt ─────────────────────

test('(b) a contribution during oneze:mint_burn_halted returns 423 — trading suspended, escrow inflow suspended', async () => {
  const doubles = permissiveDoubles();
  doubles.halted = true;
  const { app, state } = setup({ doubles });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/contributions`,
    payload: CONTRIBUTION,
  });

  assert.equal(response.statusCode, 423);
  const body = response.json();
  assert.equal(body.ok, false);
  assert.equal(body.code, 'CO_OWN_RECONCILIATION_HALT');
  assert.equal(state.contributionInserts.length, 0);

  await app.close();
});

// ── (c) Execute re-evaluates inside the pool lock ───────────────────────

test('(c1) a halt declared mid-flight binds the pooled buy — 423 from inside the lock', async () => {
  const doubles = permissiveDoubles();
  // The halt flips exactly while the syndicate row lock is being taken —
  // a reconciliation declared after the request started but before the
  // settlement commits.
  const { app } = setup({
    doubles,
    pool: FUNDED_POOL,
    onSyndicateLock: () => { doubles.halted = true; },
  });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/execute`,
  });

  assert.equal(response.statusCode, 423);
  assert.equal(response.json().code, 'CO_OWN_RECONCILIATION_HALT');
  assert.ok(doubles.calls.halt >= 1, 'the policy must run inside the lock');

  await app.close();
});

test('(c2) the policy’s queries provably run AFTER the pool lock — exit check follows FOR UPDATE', async () => {
  const doubles = permissiveDoubles();
  doubles.eligibilityDenied = {
    code: 'SANCTIONS_BLOCKED',
    message: 'Account is blocked after sanctions screening.',
  };
  const { app, state } = setup({ doubles, pool: FUNDED_POOL });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/execute`,
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, 'SANCTIONS_BLOCKED');

  const lockIdx = state.statements.findIndex(
    (s) => s.includes('FROM coown_syndicates s') && s.includes('FOR UPDATE OF s'),
  );
  const exitIdx = state.statements.findIndex((s) => s.includes('FROM coown_corporate_actions'));
  assert.ok(lockIdx >= 0, 'the pool lock must be acquired');
  assert.ok(exitIdx > lockIdx, 'the policy (exit check) runs after the lock is held');

  await app.close();
});

// ── (d) The inflow/outflow asymmetry ────────────────────────────────────

test('(d1) a withdrawal is NOT eligibility-gated — it releases the member’s commitment even while the halt is up, and is audited', async () => {
  const doubles = permissiveDoubles();
  doubles.halted = true; // the strongest form: outflow survives the halt
  const audits: AuditCall[] = [];
  const { app, state } = setup({ doubles, pool: PENDING_POOL, audits });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/withdrawals`,
    payload: { amountGbp: 5, idempotencyKey: 'withdraw-key-1' },
  });

  // Not blocked — the withdrawal commits (the staged commitment is
  // pending, so the release needs no wallet leg; what matters is that the
  // route committed rather than answering a policy denial).
  assert.equal(response.statusCode, 201);
  assert.equal(response.json().ok, true);
  assert.equal(state.withdrawalInserts.length, 1);

  // The policy was never consulted on this path — the asymmetry, locked.
  assert.equal(doubles.calls.halt, 0, 'withdrawals must not evaluate the trading policy');
  assert.equal(doubles.calls.eligibility, 0);
  assert.equal(doubles.calls.capability, 0);

  // …and the ungated outflow is audited instead.
  const outflow = audits.filter((a) => a.eventType === 'co-own.syndicate.outflow.refunded');
  assert.equal(outflow.length, 1);
  assert.equal(outflow[0].payload?.reason, 'withdrawal');
  assert.equal(outflow[0].payload?.policyGated, false);
  assert.equal(outflow[0].subjectUserId, ORGANIZER_ID);

  await app.close();
});

test('(d2) a dissolution is NOT eligibility-gated either — refunds survive the halt and are audited', async () => {
  const doubles = permissiveDoubles();
  doubles.halted = true;
  const audits: AuditCall[] = [];
  const { app, state } = setup({ doubles, pool: PENDING_POOL, audits });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/dissolve`,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ok, true);
  assert.equal(doubles.calls.halt, 0);
  assert.equal(doubles.calls.eligibility, 0);
  assert.equal(doubles.calls.capability, 0);

  const outflow = audits.filter((a) => a.eventType === 'co-own.syndicate.outflow.refunded');
  assert.equal(outflow.length, 1);
  assert.equal(outflow[0].payload?.reason, 'dissolution');
  assert.ok(state.statements.some((s) => s.includes("SET status = 'dissolved'")));

  await app.close();
});

// ── Opening a pool is gated too ─────────────────────────────────────────

test('a KYC-unverified creator cannot open a pool — 403 KYC_REQUIRED, no pool rows', async () => {
  const doubles = permissiveDoubles();
  doubles.eligibilityDenied = {
    code: 'KYC_REQUIRED',
    message: 'Complete identity verification before trading.',
  };
  const { app, state } = setup({ doubles });

  const response = await app.inject({
    method: 'POST',
    url: '/co-own/syndicates',
    payload: {
      name: 'Vintage Denim Pool',
      assetId: ASSET_ID,
      memberCap: 10,
      unitsTarget: 2,
      minContributionGbp: 5,
      maxContributionGbp: 500,
    },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, 'KYC_REQUIRED');
  assert.equal(
    state.statements.some((s) => s.includes('INSERT INTO coown_syndicates')),
    false,
    'a denied creation must not insert pool rows',
  );

  await app.close();
});

test('a jurisdiction-blocked member is denied the same way — the gate is the policy, not one code', async () => {
  const doubles = permissiveDoubles();
  doubles.eligibilityDenied = {
    code: 'JURISDICTION_BLOCKED',
    message: 'Trading is currently unavailable in your jurisdiction.',
  };
  const { app } = setup({ doubles });

  const response = await app.inject({
    method: 'POST',
    url: `/co-own/syndicates/${SYNDICATE_ID}/contributions`,
    payload: CONTRIBUTION,
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().code, 'JURISDICTION_BLOCKED');

  await app.close();
});