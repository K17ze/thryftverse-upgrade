import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The money-surface error ladder (REA evidence: Coinbase B4 — typed errors
 * carry a correlationId and unrecognized upstream failures degrade to a
 * generic message, never a machine text). Pins:
 *   1. correlationId extraction — payload-carried first, transport-attached
 *      second, null when neither exists (fail-closed, never fabricated);
 *   2. the generic fallback rung — a status-bearing failure the server
 *      authored no user-facing text for must not leak the transport's
 *      URL-bearing message or a raw gateway body;
 *   3. fetchJson attaches the per-request correlation id to thrown errors.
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
  ApiRequestError,
  isMutationOutcomeUnknown,
  parseApiError,
  fetchJson,
} from '../lib/apiClient';

const GENERIC = 'Something went wrong. Please try again.';
const URL_BEARING = 'Request failed (502) for https://api.example.test/orders';

describe('parseApiError — correlation ladder', () => {
  it('prefers a payload-carried correlationId over the transport-attached id', () => {
    const error = new ApiRequestError(URL_BEARING, 500, {
      ok: false,
      error: 'Internal server error',
      correlationId: 'payload-ref-1',
    }, 'transport-ref-1');
    expect(parseApiError(error).correlationId).toBe('payload-ref-1');
  });

  it('falls back to the transport-attached correlation id', () => {
    const error = new ApiRequestError(URL_BEARING, 500, { ok: false }, 'transport-ref-1');
    expect(parseApiError(error).correlationId).toBe('transport-ref-1');
  });

  it('is null when neither carries a correlation id — never fabricated', () => {
    expect(parseApiError(new ApiRequestError(URL_BEARING, 500, { ok: false })).correlationId).toBeNull();
    expect(parseApiError(new Error('boom')).correlationId).toBeNull();
    expect(parseApiError(42, 'fallback').correlationId).toBeNull();
  });

  it('rejects a blank payload correlationId instead of trimming it into existence', () => {
    const error = new ApiRequestError(URL_BEARING, 500, { correlationId: '   ' }, 'transport-ref-1');
    expect(parseApiError(error).correlationId).toBe('transport-ref-1');
  });
});

describe('parseApiError — generic fallback ladder', () => {
  it('degrades a 5xx with no payload text to the generic line, not the URL', () => {
    const parsed = parseApiError(new ApiRequestError(URL_BEARING, 502, { ok: false }));
    expect(parsed.message).toBe(GENERIC);
    expect(parsed.message).not.toContain('https://');
    expect(parsed.message).not.toContain('502');
  });

  it('keeps the server-authored message on a 5xx', () => {
    const parsed = parseApiError(new ApiRequestError(URL_BEARING, 500, {
      ok: false,
      error: 'Internal server error',
    }));
    expect(parsed.message).toBe('Internal server error');
  });

  it('does not surface a 5xx string body — a gateway artifact, not user copy', () => {
    const parsed = parseApiError(new ApiRequestError(URL_BEARING, 502, '<html><body>502 Bad Gateway</body></html>'));
    expect(parsed.message).toBe(GENERIC);
  });

  it('keeps a deliberate sub-500 string body (the route\'s own message)', () => {
    const parsed = parseApiError(new ApiRequestError('Request failed (404) for https://api.example.test/listings/x', 404, 'Not Found'));
    expect(parsed.message).toBe('Not Found');
  });

  it('degrades a status-bearing error with an empty payload to the generic line', () => {
    const parsed = parseApiError(new ApiRequestError(URL_BEARING, 500, {}));
    expect(parsed.message).toBe(GENERIC);
  });

  it('mapped user-facing copy still wins over payload text', () => {
    const parsed = parseApiError(new ApiRequestError('Request failed (422) for https://api.example.test/creator/documents/x/publications', 422, {
      code: 'MEDIA_NOT_PUBLISHED',
      error: 'Cover media is still being processed or moderated',
    }));
    expect(parsed.message).toBe('Your photos are still being processed. Try again in a moment.');
  });

  it('statusless errors keep their client-authored message (offline copy is deliberate)', () => {
    const parsed = parseApiError(new ApiRequestError(
      'You are offline. This action was saved and will be submitted automatically when you reconnect.',
      undefined,
      { code: 'OFFLINE_WRITE_QUEUED' },
    ));
    expect(parsed.message).toBe('You are offline. This action was saved and will be submitted automatically when you reconnect.');
  });

  it('degrades a statusless transport-shaped message to the generic line — the URL never reaches the UI', () => {
    // The exact shape fetchJson/fetchWithAuth throw for a dropped
    // connection or expired timeout: no status, URL-bearing machine text.
    // The rung's old status guard let these through; they must degrade
    // like their status-bearing siblings.
    const dropped = parseApiError(new ApiRequestError(
      'Network request failed for https://api.example.test/orders: The network request failed',
      undefined,
      { networkErrorType: 'network' },
    ));
    expect(dropped.message).toBe(GENERIC);
    expect(dropped.message).not.toContain('https://');

    const timedOut = parseApiError(new ApiRequestError(
      'Request timed out for https://api.example.test/orders: The operation timed out',
      undefined,
      { networkErrorType: 'timeout' },
    ));
    expect(timedOut.message).toBe(GENERIC);
    expect(timedOut.message).not.toContain('https://');

    // Classification is unchanged by the degrading copy: a statusless
    // failure is still an unknown outcome for mutation surfaces.
    expect(isMutationOutcomeUnknown(dropped)).toBe(true);
  });

  it('a non-Error input still falls back to the caller copy', () => {
    expect(parseApiError(42, 'fallback').message).toBe('fallback');
  });

  it('an IDEMPOTENCY_IN_PROGRESS 409 payload still classifies as unknown-outcome', () => {
    // Regression pin: the generic rung must not swallow the in-progress text
    // that isMutationOutcomeUnknown matches on.
    const parsed = parseApiError(new ApiRequestError('Request failed (409) for https://api.example.test/orders', 409, {
      ok: false,
      error: 'IDEMPOTENCY_IN_PROGRESS: the original request is still committing',
    }));
    expect(isMutationOutcomeUnknown(parsed)).toBe(true);
  });

  it('keeps a hand-authored human message on a status-bearing error', () => {
    // Services construct ApiRequestError with the human reason as the
    // message (no payload text) — the generic rung must not swallow it.
    const parsed = parseApiError(new ApiRequestError('Not enough units are reserved', 400));
    expect(parsed.message).toBe('Not enough units are reserved');
  });

  it('a hand-authored IDEMPOTENCY_IN_PROGRESS message with no payload still classifies as unknown', () => {
    // The trade-confirm contract carries the marker in the message itself
    // with no details record — the rung must leave it intact.
    const parsed = parseApiError(new ApiRequestError('IDEMPOTENCY_IN_PROGRESS: this command is still committing', 409));
    expect(parsed.message).toBe('IDEMPOTENCY_IN_PROGRESS: this command is still committing');
    expect(isMutationOutcomeUnknown(parsed)).toBe(true);
  });
});

describe('fetchJson — per-request correlation attachment', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'https://api.example.test');
    vi.stubGlobal('fetch', fetchMock);
    network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: true });
    sessionStore.logout.mockReset();
    fetchMock.mockReset();
    const { clearAuthSession } = await import('../lib/apiClient');
    await clearAuthSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('carries the backend-echoed x-request-id on a thrown error', async () => {
    fetchMock.mockResolvedValue(new Response('{"ok":false,"error":"Internal server error"}', {
      status: 500,
      headers: { 'x-request-id': 'backend-echo-1', 'Content-Type': 'application/json' },
    }));

    // maxRetries 0: a 500 would otherwise ride the transient-retry backoff
    // and the test would sleep through real delays.
    const error = await fetchJson('/orders', undefined, { maxRetries: 0 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    expect((error as ApiRequestError).correlationId).toBe('backend-echo-1');
    expect(parseApiError(error).correlationId).toBe('backend-echo-1');
    expect(parseApiError(error).message).toBe('Internal server error');
  });

  it('falls back to the client-generated request id when the backend echoes none', async () => {
    fetchMock.mockResolvedValue(new Response('{"ok":false}', {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    }));

    const error = await fetchJson('/orders', undefined, { maxRetries: 0 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiRequestError);
    const correlationId = (error as ApiRequestError).correlationId;
    expect(typeof correlationId).toBe('string');
    expect(correlationId).toMatch(/^[0-9a-f-]{36}$/);
    // The same id was sent on the outgoing request — that is what makes it a
    // correlation, not a guess.
    const sentHeaders = new Headers(fetchMock.mock.calls[0][1]?.headers);
    expect(sentHeaders.get('X-Request-Id')).toBe(correlationId);
    expect(parseApiError(error).message).toBe(GENERIC);
  });
});