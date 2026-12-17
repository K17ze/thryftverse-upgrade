/**
 * Wave — livestream ceiling (max/proxy) bidding, frontend side (migration
 * 358). The backend contract is locked by streamingBidContract.test.ts; this
 * suite pins the frontend half:
 *
 *   1. The sheet's ceiling grammar — the auction BidSheet's entry-stage
 *      grammar on the live surface: max-bid default on, the same validation
 *      (enter a max, max >= bid, max >= minimum to lead), the same copy
 *      block, and ONE validated submit gate every path (rung, custom)
 *      passes through.
 *   2. The attempt identity carries the ceiling — persisted BEFORE the POST,
 *      re-sent on the same-key retry, normalized to null for records that
 *      predate the field.
 *   3. The dock's armed state reads the response's `maxBidActive` contract
 *      flag — set only when armed-and-leading, retired by lot rollover or a
 *      broadcast naming a different leader (a displaced ceiling is dead and
 *      never rendered as active).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React, { useState } from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Service boundary — the wire is asserted, not executed. subscribeToBids
//    is captured so the test can drive broadcasts (the armed-ceiling
//    displacement check rides them). ──
const placeStreamBidMock = vi.hoisted(() => vi.fn());
const checkBidStatusMock = vi.hoisted(() => vi.fn());
const lookupBidOutcomeMock = vi.hoisted(() => vi.fn());
const buyNowDuringStreamMock = vi.hoisted(() => vi.fn());
const settleLotMock = vi.hoisted(() => vi.fn());
const bidCallbacks = vi.hoisted(() => [] as Array<(payload: unknown) => void>);
vi.mock('../services/liveShoppingApi', () => ({
  placeStreamBid: (...args: unknown[]) => placeStreamBidMock(...args),
  checkBidStatus: (...args: unknown[]) => checkBidStatusMock(...args),
  lookupBidOutcome: (...args: unknown[]) => lookupBidOutcomeMock(...args),
  buyNowDuringStream: (...args: unknown[]) => buyNowDuringStreamMock(...args),
  settleLot: (...args: unknown[]) => settleLotMock(...args),
  subscribeToBids: (_streamId: string, cb: (payload: unknown) => void) => {
    bidCallbacks.push(cb);
    return () => {
      const i = bidCallbacks.indexOf(cb);
      if (i >= 0) bidCallbacks.splice(i, 1);
    };
  },
}));

// ── Hook leaf dependencies ───────────────────────────────────────────────
const navigateMock = vi.hoisted(() => vi.fn());
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: navigateMock, goBack: vi.fn() }),
  useFocusEffect: () => {},
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {}, medium: () => {}, heavy: () => {},
    selection: () => {}, success: () => {}, error: () => {}, warning: () => {},
  }),
}));
const showToastMock = vi.hoisted(() => vi.fn());
vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: showToastMock }),
}));
vi.mock('../hooks/useSignupWall', () => ({
  useSignupWall: () => ({ requireAuth: () => true }),
}));

// ── Component-test boundaries (theme/i18n/store/primitives) — the H6
//    family's mock set. ──
const themeColors = {
  textPrimary: '#000', textSecondary: '#444', textMuted: '#888',
  textInverse: '#fff', border: '#ddd', borderSubtle: '#eee', brand: '#06c',
  successText: '#080', warningText: '#a60', dangerText: '#c00',
  danger: '#c00', success: '#080', onSuccess: '#fff',
  successSubtle: '#eaffea', dangerSubtle: '#ffecec',
  surface: '#fff', surfaceAlt: '#f4f4f4', surfaceElevated: '#fff',
  overlay: 'rgba(0,0,0,0.4)', background: '#fff',
  scrimTextPrimary: '#fff', scrimTextSecondary: '#eee', scrimTextTertiary: '#ddd',
  scrimDeltaPositive: '#0c6', scrimDeltaNegative: '#f66', scrimWarning: '#fc6',
};
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: themeColors, isDark: false }),
}));
// Resolve through the real en.json catalogue so assertions pin the English
// the device renders — the ceiling copy is shared with the auction
// department and a stubbed t would only prove a key exists.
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
vi.mock('../i18n', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../i18n')>();
  return { ...actual, t: (key: string) => key };
});
vi.mock('../store/useStore', () => ({
  useStore: (selector: (s: unknown) => unknown) =>
    selector({ currentUser: { id: 'u-1' }, isAuthenticated: true }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (v: number) => `£${v.toFixed(2)}`,
    currencySymbol: '£',
  }),
}));
// GBP is the identity path — no FX math in the assertions.
vi.mock('../context/CurrencyContext', () => ({
  useCurrencyContext: () => ({ currencyCode: 'GBP', fxRates: {} }),
}));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../analytics', () => ({ track: vi.fn() }));
// The primitives render as inert elements the test drives through props —
// the family convention (saveCollectionFlow): the contract under test is
// the sheet's wiring, not the input's internals.
vi.mock('../components/ui/AppInput', async () => {
  const React = await import('react');
  return {
    AppInput: (props: Record<string, unknown>) =>
      React.createElement('AppInput', props),
  };
});
vi.mock('../components/primitives/AppSwitch', async () => {
  const React = await import('react');
  return {
    AppSwitch: (props: Record<string, unknown>) =>
      React.createElement('AppSwitch', props),
  };
});
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: Record<string, unknown>, ref: unknown) =>
      React.createElement('Pressable', { ref, ...props }, props.children)),
  };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));

import { useLiveBidActions } from '../hooks/livestream/useLiveBidActions';
import {
  clearAllLiveBidAttempts,
  getLiveBidAttempt,
  saveLiveBidAttempt,
  type LiveBidAttempt,
} from '../services/liveBidAttemptStore';
import { LiveBidSheet } from '../components/livestream/LiveBidSheet';
import { LiveLotDock } from '../components/livestream/LiveLotDock';
import type { LiveLot } from '../services/liveShoppingApi';

// ────────────────────────────────────────────────────────────────────────
// Fixtures + helpers
// ────────────────────────────────────────────────────────────────────────

const liveLot = (over: Partial<LiveLot> = {}): LiveLot => ({
  id: 'listing-lot-1',
  listingId: 'listing-lot-1',
  lotId: 'lot-1',
  title: 'Lot 1',
  imageUri: '',
  startingPrice: 10,
  currentPrice: 55,
  bidCount: 3,
  status: 'active',
  minIncrementMinor: 500,
  ...over,
});

/** Flatten a test-tree node's children to text — the sheet composes lines
 *  from interpolated fragments (strings, elements, nested arrays). */
const textOf = (node: unknown): string => {
  if (node == null) return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  const props = (node as { props?: { children?: unknown } }).props;
  return props ? textOf(props.children) : '';
};
const findText = (
  renderer: TestRenderer.ReactTestRenderer,
  substring: string,
) =>
  renderer.root.findAll(
    (n) => typeof n.type === 'string' && (n.type as string) === 'Text'
      && textOf(n).includes(substring),
  );
const findByType = (
  renderer: TestRenderer.ReactTestRenderer,
  type: string,
  predicate?: (props: Record<string, unknown>) => boolean,
) =>
  renderer.root.findAll(
    (n) => n.type === type && (!predicate || predicate(n.props as Record<string, unknown>)),
  );

// ── Hook probe (the liveBidActionsRecovery pattern) ──
type Api = ReturnType<typeof useLiveBidActions>;

function Probe({
  sessionId,
  initialLot,
  api,
  lotCtl,
}: {
  sessionId: string;
  initialLot: LiveLot | null;
  api: { current: Api | null };
  lotCtl?: { current: ((lot: LiveLot | null) => void) | null };
}) {
  const [currentLot, setCurrentLot] = useState<LiveLot | null>(initialLot);
  if (lotCtl) lotCtl.current = setCurrentLot;
  api.current = useLiveBidActions({
    sessionId,
    currentLot,
    setCurrentLot,
    closeBidSheet: () => {},
  });
  return null;
}

const mountProbe = async (
  api: { current: Api | null },
  opts: { lot?: LiveLot | null; sessionId?: string; lotCtl?: { current: ((l: LiveLot | null) => void) | null } } = {},
) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <Probe
        sessionId={opts.sessionId ?? 'sess-1'}
        initialLot={opts.lot ?? liveLot()}
        api={api}
        lotCtl={opts.lotCtl}
      />,
    );
  });
  return renderer;
};

/** A successful ceiling-bid response — armed and leading. */
const armedBidResponse = (over: Record<string, unknown> = {}) => ({
  success: true,
  lot: null,
  bid: {
    id: 'bid-1',
    lotId: 'listing-lot-1',
    bidderId: 'u-1',
    bidderName: 'viewer',
    bidderHandleMasked: 'v***r',
    amount: 42,
    maxBid: 120,
    isProxy: true,
    timestamp: '2026-12-16T10:00:00.000Z',
  },
  clientBidId: 'bid-key-1',
  maxBidActive: true,
  isHighBidder: true,
  ...over,
});

/** Drive a `live.bid.placed` broadcast through the captured subscription. */
const emitBid = (payload: Record<string, unknown>) => {
  act(() => {
    bidCallbacks.forEach((cb) => cb(payload));
  });
};

beforeEach(() => {
  clearAllLiveBidAttempts();
  placeStreamBidMock.mockReset();
  checkBidStatusMock.mockReset();
  lookupBidOutcomeMock.mockResolvedValue({ status: 'unknown', lot: null });
  buyNowDuringStreamMock.mockReset();
  settleLotMock.mockReset();
  showToastMock.mockReset();
  navigateMock.mockReset();
  bidCallbacks.length = 0;
});

// ────────────────────────────────────────────────────────────────────────
// 1. The attempt identity carries the ceiling
// ────────────────────────────────────────────────────────────────────────

describe('handleBid — the ceiling is part of the attempt identity', () => {
  it('persists maxBid BEFORE the POST and sends it on the wire', async () => {
    let observedAtPostTime: LiveBidAttempt | null = null;
    placeStreamBidMock.mockImplementation(
      (_s: string, _l: string, _a: number, clientBidId: string) => {
        observedAtPostTime = getLiveBidAttempt(clientBidId);
        return Promise.resolve(armedBidResponse({ clientBidId }));
      },
    );

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });

    expect(observedAtPostTime).toMatchObject({
      userId: 'u-1',
      sessionId: 'sess-1',
      lotId: 'lot-1',
      amount: 42,
      maxBid: 120,
      state: 'sending',
    });
    // The ceiling rode the wire with the same key.
    expect(placeStreamBidMock).toHaveBeenCalledWith(
      'sess-1',
      'lot-1',
      42,
      expect.any(String),
      120,
    );
  });

  it('a plain bid persists maxBid null and sends no ceiling', async () => {
    placeStreamBidMock.mockResolvedValue({
      success: true,
      lot: null,
      bid: null,
      clientBidId: 'bid-key-2',
    });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42);
    });

    const stored = getLiveBidAttempt(placeStreamBidMock.mock.calls[0][3] as string);
    expect(stored?.maxBid).toBeNull();
    expect(placeStreamBidMock.mock.calls[0][4]).toBeUndefined();
  });

  it('records that predate the ceiling field read back as null', () => {
    // Simulate a record written before migration of the store schema: no
    // maxBid key at all.
    saveLiveBidAttempt({
      clientBidId: 'bid-legacy',
      userId: 'u-1',
      sessionId: 'sess-1',
      lotId: 'lot-1',
      amount: 42,
      // maxBid absent — the pre-ceiling shape.
      state: 'unknown',
      failureCode: null,
      requestStartedAt: new Date().toISOString(),
      lastCheckedAt: null,
      dismissed: false,
    } as unknown as LiveBidAttempt);

    expect(getLiveBidAttempt('bid-legacy')?.maxBid).toBeNull();
  });

  it('the same-key retry re-sends the persisted ceiling', async () => {
    saveLiveBidAttempt({
      clientBidId: 'bid-pending',
      userId: 'u-1',
      sessionId: 'sess-1',
      lotId: 'lot-1',
      amount: 42,
      maxBid: 120,
      state: 'unknown',
      failureCode: null,
      requestStartedAt: new Date(Date.now() - 60_000).toISOString(),
      lastCheckedAt: null,
      dismissed: false,
    });
    checkBidStatusMock.mockResolvedValue({ status: 'unknown', lot: null });

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleCheckBidStatus();
    });

    expect(checkBidStatusMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'sess-1',
        lotId: 'lot-1',
        amount: 42,
        clientBidId: 'bid-pending',
        maxBid: 120,
      }),
    );
  });
});

// ────────────────────────────────────────────────────────────────────────
// 2. The dock's armed state reads the contract flag
// ────────────────────────────────────────────────────────────────────────

describe('armedCeiling — set from maxBidActive, retired honestly', () => {
  it('arms from the response flag and echoes the committed ceiling', async () => {
    placeStreamBidMock.mockResolvedValue(armedBidResponse());

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });

    expect(api.current!.armedCeiling).toEqual({
      lotId: 'lot-1',
      amountGbp: 120,
      handleMasked: 'v***r',
    });
  });

  it('an instantly-outbid ceiling never arms — the flag says dead', async () => {
    placeStreamBidMock.mockResolvedValue(
      armedBidResponse({ maxBidActive: false, isHighBidder: false }),
    );

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });

    expect(api.current!.armedCeiling).toBeNull();
  });

  it('a plain bid retires a previously armed ceiling', async () => {
    placeStreamBidMock.mockResolvedValue(armedBidResponse());

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });
    expect(api.current!.armedCeiling).not.toBeNull();

    // The bidder toggles the ceiling off and re-bids plain — the response
    // reports no active ceiling; the dock line must not survive it.
    placeStreamBidMock.mockResolvedValue({
      success: true,
      lot: null,
      bid: { id: 'bid-2', lotId: 'listing-lot-1', amount: 45, timestamp: '2026-12-16T10:01:00.000Z' },
      clientBidId: 'bid-key-2',
      maxBidActive: false,
    });
    await act(async () => {
      await api.current!.handleBid(45);
    });

    expect(api.current!.armedCeiling).toBeNull();
  });

  it('a broadcast naming a different leader retires the ceiling — a displaced max is dead', async () => {
    placeStreamBidMock.mockResolvedValue(armedBidResponse());

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });
    expect(api.current!.armedCeiling).not.toBeNull();

    emitBid({
      lotId: 'lot-1',
      bid: { id: 'bid-9', amount: 130, bidderHandleMasked: 'x***y', timestamp: '2026-12-16T10:02:00.000Z' },
      newCurrentPrice: 130,
      newBidCount: 4,
      leadingBidderHandleMasked: 'x***y',
    });

    expect(api.current!.armedCeiling).toBeNull();
  });

  it('the bidder\'s own lead keeps the ceiling armed', async () => {
    placeStreamBidMock.mockResolvedValue(armedBidResponse());

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });

    emitBid({
      lotId: 'lot-1',
      bid: { id: 'bid-10', amount: 60, bidderHandleMasked: 'v***r', timestamp: '2026-12-16T10:02:00.000Z' },
      newCurrentPrice: 60,
      newBidCount: 4,
      leadingBidderHandleMasked: 'v***r',
    });

    expect(api.current!.armedCeiling).not.toBeNull();
  });

  it('a broadcast for another lot never touches the armed ceiling', async () => {
    placeStreamBidMock.mockResolvedValue(armedBidResponse());

    const api: { current: Api | null } = { current: null };
    await mountProbe(api);
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });

    emitBid({
      lotId: 'lot-2',
      bid: { id: 'bid-11', amount: 999, bidderHandleMasked: 'x***y', timestamp: '2026-12-16T10:02:00.000Z' },
      newCurrentPrice: 999,
      newBidCount: 1,
      leadingBidderHandleMasked: 'x***y',
    });

    expect(api.current!.armedCeiling).not.toBeNull();
  });

  it('a lot rollover retires the ceiling — it was committed for the old lot', async () => {
    placeStreamBidMock.mockResolvedValue(armedBidResponse());
    const lotCtl: { current: ((l: LiveLot | null) => void) | null } = { current: null };

    const api: { current: Api | null } = { current: null };
    await mountProbe(api, { lotCtl });
    await act(async () => {
      await api.current!.handleBid(42, 120);
    });
    expect(api.current!.armedCeiling).not.toBeNull();

    await act(async () => {
      lotCtl.current?.(liveLot({ lotId: 'lot-2', id: 'listing-lot-2' }));
    });

    expect(api.current!.armedCeiling).toBeNull();
  });
});

// ────────────────────────────────────────────────────────────────────────
// 3. The sheet's ceiling grammar
// ────────────────────────────────────────────────────────────────────────

const renderSheet = async (
  lot: LiveLot,
  onBid: (amount: number, ceiling?: number) => void = () => {},
) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <LiveBidSheet lot={lot} bidPending={false} onBid={onBid} onClose={() => {}} />,
    );
  });
  return renderer;
};

const maxInput = (renderer: TestRenderer.ReactTestRenderer) =>
  findByType(renderer, 'AppInput', (p) => p.accessibilityLabel === 'Maximum bid amount')[0];
const bidInput = (renderer: TestRenderer.ReactTestRenderer) =>
  findByType(renderer, 'AppInput', (p) => p.accessibilityLabel === 'Bid amount')[0];
const pressable = (renderer: TestRenderer.ReactTestRenderer, label: string) =>
  findByType(renderer, 'Pressable', (p) => p.accessibilityLabel === label)[0];

describe('LiveBidSheet — the auction ceiling grammar on the live surface', () => {
  it('states the minimum next bid and defaults the max-bid control ON', async () => {
    const renderer = await renderSheet(liveLot());

    // The reserved live copy — the floor the sheet states.
    expect(findText(renderer, 'Minimum next bid')).toHaveLength(1);
    // G-18: the max bid is the default grammar — every bid is a ceiling.
    const toggle = findByType(renderer, 'AppSwitch')[0];
    expect(toggle.props.value).toBe(true);
    // The max input renders while the toggle is on.
    expect(maxInput(renderer)).toBeTruthy();
    // The binding-bid disclosure is stated before the amount is committed.
    expect(findText(renderer, 'Bids are binding')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('toggling the ceiling off removes the max input', async () => {
    const renderer = await renderSheet(liveLot());
    const toggle = findByType(renderer, 'AppSwitch')[0];

    act(() => toggle.props.onValueChange(false));

    expect(maxInput(renderer)).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('a rung tap with an empty ceiling is refused — "Enter a maximum bid."', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(liveLot(), onBid);

    // suggestedBidAmounts(55, 500) → [60, 65, 80, 105]; the first rung is
    // the minimum to lead.
    act(() => pressable(renderer, 'Bid £60.00')!.props.onPress());

    expect(onBid).not.toHaveBeenCalled();
    expect(findText(renderer, 'Enter a maximum bid.')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('a ceiling below the bid is refused — the auction\'s validation copy', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(liveLot(), onBid);

    act(() => maxInput(renderer).props.onChangeText('50'));
    act(() => pressable(renderer, 'Bid £60.00')!.props.onPress());

    expect(onBid).not.toHaveBeenCalled();
    expect(findText(renderer, 'Maximum bid must be at least your bid amount.')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('a ceiling below the minimum to lead is refused', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(liveLot(), onBid);

    // Custom amount below the floor (50 < 60) with a ceiling above the bid
    // but below the minimum — the third validation clause.
    act(() => bidInput(renderer).props.onChangeText('50'));
    act(() => maxInput(renderer).props.onChangeText('55'));
    act(() => pressable(renderer, 'Bid')!.props.onPress());

    expect(onBid).not.toHaveBeenCalled();
    expect(findText(renderer, 'Maximum bid is below the minimum to lead.')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('a valid ceiling submits (amount, ceiling) through the one gate', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(liveLot(), onBid);

    act(() => bidInput(renderer).props.onChangeText('80'));
    act(() => maxInput(renderer).props.onChangeText('120'));
    act(() => pressable(renderer, 'Bid')!.props.onPress());

    expect(onBid).toHaveBeenCalledWith(80, 120);
    act(() => renderer.unmount());
  });

  it('a rung tap carries the stated ceiling — the quick path is not a bypass', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(liveLot(), onBid);

    act(() => maxInput(renderer).props.onChangeText('120'));
    act(() => pressable(renderer, 'Bid £80.00')!.props.onPress());

    expect(onBid).toHaveBeenCalledWith(80, 120);
    act(() => renderer.unmount());
  });

  it('the ceiling off, a bid submits with no ceiling — the explicit-bid escape', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(liveLot(), onBid);

    act(() => findByType(renderer, 'AppSwitch')[0].props.onValueChange(false));
    act(() => pressable(renderer, 'Bid £65.00')!.props.onPress());

    // One argument — the ceiling is absent, not undefined-passed.
    expect(onBid).toHaveBeenCalledWith(65);
    expect(onBid.mock.calls[0]).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('a closed lot keeps its status line and offers no bid controls', async () => {
    const onBid = vi.fn();
    const renderer = await renderSheet(
      liveLot({ status: 'sold' }),
      onBid,
    );

    expect(findByType(renderer, 'AppInput')).toHaveLength(0);
    expect(findByType(renderer, 'AppSwitch')).toHaveLength(0);
    expect(findText(renderer, 'Minimum next bid')).toHaveLength(0);
    expect(onBid).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});

// ────────────────────────────────────────────────────────────────────────
// 4. The dock's armed line + the ledger entry point
// ────────────────────────────────────────────────────────────────────────

const renderDock = async (
  lot: LiveLot,
  props: { armedCeilingGbp?: number | null; onOpenBidHistory?: () => void } = {},
) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(
      <LiveLotDock
        lot={lot}
        bidPending={false}
        buyNowPending={false}
        settlePending={false}
        onOpenDetails={() => {}}
        onOpenBidSheet={() => {}}
        onOpenBidHistory={props.onOpenBidHistory ?? (() => {})}
        onBuyNow={() => {}}
        onCompleteCheckout={() => {}}
        armedCeilingGbp={props.armedCeilingGbp ?? null}
      />,
    );
  });
  return renderer;
};

describe('LiveLotDock — the armed-ceiling line and the ledger entry', () => {
  it('states the armed ceiling with the auction bidder-value words', async () => {
    const renderer = await renderDock(liveLot(), { armedCeilingGbp: 120 });

    expect(findText(renderer, 'Your maximum bid £120.00')).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('renders no ceiling line when nothing is armed — fail-closed', async () => {
    const renderer = await renderDock(liveLot(), { armedCeilingGbp: null });

    expect(findText(renderer, 'Your maximum bid')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('the bid count opens the bid ledger', async () => {
    const onOpenBidHistory = vi.fn();
    const renderer = await renderDock(liveLot({ bidCount: 3 }), { onOpenBidHistory });

    const entry = findByType(
      renderer,
      'Pressable',
      (p) => p.accessibilityLabel === '3 bids, View bid history',
    )[0];
    expect(entry).toBeTruthy();
    act(() => entry.props.onPress());
    expect(onOpenBidHistory).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });
});