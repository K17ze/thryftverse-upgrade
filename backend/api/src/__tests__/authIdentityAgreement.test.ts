// Account-creation identity + agreement contract — the onboarding/auth
// closure suite for passwordless identity capture.
//
// Coverage:
//   - Every creation path records the terms/privacy acceptance server-side
//     in user_consents, with the assertion channel named in the evidence:
//       signup_form   → explicit (acceptedTerms: true) / client_gate
//                       (an already-shipped client that never sent it)
//       oauth_*       → continued_use
//       magic_link    → continued_use
//       otp           → continued_use
//   - An explicit acceptedTerms: false is refused (400 TERMS_NOT_ACCEPTED)
//     — an account is never created without acceptance.
//   - The provider's display name is carried into the profile: Google's
//     verified tokeninfo name lands on users.display_name; Apple's
//     client-forwarded first-auth fullName lands there too (and the
//     absent-name case stays null — Apple sends the name on first auth
//     only, never on later sign-ins).
//   - The creation responses carry the honest wire facts: accountCreated
//     (this request created the account) and providerDisplayName (the
//     name the provider supplied at creation).
//   - The magic-link and OTP emails carry the continued-use legal line —
//     the notice the recorded agreement is asserted under.
//
// Harness: node:test with the ESM-load-hook stubs (riskDecision /
// authEmail / fraudDetection / metrics / identityProviders), a stateful
// fake pg pool patched onto the real db singleton — the authSignupNextAction
// pattern.

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { register } from 'node:module';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

process.env.AUTH_PASSWORD_HASH_COST = '4';

// ── Module stubs (ESM load hooks — the authSignupNextAction pattern) ──

const riskDecisionStub = `
export async function evaluateRisk() {
  return globalThis.__authRiskDecision;
}
export async function recordExecution(_db, input) {
  (globalThis.__riskExecutions ??= []).push(input);
  return { id: 1 };
}
export async function recordEntityLink(_db, _input) {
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
export async function sendAuthEmail(input) {
  (globalThis.__sentEmails ??= []).push(input);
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

const metricsStub = `
export function recordUserSignup() {}
`;

// The identity verifiers are stubbed so the test controls exactly what a
// provider returns — including the display-name field whose carrying is
// under test here (the real Google tokeninfo / Apple JWKS paths need live
// providers; the nonce verifier itself is pinned in appleIdentityNonce.test).
const identityProvidersStub = `
export async function verifyGoogleIdentityToken(idToken) {
  (globalThis.__googleVerifyCalls ??= []).push(idToken);
  if (globalThis.__googleVerifyThrows) {
    throw globalThis.__googleVerifyThrows;
  }
  return globalThis.__googleIdentity ?? {
    provider: 'google',
    providerUserId: 'google_sub_test',
    email: null,
    emailVerified: false,
    displayName: null,
  };
}
export async function verifyAppleIdentityToken(identityToken, expectedRawNonce) {
  (globalThis.__appleVerifyCalls ??= []).push({ identityToken, expectedRawNonce });
  if (globalThis.__appleVerifyThrows) {
    throw globalThis.__appleVerifyThrows;
  }
  return globalThis.__appleIdentity ?? {
    provider: 'apple',
    providerUserId: 'apple_sub_test',
    email: null,
    emailVerified: false,
    displayName: null,
  };
}
`;

const stubModule = (source: string) =>
  `return { format: 'module', source: ${JSON.stringify(source)}, shortCircuit: true };`;

const loaderSource = `
export async function load(url, context, nextLoad) {
  if (url.includes('/lib/riskDecision')) { ${stubModule(riskDecisionStub)} }
  if (url.includes('/lib/authEmail')) { ${stubModule(authEmailStub)} }
  if (url.includes('/lib/fraudDetection')) { ${stubModule(fraudDetectionStub)} }
  if (url.includes('/lib/metrics')) { ${stubModule(metricsStub)} }
  if (url.includes('/lib/identityProviders')) { ${stubModule(identityProvidersStub)} }
  return nextLoad(url, context);
}
`;

const loaderUrl = 'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

const { registerAuthRoutes } = await import('../routes/auth.js');
const { db } = await import('../db/pool.js');
const Fastify = (await import('fastify')).default;

// ── Stateful fake database ─────────────────────────────────────────────

interface UserRow {
  id: string;
  username: string;
  email: string | null;
  role: string;
  password_hash: string | null;
  email_verified_at: string | null;
  two_factor_enabled: boolean;
  display_name?: string | null;
}

interface ConsentRow {
  user_id: string;
  document_id: string;
  accepted: boolean;
  evidence: Record<string, unknown>;
}

interface FakeState {
  users: UserRow[];
  consents: ConsentRow[];
  sessionInserts: number;
  refreshInserts: number;
  magicLinks: Array<{ id: string; user_id: string | null; email: string; token_hash: string; expires_at: string; consumed_at: string | null }>;
  otpChallenges: Array<{ id: string; user_id: string | null; email: string; code_hash: string; attempts: number; max_attempts: number; expires_at: string; consumed_at: string | null }>;
  nextMagicLinkId: number;
  nextOtpId: number;
}

function createState(): FakeState {
  return {
    users: [],
    consents: [],
    sessionInserts: 0,
    refreshInserts: 0,
    magicLinks: [],
    otpChallenges: [],
    nextMagicLinkId: 1,
    nextOtpId: 1,
  };
}

let state: FakeState = createState();

const norm = (value: string) => value.trim().toLowerCase();

const TERMS_DOC = 'doc_terms_v1_en';
const PRIVACY_DOC = 'doc_privacy_v1_en';

function fakeQuery(text: string, params: unknown[]): { rows: QueryResultRow[]; rowCount: number } {
  const t = text.replace(/\s+/g, ' ').trim();

  if (t === 'BEGIN' || t === 'COMMIT' || t === 'ROLLBACK') {
    return { rows: [], rowCount: 0 };
  }

  // Legal documents (agreement capture): the migration-009 seeds are active.
  if (t.includes('FROM legal_documents')) {
    const docType = String(params[0]);
    const docId = docType === 'terms_of_service' ? TERMS_DOC : PRIVACY_DOC;
    return { rows: [{ id: docId, version: 'v1.0' }], rowCount: 1 };
  }

  // user_consents writes (agreement capture). The SQL carries five
  // placeholders — ($1, $2, TRUE, NOW(), $3, $4, $5::jsonb): user, document,
  // ip, agent, evidence.
  if (t.startsWith('INSERT INTO user_consents')) {
    const [userId, documentId, , , evidence] = params as [
      string, string, string | null, string | null, string,
    ];
    state.consents.push({
      user_id: userId,
      document_id: documentId,
      accepted: true,
      evidence: JSON.parse(evidence) as Record<string, unknown>,
    });
    return { rows: [], rowCount: 1 };
  }

  // Signup: existing-email check.
  if (t.includes('FROM users') && t.includes('WHERE LOWER(email)')) {
    const email = norm(String(params[0]));
    const rows = state.users.filter((u) => u.email && norm(u.email) === email);
    return { rows: rows.map((u) => ({ id: u.id })), rowCount: rows.length };
  }

  // createAuthUserFromIdentity: INSERT INTO users (id, username, email,
  // role, email_verified_at, display_name) VALUES ($1..$5) — no password
  // hash (the signup insert carries one and a risk state; only this shape
  // occurs on the passwordless paths).
  if (t.startsWith('INSERT INTO users') && t.includes('display_name')) {
    const [id, username, email, emailVerifiedAt, displayName] = params as [
      string, string, string | null, string | null, string | null,
    ];
    const user: UserRow = {
      id,
      username,
      email,
      role: 'user',
      password_hash: null,
      email_verified_at: emailVerifiedAt,
      two_factor_enabled: false,
      display_name: displayName,
    };
    state.users.push(user);
    return { rows: [user], rowCount: 1 };
  }

  // Signup: user creation (carries password_hash + account_risk_state).
  if (t.startsWith('INSERT INTO users')) {
    const [id, username, email, passwordHash] = params as [string, string, string, string];
    const user: UserRow = {
      id,
      username,
      email,
      role: 'user',
      password_hash: passwordHash,
      email_verified_at: null,
      two_factor_enabled: false,
      display_name: null,
    };
    state.users.push(user);
    return { rows: [user], rowCount: 1 };
  }

  // loadAuthUserById / loadAuthUserByEmail.
  if (t.includes('FROM users') && t.includes('WHERE id =')) {
    const user = state.users.find((u) => u.id === params[0]);
    return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
  }
  if (t.includes('FROM users') && t.includes('WHERE LOWER(email) = LOWER($1)') && t.includes('FOR UPDATE')) {
    const email = norm(String(params[0]));
    const user = state.users.find((u) => u.email && norm(u.email) === email);
    return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
  }

  // resolveUserFromSocialIdentity: identity lookup — always empty (new user).
  if (t.includes('FROM auth_oauth_identities') && t.includes('SELECT')) {
    return { rows: [], rowCount: 0 };
  }
  // Identity upsert — RETURNING user_id.
  if (t.startsWith('INSERT INTO auth_oauth_identities')) {
    return { rows: [{ user_id: params[2] }], rowCount: 1 };
  }

  // Magic-link consume: token lookup + consumption.
  if (t.includes('FROM auth_magic_links') && t.includes('WHERE token_hash')) {
    const row = state.magicLinks.find((m) => m.token_hash === params[0]);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }
  if (t.startsWith('UPDATE auth_magic_links')) {
    const row = state.magicLinks.find((m) => m.id === params[0]);
    if (row) {
      row.consumed_at = new Date().toISOString();
      row.user_id = String(params[1]);
    }
    return { rows: [], rowCount: 1 };
  }

  // OTP verify: challenge lookup + consumption.
  if (t.includes('FROM auth_otp_challenges') && t.includes('WHERE id =')) {
    const row = state.otpChallenges.find((c) => c.id === params[0]);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }
  if (t.startsWith('UPDATE auth_otp_challenges') && t.includes('consumed_at')) {
    const row = state.otpChallenges.find((c) => c.id === params[0]);
    if (row) {
      row.consumed_at = new Date().toISOString();
      row.user_id = String(params[1]);
    }
    return { rows: [], rowCount: 1 };
  }
  if (t.startsWith('UPDATE auth_otp_challenges') && t.includes('attempts')) {
    const row = state.otpChallenges.find((c) => c.id === params[0]);
    if (row) row.attempts = Number(params[1]);
    return { rows: [], rowCount: 1 };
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

// Patch the real db singleton so BOTH the route module and lib/auth.ts
// (issueAuthSession) run against the fake. Restored after the suite.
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

// ── Controls (globalThis contract with the stubs) ──────────────────────

function setRiskDecision(decision: Partial<{ decisionId: string; ownerDecision: 'allow' | 'step_up' | 'manual_review' | 'deny'; evaluationStatus: 'complete' | 'degraded' | 'unavailable' }>) {
  (globalThis as Record<string, unknown>).__authRiskDecision = {
    decisionId: 'dec_test',
    ownerDecision: 'allow',
    evaluationStatus: 'complete',
    ...decision,
  };
}

function sentEmails(): Array<{ to: string; subject: string; text?: string; html?: string }> {
  return ((globalThis as Record<string, unknown>).__sentEmails ?? []) as Array<{
    to: string; subject: string; text?: string; html?: string;
  }>;
}

function resetStubs() {
  state = createState();
  setRiskDecision({});
  delete (globalThis as Record<string, unknown>).__sentEmails;
  delete (globalThis as Record<string, unknown>).__riskExecutions;
  delete (globalThis as Record<string, unknown>).__googleIdentity;
  delete (globalThis as Record<string, unknown>).__appleIdentity;
  delete (globalThis as Record<string, unknown>).__googleVerifyThrows;
  delete (globalThis as Record<string, unknown>).__appleVerifyThrows;
}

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

// ── POST /auth/signup — the agreement channel ─────────────────────────

async function signup(app: Awaited<ReturnType<typeof buildApp>>, body: Record<string, unknown> = {}) {
  return app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: {
      email: `newbie-${Math.random().toString(36).slice(2)}@example.com`,
      username: 'newbie_member',
      password: 'hunter2hunter',
      ...body,
    },
  });
}

test('signup with acceptedTerms: true records both documents as explicit assertions', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'allow' });
  const app = await buildApp();
  try {
    const res = await signup(app, { acceptedTerms: true });
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accountCreated, true);

    assert.equal(state.consents.length, 2);
    const byDoc = new Map(state.consents.map((c) => [c.document_id, c]));
    assert.ok(byDoc.get(TERMS_DOC), 'a terms_of_service consent row must exist');
    assert.ok(byDoc.get(PRIVACY_DOC), 'a privacy_policy consent row must exist');
    for (const consent of state.consents) {
      assert.equal(consent.accepted, true);
      assert.equal(consent.evidence.source, 'account_creation');
      assert.equal(consent.evidence.method, 'signup_form');
      assert.equal(consent.evidence.assertion, 'explicit');
    }
  } finally {
    await app.close();
  }
});

test('signup with acceptedTerms: false is refused — no account, no session', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'allow' });
  const app = await buildApp();
  try {
    const res = await signup(app, { acceptedTerms: false });
    assert.equal(res.statusCode, 400);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.code, 'TERMS_NOT_ACCEPTED');
    assert.equal(state.users.length, 0);
    assert.equal(state.consents.length, 0);
    assert.equal(state.sessionInserts, 0);
  } finally {
    await app.close();
  }
});

test('signup without the flag (already-shipped client) records a client-gated assertion', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'allow' });
  const app = await buildApp();
  try {
    const res = await signup(app);
    assert.equal(res.statusCode, 201);
    assert.equal(state.consents.length, 2);
    assert.ok(state.consents.every((c) => c.evidence.assertion === 'client_gate'));
  } finally {
    await app.close();
  }
});

// ── POST /auth/oauth/google — provider name carried ───────────────────

const GOOGLE_TOKEN = 'google_identity_token_value_0123456789';

test('oauth google: the verified provider name lands on the profile and the response', async () => {
  resetStubs();
  (globalThis as Record<string, unknown>).__googleIdentity = {
    provider: 'google',
    providerUserId: 'google_sub_marie',
    email: 'marie@example.com',
    emailVerified: true,
    displayName: 'Marie Curie',
  };
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/google',
      payload: { idToken: GOOGLE_TOKEN },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accountCreated, true);
    assert.equal(body.providerDisplayName, 'Marie Curie');

    // The profile carries the name — a suggestion, not an identity claim.
    assert.equal(state.users[0].display_name, 'Marie Curie');
    // The agreement is recorded as continued use under the app's legal line.
    assert.equal(state.consents.length, 2);
    assert.ok(state.consents.every((c) => c.evidence.method === 'oauth_google'));
    assert.ok(state.consents.every((c) => c.evidence.assertion === 'continued_use'));
  } finally {
    await app.close();
  }
});

test('oauth google: the absent-name case stays null — never fabricated', async () => {
  resetStubs();
  (globalThis as Record<string, unknown>).__googleIdentity = {
    provider: 'google',
    providerUserId: 'google_sub_noname',
    email: null,
    emailVerified: false,
    displayName: null,
  };
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/google',
      payload: { idToken: GOOGLE_TOKEN },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accountCreated, true);
    assert.equal(body.providerDisplayName, null);
    assert.equal(state.users[0].display_name, null);
  } finally {
    await app.close();
  }
});

// ── POST /auth/oauth/apple — the client-forwarded first-auth name ─────

const APPLE_TOKEN = 'apple_identity_token_value_0123456789';

test('oauth apple: the forwarded fullName seeds the profile display name', async () => {
  resetStubs();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/apple',
      payload: { identityToken: APPLE_TOKEN, fullName: 'Marie Curie' },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accountCreated, true);
    assert.equal(body.providerDisplayName, 'Marie Curie');
    assert.equal(state.users[0].display_name, 'Marie Curie');
    assert.ok(state.consents.every((c) => c.evidence.method === 'oauth_apple'));
  } finally {
    await app.close();
  }
});

test('oauth apple: a returning sign-in (no fullName) carries null honestly', async () => {
  resetStubs();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/oauth/apple',
      payload: { identityToken: APPLE_TOKEN },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    // Apple sends the name on first authorization only; a later sign-in
    // forwards nothing and the response says null, never a stale name.
    assert.equal(body.providerDisplayName, null);
    assert.equal(state.users[0].display_name, null);
  } finally {
    await app.close();
  }
});

// ── POST /auth/magic-link/consume — continued use + the email's notice ─

test('magic-link consume: creates the account, records continued-use agreement, flags creation', async () => {
  resetStubs();
  const { hashOpaqueValue } = await import('../lib/auth.js');
  const token = `mlk_${Math.random().toString(36).slice(2)}_token`;
  state.magicLinks.push({
    id: `mll_${state.nextMagicLinkId++}`,
    user_id: null,
    email: 'marie@example.com',
    token_hash: hashOpaqueValue(token),
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    consumed_at: null,
  });
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/magic-link/consume',
      payload: { token },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accountCreated, true);
    assert.equal(state.users.length, 1);
    assert.equal(state.users[0].email, 'marie@example.com');
    assert.equal(state.consents.length, 2);
    assert.ok(state.consents.every((c) => c.evidence.method === 'magic_link'));
    assert.ok(state.consents.every((c) => c.evidence.assertion === 'continued_use'));
  } finally {
    await app.close();
  }
});

test('magic-link request: the sent email carries the continued-use legal line', async () => {
  resetStubs();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/magic-link/request',
      payload: { email: 'marie@example.com' },
    });
    assert.equal(res.statusCode, 200);
    const emails = sentEmails();
    assert.equal(emails.length, 1);
    // The recorded agreement is asserted under THIS notice — the email must
    // actually say it (both the text and the html body).
    assert.match(emails[0].text ?? '', /agree to the Thryftverse Terms of Service and Privacy Policy/);
    assert.match(emails[0].html ?? '', /agree to the Thryftverse/);
    assert.match(emails[0].html ?? '', /thryftverse\.com\/terms/);
  } finally {
    await app.close();
  }
});

// ── POST /auth/otp/verify — the same continued-use contract ───────────

test('otp verify: creates the account, records continued-use agreement, flags creation', async () => {
  resetStubs();
  const { hashOpaqueValue } = await import('../lib/auth.js');
  const code = '123456';
  // The route schema requires challengeId ≥ 20 chars (min(20)) — a short
  // id would fail validation with a 500 before the route logic runs.
  state.otpChallenges.push({
    id: `olt_${state.nextOtpId++}_${Math.random().toString(36).slice(2)}_challenge`,
    user_id: null,
    email: 'marie@example.com',
    code_hash: hashOpaqueValue(code),
    attempts: 0,
    max_attempts: 5,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    consumed_at: null,
  });
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/otp/verify',
      payload: { challengeId: state.otpChallenges[0].id, code },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.accountCreated, true);
    assert.equal(state.users.length, 1);
    assert.equal(state.consents.length, 2);
    assert.ok(state.consents.every((c) => c.evidence.method === 'otp'));
    assert.ok(state.consents.every((c) => c.evidence.assertion === 'continued_use'));
  } finally {
    await app.close();
  }
});

test('otp request: the sent email carries the continued-use legal line', async () => {
  resetStubs();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/otp/request',
      payload: { email: 'marie@example.com' },
    });
    assert.equal(res.statusCode, 200);
    const emails = sentEmails();
    assert.equal(emails.length, 1);
    assert.match(emails[0].text ?? '', /agree to the Thryftverse Terms of Service and Privacy Policy/);
    assert.match(emails[0].html ?? '', /agree to the Thryftverse/);
  } finally {
    await app.close();
  }
});

// ── Returning users carry no creation facts ───────────────────────────

test('a returning magic-link sign-in carries no accountCreated and records no agreement', async () => {
  resetStubs();
  const { hashOpaqueValue } = await import('../lib/auth.js');
  // Seed an existing account with the email the link names.
  state.users.push({
    id: 'usr_existing_member',
    username: 'existing_member',
    email: 'marie@example.com',
    role: 'user',
    password_hash: null,
    email_verified_at: null,
    two_factor_enabled: false,
    display_name: null,
  });
  const token = `mlk_${Math.random().toString(36).slice(2)}_token`;
  state.magicLinks.push({
    id: `mll_${state.nextMagicLinkId++}`,
    user_id: null,
    email: 'marie@example.com',
    token_hash: hashOpaqueValue(token),
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    consumed_at: null,
  });
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/magic-link/consume',
      payload: { token },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    // The first-run moments arm at creation only — a returning sign-in
    // must never re-arm them.
    assert.equal(body.accountCreated, undefined);
    assert.equal(state.users.length, 1);
    assert.equal(state.consents.length, 0);
  } finally {
    await app.close();
  }
});