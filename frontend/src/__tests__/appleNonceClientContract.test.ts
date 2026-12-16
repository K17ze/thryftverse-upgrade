import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The Apple Sign In nonce client contract — the half the backend wiring
 * test (appleOAuthNonceWiring.test.ts) cannot see.
 *
 * Pinned here:
 *   - generateAuthNonce produces a fresh 64-hex-char (32-byte) nonce per
 *     call — never reused, so a token from one attempt cannot satisfy
 *     another (the server binds the token's SHA-256 claim to this value);
 *   - loginWithAppleIdentityToken sends the RAW nonce alongside the
 *     identity token when given, and omits the key entirely when not
 *     (the rollout grace window — an older caller must not send `nonce:
 *     undefined` as a string);
 *   - the sign-in call sites (landing + signup) generate the nonce and
 *     pass it to BOTH signInAsync and the API call — asserted by source
 *     reading, matching the repository's contract-test grammar.
 *
 * Harness: the signupOutcomeContract pattern — the apiClient transport is
 * mocked, the real service runs.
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

import { generateAuthNonce } from '../lib/authNonce';
import { loginWithAppleIdentityToken } from '../services/authApi';

const SUCCESS_BODY = {
  ok: true,
  user: {
    id: 'usr_apple_1',
    username: 'apple_member',
    email: 'apple@example.com',
    role: 'user',
    emailVerified: true,
    twoFactorEnabled: false,
  },
  accessToken: 'access_token_value',
  refreshToken: 'refresh_token_value',
  accessTokenExpiresInSeconds: 3600,
  refreshTokenExpiresAt: new Date(Date.now() + 86_400_000).toISOString(),
};

describe('generateAuthNonce', () => {
  it('produces a 64-character lowercase-hex nonce (32 bytes of CSPRNG)', () => {
    const nonce = generateAuthNonce();
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is fresh per call — two attempts never share a nonce', () => {
    expect(generateAuthNonce()).not.toBe(generateAuthNonce());
  });
});

describe('loginWithAppleIdentityToken wire shape', () => {
  beforeEach(() => {
    apiClientMock.fetchJson.mockReset();
    apiClientMock.setAuthSession.mockClear();
  });

  it('sends the raw nonce alongside the identity token', async () => {
    apiClientMock.fetchJson.mockResolvedValue(SUCCESS_BODY);

    await loginWithAppleIdentityToken('apple_identity_token', 'raw-nonce-value');

    expect(apiClientMock.fetchJson).toHaveBeenCalledTimes(1);
    const [, options] = apiClientMock.fetchJson.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(options.body) as Record<string, unknown>;
    expect(body.identityToken).toBe('apple_identity_token');
    expect(body.nonce).toBe('raw-nonce-value');
  });

  it('omits the nonce key entirely when none is given (grace window)', async () => {
    apiClientMock.fetchJson.mockResolvedValue(SUCCESS_BODY);

    await loginWithAppleIdentityToken('apple_identity_token');

    const [, options] = apiClientMock.fetchJson.mock.calls[0] as [string, { body: string }];
    const body = JSON.parse(options.body) as Record<string, unknown>;
    expect(body.identityToken).toBe('apple_identity_token');
    expect('nonce' in body).toBe(false);
  });
});

describe('the sign-in call sites bind the nonce end to end', () => {
  const read = (file: string): string => readFileSync(join(__dirname, '..', file), 'utf8');

  it('the landing screen generates a nonce and passes it to signInAsync AND the API', () => {
    const hook = read('hooks/authlanding/useAuthLanding.ts');
    expect(hook).toContain('generateAuthNonce()');
    // signInAsync receives the nonce (expo-apple-authentication ~57 supports
    // it — AppleAuthenticationSignInOptions.nonce in the installed types).
    expect(hook).toMatch(/signInAsync\(\{[\s\S]*?nonce[\s\S]*?\}\)/);
    // ...and the same value is sent to the backend. The call now carries a
    // third argument (the first-auth fullName, composed by the SDK) — the
    // nonce binding is the first two arguments and is what this pins.
    expect(hook).toMatch(/loginWithAppleIdentityToken\(\s*credential\.identityToken,\s*nonce,/);
  });

  it('the signup screen does the same', () => {
    const screen = read('screens/SignUpScreen.tsx');
    expect(screen).toContain('generateAuthNonce()');
    expect(screen).toMatch(/signInAsync\(\{[\s\S]*?nonce[\s\S]*?\}\)/);
    expect(screen).toMatch(/loginWithAppleIdentityToken\(\s*credential\.identityToken,\s*nonce,/);
  });
});