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
import { OFFLINE_WRITE_QUEUED_CODE, useOfflineQueue } from '../lib/offlineQueue';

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
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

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

it('keeps interactive listing saves out of the offline queue', async () => {
  const init = { method: 'PATCH', body: '{"title":"Updated"}' };
  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: false });
  await expect(fetchJson('/listings/listing1', init, { immediateWrite: true }))
    .rejects.toMatchObject({ details: { status: 'not_sent' } });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(useOfflineQueue.getState().queue).toHaveLength(0);

  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: true });
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));
  await expect(fetchJson('/listings/listing1', init, { immediateWrite: true }))
    .rejects.toMatchObject({ details: { status: 'unknown' } });
  expect(fetchMock).toHaveBeenCalledOnce();
  expect(useOfflineQueue.getState().queue).toHaveLength(0);
});

it.each(['/collections', 'collections/', '/collections?source=outfit'])('does not queue collection creation at %s while offline, while other writes remain queued', async (path) => {
  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: false });

  const error = await fetchJson(path, {
    method: 'POST', body: '{"name":"Autumn"}',
  }).catch((reason: unknown) => reason) as { details?: unknown; message?: string };
  expect(error).toMatchObject({ details: { code: 'OFFLINE_UNREACHABLE', status: 'not_sent' } });
  expect(error.message).toContain('This collection was not created');
  expect(fetchMock).not.toHaveBeenCalled();
  expect(useOfflineQueue.getState().queue).toHaveLength(0);

  await expect(fetchJson('/collections/collection_1/items', {
    method: 'POST', body: '{"listingId":"one"}',
  })).rejects.toMatchObject({ details: { code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued' } });
  expect(useOfflineQueue.getState().queue).toHaveLength(1);
  expect(useOfflineQueue.getState().queue[0].url).toContain('/collections/collection_1/items');
});

it('does not retry or queue collection creation after a dropped response', async () => {
  vi.useFakeTimers();
  fetchMock.mockRejectedValue(new TypeError('Network request failed'));

  const request = fetchJson('/collections', {
    method: 'POST', body: '{"name":"Autumn"}',
  }).catch((error: unknown) => error);
  // Advance beyond the API client's normal retry window. The non-idempotent
  // create must make one attempt even when callers leave maxRetries defaulted.
  await vi.advanceTimersByTimeAsync(60_000);
  const error = await request as { details?: unknown; message?: string };

  expect(fetchMock).toHaveBeenCalledOnce();
  expect(useOfflineQueue.getState().queue).toHaveLength(0);
  expect(error).toMatchObject({ details: { code: 'OFFLINE_UNREACHABLE', status: 'unknown' } });
  expect(error.message).toContain('Check your collections before retrying');

  fetchMock.mockRejectedValueOnce(new TypeError('Network request failed'));
  await expect(fetchJson('/users/me/saved', {
    method: 'POST', body: '{"listingId":"one","action":"add"}',
  }, { maxRetries: 0 })).rejects.toMatchObject({
    details: { code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued' },
  });
  expect(useOfflineQueue.getState().queue).toHaveLength(1);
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
