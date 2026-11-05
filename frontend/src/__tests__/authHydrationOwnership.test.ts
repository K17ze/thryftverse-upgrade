import { afterEach, beforeEach, expect, it, vi } from 'vitest';
let accountScope: typeof import('../lib/accountScope');

const secure = vi.hoisted(() => ({
  isAvailableAsync: vi.fn(async () => true), getItemAsync: vi.fn(),
  setItemAsync: vi.fn(), deleteItemAsync: vi.fn(),
}));
vi.mock('expo-secure-store', () => secure);
vi.mock('expo-network', () => ({ getNetworkStateAsync: vi.fn(async () => ({ isInternetReachable: true })) }));
vi.mock('../lib/sentry', () => ({ Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() } }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

const session = (userId: string) => ({ userId, accessToken: `access-${userId}`, refreshToken: `refresh-${userId}` });
const send = vi.fn<typeof fetch>();
beforeEach(async () => {
  vi.resetModules();
  accountScope = await import('../lib/accountScope');
  accountScope.setAccountScope('a');
  secure.getItemAsync.mockReset();
  vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'https://api.example.test');
  vi.stubGlobal('fetch', send);
  send.mockReset().mockImplementation(async () => new Response('{}'));
});
afterEach(() => { accountScope.setAccountScope(null); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('single-flights secure hydration before concurrent requests send', async () => {
  const stored = deferred<string | null>();
  secure.getItemAsync.mockReturnValue(stored.promise);
  const api = await import('../lib/apiClient');
  const first = api.fetchJson('/first');
  const second = api.fetchJson('/second');
  await vi.waitFor(() => expect(secure.getItemAsync).toHaveBeenCalledOnce());
  expect(send).not.toHaveBeenCalled();
  stored.resolve(JSON.stringify(session('a')));
  await Promise.all([first, second]);
  expect(send).toHaveBeenCalledTimes(2);
  for (const [, init] of send.mock.calls) expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer access-a');
});

it('does not clear a new login when an older secure read fails', async () => {
  const stored = deferred<string | null>();
  secure.getItemAsync.mockReturnValue(stored.promise);
  const api = await import('../lib/apiClient');
  const restoring = api.getAuthSession();
  await vi.waitFor(() => expect(secure.getItemAsync).toHaveBeenCalledOnce());
  await api.setAuthSession(session('b'));
  stored.reject(new Error('old storage read failed'));
  await restoring;
  await expect(api.getAuthSession()).resolves.toMatchObject(session('b'));
});

it('does not replay A work using B credentials before the store transition completes', async () => {
  const api = await import('../lib/apiClient');
  await api.setAuthSession(session('b'));
  await expect(api.replayOfflineRequest('https://api.example.test/api/v1/write', { method: 'POST', body: '{}' }, accountScope.getAccountScope()))
    .rejects.toMatchObject({ details: { code: 'SESSION_OWNER_UNVERIFIED' } });
  expect(send).not.toHaveBeenCalled();
});

it('keeps legacy unbound tokens behind restore before account requests', async () => {
  secure.getItemAsync.mockResolvedValue(JSON.stringify({ accessToken: 'legacy-access', refreshToken: 'legacy-refresh' }));
  const api = await import('../lib/apiClient');
  await expect(api.fetchJson('/users/me')).rejects.toMatchObject({ details: { code: 'SESSION_OWNER_UNVERIFIED' } });
  expect(send).not.toHaveBeenCalled();
  await api.setAuthSession(session('a'));
  await expect(api.fetchJson('/users/me')).resolves.toEqual({});
  expect(send).toHaveBeenCalledOnce();
});

it('rejects replay to an endpoint outside the configured API', async () => {
  const api = await import('../lib/apiClient');
  await api.setAuthSession(session('a'));
  await expect(api.replayOfflineRequest('https://api.example.test/api/v1-evil/write', { method: 'POST' }))
    .rejects.toThrow('another API endpoint');
  expect(send).not.toHaveBeenCalled();
});
