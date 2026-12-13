import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * G3 — 401 refresh-once / serialized / logout (REA evidence: Depop
 * DepopOkhttpAuthenticator.authenticate — refresh happens once per failure
 * cycle, the whole refresh is lock-serialized, and a session the backend
 * keeps rejecting is ended, not looped).
 *
 * The refresh-once serialization itself is pinned by apiSessionGeneration
 * tests; this file pins the rung added on top: when the refreshed token is
 * rejected a second time, the session is dead — it is cleared and the store
 * logout fires, instead of the app carrying a credential the server has
 * already refused twice.
 */

const network = vi.hoisted(() => ({ getNetworkStateAsync: vi.fn() }));
const sessionStore = vi.hoisted(() => ({ isAuthenticated: true, logout: vi.fn() }));
vi.mock('expo-network', () => network);
vi.mock('../store/useStore', () => ({ useStore: { getState: () => sessionStore } }));
vi.mock('../lib/sentry', () => ({ Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() } }));
vi.mock('expo-secure-store', () => ({
  isAvailableAsync: vi.fn().mockResolvedValue(true),
  getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));

import {
  clearAuthSession,
  fetchJson,
  getAuthSession,
  setAuthSession,
} from '../lib/apiClient';

const session = (suffix: string) => ({
  accessToken: `access-${suffix}`,
  refreshToken: `refresh-${suffix}`,
  accessTokenExpiresInSeconds: 3600,
});

const refreshedPayload = {
  ok: true,
  accessToken: 'access-old-refreshed',
  refreshToken: 'refresh-old-refreshed',
  accessTokenExpiresInSeconds: 3600,
};

describe('401 refresh retry — post-refresh rejection', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', fetchMock);
    network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: true });
    sessionStore.logout.mockReset();
    fetchMock.mockReset();
    await clearAuthSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('clears the session and logs out when the refreshed token is rejected again', async () => {
    await setAuthSession(session('old'));
    fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/refresh')) {
        return new Response(JSON.stringify(refreshedPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{"ok":false,"error":"Unauthorized"}', { status: 401 });
    });

    await expect(fetchJson('/private')).rejects.toThrow('session changed');

    // Refresh-once: the retry's 401 must NOT trigger a second refresh.
    expect(fetchMock.mock.calls.filter(([input]) => String(input).endsWith('/auth/refresh'))).toHaveLength(1);
    // The retry actually carried the refreshed credential.
    const retryCall = fetchMock.mock.calls.find(
      ([input, init]) => !String(input).endsWith('/auth/refresh')
        && new Headers(init?.headers).get('Authorization') === 'Bearer access-old-refreshed',
    );
    expect(retryCall).toBeDefined();
    // The dead session is cleared and the store logout fires exactly once.
    expect(sessionStore.logout).toHaveBeenCalledOnce();
    expect(sessionStore.logout).toHaveBeenCalledWith({ sessionExpired: true });
    await expect(getAuthSession()).resolves.toBeNull();
  });

  it('keeps the session when the refreshed token is accepted', async () => {
    await setAuthSession(session('old'));
    let privateCalls = 0;
    fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/refresh')) {
        return new Response(JSON.stringify(refreshedPayload), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      privateCalls += 1;
      if (privateCalls === 1) {
        return new Response('{"ok":false,"error":"Unauthorized"}', { status: 401 });
      }
      return new Response('{"ok":true,"value":1}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    await expect(fetchJson('/private')).resolves.toEqual({ ok: true, value: 1 });
    expect(sessionStore.logout).not.toHaveBeenCalled();
    await expect(getAuthSession()).resolves.toMatchObject({
      accessToken: 'access-old-refreshed',
    });
  });
});