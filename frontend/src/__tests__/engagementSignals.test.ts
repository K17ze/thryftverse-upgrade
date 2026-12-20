/**
 * Rapid-skip signal emission — the wire contract behind the feed's dwell
 * verdicts.
 *
 * The locks:
 *  - The signal only leaves for a signed-in user with the exact action,
 *    strength and measured dwell the verdict carried.
 *  - DEDUPE is per (user, listing, UTC day): the idempotency key is stable
 *    within the window, so the backend's (user_id, idempotency_key) unique
 *    index collapses repeat skips of the same listing — the grammar the
 *    interactions endpoint's existing dedupe provides, not a new one.
 *  - Attribution follows the hide flow: the attributed write first, retried
 *    once unattributed when the route rejects the serve attribution.
 *  - A guest produces no request at all — the write could never persist.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  fetchJson: vi.fn(async (..._args: unknown[]) => ({})),
  storeState: {
    currentUser: { id: 'user-a' } as { id: string } | null,
  },
}));

vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => h.fetchJson(...args),
}));

vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof h.storeState) => unknown) => selector(h.storeState);
  useStore.getState = () => h.storeState;
  return { useStore };
});

import {
  reportRapidSkip,
  engagementWindowIdempotencyKey,
} from '../platform/product/engagementSignals';

const calledBodies = () =>
  h.fetchJson.mock.calls.map((c) => JSON.parse((c[1] as { body: string }).body));
const calledUrls = () => h.fetchJson.mock.calls.map((c) => String(c[0]));

beforeEach(() => {
  vi.clearAllMocks();
  h.storeState.currentUser = { id: 'user-a' };
  h.fetchJson.mockResolvedValue({});
});

describe('engagement window key — the (user, listing, window) dedupe grammar', () => {
  it('is stable within a UTC day and turns over with the day', () => {
    const morning = new Date('2026-12-20T02:00:00.000Z');
    const night = new Date('2026-12-20T23:59:59.000Z');
    const nextDay = new Date('2026-12-21T00:00:00.000Z');
    expect(engagementWindowIdempotencyKey('rapid_skip', 'l1', morning))
      .toBe(engagementWindowIdempotencyKey('rapid_skip', 'l1', night));
    expect(engagementWindowIdempotencyKey('rapid_skip', 'l1', morning))
      .not.toBe(engagementWindowIdempotencyKey('rapid_skip', 'l1', nextDay));
    // The key satisfies the endpoint's schema bounds (min 8, max 160) even
    // for a UUID listing id — the window token must never fail validation.
    const uuid = '2b7c1f0a-9d4e-4a11-8a2b-0f6c1d2e3a44';
    const key = engagementWindowIdempotencyKey('rapid_skip', uuid, morning);
    expect(key.length).toBeGreaterThanOrEqual(8);
    expect(key.length).toBeLessThanOrEqual(160);
  });
});

describe('reportRapidSkip — wire contract', () => {
  it('posts the measured skip verdict with a window-stable key', async () => {
    const ok = await reportRapidSkip('listing-1', { surface: 'home' }, 430.6);
    expect(ok).toBe(true);
    expect(calledUrls().every((u) => u === '/interactions')).toBe(true);
    const body = calledBodies()[0];
    expect(body).toMatchObject({
      userId: 'user-a',
      listingId: 'listing-1',
      action: 'rapid_skip',
      strength: 1,
      surface: 'home',
      metadata: { dwellMs: 431 },
    });
    // The dedupe window is the key itself: same listing, same day, same key.
    expect(body.idempotencyKey).toBe(
      engagementWindowIdempotencyKey('rapid_skip', 'listing-1'),
    );
    expect(body.idempotencyKey).not.toContain(String(Date.now()));
  });

  it('attributes the skip to the serve that produced the item when resolvable', async () => {
    await reportRapidSkip(
      'listing-1',
      { surface: 'home', resolveRequestId: (id) => (id === 'listing-1' ? 'rec-abc12345' : null) },
      500,
    );
    expect(calledBodies()[0].requestId).toBe('rec-abc12345');
  });

  it('writes honestly unattributed when no serve resolved', async () => {
    await reportRapidSkip('listing-1', { surface: 'home', resolveRequestId: () => null }, 500);
    const body = calledBodies()[0];
    expect(body.requestId).toBeUndefined();
    expect(calledBodies()).toHaveLength(1);
  });

  it('retries once unattributed when the attributed write is rejected (422 grammar)', async () => {
    h.fetchJson
      .mockRejectedValueOnce(new Error('422 attribution mismatch'))
      .mockResolvedValue({});
    const ok = await reportRapidSkip(
      'listing-1',
      { surface: 'pdp', resolveRequestId: () => 'rec-stale000000000000000000' },
      300,
    );
    expect(ok).toBe(true);
    const bodies = calledBodies();
    expect(bodies).toHaveLength(2);
    expect(bodies[0].requestId).toBe('rec-stale000000000000000000');
    expect(bodies[1].requestId).toBeUndefined();
    // The retry keeps the same window key — it is the same signal.
    expect(bodies[1].idempotencyKey).toBe(bodies[0].idempotencyKey);
  });

  it('does not retry an unattributed failure — there is nothing left to drop', async () => {
    h.fetchJson.mockRejectedValue(new Error('offline'));
    const ok = await reportRapidSkip('listing-1', {}, 300);
    expect(ok).toBe(false);
    expect(calledBodies()).toHaveLength(1);
  });

  it('a guest skip posts nothing — the write could never persist', async () => {
    h.storeState.currentUser = null;
    const ok = await reportRapidSkip('listing-1', { surface: 'home' }, 300);
    expect(ok).toBe(false);
    expect(h.fetchJson).not.toHaveBeenCalled();
  });

  it('omits dwell metadata when the verdict carried none — no fabricated measurement', async () => {
    await reportRapidSkip('listing-1', { surface: 'home' });
    expect(calledBodies()[0].metadata).toBeUndefined();
  });
});