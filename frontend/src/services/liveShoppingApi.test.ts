/**
 * liveShoppingApi contract tests — the backend→viewer lot projection and
 * the bid wire contracts.
 *
 * `backend/api/src/routes/liveLotEngine.ts` is the contract truth: the wire
 * status set is scheduled | open | closing | sold | passed | cancelled.
 * Anything outside that set (a new status the client hasn't been taught, a
 * null, a corrupt payload) must degrade to 'upcoming' — never 'active'.
 * Mapping unknown → active would render bid and buy-now affordances on a lot
 * whose auction state the client does not actually know.
 *
 * The bid contracts under test (streaming.ts + migration 358):
 *   - placeStreamBid sends `ceiling` (and ONLY sends it when armed — the
 *     field's absence is what the server reads as "no ceiling");
 *   - the response/replay echo (bid.maxBid / isProxy / maxBidActive /
 *     isHighBidder) flows onto BidResult — the dock's armed state reads
 *     the contract flag, never an inference;
 *   - checkBidStatus's same-key retry re-sends the attempt's persisted
 *     ceiling, so the replayed contract matches the committed one;
 *   - fetchLotBidHistory reads the masked ledger and refuses to answer an
 *     un-answered contract with an empty list;
 *   - subscribeToBids maps the broadcast's wire names (createdAt, masked
 *     handle, ceiling echo, leader handle) onto the frontend contract.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── apiClient boundary — the wire is asserted, not executed ──────────────
const fetchJsonMock = vi.hoisted(() => vi.fn());
const fetchWithAuthMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/apiClient', () => ({
  fetchJson: (...args: unknown[]) => fetchJsonMock(...args),
  fetchWithAuth: (...args: unknown[]) => fetchWithAuthMock(...args),
  ApiRequestError: class ApiRequestError extends Error {
    status?: number;
    constructor(message: string, status?: number) {
      super(message);
      this.name = 'ApiRequestError';
      this.status = status;
    }
  },
  parseApiError: (error: unknown, fallback = 'Request failed') => ({
    message: error instanceof Error ? error.message : fallback,
  }),
}));

// ── Realtime boundary — a fake client whose topic handlers the test drives
//    with backend-shaped envelopes ──
type Envelope = { type: string; payload: unknown; timestamp: string };
const topicHandlers = vi.hoisted(() => new Map<string, Array<(e: Envelope) => void>>());
const fakeRealtimeClient = vi.hoisted(() => ({
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  on: (topic: string, handler: (e: Envelope) => void) => {
    const arr = topicHandlers.get(topic) ?? [];
    arr.push(handler);
    topicHandlers.set(topic, arr);
    return () => {
      topicHandlers.set(topic, (topicHandlers.get(topic) ?? []).filter((h) => h !== handler));
    };
  },
}));
vi.mock('../platform/realtime', () => ({
  getRealtimeClient: () => fakeRealtimeClient,
}));

vi.mock('./liveBroadcastApi', () => ({
  loadLocalReminderIds: () => Promise.resolve(new Set<string>()),
}));

import { backendLotStatusToLive, fetchLotBidHistory, type BidEventPayload } from './liveShoppingApi';

/** The production-branch service instance (setup.ts pins __DEV__ = true, so
 *  the demo branch is the default import). */
async function importLiveService(): Promise<typeof import('./liveShoppingApi')> {
  vi.resetModules();
  vi.stubGlobal('__DEV__', false);
  return import('./liveShoppingApi');
}

/** The minimal current-lot projection mapBackendCurrentLot consumes. */
const lotProjection = (overrides: Record<string, unknown> = {}) => ({
  sessionId: 's1',
  listingId: 'listing-1',
  lotNumber: 1,
  currentPrice: 55,
  bidCount: 3,
  updatedAt: '2026-12-16T10:00:00.000Z',
  lotId: 'lot-1',
  lotStatus: 'open',
  ...overrides,
});

beforeEach(() => {
  fetchJsonMock.mockReset();
  fetchWithAuthMock.mockReset();
  topicHandlers.clear();
  fakeRealtimeClient.subscribe.mockClear();
  fakeRealtimeClient.unsubscribe.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('backendLotStatusToLive — wire status → viewer lot status', () => {
  it('maps every liveLotEngine status onto the viewer enum', () => {
    // scheduled → upcoming: pinned ahead of open, no affordances.
    expect(backendLotStatusToLive('scheduled')).toBe('upcoming');
    // open + closing are the two biddable states.
    expect(backendLotStatusToLive('open')).toBe('active');
    expect(backendLotStatusToLive('closing')).toBe('active');
    // Terminal states.
    expect(backendLotStatusToLive('sold')).toBe('sold');
    expect(backendLotStatusToLive('passed')).toBe('passed');
    expect(backendLotStatusToLive('cancelled')).toBe('passed');
  });

  it('an unknown status degrades to upcoming — never to a biddable state', () => {
    for (const status of ['in_progress', 'LIVE', 'settling', 'removed', 'ENDED']) {
      expect(backendLotStatusToLive(status)).toBe('upcoming');
    }
  });

  it('absent or null status degrades to upcoming', () => {
    expect(backendLotStatusToLive(undefined)).toBe('upcoming');
    expect(backendLotStatusToLive(null)).toBe('upcoming');
    expect(backendLotStatusToLive('')).toBe('upcoming');
  });
});

describe('placeStreamBid — the ceiling contract (migration 358)', () => {
  it('sends the ceiling with the bid when one is armed', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      bid: {
        id: 'bid-1',
        sessionId: 's1',
        listingId: 'listing-1',
        lotNumber: 1,
        bidderId: 'u-1',
        bidderName: 'viewer',
        bidderHandleMasked: 'v***r',
        amount: 42,
        maxBid: 120,
        isProxy: true,
        createdAt: '2026-12-16T10:00:00.000Z',
      },
      lot: lotProjection(),
      maxBidActive: true,
      isHighBidder: true,
    });
    const svc = await importLiveService();

    const res = await svc.placeStreamBid('s1', 'lot-1', 42, 'bid-key-1', 120);

    expect(fetchJsonMock).toHaveBeenCalledWith(
      '/streaming/sessions/s1/bids',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          amount: 42,
          lotId: 'lot-1',
          clientBidId: 'bid-key-1',
          ceiling: 120,
        }),
      }),
    );
    // The response's contract flags reach the caller — the dock's armed
    // state reads maxBidActive, never an inference.
    expect(res.success).toBe(true);
    expect(res.maxBidActive).toBe(true);
    expect(res.isHighBidder).toBe(true);
    expect(res.bid?.maxBid).toBe(120);
    expect(res.bid?.isProxy).toBe(true);
    expect(res.bid?.bidderHandleMasked).toBe('v***r');
  });

  it('omits the ceiling field entirely on a plain bid', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      bid: {
        id: 'bid-2',
        sessionId: 's1',
        listingId: 'listing-1',
        lotNumber: 1,
        bidderId: 'u-1',
        bidderName: 'viewer',
        amount: 42,
        createdAt: '2026-12-16T10:00:00.000Z',
      },
      lot: lotProjection(),
    });
    const svc = await importLiveService();

    await svc.placeStreamBid('s1', 'lot-1', 42, 'bid-key-2');

    const body = JSON.parse(
      (fetchJsonMock.mock.calls[0][1] as { body: string }).body,
    ) as Record<string, unknown>;
    // The field's absence — not a null — is the server's "no ceiling".
    expect('ceiling' in body).toBe(false);
    expect(body.amount).toBe(42);
  });

  it("the idempotent replay carries the committed row's echo and flags", async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      success: true,
      idempotent: true,
      bid: {
        id: 'bid-3',
        sessionId: 's1',
        listingId: 'listing-1',
        lotNumber: 1,
        bidderId: 'u-1',
        bidderName: 'viewer',
        bidderHandleMasked: 'v***r',
        amount: 42,
        maxBid: 120,
        isProxy: true,
        createdAt: '2026-12-16T10:00:00.000Z',
      },
      lot: lotProjection(),
      maxBidActive: false,
      isHighBidder: false,
    });
    const svc = await importLiveService();

    const res = await svc.placeStreamBid('s1', 'lot-1', 42, 'bid-key-3', 120);

    expect(res.idempotent).toBe(true);
    // A displaced bidder's replay reports the dead ceiling honestly —
    // maxBidActive false, and the committed row's amount is readable.
    expect(res.maxBidActive).toBe(false);
    expect(res.bid?.amount).toBe(42);
    expect(res.bid?.maxBid).toBe(120);
  });
});

describe("checkBidStatus — the same-key retry carries the attempt's ceiling", () => {
  it('re-POSTs with the persisted ceiling when the lookup found no row', async () => {
    // lookup-by-key answers 404 safe_to_retry → the same-key retry runs.
    fetchWithAuthMock.mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ ok: false, status: 'safe_to_retry' }),
    });
    fetchJsonMock.mockResolvedValue({
      ok: true,
      bid: {
        id: 'bid-4',
        sessionId: 's1',
        listingId: 'listing-1',
        lotNumber: 1,
        bidderId: 'u-1',
        bidderName: 'viewer',
        amount: 42,
        maxBid: 120,
        isProxy: true,
        createdAt: '2026-12-16T10:00:00.000Z',
      },
      lot: lotProjection(),
      maxBidActive: true,
    });
    const svc = await importLiveService();

    const res = await svc.checkBidStatus({
      sessionId: 's1',
      lotId: 'lot-1',
      amount: 42,
      clientBidId: 'bid-key-4',
      maxBid: 120,
    });

    const postBody = JSON.parse(
      (fetchJsonMock.mock.calls[0][1] as { body: string }).body,
    ) as Record<string, unknown>;
    // The attempt is the identity — ceiling included — so the replayed
    // contract matches the one the original POST carried.
    expect(postBody.clientBidId).toBe('bid-key-4');
    expect(postBody.ceiling).toBe(120);
    expect(res.status).toBe('accepted');
  });
});

describe('fetchLotBidHistory — the masked ledger read', () => {
  it('GETs the lot ledger route and returns the rows', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      bids: [
        {
          id: 'row-1',
          amount: 55,
          bidderHandleMasked: 'a***n',
          isAuto: false,
          isProxy: true,
          createdAt: '2026-12-16T09:59:00.000Z',
        },
      ],
    });
    const svc = await importLiveService();

    const rows = await svc.fetchLotBidHistory('s1', 'lot-1');

    expect(fetchJsonMock).toHaveBeenCalledWith(
      '/streaming/sessions/s1/lots/lot-1/bids',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].bidderHandleMasked).toBe('a***n');
    expect(rows[0].isAuto).toBe(false);
  });

  it('throws when the response does not answer the contract — never an empty ledger', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true });
    const svc = await importLiveService();

    await expect(svc.fetchLotBidHistory('s1', 'lot-1')).rejects.toThrow();
  });

  it('the demo branch answers an empty list — no fabricated history', async () => {
    // The statically-imported instance runs the demo branch (setup pins
    // __DEV__ = true): the demo mock has no durable ledger.
    const rows = await fetchLotBidHistory('s1', 'lot-1');
    expect(rows).toEqual([]);
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });
});

describe('subscribeToBids — the broadcast mapping', () => {
  it('maps the wire bid (masked handle, ceiling echo, createdAt) and the leader fields', async () => {
    const svc = await importLiveService();
    const payloads: BidEventPayload[] = [];
    svc.subscribeToBids('s1', (payload) => payloads.push(payload));

    (topicHandlers.get('live.session:s1') ?? []).forEach((handler) =>
      handler({
        type: 'live.bid.placed',
        payload: {
          lotId: 'lot-1',
          bid: {
            id: 'bid-5',
            sessionId: 's1',
            listingId: 'listing-1',
            lotNumber: 1,
            bidderHandleMasked: 'v***r',
            amount: 60,
            maxBid: 150,
            isProxy: true,
            createdAt: '2026-12-16T10:01:00.000Z',
          },
          lot: lotProjection({ currentPrice: 60, bidCount: 4 }),
          newCurrentPrice: 60,
          newBidCount: 4,
          leadingBidderHandleMasked: 'v***r',
          defenceFired: false,
        },
        timestamp: '2026-12-16T10:01:00.000Z',
      }));

    expect(payloads).toHaveLength(1);
    const payload = payloads[0];
    expect(payload.bid.bidderHandleMasked).toBe('v***r');
    expect(payload.bid.maxBid).toBe(150);
    expect(payload.bid.isProxy).toBe(true);
    // The wire's createdAt normalises onto the frontend's timestamp.
    expect(payload.bid.timestamp).toBe('2026-12-16T10:01:00.000Z');
    // The post-resolution leadership — masked only — rides the payload for
    // the armed-ceiling displacement check.
    expect(payload.leadingBidderHandleMasked).toBe('v***r');
    expect(payload.defenceFired).toBe(false);
    expect(payload.newCurrentPrice).toBe(60);
  });
});