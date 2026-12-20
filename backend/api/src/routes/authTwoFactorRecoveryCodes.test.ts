/**
 * POST /auth/2fa/recovery-codes/regenerate — the backup-code vocabulary the
 * backend always had (generate-on-verify, validate-on-login/disable) finally
 * closed with a re-issue path that does NOT require disabling 2FA.
 *
 * Locks:
 *   - auth: unauthenticated is refused (401) — codes are minted only for the
 *     signed-in owner;
 *   - hold: a protected-change hold refuses the change (423), the same
 *     posture every other security mutation takes;
 *   - proof: no proof of the current factor is a 400 — session possession
 *     alone can never mint codes; a wrong/unknown recovery code is refused
 *     by the shared validator (401 RECOVERY_CODE_INVALID);
 *   - state: 2FA not enabled is a 409 — regenerating a set for a factor that
 *     is not on would fabricate a recovery surface;
 *   - one-time display + invalidation: the response carries the new codes;
 *     the old set is deleted in the SAME transaction the new set lands in
 *     (call order asserted), so a regenerated set never coexists with the
 *     old one. Proven end-to-end through the shipped consumers: after a
 *     successful regeneration the OLD code is rejected by /auth/2fa/disable
 *     and a NEW code is accepted — the invalidation is demonstrated through
 *     the real validator, not a re-implementation.
 *
 * Dialect: vitest, Fastify with a stateful fake pg pool (recovery-code rows
 * live in an in-memory store the fake mutates on DELETE/INSERT/consume), the
 * heavy auth-side libraries stubbed at their module boundaries. Run with:
 *   node node_modules/vitest/vitest.mjs run src/routes/authTwoFactorRecoveryCodes.test.ts
 */

import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

// ── Module-boundary stubs (the heavy auth import graph) ─────────────────
const holdState = vi.hoisted(() => ({ held: false }));

vi.mock('../lib/accountTakeoverService.js', () => ({
  isProtectedChangeHoldActive: async () => holdState.held,
}));
vi.mock('../lib/authEmail.js', () => ({
  sendAuthEmail: vi.fn(async () => ({ accepted: true })),
}));
vi.mock('../lib/fraudDetection.js', () => ({
  checkFraudNonBlocking: vi.fn(async () => ({ evaluationStatus: 'complete' })),
  generateDeviceFingerprint: vi.fn(() => ({ hash: 'test' })),
}));
vi.mock('../lib/metrics.js', () => ({
  recordUserSignup: vi.fn(),
}));
vi.mock('../lib/riskDecision.js', () => ({
  evaluateRisk: vi.fn(async () => ({ decision: 'allow' })),
  recordEntityLink: vi.fn(async () => ({ id: 1 })),
  recordExecution: vi.fn(async () => ({ id: 1 })),
}));
vi.mock('../lib/passwordScreening.js', () => ({
  isCommonPassword: vi.fn(async () => false),
}));
vi.mock('../lib/identityProviders.js', () => ({
  verifyGoogleIdentityToken: vi.fn(),
  verifyAppleIdentityToken: vi.fn(),
}));
vi.mock('../lib/passkeyService.js', () => ({
  generatePasskeyRegistrationOptions: vi.fn(),
  verifyPasskeyRegistration: vi.fn(),
  generatePasskeyAuthenticationOptions: vi.fn(),
  verifyPasskeyAuthentication: vi.fn(),
  generatePasskeyStepUpOptions: vi.fn(),
  verifyPasskeyStepUp: vi.fn(),
  listPasskeys: vi.fn(),
  renamePasskey: vi.fn(),
  removePasskey: vi.fn(),
}));
vi.mock('../lib/keyService.js', () => ({
  decryptJsonPayload: vi.fn(),
  encryptJsonPayload: vi.fn(),
}));
vi.mock('../lib/securityNotifications.js', () => ({
  queuePasswordChangedNotification: vi.fn(),
}));
vi.mock('../lib/referrals.js', () => ({
  attributeSignupToReferralCode: vi.fn(),
}));

// ── Fixtures ─────────────────────────────────────────────────────────────

const USER_ID = 'user-2fa';
const OLD_CODE = 'OLD1-OLD2-OLD3-OLD4';

/** The server hashes recovery codes as sha256 of the trimmed/uppercased
 *  code (hashOpaqueToken in lib/auth.ts). The fake store mirrors that so a
 *  seeded old code exercises the REAL validator comparison. */
const hashRecoveryCode = (code: string) =>
  crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');

interface RecoveryRow {
  id: number;
  user_id: string;
  code_hash: string;
  consumed_at: string | null;
}

function buildStatefulDb() {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const recoveryRows: RecoveryRow[] = [
    { id: 1, user_id: USER_ID, code_hash: hashRecoveryCode(OLD_CODE), consumed_at: null },
  ];
  let nextId = 100;

  /** The fake only needs { rows, rowCount }; pg's full result shape is noise here. */
  const result = <T extends QueryResultRow>(rows: unknown[], rowCount: number): QueryResult<T> =>
    ({ rows, rowCount } as unknown as QueryResult<T>);

  const client = {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      const trimmed = text.trim();

      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(trimmed)) {
        return result<T>([], 0);
      }

      if (trimmed.includes('FROM users')) {
        return result<T>([{
          id: USER_ID,
          username: 'twofa-user',
          email: 'twofa@example.com',
          role: 'user',
          password_hash: 'x',
          email_verified_at: new Date().toISOString(),
          two_factor_enabled: dbState.twoFactorEnabled,
        }], 1);
      }

      // validateRecoveryCodeForUser — SELECT ... FROM user_recovery_codes FOR UPDATE
      if (trimmed.includes('FROM user_recovery_codes') && trimmed.includes('SELECT')) {
        const row = recoveryRows.find(
          (r) => r.user_id === params?.[0] && r.code_hash === params?.[1] && !r.consumed_at,
        );
        return result<T>(row ? [row] : [], row ? 1 : 0);
      }

      // consume — UPDATE ... SET consumed_at
      if (trimmed.includes('UPDATE user_recovery_codes') && trimmed.includes('consumed_at')) {
        const row = recoveryRows.find((r) => r.id === params?.[0]);
        if (row) row.consumed_at = new Date().toISOString();
        return result<T>([], row ? 1 : 0);
      }

      // invalidate the old set — DELETE FROM user_recovery_codes WHERE user_id
      if (trimmed.includes('DELETE FROM user_recovery_codes')) {
        for (let i = recoveryRows.length - 1; i >= 0; i -= 1) {
          if (recoveryRows[i].user_id === params?.[0]) recoveryRows.splice(i, 1);
        }
        return result<T>([], 0);
      }

      // new set — INSERT INTO user_recovery_codes
      if (trimmed.includes('INSERT INTO user_recovery_codes')) {
        recoveryRows.push({
          id: nextId++,
          user_id: String(params?.[0]),
          code_hash: String(params?.[1]),
          consumed_at: null,
        });
        return result<T>([], 1);
      }

      return result<T>([], 0);
    },
    release: () => undefined,
  };

  const db = {
    async connect() {
      return client;
    },
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      return client.query<T>(text, params);
    },
  } as unknown as Pool & { __calls: typeof calls; __recoveryRows: RecoveryRow[] };

  return { db, calls, recoveryRows };
}

const dbState = { twoFactorEnabled: true };

async function buildApp() {
  const { db, calls, recoveryRows } = buildStatefulDb();
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    if (request.headers['x-test-user']) {
      (request as unknown as { authUser: { userId: string; role: string } }).authUser = {
        userId: USER_ID,
        role: 'user',
      };
    }
  });
  const { registerAuthRoutes } = await import('./auth.js');
  registerAuthRoutes({
    app,
    db,
    redis: {} as never,
  });
  await app.ready();
  return { app, db, calls, recoveryRows };
}

const authHeader = (authenticated: boolean) =>
  authenticated ? { 'x-test-user': USER_ID } : {};

beforeEach(() => {
  holdState.held = false;
  dbState.twoFactorEnabled = true;
});

describe('POST /auth/2fa/recovery-codes/regenerate', () => {
  it('refuses an unauthenticated caller — codes are minted only for the owner', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/2fa/recovery-codes/regenerate',
      headers: authHeader(false),
      payload: { recoveryCode: OLD_CODE },
    });
    expect(res.statusCode).toBe(401);
  });

  it('refuses while a protected-change hold is active', async () => {
    holdState.held = true;
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/2fa/recovery-codes/regenerate',
      headers: authHeader(true),
      payload: { recoveryCode: OLD_CODE },
    });
    expect(res.statusCode).toBe(423);
    expect(res.json()).toMatchObject({ code: 'PROTECTED_CHANGE_HELD' });
  });

  it('demands proof of the current factor — no proof is a 400', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/2fa/recovery-codes/regenerate',
      headers: authHeader(true),
      payload: {},
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: 'TWO_FACTOR_PROOF_REQUIRED' });
  });

  it('refuses when 2FA is not enabled — no fabricated recovery surface', async () => {
    dbState.twoFactorEnabled = false;
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/2fa/recovery-codes/regenerate',
      headers: authHeader(true),
      payload: { recoveryCode: OLD_CODE },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'TWO_FACTOR_NOT_ENABLED' });
  });

  it('refuses an unknown recovery code through the shared validator', async () => {
    const { app } = await buildApp();
    const res = await app.inject({
      method: 'POST',
      url: '/auth/2fa/recovery-codes/regenerate',
      headers: authHeader(true),
      payload: { recoveryCode: 'NOPE-NOPE-NOPE-NOPE' },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'RECOVERY_CODE_INVALID' });
  });

  it('re-issues the set once, deletes the old set in the same transaction, and the old codes die', async () => {
    const { app, calls, recoveryRows } = await buildApp();

    const res = await app.inject({
      method: 'POST',
      url: '/auth/2fa/recovery-codes/regenerate',
      headers: authHeader(true),
      payload: { recoveryCode: OLD_CODE },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json() as { ok: boolean; recoveryCodes: string[] };
    expect(body.ok).toBe(true);
    // The one-time display: eight freshly minted codes in the response.
    expect(body.recoveryCodes).toHaveLength(8);
    expect(new Set(body.recoveryCodes).size).toBe(8);

    // The old set is deleted and the new set inserted IN THE SAME REQUEST,
    // in that order — regeneration never leaves two live sets.
    const deleteIndex = calls.findIndex((c) => c.text.includes('DELETE FROM user_recovery_codes'));
    const firstInsertIndex = calls.findIndex((c) => c.text.includes('INSERT INTO user_recovery_codes'));
    expect(deleteIndex).toBeGreaterThan(-1);
    expect(firstInsertIndex).toBeGreaterThan(deleteIndex);
    const inserts = calls.filter((c) => c.text.includes('INSERT INTO user_recovery_codes'));
    expect(inserts).toHaveLength(8);

    // The store now holds exactly the eight new hashes; the old code's row
    // is gone (not merely consumed — deleted).
    const forUser = recoveryRows.filter((r) => r.user_id === USER_ID);
    expect(forUser).toHaveLength(8);
    expect(forUser.some((r) => r.code_hash === hashRecoveryCode(OLD_CODE))).toBe(false);
    expect(
      forUser.every((r) => body.recoveryCodes.map(hashRecoveryCode).includes(r.code_hash)),
    ).toBe(true);

    // End-to-end through the shipped consumer: the OLD code is now refused
    // by the real recovery-code validator on the disable path...
    const withOld = await app.inject({
      method: 'POST',
      url: '/auth/2fa/disable',
      headers: authHeader(true),
      payload: { recoveryCode: OLD_CODE },
    });
    expect(withOld.statusCode).toBe(401);
    expect(withOld.json()).toMatchObject({ code: 'RECOVERY_CODE_INVALID' });

    // ...and a NEW code is accepted (2FA genuinely stays usable — this run
    // disables it, which is the disable route's own contract).
    const withNew = await app.inject({
      method: 'POST',
      url: '/auth/2fa/disable',
      headers: authHeader(true),
      payload: { recoveryCode: body.recoveryCodes[0] },
    });
    expect(withNew.statusCode).toBe(200);
  });
});