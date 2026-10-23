import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { registerCoOwnRoutes } from '../routes/coOwn.js';
import {
  appraisalAgeDays,
  isAppraisalValuedAtUsable,
  resolveAuthenticityProjection,
  resolveClaimProvenance,
} from '../lib/coOwnClaimProvenance.js';

/**
 * R8 / T5 — co-own trust-claim provenance contracts.
 *
 * - refresh-appraisal must take the real valuation date + evidence ref and
 *   can no longer stamp NOW() to rejuvenate a historical valuation;
 * - every issuer filing is issuer_reported; only the admin review path can
 *   mark a claim independently_verified, and never by the issuer itself;
 * - the public dossier projects the provenance tier honestly and never
 *   badges an unreviewed claim as verified.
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

function register(handlersDb: Pool, halted = false) {
  const { app, handlers } = createRouteHarness();
  registerCoOwnRoutes({
    app,
    db: handlersDb,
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
    getOnezeMintBurnHaltState: async () => ({ halted }),
    ledgerTablesAvailable: async () => false,
    ensureLedgerAccount: async () => 1,
    appendLedgerEntry: async () => {},
  });
  return handlers;
}

type CapturedCall = { sql: string; params: unknown[] | undefined };

/** Recording db/client double: each call is matched by SQL prefix/fragment. */
function buildRecordingDb(matchers: Array<{ match: RegExp; rows: Record<string, unknown>[] }>) {
  const calls: CapturedCall[] = [];
  const run = async (sql: string, params?: unknown[]) => {
    const normalized = sql.replace(/\s+/g, ' ').trim();
    calls.push({ sql: normalized, params });
    for (const m of matchers) {
      if (m.match.test(normalized)) {
        return { rows: m.rows, rowCount: m.rows.length };
      }
    }
    // Unmatched write statements model pg's "the row existed" default — the
    // scenarios above all SELECT the asset row first. SELECTs stay empty.
    if (normalized.startsWith('UPDATE') || normalized.startsWith('INSERT')) {
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  };
  const client = {
    query: run,
    release() {},
  } as unknown as PoolClient;
  const db = {
    query: run,
    async connect() {
      return client;
    },
  } as unknown as Pool;
  return { db, calls };
}

// ── lib: provenance helpers ──

test('catalogue sorting applies before the page boundary and preserves escaped search parameters', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db);
  const handler = handlers.get('GET /co-own/assets')!;
  const response = await handler({ query: { sort: 'movers', limit: 20, search: '50%_watch',
    cursor: Buffer.from('20').toString('base64') } }, createReply());
  const query = calls.find(call => call.sql.includes('FROM coOwn_assets sa'))!;
  assert.ok(query.sql.includes('ORDER BY ABS(sa.market_move_pct_24h) DESC NULLS LAST, sa.id DESC LIMIT'));
  assert.deepEqual(query.params, ['%50\\%\\_watch%', 21, 20]);
  assert.deepEqual(response.items, []);
  assert.equal(response.nextCursor, null);
});

test('catalogue rejects unrecognised ordering before querying the database', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db);
  await assert.rejects(() => handlers.get('GET /co-own/assets')!({ query: { sort: 'untrusted SQL' } }, createReply()));
  assert.equal(calls.length, 0);
});

test('catalogue lifecycle filters precede pagination and exclude exits from trading', async () => {
  for (const segment of ['offerings', 'trading']) {
    const { db, calls } = buildRecordingDb([]);
    const handlers = register(db);
    await handlers.get('GET /co-own/assets')!({ query: { segment, limit: 20 } }, createReply());
    const query = calls.find(call => call.sql.includes('FROM coOwn_assets sa'))!;
    const where = query.sql.slice(query.sql.lastIndexOf('WHERE sa.listing_tier'));
    assert.ok(where.includes(segment === 'offerings' ? 'sa.available_units > 0' : 'sa.available_units = 0'));
    assert.ok(where.includes('sa.is_open = TRUE'));
    if (segment === 'trading') assert.ok(where.includes('AND NOT EXISTS'));
    assert.ok(where.indexOf('sa.available_units') < where.indexOf('ORDER BY'));
    assert.deepEqual(query.params, [21, 0]);
  }
});

test('trading catalogue fails closed during reconciliation and rejects unknown segments', async () => {
  const { db, calls } = buildRecordingDb([]);
  const handlers = register(db, true);
  await handlers.get('GET /co-own/assets')!({ query: { segment: 'trading' } }, createReply());
  const query = calls.find(call => call.sql.includes('FROM coOwn_assets sa'))!;
  assert.ok(query.sql.includes("WHERE sa.listing_tier IN ('listed', 'badged') AND FALSE ORDER BY"));
  calls.length = 0;
  await assert.rejects(() => handlers.get('GET /co-own/assets')!({ query: { segment: 'unknown' } }, createReply()));
  assert.equal(calls.length, 0);
});

test('resolveClaimProvenance returns null when there is no claim at all', () => {
  assert.equal(resolveClaimProvenance('issuer_reported', false), null);
  assert.equal(resolveClaimProvenance('independently_verified', false), null);
  assert.equal(resolveClaimProvenance(null, false), null);
});

test('resolveClaimProvenance: unreviewed and legacy claims are issuer-reported', () => {
  assert.equal(resolveClaimProvenance(null, true), 'issuer_reported');
  assert.equal(resolveClaimProvenance('issuer_reported', true), 'issuer_reported');
  assert.equal(resolveClaimProvenance('independently_verified', true), 'independently_verified');
});

test('resolveAuthenticityProjection never badges an unattributed verification', () => {
  assert.equal(resolveAuthenticityProjection('verified', null), 'pending');
  assert.equal(resolveAuthenticityProjection('verified', '2026-01-01T00:00:00.000Z'), 'verified');
  assert.equal(resolveAuthenticityProjection('pending', null), 'pending');
  assert.equal(resolveAuthenticityProjection('unverified', null), 'unverified');
  assert.equal(resolveAuthenticityProjection(null, null), null);
});

test('appraisalAgeDays derives freshness from the actual valuation date', () => {
  const now = Date.parse('2026-10-16T00:00:00.000Z');
  assert.equal(appraisalAgeDays('2026-10-01T00:00:00.000Z', now), 15);
  assert.equal(appraisalAgeDays(null, now), null);
  assert.equal(appraisalAgeDays('not-a-date', now), null);
  // A future valuation date clamps to 0, never negative.
  assert.equal(appraisalAgeDays('2027-01-01T00:00:00.000Z', now), 0);
});

test('isAppraisalValuedAtUsable rejects future and unparseable dates', () => {
  const now = Date.parse('2026-10-16T00:00:00.000Z');
  assert.equal(isAppraisalValuedAtUsable('2026-10-01T00:00:00.000Z', now), true);
  assert.equal(isAppraisalValuedAtUsable('2026-10-16T00:00:00.000Z', now), true);
  assert.equal(isAppraisalValuedAtUsable('2026-10-17T00:00:00.000Z', now), false);
  assert.equal(isAppraisalValuedAtUsable('yesterday', now), false);
});

// ── POST /co-own/assets/:assetId/trust/refresh-appraisal ──

function refreshRequest(authUser: unknown, body: unknown) {
  return {
    authUser,
    params: { assetId: 'asset_1' },
    body,
    log: { error() {} },
  };
}

const VALID_REFRESH_BODY = {
  appraisalValueGbp: 12500,
  appraisalValuer: 'Hampstead Valuations Ltd',
  appraisalValuedAt: '2026-09-01T00:00:00.000Z',
  appraisalEvidenceRef: 'val-report-HV-2026-0917',
};

test('refresh-appraisal 400s without the actual valuation date', async () => {
  const { db } = buildRecordingDb([]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/refresh-appraisal');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    refreshRequest({ userId: 'issuer_1', role: 'seller' }, {
      appraisalValueGbp: 12500,
      appraisalValuer: 'Hampstead Valuations Ltd',
      appraisalEvidenceRef: 'doc-1',
    }),
    reply,
  );
  assert.equal(reply.statusCode, 400);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'APPRAISAL_DATE_REQUIRED');
});

test('refresh-appraisal 400s on a future valuation date', async () => {
  const { db } = buildRecordingDb([]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/refresh-appraisal');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    refreshRequest({ userId: 'issuer_1', role: 'seller' }, {
      ...VALID_REFRESH_BODY,
      appraisalValuedAt: '2999-01-01T00:00:00.000Z',
    }),
    reply,
  );
  assert.equal(reply.statusCode, 400);
  assert.equal(result.code, 'APPRAISAL_DATE_INVALID');
});

test('refresh-appraisal 400s without an evidence reference', async () => {
  const { db } = buildRecordingDb([]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/refresh-appraisal');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    refreshRequest({ userId: 'issuer_1', role: 'seller' }, {
      appraisalValueGbp: 12500,
      appraisalValuer: 'Hampstead Valuations Ltd',
      appraisalValuedAt: '2026-09-01T00:00:00.000Z',
    }),
    reply,
  );
  assert.equal(reply.statusCode, 400);
  assert.equal(result.code, 'APPRAISAL_EVIDENCE_REQUIRED');
});

test('refresh-appraisal still 403s for a non-issuer', async () => {
  const { db } = buildRecordingDb([
    { match: /SELECT issuer_id FROM coOwn_assets/, rows: [{ issuer_id: 'issuer_1' }] },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/refresh-appraisal');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    refreshRequest({ userId: 'buyer_9', role: 'user' }, VALID_REFRESH_BODY),
    reply,
  );
  assert.equal(reply.statusCode, 403);
  assert.equal(result.ok, false);
});

test('refresh-appraisal stamps the filed valuation date — never NOW() — and files as issuer_reported', async () => {
  const { db, calls } = buildRecordingDb([
    { match: /SELECT issuer_id FROM coOwn_assets/, rows: [{ issuer_id: 'issuer_1' }] },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/refresh-appraisal');
  assert.ok(handler);

  const result = await handler(
    refreshRequest({ userId: 'issuer_1', role: 'seller' }, VALID_REFRESH_BODY),
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.provenance, 'issuer_reported');
  assert.equal(result.appraisalValuedAt, '2026-09-01T00:00:00.000Z');

  const update = calls.find((c) => c.sql.startsWith('UPDATE coOwn_assets'));
  assert.ok(update);
  // The valuation date is a bound parameter carrying the filed date — the
  // query must not stamp NOW() into appraisal_valued_at.
  assert.match(update.sql, /appraisal_valued_at = \$3/);
  assert.doesNotMatch(update.sql, /appraisal_valued_at = NOW\(\)/);
  assert.match(update.sql, /appraisal_evidence_ref = \$5/);
  assert.match(update.sql, /appraisal_provenance = \$6/);
  // A fresh issuer filing resets any prior verification.
  assert.match(update.sql, /appraisal_reviewed_by = NULL/);
  assert.match(update.sql, /appraisal_reviewed_at = NULL/);
  assert.deepEqual(update.params, [
    'asset_1',
    12500,
    '2026-09-01T00:00:00.000Z',
    'Hampstead Valuations Ltd',
    'val-report-HV-2026-0917',
    'issuer_reported',
  ]);

  const trustEvent = calls.find((c) => c.sql.includes('coown_asset_trust_events'));
  assert.ok(trustEvent);
  const trustPayload = JSON.parse(String(trustEvent.params?.[2]));
  assert.equal(trustPayload.provenance, 'issuer_reported');
  assert.equal(trustPayload.appraisalValuedAt, '2026-09-01T00:00:00.000Z');
  assert.equal(trustPayload.appraisalEvidenceRef, 'val-report-HV-2026-0917');

  const auditEvent = calls.find((c) => c.sql.includes('coown_market_audit_events'));
  assert.ok(auditEvent);
  const auditPayload = JSON.parse(String(auditEvent.params?.[1]));
  assert.equal(auditPayload.appraisalValuedAt, '2026-09-01T00:00:00.000Z');
  assert.equal(auditPayload.provenance, 'issuer_reported');
});

// ── POST /co-own/assets/:assetId/trust/review-claim ──

test('review-claim 403s for non-admins — an issuer cannot self-verify', async () => {
  const { db } = buildRecordingDb([]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/review-claim');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'issuer_1', role: 'seller' },
      params: { assetId: 'asset_1' },
      body: { claim: 'custody_insurance', verdict: 'verified' },
      log: { error() {} },
    },
    reply,
  );
  assert.equal(reply.statusCode, 403);
  assert.equal(result.code, 'REVIEWER_ONLY');
});

test('review-claim rejects a reviewer who is the asset issuer — independence is required', async () => {
  const { db } = buildRecordingDb([
    {
      match: /SELECT issuer_id, appraisal_value_gbp, custody_insured/,
      rows: [{ issuer_id: 'admin_1', appraisal_value_gbp: '12500', custody_insured: true }],
    },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/review-claim');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'admin_1', role: 'admin' },
      params: { assetId: 'asset_1' },
      body: { claim: 'appraisal', verdict: 'verified' },
      log: { error() {} },
    },
    reply,
  );
  assert.equal(reply.statusCode, 403);
  assert.equal(result.code, 'REVIEWER_NOT_INDEPENDENT');
});

test('review-claim 409s when there is no issuer-filed claim to review', async () => {
  const { db } = buildRecordingDb([
    {
      match: /SELECT issuer_id, appraisal_value_gbp, custody_insured/,
      rows: [{ issuer_id: 'issuer_1', appraisal_value_gbp: null, custody_insured: false }],
    },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/review-claim');
  assert.ok(handler);
  const reply = createReply();
  const result = await handler(
    {
      authUser: { userId: 'admin_1', role: 'admin' },
      params: { assetId: 'asset_1' },
      body: { claim: 'appraisal', verdict: 'verified' },
      log: { error() {} },
    },
    reply,
  );
  assert.equal(reply.statusCode, 409);
  assert.equal(result.code, 'CLAIM_ABSENT');
});

test('review-claim verified writes independently_verified + reviewer identity', async () => {
  const { db, calls } = buildRecordingDb([
    {
      match: /SELECT issuer_id, appraisal_value_gbp, custody_insured/,
      rows: [{ issuer_id: 'issuer_1', appraisal_value_gbp: '12500', custody_insured: true }],
    },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/review-claim');
  assert.ok(handler);

  const result = await handler(
    {
      authUser: { userId: 'admin_1', role: 'admin' },
      params: { assetId: 'asset_1' },
      body: { claim: 'appraisal', verdict: 'verified', notes: 'Report reviewed' },
      log: { error() {} },
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.provenance, 'independently_verified');

  const update = calls.find((c) => c.sql.startsWith('UPDATE coOwn_assets'));
  assert.ok(update);
  assert.match(update.sql, /appraisal_provenance = \$2/);
  assert.match(update.sql, /appraisal_reviewed_by = \$3/);
  assert.deepEqual(update.params, ['asset_1', 'independently_verified', 'admin_1']);

  const trustEvent = calls.find((c) => c.sql.includes('coown_asset_trust_events'));
  assert.ok(trustEvent);
  assert.match(trustEvent.sql, /'claim_reviewed'/);
  const trustPayload = JSON.parse(String(trustEvent.params?.[2]));
  assert.equal(trustPayload.claim, 'appraisal');
  assert.equal(trustPayload.verdict, 'verified');
  assert.equal(trustPayload.provenance, 'independently_verified');
  // Reviewer identity is the audit actor.
  assert.equal(trustEvent.params?.[1], 'admin_1');
});

test('review-claim rejected returns an insurance claim to issuer_reported', async () => {
  const { db, calls } = buildRecordingDb([
    {
      match: /SELECT issuer_id, appraisal_value_gbp, custody_insured/,
      rows: [{ issuer_id: 'issuer_1', appraisal_value_gbp: null, custody_insured: true }],
    },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets/:assetId/trust/review-claim');
  assert.ok(handler);

  const result = await handler(
    {
      authUser: { userId: 'admin_1', role: 'admin' },
      params: { assetId: 'asset_1' },
      body: { claim: 'custody_insurance', verdict: 'rejected' },
      log: { error() {} },
    },
    createReply(),
  );

  assert.equal(result.ok, true);
  assert.equal(result.provenance, 'issuer_reported');
  const update = calls.find((c) => c.sql.startsWith('UPDATE coOwn_assets'));
  assert.ok(update);
  assert.match(update.sql, /custody_insurance_provenance = \$2/);
  assert.deepEqual(update.params, ['asset_1', 'issuer_reported', 'admin_1']);
});

// ── POST /co-own/assets — issuance declarations are issuer-reported ──

const INSERT_RETURNING_ROW = {
  id: 's_test',
  listing_id: 'lst_1',
  issuer_id: 'issuer_1',
  title: 'Rolex Pool',
  image_url: null,
  total_units: 100,
  available_units: 100,
  unit_price_gbp: '25',
  unit_price_stable: '25',
  settlement_mode: 'ONEZE',
  issuer_jurisdiction: null,
  market_move_pct_24h: null,
  holders: 0,
  volume_24h_gbp: '0',
  is_open: true,
  created_at: '2026-10-16T00:00:00.000Z',
  updated_at: '2026-10-16T00:00:00.000Z',
};

test('issuance persists insurance + appraisal declarations as issuer_reported, never verified', async () => {
  const { db, calls } = buildRecordingDb([
    {
      match: /FROM coown_issuer_verification_profile/,
      rows: [{ verification_tier: 'seller' }],
    },
    {
      match: /FROM listings WHERE id = \$1 AND seller_id = \$2/,
      rows: [{ id: 'lst_1', title: 'Rolex', image_url: null, status: 'active' }],
    },
    { match: /INSERT INTO coOwn_assets/, rows: [INSERT_RETURNING_ROW] },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets');
  assert.ok(handler);

  const reply = createReply();
  const result = await handler(
    {
      params: {},
      body: {
        listingId: 'lst_1',
        issuerId: 'issuer_1',
        totalUnits: 20,
        unitPriceGbp: 25,
        unitPriceStable: 25,
        settlementMode: 'ONEZE',
        legalVehicleType: 'none',
        custodyInsured: true,
        custodyInsurer: 'Lloyd Syndicate 42',
        appraisalValueGbp: 12500,
        appraisalValuedAt: '2026-08-01T00:00:00.000Z',
        appraisalValuer: 'Hampstead Valuations Ltd',
        appraisalEvidenceRef: 'val-report-HV-2026-0711',
      },
      log: { error() {} },
    },
    reply,
  );

  assert.equal(reply.statusCode, 201);
  assert.equal(result.ok, true);

  const insert = calls.find((c) => c.sql.startsWith('INSERT INTO coOwn_assets'));
  assert.ok(insert);
  assert.match(insert.sql, /appraisal_evidence_ref/);
  assert.match(insert.sql, /appraisal_provenance/);
  assert.match(insert.sql, /custody_insurance_provenance/);
  const params = insert.params ?? [];
  // $29 evidence ref, $30 appraisal provenance, $31 insurance provenance.
  assert.equal(params[28], 'val-report-HV-2026-0711');
  assert.equal(params[29], 'issuer_reported');
  assert.equal(params[30], 'issuer_reported');
});

test('issuance leaves provenance null when the issuer filed no claim', async () => {
  const { db, calls } = buildRecordingDb([
    {
      match: /FROM coown_issuer_verification_profile/,
      rows: [{ verification_tier: 'seller' }],
    },
    {
      match: /FROM listings WHERE id = \$1 AND seller_id = \$2/,
      rows: [{ id: 'lst_1', title: 'Rolex', image_url: null, status: 'active' }],
    },
    { match: /INSERT INTO coOwn_assets/, rows: [INSERT_RETURNING_ROW] },
  ]);
  const handlers = register(db);
  const handler = handlers.get('POST /co-own/assets');
  assert.ok(handler);

  const reply = createReply();
  const result = await handler(
    {
      params: {},
      body: {
        listingId: 'lst_1',
        issuerId: 'issuer_1',
        totalUnits: 20,
        unitPriceGbp: 25,
        unitPriceStable: 25,
        settlementMode: 'ONEZE',
        legalVehicleType: 'none',
      },
      log: { error() {} },
    },
    reply,
  );

  assert.equal(reply.statusCode, 201);
  assert.equal(result.ok, true);
  const insert = calls.find((c) => c.sql.startsWith('INSERT INTO coOwn_assets'));
  assert.ok(insert);
  const params = insert.params ?? [];
  assert.equal(params[28], null);
  assert.equal(params[29], null);
  assert.equal(params[30], null);
});

// ── GET /co-own/assets/:assetId — public dossier provenance projection ──

const DOSSIER_ROW = {
  id: 'asset_1',
  listing_id: 'lst_1',
  issuer_id: 'issuer_1',
  title: 'Rolex Pool',
  image_url: null,
  total_units: 100,
  available_units: 40,
  unit_price_gbp: '25',
  unit_price_stable: '25',
  settlement_mode: 'ONEZE',
  issuer_jurisdiction: null,
  market_move_pct_24h: null,
  holders: 3,
  volume_24h_gbp: '0',
  is_open: true,
  created_at: '2026-06-01T00:00:00.000Z',
  updated_at: '2026-10-01T00:00:00.000Z',
  issuer_username: null,
  issuer_display_name: null,
  issuer_avatar: null,
  issuer_location: null,
  issuer_verification_tier: null,
  issuer_verification_tier_set_at: null,
  issuer_seller_standards_met: null,
  legal_vehicle_type: 'none',
  legal_vehicle_name: null,
  legal_vehicle_jurisdiction: null,
  custodian_name: null,
  custodian_location: null,
  custody_insured: true,
  custody_insurer: 'Lloyd Syndicate 42',
  custody_policy_ref: 'POL-42',
  custody_coverage_gbp: '20000',
  authenticity_status: 'unverified',
  authenticity_method: null,
  authenticity_verified_at: null,
  provenance: null,
  condition_grade: null,
  appraisal_value_gbp: '12500',
  appraisal_valued_at: '2026-09-01T00:00:00.000Z',
  appraisal_valuer: 'Hampstead Valuations Ltd',
  appraisal_evidence_ref: 'val-report-HV-2026-0917',
  appraisal_provenance: 'issuer_reported',
  appraisal_reviewed_by: null,
  appraisal_reviewed_at: null,
  custody_insurance_provenance: 'issuer_reported',
  custody_insurance_reviewed_by: null,
  custody_insurance_reviewed_at: null,
  buyer_protection: false,
  buyer_protection_terms_url: null,
  listing_tier: 'listed',
  escrow_partner: null,
  escrow_terms_url: null,
  settlement_eta_hours: null,
  safeguarded: false,
  safeguarding_partner: null,
  safeguarding_evidence_url: null,
  safeguarding_terms_url: null,
  recourse_agreement_signed: false,
  recourse_status: null,
  total_traded_value_gbp: '0',
  active_verification_demands: 0,
  lockup_end_date: null,
  lockup_months: null,
  management_fee_pct: null,
  performance_fee_pct: null,
  platform_fee_pct: null,
  sourcing_fee_gbp: null,
};

function dossierDb(row: Record<string, unknown>) {
  return buildRecordingDb([
    { match: /FROM coOwn_assets sa/, rows: [row] },
  ]);
}

test('dossier exposes issuer-declared claims as issuer_reported, never as verified badges', async () => {
  const { db } = dossierDb(DOSSIER_ROW);
  const handlers = register(db);
  const handler = handlers.get('GET /co-own/assets/:assetId');
  assert.ok(handler);

  const result = await handler(
    { params: { assetId: 'asset_1' }, log: { error() {} } },
    createReply(),
  );

  assert.equal(result.ok, true);
  const item = result.item;
  assert.equal(item.custodyInsured, true);
  assert.equal(item.custodyInsuranceProvenance, 'issuer_reported');
  assert.equal(item.custodyInsuranceReviewedBy, null);
  assert.equal(item.appraisalProvenance, 'issuer_reported');
  assert.equal(item.appraisalEvidenceRef, 'val-report-HV-2026-0917');
  assert.equal(item.appraisalValuedAt, '2026-09-01T00:00:00.000Z');
  assert.ok(item.appraisalStaleDays != null && item.appraisalStaleDays >= 0);
  assert.equal(item.authenticityStatus, 'unverified');
});

test('dossier projects an independently verified claim with reviewer identity', async () => {
  const { db } = dossierDb({
    ...DOSSIER_ROW,
    appraisal_provenance: 'independently_verified',
    appraisal_reviewed_by: 'admin_1',
    appraisal_reviewed_at: '2026-10-10T00:00:00.000Z',
    custody_insurance_provenance: 'independently_verified',
    custody_insurance_reviewed_by: 'admin_1',
    custody_insurance_reviewed_at: '2026-10-10T00:00:00.000Z',
  });
  const handlers = register(db);
  const handler = handlers.get('GET /co-own/assets/:assetId');
  assert.ok(handler);

  const result = await handler(
    { params: { assetId: 'asset_1' }, log: { error() {} } },
    createReply(),
  );

  const item = result.item;
  assert.equal(item.appraisalProvenance, 'independently_verified');
  assert.equal(item.appraisalReviewedBy, 'admin_1');
  assert.equal(item.appraisalReviewedAt, '2026-10-10T00:00:00.000Z');
  assert.equal(item.custodyInsuranceProvenance, 'independently_verified');
  assert.equal(item.custodyInsuranceReviewedBy, 'admin_1');
});

test('dossier projects null provenance for absent claims and downgrades unattributed verified', async () => {
  const { db } = dossierDb({
    ...DOSSIER_ROW,
    appraisal_value_gbp: null,
    appraisal_provenance: null,
    appraisal_valued_at: null,
    custody_insured: false,
    custody_insurance_provenance: null,
    // A stored 'verified' without verified_at must not badge as verified.
    authenticity_status: 'verified',
    authenticity_verified_at: null,
  });
  const handlers = register(db);
  const handler = handlers.get('GET /co-own/assets/:assetId');
  assert.ok(handler);

  const result = await handler(
    { params: { assetId: 'asset_1' }, log: { error() {} } },
    createReply(),
  );

  const item = result.item;
  assert.equal(item.appraisalProvenance, null);
  assert.equal(item.custodyInsuranceProvenance, null);
  assert.equal(item.authenticityStatus, 'pending');
});
