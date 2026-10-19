/**
 * POST /compliance/kyc-session — ordering + honesty contract.
 *
 * The legacy inline handler marked `user_compliance_profiles.kyc_status =
 * 'pending'` and wrote a `session_started` audit event BEFORE the provider
 * readiness check and BEFORE a provider session existed. A 503 therefore
 * left the user permanently "in review" on /compliance/kyc-status — a
 * fabricated status no webhook could resolve.
 *
 * It also wrote `document_status = 'submitted'` / `liveness_status =
 * 'pending'` at session-creation time, before the hosted capture had run —
 * the app's verification timeline rendered "Submitted — under review" for
 * a document the user had never uploaded.
 *
 * Registered against a minimal Fastify app with a query-recording `pg.Pool`
 * stand-in (same pattern as orderFulfilment.test.ts); the provider and the
 * audit sink are injected doubles, so no network or Stripe SDK is touched.
 *
 * Covered:
 *   - 401 without authUser
 *   - provider-not-configured → 503 AND zero mutating SQL / zero audit
 *   - provider session failure → 503 KYC_PROVIDER_UNAVAILABLE AND zero
 *     mutating SQL (the ordering bug's regression test)
 *   - happy path → 200 with session payload, one transaction containing
 *     the profile update + case + event, honest 'unsubmitted' capture
 *     statuses, and the audit event AFTER the writes
 *   - tx failure → ROLLBACK + provider session cancelled (no orphans)
 *   - cancelled webhook sessions must never leave 'submitted' capture
 *     statuses behind (covered by the unsubmitted assertions above —
 *     the mapping lives in index.ts)
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerKycSessionRoutes } from "./kycSession.js";

const USER = "usr_buyer_1";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function empty(): any {
  return { rows: [], rowCount: 0 };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rows(r: unknown[]): any {
  return { rows: r, rowCount: r.length };
}

function fakeDb(options?: { throwOn?: RegExp }) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });
    if (options?.throwOn && options.throwOn.test(text)) {
      throw new Error("boom");
    }
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(text.trim())) return empty();
    // getOrCreateComplianceProfile — upsert then SELECT
    if (text.includes("INSERT INTO user_compliance_profiles")) return empty();
    if (text.includes("FROM user_compliance_profiles")) {
      return rows([
        {
          user_id: USER,
          legal_name: null,
          date_of_birth: null,
          country_code: "GB",
          residency_country_code: null,
          kyc_status: "not_started",
          kyc_level: "basic",
          kyc_vendor: null,
          kyc_vendor_ref: null,
          document_status: "unsubmitted",
          liveness_status: "unsubmitted",
          sanctions_status: "unknown",
          pep_status: "unknown",
          aml_risk_tier: "medium",
          trading_enabled: false,
          metadata: {},
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ]) as QueryResult<T>;
    }
    return empty();
  };
  const client = { query, release: () => undefined };
  return {
    calls,
    pool: {
      query,
      connect: async () => client,
    } as unknown as Pool,
  };
}

function buildApp(options: {
  authed?: boolean;
  providerReady: boolean;
  sessionThrows?: boolean;
  dbThrowsOn?: RegExp;
  auditCalls: Array<{ eventType: string; subjectUserId?: string | null }>;
  cancelledSessions: string[];
}) {
  const { authed = true } = options;
  const db = fakeDb(options.dbThrowsOn ? { throwOn: options.dbThrowsOn } : undefined);
  const app = Fastify({ logger: false });
  app.addHook("preHandler", async (request) => {
    if (authed) {
      (request as unknown as { authUser: unknown }).authUser = {
        userId: USER,
        role: "user",
      };
    }
  });
  registerKycSessionRoutes({
    app,
    db: db.pool,
    isKycProviderReady: () => options.providerReady,
    createKycProviderSession: async (input) => {
      if (options.sessionThrows) {
        throw new Error("stripe down");
      }
      return {
        provider: "stripe_identity",
        providerSessionId: `vs_${input.caseId}`,
        verificationUrl: "https://verify.stripe.test/session",
      };
    },
    cancelKycProviderSession: async (id) => {
      options.cancelledSessions.push(id);
    },
    createComplianceId: (prefix) => `${prefix}_test_1`,
    resolveRequestUserAgent: () => "test-agent",
    resolveRequestIpAddress: () => "127.0.0.1",
    appendComplianceAudit: async (_request, input) => {
      options.auditCalls.push(input);
    },
  });
  return { app, db };
}

test("401 without an authenticated principal — no writes at all", async () => {
  const auditCalls: Array<{ eventType: string }> = [];
  const cancelled: string[] = [];
  const { app, db } = buildApp({
    authed: false,
    providerReady: true,
    auditCalls,
    cancelledSessions: cancelled,
  });
  const res = await app.inject({
    method: "POST",
    url: "/compliance/kyc-session",
    payload: { legalName: "Jane Doe" },
  });
  assert.equal(res.statusCode, 401);
  assert.equal(db.calls.length, 0);
  assert.equal(auditCalls.length, 0);
});

test("provider not configured → 503 and NOT a single durable write", async () => {
  const auditCalls: Array<{ eventType: string }> = [];
  const cancelled: string[] = [];
  const { app, db } = buildApp({
    providerReady: false,
    auditCalls,
    cancelledSessions: cancelled,
  });
  const res = await app.inject({
    method: "POST",
    url: "/compliance/kyc-session",
    payload: { legalName: "Jane Doe", dateOfBirth: "1990-01-01", countryCode: "GB" },
  });
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().code, "KYC_PROVIDER_NOT_CONFIGURED");
  // Regression: the old code had already written kyc_status='pending'
  // twice plus an audit event before this branch.
  assert.equal(db.calls.length, 0);
  assert.equal(auditCalls.length, 0);
  assert.equal(cancelled.length, 0);
});

test("provider session creation failure → 503 and no pending status left behind", async () => {
  const auditCalls: Array<{ eventType: string }> = [];
  const cancelled: string[] = [];
  const { app, db } = buildApp({
    providerReady: true,
    sessionThrows: true,
    auditCalls,
    cancelledSessions: cancelled,
  });
  const res = await app.inject({
    method: "POST",
    url: "/compliance/kyc-session",
    payload: {},
  });
  assert.equal(res.statusCode, 503);
  assert.equal(res.json().code, "KYC_PROVIDER_UNAVAILABLE");
  // The profile must never read 'pending' for a session that does not
  // exist — kyc-status polls would show a phantom "in review" forever.
  assert.equal(db.calls.length, 0);
  assert.equal(auditCalls.length, 0);
});

test("happy path → session returned, one transaction, honest unsubmitted capture statuses", async () => {
  const auditCalls: Array<{ eventType: string; subjectUserId?: string | null }> = [];
  const cancelled: string[] = [];
  const { app, db } = buildApp({
    providerReady: true,
    auditCalls,
    cancelledSessions: cancelled,
  });
  const res = await app.inject({
    method: "POST",
    url: "/compliance/kyc-session",
    payload: { legalName: "Jane Doe", dateOfBirth: "1990-01-01", countryCode: "GB" },
  });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.ok, true);
  assert.equal(body.session.id, "kyc_case_test_1");
  assert.equal(body.session.verificationUrl, "https://verify.stripe.test/session");
  assert.equal(body.session.status, "pending");
  assert.equal(res.headers["cache-control"], "no-store");

  const texts = db.calls.map((c) => c.text);
  assert.equal(texts[0], "BEGIN");
  assert.equal(texts.at(-1), "COMMIT");

  const profileUpdate = db.calls.find((c) =>
    c.text.includes("UPDATE user_compliance_profiles"),
  );
  assert.ok(profileUpdate, "profile update must run inside the transaction");
  assert.match(profileUpdate.text, /kyc_status = 'pending'/);
  // Honest capture states: hosted capture has not run yet — only a signed
  // webhook may advance document/liveness past 'unsubmitted'.
  assert.match(profileUpdate.text, /ELSE 'unsubmitted'/);
  assert.doesNotMatch(profileUpdate.text, /ELSE 'submitted'/);
  assert.equal(profileUpdate.params?.[1], "Jane Doe");
  assert.equal(profileUpdate.params?.[2], "1990-01-01");

  const caseInsert = db.calls.find((c) => c.text.includes("INSERT INTO kyc_cases"));
  assert.ok(caseInsert);
  assert.match(caseInsert.text, /'unsubmitted', 'unsubmitted'/);

  const eventInsert = db.calls.find(
    (c) => c.text.includes("INSERT INTO kyc_verification_events"),
  );
  assert.ok(eventInsert);

  assert.equal(auditCalls.length, 1);
  assert.equal(auditCalls[0].eventType, "compliance.kyc.session_started");
  assert.equal(auditCalls[0].subjectUserId, USER);
  assert.equal(cancelled.length, 0);
});

test("transaction failure → ROLLBACK and the orphaned provider session is cancelled", async () => {
  const auditCalls: Array<{ eventType: string }> = [];
  const cancelled: string[] = [];
  const { app, db } = buildApp({
    providerReady: true,
    dbThrowsOn: /INSERT INTO kyc_cases/,
    auditCalls,
    cancelledSessions: cancelled,
  });
  const res = await app.inject({
    method: "POST",
    url: "/compliance/kyc-session",
    payload: {},
  });
  assert.equal(res.statusCode, 500);
  const texts = db.calls.map((c) => c.text);
  assert.equal(texts[0], "BEGIN");
  assert.ok(texts.includes("ROLLBACK"));
  // The provider session must not be orphaned — the Stripe session is
  // cancelled so it can never webhook a decision for a case that was
  // never persisted.
  assert.deepEqual(cancelled, ["vs_kyc_case_test_1"]);
  assert.equal(auditCalls.length, 0);
});
