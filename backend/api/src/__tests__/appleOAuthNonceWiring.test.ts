// POST /auth/oauth/apple — nonce wiring contract.
//
// The verifier itself is unit-tested in appleIdentityNonce.test.ts (pure)
// and the JWKS half needs Apple's real keys, so this file stubs
// lib/identityProviders through the ESM load hooks (the authSignupNextAction
// pattern) and pins the contract between the route and the verifier:
//
//   - the body `nonce` is forwarded to verifyAppleIdentityToken alongside
//     the identity token (and a nonce-bound token really issues a session);
//   - a verifier refusal (nonce mismatch) is a 401 — never a session;
//   - the nonce stays optional on the wire during the rollout grace window:
//     a nonce-less body (an already-shipped client) still reaches the
//     verifier with undefined;
//   - a too-short nonce is refused by the schema before the verifier runs.

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { register } from 'node:module';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

process.env.AUTH_PASSWORD_HASH_COST = '4';

// ── Module stubs (ESM load hooks) ──

const identityProvidersStub = `
export async function verifyGoogleIdentityToken() {
  throw new Error('google not under test');
}
export async function verifyAppleIdentityToken(identityToken, expectedRawNonce) {
  (globalThis.__appleVerifyCalls ??= []).push({ identityToken, expectedRawNonce });
  if (globalThis.__appleVerifyThrows) {
    throw new Error(globalThis.__appleVerifyThrows);
  }
  return {
    provider: 'apple',
    providerUserId: 'apple_sub_test',
    email: null,
    emailVerified: false,
  };
}
`;

const metricsStub = `
export function recordUserSignup() {}
`;

const riskDecisionStub = `
export async function evaluateRisk() {
  return globalThis.__authRiskDecision;
}
export async function recordExecution() {
  return { id: 1 };
}
export async function recordEntityLink() {
  return { id: 1 };
}
export async function addCaseEvent() {
  return { id: 1 };
}
export async function createRiskCase() {
  return { id: 1 };
}
`;

const authEmailStub = `
export async function sendAuthEmail() {
  return { accepted: true, provider: 'test' };
}
`;

const fraudDetectionStub = `
export async function checkFraudNonBlocking() {
  return { evaluationStatus: 'complete' };
}
export function generateDeviceFingerprint() {
  return { hash: 'device_fingerprint_test' };
}
`;

const stubModule = (source: string) =>
  `return { format: 'module', source: ${JSON.stringify(source)}, shortCircuit: true };`;

const loaderSource = `
export async function load(url, context, nextLoad) {
  if (url.includes('/lib/identityProviders')) { ${stubModule(identityProvidersStub)} }
  if (url.includes('/lib/metrics')) { ${stubModule(metricsStub)} }
  if (url.includes('/lib/riskDecision')) { ${stubModule(riskDecisionStub)} }
  if (url.includes('/lib/authEmail')) { ${stubModule(authEmailStub)} }
  if (url.includes('/lib/fraudDetection')) { ${stubModule(fraudDetectionStub)} }
  return nextLoad(url, context);
}
`;

const loaderUrl = 'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

const { registerAuthRoutes } = await import('../routes/auth.js');
const { db } = await import('../db/pool.js');
const Fastify = (await import('fastify')).default;

// ── Stateful fake database (the OAuth resolution + session surface) ──

interface UserRow {
  id: string;
  username: string;
  email: string | null;
  role: string;
  password_hash: string | null;
  email_verified_at: string | null;
  two_factor_enabled: boolean;
}

const state = {
  users: [] as UserRow[],
  sessionInserts: 0,
  refreshInserts: 0,
};

function resetState() {
  state.users = [];
  state.sessionInserts = 0;
  state.refreshInserts = 0;
  (globalThis as Record<string, unknown>).__appleVerifyCalls = [];
  delete (globalThis as Record<string, unknown>).__appleVerifyThrows;
}

function fakeQuery(text: string, params: unknown[]): { rows: QueryResultRow[]; rowCount: number } {
  const t = text.replace(/\s+/g, ' ').trim();

  if (t === 'BEGIN' || t === 'COMMIT' || t === 'ROLLBACK') {
    return { rows: [], rowCount: 0 };
  }
  // resolveUserFromSocialIdentity: identity lookup — always empty (new user).
  if (t.includes('FROM auth_oauth_identities') && t.includes('SELECT')) {
    return { rows: [], rowCount: 0 };
  }
  // createAuthUserFromIdentity: INSERT INTO users (id, username, email, role,
  // email_verified_at) VALUES ($1, $2, $3, 'user', $4) — four params, no
  // password hash (the signup insert carries one; only this shape occurs here).
  if (t.startsWith('INSERT INTO users')) {
    const [id, username, email, emailVerifiedAt] = params as [string, string, string | null, string | null];
    const user: UserRow = {
      id,
      username,
      email,
      role: 'user',
      password_hash: null,
      email_verified_at: emailVerifiedAt,
      two_factor_enabled: false,
    };
    state.users.push(user);
    return { rows: [user], rowCount: 1 };
  }
  // Identity upsert — RETURNING user_id.
  if (t.startsWith('INSERT INTO auth_oauth_identities')) {
    return { rows: [{ user_id: params[2] }], rowCount: 1 };
  }
  // issueAuthSession writes (lib/auth.ts via the patched singleton).
  if (t.startsWith('INSERT INTO user_sessions')) {
    state.sessionInserts += 1;
    return { rows: [], rowCount: 1 };
  }
  if (t.startsWith('INSERT INTO refresh_tokens')) {
    state.refreshInserts += 1;
    return { rows: [], rowCount: 1 };
  }
  if (t.includes('UPDATE users') && t.includes('last_login_at')) {
    return { rows: [], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

const originalQuery = (db as unknown as { query: unknown }).query;
const originalConnect = (db as unknown as { connect: unknown }).connect;

before(() => {
  (db as unknown as { query: unknown }).query = async (text: string, params?: unknown[]) =>
    fakeQuery(text, params ?? []) as QueryResult<QueryResultRow>;
  (db as unknown as { connect: unknown }).connect = async () => ({
    query: async (text: string, params?: unknown[]) =>
      fakeQuery(text, params ?? []) as QueryResult<QueryResultRow>,
    release: () => {},
  });
});

after(() => {
  (db as unknown as { query: unknown }).query = originalQuery;
  (db as unknown as { connect: unknown }).connect = originalConnect;
});

// ── Route tests ──

async function buildApp() {
  const app = Fastify();
  registerAuthRoutes({
    app,
    db: db as unknown as Pool,
    redis: {} as unknown as import('ioredis').Redis,
  });
  await app.ready();
  return app;
}

interface AppleVerifyCall {
  identityToken: string;
  expectedRawNonce: string | undefined;
}

function appleVerifyCalls(): AppleVerifyCall[] {
  return ((globalThis as Record<string, unknown>).__appleVerifyCalls ?? []) as AppleVerifyCall[];
}

const APPLE_TOKEN = 'apple_identity_token_value_0123456789';
const RAW_NONCE = 'a1b2c3d4e5f60718293a4b5c6d7e8f90-attempt-nonce';

test('the route forwards the body nonce to the verifier and issues the session', async () => {
  resetState();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/apple',
      payload: { identityToken: APPLE_TOKEN, nonce: RAW_NONCE },
    });
    // 200, not 201: social sign-in issues a session for an existing-or-new
    // identity — it is not a resource-creation response like signup's 201.
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(typeof body.accessToken, 'string');
    const calls = appleVerifyCalls();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].identityToken, APPLE_TOKEN);
    assert.equal(calls[0].expectedRawNonce, RAW_NONCE);
    // The session was really issued.
    assert.equal(state.sessionInserts, 1);
    assert.equal(state.refreshInserts, 1);
  } finally {
    await app.close();
  }
});

test('a verifier refusal (nonce mismatch) is a 401 — never a session', async () => {
  resetState();
  (globalThis as Record<string, unknown>).__appleVerifyThrows = 'nonce mismatch';
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/apple',
      payload: { identityToken: APPLE_TOKEN, nonce: RAW_NONCE },
    });
    assert.equal(res.statusCode, 401);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, false);
    assert.equal(body.error, 'Apple identity token is invalid');
    assert.equal(state.sessionInserts, 0);
    assert.equal(state.refreshInserts, 0);
  } finally {
    await app.close();
  }
});

test('the nonce stays optional on the wire during the rollout grace window', async () => {
  resetState();
  const app = await buildApp();
  try {
    // A nonce-less body (an already-shipped client) must still reach the
    // verifier — with undefined — so the legacy grace path stays open.
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/apple',
      payload: { identityToken: APPLE_TOKEN },
    });
    assert.equal(res.statusCode, 200);
    const calls = appleVerifyCalls();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].expectedRawNonce, undefined);
  } finally {
    await app.close();
  }
});

test('a too-short nonce is refused by the schema before the verifier runs', async () => {
  resetState();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/apple',
      payload: { identityToken: APPLE_TOKEN, nonce: 'short' },
    });
    // Zod's min(16) rejects before the verifier — no call recorded.
    assert.notEqual(res.statusCode, 200);
    assert.equal(appleVerifyCalls().length, 0);
  } finally {
    await app.close();
  }
});