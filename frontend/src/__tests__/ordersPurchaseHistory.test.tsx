import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Buyer purchase-history / orders list.
 *
 * Evidence: com.ebay.mobile 6.277.0.3 — `myebay_purchase_history_recycler_content`
 * (paddingBottom 80dp from ui_base_padding_10x, clipToPadding=false),
 * `myebay_purchase_history_section_header` (flat text actions: Find at the
 * start, Edit/Refine at the end) and `paym_uxcomp_order_card`.
 *
 * This file holds the screen to a small, checkable subset of that evidence:
 *   1. the 80pt content inset is applied through the named constant;
 *   2. every header action that renders has a real handler behind it. eBay's
 *      Find is the screen's search field, eBay's Refine is its real filter
 *      sheet, and Returns is a real destination — but eBay's Edit mode has no
 *      counterpart here, so no Edit control is invented;
 *   3. loading, empty, error and loaded states still render.
 */

const h = vi.hoisted(() => ({
  listUserOrders: vi.fn(),
  navigate: vi.fn(),
  goBack: vi.fn(),
  focusSearch: vi.fn(),
  isOffline: false,
}));

const COLORS = {
  background: '#101010',
  surface: '#181818',
  surfaceAlt: '#202020',
  surfaceElevated: '#242424',
  surfaceRaised: '#282828',
  brand: '#C9A227',
  brandPressed: '#A88A20',
  brandSubtle: '#332B10',
  brandBorder: '#C9A227',
  textPrimary: '#FFFFFF',
  textSecondary: '#C4C4C4',
  textMuted: '#A3A3A3',
  textInverse: '#111111',
  border: '#333333',
  borderSubtle: '#2A2A2A',
  borderInteractive: '#6E6E6E',
  focusRing: '#F4F0E8',
  danger: '#FF6B6B',
  dangerSubtle: '#331111',
  dangerText: '#FF8A8A',
  dangerBorder: '#FF6B6B',
  success: '#4ADE80',
  successSubtle: '#113311',
  successText: '#6EE7A0',
  successBorder: '#4ADE80',
  warning: '#FBBF24',
  warningSubtle: '#332B10',
  warningText: '#FCD34D',
  warningBorder: '#FBBF24',
  social: '#B57B8E',
  commerceTrust: '#5AA9E6',
  commerceTrustSubtle: '#102030',
  discovery: '#8B5CF6',
  discoverySubtle: '#201030',
  ratingStar: '#D49454',
  onDanger: '#FFFFFF',
  onSuccess: '#FFFFFF',
  onWarning: '#000000',
  coownUp: '#3DDC97',
  coownDown: '#FF6B6B',
  coownUpSubtle: '#0F3324',
  coownDownSubtle: '#331111',
  coownUpBorder: '#3DDC97',
  coownDownBorder: '#FF6B6B',
  tabBar: '#101010',
  header: '#101010',
  input: '#181818',
  inputText: '#FFFFFF',
  row: '#181818',
  rowPressed: '#202020',
  overlay: 'rgba(0,0,0,0.5)',
  shadow: '#000000',
  glassBg: 'transparent',
  glassBorder: 'transparent',
  scrimTextPrimary: '#FFFFFF',
  scrimTextSecondary: 'rgba(255,255,255,0.88)',
  scrimTextTertiary: 'rgba(255,255,255,0.6)',
  scrimWarning: '#FBBF24',
  scrimDanger: '#FF6B6B',
  scrimDeltaPositive: '#4ADE80',
  scrimDeltaNegative: '#FF6B6B',
  mediaOverlayText: '#FFFFFF',
  mediaOverlayTextMuted: '#CCCCCC',
  mediaOverlayScrim: '#000000',
  mediaOverlayShadow: '#000000',
  bronze: '#A67C52',
  antiqueGold: '#C9A227',
  bronzeSubtle: '#332B10',
  outfitBackgrounds: [],
};

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: COLORS, isDark: true }),
}));

vi.mock('../context/AccessibilityPreferencesContext', () => ({
  useAccessibilityPreferences: () => ({
    textSize: 'medium',
    textSizeScale: 1,
    reducedMotion: true,
    highContrast: false,
    isHydrated: true,
    setTextSize: vi.fn(),
    setReducedMotion: vi.fn(),
    setHighContrast: vi.fn(),
  }),
}));

vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: { currentUser: { id: string } }) => unknown) =>
    selector({ currentUser: { id: 'buyer-1' } }),
}));

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({
    isOffline: h.isOffline,
    isConnected: !h.isOffline,
    connectionType: 'wifi',
  }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (value: number) => `£${value.toFixed(2)}`,
  }),
}));

vi.mock('../services/commerceApi', () => ({
  listUserOrders: (...args: unknown[]) => h.listUserOrders(...args),
}));

vi.mock('@react-navigation/native', async () => {
  const ReactModule = await import('react');
  return {
    useNavigation: () => ({ navigate: h.navigate, goBack: h.goBack }),
    useRoute: () => ({ params: {} }),
    useFocusEffect: (effect: () => void | (() => void)) =>
      ReactModule.useEffect(effect, [effect]),
  };
});

// FlashList's real renderer cannot run in Node. This local surface renders the
// data the way the app asked for it *and* honours ListEmptyComponent, which the
// shared harness only models as `EmptyComponent`; the screen's loading / empty /
// error states live in ListEmptyComponent, so they must render here.
vi.mock('@shopify/flash-list', async () => {
  const ReactModule = await import('react');
  return {
    FlashList: ({
      data = [],
      renderItem,
      keyExtractor,
      ListHeaderComponent,
      ListFooterComponent,
      ListEmptyComponent,
      refreshControl,
      ...rest
    }: {
      data?: readonly unknown[];
      renderItem?: (info: { item: unknown; index: number }) => React.ReactNode;
      keyExtractor?: (item: unknown, index: number) => string;
      ListHeaderComponent?: React.ReactNode;
      ListFooterComponent?: React.ReactNode;
      ListEmptyComponent?: React.ReactNode | React.ComponentType;
      refreshControl?: React.ReactNode;
      [prop: string]: unknown;
    }) => {
      const header = typeof ListHeaderComponent === 'function'
        ? ReactModule.createElement(ListHeaderComponent as React.ComponentType, {})
        : ListHeaderComponent;
      const footer = typeof ListFooterComponent === 'function'
        ? ReactModule.createElement(ListFooterComponent as React.ComponentType, {})
        : ListFooterComponent;
      const emptySource = ListEmptyComponent;
      const empty = !data.length && emptySource
        ? typeof emptySource === 'function'
          ? ReactModule.createElement(emptySource as React.ComponentType, {})
          : emptySource
        : null;

      // `data` is kept on the rendered props: a guard that asks "what did the
      // list actually get handed?" cannot answer it from a tree alone.
      return ReactModule.createElement(
        'FlashList',
        { ...rest, data },
        header,
        empty,
        data.map((item, index) =>
          ReactModule.createElement(
            ReactModule.Fragment,
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem ? renderItem({ item, index }) : null,
          ),
        ),
        refreshControl,
        footer,
      );
    },
  };
});

vi.mock('../components/orders/OrdersFilterSheet', async () => {
  const ReactModule = await import('react');
  return {
    OrdersFilterSheet: (props: Record<string, unknown>) =>
      ReactModule.createElement('OrdersFilterSheet', props),
  };
});

// The card's media path loads expo-image / expo-video / expo-linear-gradient
// wrappers that reach React Native's Flow entry in Node. The row's media is not
// what this file is asserting, so the boundary is mocked, not the card.
vi.mock('../components/CachedImage', async () => {
  const ReactModule = await import('react');
  return {
    CachedImage: (props: Record<string, unknown>) =>
      ReactModule.createElement('CachedImage', props),
  };
});

vi.mock('../components/SkeletonLoader', async () => {
  const ReactModule = await import('react');
  return {
    SkeletonLoader: (props: Record<string, unknown>) =>
      ReactModule.createElement('SkeletonLoader', props),
  };
});

vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

// The harness TextInput exposes no imperative focus(). The screen's Find action
// focuses the search field it already renders, so the test doubles that one
// native capability and records the call.
vi.mock('react-native', async () => {
  const ReactModule = await import('react');
  const actual = await import('./reactNativeTestSurface');
  const FocusableTextInput = ReactModule.forwardRef(
    (props: Record<string, unknown>, ref: React.Ref<unknown>) => {
      ReactModule.useImperativeHandle(ref, () => ({
        focus: h.focusSearch,
        blur: () => {},
        isFocused: () => true,
      }));
      return ReactModule.createElement('TextInput', props);
    },
  );
  return {
    ...actual,
    TextInput: FocusableTextInput,
    default: { ...(actual.default as Record<string, unknown>), TextInput: FocusableTextInput },
  };
});
import '../i18n/i18n';
import MyOrdersScreen, {
  PURCHASE_HISTORY_LIST_BOTTOM_INSET,
} from '../screens/MyOrdersScreen';

// ── helpers ────────────────────────────────────────────────────────────────

function hostNodes(
  tree: TestRenderer.ReactTestRenderer,
  type: string,
) {
  return tree.root.findAll((node) => node.type === type);
}

function byTestId(tree: TestRenderer.ReactTestRenderer, testID: string) {
  return hostNodes(tree, 'View').find((node) => node.props.testID === testID)
    ?? tree.root.findAll(
      (node) => typeof node.type === 'string' && node.props.testID === testID,
    )[0];
}

function flattenStyle(style: unknown): Record<string, unknown> {
  if (!style || typeof style !== 'object') return {};
  if (Array.isArray(style)) {
    return Object.assign({}, ...style.map((entry) => flattenStyle(entry)));
  }
  return style as Record<string, unknown>;
}

function text(tree: TestRenderer.ReactTestRenderer): string {
  const flatten = (node: TestRenderer.ReactTestInstance | string): string =>
    typeof node === 'string' ? node : node.children.map(flatten).join('');
  return flatten(tree.root);
}

async function mount(): Promise<TestRenderer.ReactTestRenderer> {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<MyOrdersScreen />);
  });
  return tree;
}

const EMPTY_RESULT = { items: [], nextCursor: null, needsActionCount: 0 };

const ORDER = {
  id: 'order-9f2c1a7b',
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  listingId: 'listing-1',
  listingTitle: 'Vintage leather jacket',
  listingImageUrl: 'https://example.test/jacket.jpg',
  status: 'paid',
  subtotalGbp: 40,
  postageFeeGbp: 2.5,
  totalGbp: 42.5,
  trackingNumber: null,
  shippingProvider: null,
  shippedAt: null,
  deliveredAt: null,
  createdAt: '2026-10-20T10:00:00.000Z',
  buyerUsername: 'buyer-one',
  sellerUsername: 'ari-vintage',
  hasReview: false,
  hasOpenResolution: false,
  returnCase: null,
};

beforeEach(() => {
  h.listUserOrders.mockReset();
  h.listUserOrders.mockResolvedValue(EMPTY_RESULT);
  h.navigate.mockReset();
  h.goBack.mockReset();
  h.focusSearch.mockReset();
  h.isOffline = false;
});

// ── 1. content inset ───────────────────────────────────────────────────────

describe('purchase-history content inset', () => {
  it('names the decoded 80dp inset and applies it to the list content', async () => {
    const tree = await mount();
    // Named constant carries eBay's ui_base_padding_10x value, not a literal.
    expect(PURCHASE_HISTORY_LIST_BOTTOM_INSET).toBe(80);

    const list = hostNodes(tree, 'FlashList')[0];
    expect(list).toBeTruthy();
    const contentContainerStyle = flattenStyle(list.props.contentContainerStyle);
    expect(contentContainerStyle.paddingBottom).toBe(PURCHASE_HISTORY_LIST_BOTTOM_INSET);

    act(() => tree.unmount());
  });
});

// ── 2. header actions ──────────────────────────────────────────────────────

describe('purchase-history header action row', () => {
  it('renders one themed row of flat text actions, each with a real handler', async () => {
    const tree = await mount();
    const row = byTestId(tree, 'orders-header-actions');
    expect(row).toBeTruthy();
    const rowStyle = flattenStyle(row.props.style);
    expect(rowStyle.flexDirection).toBe('row');
    // eBay's header paints on listContainerOutsideBackground, which is this
    // app's page canvas.
    expect(rowStyle.backgroundColor).toBe(COLORS.background);

    const buttons = tree.root.findAll(
      (node) =>
        typeof node.type === 'string'
        && typeof node.props.testID === 'string'
        && node.props.testID.startsWith('orders-header-action-'),
    );
    // Find (start) + Returns / Filter (end). eBay's Refine is this screen's
    // real filter sheet, so expressing it does not fabricate state; eBay's Edit
    // has no counterpart (there is no selection mode), so it is absent.
    expect(buttons).toHaveLength(3);
    expect(buttons.map((button) => button.props.accessibilityLabel)).toEqual([
      'Find orders',
      'Your returns',
      expect.stringMatching(/^Filter orders/),
    ]);
    for (const button of buttons) {
      expect(button.props.accessibilityRole).toBe('button');
      expect(typeof button.props.onPress).toBe('function');
    }

    act(() => tree.unmount());
  });

  it('wires Find to the existing search field, Returns to MyReturns, Filter to the sheet', async () => {
    const tree = await mount();

    act(() => byTestId(tree, 'orders-header-action-find').props.onPress());
    expect(h.focusSearch).toHaveBeenCalledTimes(1);

    act(() => byTestId(tree, 'orders-header-action-returns').props.onPress());
    expect(h.navigate).toHaveBeenCalledWith('MyReturns');

    act(() => byTestId(tree, 'orders-header-action-filter').props.onPress());
    const sheet = hostNodes(tree, 'OrdersFilterSheet')[0];
    expect(sheet.props.visible).toBe(true);

    act(() => tree.unmount());
  });
});

// ── 3. list states ─────────────────────────────────────────────────────────

describe('purchase-history list states', () => {
  it('renders the loading skeleton while the first page is in flight', async () => {
    h.listUserOrders.mockReturnValue(new Promise(() => {}));
    const tree = await mount();

    expect(hostNodes(tree, 'SkeletonLoader').length).toBeGreaterThan(0);
    expect(text(tree)).not.toContain('No orders yet');

    act(() => tree.unmount());
  });

  it('renders the empty state when the page is empty', async () => {
    const tree = await mount();

    expect(text(tree)).toContain('No orders yet');
    expect(hostNodes(tree, 'SkeletonLoader')).toHaveLength(0);

    act(() => tree.unmount());
  });

  it('renders the error state and retries back to a rendered list', async () => {
    h.listUserOrders.mockRejectedValueOnce(new Error('network down'));
    const tree = await mount();

    expect(text(tree)).toContain('Orders could not be loaded');
    const retry = tree.root.findAll(
      (node) => node.props?.accessibilityLabel === 'Retry loading orders',
    )[0];
    expect(retry).toBeTruthy();

    h.listUserOrders.mockResolvedValueOnce(EMPTY_RESULT);
    await act(async () => {
      retry.props.onPress();
    });

    expect(h.listUserOrders).toHaveBeenCalledTimes(2);
    expect(text(tree)).toContain('No orders yet');

    act(() => tree.unmount());
  });

  it('renders loaded orders and keeps pull-to-refresh wired', async () => {
    h.listUserOrders.mockResolvedValue({
      items: [ORDER],
      nextCursor: null,
      needsActionCount: 0,
    });
    const tree = await mount();

    const flat = text(tree);
    expect(flat).toContain('Vintage leather jacket');
    expect(flat).toContain('£42.50');
    expect(flat).toContain('All orders loaded');

    const refresh = hostNodes(tree, 'RefreshControl')[0];
    expect(refresh).toBeTruthy();
    expect(typeof refresh.props.onRefresh).toBe('function');

    h.listUserOrders.mockResolvedValueOnce(EMPTY_RESULT);
    await act(async () => {
      await refresh.props.onRefresh();
    });
    expect(h.listUserOrders).toHaveBeenCalledTimes(2);

    act(() => tree.unmount());
  });

  it('the whole ledger is one scrolling list: no month carries its own disabled list', async () => {
    h.listUserOrders.mockResolvedValue({
      items: [
        ORDER,
        { ...ORDER, id: 'order-older', createdAt: '2025-04-02T10:00:00.000Z' },
      ],
      nextCursor: null,
      needsActionCount: 0,
    });
    const tree = await mount();

    const lists = hostNodes(tree, 'FlashList');
    // A `FlashList scrollEnabled={false}` nested per month was one list per band
    // that could not virtualize anything, and the outer list could only recycle a
    // whole month at a time. The screen owns the scroll once.
    expect(lists).toHaveLength(1);
    for (const node of lists) {
      expect(node.props.scrollEnabled).not.toBe(false);
    }

    // The data the list is handed is the reading order: a heading cell, then the
    // rows it names, then the next heading. The rows are the units the list
    // recycles, not the months.
    const data = lists[0].props.data as Array<{ kind: string; key: string }>;
    expect(data.map((entry) => entry.kind)).toEqual(['band', 'order', 'band', 'order']);
    expect(new Set(data.map((entry) => entry.key)).size).toBe(data.length);

    // Both orders are still on screen, under a heading each.
    const flat = text(tree);
    expect(flat).toContain('Vintage leather jacket');
    expect(flat.split('Vintage leather jacket').length - 1).toBe(2);
    expect(hostNodes(tree, 'View').filter((node) => node.props.accessibilityRole === 'header').length)
      .toBeGreaterThanOrEqual(2);

    act(() => tree.unmount());
  });

  it('a year filter does not remove the other years it could switch to', async () => {
    const yearOf = (iso: string) => Number(iso.slice(0, 4));
    h.listUserOrders.mockImplementation(async (_viewerId: string, params: Record<string, unknown> = {}) => {
      const items = [
        { ...ORDER, id: 'o-2026', createdAt: '2026-02-11T10:00:00.000Z' },
        { ...ORDER, id: 'o-2025', listingTitle: 'Suede field boot', createdAt: '2025-06-04T10:00:00.000Z' },
        { ...ORDER, id: 'o-2024', listingTitle: 'Waxed canvas carryall', createdAt: '2024-09-19T10:00:00.000Z' },
      ];
      return {
        items: params.year ? items.filter((item) => yearOf(item.createdAt) === params.year) : items,
        nextCursor: null,
        needsActionCount: 0,
      };
    });

    const tree = await mount();
    act(() => byTestId(tree, 'orders-header-action-filter').props.onPress());

    let sheet = hostNodes(tree, 'OrdersFilterSheet')[0];
    // Every year the ledger read is offered, including years the reader has not
    // bought in this calendar year.
    expect(sheet.props.availableYears).toEqual([2026, 2025, 2024]);

    // Apply 2024. The remaining years stay offered: a filter must not narrow
    // itself out of existence, and the way back is not only "all".
    await act(async () => { sheet.props.onApply({ classification: 'all', year: 2024 }); });
    sheet = hostNodes(tree, 'OrdersFilterSheet')[0];
    expect(text(tree)).toContain('Waxed canvas carryall');
    expect(text(tree)).not.toContain('Vintage leather jacket');
    expect(sheet.props.availableYears).toEqual([2026, 2025, 2024]);

    // A year the ledger never read is never offered, so no chip can resolve to an
    // empty list.
    expect(sheet.props.availableYears).not.toContain(2023);

    act(() => tree.unmount());
  });

  it('does not re-issue a ledger page that already failed while the reader scrolls', async () => {
    h.listUserOrders
      .mockResolvedValueOnce({ items: [ORDER], nextCursor: 'cur-2', needsActionCount: 0 })
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce({
        items: [{ ...ORDER, id: 'order-3d8a', listingTitle: 'Suede field boot' }],
        nextCursor: null,
        needsActionCount: 0,
      });

    const tree = await mount();
    const list = hostNodes(tree, 'FlashList')[0];
    await act(async () => {
      list.props.onEndReached();
    });

    // The page failed where the reader can see it, and the rows it could not
    // add did not take the loaded ones with it.
    expect(text(tree)).toContain('Vintage leather jacket');
    expect(text(tree)).toContain("Couldn't load more orders.");

    // Scrolling past a page that already failed is not a reason to ask for it
    // again: on a weak connection that is a request loop.
    const callsAfterFailure = h.listUserOrders.mock.calls.length;
    await act(async () => {
      list.props.onEndReached();
    });
    await act(async () => {
      list.props.onEndReached();
    });
    expect(h.listUserOrders).toHaveBeenCalledTimes(callsAfterFailure);

    // The footer's retry is the deliberate ask, and it re-reads the same cursor.
    const retries = hostNodes(tree, 'Pressable').filter(
      (node) => node.props.accessibilityLabel === 'Retry',
    );
    expect(retries).toHaveLength(1);
    await act(async () => {
      retries[0]!.props.onPress();
    });
    expect(h.listUserOrders).toHaveBeenLastCalledWith(
      expect.anything(),
      expect.objectContaining({ cursor: 'cur-2' }),
    );
    expect(text(tree)).toContain('Suede field boot');
    expect(text(tree)).toContain('All orders loaded');

    act(() => tree.unmount());
  });
});

describe('order quantity disclosure', () => {
  // eBay's order card carries a 12sp `order_card_quantity` line: a 3x order and a
  // 1x order are different purchases. The value comes from the order's frozen
  // quote snapshot through the list projection, never inferred on the client.
  it('states the units on a multi-unit order', async () => {
    h.listUserOrders.mockResolvedValue({
      items: [{ ...ORDER, quantity: 3 }],
      nextCursor: null,
      needsActionCount: 0,
    });
    const tree = await mount();

    expect(text(tree)).toContain('Quantity: 3');
    act(() => tree.unmount());
  });

  it('says nothing about quantity for a single unit or an older payload', async () => {
    h.listUserOrders.mockResolvedValue({
      items: [ORDER],
      nextCursor: null,
      needsActionCount: 0,
    });
    const single = await mount();
    expect(text(single)).not.toContain('Quantity:');
    act(() => single.unmount());

    h.listUserOrders.mockResolvedValue({
      items: [{ ...ORDER, quantity: 1 }],
      nextCursor: null,
      needsActionCount: 0,
    });
    const one = await mount();
    expect(text(one)).not.toContain('Quantity:');
    act(() => one.unmount());
  });
});
