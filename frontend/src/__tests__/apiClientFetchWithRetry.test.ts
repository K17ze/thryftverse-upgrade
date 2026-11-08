import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * fetchWithRetry is the transport substrate every authenticated call rides
 * on — 15s timeout, bounded exponential backoff, Retry-After honouring and
 * 4xx non-retry classification. The robustness audit (P2-2) found zero
 * failure-path coverage for it; these tests pin the contract with fake
 * timers and a stubbed fetch.
 */

vi.mock('../lib/sentry', () => ({
  Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() },
}));

import { fetchWithRetry } from '../lib/apiClient';

const fetchMock = vi.fn<typeof fetch>();

const URL_UNDER_TEST = 'https://api.example.test/realtime/seq?topic=t1';

function jsonResponse(status: number, body = '{}', headers: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('fetchWithRetry', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Pin jitter so backoff delays are deterministic:
    // delay = min(1000 * 2^attempt, 30000) * (0.5 + 0.5 * random)
    //       = base * 1.25  →  1250 / 2500 / 5000 for attempts 0 / 1 / 2
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns the response on first success without retrying', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, '{"ok":true}'));

    const promise = fetchWithRetry(URL_UNDER_TEST, {}, 3, 60_000);
    await vi.advanceTimersByTimeAsync(0);

    await expect(promise).resolves.toBeInstanceOf(Response);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(URL_UNDER_TEST);
  });

  it('backs off exponentially between transient 5xx retries', async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(500))
      .mockResolvedValueOnce(jsonResponse(502))
      .mockResolvedValueOnce(jsonResponse(503))
      .mockResolvedValue(jsonResponse(200, '{"ok":true}'));

    const promise = fetchWithRetry(URL_UNDER_TEST, {}, 3, 60_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Attempt 0 → backoff 1250ms. Nothing fires early.
    await vi.advanceTimersByTimeAsync(1249);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Attempt 1 → backoff 2500ms.
    await vi.advanceTimersByTimeAsync(2499);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // Attempt 2 → backoff 5000ms, then the fourth attempt succeeds.
    await vi.advanceTimersByTimeAsync(4999);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const response = await promise;
    expect(response.status).toBe(200);
  });

  it('does not retry deterministic 4xx responses', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, '{"error":"missing"}'));

    const promise = fetchWithRetry(URL_UNDER_TEST, {}, 3, 60_000);
    await vi.advanceTimersByTimeAsync(0);

    const response = await promise;
    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('gives up after maxRetries + 1 attempts on persistent network failure', async () => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    const promise = fetchWithRetry(URL_UNDER_TEST, {}, 2, 60_000);
    const assertion = expect(promise).rejects.toThrow('Network request failed');

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1250); // backoff after attempt 0
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2500); // backoff after attempt 1
    expect(fetchMock).toHaveBeenCalledTimes(3);
    // maxRetries = 2 → attempts 0,1,2 → three calls total, then give up.
    await vi.advanceTimersByTimeAsync(0);

    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries a hung request after the timeout aborts it', async () => {
    const signals: AbortSignal[] = [];
    fetchMock.mockImplementation((_input, init) => {
      const signal = init?.signal;
      if (signal) signals.push(signal);
      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(Object.assign(new Error('The operation was aborted'), { name: 'AbortError' }));
        });
      });
    });

    const promise = fetchWithRetry(URL_UNDER_TEST, {}, 1, 100);
    // Attach a sink handler up-front so the expected rejection is never
    // reported as unhandled while fake timers advance.
    const failurePromise = promise.catch((error: unknown) => error);

    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);

    // First attempt times out at 100ms → AbortError → retried after backoff.
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(1250);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Second attempt times out; maxRetries = 1 → give up.
    await vi.advanceTimersByTimeAsync(100);
    await vi.advanceTimersByTimeAsync(0);

    const failure = await failurePromise;
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).name).toBe('AbortError');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(true);
  });

  it('honours Retry-After on 429 instead of the computed backoff', async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse(429, '{"error":"slow down"}', { 'Retry-After': '2' }),
      )
      .mockResolvedValue(jsonResponse(200, '{"ok":true}'));

    const promise = fetchWithRetry(URL_UNDER_TEST, {}, 3, 60_000);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Retry-After: 2 → 2000ms, NOT the 1250ms exponential backoff.
    await vi.advanceTimersByTimeAsync(1249);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(750); // 1249 + 750 = 1999 — still waiting
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1); // 2000 total
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const response = await promise;
    expect(response.status).toBe(200);
  });
});
