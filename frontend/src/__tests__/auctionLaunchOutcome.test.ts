/**
 * A launched auction whose response never arrived.
 *
 * `POST /auctions` is already idempotent: it looks the key up in
 * `auctions.idempotency_key` and replays the lot it created, under the partial
 * unique index migration 045 puts on (seller_id, idempotency_key). That makes a
 * retry safe. It does not make the outcome known — a seller who is told "it
 * failed" and retries a launch that already happened is one index away from a
 * duplicate lot, and a seller who is told "it succeeded" is being told something
 * nobody has evidence for.
 *
 * So the behaviour worth holding still is the discrimination between three
 * endings, and the fact that the third one can be answered without another write.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

const { fetchJson } = vi.hoisted(() => ({ fetchJson: vi.fn() }));

vi.mock('../lib/apiClient', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/apiClient')>();
  return { ...actual, fetchJson };
});

import { isMutationOutcomeUnknown } from '../lib/apiClient';
import { lookupAuctionLaunchByIdempotencyKey } from '../services/marketApi';

describe('whether a mutation’s outcome is knowable', () => {
  it('a refusal from the route is not an unknown outcome', () => {
    // Reconciling these would poll for a lot the server said it would not create,
    // and the seller would wait for an answer that has already been given. A 4xx is
    // the route having read the request and declined it: nothing was committed.
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(
        isMutationOutcomeUnknown({ isNetworkError: false, status }),
        `a ${status} response was treated as an unknown outcome`,
      ).toBe(false);
    }
  });

  it('a server error is an unknown outcome, because the platform answered and the route did not', () => {
    // This is the case `isNetworkError` alone misses: a 502 arrives with a status,
    // and a request that reached the server may already have been applied.
    for (const status of [500, 502, 503, 504]) {
      expect(isMutationOutcomeUnknown({ isNetworkError: false, status })).toBe(true);
    }
  });

  it('no answer at all is the plainest unknown outcome', () => {
    expect(isMutationOutcomeUnknown({ isNetworkError: true, status: undefined })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: undefined })).toBe(true);
    expect(isMutationOutcomeUnknown({ isNetworkError: false, status: 409 }, true)).toBe(true);
  });

  it('a write the offline queue captured is pending, not refused', () => {
    // The request will still be replayed with its original key. Reading the queue capture as a
    // refusal spends the key, and the next attempt mints a fresh one beside a write that is
    // scheduled to land.
    for (const code of ['OFFLINE_WRITE_QUEUED', 'OFFLINE_UNREACHABLE', 'WRITE_RESULT_UNKNOWN']) {
      expect(
        isMutationOutcomeUnknown({ isNetworkError: false, status: 499, code }),
        `${code} was treated as a refusal`,
      ).toBe(true);
    }
  });

  it('a same-key write still committing is “not yet”, not “no”', () => {
    // Some routes carry this reason as a code; the ones that predate it put the marker in the
    // payload text. Both are the server saying it has not finished deciding.
    expect(
      isMutationOutcomeUnknown({ isNetworkError: false, status: 409, code: 'IDEMPOTENCY_IN_PROGRESS' }),
    ).toBe(true);
    expect(
      isMutationOutcomeUnknown({
        isNetworkError: false,
        status: 409,
        message: 'IDEMPOTENCY_IN_PROGRESS',
      }),
    ).toBe(true);
    // A 409 for any other reason is still a refusal, and reconciling it would wait for an answer
    // that has already been given.
    expect(
      isMutationOutcomeUnknown({ isNetworkError: false, status: 409, code: 'IDEMPOTENCY_KEY_REUSED' }),
    ).toBe(false);
    expect(
      isMutationOutcomeUnknown({ isNetworkError: false, status: 409, message: 'Withdrawal limit reached' }),
    ).toBe(false);
  });
});

describe('asking for the answer without launching again', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reads the launch the seller cannot see', async () => {
    const auction = {
      id: 'auc_1',
      listingId: 'lst_1',
      startsAt: '2026-12-01T18:00:00.000Z',
      endsAt: '2026-12-04T18:00:00.000Z',
      status: 'upcoming',
      createdAt: '2026-12-01T17:58:00.000Z',
    };
    fetchJson.mockResolvedValue({ ok: true, status: 'acknowledged', auction });

    await expect(lookupAuctionLaunchByIdempotencyKey('draft_key_1')).resolves.toEqual({
      status: 'acknowledged',
      value: auction,
    });
    expect(fetchJson).toHaveBeenCalledWith('/users/me/auctions/lookup-by-key/draft_key_1');
  });

  it('treats a missing row as conclusive, not as a slower maybe', () => {
    // The opposite of the wallet lookup, on purpose: a conversion may still commit
    // after the lookup, so its 404 is `processing`. `auctions.idempotency_key` is
    // written by the same INSERT that creates the lot, so the key's absence proves
    // the lot does not exist. The same status code carries a different guarantee,
    // and a lookup that copy-pastes the other one would keep a seller waiting for a
    // launch that never happened.
    fetchJson.mockRejectedValue({ status: 404 });

    return expect(lookupAuctionLaunchByIdempotencyKey('draft_key_1')).resolves.toEqual({
      status: 'safe_to_retry',
    });
  });

  it('keeps asking when the lookup itself did not answer', async () => {
    fetchJson.mockRejectedValue({ status: 503 });
    await expect(lookupAuctionLaunchByIdempotencyKey('draft_key_1')).resolves.toEqual({
      status: 'processing',
    });
  });
});

describe('the launch screen keeps the three endings apart', () => {
  const source = readFileSync(new URL('../screens/CreateAuctionScreen.tsx', import.meta.url), 'utf8');

  it('asks the shared question instead of guessing from one signal', () => {
    expect(source).toMatch(/isMutationOutcomeUnknown\(parsed\)/);
  });

  it('leaves an unresolved outcome on screen rather than reporting it as a failure', () => {
    // The defect this pass exists to remove: one `catch` that reported every throw as
    // a failed launch. An unresolved reconciliation must stay visible with a way to
    // look, because the lot may already be live and the seller is the only one who
    // can check.
    expect(source).toMatch(/setLaunchUncertain\(true\)/);
    expect(source).toMatch(/lookupAuctionLaunchByIdempotencyKey\(idempotencyKey\)/);
    expect(source).toMatch(/completeLaunch\(auction\.id\)/);
    expect(source).toContain("navigation.navigate('SellerAuctionCentre')");
  });
});
