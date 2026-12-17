/**
 * T1 / R2 — live-bid attempt identity + recovery.
 *
 * The contract under test:
 *
 *   1. The attempt identity { userId, sessionId, lotId, amount, clientBidId }
 *      is persisted BEFORE the POST is issued and is the only key recovery
 *      may use. A lost response, remount, relaunch, lot rollover or account
 *      switch always resolves against the attempt — never the lot that
 *      happens to be on screen.
 *   2. placeStreamBid carries the caller-generated clientBidId AND the
 *      attempt's lotId on the wire, so the server can reject a replay that
 *      would land on a different (newly pinned) lot with LOT_MISMATCH.
 *   3. checkBidStatus resolves a committed attempt through the read-only
 *      lookup first — no second write — and only re-issues the SAME key on
 *      the SAME lot when the server holds no committed row. Outcomes are
 *      never fabricated: unreachable servers stay honestly 'unknown'.
 *
 * Service cases run the PRODUCTION branch (demo branches are honest but
 * trivial) by re-importing the module with __DEV__ = false — the same
 * pattern as liveH6Contracts.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ── apiClient boundary ───────────────────────────────────────────────────
const fetchJsonMock = vi.hoisted(() => vi.fn());
const fetchWithAuthMock = vi.hoisted(() => vi.fn());
const ApiRequestErrorMock = vi.hoisted(
  () =>
    class ApiRequestError extends Error {
      status?: number;
      code?: string | null;
      constructor(message: string, status?: number, code?: string | null) {
        super(message);
        this.name = 'ApiRequestError';
        this.status = status;
        this.code = code ?? null;
      }
    },
);
vi.mock('../lib/apiClient', () => ({
  fetchJson: fetchJsonMock,
  fetchWithAuth: fetchWithAuthMock,
  ApiRequestError: ApiRequestErrorMock,
  parseApiError: (error: unknown, fallback = 'Request failed') => ({
    message: error instanceof Error ? error.message : fallback,
    code: (error as { code?: string | null }).code ?? null,
    status: (error as { status?: number }).status,
    isNetworkError: (error as { status?: number }).status === undefined,
  }),
}));
vi.mock('../platform/realtime', () => ({ getRealtimeClient: () => null }));
vi.mock('../services/liveBroadcastApi', () => ({
  loadLocalReminderIds: () => Promise.resolve(new Set<string>()),
}));

import {
  clearAllLiveBidAttempts,
  getLatestPendingLiveBidAttempt,
  getLiveBidAttempt,
  markStaleLiveBidAttempts,
  saveLiveBidAttempt,
  updateLiveBidAttempt,
  type LiveBidAttempt,
} from '../services/liveBidAttemptStore';
import type { LiveBidAttemptRef } from '../services/liveShoppingApi';

// ── Service import helper — production branch on demand ──────────────────
type LiveService = typeof import('../services/liveShoppingApi');
async function importLiveService(): Promise<LiveService> {
  vi.resetModules();
  vi.stubGlobal('__DEV__', false);
  return import('../services/liveShoppingApi');
}

// ── Fixtures ─────────────────────────────────────────────────────────────
const ISO_NOW = '2026-10-16T10:00:00.000Z';

const makeAttempt = (over: Partial<LiveBidAttempt> = {}): LiveBidAttempt => ({
  clientBidId: 'bid-1',
  userId: 'u-1',
  sessionId: 'sess-1',
  lotId: 'lot-1',
  amount: 42,
  maxBid: null,
  state: 'sending',
  failureCode: null,
  requestStartedAt: ISO_NOW,
  lastCheckedAt: null,
  dismissed: false,
  ...over,
});

const ATTEMPT_REF: LiveBidAttemptRef = {
  sessionId: 'sess-1',
  lotId: 'lot-original',
  amount: 42,
  clientBidId: 'bid-1',
};

const backendLot = {
  sessionId: 'sess-1',
  listingId: 'listing-1',
  lotId: 'lot-original',
  lotNumber: 1,
  currentPrice: 42,
  bidCount: 2,
  updatedAt: ISO_NOW,
  lotStatus: 'open',
};

const backendRoom = (id: string, over: Record<string, unknown> = {}) => ({
  roomId: id,
  title: `Show ${id}`,
  hostUserId: 'host-1',
  status: 'live',
  roomUrl: `livekit://room/${id}`,
  viewerCount: 10,
  createdAt: '2026-10-16T09:00:00.000Z',
  ...over,
});

const backendBid = {
  id: 'srv-bid-1',
  sessionId: 'sess-1',
  listingId: 'listing-1',
  lotNumber: 1,
  lotId: 'lot-original',
  bidderId: 'u-1',
  bidderHandleMasked: 'u***',
  bidderName: 'You',
  amount: 42,
  maxBid: null,
  isProxy: false,
  status: 'accepted',
  rejectionCode: null,
  createdAt: ISO_NOW,
};

/** Minimal Response-shaped object for the fetchWithAuth lookup boundary. */
const lookupResponse = (status: number, body: unknown) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body),
});

beforeEach(() => {
  clearAllLiveBidAttempts();
  fetchJsonMock.mockReset();
  fetchWithAuthMock.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

// ════════════════════════════════════════════════════════════════════════
// Durable attempt store — the identity survives everything but the truth
// ════════════════════════════════════════════════════════════════════════

describe('liveBidAttemptStore — durable attempt identity', () => {
  it('persists the immutable identity before the POST is issued', () => {
    saveLiveBidAttempt(makeAttempt());

    const persisted = getLiveBidAttempt('bid-1');
    expect(persisted).toMatchObject({
      clientBidId: 'bid-1',
      userId: 'u-1',
      sessionId: 'sess-1',
      lotId: 'lot-1',
      amount: 42,
      state: 'sending',
    });
  });

  it('a stale in-flight attempt resurfaces after relaunch — honestly unknown', () => {
    // The app was killed 60s ago with the POST in flight; the record is
    // still 'sending' on disk. On mount it must reclassify to 'unknown'
    // (the POST may or may not have committed — only the server knows).
    saveLiveBidAttempt(
      makeAttempt({ requestStartedAt: new Date(Date.now() - 60_000).toISOString() }),
    );

    markStaleLiveBidAttempts();

    expect(getLiveBidAttempt('bid-1')?.state).toBe('unknown');
    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-1')?.clientBidId).toBe('bid-1');
  });

  it('a fresh in-flight attempt does NOT resurface — the POST is plausibly live', () => {
    saveLiveBidAttempt(makeAttempt({ requestStartedAt: new Date().toISOString() }));

    markStaleLiveBidAttempts();

    expect(getLiveBidAttempt('bid-1')?.state).toBe('sending');
    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-1')).toBeNull();
  });

  it('recovery is scoped to the owning account and session — account switch is safe', () => {
    saveLiveBidAttempt(
      makeAttempt({
        userId: 'u-other',
        requestStartedAt: new Date(Date.now() - 60_000).toISOString(),
      }),
    );
    saveLiveBidAttempt(
      makeAttempt({
        clientBidId: 'bid-2',
        sessionId: 'sess-other',
        state: 'unknown',
      }),
    );

    markStaleLiveBidAttempts();

    // u-1 in sess-1 sees neither another account's attempt nor another
    // session's — a bid can never be resurrected under the wrong identity.
    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-1')).toBeNull();
    // The owning account/session still sees its own.
    expect(getLatestPendingLiveBidAttempt('u-other', 'sess-1')?.clientBidId).toBe('bid-1');
    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-other')?.clientBidId).toBe('bid-2');
  });

  it('dismissed attempts never resurface but stay auditable', () => {
    saveLiveBidAttempt(makeAttempt({ state: 'unknown' }));
    updateLiveBidAttempt('bid-1', { dismissed: true });

    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-1')).toBeNull();
    // The record is kept — keyed to its original lot — as an audit trail.
    expect(getLiveBidAttempt('bid-1')?.lotId).toBe('lot-1');
  });

  it('terminal attempts are never resurfaced for recovery', () => {
    saveLiveBidAttempt(makeAttempt({ state: 'accepted' }));
    saveLiveBidAttempt(makeAttempt({ clientBidId: 'bid-2', state: 'rejected' }));

    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-1')).toBeNull();
  });

  it('pending records are never evicted by the store bound', () => {
    // The pending attempt sits at the OLDEST index slot once 45 newer
    // terminal records arrive — eviction must drop terminals first and
    // keep the unresolved commitment.
    saveLiveBidAttempt(makeAttempt({ clientBidId: 'pending-1', state: 'unknown' }));
    for (let i = 0; i < 45; i++) {
      saveLiveBidAttempt(makeAttempt({ clientBidId: `done-${i}`, state: 'accepted' }));
    }

    expect(getLiveBidAttempt('pending-1')).not.toBeNull();
    expect(getLatestPendingLiveBidAttempt('u-1', 'sess-1')?.clientBidId).toBe('pending-1');
  });
});

// ════════════════════════════════════════════════════════════════════════
// R2 — the attempt identity rides the wire
// ════════════════════════════════════════════════════════════════════════

describe('placeStreamBid — attempt identity on the wire', () => {
  it('POSTs the caller-generated key AND the attempt lot — never a private id', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, bid: backendBid, lot: backendLot });
    const svc = await importLiveService();

    const result = await svc.placeStreamBid('sess-1', 'lot-original', 42, 'bid-1');

    expect(fetchJsonMock).toHaveBeenCalledWith('/streaming/sessions/sess-1/bids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: 42, lotId: 'lot-original', clientBidId: 'bid-1' }),
    });
    expect(result.success).toBe(true);
    expect(result.clientBidId).toBe('bid-1');
  });

  it('mints an idempotency key only when the caller did not preallocate one', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, bid: backendBid, lot: backendLot });
    const svc = await importLiveService();

    const result = await svc.placeStreamBid('sess-1', 'lot-original', 42);

    expect(result.clientBidId).toBeTruthy();
    const body = JSON.parse(fetchJsonMock.mock.calls[0][1].body as string);
    expect(body.clientBidId).toBe(result.clientBidId);
  });

  it('propagates the server failure code — a lot-mismatched bid is durably rejected', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: false,
      error: 'This lot has closed and another is now pinned',
      code: 'LOT_MISMATCH',
    });
    const svc = await importLiveService();

    const result = await svc.placeStreamBid('sess-1', 'lot-original', 42, 'bid-1');

    expect(result.success).toBe(false);
    expect(result.code).toBe('LOT_MISMATCH');
    expect(result.clientBidId).toBe('bid-1');
  });
});

// ════════════════════════════════════════════════════════════════════════
// R2 — recovery is attempt-keyed, lookup-first, and never fabricated
// ════════════════════════════════════════════════════════════════════════

describe('checkBidStatus — recovery against the persisted attempt', () => {
  it('resolves a committed attempt read-only — no second POST is issued', async () => {
    fetchWithAuthMock.mockResolvedValue(
      lookupResponse(200, { ok: true, status: 'acknowledged', bid: backendBid, lot: backendLot }),
    );
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(fetchWithAuthMock).toHaveBeenCalledWith(
      '/streaming/sessions/sess-1/bids/lookup-by-key/bid-1',
    );
    expect(result.status).toBe('accepted');
    expect(result.lot?.lotId).toBe('lot-original');
    // The recovery never re-POSTs when the outcome is already known.
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it('a durably rejected bid resolves rejected with its machine code', async () => {
    fetchWithAuthMock.mockResolvedValue(
      lookupResponse(200, {
        ok: true,
        status: 'acknowledged',
        bid: { ...backendBid, status: 'rejected', rejectionCode: 'RESERVE_NOT_MET' },
        lot: backendLot,
      }),
    );
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(result.status).toBe('rejected');
    expect(result.code).toBe('RESERVE_NOT_MET');
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it('re-issues the SAME key on the ORIGINAL lot after a rollover', async () => {
    // The original POST never committed (server holds no row for the key)
    // and the host has since pinned a different lot. The replay must carry
    // the attempt's lotId — 'lot-original' — so the server can reject it
    // rather than apply the bid to whatever lot is now on screen.
    fetchWithAuthMock.mockResolvedValue(lookupResponse(404, { ok: false, status: 'safe_to_retry' }));
    fetchJsonMock.mockResolvedValue({ ok: true, bid: backendBid, lot: backendLot });
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(fetchJsonMock).toHaveBeenCalledWith('/streaming/sessions/sess-1/bids', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: 42,
        lotId: 'lot-original',
        clientBidId: 'bid-1',
      }),
    });
    expect(result.status).toBe('accepted');
  });

  it('falls back to the same-key replay when the lookup endpoint is unavailable', async () => {
    // Older deploys 404 without the contract marker — the recovery must
    // still converge through the idempotent POST rather than dying.
    fetchWithAuthMock.mockResolvedValue(lookupResponse(404, { ok: false, error: 'Not found' }));
    fetchJsonMock.mockResolvedValue({ ok: true, bid: backendBid, lot: backendLot });
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(result.status).toBe('accepted');
    expect(fetchJsonMock).toHaveBeenCalledTimes(1);
  });

  it('a lot-mismatched replay surfaces LOT_MISMATCH as a durable rejection', async () => {
    fetchWithAuthMock.mockResolvedValue(lookupResponse(404, { ok: false, status: 'safe_to_retry' }));
    fetchJsonMock.mockResolvedValue({
      ok: false,
      error: 'This lot has closed and another is now pinned',
      code: 'LOT_MISMATCH',
    });
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(result.status).toBe('rejected');
    expect(result.code).toBe('LOT_MISMATCH');
  });

  it('lookup transport failure stays honestly unknown — and never guesses via POST', async () => {
    fetchWithAuthMock.mockRejectedValue(new ApiRequestErrorMock('network down'));
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(result.status).toBe('unknown');
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it('a transport failure on the replay keeps the outcome unknown', async () => {
    fetchWithAuthMock.mockResolvedValue(lookupResponse(404, { ok: false, status: 'safe_to_retry' }));
    fetchJsonMock.mockRejectedValue(new ApiRequestErrorMock('network down'));
    const svc = await importLiveService();

    const result = await svc.checkBidStatus(ATTEMPT_REF);

    expect(result.status).toBe('unknown');
  });
});

describe('lookupBidOutcome — read-only remount reconciliation', () => {
  it('acknowledged + committed bid resolves accepted with the server lot', async () => {
    fetchWithAuthMock.mockResolvedValue(
      lookupResponse(200, { ok: true, status: 'acknowledged', bid: backendBid, lot: backendLot }),
    );
    const svc = await importLiveService();

    const result = await svc.lookupBidOutcome(ATTEMPT_REF);

    expect(result.status).toBe('accepted');
    expect(result.lot?.listingId).toBe('listing-1');
  });

  it('no committed row stays unknown — a never-landed bid is never confirmed', async () => {
    fetchWithAuthMock.mockResolvedValue(lookupResponse(404, { ok: false, status: 'safe_to_retry' }));
    const svc = await importLiveService();

    expect((await svc.lookupBidOutcome(ATTEMPT_REF)).status).toBe('unknown');
  });

  it('an unreachable server stays unknown — recovery can be retried', async () => {
    fetchWithAuthMock.mockRejectedValue(new ApiRequestErrorMock('offline'));
    const svc = await importLiveService();

    expect((await svc.lookupBidOutcome(ATTEMPT_REF)).status).toBe('unknown');
  });
});

// ════════════════════════════════════════════════════════════════════════
// R6 — the browse pagination + category contract rides the wire
// ════════════════════════════════════════════════════════════════════════

describe('fetchLiveSessions — server-driven keyset contract', () => {
  it('honours cursor, category, status and limit on the request', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, sessions: [], nextCursor: null });
    const svc = await importLiveService();

    await svc.fetchLiveSessions({ cursor: 'cur-1', category: 'Sneakers', status: 'live', limit: 50 });

    expect(fetchJsonMock).toHaveBeenCalledWith(
      '/streaming/sessions?cursor=cur-1&category=Sneakers&status=live&limit=50',
    );
  });

  it('omits the category param for the unfiltered "All" tab', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, sessions: [], nextCursor: null });
    const svc = await importLiveService();

    await svc.fetchLiveSessions({ category: 'All' });

    expect(fetchJsonMock).toHaveBeenCalledWith('/streaming/sessions');
  });

  it('surfaces nextCursor truthfully — present while the server has more', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      sessions: [backendRoom('s1'), backendRoom('s2')],
      nextCursor: 'ended:2026-10-15T00:00:00.000Z:s2',
    });
    const svc = await importLiveService();

    const page = await svc.fetchLiveSessions();

    expect(page.cursor).toBe('ended:2026-10-15T00:00:00.000Z:s2');
    expect(page.sessions.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('reports cursor null when the server declares the list exhausted', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, sessions: [backendRoom('s1')] });
    const svc = await importLiveService();

    const page = await svc.fetchLiveSessions();

    expect(page.cursor).toBeNull();
  });

  it('carries the server session category through the mapper', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      sessions: [backendRoom('s1', { category: 'Sneakers' }), backendRoom('s2', { category: null })],
      nextCursor: null,
    });
    const svc = await importLiveService();

    const page = await svc.fetchLiveSessions();

    expect(page.sessions[0].category).toBe('Sneakers');
    // No category on the session → honest absence collapses to 'All'.
    expect(page.sessions[1].category).toBe('All');
  });
});

describe('fetchPastStreams — replay listing reads the ended bucket', () => {
  it('requests status=ended server-side rather than filtering page one', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      sessions: [backendRoom('e1', { status: 'ended', endedAt: '2026-10-15T20:00:00.000Z' })],
      nextCursor: null,
    });
    const svc = await importLiveService();

    const replays = await svc.fetchPastStreams({ limit: 20 });

    expect(fetchJsonMock).toHaveBeenCalledWith('/streaming/sessions?limit=20&status=ended');
    expect(replays).toHaveLength(1);
    expect(replays[0].status).toBe('ended');
  });
});
