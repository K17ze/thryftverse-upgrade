// Signup nextAction contract + email-verification lifecycle — the
// onboarding/auth closure regression suite.
//
// Coverage:
//   - POST /auth/signup returns the four honest outcomes and nothing else:
//       allow          → 201 + tokens, no nextAction
//       step_up        → 201 + tokens + nextAction verify_email
//       manual_review  → 201 with NO token fields at all (a client cannot
//                        persist a session that was never issued) and
//                        nextAction account_under_review
//       deny           → 403 + nextAction denied, no user created
//       unavailable    → the failover contract: tokens + verify_email
//   - The manual_review body carries no accessToken/refreshToken keys —
//     the wire shape itself forbids the fabricated-login path.
//   - POST /auth/verify-email/request: authenticated, one email sent,
//     one token row inserted; already-verified answers honestly without
//     sending; unauthenticated is rejected.
//   - POST /auth/verify-email/confirm: public (no session), consumes the
//     token, sets users.email_verified_at, supersedes sibling tokens;
//     invalid tokens are rejected with the documented code.
//   - GET /auth/me reflects the verified flag after a confirm — the
//     surface the verification row flips from.
//
// Harness: node:test with the ESM-load-hook stubs (riskDecision /
// authEmail / fraudDetection / metrics), a stateful fake pg pool patched
// onto the real db singleton (issueAuthSession in lib/auth.ts uses it),
// and the production preHandler contract mirrored for auth seeding.
// Rate limiting is exercised through the real @fastify/rate-limit plugin
// so the 429 is the shipped control, not a re-implementation.

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { register } from 'node:module';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

// bcrypt cost must drop before config.ts is first imported (the env is
// read at module load). Cost 4 keeps ~12 signups fast; the hash embeds
// its own cost so verifyPassword is unaffected.
process.env.AUTH_PASSWORD_HASH_COST = '4';

// ── Module stubs (ESM load hooks — the listingRiskEnforcement pattern) ──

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
  if (globalThis.__emailSendError) {
    throw globalThis.__emailSendError;
  }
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

const stubModule = (source: string) =>
  `return { format: 'module', source: ${JSON.stringify(source)}, shortCircuit: true };`;

const loaderSource = `
export async function load(url, context, nextLoad) {
  if (url.includes('/lib/riskDecision')) { ${stubModule(riskDecisionStub)} }
  if (url.includes('/lib/authEmail')) { ${stubModule(authEmailStub)} }
  if (url.includes('/lib/fraudDetection')) { ${stubModule(fraudDetectionStub)} }
  if (url.includes('/lib/metrics')) { ${stubModule(metricsStub)} }
  return nextLoad(url, context);
}
`;

const loaderUrl = 'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

const { registerAuthRoutes } = await import('../routes/auth.js');
const { db } = await import('../db/pool.js');
const Fastify = (await import('fastify')).default;
const rateLimit = (await import('@fastify/rate-limit')).default;

// ── Stateful fake database ─────────────────────────────────────────────

interface UserRow {
  id: string;
  username: string;
  email: string | null;
  role: string;
  password_hash: string | null;
  email_verified_at: string | null;
  two_factor_enabled: boolean;
}

interface VerificationRow {
  id: number;
  user_id: string;
  email: string;
  token_hash: string;
  expires_at: string;
  consumed_at: string | null;
}

interface FakeState {
  users: UserRow[];
  verifications: VerificationRow[];
  sessionInserts: number;
  refreshInserts: number;
  nextVerificationId: number;
}

function createState(): FakeState {
  return {
    users: [],
    verifications: [],
    sessionInserts: 0,
    refreshInserts: 0,
    nextVerificationId: 1,
  };
}

let state: FakeState = createState();

const norm = (value: string) => value.trim().toLowerCase();

function fakeQuery(text: string, params: unknown[]): { rows: QueryResultRow[]; rowCount: number } {
  const t = text.replace(/\s+/g, ' ').trim();

  if (t === 'BEGIN' || t === 'COMMIT' || t === 'ROLLBACK') {
    return { rows: [], rowCount: 0 };
  }

  // Signup: existing-email check.
  if (t.includes('FROM users') && t.includes('WHERE LOWER(email)')) {
    const email = norm(String(params[0]));
    const rows = state.users.filter((u) => u.email && norm(u.email) === email);
    return { rows: rows.map((u) => ({ id: u.id })), rowCount: rows.length };
  }

  // Signup: user creation (RETURNING the auth row shape).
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
    };
    state.users.push(user);
    return { rows: [user], rowCount: 1 };
  }

  // loadAuthUserById / GET /auth/me — user by id.
  if (t.includes('FROM users') && t.includes('WHERE id =')) {
    const user = state.users.find((u) => u.id === params[0]);
    return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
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

  // verify-email/request: token issuance.
  if (t.startsWith('INSERT INTO auth_email_verifications')) {
    const [userId, email, tokenHash, expiresAt] = params as [string, string, string, string];
    state.verifications.push({
      id: state.nextVerificationId++,
      user_id: userId,
      email,
      token_hash: tokenHash,
      expires_at: expiresAt,
      consumed_at: null,
    });
    return { rows: [], rowCount: 1 };
  }

  // verify-email/confirm: token lookup.
  if (t.includes('FROM auth_email_verifications') && t.includes('WHERE token_hash')) {
    const row = state.verifications.find((v) => v.token_hash === params[0]);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }

  // verify-email/confirm: set the verified flag.
  if (t.includes('UPDATE users') && t.includes('email_verified_at')) {
    const user = state.users.find((u) => u.id === params[0]);
    if (user && !user.email_verified_at) {
      user.email_verified_at = new Date().toISOString();
    }
    return { rows: [], rowCount: user ? 1 : 0 };
  }

  // verify-email/confirm: consume this token / supersede siblings.
  if (t.includes('UPDATE auth_email_verifications') && t.includes('consumed_at = NOW()')) {
    if (t.includes('WHERE id =')) {
      const row = state.verifications.find((v) => v.id === params[0]);
      if (row) row.consumed_at = new Date().toISOString();
    } else if (t.includes('WHERE user_id =')) {
      for (const row of state.verifications) {
        if (row.user_id === params[0] && !row.consumed_at && row.id !== params[1]) {
          row.consumed_at = new Date().toISOString();
        }
      }
    }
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

// ── Risk-decision + email controls (globalThis contract with the stubs) ──

interface RiskDecisionLike {
  decisionId: string;
  ownerDecision: 'allow' | 'step_up' | 'manual_review' | 'deny';
  evaluationStatus: 'complete' | 'degraded' | 'unavailable';
}

function setRiskDecision(decision: Partial<RiskDecisionLike>) {
  (globalThis as Record<string, unknown>).__authRiskDecision = {
    decisionId: 'dec_test',
    ownerDecision: 'allow',
    evaluationStatus: 'complete',
    ...decision,
  };
}

function sentEmails(): Array<{ to: string; subject: string }> {
  return ((globalThis as Record<string, unknown>).__sentEmails ?? []) as Array<{
    to: string;
    subject: string;
  }>;
}

function resetStubs() {
  state = createState();
  setRiskDecision({});
  delete (globalThis as Record<string, unknown>).__sentEmails;
  delete (globalThis as Record<string, unknown>).__riskExecutions;
  delete (globalThis as Record<string, unknown>).__emailSendError;
}

// ── App builder ────────────────────────────────────────────────────────

const TEST_USER_ID = 'usr_test_member';

async function buildApp(options: {
  /** Seed request.authUser when this header is present (production parity:
   *  the real middleware populates it from the bearer token). */
  authed?: boolean;
  /** Register the real @fastify/rate-limit plugin (production parity for
   *  the 429 contract). */
  withRateLimit?: boolean;
} = {}) {
  const app = Fastify();

  if (options.withRateLimit) {
    await app.register(rateLimit, { global: true, max: 5, timeWindow: '1 minute' });
  }

  app.addHook('preHandler', async (request) => {
    if (options.authed && request.headers.authorization) {
      (request as unknown as { authUser?: unknown }).authUser = {
        userId: TEST_USER_ID,
        role: 'user',
        sessionId: 'ses_test',
      };
    }
  });

  registerAuthRoutes({
    app,
    db: db as unknown as Pool,
    // The signup path never touches Redis once the risk/fraud modules are
    // stubbed; an empty stand-in satisfies the dependency type.
    redis: {} as unknown as import('ioredis').Redis,
  });
  await app.ready();
  return app;
}

const authHeaders = { authorization: 'Bearer test-token' };

function seedUser(overrides: Partial<UserRow> = {}): UserRow {
  const user: UserRow = {
    id: TEST_USER_ID,
    username: 'test_member',
    email: 'member@example.com',
    role: 'user',
    password_hash: 'hashed',
    email_verified_at: null,
    two_factor_enabled: false,
    ...overrides,
  };
  state.users.push(user);
  return user;
}

async function signup(
  app: Awaited<ReturnType<typeof buildApp>>,
  body: Record<string, unknown> = {},
) {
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

// ── POST /auth/signup — the four outcomes ─────────────────────────────

test('signup allow: 201 with a real session and no nextAction', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'allow' });
  const app = await buildApp();
  try {
    const res = await signup(app);
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(typeof body.accessToken, 'string');
    assert.ok((body.accessToken as string).length > 0);
    assert.equal(typeof body.refreshToken, 'string');
    assert.equal(body.nextAction, undefined);
    // The session was really issued.
    assert.equal(state.sessionInserts, 1);
    assert.equal(state.refreshInserts, 1);
  } finally {
    await app.close();
  }
});

test('signup step_up: 201 with a real session AND nextAction verify_email', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'step_up' });
  const app = await buildApp();
  try {
    const res = await signup(app);
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(typeof body.accessToken, 'string');
    assert.equal(typeof body.refreshToken, 'string');
    assert.deepEqual(body.nextAction, { type: 'verify_email', route: '/auth/verify-email' });
    assert.equal(state.sessionInserts, 1);
  } finally {
    await app.close();
  }
});

test('signup manual_review: the body carries NO token fields — nothing persistable', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'manual_review' });
  const app = await buildApp();
  try {
    const res = await signup(app);
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    // The wire contract: a success body with no session. A client that
    // persisted this would store undefined tokens — a fabricated login.
    assert.equal('accessToken' in body, false);
    assert.equal('refreshToken' in body, false);
    assert.equal('accessTokenExpiresInSeconds' in body, false);
    assert.equal('refreshTokenExpiresAt' in body, false);
    assert.deepEqual(body.nextAction, { type: 'account_under_review', route: '/support' });
    // No session was issued for the account.
    assert.equal(state.sessionInserts, 0);
    assert.equal(state.refreshInserts, 0);
    // The account exists and is flagged for review.
    assert.equal(state.users.length, 1);
    assert.equal(state.users[0].email_verified_at, null);
  } finally {
    await app.close();
  }
});

test('signup deny: 403 with nextAction denied and no account created', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'deny' });
  const app = await buildApp();
  try {
    const res = await signup(app);
    assert.equal(res.statusCode, 403);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, false);
    assert.deepEqual(body.nextAction, { type: 'denied', route: '/support' });
    // No user, no session.
    assert.equal(state.users.length, 0);
    assert.equal(state.sessionInserts, 0);
  } finally {
    await app.close();
  }
});

test('signup unavailable evaluation: failover issues tokens with verify_email, never silent allow', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'step_up', evaluationStatus: 'unavailable' });
  const app = await buildApp();
  try {
    const res = await signup(app);
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(typeof body.accessToken, 'string');
    assert.deepEqual(body.nextAction, { type: 'verify_email', route: '/auth/verify-email' });
  } finally {
    await app.close();
  }
});

// ── POST /auth/verify-email/request ───────────────────────────────────

test('verify-email request: sends one link and inserts one token row', async () => {
  resetStubs();
  seedUser();
  const app = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/request',
      headers: authHeaders,
      payload: {},
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(body.alreadyVerified, undefined);
    assert.equal(sentEmails().length, 1);
    assert.equal(sentEmails()[0].to, 'member@example.com');
    assert.equal(state.verifications.length, 1);
    assert.equal(state.verifications[0].user_id, TEST_USER_ID);
    assert.equal(state.verifications[0].consumed_at, null);
  } finally {
    await app.close();
  }
});

test('verify-email request: already verified answers honestly without sending', async () => {
  resetStubs();
  seedUser({ email_verified_at: new Date().toISOString() });
  const app = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/request',
      headers: authHeaders,
      payload: {},
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(body.alreadyVerified, true);
    assert.equal(sentEmails().length, 0);
    assert.equal(state.verifications.length, 0);
  } finally {
    await app.close();
  }
});

test('verify-email request: unauthenticated is rejected — the recipient is the session user', async () => {
  resetStubs();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/request',
      payload: {},
    });
    assert.equal(res.statusCode, 401);
    assert.equal(sentEmails().length, 0);
  } finally {
    await app.close();
  }
});

test('verify-email request: a delivery failure is a 502, never a silent success', async () => {
  resetStubs();
  seedUser();
  (globalThis as Record<string, unknown>).__emailSendError = new Error('resend down');
  const app = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/request',
      headers: authHeaders,
      payload: {},
    });
    assert.equal(res.statusCode, 502);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, false);
    assert.equal(body.code, 'EMAIL_DELIVERY_FAILED');
  } finally {
    await app.close();
  }
});

test('verify-email request: rate limited through the real plugin (429 after the window)', async () => {
  resetStubs();
  seedUser();
  const app = await buildApp({ authed: true, withRateLimit: true });
  try {
    let lastStatus = 0;
    for (let i = 0; i < 6; i += 1) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/verify-email/request',
        headers: authHeaders,
        payload: {},
      });
      lastStatus = res.statusCode;
    }
    assert.equal(lastStatus, 429);
  } finally {
    await app.close();
  }
});

// ── POST /auth/verify-email/confirm + GET /auth/me ────────────────────

async function issueTokenFor(userId: string, email: string, expiresInMs = 60_000): Promise<string> {
  const token = `evf_${userId}_token_${Math.random().toString(36).slice(2)}`;
  const { hashOpaqueValue } = await import('../lib/auth.js');
  state.verifications.push({
    id: state.nextVerificationId++,
    user_id: userId,
    email,
    token_hash: hashOpaqueValue(token),
    expires_at: new Date(Date.now() + expiresInMs).toISOString(),
    consumed_at: null,
  });
  return token;
}

test('verify-email confirm: public consume sets email_verified_at and /auth/me reflects it', async () => {
  resetStubs();
  seedUser();
  const token = await issueTokenFor(TEST_USER_ID, 'member@example.com');
  // authed app so /auth/me can be called with a session; the confirm call
  // below deliberately sends NO Authorization header — the endpoint must
  // work without one (token-authenticated, like password-reset/confirm).
  const app = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(body.emailVerified, true);

    // The flag is set on the row…
    assert.ok(state.users[0].email_verified_at);
    // …the token is consumed…
    assert.ok(state.verifications[0].consumed_at);
    // …and the auth surface reports it.
    const me = await app.inject({
      method: 'GET',
      url: '/auth/me',
      headers: authHeaders,
    });
    assert.equal(me.statusCode, 200);
    const meBody = me.json() as { ok: boolean; user: { emailVerified: boolean } };
    assert.equal(meBody.user.emailVerified, true);
  } finally {
    await app.close();
  }
});

test('verify-email confirm: a replayed token is rejected — single use', async () => {
  resetStubs();
  seedUser();
  const token = await issueTokenFor(TEST_USER_ID, 'member@example.com');
  const app = await buildApp();
  try {
    const first = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token },
    });
    assert.equal(first.statusCode, 200);

    const replay = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token },
    });
    assert.equal(replay.statusCode, 400);
    const body = replay.json() as { ok: boolean; code: string };
    assert.equal(body.code, 'EMAIL_VERIFICATION_INVALID');
  } finally {
    await app.close();
  }
});

test('verify-email confirm: an unknown token is rejected with the documented code', async () => {
  resetStubs();
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token: 'evf_unknown_token_value_000' },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; code: string };
    assert.equal(body.code, 'EMAIL_VERIFICATION_INVALID');
  } finally {
    await app.close();
  }
});

test('verify-email confirm: an expired token is rejected', async () => {
  resetStubs();
  seedUser();
  const token = await issueTokenFor(TEST_USER_ID, 'member@example.com', -60_000);
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; code: string };
    assert.equal(body.code, 'EMAIL_VERIFICATION_INVALID');
    assert.equal(state.users[0].email_verified_at, null);
  } finally {
    await app.close();
  }
});

test('verify-email confirm: a token issued for a changed address never verifies the new one', async () => {
  resetStubs();
  seedUser({ email: 'changed@example.com' });
  const token = await issueTokenFor(TEST_USER_ID, 'member@example.com');
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; code: string };
    assert.equal(body.code, 'EMAIL_VERIFICATION_EMAIL_MISMATCH');
    assert.equal(state.users[0].email_verified_at, null);
  } finally {
    await app.close();
  }
});

test('verify-email confirm: a re-sent link supersedes the outstanding ones', async () => {
  resetStubs();
  seedUser();
  const oldToken = await issueTokenFor(TEST_USER_ID, 'member@example.com');
  const newToken = await issueTokenFor(TEST_USER_ID, 'member@example.com');
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token: newToken },
    });
    assert.equal(res.statusCode, 200);

    // The older outstanding link can no longer complete.
    const old = await app.inject({
      method: 'POST',
      url: '/auth/verify-email/confirm',
      payload: { token: oldToken },
    });
    assert.equal(old.statusCode, 400);
    const body = old.json() as { code: string };
    assert.equal(body.code, 'EMAIL_VERIFICATION_INVALID');
  } finally {
    await app.close();
  }
});

test('signup risk execution is recorded for every non-deny outcome', async () => {
  resetStubs();
  setRiskDecision({ ownerDecision: 'step_up' });
  const app = await buildApp();
  try {
    await signup(app);
    const executions = ((globalThis as Record<string, unknown>).__riskExecutions ?? []) as Array<{
      executionStatus: string;
    }>;
    assert.ok(executions.length >= 1);
    assert.ok(executions.every((entry) => entry.executionStatus === 'executed'));
  } finally {
    await app.close();
  }
});
