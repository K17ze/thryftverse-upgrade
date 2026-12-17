import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * Wave 34 H-6 — the mobile side of the H-5 live-shopping contracts.
 *
 * Three contracts under test:
 *   1. Likes — POST /streaming/sessions/:id/like consumes { ok, totalLikes };
 *      `live.like` envelopes on live.session:{id} map to the 'like' event
 *      carrying { sessionId, totalLikes } through subscribeToLikes.
 *   2. Buy-now — POST /streaming/sessions/:id/lots/:lotId/buy-now consumes
 *      { lot, order, checkout.reservationId }; buyNowPriceMinor maps to
 *      LiveLot.buyNowPrice and the dock renders the action only when the
 *      lot actually carries a price (null/absent = auction-only, no button).
 *   3. Pinned chat — GET /chat returns pinnedMessage resolved through the
 *      chat mapper; live.chat.pinned/unpinned converge subscribers; the
 *      viewer list renders the pinned row only while one exists.
 *
 * Service-level cases run the PRODUCTION branch (the demo branches are
 * honest but trivial) by re-importing the module with __DEV__ = false.
 * Component cases pin the UI gating.
 */

// ── apiClient boundary ───────────────────────────────────────────────────
const fetchJsonMock = vi.hoisted(() => vi.fn());
const ApiRequestErrorMock = vi.hoisted(
  () =>
    class ApiRequestError extends Error {
      status?: number;
      constructor(message: string, status?: number) {
        super(message);
        this.name = 'ApiRequestError';
        this.status = status;
      }
    },
);
vi.mock('../lib/apiClient', () => ({
  fetchJson: fetchJsonMock,
  ApiRequestError: ApiRequestErrorMock,
  parseApiError: (error: unknown, fallback = 'Request failed') => ({
    message: error instanceof Error ? error.message : fallback,
    status: (error as { status?: number }).status,
    isNetworkError: (error as { status?: number }).status === undefined,
  }),
}));

// ── Realtime boundary — a fake client whose .on(topic) handlers the test
//    drives directly with backend-shaped envelopes. ──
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
  useRealtimeSafe: () => ({ client: fakeRealtimeClient, connectionState: 'connected' }),
}));

const emitTopic = (topic: string, type: string, payload: unknown) => {
  (topicHandlers.get(`live.session:${topic}`) ?? []).forEach((handler) =>
    handler({ type, payload, timestamp: '2026-10-10T10:00:00.000Z' }));
};

// ── Remaining leaf deps the service imports at module scope ─────────────
vi.mock('../services/liveBroadcastApi', () => ({
  loadLocalReminderIds: () => Promise.resolve(new Set<string>()),
}));

// ── Component-test boundaries (theme/i18n/store/pressables) ─────────────
const themeColors = {
  textPrimary: '#000', textSecondary: '#444', textMuted: '#888',
  textInverse: '#fff', border: '#ddd', borderSubtle: '#eee', brand: '#06c',
  successText: '#080', warningText: '#a60', dangerText: '#c00',
  danger: '#c00', success: '#080', surface: '#fff', surfaceElevated: '#fff',
  overlay: 'rgba(0,0,0,0.4)', background: '#fff',
  scrimTextPrimary: '#fff', scrimTextSecondary: '#eee', scrimTextTertiary: '#ddd',
  scrimDeltaPositive: '#0c6', scrimDeltaNegative: '#f66', scrimWarning: '#fc6',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: themeColors, isDark: false }),
}));
// Resolve through the real en.json catalogue so assertions can pin the
// English the device renders — a stubbed t would only prove a key exists.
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
const stableT = (ns: string) => (key: string, options?: Record<string, unknown>) => {
  const colon = key.indexOf(':');
  return colon >= 0
    ? enCatalogue.lookup(key.slice(0, colon), key.slice(colon + 1), options)
    : enCatalogue.lookup(ns, key, options);
};
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: (ns: string) => ({ t: stableT(ns) }),
}));
// The real module (index.ts) is partially mocked, not replaced: i18n.ts is
// NOT mocked and reaches './index' for EN_TRANSLATIONS and the locale patches
// when it builds its resource table at module scope (readerLocale → i18n/i18n).
// A bare `{ t }` mock swallows those exports and the suite dies at import.
// Only `t` stays stubbed to identity — no assertion reads legacy copy.
vi.mock('../i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../i18n')>();
  return { ...actual, t: (key: string) => key };
});
let authed = true;
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: authed ? { id: 'viewer-1' } : null, isAuthenticated: authed }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
    currencySymbol: '£',
  }),
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    success: () => {}, error: () => {}, warning: () => {}, selection: () => {},
  }),
}));
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children)),
  };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
// LiveChatList now renders the chat report reason sheet. It is not what this
// suite is about - its subject is likes, buy-now and pinned chat - and the real
// sheet pulls the shared bottom-sheet surface into a node environment that
// cannot host it. Same treatment as the other UI primitives above.
vi.mock('../components/report/ChatReportReasonSheet', () => ({ ChatReportReasonSheet: () => null }));
vi.mock('../components/CachedImage', () => {
  const React = require('react');
  return {
    CachedImage: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('CachedImage', { ref, ...props })),
  };
});
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
import { LiveChatList } from '../components/livestream/LiveChatList';
import { LiveLotDock } from '../components/livestream/LiveLotDock';
import type { LiveLot, LiveStreamChatMessage } from '../services/liveShoppingApi';

// ── Service import helper — production or demo branch on demand ─────────
type LiveService = typeof import('../services/liveShoppingApi');
async function importLiveService(production = true): Promise<LiveService> {
  vi.resetModules();
  vi.stubGlobal('__DEV__', !production);
  return import('../services/liveShoppingApi');
}

const backendMsg = {
  id: 'msg-1',
  sessionId: 's1',
  userId: 'viewer-9',
  userName: 'sophie_k',
  message: 'All lots ship today',
  type: 'message',
  isSeller: false,
  createdAt: '2026-10-10T10:01:00.000Z',
};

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

const makeChatMessage = (overrides: Partial<LiveStreamChatMessage> = {}): LiveStreamChatMessage => ({
  id: 'msg-1',
  streamId: 's1',
  userId: 'viewer-9',
  userName: 'sophie_k',
  message: 'All lots ship today',
  timestamp: '2026-10-10T10:01:00.000Z',
  type: 'message',
  isSeller: false,
  ...overrides,
});

/** The sold-lot aggregate the buy-now route returns. */
const soldLotAggregate = {
  id: 'lot-9', sessionId: 's1', listingId: 'listing-9', lotNumber: 1,
  position: 1, status: 'sold', currency: 'GBP',
  startPriceMinor: 5000, reservePriceMinor: null, minIncrementMinor: 100,
  highBidMinor: 12000, highBidderId: 'viewer-7', winnerId: 'viewer-7',
  orderId: 'ord-1', version: 3, opensAt: null, closesAt: null,
  closedAt: '2026-10-10T10:07:00.000Z', extensionCount: 0, snapshot: null,
};

beforeEach(() => {
  fetchJsonMock.mockReset();
  topicHandlers.clear();
  fakeRealtimeClient.subscribe.mockClear();
  fakeRealtimeClient.unsubscribe.mockClear();
  authed = true;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

// ────────────────────────────────────────────────────────────────────────
describe('H-6 — like contract', () => {
  it('likeStream POSTs the like route and consumes { ok, totalLikes }', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, totalLikes: 42 });
    const svc = await importLiveService();

    const res = await svc.likeStream('s1');
    expect(fetchJsonMock).toHaveBeenCalledWith(
      '/streaming/sessions/s1/like',
      { method: 'POST' },
    );
    expect(res).toEqual({ success: true, totalLikes: 42 });
  });

  it('a rejected like reports failure with no fabricated count', async () => {
    fetchJsonMock.mockRejectedValue(new ApiRequestErrorMock('rate limited', 429));
    const svc = await importLiveService();

    const res = await svc.likeStream('s1');
    expect(res.success).toBe(false);
    expect(res.totalLikes).toBe(0);
  });

  it('live.like maps to the like event carrying sessionId + totalLikes', async () => {
    const svc = await importLiveService();
    const seen: unknown[] = [];
    svc.subscribeToLikes('s1', (p) => seen.push(p));

    emitTopic('s1', 'live.like', { sessionId: 's1', totalLikes: 7 });
    emitTopic('s1', 'live.bid.placed', { newCurrentPrice: 60 }); // ignored
    emitTopic('s1', 'live.like', { sessionId: 's1' }); // missing totalLikes — dropped

    expect(seen).toEqual([{ sessionId: 's1', totalLikes: 7 }]);
    expect(fakeRealtimeClient.subscribe).toHaveBeenCalledWith(['live.session:s1']);
  });
});

// ────────────────────────────────────────────────────────────────────────
describe('H-6 — pinned chat contract', () => {
  it('GET /chat resolves pinnedMessage through the chat mapper', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      messages: [backendMsg, { ...backendMsg, id: 'msg-2', message: 'hi' }],
      pinnedMessage: backendMsg,
    });
    const svc = await importLiveService();

    const snap = await svc.fetchStreamChatSnapshot('s1');
    expect(fetchJsonMock).toHaveBeenCalledWith('/streaming/sessions/s1/chat?limit=50');
    expect(snap.messages).toHaveLength(2);
    expect(snap.pinnedMessage).toMatchObject({
      id: 'msg-1',
      streamId: 's1',
      userName: 'sophie_k',
      message: 'All lots ship today',
      timestamp: '2026-10-10T10:01:00.000Z',
    });
  });

  it('GET /chat without a pin yields null — the UI renders nothing', async () => {
    fetchJsonMock.mockResolvedValue({ ok: true, messages: [backendMsg], pinnedMessage: null });
    const svc = await importLiveService();
    const snap = await svc.fetchStreamChatSnapshot('s1');
    expect(snap.pinnedMessage).toBeNull();
  });

  it('live.chat.pinned resolves the mapped message; live.chat.unpinned clears it', async () => {
    const svc = await importLiveService();
    const seen: (LiveStreamChatMessage | null)[] = [];
    svc.subscribeToPinnedMessage('s1', (m) => seen.push(m));

    emitTopic('s1', 'live.chat.pinned', { sessionId: 's1', message: backendMsg });
    emitTopic('s1', 'live.chat.unpinned', { sessionId: 's1', messageId: 'msg-1' });

    expect(seen[0]).toMatchObject({ id: 'msg-1', streamId: 's1', message: 'All lots ship today' });
    expect(seen[1]).toBeNull();
  });

  it('setLiveChatPinnedMessage PUTs the pin and DELETEs to clear', async () => {
    const svc = await importLiveService();
    fetchJsonMock.mockResolvedValue({ ok: true });

    const pinned = await svc.setLiveChatPinnedMessage('s1', 'msg-9');
    expect(pinned).toEqual({ ok: true });
    expect(fetchJsonMock).toHaveBeenLastCalledWith(
      '/streaming/sessions/s1/chat/pinned',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ messageId: 'msg-9' }) }),
    );

    const cleared = await svc.setLiveChatPinnedMessage('s1', null);
    expect(cleared).toEqual({ ok: true });
    expect(fetchJsonMock).toHaveBeenLastCalledWith(
      '/streaming/sessions/s1/chat/pinned',
      { method: 'DELETE' },
    );
  });
});

// ────────────────────────────────────────────────────────────────────────
describe('H-6 — buy-now contract', () => {
  it('POSTs the lot buy-now route and returns the order/reservation identity', async () => {
    fetchJsonMock.mockResolvedValue({
      ok: true,
      idempotent: false,
      lot: soldLotAggregate,
      order: { id: 'ord-1', status: 'pending_payment' },
      checkout: { reservationId: 'res-1', expiresAt: '2026-10-10T10:15:00.000Z', quoteVersion: 1, quoteHash: 'h' },
    });
    const svc = await importLiveService();

    const res = await svc.buyNowDuringStream('s1', 'lot-9');
    expect(fetchJsonMock).toHaveBeenCalledWith(
      '/streaming/sessions/s1/lots/lot-9/buy-now',
      { method: 'POST' },
    );
    expect(res.success).toBe(true);
    expect(res.orderId).toBe('ord-1');
    expect(res.reservationId).toBe('res-1');
    // The committed price is the buy-now price the server wrote into
    // high_bid_minor — the dock merges it as the sold price.
    expect(res.lot).toMatchObject({ status: 'sold', currentPrice: 120, orderId: 'ord-1' });
  });

  it('a non-ok buy-now response is a rejection — never a purchase', async () => {
    fetchJsonMock.mockResolvedValue({ ok: false });
    const svc = await importLiveService();

    const res = await svc.buyNowDuringStream('s1', 'lot-9');
    expect(res.success).toBe(false);
    expect(res.orderId).toBeNull();
    expect(res.reservationId).toBeNull();
  });

  it('a 409 surfaces the server reason; a network failure rethrows as unknown', async () => {
    fetchJsonMock.mockRejectedValue(new ApiRequestErrorMock('LOT_SOLD', 409));
    const svc = await importLiveService();

    const rejected = await svc.buyNowDuringStream('s1', 'lot-9');
    expect(rejected.success).toBe(false);
    expect(rejected.error).toBe('LOT_SOLD');

    fetchJsonMock.mockRejectedValue(new Error('socket hangup'));
    await expect(svc.buyNowDuringStream('s1', 'lot-9')).rejects.toThrow('socket hangup');
  });

  it('buyNowPriceMinor maps to LiveLot.buyNowPrice on the current-lot channel', async () => {
    const svc = await importLiveService();
    const seen: Array<{ lot: LiveLot }> = [];
    svc.subscribeToLotChanges('s1', (p) => seen.push(p));

    emitTopic('s1', 'live.current_lot.update', {
      previousLotIndex: 0,
      newLotIndex: 1,
      lot: {
        sessionId: 's1', listingId: 'listing-2', lotNumber: 2,
        currentPrice: 80, bidCount: 0, updatedAt: '2026-10-10T10:05:00.000Z',
        lotId: 'lot-2', lotStatus: 'open', title: 'Nike Air Max 90',
        buyNowPriceMinor: 14000,
      },
    });
    emitTopic('s1', 'live.current_lot.update', {
      previousLotIndex: 1,
      newLotIndex: 2,
      lot: {
        sessionId: 's1', listingId: 'listing-3', lotNumber: 3,
        currentPrice: 30, bidCount: 0, updatedAt: '2026-10-10T10:05:00.000Z',
        lotId: 'lot-3', lotStatus: 'open', title: 'Stussy tee',
        buyNowPriceMinor: null, // auction-only
      },
    });

    expect(seen[0].lot.buyNowPrice).toBe(140);
    // Null/absent minor price must never fabricate a buy-now affordance.
    expect(seen[1].lot.buyNowPrice).toBeUndefined();
  });
});

// ────────────────────────────────────────────────────────────────────────
// Component gating — what the viewer actually sees.
const hasA11yLabel = (renderer: TestRenderer.ReactTestRenderer, prefix: string) =>
  renderer.root.findAll(
    (n) => typeof n.props?.accessibilityLabel === 'string'
      && n.props.accessibilityLabel.startsWith(prefix),
  ).length > 0;

const renderDock = (lot: LiveLot) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <LiveLotDock
        lot={lot}
        bidPending={false}
        buyNowPending={false}
        settlePending={false}
        onOpenDetails={() => {}}
        onOpenBidSheet={() => {}}
        onOpenBidHistory={() => {}}
        onBuyNow={() => {}}
        onCompleteCheckout={() => {}}
      />,
    );
  });
  return renderer;
};

describe('H-6 — buy-now visibility gate (LiveLotDock)', () => {
  it('renders the buy-now action only when the lot carries a real price', () => {
    const renderer = renderDock(makeLot({ buyNowPrice: 320 }));
    expect(hasA11yLabel(renderer, 'Buy now for £320')).toBe(true);
  });

  it('an auction-only lot (no buyNowPrice) shows no buy action at all', () => {
    const renderer = renderDock(makeLot({ buyNowPrice: undefined }));
    expect(hasA11yLabel(renderer, 'Buy now for')).toBe(false);
    // The bid action still renders — the lot itself is live.
    expect(hasA11yLabel(renderer, 'Bid')).toBe(true);
  });

  it('a zero price is honest absence, not a free button', () => {
    const renderer = renderDock(makeLot({ buyNowPrice: 0 }));
    expect(hasA11yLabel(renderer, 'Buy now for')).toBe(false);
  });
});

const renderChat = (messages: LiveStreamChatMessage[], pinnedMessage: LiveStreamChatMessage | null) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <LiveChatList messages={messages} pinnedMessage={pinnedMessage} />,
    );
  });
  return renderer;
};

describe('H-6 — pinned chat rendering (LiveChatList)', () => {
  it('renders the pinned message above the list when one exists', () => {
    const pinned = makeChatMessage({ id: 'msg-pin', message: 'Reserve lowered to £80' });
    const renderer = renderChat([makeChatMessage({ id: 'msg-a', message: 'hello' })], pinned);
    expect(hasA11yLabel(renderer, 'Pinned message from sophie_k: Reserve lowered to £80')).toBe(true);
  });

  it('no pinned message renders nothing — the row is never stubbed', () => {
    const renderer = renderChat([makeChatMessage()], null);
    expect(hasA11yLabel(renderer, 'Pinned message from')).toBe(false);
  });
});

// The report affordance on a chat row is not assertable in this harness:
// react-native-web's FlatList measures the list before it renders any row, and
// nothing in a node-environment render has a measured height, so a row never
// appears in the tree (this file can only see what sits above the list, which
// is why the pinned-message tests above work). The rule the row depends on —
// who may report which message — is tested where it is defined, in
// livestreamUtils.test.ts, and LiveChatList reads it from there.
