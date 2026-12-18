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
// Item 6 — the mid-stream queue mutations are asserted on the wire: the add
// schedules with its terms + queue slot, the feature re-points the
// current-lot pointer. Both default to well-shaped answers.
const scheduleLotMock = vi.fn<
  (sessionId: string, params: {
    listingId: string;
    lotNumber: number;
    position?: number;
    startPriceMinor?: number;
    buyNowPriceMinor?: number;
    reservePriceMinor?: number;
  }) => Promise<unknown>
>();
const setCurrentLotMock = vi.fn<(sessionId: string, listingId: string, lotNumber: number) => Promise<unknown>>();
const fetchStreamChatSnapshotMock = vi.fn<
  (id: string) => Promise<{ messages: unknown[]; pinnedMessage: unknown | null }>
>();

vi.mock('../services/liveShoppingApi', () => ({
  scheduleLot: (sessionId: string, params: { listingId: string; lotNumber: number; startPriceMinor?: number }) =>
    scheduleLotMock(sessionId, params),
  fetchSessionLots: (id: string) => fetchSessionLotsMock(id),
  setCurrentLot: (sessionId: string, listingId: string, lotNumber: number) =>
    setCurrentLotMock(sessionId, listingId, lotNumber),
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
// The queue sheet's loading skeletons — stubbed like every other suite that
// renders the flagship skeletons: the shimmer overlay reaches
// expo-linear-gradient, whose real module cannot render under this harness.
// The skeleton ROW wrapper (the testID target) still renders.
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    SkeletonBlock: () => null,
    SkeletonTextLine: () => null,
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
import { LiveSellerQueueSheet } from '../components/livestream/LiveSellerQueueSheet';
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
  // Item 6 defaults — go-live and the existing flows keep their well-shaped
  // answers; the queue tests override per case.
  scheduleLotMock.mockReset().mockImplementation((sessionId: string, params: { listingId: string; lotNumber: number; startPriceMinor?: number }) =>
    Promise.resolve(makeLotAggregate({
      id: `lot-${params.lotNumber}`,
      sessionId,
      listingId: params.listingId,
      lotNumber: params.lotNumber,
      startPriceMinor: params.startPriceMinor ?? 0,
    })));
  setCurrentLotMock.mockReset().mockResolvedValue({ success: true, lot: null });
  latestControls = null;
  harnessLots = [];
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
function renderPanel(lot: LiveLotAggregate, overrides: Partial<React.ComponentProps<typeof LiveSellerLotPanel>> = {}) {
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
        onRequestQueue={() => {}}
        onRequestAddLot={() => {}}
        {...overrides}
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
// The harness's live lots array — the mid-stream add appends through
// setLots, and the assertion reads the queue the hook actually holds.
let harnessLots: LiveLotAggregate[] = [];

function ControlsHarness({
  initialLots,
  initialSettlementStatus = null,
}: {
  initialLots: LiveLotAggregate[];
  initialSettlementStatus?: LotSettlementStatus | null;
}) {
  const [lots, setLots] = React.useState<LiveLotAggregate[]>(initialLots);
  const [currentLotIndex, setCurrentLotIndex] = React.useState(0);
  const [settlementStatus, setSettlementStatus] = React.useState<LotSettlementStatus | null>(initialSettlementStatus);
  harnessLots = lots;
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

// ══ Item 6 — the host adds or features a lot mid-stream ═════════════════
// The queue is schedule-only + pin (the locked backend stance): a mid-stream
// add schedules a NEW lot into the queue through the schedule route (no
// session-status gate — the host check is the gate); featuring re-points the
// session's current-lot pointer through the existing PUT. Nothing here edits
// a lot that already exists.

const queueSheetListing = {
  id: 'listing-3',
  sellerId: 'host-1',
  title: 'Levi\'s denim jacket',
  description: '',
  priceGbp: 40,
  imageUrl: null,
  images: [],
  status: 'active',
  category: null,
} as unknown as ListingApiItem;

const scheduledListing = {
  ...queueSheetListing,
  id: 'listing-1',
  title: 'Already in the show',
} as unknown as ListingApiItem;

function renderQueueSheet(props: Partial<React.ComponentProps<typeof LiveSellerQueueSheet>> = {}) {
  const onClose = props.onClose ?? (() => {});
  let renderer!: TestRenderer.ReactTestRenderer;
  const element = (
    <LiveSellerQueueSheet
      initialMode="queue"
      lots={[
        makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', lotNumber: 1, status: 'open', highBidMinor: 5200, version: 2 }),
        makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, status: 'scheduled', startPriceMinor: 3000 }),
      ]}
      currentLotIndex={0}
      featurePending={false}
      addLotPending={false}
      // listing-1 is already scheduled in this session; listing-3 is the
      // addable one the picker offers by default.
      listings={[scheduledListing, queueSheetListing]}
      listingsLoading={false}
      listingsError={null}
      onRetryListings={() => {}}
      onFeatureLot={() => Promise.resolve(true)}
      onAddLot={() => Promise.resolve(true)}
      onClose={onClose}
      {...props}
    />
  );
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
}

// react-test-renderer's tree carries both the composite node and its host
// element for every testID — the host node (string type) is the one the
// props assertions read.
const byTestId = (renderer: TestRenderer.ReactTestRenderer, testID: string) =>
  renderer.root.findAll((n) => typeof n.type === 'string' && n.props?.testID === testID);
const pressTestId = (renderer: TestRenderer.ReactTestRenderer, testID: string) => {
  const nodes = byTestId(renderer, testID);
  expect(nodes.length, `expected a node with testID ${testID}`).toBeGreaterThan(0);
  act(() => { nodes[0].props.onPress(); });
};

// The terms block's controls carry no testID — the picker addresses them the
// way the setup-phase family does: by the accessible label the device
// announces (AnimatedPressable is mocked to a host 'Pressable'; PriceInput
// passes its label through to a real TextInput). The `as never` casts are
// the lotConfig family's grammar for host-element literals.
const pressableByLabel = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  renderer.root.findAll((n) =>
    n.type === ('Pressable' as never) && n.props?.accessibilityLabel === label);
const typeIntoLabel = async (renderer: TestRenderer.ReactTestRenderer, label: string, text: string) => {
  const input = renderer.root.findAll((n) =>
    n.type === ('TextInput' as never) && n.props?.accessibilityLabel === label);
  expect(input.length, `expected a TextInput labelled ${label}`).toBe(1);
  await act(async () => {
    input[0].props.onChangeText(text);
  });
};

describe('useSellerLotControls — the mid-stream add (item 6)', () => {
  const twoLots = () => [
    makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', lotNumber: 1, position: 0 }),
    makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, position: 1 }),
  ];

  it('schedules the listing with its terms, the next lot number and the append queue slot', async () => {
    await mountControls(twoLots());
    let added = false;
    await act(async () => {
      added = await latestControls!.handleAddLot(
        { id: 'listing-3', priceGbp: 40 },
        { buyNowPriceMinor: 6000, reservePriceMinor: 5000 },
      );
    });

    expect(added).toBe(true);
    // The wire contract: the new lot takes lot_number 3 (never renumbering
    // the lots the current-lot pointer and in-flight bids already carry) and
    // the append position slot the engine's list read orders by.
    expect(scheduleLotMock).toHaveBeenCalledWith('s1', {
      listingId: 'listing-3',
      lotNumber: 3,
      position: 2,
      startPriceMinor: 4000,
      buyNowPriceMinor: 6000,
      reservePriceMinor: 5000,
    });
    // The queue the host holds now carries the scheduled lot.
    expect(harnessLots).toHaveLength(3);
    expect(harnessLots[2].listingId).toBe('listing-3');
    expect(harnessLots[2].status).toBe('scheduled');
  });

  it('an add with no terms sends neither money field — auction-only', async () => {
    await mountControls(twoLots());
    await act(async () => {
      await latestControls!.handleAddLot({ id: 'listing-3', priceGbp: 40 });
    });

    const params = scheduleLotMock.mock.calls[0][1] as Record<string, unknown>;
    expect(params.buyNowPriceMinor).toBeUndefined();
    expect(params.reservePriceMinor).toBeUndefined();
    expect(params.startPriceMinor).toBe(4000);
  });

  it('a failed add toasts and leaves the queue untouched', async () => {
    scheduleLotMock.mockRejectedValue(new Error('LISTING_NOT_ELIGIBLE'));
    await mountControls(twoLots());
    let added = true;
    await act(async () => {
      added = await latestControls!.handleAddLot({ id: 'listing-3', priceGbp: 40 });
    });

    expect(added).toBe(false);
    expect(harnessLots).toHaveLength(2);
    expect(showToastMock).toHaveBeenCalledWith('Could not add the lot — try again.', 'error');
  });

  it('one add at a time — a second request while one is in flight is refused', async () => {
    let resolveSchedule: ((value: unknown) => void) | null = null;
    scheduleLotMock.mockImplementation(() => new Promise((resolve) => { resolveSchedule = resolve; }));
    await mountControls(twoLots());

    // The first request goes out and stays in flight; React flushes its
    // pending state so the guard's closure is the re-rendered one.
    let first!: Promise<boolean>;
    await act(async () => {
      first = latestControls!.handleAddLot({ id: 'listing-3', priceGbp: 40 });
      await Promise.resolve();
    });

    // The second request lands while the first is still in flight.
    let secondAdded: boolean | null = null;
    await act(async () => {
      secondAdded = await latestControls!.handleAddLot({ id: 'listing-4', priceGbp: 20 });
    });
    expect(secondAdded).toBe(false);
    expect(scheduleLotMock).toHaveBeenCalledTimes(1);

    // Resolve the in-flight schedule; the first request completes and the
    // queue carries its lot.
    await act(async () => {
      resolveSchedule?.(makeLotAggregate({ id: 'lot-3', listingId: 'listing-3', lotNumber: 3 }));
      await first;
    });
    expect(harnessLots).toHaveLength(3);
  });
});

describe('useSellerLotControls — feature (pin) re-points the current lot (item 6)', () => {
  const threeLots = () => [
    makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', lotNumber: 1, position: 0, status: 'open', highBidMinor: 5200, version: 2 }),
    makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, position: 1 }),
    makeLotAggregate({ id: 'lot-3', listingId: 'listing-3', lotNumber: 3, position: 2 }),
  ];

  it('featuring a queued lot re-points the pointer and moves the host\'s dock to it', async () => {
    await act(async () => {
      TestRenderer.create(
        <ControlsHarness initialLots={threeLots()} initialSettlementStatus="order_created" />,
      );
    });
    const target = harnessLots[2];
    let moved = false;
    await act(async () => {
      moved = await latestControls!.handleFeatureLot(target);
    });

    expect(moved).toBe(true);
    // The existing PUT contract — the locked re-pin machinery, re-pointed at
    // an arbitrary queued lot: the room converges on live.current_lot.update.
    expect(setCurrentLotMock).toHaveBeenCalledWith('s1', 'listing-3', 3);
    expect(latestControls!.currentLot?.id).toBe('lot-3');
    // The pointer moved to a different lot — the settlement badge belongs to
    // the lot that was on the dock, not the new one.
    // (settlementStatus reset is internal to the harness; the pointer move
    // above is the observable contract.)
  });

  it('featuring the lot already on the dock is a no-op — no request fires', async () => {
    await mountControls(threeLots());
    let moved = true;
    await act(async () => {
      moved = await latestControls!.handleFeatureLot(harnessLots[0]);
    });

    expect(moved).toBe(false);
    expect(setCurrentLotMock).not.toHaveBeenCalled();
  });

  it('a failed feature toasts and keeps the pointer where it was', async () => {
    setCurrentLotMock.mockRejectedValue(new Error('network'));
    await mountControls(threeLots());
    let moved = true;
    await act(async () => {
      moved = await latestControls!.handleFeatureLot(harnessLots[1]);
    });

    expect(moved).toBe(false);
    expect(latestControls!.currentLot?.id).toBe('lot-1');
    expect(showToastMock).toHaveBeenCalledWith('Could not feature the lot — try again.', 'error');
  });
});

describe('LiveSellerLotPanel — the queue footer (item 6)', () => {
  it('states the queue count and keeps the add affordance beside it', () => {
    const renderer = renderPanel(makeLotAggregate({ status: 'open', highBidMinor: 5200 }), {
      remainingLots: 2,
    });
    expect(allText(renderer)).toContain('2 lots in queue');
    expect(byTestId(renderer, 'live-lot-panel-queue')).toHaveLength(1);
    expect(byTestId(renderer, 'live-lot-panel-add')).toHaveLength(1);
  });

  it('with no lots left in the queue the count hides — the add affordance stays', () => {
    const renderer = renderPanel(makeLotAggregate({ status: 'sold', highBidMinor: 6000 }), {
      remainingLots: 0,
    });
    expect(allText(renderer)).not.toContain('in queue');
    expect(byTestId(renderer, 'live-lot-panel-queue')).toHaveLength(0);
    expect(byTestId(renderer, 'live-lot-panel-add')).toHaveLength(1);
  });

  it('the count opens the queue and the add target opens the picker', () => {
    const onRequestQueue = vi.fn();
    const onRequestAddLot = vi.fn();
    const renderer = renderPanel(makeLotAggregate({ status: 'open', highBidMinor: 5200 }), {
      remainingLots: 1,
      onRequestQueue,
      onRequestAddLot,
    });
    pressTestId(renderer, 'live-lot-panel-queue');
    pressTestId(renderer, 'live-lot-panel-add');
    expect(onRequestQueue).toHaveBeenCalledTimes(1);
    expect(onRequestAddLot).toHaveBeenCalledTimes(1);
  });
});

describe('LiveSellerQueueSheet — the queue (item 6)', () => {
  it('lists the non-terminal lots, marks the one on the dock, and offers Feature on the rest', () => {
    const renderer = renderQueueSheet({
      lots: [
        makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', lotNumber: 1, status: 'open', highBidMinor: 5200, version: 2 }),
        makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, status: 'scheduled', startPriceMinor: 3000 }),
        makeLotAggregate({ id: 'lot-3', listingId: 'listing-3', lotNumber: 3, status: 'sold', highBidMinor: 9000, version: 5 }),
      ],
    });
    // Terminal lots are history, not queue.
    expect(byTestId(renderer, 'live-queue-row-lot-3')).toHaveLength(0);
    expect(byTestId(renderer, 'live-queue-row-lot-1')).toHaveLength(1);
    expect(byTestId(renderer, 'live-queue-row-lot-2')).toHaveLength(1);
    // The lot on the dock is marked; the queued lot carries the Feature action.
    expect(allText(renderer)).toContain('On air');
    expect(byTestId(renderer, 'live-queue-feature-lot-2')).toHaveLength(1);
    // The add entry is always there.
    expect(byTestId(renderer, 'live-queue-add-entry')).toHaveLength(1);
  });

  it('an emptied queue states it — the add entry remains', () => {
    const renderer = renderQueueSheet({
      lots: [
        makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', lotNumber: 1, status: 'sold', highBidMinor: 9000, version: 5 }),
        makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, status: 'passed', version: 4 }),
      ],
    });
    expect(allText(renderer)).toContain('No lots left in the queue');
    expect(byTestId(renderer, 'live-queue-add-entry')).toHaveLength(1);
  });

  it('a successful feature closes the sheet — the panel behind states the new lot', async () => {
    const onFeatureLot = vi.fn(() => Promise.resolve(true));
    const onClose = vi.fn();
    const renderer = renderQueueSheet({ onFeatureLot, onClose });
    await act(async () => {
      pressTestId(renderer, 'live-queue-feature-lot-2');
      // Flush the pin promise chain.
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(onFeatureLot).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the pin action states its submitting state while the PUT is in flight', () => {
    const renderer = renderQueueSheet({ featurePending: true });
    const featureNode = byTestId(renderer, 'live-queue-feature-lot-2')[0];
    expect(featureNode.props.accessibilityState).toMatchObject({ busy: true });
    expect(featureNode.props.disabled).toBe(true);
  });
});

describe('LiveSellerQueueSheet — the add-a-listing picker (item 6)', () => {
  it('lists only the listings not already in this show', () => {
    const renderer = renderQueueSheet({
      initialMode: 'add',
      listings: [scheduledListing, queueSheetListing],
    });
    // listing-1 is already scheduled in this session — it is not addable.
    expect(byTestId(renderer, 'live-add-listing-listing-1')).toHaveLength(0);
    expect(byTestId(renderer, 'live-add-listing-listing-3')).toHaveLength(1);
  });

  it('states the loading state while the first listings load', () => {
    const renderer = renderQueueSheet({
      initialMode: 'add',
      listings: null,
      listingsLoading: true,
    });
    expect(byTestId(renderer, 'live-add-skeleton').length).toBeGreaterThan(0);
    expect(byTestId(renderer, 'live-add-listing-listing-3')).toHaveLength(0);
  });

  it('states a failed listings load and offers the retry', () => {
    const onRetryListings = vi.fn();
    const renderer = renderQueueSheet({
      initialMode: 'add',
      listings: null,
      listingsLoading: false,
      listingsError: 'Listings unavailable',
      onRetryListings,
    });
    expect(allText(renderer)).toContain('Listings unavailable');
    pressTestId(renderer, 'live-queue-sheet-retry');
    expect(onRetryListings).toHaveBeenCalledTimes(1);
  });

  it('no active listings left states it', () => {
    const renderer = renderQueueSheet({ initialMode: 'add', listings: [] });
    expect(allText(renderer)).toContain('No active listings to add');
  });

  it('every active listing already in the show states that instead', () => {
    const renderer = renderQueueSheet({ initialMode: 'add', listings: [scheduledListing] });
    expect(allText(renderer)).toContain('Every active listing is already in this show');
  });

  it('selecting a listing reveals its terms and the add action; confirming schedules it', async () => {
    const onAddLot = vi.fn(() => Promise.resolve(true));
    const renderer = renderQueueSheet({ initialMode: 'add', onAddLot });
    pressTestId(renderer, 'live-add-listing-listing-3');

    // The setup grammar: the terms block expands under the selected row.
    expect(allText(renderer)).toContain('Buy now');
    expect(allText(renderer)).toContain('Reserve');
    expect(byTestId(renderer, 'live-add-confirm')).toHaveLength(1);

    await act(async () => {
      pressTestId(renderer, 'live-add-confirm');
      await new Promise((r) => setTimeout(r, 0));
    });
    // No terms typed — auction-only, the historical shape.
    expect(onAddLot).toHaveBeenCalledWith(queueSheetListing, {});
    // The sheet returned to the queue — the queue is the receipt.
    expect(byTestId(renderer, 'live-queue-row-lot-1')).toHaveLength(1);
    expect(byTestId(renderer, 'live-add-confirm')).toHaveLength(0);
  });

  it('buy-now + reserve typed in the picker reach the add action as validated minor units', async () => {
    // The mid-stream terms flow: the same block the setup phase collects
    // through (LiveSellerLotTerms + liveLotConfig's ladder), scheduled into
    // the running show. The wire assertion at the hook level (above) pins
    // the schedule call; this pins the sheet's half — typed money in,
    // minor units out, through the same parseMoneyInput the validator ran.
    const onAddLot = vi.fn(() => Promise.resolve(true));
    const renderer = renderQueueSheet({ initialMode: 'add', onAddLot });
    pressTestId(renderer, 'live-add-listing-listing-3');

    const toggle = pressableByLabel(renderer, 'Buy now');
    expect(toggle).toHaveLength(1);
    expect(toggle[0].props.accessibilityRole).toBe('switch');
    await act(async () => {
      toggle[0].props.onPress();
    });
    await typeIntoLabel(renderer, 'Buy now price', '60');
    await typeIntoLabel(renderer, 'Reserve price', '50');

    await act(async () => {
      pressTestId(renderer, 'live-add-confirm');
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(onAddLot).toHaveBeenCalledWith(queueSheetListing, {
      buyNowPriceMinor: 6000,
      reservePriceMinor: 5000,
    });
  });

  it('invalid terms gate the add action — the picker runs the setup\'s ladder', async () => {
    const onAddLot = vi.fn(() => Promise.resolve(true));
    const renderer = renderQueueSheet({ initialMode: 'add', onAddLot });
    pressTestId(renderer, 'live-add-listing-listing-3');

    const toggle = pressableByLabel(renderer, 'Buy now');
    await act(async () => {
      toggle[0].props.onPress();
    });
    // The listing is £40 — a buy-now at it is outrun by the first accepted
    // bid, the same refusal the setup phase and the validator enforce.
    await typeIntoLabel(renderer, 'Buy now price', '40');
    expect(allText(renderer)).toContain('Buy now must be greater than the listing price');

    const confirm = byTestId(renderer, 'live-add-confirm')[0];
    expect(confirm.props.accessibilityState).toMatchObject({ disabled: true });
    expect(confirm.props.disabled).toBe(true);
    await act(async () => {
      confirm.props.onPress();
      await new Promise((r) => setTimeout(r, 0));
    });
    // No unvalidated money schedules — the builder-side guard holds even
    // if the press lands.
    expect(onAddLot).not.toHaveBeenCalled();
  });

  it('the add action states its submitting state while the schedule is in flight', () => {
    // The screen's data flow: the hook's addLotPending flips while the
    // schedule POST is in flight and the sheet re-renders carrying it — the
    // control states busy and disables (AnimatedPressable drops onPress when
    // disabled; the hook's one-add-at-a-time guard is the second line, locked
    // above at the wire level).
    const renderer = renderQueueSheet({ initialMode: 'add', addLotPending: true });
    pressTestId(renderer, 'live-add-listing-listing-3');
    const confirmNode = byTestId(renderer, 'live-add-confirm')[0];
    expect(confirmNode.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(confirmNode.props.disabled).toBe(true);
  });

  it('the queue shows the lot a mid-stream add appended — the host\'s queue after the add', () => {
    // The screen's data flow: handleAddLot appends to lots, the sheet
    // re-renders with the extended queue.
    const renderer = renderQueueSheet({
      lots: [
        makeLotAggregate({ id: 'lot-1', listingId: 'listing-1', lotNumber: 1, status: 'open', highBidMinor: 5200, version: 2 }),
        makeLotAggregate({ id: 'lot-2', listingId: 'listing-2', lotNumber: 2, status: 'scheduled', startPriceMinor: 3000 }),
        makeLotAggregate({
          id: 'lot-3',
          listingId: 'listing-3',
          lotNumber: 3,
          position: 2,
          status: 'scheduled',
          startPriceMinor: 4000,
          snapshot: {
            lotId: 'lot-3', listingId: 'listing-3', sellerId: 'host-1',
            title: 'Levi\'s denim jacket', description: null, condition: null,
            category: null, brand: null, size: null, priceGbp: 40,
            imageUrl: null, images: [],
          },
        }),
      ],
    });
    expect(byTestId(renderer, 'live-queue-row-lot-3')).toHaveLength(1);
    expect(allText(renderer)).toContain("Levi's denim jacket");
    expect(byTestId(renderer, 'live-queue-feature-lot-3')).toHaveLength(1);
  });
});
