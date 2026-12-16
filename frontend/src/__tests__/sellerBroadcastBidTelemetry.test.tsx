import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * H-1 — Seller live-bid telemetry (wave-33 audit P0).
 *
 * The host used to close lots blind: useSellerBroadcast subscribed chat /
 * viewer count / stream events but never `subscribeToBids`, and its
 * lot_update handler fed recordSale only — `lots[]` never moved unless the
 * host acted. These tests pin the fixed contract:
 *   - an incoming `live.bid.placed` merges high bid / bidder / count into
 *     the lot the host sees (same subscription the viewer dock uses)
 *   - lot_update events are authoritative for status — a server sweep
 *     close/pass lands terminal on the host surface (no dead Close button
 *     that 409s)
 *   - out-of-order / replayed events can never regress price or status
 *   - LiveSellerLotPanel renders the running bid + honest outcome copy
 *
 * Extended in the live-lot checkout-hold arc (rounds 48-49): the hold a
 * settlement created is stated on the host's lot card, a settlement that placed
 * no order states nothing, and the host's surface makes exactly one bounded
 * re-read at the instant its stated hold answer stops being evidence — adopting
 * only the hold facts, never the bid telemetry it observed itself.
 */

// ── Service boundary — liveShoppingApi ──────────────────────────────────
type BidPayload = {
  lotId: string;
  bid?: { id?: string; bidderId?: string; lotId?: string };
  newCurrentPrice?: number;
  newBidCount?: number;
  closesAt?: string | null;
  extensionCount?: number;
};
type StreamEvt = { type: string; streamId: string; payload: unknown; timestamp: string };

const bidHandlers: Array<(p: BidPayload) => void> = [];
const eventHandlers: Array<(e: StreamEvt) => void> = [];
const chatHandlers: Array<(p: unknown) => void> = [];
const viewerHandlers: Array<(p: { count: number }) => void> = [];
// H-6 — the host surface also consumes the like aggregate and the
// pinned-message channel.
const likeHandlers: Array<(p: { sessionId?: string; totalLikes: number }) => void> = [];
const pinnedHandlers: Array<(m: unknown) => void> = [];

const fetchSessionLotsMock = vi.fn<(id: string) => Promise<{ lots: unknown[] }>>();
// Drives useSellerLotControls' settle path: the hold a settlement states, and the
// absence of one, are both things a host's lot card has to get right.
const settleLotMock = vi.fn<(sessionId: string, lotId: string) => Promise<unknown>>();
const fetchStreamChatSnapshotMock = vi.fn<
  (id: string) => Promise<{ messages: unknown[]; pinnedMessage: unknown | null }>
>();

vi.mock('../services/liveShoppingApi', () => ({
  scheduleLot: (sessionId: string, params: { listingId: string; lotNumber: number; startPriceMinor?: number }) =>
    Promise.resolve(makeLotAggregate({
      id: `lot-${params.lotNumber}`,
      sessionId,
      listingId: params.listingId,
      lotNumber: params.lotNumber,
      startPriceMinor: params.startPriceMinor ?? 0,
    })),
  fetchSessionLots: (id: string) => fetchSessionLotsMock(id),
  setCurrentLot: () => Promise.resolve({ success: true, lot: null }),
  // useSellerLotControls imports the whole lot-action surface, so the mock has to
  // supply all of it for that hook to load. Only settleLot carries a per-test
  // answer here; the rest return well-shaped nothing.
  DEFAULT_LOT_DURATION_SECONDS: 60,
  openLot: (_sessionId: string, lotId: string) =>
    Promise.resolve(makeLotAggregate({ id: lotId, status: 'open' })),
  closeLot: (_sessionId: string, lotId: string) =>
    Promise.resolve({ ...makeLotAggregate({ id: lotId, status: 'sold' }), settlementStatus: 'none' }),
  cancelLot: (_sessionId: string, lotId: string) =>
    Promise.resolve(makeLotAggregate({ id: lotId, status: 'cancelled' })),
  settleLot: (sessionId: string, lotId: string) => settleLotMock(sessionId, lotId),
  subscribeToChat: (_id: string, cb: (p: unknown) => void) => {
    chatHandlers.push(cb);
    return () => {};
  },
  subscribeToViewerCount: (_id: string, cb: (p: { count: number }) => void) => {
    viewerHandlers.push(cb);
    return () => {};
  },
  subscribeToBids: (_id: string, cb: (p: BidPayload) => void) => {
    bidHandlers.push(cb);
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
  subscribeToStreamEvents: (_id: string, cb: (e: StreamEvt) => void) => {
    eventHandlers.push(cb);
    return () => {};
  },
  fetchStreamChatSnapshot: (id: string) => fetchStreamChatSnapshotMock(id),
  liveSessionTopic: (id: string) => `live.session:${id}`,
}));

// ── Service boundary — broadcast session api ────────────────────────────
vi.mock('../services/liveBroadcastApi', () => ({
  createBroadcastSession: () =>
    Promise.resolve({ roomId: 's1', title: 'Show', status: 'created' }),
  startBroadcastSession: () =>
    Promise.resolve({ roomId: 's1', title: 'Show', status: 'live', startedAt: '2026-10-10T10:00:00.000Z' }),
  endBroadcastSession: () => Promise.resolve({}),
  fetchBroadcastSession: () => Promise.resolve(null),
  fetchBroadcastHostToken: () => Promise.resolve({ wsUrl: 'wss://x', token: 't' }),
}));

// ── LiveKit + haptics + realtime provider boundaries ────────────────────
vi.mock('../platform/streaming', () => ({
  useLiveKitRoom: () => ({
    state: 'idle',
    localVideoTrack: null,
    setCameraEnabled: vi.fn(() => Promise.resolve()),
    setMicrophoneEnabled: vi.fn(() => Promise.resolve()),
    disconnect: vi.fn(() => Promise.resolve()),
  }),
}));

const resnapshotHandlers = new Set<(topic: string) => void>();
const transportStateHandlers = new Set<(state: string) => void>();
const fakeRealtimeClient = {
  onResnapshot: (handler: (topic: string) => void) => {
    resnapshotHandlers.add(handler);
    return () => { resnapshotHandlers.delete(handler); };
  },
  onStateChange: (handler: (state: string) => void) => {
    transportStateHandlers.add(handler);
    return () => { transportStateHandlers.delete(handler); };
  },
};
vi.mock('../platform/realtime', () => ({
  useRealtimeSafe: () => ({ client: fakeRealtimeClient, connectionState: 'connected' }),
  getRealtimeClient: () => fakeRealtimeClient,
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    success: () => {}, error: () => {}, warning: () => {}, selection: () => {},
  }),
}));

// ── Toast — useSellerLotControls reports a failed lot action through it ─────
const showToastMock = vi.fn();
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: showToastMock, hide: () => {}, clear: () => {} }),
}));

// ── Component mocks for the panel render tests ──────────────────────────
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      textPrimary: '#000', textSecondary: '#444', textMuted: '#888',
      textInverse: '#fff', border: '#ddd', brand: '#06c',
      successText: '#080', warningText: '#a60', dangerText: '#c00',
      danger: '#c00',
    },
  }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v.toFixed(2)}` }),
}));
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children)),
  };
});
vi.mock('../components/CachedImage', () => {
  const React = require('react');
  return {
    CachedImage: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('CachedImage', { ref, ...props })),
  };
});

// ── i18n — resolve the real en.json catalogue so the panel assertions pin
//    the English the device renders, not raw keys. ──
const enCatalogue = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const en = require('../i18n/locales/en.json') as Record<string, Record<string, unknown>>;
  const lookup = (ns: string, key: string, options?: Record<string, unknown>): string => {
    const walk = (node: unknown, parts: string[]): string | undefined => {
      if (parts.length === 0) return typeof node === 'string' ? node : undefined;
      if (node === null || typeof node !== 'object') return undefined;
      return walk((node as Record<string, unknown>)[parts[0]], parts.slice(1));
    };
    const count = typeof options?.count === 'number' ? (options.count as number) : null;
    const pluralKey = count === 1 ? `${key}_one` : `${key}_other`;
    let value = walk(en[ns], key.split('.'))
      ?? (count !== null ? walk(en[ns], pluralKey.split('.')) : undefined);
    if (value === undefined) return key;
    if (options) {
      for (const [k, v] of Object.entries(options)) {
        value = value.replaceAll(`{{${k}}}`, String(v));
      }
    }
    return value;
  };
  return { lookup };
});
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: (ns: string) => ({
    t: (key: string, options?: Record<string, unknown>) => {
      const colon = key.indexOf(':');
      return colon >= 0
        ? enCatalogue.lookup(key.slice(0, colon), key.slice(colon + 1), options)
        : enCatalogue.lookup(ns, key, options);
    },
  }),
}));
import { useSellerBroadcast } from '../hooks/livestream/useSellerBroadcast';
import { useSellerLotControls } from '../hooks/livestream/useSellerLotControls';
import { LiveSellerLotPanel } from '../components/livestream/LiveSellerLotPanel';
import type { LiveLotAggregate, LotSettlementStatus } from '../services/liveShoppingApi';
import type { ListingApiItem } from '../services/listingsApi';

// ── Factories ───────────────────────────────────────────────────────────
function makeLotAggregate(overrides: Partial<LiveLotAggregate> = {}): LiveLotAggregate {
  return {
    id: 'lot-1',
    sessionId: 's1',
    listingId: 'listing-1',
    lotNumber: 1,
    position: 1,
    status: 'scheduled',
    currency: 'GBP',
    startPriceMinor: 5000,
    reservePriceMinor: null,
    minIncrementMinor: 100,
    highBidMinor: 0,
    highBidderId: null,
    winnerId: null,
    orderId: null,
    version: 1,
    opensAt: null,
    closesAt: null,
    closedAt: null,
    extensionCount: 0,
    snapshot: null,
    ...overrides,
  };
}

/** The wire DTO lot.* events carry — backend `mapLotRow` shape. */
function lotDto(overrides: Record<string, unknown> = {}) {
  return {
    id: 'lot-1',
    sessionId: 's1',
    listingId: 'listing-1',
    lotNumber: 1,
    position: 1,
    status: 'open',
    currency: 'GBP',
    startPriceMinor: 5000,
    reservePriceMinor: null,
    minIncrementMinor: 100,
    highBidMinor: 0,
    highBidderId: null,
    winnerId: null,
    orderId: null,
    version: 2,
    opensAt: '2026-10-10T10:05:00.000Z',
    closesAt: '2026-10-10T10:07:00.000Z',
    closedAt: null,
    extensionCount: 0,
    ...overrides,
  };
}

const listings = [
  { id: 'listing-1', priceGbp: 50 },
  { id: 'listing-2', priceGbp: 30 },
] as unknown as ListingApiItem[];

type Hook = ReturnType<typeof useSellerBroadcast>;
let latest: Hook | null = null;

function Harness() {
  latest = useSellerBroadcast({ resumeSessionId: undefined, selectedListings: listings, title: 'Show' });
  return null;
}

async function mount() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Harness />);
  });
  return renderer;
}

/** Go live: schedule two lots, then drive them to 'open' via lot_update. */
async function goLive() {
  await mount();
  await act(async () => {
    await latest!.handleGoLive();
  });
  expect(latest?.phase).toBe('live');
}

const emitBid = async (payload: BidPayload) => act(async () => {
  bidHandlers.forEach((cb) => cb(payload));
});
const emitLotUpdate = async (payload: unknown) => act(async () => {
  eventHandlers.forEach((cb) => cb({ type: 'lot_update', streamId: 's1', payload, timestamp: '2026-10-10T10:06:00.000Z' }));
});

const openLotOne = () => emitLotUpdate({ lot: lotDto() });

beforeEach(() => {
  bidHandlers.length = 0;
  eventHandlers.length = 0;
  chatHandlers.length = 0;
  viewerHandlers.length = 0;
  likeHandlers.length = 0;
  pinnedHandlers.length = 0;
  resnapshotHandlers.clear();
  fetchSessionLotsMock.mockReset();
  settleLotMock.mockReset();
  latestControls = null;
  fetchStreamChatSnapshotMock.mockReset().mockResolvedValue({ messages: [], pinnedMessage: null });
  latest = null;
});

describe('useSellerBroadcast — incoming bid telemetry (H-1)', () => {
  it('an incoming bid raises the high bid the host sees on the open lot', async () => {
    await goLive();
    await openLotOne();
    await emitBid({
      lotId: 'lot-1',
      bid: { id: 'b1', bidderId: 'viewer-9', lotId: 'listing-1' },
      newCurrentPrice: 52,
      newBidCount: 1,
    });

    const lot = latest!.lots.find((l) => l.id === 'lot-1')!;
    expect(lot.highBidMinor).toBe(5200);
    expect(lot.highBidderId).toBe('viewer-9');
    expect(lot.bidCount).toBe(1);
  });

  it('a bid event targets its own lot — the current lot is untouched', async () => {
    await goLive();
    await openLotOne();
    await emitLotUpdate({ lot: lotDto({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2 }) });
    await emitBid({ lotId: 'lot-2', bid: { id: 'b9', bidderId: 'viewer-2' }, newCurrentPrice: 33, newBidCount: 1 });

    expect(latest!.lots.find((l) => l.id === 'lot-2')!.highBidMinor).toBe(3300);
    expect(latest!.lots.find((l) => l.id === 'lot-1')!.highBidMinor).toBe(0);
  });

  it('out-of-order and replayed bids never regress the running high bid', async () => {
    await goLive();
    await openLotOne();

    await emitBid({ lotId: 'lot-1', bid: { id: 'b1', bidderId: 'viewer-1' }, newCurrentPrice: 60, newBidCount: 2 });
    // Replayed gap events — same bid id must be dropped entirely.
    await emitBid({ lotId: 'lot-1', bid: { id: 'b1', bidderId: 'viewer-1' }, newCurrentPrice: 60, newBidCount: 2 });
    // A stale lower-priced event must not lower the high bid or steal
    // the leading bidder.
    await emitBid({ lotId: 'lot-1', bid: { id: 'b0', bidderId: 'viewer-2' }, newCurrentPrice: 55, newBidCount: 1 });

    const lot = latest!.lots.find((l) => l.id === 'lot-1')!;
    expect(lot.highBidMinor).toBe(6000);
    expect(lot.highBidderId).toBe('viewer-1');
    expect(lot.bidCount).toBe(2);
  });

  it('a bid after the sweep close is ignored — terminal lots cannot move', async () => {
    await goLive();
    await openLotOne();
    await emitLotUpdate({ lot: lotDto({ status: 'passed', version: 3, closedAt: '2026-10-10T10:07:00.000Z' }), reason: 'no_bids' });
    await emitBid({ lotId: 'lot-1', bid: { id: 'b7', bidderId: 'viewer-5' }, newCurrentPrice: 70, newBidCount: 4 });

    const lot = latest!.lots.find((l) => l.id === 'lot-1')!;
    expect(lot.status).toBe('passed');
    expect(lot.highBidMinor).toBe(0);
    expect(lot.bidCount).toBeUndefined();
  });
});

describe('useSellerBroadcast — lot_update lifecycle merge (H-1)', () => {
  it('a sweep-driven sale lands terminal on lots[] and counts once', async () => {
    await goLive();
    await openLotOne();
    await emitBid({ lotId: 'lot-1', bid: { id: 'b1', bidderId: 'viewer-1' }, newCurrentPrice: 60, newBidCount: 2 });

    // The close path emits lot.closed then lot.sold — both carry the
    // closed aggregate; the sale must count once. Identity privacy: the
    // shared frames carry no winner/high-bidder id — the host's entitled
    // copy arrives through the lot-list read (the resnapshot case below).
    const closed = lotDto({ status: 'sold', highBidMinor: 6000, version: 3, closedAt: '2026-10-10T10:07:00.000Z' });
    await emitLotUpdate({ lot: closed, outcome: 'sold', highBidMinor: 6000, reason: 'auto_close' });
    await emitLotUpdate({ lot: closed, highBidMinor: 6000 });

    const lot = latest!.lots.find((l) => l.id === 'lot-1')!;
    expect(lot.status).toBe('sold');
    // The shared frame states the sale, never the winner identity — the
    // host's entitled copy arrives through the lot-list read.
    expect(lot.winnerId).toBeNull();
    expect(lot.highBidMinor).toBe(6000);
    expect(latest!.lotsSold).toBe(1);
    expect(latest!.totalSalesMinor).toBe(6000);
  });

  it('a stale-version event cannot roll a newer snapshot back', async () => {
    await goLive();
    await openLotOne();
    await emitLotUpdate({ lot: lotDto({ status: 'sold', highBidMinor: 6000, version: 3, closedAt: '2026-10-10T10:07:00.000Z' }) });

    // A replayed lot.opened from before the close — version 2 < 3.
    await emitLotUpdate({ lot: lotDto({ status: 'open', version: 2 }) });

    const lot = latest!.lots.find((l) => l.id === 'lot-1')!;
    expect(lot.status).toBe('sold');
    expect(lot.highBidMinor).toBe(6000);
  });

  it('anti-snipe extension events merge the deadline without a lot dto', async () => {
    await goLive();
    await openLotOne();
    await emitLotUpdate({ lotId: 'lot-1', closesAt: '2026-10-10T10:07:30.000Z', extensionCount: 1 });

    const lot = latest!.lots.find((l) => l.id === 'lot-1')!;
    expect(lot.closesAt).toBe('2026-10-10T10:07:30.000Z');
    expect(lot.extensionCount).toBe(1);
    expect(lot.status).toBe('open');
  });

  it('a resnapshot refetches the canonical lot list for the session topic', async () => {
    await goLive();
    await openLotOne();
    expect(fetchSessionLotsMock).not.toHaveBeenCalled();

    fetchSessionLotsMock.mockResolvedValue({
      lots: [
        makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', status: 'sold', highBidMinor: 6000, winnerId: 'viewer-1', version: 3 }),
        makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, position: 2 }),
      ],
    });
    await act(async () => {
      resnapshotHandlers.forEach((h) => h('live.session:s1'));
      // The resnapshot fetch is a detached promise chain — flush it.
      await new Promise((r) => setTimeout(r, 0));
    });

    expect(fetchSessionLotsMock).toHaveBeenCalledWith('s1');
    expect(latest!.lots.find((l) => l.id === 'lot-1')!.status).toBe('sold');
    // The lot-list read is the host's entitled copy — the winner identity
    // the shared frames deliberately never carry arrives here.
    expect(latest!.lots.find((l) => l.id === 'lot-1')!.winnerId).toBe('viewer-1');

    // A signal for another topic must not refetch.
    fetchSessionLotsMock.mockClear();
    await act(async () => {
      resnapshotHandlers.forEach((h) => h('chat.conv-9'));
    });
    expect(fetchSessionLotsMock).not.toHaveBeenCalled();
  });
});

describe('useSellerBroadcast — likes & pinned chat on the host surface (H-6)', () => {
  const emitLike = async (totalLikes: number) => act(async () => {
    likeHandlers.forEach((cb) => cb({ sessionId: 's1', totalLikes }));
  });
  const emitPinned = async (message: unknown | null) => act(async () => {
    pinnedHandlers.forEach((cb) => cb(message));
  });

  it('no like count is shown until the first live.like event lands', async () => {
    await goLive();
    // The BroadcastSession DTO carries no like seed — the meta chip stays
    // hidden rather than fabricating a zero.
    expect(latest?.likeCount).toBeNull();

    await emitLike(3);
    expect(latest?.likeCount).toBe(3);
    await emitLike(9);
    expect(latest?.likeCount).toBe(9);
  });

  it('the pinned message seeds from the chat snapshot and converges on pin/unpin', async () => {
    const pinned = {
      id: 'msg-1', streamId: 's1', userId: 'v-1', userName: 'sophie_k',
      message: 'All lots ship today', timestamp: '2026-10-10T10:01:00.000Z',
      type: 'message', isSeller: false };
    fetchStreamChatSnapshotMock.mockResolvedValue({ messages: [pinned], pinnedMessage: pinned });
    await goLive();
    expect(latest?.pinnedMessage).toMatchObject({ id: 'msg-1' });

    await emitPinned({ ...pinned, id: 'msg-2', message: 'Reserve lowered' });
    expect(latest?.pinnedMessage).toMatchObject({ id: 'msg-2' });
    await emitPinned(null);
    expect(latest?.pinnedMessage).toBeNull();
  });
});

// ── Panel render — what the host actually sees ──────────────────────────
function renderPanel(lot: LiveLotAggregate) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <LiveSellerLotPanel
        currentLot={lot}
        nextLot={null}
        currentLotIndex={0}
        lotsCount={2}
        remainingLots={1}
        settlementStatus={null}
        lotActionPending={false}
        settlePending={false}
        endingStream={false}
        onOpenLot={() => {}}
        onCloseLot={() => {}}
        onCancelLot={() => {}}
        onNextLot={() => {}}
        onSettleLot={() => {}}
        onRequestEnd={() => {}}
      />,
    );
  });
  return renderer;
}

const allText = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAllByType('Text' as never).map((n) =>
    Array.isArray(n.props.children) ? n.props.children.join('') : n.props.children,
  ).join(' | ');
const hasButton = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  renderer.root.findAll((n) => n.props?.accessibilityLabel === label).length > 0;

// ── Host lot controls — the hold a host settles, and the one wake it makes ──
type LotControls = ReturnType<typeof useSellerLotControls>;
let latestControls: LotControls | null = null;

function ControlsHarness({ initialLots }: { initialLots: LiveLotAggregate[] }) {
  const [lots, setLots] = React.useState<LiveLotAggregate[]>(initialLots);
  const [currentLotIndex, setCurrentLotIndex] = React.useState(0);
  const [settlementStatus, setSettlementStatus] = React.useState<LotSettlementStatus | null>(null);
  latestControls = useSellerLotControls({
    sessionId: 's1',
    lots,
    currentLotIndex,
    setLots,
    setCurrentLotIndex,
    setSettlementStatus,
    recordSale: () => {},
  });
  return null;
}

async function mountControls(initialLots: LiveLotAggregate[]) {
  await act(async () => {
    TestRenderer.create(<ControlsHarness initialLots={initialLots} />);
  });
}

describe('useSellerLotControls — the hold a host settles', () => {
  const soldLot = () => makeLotAggregate({
    status: 'sold',
    highBidMinor: 6000,
    winnerId: 'viewer-1',
    orderId: 'order-9',
    version: 4,
    bidCount: 3,
  });

  it('carries the settlement response stated hold onto the lot the host is looking at', async () => {
    settleLotMock.mockResolvedValue({
      status: 'order_created',
      orderId: 'order-9',
      reservationStatus: 'active',
      reservationExpiresAt: '2099-01-01T00:30:00.000Z',
    });
    await mountControls([soldLot()]);
    await act(async () => { await latestControls!.handleSettleLot(); });

    expect(latestControls?.currentLot?.reservationStatus).toBe('active');
    expect(latestControls?.currentLot?.reservationExpiresAt).toBe('2099-01-01T00:30:00.000Z');
    // The response named no judgement about whether the window has closed — that
    // belongs to a later read, and inventing `false` here would be an answer no
    // one gave.
    expect(latestControls?.currentLot?.reservationExpired ?? null).toBeNull();
    // The host's own bid telemetry survives the merge.
    expect(latestControls?.currentLot?.bidCount).toBe(3);
  });

  it('adds no hold to a settlement that placed no order', async () => {
    settleLotMock.mockResolvedValue({ status: 'none' });
    await mountControls([soldLot()]);
    await act(async () => { await latestControls!.handleSettleLot(); });

    expect(latestControls?.currentLot?.reservationExpiresAt).toBeUndefined();
    expect(latestControls?.currentLot?.reservationStatus).toBeUndefined();
  });

  it('re-reads the lot list once, at the instant its stated hold stops being evidence', async () => {
    vi.useFakeTimers();
    try {
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
      const held = { ...soldLot(), reservationStatus: 'active' as const, reservationExpiresAt: expiresAt, reservationExpired: false };
      // What the authority says once the window is reached. The surface does not
      // decide that — it asks, and adopts what comes back.
      const lapsed = { ...held, reservationExpired: true };
      fetchSessionLotsMock.mockResolvedValue({ lots: [lapsed] });

      await mountControls([held]);
      expect(latestControls?.currentLot?.reservationExpired).toBe(false);
      expect(fetchSessionLotsMock).not.toHaveBeenCalled();

      await act(async () => { vi.advanceTimersByTime(10 * 60_000 + 250); });

      expect(fetchSessionLotsMock).toHaveBeenCalledTimes(1);
      expect(latestControls?.currentLot?.reservationExpired).toBe(true);
      // Only the hold facts were adopted: the bid count the host observed on the
      // live channel is newer than any read, and this read does not carry it.
      expect(latestControls?.currentLot?.bidCount).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('arms nothing when the authority already answered, or nothing is stated', async () => {
    vi.useFakeTimers();
    try {
      const alreadyLapsed = {
        ...soldLot(),
        reservationStatus: 'active' as const,
        reservationExpiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        reservationExpired: true,
      };
      await mountControls([alreadyLapsed]);
      await act(async () => { vi.advanceTimersByTime(30 * 60_000); });
      expect(fetchSessionLotsMock).not.toHaveBeenCalled();

      const noHold = soldLot();
      await mountControls([noHold]);
      await act(async () => { vi.advanceTimersByTime(30 * 60_000); });
      expect(fetchSessionLotsMock).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('LiveSellerLotPanel — the checkout window the host is waiting on', () => {
  const settled = {
    status: 'sold' as const,
    highBidMinor: 6000,
    winnerId: 'viewer-1',
    orderId: 'order-1',
    version: 4,
  };

  it('states the window the host is waiting on when the read says it is open', () => {
    const renderer = renderPanel(makeLotAggregate({
      ...settled,
      reservationStatus: 'active',
      reservationExpiresAt: '2099-01-01T12:30:00.000Z',
      reservationExpired: false,
    }));
    const text = allText(renderer);
    // The seller-side wording, from the same copy family the buyer's dock and the
    // order surfaces use — not a live-stream variant invented for this panel.
    expect(text).toContain('Held for the buyer until');
    // And it states the deadline the server gave, not a paraphrase of one.
    expect(text).toMatch(/Held for the buyer until \d/);
  });

  it('says the hold lapsed when the authority that enforces it already has', () => {
    const renderer = renderPanel(makeLotAggregate({
      ...settled,
      reservationStatus: 'active',
      reservationExpiresAt: '2099-01-01T12:30:00.000Z',
      reservationExpired: true,
    }));
    expect(allText(renderer)).toContain("The buyer's hold lapsed — this order may be cancelled");
  });

  it('a lot whose order owns no reservation states no window at all', () => {
    const renderer = renderPanel(makeLotAggregate(settled));
    const text = allText(renderer);
    expect(text).toContain('Order created');
    expect(text).not.toContain('Held for the buyer');
    expect(text).not.toContain("The buyer's hold lapsed");
  });
});

describe('LiveSellerLotPanel — host-visible bid state (H-1)', () => {
  it('an open lot shows the running high bid and bid count', () => {
    const renderer = renderPanel(makeLotAggregate({
      status: 'open', highBidMinor: 5200, highBidderId: 'viewer-9', bidCount: 2,
    }));
    const text = allText(renderer);
    expect(text).toContain('£52.00');
    expect(text).toContain('High bid · 2 bids');
    expect(hasButton(renderer, 'Close lot')).toBe(true);
  });

  it('a sweep-passed lot renders terminal — no live Close button', () => {
    const renderer = renderPanel(makeLotAggregate({
      status: 'passed', closeReason: 'no_bids', closedAt: '2026-10-10T10:07:00.000Z', version: 3,
    }));
    const text = allText(renderer);
    expect(text).toContain('Passed · no bids');
    expect(hasButton(renderer, 'Close lot')).toBe(false);
  });

  it('a settled-by-winner lot shows the order, not a dead Settle button', () => {
    const renderer = renderPanel(makeLotAggregate({
      status: 'sold', highBidMinor: 6000, winnerId: 'viewer-1', orderId: 'order-1', version: 4,
    }));
    const text = allText(renderer);
    expect(text).toContain('Sold');
    expect(text).toContain('Order created');
    expect(hasButton(renderer, 'Settle lot')).toBe(false);
    expect(hasButton(renderer, 'Close lot')).toBe(false);
  });
});
