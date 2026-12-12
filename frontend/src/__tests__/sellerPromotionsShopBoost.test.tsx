import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Mocks ────────────────────────────────────────────────────────────────────
// Same harness pattern as sellerAwaySurfaces.test.tsx: mock the theme context,
// native-adjacent boundaries, and the service layer so the panel renders its
// real state machine against scripted API responses.

vi.mock('../theme/ThemeContext', () => {
  const React = require('react');
  const mockColors = {
    background: '#ffffff',
    surface: '#f5f5f5',
    surfaceElevated: '#ffffff',
    surfaceAlt: '#f0f0f0',
    textPrimary: '#000000',
    textSecondary: '#666666',
    textMuted: '#999999',
    textInverse: '#ffffff',
    border: '#e0e0e0',
    borderSubtle: '#f0f0f0',
    brand: '#0066cc',
    success: '#00aa44',
    successText: '#00aa44',
    warning: '#ff9900',
    warningText: '#aa6600',
    danger: '#cc0000',
    dangerText: '#cc0000',
    input: '#f5f5f5',
    overlay: 'rgba(0,0,0,0.4)',
    scrimTextPrimary: 'rgba(0,0,0,0.08)',
  };
  const ctx = {
    themePreference: 'light' as const,
    resolvedTheme: 'light' as const,
    colors: mockColors,
    isDark: false,
    setThemePreference: () => {},
  };
  return {
    ThemeProvider: ({ children }: { children: React.ReactNode }) =>
      React.createElement('ThemeProvider', null, children),
    useAppTheme: () => ctx,
  };
});

// Scripted service layer — the real fetchJson/apiClient never runs.
const api = vi.hoisted(() => ({
  fetchSellerPromotions: vi.fn(),
  fetchPromotionStats: vi.fn(),
  fetchShopBoost: vi.fn(),
  enableShopBoost: vi.fn(),
  endShopBoost: vi.fn(),
  fetchSellerInventoryTotals: vi.fn(),
  showToast: vi.fn(),
}));

vi.mock('../services/promotionsApi', () => ({
  fetchSellerPromotions: api.fetchSellerPromotions,
  fetchPromotionStats: api.fetchPromotionStats,
  createListingPromotion: vi.fn(),
  pauseListingPromotion: vi.fn(),
  resumeListingPromotion: vi.fn(),
  endListingPromotion: vi.fn(),
  recordPromotionClick: vi.fn(),
  fetchShopBoost: api.fetchShopBoost,
  enableShopBoost: api.enableShopBoost,
  endShopBoost: api.endShopBoost,
  PROMOTION_MIN_DAILY_BUDGET_MINOR: 100,
  PROMOTION_MAX_DAILY_BUDGET_MINOR: 50_000,
  PROMOTION_DURATIONS_DAYS: [7, 14, 30],
}));

vi.mock('../services/sellerHubApi', () => ({
  fetchSellerInventoryTotals: api.fetchSellerInventoryTotals,
}));

vi.mock('../context/ToastContext', () => ({
  useToast: () => ({ show: api.showToast }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    currencySymbol: '£',
    formatFromFiat: (n: number) => `£${Number(n).toFixed(2)}`,
  }),
}));

vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({
    light: () => {},
    medium: () => {},
    heavy: () => {},
    success: () => {},
    error: () => {},
    selection: () => {},
    patterns: {},
  }),
}));

vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

// Flagship shell — render header + children flat; the composition chrome is
// not under test.
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipScreen: ({ children, header }: any) =>
      React.createElement(React.Fragment, null, header, children),
    FlagshipHeader: () => null,
    FlagshipState: () => null,
    FlagshipMetricLine: ({ label, value }: any) =>
      React.createElement('Text', null, `${label} ${value}`),
    SkeletonBlock: () => null,
    SkeletonCircle: () => null,
    SkeletonTextLine: () => null,
    SkeletonImage: () => null,
    useSkeletonShimmer: () => ({ shimmerStyle: {}, enabled: false }),
  };
});

// Pressables become plain host Pressable so tests can call onPress directly.
vi.mock('../components/AnimatedPressable', () => {
  const React = require('react');
  return {
    AnimatedPressable: React.forwardRef((props: any, ref: any) =>
      React.createElement('Pressable', { ref, ...props }),
    ),
  };
});

// Sheets render their children only while visible — enough to exercise the
// form/confirm states without the gesture/reanimated engine.
vi.mock('../components/BottomSheet', () => {
  const React = require('react');
  return {
    BottomSheet: ({ visible, children }: any) =>
      visible ? React.createElement(React.Fragment, null, children) : null,
  };
});

vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));

// FlashList renders the header + every row so text assertions see the list.
vi.mock('@shopify/flash-list', () => {
  const React = require('react');
  return {
    FlashList: ({ data, renderItem, ListHeaderComponent }: any) =>
      React.createElement(
        React.Fragment,
        null,
        ListHeaderComponent ?? null,
        (data ?? []).map((item: any, index: number) =>
          React.createElement(
            React.Fragment,
            { key: item.id ?? index },
            renderItem({ item, index }),
          ),
        ),
      ),
  };
});
import { SellerPromotionsPanel } from '../components/promotions/SellerPromotionsPanel';
import { ApiRequestError } from '../lib/apiClient';
import type { SellerPromotionsController } from '../hooks/inventory';
import type { SellerPromotion } from '../services/promotionsApi';

// ── Render helpers ───────────────────────────────────────────────────────────

function renderTree(el: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer: TestRenderer.ReactTestRenderer | null = null;
  act(() => {
    renderer = TestRenderer.create(el);
  });
  return renderer!;
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function findTextInstances(node: TestRenderer.ReactTestInstance | string | null): string[] {
  if (typeof node === 'string') return [node];
  if (!node) return [];
  const instances: string[] = [];
  const children = node.children;
  if (Array.isArray(children)) {
    for (const child of children) {
      if (typeof child === 'string') instances.push(child);
      else if (child && typeof child === 'object')
        instances.push(...findTextInstances(child as TestRenderer.ReactTestInstance));
    }
  }
  return instances;
}

function getAllText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return findTextInstances(renderer.root);
}

function hasText(renderer: TestRenderer.ReactTestRenderer, text: string): boolean {
  return getAllText(renderer).some((t) => t.includes(text));
}

/** Like hasText but matches across split JSX text-node children (e.g.
 *  `{n} live listings — up to £X/day total` is several string children of
 *  one Text). */
function hasJoinedText(renderer: TestRenderer.ReactTestRenderer, text: string): boolean {
  return getAllText(renderer).join('').includes(text);
}

/** Press the Pressable ancestor of the Text node whose content matches. */
async function pressText(
  renderer: TestRenderer.ReactTestRenderer,
  text: string,
): Promise<void> {
  const textNode = renderer.root.findAll(
    (n) => (n.type as unknown) === 'Text' && findTextInstances(n).join('') === text,
  )[0];
  expect(textNode, `expected a Text node containing "${text}"`).toBeTruthy();
  let cur: TestRenderer.ReactTestInstance | null = textNode;
  while (cur && !((cur.type as unknown) === 'Pressable' && typeof cur.props?.onPress === 'function')) {
    cur = cur.parent;
  }
  expect(cur, `expected "${text}" to sit inside a pressable`).toBeTruthy();
  await act(async () => {
    cur!.props.onPress();
  });
}

async function pressByLabel(
  renderer: TestRenderer.ReactTestRenderer,
  label: string,
): Promise<void> {
  const node = renderer.root.findAll(
    (n) =>
      n.props?.accessibilityLabel === label && typeof n.props?.onPress === 'function',
  )[0];
  expect(node, `expected a pressable labelled "${label}"`).toBeTruthy();
  await act(async () => {
    node.props.onPress();
  });
}

// ── Fixtures ─────────────────────────────────────────────────────────────────

const boostFixture = (over: Record<string, unknown> = {}) => ({
  id: 'sboost_1',
  status: 'active' as const,
  perListingDailyBudgetMinor: 200,
  perListingDailyBudgetGbp: 2,
  startedAt: '2026-01-01T00:00:00.000Z',
  endedAt: null,
  boostedListings: 2,
  pausedListings: 0,
  exhaustedListings: 0,
  dailyTotalMinor: 400,
  dailyTotalGbp: 4,
  chargedTodayMinor: 400,
  totalSpendMinor: 800,
  totalSpendGbp: 8,
  impressions: 1200,
  clicks: 34,
  ...over,
});

/** A Boost-shop enrolment row — endsAt is NULL by contract (runs while the
 *  boost is on); the row must say that, not render the epoch. */
const boostEnrolmentRow: SellerPromotion = {
  id: 'prm_boost_1',
  listingId: 'lst_1',
  status: 'active',
  dailyBudgetMinor: 200,
  dailyBudgetGbp: 2,
  spendDay: '2026-03-01',
  chargedTodayMinor: 200,
  pausedReason: null,
  startsAt: '2026-03-01T00:00:00.000Z',
  endsAt: null,
  createdAt: '2026-03-01T00:00:00.000Z',
  shopBoostId: 'sboost_1',
  listingTitle: 'Vintage jacket',
  listingImageUrl: null,
  totalSpendMinor: 200,
  totalSpendGbp: 2,
};

function makeController(
  promotions: SellerPromotion[] | null,
): SellerPromotionsController {
  return {
    promotions,
    isLoading: false,
    error: null,
    refresh: vi.fn(async () => promotions),
    runAction: vi.fn(),
    liveByListingId: new Map(),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchSellerPromotions.mockResolvedValue([]);
  api.fetchPromotionStats.mockRejectedValue(new Error('no stats'));
  api.fetchShopBoost.mockResolvedValue(null);
  api.fetchSellerInventoryTotals.mockResolvedValue({
    active: 3,
    drafts: 0,
    paused: 0,
    sold: 0,
    underReview: 0,
    scheduled: 0,
    offers: 0,
    listedValueGbp: 0,
  });
});

// ── Tests ────────────────────────────────────────────────────────────────────

describe('SellerPromotionsPanel — Boost shop section', () => {
  it('renders the honest off state when no boost is active', async () => {
    api.fetchShopBoost.mockResolvedValue(null);
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={makeController([])}
        onClose={() => {}}
      />,
    );
    await flush();
    expect(api.fetchShopBoost).toHaveBeenCalled();
    expect(hasText(renderer, 'Boost shop')).toBe(true);
    expect(
      hasText(renderer, 'Put every live listing into Sponsored placements'),
    ).toBe(true);
    expect(hasText(renderer, 'Turn on')).toBe(true);
  });

  it('renders enrolled count, per-listing fee and the truthful max daily cost when on', async () => {
    api.fetchShopBoost.mockResolvedValue(boostFixture());
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={makeController([boostEnrolmentRow])}
        onClose={() => {}}
      />,
    );
    await flush();
    expect(hasText(renderer, 'On')).toBe(true);
    // "2 listings boosted · £2.00/day each · up to £4.00/day" — web parity.
    expect(hasText(renderer, '2 listings boosted')).toBe(true);
    expect(hasText(renderer, 'up to £4.00/day')).toBe(true);
    expect(hasText(renderer, '£4.00 charged today')).toBe(true);
    expect(hasText(renderer, '£8.00 all time')).toBe(true);
    expect(hasText(renderer, '1,200 impressions')).toBe(true);
    expect(hasText(renderer, '34 taps')).toBe(true);
    expect(
      hasText(renderer, 'boosted automatically while this is on'),
    ).toBe(true);
  });

  it('discloses exhausted enrolments — balance ran out', async () => {
    api.fetchShopBoost.mockResolvedValue(
      boostFixture({ exhaustedListings: 1 }),
    );
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={makeController([boostEnrolmentRow])}
        onClose={() => {}}
      />,
    );
    await flush();
    expect(hasText(renderer, '1 stopped — balance ran out')).toBe(true);
  });

  it('never formats a null endsAt on a boost enrolment row', async () => {
    api.fetchShopBoost.mockResolvedValue(boostFixture());
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={makeController([boostEnrolmentRow])}
        onClose={() => {}}
      />,
    );
    await flush();
    expect(hasText(renderer, 'Runs while Boost shop is on')).toBe(true);
    // The epoch bug this guards against.
    expect(getAllText(renderer).some((t) => /Ends\s+1\s+Jan/i.test(t))).toBe(false);
  });

  it('enable sheet shows the honest per-listing × live-count estimate', async () => {
    api.fetchShopBoost.mockResolvedValue(null);
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={makeController([])}
        onClose={() => {}}
      />,
    );
    await flush();
    await pressText(renderer, 'Turn on');

    // Sheet is open — the budget field + explainer render.
    expect(hasText(renderer, 'Daily budget per listing')).toBe(true);

    const input = renderer.root.findAll(
      (n) => (n.type as unknown) === 'TextInput' && typeof n.props?.onChangeText === 'function',
    )[0];
    expect(input).toBeTruthy();
    await act(async () => {
      input.props.onChangeText('2');
    });
    await flush();
    // 3 live listings × £2.00 — the real ceiling, not a guess.
    expect(
      hasJoinedText(renderer, '3 live listings — up to £6.00/day total'),
    ).toBe(true);
  });

  it('posts the enable with the per-listing minor budget and refreshes the list', async () => {
    api.fetchShopBoost.mockResolvedValue(null);
    api.enableShopBoost.mockResolvedValue({
      ok: true,
      shopBoost: boostFixture(),
      enrolment: { enrolled: 3, chargedToday: 3, exhaustedToday: 0, unservableToday: 0 },
    });
    const controller = makeController([]);
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={controller}
        onClose={() => {}}
      />,
    );
    await flush();
    await pressText(renderer, 'Turn on');
    const input = renderer.root.findAll(
      (n) => (n.type as unknown) === 'TextInput' && typeof n.props?.onChangeText === 'function',
    )[0];
    await act(async () => {
      input.props.onChangeText('2');
    });
    await pressText(renderer, 'Turn on Boost shop');
    await flush();

    expect(api.enableShopBoost).toHaveBeenCalledWith({
      perListingDailyBudgetMinor: 200,
    });
    expect(api.showToast).toHaveBeenCalledWith(
      'Boost shop on — every live listing is sponsored',
      'success',
    );
    // Enrolment rows now exist — the host list must refetch.
    expect(controller.refresh).toHaveBeenCalled();
  });

  it('surfaces the backend 402 insufficient-balance copy verbatim', async () => {
    api.fetchShopBoost.mockResolvedValue(null);
    api.enableShopBoost.mockRejectedValue(
      new ApiRequestError('Request failed (402)', 402, {
        ok: false,
        code: 'INSUFFICIENT_BALANCE',
        error:
          'Your available balance cannot cover the daily promotion fee. The promotion was not activated.',
      }),
    );
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={makeController([])}
        onClose={() => {}}
        onOpenWallet={() => {}}
      />,
    );
    await flush();
    await pressText(renderer, 'Turn on');
    const input = renderer.root.findAll(
      (n) => (n.type as unknown) === 'TextInput' && typeof n.props?.onChangeText === 'function',
    )[0];
    await act(async () => {
      input.props.onChangeText('5');
    });
    await pressText(renderer, 'Turn on Boost shop');
    await flush();

    expect(
      hasText(renderer, 'Your available balance cannot cover the daily promotion fee'),
    ).toBe(true);
    // The wallet escape hatch rides the 402 path (same family grammar as
    // PromoteListingSheet).
    expect(hasText(renderer, 'Top up in Wallet')).toBe(true);
  });

  it('treats 409 already-active as reconciliation — refetch + toast, not an error', async () => {
    api.fetchShopBoost.mockResolvedValue(null);
    api.enableShopBoost.mockRejectedValue(
      new ApiRequestError('Request failed (409)', 409, {
        ok: false,
        code: 'SHOP_BOOST_ALREADY_ACTIVE',
        error: 'Boost shop is already on — end it to change the daily budget',
      }),
    );
    const controller = makeController([]);
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={controller}
        onClose={() => {}}
      />,
    );
    await flush();
    await pressText(renderer, 'Turn on');
    const input = renderer.root.findAll(
      (n) => (n.type as unknown) === 'TextInput' && typeof n.props?.onChangeText === 'function',
    )[0];
    await act(async () => {
      input.props.onChangeText('2');
    });
    await pressText(renderer, 'Turn on Boost shop');
    await flush();

    // Status refetched (initial load + reconcile read), server copy toasted
    // as info — never rendered as an inline error.
    expect(api.fetchShopBoost.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(api.showToast).toHaveBeenCalledWith(
      'Boost shop is already on — end it to change the daily budget',
      'info',
    );
    expect(controller.refresh).toHaveBeenCalled();
    expect(
      hasText(renderer, 'Boost shop is already on'),
    ).toBe(false); // toast only — not left as form error text in a closed sheet
  });

  it('end flow confirms, posts /end, and refreshes the list', async () => {
    api.fetchShopBoost.mockResolvedValue(boostFixture());
    api.endShopBoost.mockResolvedValue({
      ok: true,
      shopBoost: { id: 'sboost_1', status: 'ended', endedAt: '2026-03-02T00:00:00.000Z' },
      endedListings: 2,
    });
    const controller = makeController([boostEnrolmentRow]);
    const renderer = renderTree(
      <SellerPromotionsPanel
        visible
        controller={controller}
        onClose={() => {}}
      />,
    );
    await flush();

    await pressText(renderer, 'Turn off');
    // Confirm sheet is now open — honest consequence copy first.
    expect(hasText(renderer, 'Turn off Boost shop?')).toBe(true);
    expect(hasText(renderer, 'Sponsored placements')).toBe(true);

    await pressByLabel(renderer, 'Turn off');
    await flush();
    expect(api.endShopBoost).toHaveBeenCalled();
    expect(api.showToast).toHaveBeenCalledWith(
      'Boost shop off — boosted listings left Sponsored placements',
      'success',
    );
    expect(controller.refresh).toHaveBeenCalled();
  });
});
