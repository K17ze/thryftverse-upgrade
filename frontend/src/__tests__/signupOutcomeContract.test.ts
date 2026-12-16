import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The signup outcome contract — the risk engine's four decisions must
 * reach the user honestly, and a session must never be persisted without
 * tokens.
 *
 * The bug this locks shut: signupWithPassword checked only `ok === true`
 * and persisted the payload unconditionally, then SignUpScreen entered
 * MainTabs. On manual_review the user was "logged in" with
 * accessToken undefined — every later call 401s with no explanation (a
 * fabricated login state, §11). On step_up the user got unrestricted
 * access with the verify_email nextAction ignored.
 *
 * Harness: the authFailureAttribution pattern — the apiClient transport
 * is mocked, the real service runs, and the assertions are on what gets
 * persisted and what the screen receives.
 */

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

import { ApiRequestError } from '../lib/apiClient';
import {
  signupWithPassword,
  requestEmailVerification,
  confirmEmailVerification,
  fetchAuthMeUser,
} from '../services/authApi';

const USER = {
  id: 'usr_1',
  username: 'newbie',
  email: 'newbie@example.com',
  role: 'user',
  emailVerified: false,
  twoFactorEnabled: false,
};

const SESSION_FIELDS = {
  accessToken: 'atk_value',
  refreshToken: 'rft_value',
  accessTokenExpiresInSeconds: 900,
  refreshTokenExpiresAt: '2026-12-16T00:00:00.000Z',
};

const SIGNUP_INPUT = { username: 'newbie', email: 'newbie@example.com', password: 'hunter22' };

describe('signup outcome branching — the four honest outcomes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('allow: persists the session and reports outcome allow', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({ ok: true, user: USER, ...SESSION_FIELDS });

    const result = await signupWithPassword(SIGNUP_INPUT);

    expect(result).toEqual({
      outcome: 'allow',
      user: USER,
      storeUser: { id: USER.id, username: USER.username, avatar: null },
    });
    expect(apiClientMock.setAuthSession).toHaveBeenCalledWith(
      expect.objectContaining({ accessToken: SESSION_FIELDS.accessToken, refreshToken: SESSION_FIELDS.refreshToken }),
    );
  });

  it('step_up: persists the real session and reports outcome verify_email', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      ...SESSION_FIELDS,
      nextAction: { type: 'verify_email', route: '/auth/verify-email' },
    });

    const result = await signupWithPassword(SIGNUP_INPUT);

    expect(result.outcome).toBe('verify_email');
    expect('storeUser' in result).toBe(true);
    expect(apiClientMock.setAuthSession).toHaveBeenCalledOnce();
  });

  it('account_under_review: never persists a session — the body has no tokens', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: USER,
      nextAction: { type: 'account_under_review', route: '/support' },
    });

    const result = await signupWithPassword(SIGNUP_INPUT);

    expect(result.outcome).toBe('account_under_review');
    // The fabricated-login lock: nothing was stored, and no store user
    // is handed back that a screen could "log in" with.
    expect(apiClientMock.setAuthSession).not.toHaveBeenCalled();
    expect('storeUser' in result).toBe(false);
  });

  it('denied: the 403 rejects with the typed nextAction and persists nothing', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (403)', 403, {
        ok: false,
        error: 'We are unable to create an account at this time. Please contact support if you believe this is an error.',
        nextAction: { type: 'denied', route: '/support' },
      }),
    );

    const promise = signupWithPassword(SIGNUP_INPUT);

    await expect(promise).rejects.toMatchObject({
      status: 403,
      nextAction: { type: 'denied', route: '/support' },
    });
    expect(apiClientMock.setAuthSession).not.toHaveBeenCalled();
  });

  it('a taken email keeps the server reason for the log-in recovery path', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (409)', 409, {
        ok: false,
        error: 'An account with this email already exists',
      }),
    );

    await expect(signupWithPassword(SIGNUP_INPUT)).rejects.toThrow(
      'An account with this email already exists',
    );
    expect(apiClientMock.setAuthSession).not.toHaveBeenCalled();
  });

  it('a rate-limited signup is attributed as rate-limited, not as a generic failure', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (429)', 429, { error: 'Too Many Requests' }),
    );

    await expect(signupWithPassword(SIGNUP_INPUT)).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
  });

  it('a request that never reached the server is a network failure', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Network request failed for https://api.test/auth/signup', undefined),
    );

    await expect(signupWithPassword(SIGNUP_INPUT)).rejects.toMatchObject({
      code: 'NETWORK_UNREACHABLE',
      status: undefined,
    });
  });

  it('a malformed token-less "success" is refused, never persisted as a session', async () => {
    // Not a shape the shipped backend emits — the guard exists so a
    // future contract drift cannot reintroduce the fabricated login.
    apiClientMock.fetchJson.mockResolvedValueOnce({ ok: true, user: USER });

    await expect(signupWithPassword(SIGNUP_INPUT)).rejects.toThrow();
    expect(apiClientMock.setAuthSession).not.toHaveBeenCalled();
  });

  it('signup submits with zero retries — an auth endpoint fails fast', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({ ok: true, user: USER, ...SESSION_FIELDS });

    await signupWithPassword(SIGNUP_INPUT);

    expect(apiClientMock.fetchJson).toHaveBeenCalledWith(
      '/auth/signup',
      expect.objectContaining({ method: 'POST' }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });
});

describe('email-verification services — the completion path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('requestEmailVerification posts to the authenticated request endpoint', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      message: 'A verification link has been sent to your email address.',
    });

    const result = await requestEmailVerification();

    expect(result.message).toBe('A verification link has been sent to your email address.');
    expect(result.alreadyVerified).toBe(false);
    expect(apiClientMock.fetchJson).toHaveBeenCalledWith(
      '/auth/verify-email/request',
      expect.objectContaining({ method: 'POST' }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });

  it('an already-verified address answers honestly without pretending to send', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      alreadyVerified: true,
      message: 'Your email address is already verified.',
    });

    const result = await requestEmailVerification();

    expect(result.alreadyVerified).toBe(true);
  });

  it('a rate-limited send keeps the rate-limit code for honest feedback', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (429)', 429, { error: 'Too Many Requests' }),
    );

    await expect(requestEmailVerification()).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
    });
  });

  it('confirmEmailVerification reports the verified flag', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      emailVerified: true,
      message: 'Email address verified',
    });

    const result = await confirmEmailVerification('evf_token_value');

    expect(result.emailVerified).toBe(true);
    expect(apiClientMock.fetchJson).toHaveBeenCalledWith(
      '/auth/verify-email/confirm',
      expect.objectContaining({ method: 'POST' }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });

  it('a rejected token surfaces its code so the screen offers recovery', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (400)', 400, {
        ok: false,
        error: 'Verification link is invalid or expired',
        code: 'EMAIL_VERIFICATION_INVALID',
      }),
    );

    await expect(confirmEmailVerification('evf_expired')).rejects.toMatchObject({
      status: 400,
      code: 'EMAIL_VERIFICATION_INVALID',
    });
  });

  it('fetchAuthMeUser returns the account record the row flips from', async () => {
    apiClientMock.fetchJson.mockResolvedValueOnce({
      ok: true,
      user: { ...USER, emailVerified: true },
    });

    const user = await fetchAuthMeUser();

    expect(user.emailVerified).toBe(true);
    expect(apiClientMock.fetchJson).toHaveBeenCalledWith(
      '/auth/me',
      expect.objectContaining({ method: 'GET' }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });
});
