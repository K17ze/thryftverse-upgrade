/**
 * The offer lifecycle mutation's outcome contract.
 *
 * Wave-9 R1: the chat thread and the Offers screen share ONE classification
 * of POST /offers/:id/{accept,decline,cancel} failures, and those mutations
 * never enter the generic offline queue.
 *
 * 1. classifyOfferMutationError — the shared ladder both surfaces consume
 *    (services/offerMutationOutcome, over lib/apiClient's
 *    isMutationOutcomeUnknown): a 4xx is a knowable refusal in the server's
 *    own wording; a network drop, timeout, 5xx, offline-queue marker or
 *    IDEMPOTENCY_IN_PROGRESS is an unknown outcome (§37.7).
 * 2. The queue interaction: a mid-flight drop (or offline-before-send) on
 *    accept/decline/cancel is NEVER pushed to the generic FIFO offline
 *    queue. The client owns the outcome resolution — an idempotent accept
 *    replay or an offer-row re-fetch — so a blind replay could never fire
 *    behind the surface's back and commit the order minutes later, after
 *    the UI already resolved the attempt. The thrown error classifies as
 *    unknown, so the UI enters the checking state, not a failure toast.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const network = vi.hoisted(() => ({ getNetworkStateAsync: vi.fn() }));
vi.mock('expo-network', () => network);
vi.mock('../lib/sentry', () => ({ Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() } }));
vi.mock('expo-secure-store', () => ({
  isAvailableAsync: vi.fn().mockResolvedValue(true), getItemAsync: vi.fn().mockResolvedValue(null),
  setItemAsync: vi.fn(), deleteItemAsync: vi.fn(),
}));
import { setAccountScope } from '../lib/accountScope';
import { ApiRequestError, isMutationOutcomeUnknown, parseApiError, setAuthSession } from '../lib/apiClient';
import { OFFLINE_WRITE_QUEUED_CODE, useOfflineQueue } from '../lib/offlineQueue';
import {
  acceptListingOfferOnApi,
  cancelListingOfferOnApi,
  declineListingOfferOnApi,
} from './listingOffersApi';
import { classifyOfferMutationError } from './offerMutationOutcome';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  setAccountScope('test-owner');
  await setAuthSession({ userId: 'test-owner', accessToken: 'test-access', refreshToken: 'test-refresh' });
  vi.clearAllMocks();
  vi.stubEnv('EXPO_PUBLIC_API_BASE_URL', 'https://api.example.test');
  vi.stubGlobal('fetch', fetchMock);
  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: true });
  useOfflineQueue.setState({ queue: [], deadLetterQueue: [], isProcessing: false });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

const LIFECYCLE_MUTATIONS: Array<[string, () => Promise<unknown>]> = [
  ['accept', () => acceptListingOfferOnApi('offer-1')],
  ['decline', () => declineListingOfferOnApi('offer-1')],
  ['cancel', () => cancelListingOfferOnApi('offer-1')],
];

describe('classifyOfferMutationError — the shared ladder', () => {
  it('reads a terminal 4xx as a knowable refusal in the server’s own wording', () => {
    const error = new ApiRequestError('Request failed (410) for /offers/o1/accept', 410, {
      ok: false,
      error: 'Offer has expired',
    });
    expect(classifyOfferMutationError(error)).toEqual({ kind: 'refused', message: 'Offer has expired' });
  });

  it('reads a 403 as a refusal too', () => {
    const error = new ApiRequestError('Request failed (403) for /offers/o1/decline', 403, {
      ok: false,
      error: 'Only the buyer can cancel this offer',
    });
    expect(classifyOfferMutationError(error)).toEqual({
      kind: 'refused',
      message: 'Only the buyer can cancel this offer',
    });
  });

  it('reads a network drop, a 5xx, an offline-queue marker and IDEMPOTENCY_IN_PROGRESS as unknown', () => {
    expect(
      classifyOfferMutationError(new ApiRequestError('Network request failed for /offers/o1/accept: reset')),
    ).toEqual({ kind: 'unknown' });
    expect(
      classifyOfferMutationError(new ApiRequestError('Request failed (502) for /offers/o1/accept', 502)),
    ).toEqual({ kind: 'unknown' });
    expect(
      classifyOfferMutationError(
        new ApiRequestError('saved offline', undefined, { code: OFFLINE_WRITE_QUEUED_CODE, status: 'queued' }),
      ),
    ).toEqual({ kind: 'unknown' });
    expect(
      classifyOfferMutationError(
        new ApiRequestError('still committing', 409, { code: 'IDEMPOTENCY_IN_PROGRESS' }),
      ),
    ).toEqual({ kind: 'unknown' });
  });
});

describe('the lifecycle mutations never enter the generic offline queue', () => {
  it.each(LIFECYCLE_MUTATIONS)('%s: a mid-flight drop is an unknown outcome, never a queued replay', async (_name, call) => {
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    const error = await call().catch((reason: unknown) => reason);

    // One attempt only — an immediate write is not transport-retried.
    expect(fetchMock).toHaveBeenCalledOnce();
    // The generic FIFO queue stays empty: the client owns the resolution
    // (idempotent accept replay / offer-row re-fetch), so no blind replay
    // can commit the order after the surface resolved the attempt.
    expect(useOfflineQueue.getState().queue).toHaveLength(0);
    // The thrown error is an unknown outcome — the UI enters the checking
    // state, never a failure toast (§37.7).
    expect(classifyOfferMutationError(error)).toEqual({ kind: 'unknown' });
    expect(isMutationOutcomeUnknown(parseApiError(error))).toBe(true);
  });

  it.each(LIFECYCLE_MUTATIONS)('%s: offline before send is honest — not sent, not queued', async (_name, call) => {
    network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: false });

    const error = await call().catch((reason: unknown) => reason);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(useOfflineQueue.getState().queue).toHaveLength(0);
    expect(classifyOfferMutationError(error)).toEqual({ kind: 'unknown' });
  });
});

describe('the confirmed path is unchanged by the queue policy', () => {
  it('a confirmed accept still returns the bound checkout payload', async () => {
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({
      ok: true,
      status: 'accepted',
      idempotentReplay: false,
      checkout: {
        orderId: 'ord-1',
        reservationId: 'res-1',
        reservationStatus: 'active',
        expiresAt: null,
      },
    }), { headers: { 'Content-Type': 'application/json' } }));

    const result = await acceptListingOfferOnApi('offer-1');
    expect(result.status).toBe('accepted');
    expect(result.checkout?.orderId).toBe('ord-1');
    expect(useOfflineQueue.getState().queue).toHaveLength(0);
  });
});