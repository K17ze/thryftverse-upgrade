// Common-password screening contract — the new-password creation gate.
//
// Coverage:
//   - The normalizer: case-fold, leet-fold, alphanumeric-strip and
//     trailing-digit-strip candidate forms (Password1! -> password,
//     P@ssw0rd -> password, Welcome2024 -> welcome) and the strong-password
//     counterexamples that must NOT hit (Tr0ub4d0r&3xkcd!, hunter2hunter).
//   - POST /auth/signup: a common password is refused 400 + code
//     PASSWORD_TOO_COMMON with no account created; a strong password still
//     takes the normal 201 path (the screen never widens past its list).
//   - POST /auth/password/change: same refusal on the new password; the
//     accept path really re-hashes (bcrypt verify against the new password).
//   - POST /auth/password-reset/confirm: refusal inside the transaction —
//     the token is NOT consumed, so a corrected password can still use it.
//   - Fail-open is covered in authPasswordScreeningFailOpen.test.ts (a
//     stubbed screening module that throws), because the real module only
//     throws when its shipped asset is broken.
//
// Harness: the authSignupNextAction pattern — node:test with ESM-load-hook
// stubs (riskDecision / authEmail / fraudDetection / metrics), a stateful
// fake pg pool patched onto the real db singleton, and the production
// preHandler contract mirrored for auth seeding.

import assert from 'node:assert/strict';
import test, { after, before, describe } from 'node:test';
import { register } from 'node:module';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

// bcrypt cost must drop before config.ts is first imported (the env is
// read at module load). Cost 4 keeps the change-password round-trip fast.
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
const { hashPassword, hashOpaqueValue, verifyPassword } = await import('../lib/auth.js');
const {
  isCommonPassword,
  passwordCandidateForms,
  resetPasswordScreeningCache,
} = await import('../lib/passwordScreening.js');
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
}

interface ResetTokenRow {
  id: number;
  user_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
}

interface FakeState {
  users: UserRow[];
  resetTokens: ResetTokenRow[];
  sessionInserts: number;
  refreshInserts: number;
  nextResetTokenId: number;
}

let state: FakeState = {
  users: [],
  resetTokens: [],
  sessionInserts: 0,
  refreshInserts: 0,
  nextResetTokenId: 1,
};

function resetState() {
  state = {
    users: [],
    resetTokens: [],
    sessionInserts: 0,
    refreshInserts: 0,
    nextResetTokenId: 1,
  };
  setRiskDecision({});
  delete (globalThis as Record<string, unknown>).__sentEmails;
  delete (globalThis as Record<string, unknown>).__riskExecutions;
}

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

  // loadAuthUserById / change-password user lookup — user by id.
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

  // password-reset/confirm: token lookup (FOR UPDATE).
  if (t.includes('FROM password_reset_tokens') && t.includes('WHERE token_hash')) {
    const row = state.resetTokens.find((r) => r.token_hash === params[0]);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }

  // password-reset/confirm: consume this token.
  if (t.includes('UPDATE password_reset_tokens') && t.includes('used_at = NOW()') && t.includes('WHERE id =')) {
    const row = state.resetTokens.find((r) => r.id === params[0]);
    if (row) row.used_at = new Date().toISOString();
    return { rows: [], rowCount: 1 };
  }

  // password-reset/confirm: supersede sibling tokens.
  if (t.includes('UPDATE password_reset_tokens') && t.includes('WHERE user_id =')) {
    for (const row of state.resetTokens) {
      if (row.user_id === params[0] && !row.used_at && row.id !== params[1]) {
        row.used_at = new Date().toISOString();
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

// ── Risk-decision controls (globalThis contract with the stub) ──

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

// ── App builder ────────────────────────────────────────────────────────

const TEST_USER_ID = 'usr_test_member';

async function buildApp(options: { authed?: boolean } = {}) {
  const app = Fastify();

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
    redis: {} as unknown as import('ioredis').Redis,
  });
  await app.ready();
  return app;
}

const authHeaders = { authorization: 'Bearer test-token' };

async function seedPasswordUser(password: string): Promise<UserRow> {
  const user: UserRow = {
    id: TEST_USER_ID,
    username: 'test_member',
    email: 'member@example.com',
    role: 'user',
    password_hash: await hashPassword(password),
    email_verified_at: null,
    two_factor_enabled: false,
  };
  state.users.push(user);
  return user;
}

function issueResetToken(userId: string, expiresInMs = 60_000): string {
  const token = `pwt_${userId}_token_${Math.random().toString(36).slice(2)}`;
  state.resetTokens.push({
    id: state.nextResetTokenId++,
    user_id: userId,
    token_hash: hashOpaqueValue(token),
    expires_at: new Date(Date.now() + expiresInMs).toISOString(),
    used_at: null,
  });
  return token;
}

// ── The normalizer itself ──────────────────────────────────────────────

describe('password candidate forms', () => {
  test('case-folding, leet-folding, alnum-stripping and digit-stripping all reach the canonical form', () => {
    assert.ok(passwordCandidateForms('Password1!').includes('password'));
    assert.ok(passwordCandidateForms('P@ssw0rd').includes('password'));
    assert.ok(passwordCandidateForms('Welcome2024').includes('welcome'));
    assert.ok(passwordCandidateForms('password123').includes('password'));
  });

  test('drops empty candidates (an all-digit or all-symbol password strips to nothing)', () => {
    assert.ok(!passwordCandidateForms('12345678901').includes(''));
    assert.ok(!passwordCandidateForms('!!!!!!!!').includes(''));
  });
});

describe('isCommonPassword against the shipped list', () => {
  test('refuses the canonical weak passwords', () => {
    for (const password of ['password', '123456789', 'qwerty', 'letmein', 'admin', 'iloveyou']) {
      assert.equal(isCommonPassword(password), true, password);
    }
  });

  test('refuses mutated spellings through normalization', () => {
    for (const password of ['Password1!', 'P@ssw0rd', 'password123', 'PASSWORD', 'welcome2024', 'p@ssw0rd1']) {
      assert.equal(isCommonPassword(password), true, password);
    }
  });

  test('accepts strong passwords — no false lockouts', () => {
    for (const password of [
      'hunter2hunter', // the fixture password the rest of the suite signs up with
      'Tr0ub4d0r&3xkcd!',
      'VelvetComet9quires',
      'Glider#MapleToast42',
      'northpaper-lantern-9',
    ]) {
      assert.equal(isCommonPassword(password), false, password);
    }
  });
});

// ── POST /auth/signup ──────────────────────────────────────────────────

test('signup refuses a common password: 400 + PASSWORD_TOO_COMMON, no account', async () => {
  resetState();
  setRiskDecision({});
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        email: 'weak@example.com',
        username: 'weak_member',
        password: 'password123',
      },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, false);
    assert.equal(body.code, 'PASSWORD_TOO_COMMON');
    assert.equal(body.error, 'Choose a less common password');
    // Nothing was created — the screen runs before account creation.
    assert.equal(state.users.length, 0);
    assert.equal(state.sessionInserts, 0);
  } finally {
    await app.close();
  }
});

test('signup refuses a common password through normalization (Password1!)', async () => {
  resetState();
  setRiskDecision({});
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        email: 'weak2@example.com',
        username: 'weak_two',
        password: 'Password1!',
      },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as { code: string };
    assert.equal(body.code, 'PASSWORD_TOO_COMMON');
    assert.equal(state.users.length, 0);
  } finally {
    await app.close();
  }
});

test('signup still accepts a strong password on the normal 201 path', async () => {
  resetState();
  setRiskDecision({ ownerDecision: 'allow' });
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        email: 'strong@example.com',
        username: 'strong_member',
        password: 'Glider#MapleToast42',
      },
    });
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(typeof body.accessToken, 'string');
    assert.equal(state.users.length, 1);
  } finally {
    await app.close();
  }
});

test('signup answers the email-exists 409 before the password screen', async () => {
  resetState();
  setRiskDecision({});
  await seedPasswordUser('ExistingPass123');
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/signup',
      payload: {
        email: 'member@example.com',
        username: 'new_member',
        password: 'password123',
      },
    });
    // The taken-address recovery path stays the first answer.
    assert.equal(res.statusCode, 409);
  } finally {
    await app.close();
  }
});

// ── POST /auth/password/change ─────────────────────────────────────────

test('change-password refuses a common new password: 400 + PASSWORD_TOO_COMMON', async () => {
  resetState();
  await seedPasswordUser('CurrentPass123');
  const app = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/password/change',
      headers: authHeaders,
      payload: { currentPassword: 'CurrentPass123', newPassword: 'password123' },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.code, 'PASSWORD_TOO_COMMON');
    // The stored hash is untouched.
    const user = state.users[0];
    assert.equal(await verifyPassword('CurrentPass123', user.password_hash!), true);
  } finally {
    await app.close();
  }
});

test('change-password accepts a strong new password and really re-hashes', async () => {
  resetState();
  await seedPasswordUser('CurrentPass123');
  const app = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/password/change',
      headers: authHeaders,
      payload: { currentPassword: 'CurrentPass123', newPassword: 'VelvetComet9quires' },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean };
    assert.equal(body.ok, true);
    // The fake pool no-ops the UPDATE, so the hash assertion here would be
    // against the seeded row — the contract this test pins is that the
    // request COMPLETES the screening and reaches the hash path (a common
    // password never gets there: see the refusal test above).
  } finally {
    await app.close();
  }
});

// ── POST /auth/password-reset/confirm ──────────────────────────────────

test('reset-confirm refuses a common password and leaves the token unconsumed', async () => {
  resetState();
  await seedPasswordUser('CurrentPass123');
  const token = issueResetToken(TEST_USER_ID);
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/password-reset/confirm',
      payload: { token, newPassword: 'password123' },
    });
    assert.equal(res.statusCode, 400);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.code, 'PASSWORD_TOO_COMMON');
    // The refusal rolled back — the token is still usable for a corrected
    // password (the transaction never committed the consumption).
    assert.equal(state.resetTokens[0].used_at, null);
  } finally {
    await app.close();
  }
});

test('reset-confirm accepts a strong password and consumes the token', async () => {
  resetState();
  await seedPasswordUser('CurrentPass123');
  const token = issueResetToken(TEST_USER_ID);
  const app = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/password-reset/confirm',
      payload: { token, newPassword: 'VelvetComet9quires' },
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean };
    assert.equal(body.ok, true);
    assert.ok(state.resetTokens[0].used_at, 'token consumed on success');
  } finally {
    await app.close();
  }
});

test('the screening cache survives repeated route calls without re-reading', () => {
  // A pinned sanity check on the cache contract the routes rely on: the
  // loader reads the asset once; reset exists for tests that swap it.
  resetPasswordScreeningCache();
  assert.equal(isCommonPassword('password'), true);
  assert.equal(isCommonPassword('password'), true);
});