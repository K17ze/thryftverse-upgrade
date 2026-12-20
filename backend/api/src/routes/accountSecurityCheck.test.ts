/**
 * GET /account-security/check — the guided security check (the
 * ACCOUNT_SAFETY_CHECK equivalent) evaluated from evidenced rows only.
 *
 * Locks:
 *   - auth: unauthenticated is refused (401) — the check evaluates ONE
 *     account's posture, the signed-in owner's;
 *   - every verdict is evidenced: a pass or finding carries the fact it was
 *     derived from (methods, counts, timestamps); a finding always carries
 *     a non-null evidence object;
 *   - unknowns never pass (§37.5 fail-closed): 2FA flag on with no factor
 *     row is unknown; backup codes with 2FA off are not-applicable-unknown;
 *     biometric sign-in — a device-local setting with no backend row — is
 *     unknown under EVERY state, never a pass;
 *   - every finding's remediation names a real fixing screen's route, and a
 *     finding with no in-app fix (no email on file, no phone on file)
 *     carries NO remediation rather than a dead path;
 *   - the co-own recurring worker's placeholder sessions are system
 *     machinery, not sign-ins, and never raise the unrecognised-device
 *     finding; revoked sessions never count;
 *   - the recent-activity window is honest: a new-device event older than
 *     30 days does not raise the finding.
 *
 * Dialect: vitest, Fastify with a stateful fake pg pool, the heavy route
 * dependencies stubbed at their module boundaries. deriveSessionPlatform
 * stays REAL — the check and the session inventory must share one platform
 * derivation (single source, lib/securityNotifications). Run with:
 *   node node_modules/vitest/vitest.mjs run src/routes/accountSecurityCheck.test.ts
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';

// ── Module-boundary stubs ───────────────────────────────────────────────
// accountTakeoverService imports db/pool.js (a real Pool at import time) —
// the module is replaced wholesale; the check endpoint uses none of it.

vi.mock('../lib/accountTakeoverService.js', () => ({
  declareCompromise: vi.fn(),
  getActiveCompromiseCase: vi.fn(),
  getCompromiseCase: vi.fn(),
  getSessionInventory: vi.fn(),
  revokeSuspiciousSessions: vi.fn(),
  startRecovery: vi.fn(),
  completeRecovery: vi.fn(),
}));
vi.mock('../lib/riskDecision.js', () => ({
  getUserSafeInterventionState: vi.fn(),
}));
vi.mock('../lib/authEmail.js', () => ({
  sendAuthEmail: vi.fn(),
}));
vi.mock('../lib/sms/smsProvider.js', () => ({
  sendSms: vi.fn(),
}));
vi.mock('../lib/keyService.js', () => ({
  decryptJsonPayload: vi.fn(),
}));
vi.mock('../lib/passkeyService.js', () => ({
  verifyPasskeyStepUp: vi.fn(),
}));
// NOT stubbed: lib/securityNotifications (deriveSessionPlatform), lib/totp,
// lib/totpGuard — the platform derivation under test must be the shipped one.

// ── Fake state ──────────────────────────────────────────────────────────

const USER_ID = 'user-check';

interface FakeState {
  users: Array<{
    id: string;
    email: string | null;
    phone: string | null;
    email_verified_at: string | null;
    two_factor_enabled: boolean;
  }>;
  totpFactors: Array<{ user_id: string; enabled: boolean; created_at: string }>;
  recoveryCodes: Array<{ user_id: string; consumed_at: string | null }>;
  passkeys: Array<{ user_id: string }>;
  sessions: Array<{ user_id: string; user_agent: string | null; revoked_at: string | null }>;
  events: Array<{ user_id: string; event_type: string; created_at: string }>;
}

const daysAgo = (days: number): string =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

/** A fully protected account — every check passable, zero findings. */
function protectedState(): FakeState {
  return {
    users: [{
      id: USER_ID,
      email: 'ada@example.com',
      phone: '+44123456789',
      email_verified_at: daysAgo(90),
      two_factor_enabled: true,
    }],
    totpFactors: [{ user_id: USER_ID, enabled: true, created_at: daysAgo(60) }],
    recoveryCodes: [
      { user_id: USER_ID, consumed_at: null },
      { user_id: USER_ID, consumed_at: null },
      { user_id: USER_ID, consumed_at: null },
      { user_id: USER_ID, consumed_at: null },
    ],
    passkeys: [{ user_id: USER_ID }],
    sessions: [
      { user_id: USER_ID, user_agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', revoked_at: null },
      { user_id: USER_ID, user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', revoked_at: null },
    ],
    events: [
      { user_id: USER_ID, event_type: 'security_password_changed', created_at: daysAgo(5) },
    ],
  };
}

let state: FakeState = protectedState();
const calls: Array<{ text: string; params?: unknown[] }> = [];

/** The fake only needs { rows, rowCount }; concrete row shapes cross the
 *  generic boundary through the cast, the same grammar the pg types allow. */
const result = <T extends QueryResultRow>(rows: readonly unknown[]): QueryResult<T> =>
  ({ rows, rowCount: rows.length }) as unknown as QueryResult<T>;

function buildDb() {
  return {
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      const trimmed = text.replace(/\s+/g, ' ').trim();

      if (trimmed.includes('FROM users')) {
        const rows = state.users.filter((u) => u.id === params?.[0]);
        return result<T>(rows);
      }
      if (trimmed.includes('FROM user_totp_factors')) {
        const rows = state.totpFactors.filter((r) => r.user_id === params?.[0]);
        return result<T>(rows);
      }
      if (trimmed.includes('AS unused') && trimmed.includes('FROM user_recovery_codes')) {
        const unused = state.recoveryCodes.filter(
          (r) => r.user_id === params?.[0] && r.consumed_at === null,
        ).length;
        return result<T>([{ unused }]);
      }
      if (trimmed.includes('AS enrolled') && trimmed.includes('FROM user_passkeys')) {
        const enrolled = state.passkeys.filter((r) => r.user_id === params?.[0]).length;
        return result<T>([{ enrolled }]);
      }
      if (trimmed.includes('FROM user_sessions')) {
        const rows = state.sessions.filter(
          (r) => r.user_id === params?.[0] && r.revoked_at === null,
        );
        return result<T>(rows);
      }
      if (trimmed.includes('FROM notification_events')) {
        const rows = state.events.filter((r) => r.user_id === params?.[0]);
        return result<T>(rows);
      }
      return result<T>([]);
    },
  } as unknown as Pool;
}

async function buildApp() {
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    if (request.headers['x-test-user']) {
      (request as unknown as { authUser: { userId: string; role: string } }).authUser = {
        userId: USER_ID,
        role: 'user',
      };
    }
  });
  const { registerAccountSecurityRoutes } = await import('./accountSecurity.js');
  registerAccountSecurityRoutes({ app, db: buildDb(), redis: {} as never });
  await app.ready();
  return app;
}

async function runCheck(app: Awaited<ReturnType<typeof buildApp>>, authenticated = true) {
  return app.inject({
    method: 'GET',
    url: '/account-security/check',
    headers: authenticated ? { 'x-test-user': USER_ID } : {},
  });
}

interface CheckBody {
  ok: boolean;
  checkedAt?: string;
  checks?: Array<{
    id: string;
    status: 'pass' | 'finding' | 'unknown';
    evidence: Record<string, unknown> | null;
    unknownReason?: string;
    remediation: { route: string } | null;
  }>;
}

const checkOf = (body: CheckBody, id: string) => {
  const check = body.checks?.find((c) => c.id === id);
  expect(check, `check ${id} missing from the response`).toBeDefined();
  return check!;
};

beforeEach(() => {
  state = protectedState();
  calls.length = 0;
});

describe('GET /account-security/check', () => {
  it('refuses an unauthenticated caller — the check evaluates the owner\u2019s own posture', async () => {
    const app = await buildApp();
    const res = await runCheck(app, false);
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'UNAUTHORIZED' });
    // No rows were even read for an anonymous caller.
    expect(calls).toHaveLength(0);
  });

  it('passes every evidenced check on a protected account, each with its fact', async () => {
    const app = await buildApp();
    const res = await runCheck(app);
    expect(res.statusCode).toBe(200);
    const body = res.json() as CheckBody;
    expect(body.ok).toBe(true);
    expect(typeof body.checkedAt).toBe('string');

    const twoFactor = checkOf(body, 'two_factor');
    expect(twoFactor.status).toBe('pass');
    expect(twoFactor.evidence).toMatchObject({ methods: ['totp'] });

    const backup = checkOf(body, 'backup_codes');
    expect(backup.status).toBe('pass');
    expect(backup.evidence).toMatchObject({ unusedCodes: 4 });

    const email = checkOf(body, 'email');
    expect(email.status).toBe('pass');
    expect(email.evidence).toMatchObject({ present: true });

    const phone = checkOf(body, 'phone');
    expect(phone.status).toBe('pass');
    expect(phone.evidence).toMatchObject({ present: true });

    const passkeys = checkOf(body, 'passkeys');
    expect(passkeys.status).toBe('pass');
    expect(passkeys.evidence).toMatchObject({ enrolled: 1 });

    const devices = checkOf(body, 'sign_in_devices');
    expect(devices.status).toBe('pass');
    expect(devices.evidence).toMatchObject({ activeSessions: 2, unrecognised: 0 });

    const events = checkOf(body, 'recent_security_events');
    expect(events.status).toBe('pass');
    expect(events.evidence).toMatchObject({ newDeviceLogins: 0 });
    expect(events.evidence?.passwordChangedAt).toBeTruthy();

    // Nothing on a protected account is a finding.
    expect(body.checks?.some((c) => c.status === 'finding')).toBe(false);
  });

  it('returns the full stable check list with a verdict for every id', async () => {
    const app = await buildApp();
    const res = await runCheck(app);
    const body = res.json() as CheckBody;
    expect(body.checks?.map((c) => c.id)).toEqual([
      'two_factor',
      'backup_codes',
      'email',
      'phone',
      'passkeys',
      'biometric_login',
      'sign_in_devices',
      'recent_security_events',
    ]);
    for (const check of body.checks ?? []) {
      expect(['pass', 'finding', 'unknown']).toContain(check.status);
      // A finding is never evidenced by nothing; an unknown is never
      // evidenced by a fabricated fact.
      if (check.status === 'finding') expect(check.evidence).not.toBeNull();
      if (check.status === 'unknown') {
        expect(check.evidence).toBeNull();
        expect(check.unknownReason).toBeTruthy();
      }
    }
  });

  it('reports 2FA off as a finding routed to the 2FA screen, and the codes as not applicable', async () => {
    state.users[0].two_factor_enabled = false;
    const app = await buildApp();
    const res = await runCheck(app);
    const body = res.json() as CheckBody;

    const twoFactor = checkOf(body, 'two_factor');
    expect(twoFactor.status).toBe('finding');
    expect(twoFactor.remediation).toEqual({ route: '/security/two-factor' });

    // With 2FA off the code set is meaningless — neither pass nor finding.
    const backup = checkOf(body, 'backup_codes');
    expect(backup.status).toBe('unknown');
    expect(backup.unknownReason).toBe('not_applicable');
    expect(backup.remediation).toBeNull();
  });

  it('never passes the 2FA flag when no factor row backs it — inconsistent state is unknown', async () => {
    state.totpFactors = [];
    const app = await buildApp();
    const res = await runCheck(app);
    const body = res.json() as CheckBody;

    const twoFactor = checkOf(body, 'two_factor');
    expect(twoFactor.status).toBe('unknown');
    expect(twoFactor.unknownReason).toBe('inconsistent_state');
    expect(twoFactor.evidence).toBeNull();
    expect(twoFactor.status).not.toBe('pass');
  });

  it('counts only unconsumed backup codes — a depleted set is a finding routed to regeneration', async () => {
    // All codes consumed: the set is depleted.
    state.recoveryCodes = state.recoveryCodes.map((r) => ({ ...r, consumed_at: daysAgo(10) }));
    const app = await buildApp();

    const res = await runCheck(app);
    const body = res.json() as CheckBody;
    const backup = checkOf(body, 'backup_codes');
    expect(backup.status).toBe('finding');
    expect(backup.evidence).toMatchObject({ unusedCodes: 0 });
    expect(backup.remediation).toEqual({ route: '/security/two-factor' });

    // One fresh code flips it back to a pass — the count is the row truth.
    state = protectedState();
    state.recoveryCodes = [
      ...state.recoveryCodes.slice(0, 3).map((r) => ({ ...r, consumed_at: daysAgo(2) })),
      { user_id: USER_ID, consumed_at: null },
    ];
    const res2 = await runCheck(app);
    const backup2 = checkOf(res2.json() as CheckBody, 'backup_codes');
    expect(backup2.status).toBe('pass');
    expect(backup2.evidence).toMatchObject({ unusedCodes: 1 });
  });

  it('email: verified passes, unverified routes to Verification, absent states the fact with no dead path', async () => {
    // Unverified.
    state.users[0].email_verified_at = null;
    let app = await buildApp();
    let body = (await runCheck(app)).json() as CheckBody;
    let email = checkOf(body, 'email');
    expect(email.status).toBe('finding');
    expect(email.remediation).toEqual({ route: '/verification' });

    // No address on file — nothing in the app adds one, so no remediation.
    state = protectedState();
    state.users[0].email = null;
    state.users[0].email_verified_at = null;
    app = await buildApp();
    body = (await runCheck(app)).json() as CheckBody;
    email = checkOf(body, 'email');
    expect(email.status).toBe('finding');
    expect(email.evidence).toMatchObject({ present: false });
    expect(email.remediation).toBeNull();
  });

  it('phone: on file passes; absent is an honest finding with no remediation', async () => {
    state.users[0].phone = null;
    const app = await buildApp();
    const body = (await runCheck(app)).json() as CheckBody;
    const phone = checkOf(body, 'phone');
    expect(phone.status).toBe('finding');
    expect(phone.evidence).toMatchObject({ present: false });
    // No native screen sets a phone — a remediation link here would be a
    // dead control (§11), so the finding states the fact and stops.
    expect(phone.remediation).toBeNull();
  });

  it('passkeys: enrolled rows pass with the count; none routes to the security screen', async () => {
    state.passkeys = [];
    let app = await buildApp();
    let body = (await runCheck(app)).json() as CheckBody;
    let passkeys = checkOf(body, 'passkeys');
    expect(passkeys.status).toBe('finding');
    expect(passkeys.remediation).toEqual({ route: '/account-security' });

    state = protectedState();
    state.passkeys = [{ user_id: USER_ID }, { user_id: USER_ID }];
    app = await buildApp();
    body = (await runCheck(app)).json() as CheckBody;
    passkeys = checkOf(body, 'passkeys');
    expect(passkeys.status).toBe('pass');
    expect(passkeys.evidence).toMatchObject({ enrolled: 2 });
  });

  it('biometric sign-in is unknown under every state — no backend row exists to evidence it', async () => {
    // The strongest possible account still cannot evidence a device-local
    // setting: unknown, never a pass (§37.5).
    const app = await buildApp();
    const body = (await runCheck(app)).json() as CheckBody;
    const biometric = checkOf(body, 'biometric_login');
    expect(biometric.status).toBe('unknown');
    expect(biometric.unknownReason).toBe('not_visible_to_server');
    expect(biometric.evidence).toBeNull();
    expect(biometric.remediation).toBeNull();

    // And with everything else torn down it is still the same honest unknown.
    state = {
      users: [{ ...protectedState().users[0], email: null, phone: null, email_verified_at: null, two_factor_enabled: false }],
      totpFactors: [],
      recoveryCodes: [],
      passkeys: [],
      sessions: [],
      events: [],
    };
    const app2 = await buildApp();
    const body2 = (await runCheck(app2)).json() as CheckBody;
    expect(checkOf(body2, 'biometric_login').status).toBe('unknown');
  });

  it('flags active sessions on unrecognised platforms — but never the co-own worker or revoked sessions', async () => {
    // An exotic/absent UA is an unrecognised sign-in.
    state.sessions.push({ user_id: USER_ID, user_agent: 'curl/8.4.0', revoked_at: null });
    let app = await buildApp();
    let body = (await runCheck(app)).json() as CheckBody;
    let devices = checkOf(body, 'sign_in_devices');
    expect(devices.status).toBe('finding');
    expect(devices.evidence).toMatchObject({ unrecognised: 1 });
    expect(devices.remediation).toEqual({ route: '/account-security' });

    // The co-own recurring worker's placeholder session is system machinery —
    // not a sign-in, and never a finding.
    state = protectedState();
    state.sessions.push({ user_id: USER_ID, user_agent: 'co-own-recurring-worker', revoked_at: null });
    app = await buildApp();
    body = (await runCheck(app)).json() as CheckBody;
    devices = checkOf(body, 'sign_in_devices');
    expect(devices.status).toBe('pass');
    expect(devices.evidence).toMatchObject({ unrecognised: 0 });

    // A revoked unrecognised session no longer exists — it does not count.
    state = protectedState();
    state.sessions.push({ user_id: USER_ID, user_agent: 'curl/8.4.0', revoked_at: daysAgo(1) });
    app = await buildApp();
    body = (await runCheck(app)).json() as CheckBody;
    devices = checkOf(body, 'sign_in_devices');
    expect(devices.status).toBe('pass');
  });

  it('raises recent new-device sign-ins inside the 30-day window and ignores older ones', async () => {
    // A recent new-device event (the wave-96 detection ledger) is a finding.
    state.events.unshift({
      user_id: USER_ID,
      event_type: 'security_new_device_login',
      created_at: daysAgo(3),
    });
    let app = await buildApp();
    let body = (await runCheck(app)).json() as CheckBody;
    let events = checkOf(body, 'recent_security_events');
    expect(events.status).toBe('finding');
    expect(events.evidence).toMatchObject({ newDeviceLogins: 1 });
    expect(events.remediation).toEqual({ route: '/account-security' });

    // The same event older than the window is history, not a current finding.
    state = protectedState();
    state.events.unshift({
      user_id: USER_ID,
      event_type: 'security_new_device_login',
      created_at: daysAgo(60),
    });
    app = await buildApp();
    body = (await runCheck(app)).json() as CheckBody;
    events = checkOf(body, 'recent_security_events');
    expect(events.status).toBe('pass');
    expect(events.evidence).toMatchObject({ newDeviceLogins: 0 });
  });

  it('fails honestly when the user row is gone — no verdicts about an account with no rows', async () => {
    state.users = [];
    const app = await buildApp();
    const res = await runCheck(app);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
  });
});