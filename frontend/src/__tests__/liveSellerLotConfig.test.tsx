import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * Live seller lot configuration — the setup phase's buy-now / reserve /
 * bidding-window config flows through the real schedule and open calls,
 * and the host's lot panel states the lot's configured terms honestly.
 *
 * Locks the wire shape:
 *   - go-live and schedule pass buyNowPriceMinor + reservePriceMinor per
 *     listing to scheduleLot (scheduleLotSchema — migration 357); no
 *     config = auction-only, the historical shape (no extra keys)
 *   - open sends the show's configured window as durationSeconds; no
 *     configured window (resumed session) falls back to the historical
 *     fixed default
 *   - the lot panel states buy-now / reserve / window from the lot
 *     aggregate — fail-closed: a lot that states nothing renders no line
 *   - the setup phase collects the terms and submits them pre-validated
 *
 * The bid increment is deliberately not part of this contract: the live
 * lot engine enforces a raw minIncrementMinor with no price-tier grammar
 * (the auction department's tier authority does not apply), so the engine's
 * default stays the honest default — see liveLotConfig.ts.
 */

// ── Service boundary — liveShoppingApi ──────────────────────────────────
const scheduleLotMock = vi.hoisted(() =>
  vi.fn<(sessionId: string, params: Record<string, unknown>) => Promise<unknown>>());
const openLotMock = vi.hoisted(() =>
  vi.fn<(sessionId: string, lotId: string, options?: { durationSeconds?: number }) => Promise<unknown>>());

vi.mock('../services/liveShoppingApi', () => ({
  scheduleLot: (sessionId: string, params: Record<string, unknown>) => scheduleLotMock(sessionId, params),
  openLot: (sessionId: string, lotId: string, options?: { durationSeconds?: number }) =>
    openLotMock(sessionId, lotId, options),
  fetchSessionLots: () => Promise.resolve({ lots: [] }),
  setCurrentLot: () => Promise.resolve({ success: true, lot: null }),
  closeLot: () => Promise.resolve({}),
  cancelLot: () => Promise.resolve({}),
  settleLot: () => Promise.resolve({ status: 'none', orderId: null, reservationId: null }),
  DEFAULT_LOT_DURATION_SECONDS: 60,
  subscribeToChat: () => () => {},
  subscribeToViewerCount: () => () => {},
  subscribeToBids: () => () => {},
  subscribeToLikes: () => () => {},
  subscribeToPinnedMessage: () => () => {},
  subscribeToStreamEvents: () => () => {},
  fetchStreamChatSnapshot: () => Promise.resolve({ messages: [], pinnedMessage: null }),
  liveSessionTopic: (id: string) => `live.session:${id}`,
}));

// ── Service boundary — broadcast session api ────────────────────────────
vi.mock('../services/liveBroadcastApi', () => ({
  createBroadcastSession: () =>
    Promise.resolve({ roomId: 's1', title: 'Show', status: 'created' }),
  startBroadcastSession: () =>
    Promise.resolve({ roomId: 's1', title: 'Show', status: 'live', startedAt: '2026-12-16T10:00:00.000Z' }),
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

vi.mock('../platform/realtime', () => ({
  useRealtimeSafe: () => ({ client: null, connectionState: 'connected' }),
  getRealtimeClient: () => null,
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    success: () => {}, error: () => {}, warning: () => {}, selection: () => {},
  }),
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: vi.fn(), hide: () => {}, clear: () => {} }),
}));

// ── Theme / price / chrome mocks ─────────────────────────────────────────
const themeColors = {
  textPrimary: '#000', textSecondary: '#444', textMuted: '#888',
  textInverse: '#fff', border: '#ddd', borderSubtle: '#eee', brand: '#06c',
  successText: '#080', warningText: '#a60', dangerText: '#c00',
  danger: '#c00', surface: '#fff', surfaceAlt: '#f4f4f4',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: themeColors, isDark: false }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
    currencySymbol: '£',
  }),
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
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('../components/live/BroadcastPreview', () => ({
  BroadcastPreview: () => null,
  LiveKitVideoSurface: () => null,
}));
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipScreen: (props: { children?: React.ReactNode; header?: React.ReactNode; stickyFooter?: React.ReactNode }) =>
      React.createElement('View', null, props.header, props.children, props.stickyFooter),
    FlagshipHeader: (props: { title?: string }) =>
      React.createElement('View', null, React.createElement('Text', null, props.title)),
    FlagshipState: (props: { title?: string }) =>
      React.createElement('View', null, React.createElement('Text', null, props.title)),
    SkeletonBlock: () => null,
    SkeletonTextLine: () => null,
  };
});
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));

// ── i18n — resolve the real en.json catalogue so assertions pin the copy
//    the device renders, not raw keys. ──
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
import { LiveSellerSetupPhase } from '../components/livestream/LiveSellerSetupPhase';
import {
  buildLiveSellerLotSetup,
  validateLiveLotTerms,
  LIVE_LOT_WINDOW_PRESETS_SECONDS,
  type LiveLotMoneyConfig,
} from '../hooks/livestream/liveLotConfig';
import type { LiveLotAggregate, LotSettlementStatus } from '../services/liveShoppingApi';
import type { ListingApiItem } from '../services/listingsApi';
import { formatTime } from '../utils/dateFormat';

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

const listings = [
  { id: 'listing-1', priceGbp: 50, title: 'Chore jacket' },
  { id: 'listing-2', priceGbp: 30, title: 'Denim jacket' },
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

const setupWithTerms = {
  lots: {
    'listing-1': { buyNowPriceMinor: 9000, reservePriceMinor: 6000 },
    'listing-2': {},
  },
  windowSeconds: 300,
};

beforeEach(() => {
  scheduleLotMock.mockReset();
  openLotMock.mockReset();
  scheduleLotMock.mockImplementation((sessionId: string, params: Record<string, unknown>) =>
    Promise.resolve(makeLotAggregate({
      id: `lot-${params.lotNumber}`,
      sessionId,
      listingId: params.listingId as string,
      lotNumber: params.lotNumber as number,
      startPriceMinor: (params.startPriceMinor as number) ?? 0,
    })));
  openLotMock.mockImplementation((_sessionId: string, lotId: string) =>
    Promise.resolve(makeLotAggregate({ id: lotId, status: 'open' })));
  latest = null;
});

// ── Validator grammar (the auction department's rules, against the listing
//    price — buy-now above the start, reserve at/above it and at/below
//    buy-now) ─────────────────────────────────────────────────────────────
describe('validateLiveLotTerms — the money grammar', () => {
  const base: LiveLotMoneyConfig = { buyNowEnabled: false, buyNowInput: '', reserveInput: '' };

  it('blank terms are valid — auction-only is the historical shape', () => {
    expect(validateLiveLotTerms(base, 50).valid).toBe(true);
  });

  it('buy-now must parse and sit above the listing price', () => {
    expect(validateLiveLotTerms({ ...base, buyNowEnabled: true, buyNowInput: '' }, 50).errors.buyNow)
      .toBe('invalidBuyNow');
    expect(validateLiveLotTerms({ ...base, buyNowEnabled: true, buyNowInput: '50' }, 50).errors.buyNow)
      .toBe('buyNowBelowListing');
    expect(validateLiveLotTerms({ ...base, buyNowEnabled: true, buyNowInput: '49.99' }, 50).errors.buyNow)
      .toBe('buyNowBelowListing');
    expect(validateLiveLotTerms({ ...base, buyNowEnabled: true, buyNowInput: '90' }, 50).valid).toBe(true);
  });

  it('reserve is optional; when set it sits at/above the listing price', () => {
    expect(validateLiveLotTerms({ ...base, reserveInput: '40' }, 50).errors.reserve)
      .toBe('reserveBelowListing');
    expect(validateLiveLotTerms({ ...base, reserveInput: '50' }, 50).valid).toBe(true);
    expect(validateLiveLotTerms({ ...base, reserveInput: 'abc' }, 50).errors.reserve)
      .toBe('invalidReserve');
  });

  it('reserve stays at or below buy-now when both are set', () => {
    const both = { buyNowEnabled: true, buyNowInput: '90', reserveInput: '95' };
    expect(validateLiveLotTerms(both, 50).errors.reserve).toBe('reserveAboveBuyNow');
    expect(validateLiveLotTerms({ ...both, reserveInput: '90' }, 50).valid).toBe(true);
  });
});

describe('buildLiveSellerLotSetup — the submitted payload', () => {
  it('converts the validated terms to minor units per listing', () => {
    const setup = buildLiveSellerLotSetup(
      [{ id: 'listing-1', priceGbp: 50 }],
      { 'listing-1': { buyNowEnabled: true, buyNowInput: '90', reserveInput: '60' } },
      300,
    );
    expect(setup).toEqual({
      lots: { 'listing-1': { buyNowPriceMinor: 9000, reservePriceMinor: 6000 } },
      windowSeconds: 300,
    });
  });

  it('refuses to submit money the UI did not check', () => {
    const setup = buildLiveSellerLotSetup(
      [{ id: 'listing-1', priceGbp: 50 }],
      { 'listing-1': { buyNowEnabled: true, buyNowInput: '40', reserveInput: '' } },
      60,
    );
    expect(setup).toBeNull();
  });
});

// ── Wire shape — go-live and schedule carry the per-lot terms ────────────
describe('useSellerBroadcast — lot terms on the wire', () => {
  it('go-live passes buyNowPriceMinor and reservePriceMinor per listing', async () => {
    await mount();
    await act(async () => {
      await latest!.handleGoLive(setupWithTerms);
    });

    expect(latest?.phase).toBe('live');
    // position is the queue slot the schedule writes — the selection order
    // the engine's list read (position ASC, lot_number ASC) reads back.
    expect(scheduleLotMock).toHaveBeenCalledWith('s1', {
      listingId: 'listing-1',
      lotNumber: 1,
      position: 0,
      startPriceMinor: 5000,
      buyNowPriceMinor: 9000,
      reservePriceMinor: 6000,
    });
    // The lot with no terms sends neither field — auction-only.
    expect(scheduleLotMock).toHaveBeenCalledWith('s1', {
      listingId: 'listing-2',
      lotNumber: 2,
      position: 1,
      startPriceMinor: 3000,
    });
    // The configured window rides with the go-live for the open calls.
    expect(latest?.lotWindowSeconds).toBe(300);
  });

  it('no setup keeps the historical auction-only shape — no extra keys', async () => {
    await mount();
    await act(async () => {
      await latest!.handleGoLive();
    });

    expect(scheduleLotMock).toHaveBeenCalledWith('s1', {
      listingId: 'listing-1',
      lotNumber: 1,
      position: 0,
      startPriceMinor: 5000,
    });
    expect(latest?.lotWindowSeconds).toBeNull();
  });

  it('schedule carries the same terms; the window is not captured (the seller leaves the surface)', async () => {
    await mount();
    const future = new Date(Date.now() + 60 * 60_000).toISOString();
    let ok = false;
    await act(async () => {
      ok = await latest!.handleScheduleShow(future, setupWithTerms);
    });

    expect(ok).toBe(true);
    expect(scheduleLotMock).toHaveBeenCalledWith('s1', {
      listingId: 'listing-1',
      lotNumber: 1,
      position: 0,
      startPriceMinor: 5000,
      buyNowPriceMinor: 9000,
      reservePriceMinor: 6000,
    });
    // The schedule stores no window and the engine keeps none — a
    // scheduled show's lots open on the default window.
    expect(latest?.lotWindowSeconds).toBeNull();
  });
});

// ── Wire shape — open sends the configured window ────────────────────────
type LotControls = ReturnType<typeof useSellerLotControls>;
let latestControls: LotControls | null = null;

function ControlsHarness({ openWindowSeconds }: { openWindowSeconds: number | null }) {
  const [lots] = React.useState<LiveLotAggregate[]>([makeLotAggregate({ status: 'scheduled' })]);
  const [currentLotIndex, setCurrentLotIndex] = React.useState(0);
  const [settlementStatus, setSettlementStatus] = React.useState<LotSettlementStatus | null>(null);
  latestControls = useSellerLotControls({
    sessionId: 's1',
    lots,
    currentLotIndex,
    setLots: () => {},
    setCurrentLotIndex,
    setSettlementStatus,
    openWindowSeconds,
    recordSale: () => {},
  });
  return null;
}

async function mountControls(openWindowSeconds: number | null) {
  await act(async () => {
    TestRenderer.create(<ControlsHarness openWindowSeconds={openWindowSeconds} />);
  });
}

describe('useSellerLotControls — the bidding window at open', () => {
  it('sends the configured window as durationSeconds', async () => {
    await mountControls(300);
    await act(async () => {
      await latestControls!.handleOpenLot();
    });

    expect(openLotMock).toHaveBeenCalledWith('s1', 'lot-1', { durationSeconds: 300 });
  });

  it('falls back to the historical fixed default with no configured window', async () => {
    await mountControls(null);
    await act(async () => {
      await latestControls!.handleOpenLot();
    });

    expect(openLotMock).toHaveBeenCalledWith('s1', 'lot-1', { durationSeconds: 60 });
  });
});

// ── Panel surfacing — the lot's configured state before the hammer ──────
const renderPanel = async (lot: LiveLotAggregate, configuredWindowSeconds?: number | null) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <LiveSellerLotPanel
        currentLot={lot}
        nextLot={null}
        currentLotIndex={0}
        lotsCount={1}
        remainingLots={0}
        settlementStatus={null}
        lotActionPending={false}
        settlePending={false}
        endingStream={false}
        configuredWindowSeconds={configuredWindowSeconds}
        onOpenLot={() => {}}
        onCloseLot={() => {}}
        onCancelLot={() => {}}
        onNextLot={() => {}}
        onSettleLot={() => {}}
        onRequestEnd={() => {}}
        onRequestQueue={() => {}}
        onRequestAddLot={() => {}}
      />,
    );
  });
  return renderer;
};

const textNodes = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findAll((n) => n.type === ('Text' as never)).map((n) => n.props.children);

describe('LiveSellerLotPanel — configured terms on the host card', () => {
  it('states buy-now, reserve and the configured window on a scheduled lot', async () => {
    const renderer = await renderPanel(
      makeLotAggregate({
        status: 'scheduled',
        buyNowPriceMinor: 9000,
        reservePriceMinor: 6000,
      }),
      300,
    );

    expect(textNodes(renderer)).toContain('Buy now £90.00 · Reserve £60.00 · 5 min window');
  });

  it('an auction-only lot with no window states nothing — fail-closed', async () => {
    const renderer = await renderPanel(makeLotAggregate({ status: 'scheduled' }));

    const texts = textNodes(renderer);
    expect(texts.some((text) => typeof text === 'string' && text.includes('Buy now'))).toBe(false);
    expect(texts.some((text) => typeof text === 'string' && text.includes('Reserve'))).toBe(false);
    expect(texts.some((text) => typeof text === 'string' && text.includes('window'))).toBe(false);
  });

  it('an open lot states the authoritative deadline instead of the configured window', async () => {
    const closesAt = '2026-12-16T14:32:00.000Z';
    const renderer = await renderPanel(
      makeLotAggregate({
        status: 'open',
        buyNowPriceMinor: 9000,
        closesAt,
      }),
      300,
    );

    // closes_at moves with anti-snipe extensions — the deadline shown is
    // the server's, not the setup's preset.
    expect(textNodes(renderer)).toContain(`Buy now £90.00 · Closes ${formatTime(closesAt)}`);
  });

  it('a sold lot states no terms — the hammer is over', async () => {
    const renderer = await renderPanel(
      makeLotAggregate({ status: 'sold', buyNowPriceMinor: 9000, reservePriceMinor: 6000 }),
      300,
    );

    const texts = textNodes(renderer);
    expect(texts.some((text) => typeof text === 'string' && text.includes('Buy now'))).toBe(false);
  });
});

// ── Setup phase — the config is collected and submitted pre-validated ───
const onGoLiveMock = vi.hoisted(() => vi.fn());

const setupListings = [
  { id: 'a', title: 'Chore jacket', priceGbp: 50, imageUrl: null, images: [] },
] as unknown as ListingApiItem[];

const renderSetup = async (selectedIds: string[]) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <LiveSellerSetupPhase
        title="Show"
        onTitleChange={() => {}}
        listings={setupListings}
        listingsLoading={false}
        listingsError={null}
        selectedIds={selectedIds}
        onToggleListing={() => {}}
        onRetryListings={() => {}}
        onCreateListing={() => {}}
        onGoLive={onGoLiveMock}
        goingLive={false}
        setupError={null}
        onBack={() => {}}
      />,
    );
  });
  return renderer;
};

const pressableByLabel = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  renderer.root.findAll((n) =>
    n.type === ('Pressable' as never) && n.props?.accessibilityLabel === label);

const typeInto = async (renderer: TestRenderer.ReactTestRenderer, label: string, text: string) => {
  const input = renderer.root.findAll((n) =>
    n.type === ('TextInput' as never) && n.props?.accessibilityLabel === label);
  expect(input).toHaveLength(1);
  await act(async () => {
    input[0].props.onChangeText(text);
  });
};

describe('LiveSellerSetupPhase — collecting the lot terms', () => {
  beforeEach(() => {
    onGoLiveMock.mockReset();
  });

  it('buy-now toggle + amount and reserve flow to go-live as validated minor units', async () => {
    const renderer = await renderSetup(['a']);

    // The terms block appears only for the selected lot.
    const toggle = pressableByLabel(renderer, 'Buy now');
    expect(toggle).toHaveLength(1);
    expect(toggle[0].props.accessibilityRole).toBe('switch');
    await act(async () => {
      toggle[0].props.onPress();
    });

    await typeInto(renderer, 'Buy now price', '90');
    await typeInto(renderer, 'Reserve price', '60');

    const goLive = pressableByLabel(renderer, 'Go live');
    expect(goLive).toHaveLength(1);
    await act(async () => {
      goLive[0].props.onPress();
    });

    expect(onGoLiveMock).toHaveBeenCalledWith({
      lots: { a: { buyNowPriceMinor: 9000, reservePriceMinor: 6000 } },
      windowSeconds: 60,
    });
  });

  it('an unselected lot carries no terms block', async () => {
    const renderer = await renderSetup([]);
    expect(pressableByLabel(renderer, 'Buy now')).toHaveLength(0);
  });

  it('invalid terms disable the primary action — no unvalidated money submits', async () => {
    const renderer = await renderSetup(['a']);

    const toggle = pressableByLabel(renderer, 'Buy now');
    await act(async () => {
      toggle[0].props.onPress();
    });
    // Buy-now below the listing price is the auction grammar's refusal.
    await typeInto(renderer, 'Buy now price', '40');

    const goLive = pressableByLabel(renderer, 'Go live');
    expect(goLive[0].props.accessibilityState?.disabled).toBe(true);
    await act(async () => {
      goLive[0].props.onPress();
    });
    expect(onGoLiveMock).not.toHaveBeenCalled();
  });

  it('the window chips select and submit the chosen window', async () => {
    const renderer = await renderSetup(['a']);

    const chip = pressableByLabel(renderer, 'Bidding window 5 min');
    expect(chip).toHaveLength(1);
    expect(chip[0].props.accessibilityState?.selected).toBe(false);
    await act(async () => {
      chip[0].props.onPress();
    });

    const goLive = pressableByLabel(renderer, 'Go live');
    await act(async () => {
      goLive[0].props.onPress();
    });

    expect(onGoLiveMock).toHaveBeenCalledWith({
      lots: { a: {} },
      windowSeconds: 300,
    });
    // The preset set maps to the engine's admitted duration range.
    expect(LIVE_LOT_WINDOW_PRESETS_SECONDS).toEqual([60, 180, 300, 600]);
  });
});