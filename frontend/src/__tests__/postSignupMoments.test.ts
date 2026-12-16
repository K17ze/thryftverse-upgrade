/**
 * The post-signup first-run moments — identity completion and the security
 * nudge (item 4 / item 6).
 *
 * The contract under test:
 *
 *   1. The auth service arms both moments from the backend's honest
 *      `accountCreated` flag — at the boundary that owns the creation
 *      facts, where the session is persisted. A returning sign-in carries
 *      no flag and arms nothing: the moments fire at creation, never on
 *      every sign-in.
 *   2. The security nudge arms for EVERY newly created account (the
 *      email/password path chose a handle but still has no 2FA); the
 *      identity completion arms for PASSWORDLESS creations only — those
 *      carry the machine-seeded handle and possibly no provider name.
 *   3. The identity-completion record is one-shot per account: skipping
 *      or saving marks it done; it never resurfaces.
 *   4. The nudge ledger is per-account: a dismissal on one account never
 *      silences another's.
 *   5. Apple's first-auth fullName rides the wire (composed by the SDK's
 *      formatFullName at the call site — this test pins the service's
 *      forwarding).
 *
 * Harness: the signupOutcomeContract pattern — the apiClient transport is
 * mocked, the real service runs, and the assertions are on what gets
 * persisted and armed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiClientMock = vi.hoisted(() => ({
  fetchJson: vi.fn(),
  getAuthSession: vi.fn(),
  setAuthSession: vi.fn(() => Promise.resolve()),
  clearAuthSession: vi.fn(() => Promise.resolve()),
}));

vi.mock('../lib/apiClient', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../lib/apiClient')>();
  return {
    ...mod,
    fetchJson: apiClientMock.fetchJson,
    getAuthSession: apiClientMock.getAuthSession,
    setAuthSession: apiClientMock.setAuthSession,
    clearAuthSession: apiClientMock.clearAuthSession,
  };
});

import {
  signupWithPassword,
  loginWithGoogleIdToken,
  loginWithAppleIdentityToken,
  consumeMagicLink,
  verifyEmailOtp,
} from '../services/authApi';
import {
  armIdentityCompletion,
  getActiveIdentityCompletion,
  completeIdentityCompletion,
  clearIdentityCompletion,
} from '../services/identityCompletion';
import {
  armSecurityNudge,
  isSecurityNudgeArmed,
  isSecurityNudgeDismissed,
  dismissSecurityNudge,
  clearSecurityNudge,
} from '../services/securityNudge';

const USER = {
  id: 'usr_new_member',
  username: 'member_3f9a2c',
  email: null,
  role: 'user' as const,
  emailVerified: true,
  twoFactorEnabled: false,
};

const SESSION_FIELDS = {
  accessToken: 'atk_value',
  refreshToken: 'rft_value',
  accessTokenExpiresInSeconds: 900,
  refreshTokenExpiresAt: '2026-12-16T00:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  clearIdentityCompletion(USER.id);
  clearSecurityNudge(USER.id);
  clearSecurityNudge('usr_other_member');
});

describe('the identity-completion ledger', () => {
  it('arms with the seeded handle and the provider name, and reports it back', () => {
    armIdentityCompletion({
      userId: USER.id,
      username: USER.username,
      providerDisplayName: 'Marie Curie',
    });
    const active = getActiveIdentityCompletion(USER.id);
    expect(active?.username).toBe('member_3f9a2c');
    expect(active?.providerDisplayName).toBe('Marie Curie');
  });

  it('is one-shot per account — completing retires it forever', () => {
    armIdentityCompletion({ userId: USER.id, username: USER.username, providerDisplayName: null });
    completeIdentityCompletion(USER.id);
    expect(getActiveIdentityCompletion(USER.id)).toBeNull();
  });

  it('scopes by account — another account never sees this arm', () => {
    armIdentityCompletion({ userId: USER.id, username: USER.username, providerDisplayName: null });
    expect(getActiveIdentityCompletion('usr_other_member')).toBeNull();
  });
});

describe('the security-nudge ledger', () => {
  it('arms and dismisses per account', () => {
    armSecurityNudge(USER.id);
    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
    expect(isSecurityNudgeDismissed(USER.id)).toBe(false);

    dismissSecurityNudge(USER.id);
    expect(isSecurityNudgeDismissed(USER.id)).toBe(true);
    // The arm survives the dismissal — the ledger records both facts.
    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
  });

  it('a dismissal on one account never silences another', () => {
    armSecurityNudge(USER.id);
    armSecurityNudge('usr_other_member');
    dismissSecurityNudge(USER.id);
    expect(isSecurityNudgeDismissed('usr_other_member')).toBe(false);
  });
});

describe('authApi arming — the creation facts at the session boundary', () => {
  it('passwordless creation arms both moments with the provider name', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
      accountCreated: true,
      providerDisplayName: 'Marie Curie',
    });

    await loginWithGoogleIdToken('google_token_value_1234567890');

    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
    const arm = getActiveIdentityCompletion(USER.id);
    expect(arm?.username).toBe('member_3f9a2c');
    expect(arm?.providerDisplayName).toBe('Marie Curie');
  });

  it('a passwordless creation with no provider name arms honestly with null', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
      accountCreated: true,
      providerDisplayName: null,
    });

    await loginWithAppleIdentityToken('apple_token_value_1234567890');

    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
    expect(getActiveIdentityCompletion(USER.id)?.providerDisplayName).toBeNull();
  });

  it('email/password creation arms the security nudge only — the handle was chosen', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: { ...USER, username: 'chosen_handle' },
      ...SESSION_FIELDS,
      accountCreated: true,
    });

    await signupWithPassword({
      username: 'chosen_handle',
      email: 'new@example.com',
      password: 'hunter2hunter',
      acceptedTerms: true,
    });

    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
    expect(getActiveIdentityCompletion(USER.id)).toBeNull();
    // The form's checkbox rides the wire as the explicit assertion — the
    // backend records what it can evidence, never what it assumes.
    const [, options] = apiClientMock.fetchJson.mock.calls[0] as [string, { body: string }];
    expect((JSON.parse(options.body) as Record<string, unknown>).acceptedTerms).toBe(true);
  });

  it('a RETURNING sign-in arms nothing — no flag, no moments', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
    });

    await loginWithGoogleIdToken('google_token_value_1234567890');

    expect(isSecurityNudgeArmed(USER.id)).toBe(false);
    expect(getActiveIdentityCompletion(USER.id)).toBeNull();
  });

  it('magic-link creation arms both moments', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
      accountCreated: true,
    });

    await consumeMagicLink({ token: 'magic_link_token_value_1234' });

    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
    expect(getActiveIdentityCompletion(USER.id)).not.toBeNull();
  });

  it('OTP creation arms both moments', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
      accountCreated: true,
    });

    await verifyEmailOtp({ challengeId: 'otp_challenge_id_value_1', code: '123456' });

    expect(isSecurityNudgeArmed(USER.id)).toBe(true);
    expect(getActiveIdentityCompletion(USER.id)).not.toBeNull();
  });

  it('Apple forwards the first-auth fullName on the wire', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
      accountCreated: true,
      providerDisplayName: 'Marie Curie',
    });

    await loginWithAppleIdentityToken('apple_token_value_1234567890', 'nonce_value_1234567890', 'Marie Curie');

    expect(apiClientMock.fetchJson).toHaveBeenCalledWith(
      '/auth/oauth/apple',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          identityToken: 'apple_token_value_1234567890',
          nonce: 'nonce_value_1234567890',
          fullName: 'Marie Curie',
        }),
      }),
      expect.anything(),
    );
  });

  it('Apple without a fullName (a returning sign-in) sends no name — never fabricated', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
    });

    await loginWithAppleIdentityToken('apple_token_value_1234567890');

    const call = apiClientMock.fetchJson.mock.calls[0];
    const body = JSON.parse((call[1] as { body: string }).body) as Record<string, unknown>;
    expect('fullName' in body).toBe(false);
  });
});