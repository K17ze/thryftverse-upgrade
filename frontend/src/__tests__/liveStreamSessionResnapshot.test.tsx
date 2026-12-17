import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * R8 — useLiveStreamSession resnapshot / reconnecting regression.
 *
 * The realtime transport emits a `resnapshot` signal when the sequence gap
 * on a topic is too large to replay (RealtimeClient.checkAndReplayGaps).
 * The viewer session hook must:
 *   - expose `reconnecting` mirrored from the transport state machine
 *   - refetch the canonical snapshot (session + chat history) on resnapshot
 *   - ignore resnapshot signals addressed to other topics
 *   - never let a superseded resnapshot fetch overwrite newer state
 *   - carry a lot purchase's reservation deadline onto the lot from
 *     lot.order_created, while leaving the facts that event does not name
 *     (the reservation's status, whether it has lapsed) unanswered — the
 *     surface may hold a deadline it was told, never a state it invented
 *
 * These FAIL on the pre-fix hook: it had no onResnapshot subscription and
 * no reconnecting state at all.
 */

// ── Service boundary ─────────────────────────────────────────────────────
const connectToStreamMock = vi.fn<(id: string) => Promise<unknown>>();
const fetchStreamChatSnapshotMock = vi.fn<
  (id: string) => Promise<{ messages: unknown[]; pinnedMessage: unknown | null }>
>();
const disconnectFromStreamMock = vi.fn();
// Captured realtime subscribers — the hook routes live.like and the
// pinned/unpinned pair through these.
const likeHandlers: Array<(p: { sessionId?: string; totalLikes: number }) => void> = [];
const pinnedHandlers: Array<(m: unknown) => void> = [];
// Captured stream-event subscribers — the lot lifecycle and checkout-hold cases
// below drive the same callback the realtime client would.
const streamEventHandlers: Array<(event: { type: string; payload: unknown }) => void> = [];
// Item 6 — the host's mid-stream pin converges the viewer dock through
// live.current_lot.update (lot_change) and the late-event guards read the
// bid channel, so both are captured here.
const bidHandlers: Array<(p: { lotId?: string; newCurrentPrice?: number; newBidCount?: number; closesAt?: string | null; extensionCount?: number }) => void> = [];
const lotChangeHandlers: Array<(p: { previousLotIndex: number; newLotIndex: number; lot: LiveLot }) => void> = [];
const fetchCurrentLotMock = vi.fn<() => Promise<unknown>>();

vi.mock('../services/liveShoppingApi', () => ({
  connectToStream: (id: string) => connectToStreamMock(id),
  disconnectFromStream: (id: string) => disconnectFromStreamMock(id),
  fetchStreamChatSnapshot: (id: string) => fetchStreamChatSnapshotMock(id),
  subscribeToStreamEvents: (_id: string, cb: (event: { type: string; payload: unknown }) => void) => {
    streamEventHandlers.push(cb);
    return () => {};
  },
  fetchCurrentLot: () => fetchCurrentLotMock(),
  subscribeToChat: () => () => {},
  subscribeToViewerCount: () => () => {},
  subscribeToBids: (_id: string, cb: (p: { lotId?: string; newCurrentPrice?: number; newBidCount?: number; closesAt?: string | null; extensionCount?: number }) => void) => {
    bidHandlers.push(cb);
    return () => {};
  },
  subscribeToLotChanges: (_id: string, cb: (p: { previousLotIndex: number; newLotIndex: number; lot: LiveLot }) => void) => {
    lotChangeHandlers.push(cb);
    return () => {};
  },
  subscribeToLikes: (_id: string, cb: (p: { sessionId?: string; totalLikes: number }) => void) => {
    likeHandlers.push(cb);
    return () => {};
  },
  subscribeToPinnedMessage: (_id: string, cb: (m: unknown) => void) => {
    pinnedHandlers.push(cb);
    return () => {};
  },
  liveSessionTopic: (id: string) => `live.session:${id}`,
}));

vi.mock('../services/profileApi', () => ({
  fetchPublicProfile: vi.fn(() => Promise.resolve(null)),
}));

vi.mock('../analytics', () => ({
  track: vi.fn(),
  identifyUser: vi.fn(),
  resetIdentity: vi.fn(),
}));

// ── Realtime boundary — a fake client exposing the state/resnapshot
//    listener contract the hook subscribes to. ──
type StateHandler = (state: string) => void;
type ResnapshotHandler = (topic: string) => void;
const stateHandlers = new Set<StateHandler>();
const resnapshotHandlers = new Set<ResnapshotHandler>();

const fakeRealtimeClient = {
  getState: () => 'connected',
  subscribe: vi.fn(),
  unsubscribe: vi.fn(),
  on: vi.fn(() => () => {}),
  onStateChange: (handler: StateHandler) => {
    stateHandlers.add(handler);
    return () => { stateHandlers.delete(handler); };
  },
  onResnapshot: (handler: ResnapshotHandler) => {
    resnapshotHandlers.add(handler);
    return () => { resnapshotHandlers.delete(handler); };
  },
};

const emitTransportState = (state: string) =>
  stateHandlers.forEach((handler) => handler(state));
const emitResnapshot = (topic: string) =>
  resnapshotHandlers.forEach((handler) => handler(topic));

vi.mock('../platform/realtime', () => ({
  useRealtimeSafe: () => ({ client: fakeRealtimeClient, connectionState: 'connected' }),
  getRealtimeClient: () => fakeRealtimeClient,
}));
import { useLiveStreamSession } from '../hooks/livestream/useLiveStreamSession';
import type { LiveLot, LiveStream } from '../services/liveShoppingApi';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const makeLot = (overrides: Partial<LiveLot> = {}): LiveLot => ({
  id: 'lot-1',
  listingId: 'listing-1',
  title: 'Vintage chore jacket',
  imageUri: '',
  startingPrice: 40,
  currentPrice: 55,
  bidCount: 3,
  status: 'active',
  ...overrides,
});

const makeStream = (overrides: Partial<LiveStream> = {}): LiveStream => ({
  id: 'session-1',
  sellerId: 'host-1',
  sellerName: 'host',
  title: 'Friday drop',
  status: 'live',
  startedAt: '2026-09-20T10:00:00.000Z',
  viewerCount: 100,
  likeCount: 0,
  currentLotIndex: 0,
  lots: [makeLot()],
  chatEnabled: true,
  isDemo: false,
  ...overrides,
});

type SessionHook = ReturnType<typeof useLiveStreamSession>;
let latest: SessionHook | null = null;

function Harness() {
  latest = useLiveStreamSession('session-1', 'viewer-1');
  return null;
}

async function mount() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Harness />);
  });
  return renderer;
}

const emitLike = async (payload: { sessionId?: string; totalLikes: number }) =>
  act(async () => { likeHandlers.forEach((cb) => cb(payload)); });
const emitPinned = async (message: unknown | null) =>
  act(async () => { pinnedHandlers.forEach((cb) => cb(message)); });

const emitStreamEvent = async (event: { type: string; payload: unknown }) =>
  act(async () => { streamEventHandlers.forEach((cb) => cb(event)); });

// Item 6 — the viewer-side pin convergence drivers: the lot_change channel
// (live.current_lot.update mapped through subscribeToLotChanges) and the
// bid channel the late-event guards read.
const emitLotChange = async (payload: { previousLotIndex: number; newLotIndex: number; lot: LiveLot }) =>
  act(async () => { lotChangeHandlers.forEach((cb) => cb(payload)); });
const emitBid = async (payload: { lotId?: string; newCurrentPrice?: number; newBidCount?: number }) =>
  act(async () => { bidHandlers.forEach((cb) => cb(payload)); });

const makeChatMessage = (overrides: Record<string, unknown> = {}) => ({
  id: 'msg-1',
  streamId: 'session-1',
  userId: 'viewer-9',
  userName: 'sophie_k',
  message: 'Size runs small!',
  timestamp: '2026-09-20T10:01:00.000Z',
  type: 'message',
  isSeller: false,
  ...overrides,
});

beforeEach(() => {
  connectToStreamMock.mockReset().mockResolvedValue(makeStream());
  fetchStreamChatSnapshotMock.mockReset().mockResolvedValue({ messages: [], pinnedMessage: null });
  disconnectFromStreamMock.mockReset();
  likeHandlers.length = 0;
  pinnedHandlers.length = 0;
  streamEventHandlers.length = 0;
  bidHandlers.length = 0;
  lotChangeHandlers.length = 0;
  fetchCurrentLotMock.mockReset().mockResolvedValue(null);
  stateHandlers.clear();
  resnapshotHandlers.clear();
  latest = null;
});

describe('useLiveStreamSession — resnapshot & reconnecting (R8)', () => {
  it('marks the feed reconnecting while the transport recovers', async () => {
    await mount();
    expect(latest?.connectionState).toBe('live');
    expect(latest?.reconnecting).toBe(false);

    await act(async () => {
      emitTransportState('reconnecting');
    });
    expect(latest?.reconnecting).toBe(true);

    await act(async () => {
      emitTransportState('connected');
    });
    expect(latest?.reconnecting).toBe(false);
  });

  it('refetches the canonical snapshot on resnapshot and clears reconnecting', async () => {
    await mount();
    expect(connectToStreamMock).toHaveBeenCalledTimes(1);

    const pendingSnapshot = deferred<LiveStream>();
    connectToStreamMock.mockImplementation(() => pendingSnapshot.promise);

    await act(async () => {
      emitResnapshot('live.session:session-1');
    });

    // The resnapshot kicked off a fresh snapshot fetch while the flag shows
    // the feed is stale.
    expect(connectToStreamMock).toHaveBeenCalledTimes(2);
    expect(fetchStreamChatSnapshotMock).toHaveBeenCalledTimes(1); // initial only — pending second call below
    expect(latest?.reconnecting).toBe(true);

    await act(async () => {
      pendingSnapshot.resolve(makeStream({ viewerCount: 250 }));
    });

    expect(fetchStreamChatSnapshotMock).toHaveBeenCalledTimes(2);
    expect(latest?.reconnecting).toBe(false);
    expect(latest?.connectionState).toBe('live');
    expect(latest?.viewerCount).toBe(250);
    expect(latest?.stream?.viewerCount).toBe(250);
  });

  it('ignores resnapshot signals addressed to other topics', async () => {
    await mount();
    expect(connectToStreamMock).toHaveBeenCalledTimes(1);

    await act(async () => {
      emitResnapshot('chat.conv-9');
      emitResnapshot('live.session:someone-else');
    });

    expect(connectToStreamMock).toHaveBeenCalledTimes(1);
    expect(latest?.reconnecting).toBe(false);
    expect(latest?.connectionState).toBe('live');
  });

  it('a superseded resnapshot fetch never overwrites the newer snapshot', async () => {
    await mount();

    const first = deferred<LiveStream>();
    const second = deferred<LiveStream>();
    connectToStreamMock
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise);

    await act(async () => {
      emitResnapshot('live.session:session-1');
      emitResnapshot('live.session:session-1');
    });
    expect(connectToStreamMock).toHaveBeenCalledTimes(3);

    // The newer fetch settles first — its snapshot wins.
    await act(async () => {
      second.resolve(makeStream({ viewerCount: 300 }));
    });
    expect(latest?.viewerCount).toBe(300);
    expect(latest?.reconnecting).toBe(false);

    // The superseded fetch resolves late — epoch-guarded, must be dropped.
    await act(async () => {
      first.resolve(makeStream({ viewerCount: 999 }));
    });
    expect(latest?.viewerCount).toBe(300);
  });

  it('converges to ended when the resnapshot discovers the stream finished', async () => {
    await mount();
    connectToStreamMock.mockResolvedValue(
      makeStream({ status: 'ended', endedAt: '2026-09-20T11:00:00.000Z' }));

    await act(async () => {
      emitResnapshot('live.session:session-1');
    });

    expect(latest?.connectionState).toBe('ended');
    expect(latest?.reconnecting).toBe(false);
  });
});

describe('useLiveStreamSession — the checkout hold a lot purchase creates (R46/R47)', () => {
  it('carries the deadline the purchase event names, and invents no state around it', async () => {
    await mount();
    expect(latest?.currentLot?.orderId).toBeUndefined();

    // The lot.order_created payload routes/liveLotEngine.ts emits: the reservation
    // identity and its deadline, and nothing about whether the window still
    // stands. Only the deadline may land on the lot.
    await emitStreamEvent({
      type: 'lot_update',
      payload: {
        lotId: 'lot-1',
        listingId: 'listing-1',
        orderId: 'order-9',
        reservationId: 'lres_9',
        expiresAt: '2099-01-01T00:31:00.000Z',
      },
    });

    expect(latest?.currentLot?.orderId).toBe('order-9');
    expect(latest?.currentLot?.reservationExpiresAt).toBe('2099-01-01T00:31:00.000Z');
    // The two facts the event did not name stay unanswered rather than guessed —
    // `resolveLotCheckoutHold` renders no hold line without them, and the
    // current-lot projection is what answers them.
    expect(latest?.currentLot?.reservationStatus ?? null).toBeNull();
    expect(latest?.currentLot?.reservationExpired ?? null).toBeNull();
  });

  it('an event that names no reservation puts no hold on the lot', async () => {
    await mount();
    // Identity privacy: the shared frame carries no winner id — the event
    // states the lot's facts and nothing about who won.
    await emitStreamEvent({
      type: 'lot_update',
      payload: { lotId: 'lot-1', listingId: 'listing-1', status: 'closing' },
    });
    expect(latest?.currentLot?.winnerId ?? null).toBeNull();
    expect(latest?.currentLot?.reservationExpiresAt ?? null).toBeNull();
  });

  it('a sold lifecycle event re-reads the entitled projection — the winner learns they won', async () => {
    await mount();
    // The shared lot.sold frame states the sale and no identity; the
    // per-user projection is what answers "did I win?".
    fetchCurrentLotMock.mockResolvedValue(
      makeLot({ lotId: 'lot-1', status: 'sold', winnerId: 'viewer-1' }),
    );
    expect(latest?.currentLot?.winnerId ?? null).toBeNull();

    await emitStreamEvent({
      type: 'lot_update',
      payload: {
        lot: { id: 'lot-1', listingId: 'listing-1', status: 'sold', highBidMinor: 6000 },
        highBidMinor: 6000,
      },
    });
    // Flush the bounded re-read the event armed.
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(fetchCurrentLotMock).toHaveBeenCalledTimes(1);
    expect(latest?.currentLot?.winnerId).toBe('viewer-1');
    expect(latest?.currentLot?.status).toBe('sold');
  });

  it('a third party\'s projection states no winner — the dock crowns nobody', async () => {
    await mount();
    // Same sold event; the entitled read answers null for a viewer who did
    // not win — null means "not yours", never "someone else won".
    fetchCurrentLotMock.mockResolvedValue(
      makeLot({ lotId: 'lot-1', status: 'sold', winnerId: null }),
    );

    await emitStreamEvent({
      type: 'lot_update',
      payload: { lot: { id: 'lot-1', listingId: 'listing-1', status: 'sold' } },
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(fetchCurrentLotMock).toHaveBeenCalledTimes(1);
    expect(latest?.currentLot?.winnerId ?? null).toBeNull();
    expect(latest?.currentLot?.status).toBe('sold');
  });

  it('one bounded re-read per lot — a sold fan-out does not re-read per frame', async () => {
    await mount();
    fetchCurrentLotMock.mockResolvedValue(
      makeLot({ lotId: 'lot-1', status: 'sold', winnerId: 'viewer-1' }),
    );

    // buy-now fans out closed + sold + settlement_started + order_created —
    // four frames, one question.
    await emitStreamEvent({
      type: 'lot_update',
      payload: { lot: { id: 'lot-1', listingId: 'listing-1', status: 'sold' } },
    });
    await emitStreamEvent({
      type: 'lot_update',
      payload: { lot: { id: 'lot-1', listingId: 'listing-1', status: 'sold' }, orderId: 'order-9' },
    });
    await emitStreamEvent({
      type: 'lot_update',
      payload: { lotId: 'lot-1', orderId: 'order-9', reservationId: 'lres_9', expiresAt: '2099-01-01T00:31:00.000Z' },
    });
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });

    expect(fetchCurrentLotMock).toHaveBeenCalledTimes(1);
    expect(latest?.currentLot?.winnerId).toBe('viewer-1');
    expect(latest?.currentLot?.orderId).toBe('order-9');
  });

  it('re-reads the authoritative lot at the instant its stated hold answer runs out', async () => {
    vi.useFakeTimers();
    try {
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
      const held = makeLot({
        status: 'sold',
        winnerId: 'viewer-1',
        orderId: 'order-9',
        reservationStatus: 'active',
        reservationExpiresAt: expiresAt,
        reservationExpired: false,
      });
      // The server's answer at the moment the window is reached: the reservation
      // is lapsed. The surface does not decide that — it asks, and adopts.
      const lapsed = { ...held, reservationExpired: true };
      connectToStreamMock.mockResolvedValue(makeStream({ lots: [held] }));
      fetchCurrentLotMock.mockResolvedValue(lapsed);

      await mount();
      expect(latest?.currentLot?.reservationExpired).toBe(false);
      expect(fetchCurrentLotMock).not.toHaveBeenCalled();

      await act(async () => { vi.advanceTimersByTime(10 * 60_000 + 250); });

      // One re-read at the named instant, and the answer it returns is what the
      // lot now carries. No polling before that instant.
      expect(fetchCurrentLotMock).toHaveBeenCalledTimes(1);
      expect(latest?.currentLot?.reservationExpired).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useLiveStreamSession — likes & pinned chat (H-6)', () => {
  it('seeds the like count from the session DTO and tracks live.like totals', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ likeCount: 12 }));
    await mount();
    expect(latest?.likeCount).toBe(12);

    await emitLike({ sessionId: 'session-1', totalLikes: 13 });
    expect(latest?.likeCount).toBe(13);

    // The aggregate is authoritative — it replaces, never increments.
    await emitLike({ sessionId: 'session-1', totalLikes: 20 });
    expect(latest?.likeCount).toBe(20);
  });

  it('seeds the pinned message from the chat snapshot and converges on pin/unpin', async () => {
    const pinned = makeChatMessage();
    fetchStreamChatSnapshotMock.mockResolvedValue({ messages: [pinned], pinnedMessage: pinned });
    await mount();
    expect(latest?.pinnedMessage).toMatchObject({ id: 'msg-1' });

    // Host pinned a different message — the event resolves the new pin.
    const next = makeChatMessage({ id: 'msg-2', message: 'Bid increments are £5' });
    await emitPinned(next);
    expect(latest?.pinnedMessage).toMatchObject({ id: 'msg-2' });

    // Unpin clears the row — null, never a stale leftover.
    await emitPinned(null);
    expect(latest?.pinnedMessage).toBeNull();
  });

  it('a resnapshot re-seeds likes and pinned state from the canonical fetch', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ likeCount: 4 }));
    await mount();
    await emitLike({ sessionId: 'session-1', totalLikes: 9 });
    expect(latest?.likeCount).toBe(9);
    expect(latest?.pinnedMessage).toBeNull();

    const pinned = makeChatMessage({ id: 'msg-9', message: 'Ships worldwide' });
    connectToStreamMock.mockResolvedValue(makeStream({ likeCount: 30 }));
    fetchStreamChatSnapshotMock.mockResolvedValue({ messages: [], pinnedMessage: pinned });

    await act(async () => {
      emitResnapshot('live.session:session-1');
    });

    expect(latest?.likeCount).toBe(30);
    expect(latest?.pinnedMessage).toMatchObject({ id: 'msg-9' });
  });

  it('retry clears pinned + like state so a stale session never bleeds through', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ likeCount: 5 }));
    fetchStreamChatSnapshotMock.mockResolvedValue({
      messages: [], pinnedMessage: makeChatMessage() });
    await mount();
    expect(latest?.pinnedMessage).not.toBeNull();
    expect(latest?.likeCount).toBe(5);

    connectToStreamMock.mockResolvedValue(makeStream({ likeCount: 0 }));
    fetchStreamChatSnapshotMock.mockResolvedValue({ messages: [], pinnedMessage: null });
    await act(async () => {
      latest?.retry();
    });

    expect(latest?.pinnedMessage).toBeNull();
    expect(latest?.likeCount).toBe(0);
    expect(latest?.connectionState).toBe('live');
  });
});

// ══ Item 6 — the host pins a lot mid-stream: viewer convergence ═════════
// The pin re-points the session through the locked PUT, whose room broadcast
// (live.current_lot.update → lot_change) is the viewer's authoritative dock
// transition. The cold-critic question these lock: does a pin arriving
// mid-lot produce an honest dock transition — the new lot in one step, no
// residue of the lot that was on, and no late event for the pinned-away lot
// corrupting the new one?

describe('useLiveStreamSession — the host pins a lot mid-stream (item 6)', () => {
  /** The lot the dock starts on — an open lot with running telemetry. */
  const startLot = () => makeLot({
    id: 'lot-1', lotId: 'lot-1', listingId: 'listing-1',
    currentPrice: 55, bidCount: 3, status: 'active',
  });
  /** The pin payload for a different, scheduled lot — the projection the
   *  PUT's room copy carries (freshly reset: no price, no bids). */
  const pinPayload = (overrides: Partial<LiveLot> = {}) => ({
    previousLotIndex: 1,
    newLotIndex: 2,
    lot: {
      id: 'lot-2',
      lotId: 'lot-2',
      listingId: 'listing-2',
      title: 'Wool overshirt',
      imageUri: '',
      startingPrice: 0,
      currentPrice: 0,
      bidCount: 0,
      status: 'upcoming' as const,
      ...overrides,
    },
  });

  it('a pin to a different lot replaces the dock wholesale — no residue of the lot that was on', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ lots: [startLot()] }));
    await mount();
    expect(latest?.currentLot?.id).toBe('lot-1');
    expect(latest?.currentLot?.currentPrice).toBe(55);

    await emitLotChange(pinPayload());

    // One transition, every field the pin stated — the old lot's price,
    // bid count, title and live status are gone, not merged over.
    expect(latest?.currentLot?.id).toBe('lot-2');
    expect(latest?.currentLot?.listingId).toBe('listing-2');
    expect(latest?.currentLot?.title).toBe('Wool overshirt');
    expect(latest?.currentLot?.currentPrice).toBe(0);
    expect(latest?.currentLot?.bidCount).toBe(0);
    expect(latest?.currentLot?.status).toBe('upcoming');
    // The session's lot pointer follows the event.
    expect(latest?.stream?.currentLotIndex).toBe(2);
  });

  it('a re-pin of the lot already on the dock converges — the same-lot path', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ lots: [startLot()] }));
    await mount();
    await emitLotChange(pinPayload());

    // The host re-asserts the same lot with fresher telemetry — the PUT
    // preserves the projection for a same-lot re-pin; the dock takes it.
    await emitLotChange(pinPayload({ currentPrice: 30, bidCount: 2, status: 'active' }));

    expect(latest?.currentLot?.id).toBe('lot-2');
    expect(latest?.currentLot?.currentPrice).toBe(30);
    expect(latest?.currentLot?.bidCount).toBe(2);
    expect(latest?.currentLot?.status).toBe('active');
  });

  it('late events for the lot pinned away never corrupt the new lot', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ lots: [startLot()] }));
    await mount();
    await emitLotChange(pinPayload());

    // A bid submitted before the pin, delivered after it — the bid channel's
    // identity rule drops it; the dock keeps the pin's state.
    await emitBid({ lotId: 'lot-1', newCurrentPrice: 99, newBidCount: 9 });
    expect(latest?.currentLot?.currentPrice).toBe(0);
    expect(latest?.currentLot?.bidCount).toBe(0);

    // The sweep closing the pinned-away lot — the lifecycle merge's identity
    // rule drops it too; no sold state bleeds onto the new lot.
    await emitStreamEvent({
      type: 'lot_update',
      payload: { lot: { id: 'lot-1', listingId: 'listing-1', status: 'sold', highBidMinor: 9000 } },
    });
    expect(latest?.currentLot?.id).toBe('lot-2');
    expect(latest?.currentLot?.status).toBe('upcoming');
    expect(latest?.currentLot?.orderId ?? null).toBeNull();
  });

  it('a lifecycle event for the lot about to be pinned does not jump the dock early', async () => {
    connectToStreamMock.mockResolvedValue(makeStream({ lots: [startLot()] }));
    await mount();

    // The host opens lot-2 first, then features it — the open event lands
    // while the dock is still on lot-1 and is ignored (identity rule).
    await emitStreamEvent({
      type: 'lot_update',
      payload: {
        lot: { id: 'lot-2', listingId: 'listing-2', status: 'open', closesAt: '2099-01-01T00:05:00.000Z' },
      },
    });
    expect(latest?.currentLot?.id).toBe('lot-1');

    // The pin brings lot-2 — with the open state the projection read stated.
    await emitLotChange(pinPayload({
      status: 'active',
      currentPrice: 40,
      closesAt: '2099-01-01T00:05:00.000Z',
    }));
    expect(latest?.currentLot?.id).toBe('lot-2');
    expect(latest?.currentLot?.status).toBe('active');
    expect(latest?.currentLot?.closesAt).toBe('2099-01-01T00:05:00.000Z');
  });
});
