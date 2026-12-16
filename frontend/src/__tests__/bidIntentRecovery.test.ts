/**
 * Session-death bid recovery — the in-flight intent record (item 7).
 *
 * The contract under test:
 *
 *   1. The intent { userId, auctionId, auctionTitle, amountGbp,
 *      idempotencyKey } is persisted BEFORE the bid POST is issued and is
 *      the only thing that survives the navigator remount a dead session
 *      causes — the sheet that would reconcile it is destroyed, and its
 *      idempotency key lived only in a ref.
 *   2. A definitively resolved POST (committed or refused) clears the
 *      record; only the AMBIGUOUS window keeps one — the resume state
 *      exists precisely for that window.
 *   3. Resolution rides the EXISTING lookup-by-key idempotency path: the
 *      server proves the outcome ('placed' / 'not_placed' clear the
 *      record; an unprovable lookup stays honestly 'unknown' and the
 *      record retires on its TTL). Outcomes are never fabricated.
 *   4. The record is user-scoped for resolution and TTL-bounded for the
 *      auth surface's resume line — a month-old interruption is never
 *      narrated.
 *
 * Harness: the liveBidAttemptRecovery pattern — the marketApi boundary is
 * mocked, the real store module runs against the in-memory MMKV fallback
 * vitest gets by default.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const lookupMock = vi.hoisted(() => vi.fn());
vi.mock('../services/marketApi', () => ({
  lookupAuctionBidByIdempotencyKey: lookupMock,
}));

import {
  captureBidIntent,
  clearBidIntent,
  getLatestUnresolvedBidIntent,
  resolveUnresolvedBidIntent,
  clearAllBidIntents,
  type BidIntent,
} from '../services/bidIntentStore';
import { appStorage } from '../storage/mmkv';

const USER_A = 'usr_a_member';
const USER_B = 'usr_b_member';

function intent(overrides: Partial<BidIntent> = {}): BidIntent {
  return {
    userId: USER_A,
    auctionId: 'auction_1',
    auctionTitle: 'Omega Speedmaster',
    amountGbp: 4200,
    idempotencyKey: 'bid-key-0001',
    dispatchedAt: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  clearAllBidIntents();
});

describe('capture and clearance', () => {
  it('persists the intent before the POST — the record survives the remount', () => {
    captureBidIntent(intent());
    const recovered = getLatestUnresolvedBidIntent();
    expect(recovered).not.toBeNull();
    expect(recovered?.idempotencyKey).toBe('bid-key-0001');
    expect(recovered?.auctionTitle).toBe('Omega Speedmaster');
  });

  it('a committed or definitively refused POST clears the record — only the ambiguous window keeps one', () => {
    captureBidIntent(intent());
    clearBidIntent(USER_A, 'auction_1');
    expect(getLatestUnresolvedBidIntent()).toBeNull();
  });

  it('a new attempt on the same auction supersedes the previous intent', () => {
    captureBidIntent(intent({ idempotencyKey: 'bid-key-old' }));
    captureBidIntent(intent({ idempotencyKey: 'bid-key-new' }));
    const recovered = getLatestUnresolvedBidIntent();
    expect(recovered?.idempotencyKey).toBe('bid-key-new');
  });
});

describe('the resume line', () => {
  it('returns the most recent unresolved intent', () => {
    captureBidIntent(intent({ auctionId: 'auction_old', dispatchedAt: new Date(Date.now() - 60_000).toISOString() }));
    captureBidIntent(intent({ auctionId: 'auction_new', dispatchedAt: new Date().toISOString() }));
    expect(getLatestUnresolvedBidIntent()?.auctionId).toBe('auction_new');
  });

  it('retires an expired intent — the auth surface never narrates a month-old interruption', () => {
    captureBidIntent(intent({ dispatchedAt: new Date(Date.now() - 49 * 60 * 60 * 1000).toISOString() }));
    expect(getLatestUnresolvedBidIntent()).toBeNull();
  });

  it('drops a corrupt record instead of guessing', () => {
    // The store's key shape: bid-intent:v1:<userId>:<auctionId>. A record
    // whose fields do not decode is retired on read, never returned as an
    // intent.
    appStorage.set(
      `bid-intent:v1:${encodeURIComponent(USER_A)}:${encodeURIComponent('auction_corrupt')}`,
      '{not-json',
    );
    appStorage.set('bid-intent:v1:index', JSON.stringify([
      `bid-intent:v1:${encodeURIComponent(USER_A)}:${encodeURIComponent('auction_corrupt')}`,
    ]));
    expect(getLatestUnresolvedBidIntent()).toBeNull();
  });
});

describe('post-sign-in resolution — the lookup-by-key path', () => {
  it('an acknowledged lookup resolves as placed and clears the record', async () => {
    captureBidIntent(intent());
    lookupMock.mockResolvedValueOnce({ status: 'acknowledged', value: {} });

    const resolution = await resolveUnresolvedBidIntent(USER_A);

    expect(resolution).toEqual({ outcome: 'placed', auctionTitle: 'Omega Speedmaster' });
    expect(lookupMock).toHaveBeenCalledWith('bid-key-0001');
    expect(getLatestUnresolvedBidIntent()).toBeNull();
  });

  it('a safe-to-retry lookup resolves as not placed and clears the record', async () => {
    captureBidIntent(intent());
    lookupMock.mockResolvedValueOnce({ status: 'safe_to_retry' });

    const resolution = await resolveUnresolvedBidIntent(USER_A);

    expect(resolution).toEqual({ outcome: 'not_placed', auctionTitle: 'Omega Speedmaster' });
    expect(getLatestUnresolvedBidIntent()).toBeNull();
  });

  it('an unprovable lookup stays honestly unknown and keeps the record', async () => {
    captureBidIntent(intent());
    lookupMock.mockResolvedValueOnce({ status: 'processing' });

    const resolution = await resolveUnresolvedBidIntent(USER_A);

    expect(resolution).toEqual({ outcome: 'unknown', auctionTitle: 'Omega Speedmaster' });
    // The record survives — fabricating a resolution is the one failure
    // this mechanism exists to prevent.
    expect(getLatestUnresolvedBidIntent()).not.toBeNull();
  });

  it('resolves only the requested user\'s intent — another account\'s record is untouched', async () => {
    captureBidIntent(intent({ userId: USER_B, auctionId: 'auction_b' }));
    captureBidIntent(intent({ userId: USER_A, auctionId: 'auction_a' }));
    lookupMock.mockResolvedValueOnce({ status: 'safe_to_retry' });

    const resolution = await resolveUnresolvedBidIntent(USER_A);

    expect(resolution?.outcome).toBe('not_placed');
    // USER_B's record is still there for USER_B's own resolution.
    expect(getLatestUnresolvedBidIntent()?.auctionId).toBe('auction_b');
  });

  it('a user with no unresolved intent resolves to null — the common case', async () => {
    const resolution = await resolveUnresolvedBidIntent(USER_A);
    expect(resolution).toBeNull();
    expect(lookupMock).not.toHaveBeenCalled();
  });
});