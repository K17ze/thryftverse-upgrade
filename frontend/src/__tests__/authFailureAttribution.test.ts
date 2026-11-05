import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Auth failure attribution — the login/verify/reset flows must render
 * distinct outcomes for distinct endpoint results: a credential rejection
 * (401 + server message), a rate limit (429), and a transport failure
 * (offline/timeout, request never answered) are three different failures
 * and must never collapse into one generic message.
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

const accountApiMock = vi.hoisted(() => ({
  updateUserPersonalisation: vi.fn(() => Promise.resolve()),
  fetchUserPersonalisation: vi.fn(),
}));

vi.mock('../services/accountApi', async (importOriginal) => {
  const mod = await importOriginal<typeof import('../services/accountApi')>();
  return {
    ...mod,
    updateUserPersonalisation: accountApiMock.updateUserPersonalisation,
    fetchUserPersonalisation: accountApiMock.fetchUserPersonalisation,
  };
});

import { ApiRequestError } from '../lib/apiClient';
import { loginWithPassword, requestPasswordReset, confirmPasswordReset } from '../services/authApi';
import {
  authFailureMessage,
  formatOtpErrorMessage,
  isAuthTransportError,
} from '../components/login/loginViewModels';
import { namespaceT } from '../i18n/i18n';
import { setAccountScope } from '../lib/accountScope';
import { useStore } from '../store/useStore';

describe('auth endpoints fail fast instead of hiding behind retry sleeps', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('password login submits with zero retries — a 429 answers immediately', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (429)', 429, {
        error: 'Too Many Requests',
      }),
    );

    await expect(
      loginWithPassword({ email: 'ava@example.com', password: 'hunter22' }),
    ).rejects.toMatchObject({ status: 429, code: 'RATE_LIMITED' });

    expect(apiClientMock.fetchJson).toHaveBeenCalledWith(
      '/auth/login',
      expect.objectContaining({ method: 'POST' }),
      expect.objectContaining({ maxRetries: 0 }),
    );
  });

  it('a credential rejection keeps the server reason and no transport code', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (401)', 401, {
        ok: false,
        error: 'Invalid credentials',
      }),
    );

    await expect(
      loginWithPassword({ email: 'ava@example.com', password: 'wrong' }),
    ).rejects.toMatchObject({ status: 401, message: 'Invalid credentials' });
  });

  it('a request that never reached the server is a network failure', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Network request failed for https://api.test/auth/login', undefined),
    );

    await expect(
      loginWithPassword({ email: 'ava@example.com', password: 'hunter22' }),
    ).rejects.toMatchObject({ status: undefined, code: 'NETWORK_UNREACHABLE' });
  });

  it('an offline-refused request keeps the client-layer offline code', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('You are offline. This request was not sent.', undefined, {
        code: 'OFFLINE_UNREACHABLE',
        status: 'unknown',
      }),
    );

    await expect(requestPasswordReset('ava@example.com')).rejects.toMatchObject({
      code: 'OFFLINE_UNREACHABLE',
      status: undefined,
    });
  });

  it('a rejected reset token carries the 400 status so the screen offers recovery', async () => {
    apiClientMock.fetchJson.mockRejectedValueOnce(
      new ApiRequestError('Request failed (400)', 400, {
        ok: false,
        error: 'Reset token invalid or expired',
      }),
    );

    await expect(confirmPasswordReset('expired-token-value', 'newPassword123')).rejects.toMatchObject({
      status: 400,
      message: 'Reset token invalid or expired',
    });
  });
});

describe('the failure classes render as three different sentences', () => {
  it('rate-limited failures answer with the rate-limit copy', () => {
    const error = Object.assign(new Error('Too Many Requests'), {
      code: 'RATE_LIMITED',
      status: 429,
    });
    expect(isAuthTransportError(error)).toBe(true);
    expect(authFailureMessage(error, 'fallback')).toBe(
      namespaceT('auth')('errors.rateLimited'),
    );
  });

  it('connectivity failures answer with the offline copy', () => {
    const error = Object.assign(new Error('You are offline'), {
      code: 'NETWORK_UNREACHABLE',
    });
    expect(isAuthTransportError(error)).toBe(true);
    expect(authFailureMessage(error, 'fallback')).toBe(namespaceT('auth')('errors.offline'));
  });

  it('a 429 with no code still classifies as rate-limited', () => {
    const error = Object.assign(new Error('Request failed (429)'), { status: 429 });
    expect(isAuthTransportError(error)).toBe(true);
    expect(authFailureMessage(error, 'fallback')).toBe(namespaceT('auth')('errors.rateLimited'));
  });

  it('server answers keep their own message — wrong credentials stay distinct', () => {
    const error = Object.assign(new Error('Invalid credentials'), { status: 401 });
    expect(isAuthTransportError(error)).toBe(false);
    expect(authFailureMessage(error, 'fallback')).toBe('Invalid credentials');
  });

  it('a bare rejection falls back to the caller-supplied copy', () => {
    expect(authFailureMessage(new Error(''), 'fallback')).toBe('fallback');
  });

  it('OTP failures keep the attempts countdown on credential errors', () => {
    const error = Object.assign(new Error('OTP code is invalid'), {
      code: 'OTP_CODE_INVALID',
      attemptsRemaining: 2,
    });
    expect(isAuthTransportError(error)).toBe(false);
    const message = formatOtpErrorMessage(error);
    expect(message).toContain('OTP code is invalid');
    expect(message).toContain('2');
  });
});

describe('personalisation persistence is honest about auth state', () => {
  const defaults = {
    genderFilter: ['Women', 'Men'],
    categoriesAndSizesPref: 'Balanced',
    brandsPref: 'Any',
    membersPref: 'Everyone',
  };

  beforeEach(() => {
    useStore.setState(useStore.getInitialState(), true);
    setAccountScope(null);
    vi.clearAllMocks();
  });

  it('a guest choice persists locally and is flagged for post-auth sync', async () => {
    const saved = await useStore
      .getState()
      .updatePersonalisationPreferences({ brandsPref: 'Luxury first' });

    expect(saved).toBe(true);
    expect(useStore.getState().personalisationPreferences.brandsPref).toBe('Luxury first');
    expect(useStore.getState().personalisationPendingSync).toBe(true);
    // No fake server write — the endpoint requires a session.
    expect(accountApiMock.updateUserPersonalisation).not.toHaveBeenCalled();
  });

  it('login uploads pending guest choices and clears the flag', async () => {
    setAccountScope('personalisation-owner');
    useStore.setState({
      currentUser: { id: 'personalisation-owner', username: 'personalisation-owner', avatar: null },
      isAuthenticated: true,
      personalisationPendingSync: true,
      personalisationPreferences: { ...defaults, membersPref: 'Verified sellers first' },
    });

    await useStore.getState().syncPersonalisationPreferences();

    expect(accountApiMock.updateUserPersonalisation).toHaveBeenCalledWith(
      expect.objectContaining({ membersPref: 'Verified sellers first' }),
    );
    expect(useStore.getState().personalisationPendingSync).toBe(false);
    expect(accountApiMock.fetchUserPersonalisation).not.toHaveBeenCalled();
  });

  it('a failed push keeps the flag so the next login retries it', async () => {
    setAccountScope('personalisation-owner');
    useStore.setState({ currentUser: { id: 'personalisation-owner', username: 'personalisation-owner', avatar: null }, isAuthenticated: true, personalisationPendingSync: true });
    accountApiMock.updateUserPersonalisation.mockRejectedValueOnce(new Error('offline'));

    await useStore.getState().syncPersonalisationPreferences();

    expect(useStore.getState().personalisationPendingSync).toBe(true);
  });

  it('with nothing pending the server is canonical and hydrates local state', async () => {
    accountApiMock.fetchUserPersonalisation.mockResolvedValueOnce({
      genderFilter: ['All'],
      categoriesAndSizesPref: 'All sizes',
      brandsPref: 'Vintage first',
      membersPref: 'People I follow first',
    });
    setAccountScope('personalisation-owner');
    useStore.setState({ currentUser: { id: 'personalisation-owner', username: 'personalisation-owner', avatar: null }, isAuthenticated: true, personalisationPendingSync: false });

    await useStore.getState().syncPersonalisationPreferences();

    expect(useStore.getState().personalisationPreferences.brandsPref).toBe('Vintage first');
    expect(accountApiMock.updateUserPersonalisation).not.toHaveBeenCalled();
  });

  it('an authenticated write failure rolls back and reports false', async () => {
    accountApiMock.updateUserPersonalisation.mockRejectedValueOnce(new Error('boom'));
    setAccountScope('personalisation-owner');
    useStore.setState({ currentUser: { id: 'personalisation-owner', username: 'personalisation-owner', avatar: null }, isAuthenticated: true });

    const saved = await useStore
      .getState()
      .updatePersonalisationPreferences({ brandsPref: 'Streetwear first' });

    expect(saved).toBe(false);
    expect(useStore.getState().personalisationPreferences.brandsPref).toBe('Any');
  });

  it('sync is a no-op without a session', async () => {
    useStore.setState({ isAuthenticated: false, personalisationPendingSync: true });

    await useStore.getState().syncPersonalisationPreferences();

    expect(accountApiMock.updateUserPersonalisation).not.toHaveBeenCalled();
    expect(accountApiMock.fetchUserPersonalisation).not.toHaveBeenCalled();
    // Flag survives — the choices still belong to the next sign-in.
    expect(useStore.getState().personalisationPendingSync).toBe(true);
  });
});
