import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function waitFor(predicate: () => boolean) {
  for (let attempt = 0; attempt < 40 && !predicate(); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  expect(predicate()).toBe(true);
}

const session = (suffix: string) => ({
  accessToken: `access-${suffix}`,
  refreshToken: `refresh-${suffix}`,
  accessTokenExpiresInSeconds: 3600,
});

describe('native API session generations', () => {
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

  it('does not let a late refresh restore credentials after logout and a new login', async () => {
    await setAuthSession(session('old'));
    const refresh = deferred<Response>();
    fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/refresh')) return refresh.promise;
      return new Response('{}', { status: 401 });
    });

    const request = fetchJson('/private');
    await waitFor(() => fetchMock.mock.calls.some(([input]) => String(input).endsWith('/auth/refresh')));

    await clearAuthSession();
    await setAuthSession(session('new'));
    refresh.resolve(new Response(JSON.stringify({
      ok: true,
      accessToken: 'access-old-refreshed',
      refreshToken: 'refresh-old-refreshed',
      accessTokenExpiresInSeconds: 3600,
    }), { status: 200 }));

    await expect(request).rejects.toThrow();
    await expect(getAuthSession()).resolves.toMatchObject(session('new'));
  });

  it('does not deduplicate an old account GET into a new account request', async () => {
    await setAuthSession(session('old'));
    const first = deferred<Response>();
    const second = deferred<Response>();
    fetchMock.mockImplementation((input, init) => {
      const authorization = new Headers(init?.headers).get('Authorization');
      return authorization === 'Bearer access-old' ? first.promise : second.promise;
    });

    const oldRequest = fetchJson<{ owner: string }>('/users/me');
    await waitFor(() => fetchMock.mock.calls.length === 1);
    await clearAuthSession();
    await setAuthSession(session('new'));
    const newRequest = fetchJson<{ owner: string }>('/users/me');
    await waitFor(() => fetchMock.mock.calls.length === 2);

    first.resolve(new Response('{"owner":"old"}', { status: 200 }));
    second.resolve(new Response('{"owner":"new"}', { status: 200 }));
    await expect(oldRequest).rejects.toThrow('session changed');
    await expect(newRequest).resolves.toEqual({ owner: 'new' });
  });

  it('does not send a request under a new token if the account changes during preflight', async () => {
    await setAuthSession(session('old'));
    const preflight = deferred<{ isInternetReachable: boolean }>();
    network.getNetworkStateAsync.mockReturnValueOnce(preflight.promise);
    const oldRequest = fetchJson('/private');

    await clearAuthSession();
    await setAuthSession(session('new'));
    preflight.resolve({ isInternetReachable: true });

    await expect(oldRequest).rejects.toThrow('session changed before this request was sent');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not return a guest response after a login occurs while the request is in flight', async () => {
    const response = deferred<Response>();
    fetchMock.mockReturnValue(response.promise);
    const guestRequest = fetchJson('/public-feed', undefined, { skipDedup: true });
    await waitFor(() => fetchMock.mock.calls.length === 1);

    await setAuthSession(session('new'));
    response.resolve(new Response('{"items":[]}', { status: 200 }));

    await expect(guestRequest).rejects.toThrow('session changed before this response completed');
  });

  it('checks session ownership again after the response body finishes parsing', async () => {
    const body = deferred<string>();
    const response = new Response();
    const readBody = vi.fn(() => body.promise);
    Object.defineProperty(response, 'text', { value: readBody });
    fetchMock.mockResolvedValue(response);

    const guestRequest = fetchJson('/public-feed', undefined, { skipDedup: true });
    await waitFor(() => readBody.mock.calls.length === 1);
    await setAuthSession(session('new'));
    body.resolve('{"items":[]}');

    await expect(guestRequest).rejects.toThrow('session changed before this response completed');
  });

  it('expires the store session once when the refresh credential is expired', async () => {
    await setAuthSession({ ...session('expired'), refreshTokenExpiresAt: '2000-01-01T00:00:00.000Z' });
    fetchMock.mockResolvedValue(new Response('{"ok":true}', { status: 200 }));

    await expect(fetchJson('/public')).rejects.toThrow('session changed');
    expect(sessionStore.logout).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('expires the store session once when the backend rejects a refresh', async () => {
    await setAuthSession(session('expired'));
    fetchMock.mockImplementation(async (input) => {
      if (String(input).endsWith('/auth/refresh')) return new Response('{}', { status: 401 });
      return new Response('{}', { status: 401 });
    });

    await expect(fetchJson('/private')).rejects.toThrow('session changed');
    expect(sessionStore.logout).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
