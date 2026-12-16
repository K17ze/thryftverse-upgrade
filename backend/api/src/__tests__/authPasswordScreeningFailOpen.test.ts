// Password-screening fail-open contract — the posture when the screening
// machinery itself breaks.
//
// The real passwordScreening module only throws when its shipped asset is
// missing or malformed, so this file stubs the module through the ESM
// load-hook harness (the authSignupNextAction pattern) with an implementation
// that always throws. What the three password-creation routes must do then:
//
//   1. log the failure (warn — visible to operators, silent to users), and
//   2. fail OPEN — the signup / change / reset proceeds exactly as if the
//      screen had passed. A broken screening asset must never lock every
//      new password out; that is the same posture as the password-reset
//      per-email budget (audit P1-2): degrade, log, never block.
//
// The companion file authPasswordScreening.test.ts pins the screening
// behavior itself against the real module.

import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { register } from 'node:module';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

process.env.AUTH_PASSWORD_HASH_COST = '4';

// ── Module stubs (ESM load hooks) ──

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

// The screening stub: every call throws, simulating an unreadable asset.
const passwordScreeningStub = `
export function isCommonPassword() {
  throw new Error('simulated screening asset failure');
}
export function passwordCandidateForms() {
  return [];
}
export function resetPasswordScreeningCache() {}
`;

const stubModule = (source: string) =>
  `return { format: 'module', source: ${JSON.stringify(source)}, shortCircuit: true };`;

const loaderSource = `
export async function load(url, context, nextLoad) {
  if (url.includes('/lib/riskDecision')) { ${stubModule(riskDecisionStub)} }
  if (url.includes('/lib/authEmail')) { ${stubModule(authEmailStub)} }
  if (url.includes('/lib/fraudDetection')) { ${stubModule(fraudDetectionStub)} }
  if (url.includes('/lib/metrics')) { ${stubModule(metricsStub)} }
  if (url.includes('/lib/passwordScreening')) { ${stubModule(passwordScreeningStub)} }
  return nextLoad(url, context);
}
`;

const loaderUrl = 'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64');
register(loaderUrl, import.meta.url);

const { registerAuthRoutes } = await import('../routes/auth.js');
const { db } = await import('../db/pool.js');
const { hashPassword, hashOpaqueValue } = await import('../lib/auth.js');
const Fastify = (await import('fastify')).default;

// ── Stateful fake database (trimmed to the three routes' surface) ──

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

const state = {
  users: [] as UserRow[],
  resetTokens: [] as ResetTokenRow[],
  nextResetTokenId: 1,
};

function resetState() {
  state.users = [];
  state.resetTokens = [];
  state.nextResetTokenId = 1;
  (globalThis as Record<string, unknown>).__authRiskDecision = {
    decisionId: 'dec_test',
    ownerDecision: 'allow',
    evaluationStatus: 'complete',
  };
  delete (globalThis as Record<string, unknown>).__sentEmails;
}

const norm = (value: string) => value.trim().toLowerCase();

function fakeQuery(text: string, params: unknown[]): { rows: QueryResultRow[]; rowCount: number } {
  const t = text.replace(/\s+/g, ' ').trim();

  if (t === 'BEGIN' || t === 'COMMIT' || t === 'ROLLBACK') {
    return { rows: [], rowCount: 0 };
  }
  if (t.includes('FROM users') && t.includes('WHERE LOWER(email)')) {
    const email = norm(String(params[0]));
    const rows = state.users.filter((u) => u.email && norm(u.email) === email);
    return { rows: rows.map((u) => ({ id: u.id })), rowCount: rows.length };
  }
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
  if (t.includes('FROM users') && t.includes('WHERE id =')) {
    const user = state.users.find((u) => u.id === params[0]);
    return { rows: user ? [user] : [], rowCount: user ? 1 : 0 };
  }
  if (t.startsWith('INSERT INTO user_sessions')) {
    return { rows: [], rowCount: 1 };
  }
  if (t.startsWith('INSERT INTO refresh_tokens')) {
    return { rows: [], rowCount: 1 };
  }
  if (t.includes('UPDATE users') && t.includes('last_login_at')) {
    return { rows: [], rowCount: 1 };
  }
  if (t.includes('FROM password_reset_tokens') && t.includes('WHERE token_hash')) {
    const row = state.resetTokens.find((r) => r.token_hash === params[0]);
    return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
  }
  if (t.includes('UPDATE password_reset_tokens') && t.includes('used_at = NOW()') && t.includes('WHERE id =')) {
    const row = state.resetTokens.find((r) => r.id === params[0]);
    if (row) row.used_at = new Date().toISOString();
    return { rows: [], rowCount: 1 };
  }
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

// ── App builder with a log-capturing stream ──

const TEST_USER_ID = 'usr_test_member';
const authHeaders = { authorization: 'Bearer test-token' };

async function buildApp(options: { authed?: boolean } = {}) {
  const logLines: string[] = [];
  const app = Fastify({
    logger: {
      level: 'warn',
      stream: {
        write: (message: string) => {
          logLines.push(message);
        },
      },
    },
  });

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
  return { app, logLines };
}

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

function issueResetToken(userId: string): string {
  const token = `pwt_${userId}_token_${Math.random().toString(36).slice(2)}`;
  state.resetTokens.push({
    id: state.nextResetTokenId++,
    user_id: userId,
    token_hash: hashOpaqueValue(token),
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    used_at: null,
  });
  return token;
}

// ── The three password-creation routes fail open ──

test('signup fails open when screening throws: common password still creates the account', async () => {
  resetState();
  const { app, logLines } = await buildApp();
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
    assert.equal(res.statusCode, 201);
    const body = res.json() as Record<string, unknown>;
    assert.equal(body.ok, true);
    assert.equal(state.users.length, 1);
    // The failure is logged, not hidden — operators can see the screen broke.
    assert.ok(
      logLines.some((line) => line.includes('Password screening failed')),
      'expected a warn log for the failed screening',
    );
  } finally {
    await app.close();
  }
});

test('change-password fails open when screening throws', async () => {
  resetState();
  await seedPasswordUser('CurrentPass123');
  const { app } = await buildApp({ authed: true });
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/password/change',
      headers: authHeaders,
      payload: { currentPassword: 'CurrentPass123', newPassword: 'password123' },
    });
    // Not the screening refusal — the request proceeded past the broken screen.
    assert.notEqual(res.statusCode, 400);
    const body = res.json() as { ok: boolean };
    assert.equal(body.ok, true);
  } finally {
    await app.close();
  }
});

test('reset-confirm fails open when screening throws and consumes the token', async () => {
  resetState();
  await seedPasswordUser('CurrentPass123');
  const token = issueResetToken(TEST_USER_ID);
  const { app } = await buildApp();
  try {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/password-reset/confirm',
      payload: { token, newPassword: 'password123' },
    });
    assert.notEqual(res.statusCode, 400);
    const body = res.json() as { ok: boolean };
    assert.equal(body.ok, true);
    assert.ok(state.resetTokens[0].used_at, 'token consumed on the fail-open success');
  } finally {
    await app.close();
  }
});