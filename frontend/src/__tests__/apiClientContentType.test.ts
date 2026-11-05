import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const network = vi.hoisted(() => ({ getNetworkStateAsync: vi.fn() }));
vi.mock('expo-network', () => network);
vi.mock('../lib/sentry', () => ({ Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() } }));
vi.mock('expo-secure-store', () => ({
  isAvailableAsync: vi.fn().mockResolvedValue(true), getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn(), deleteItemAsync: vi.fn(),
}));
import { setAccountScope } from '../lib/accountScope';
import { Platform } from 'react-native';
import { fetchJson, fetchWithAuth, getApiBaseUrl, setAuthSession } from '../lib/apiClient';
import { useOfflineQueue } from '../lib/offlineQueue';

const fetchMock = vi.fn<typeof fetch>();
beforeEach(async () => {
  setAccountScope('test-owner');
  await setAuthSession({ userId: 'test-owner', accessToken: 'test-access', refreshToken: 'test-refresh' });
  vi.clearAllMocks();
  vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'https://api.example.test');
  vi.stubGlobal('fetch', fetchMock);
  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: true });
  fetchMock.mockImplementation(async () => new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }));
  useOfflineQueue.setState({ queue: [], deadLetterQueue: [], isProcessing: false });
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it.each([fetchJson, fetchWithAuth])('sends serialized JSON with the correct media type through each authenticated transport', async (send) => {
  await send('/users/me/saved', { method: 'POST', body: JSON.stringify({ listingId: 'one', action: 'add' }) });
  const headers = new Headers(fetchMock.mock.calls[0][1]?.headers);
  expect(headers.get('Content-Type')).toBe('application/json');
});

it('preserves an explicitly supplied media type', async () => {
  await fetchJson('/custom', { method: 'POST', body: 'custom', headers: { 'content-type': 'text/plain' } });
  expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get('Content-Type')).toBe('text/plain');
});

it('lets fetch generate multipart boundaries and leaves body-less reads alone', async () => {
  const body = new FormData();
  body.append('caption', 'A real upload');
  await fetchJson('/upload', { method: 'POST', body });
  await fetchJson('/collections');
  for (const [, init] of fetchMock.mock.calls) {
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
  }
});

it('retains the JSON media type when an offline write is queued', async () => {
  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: false });
  await expect(fetchJson('/users/me/saved', { method: 'POST', body: '{"listingId":"one","action":"add"}' })).rejects.toThrow('submitted automatically');
  expect(fetchMock).not.toHaveBeenCalled();
  const queued = JSON.parse(JSON.stringify(useOfflineQueue.getState().queue[0])) as {
    options: RequestInit;
  };
  expect(new Headers(queued.options.headers).get('Content-Type')).toBe('application/json');
});


it('honors the configured backend host on a physical Android release, including an explicit reverse tunnel', () => {
  const originalOS = Platform.OS;
  Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
  vi.stubGlobal('__DEV__', false);
  try {
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'http://localhost:4000');
    expect(getApiBaseUrl()).toBe('http://localhost:4000/api/v1');
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'http://192.168.0.162:4000');
    expect(getApiBaseUrl()).toBe('http://192.168.0.162:4000/api/v1');
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'https://api.example.test/api/v1');
    expect(getApiBaseUrl()).toBe('https://api.example.test/api/v1');
  } finally {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOS });
  }
});
