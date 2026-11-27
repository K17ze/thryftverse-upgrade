import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * My Bids is a paged surface over two different windows — the bid ledger and
 * the watchlist — and until now both of them reported a failed *page* the same
 * way as a failed *list*: into a `ListEmptyComponent` that only mounts when the
 * list is empty. With rows already on screen that made a dropped page silent.
 * The screen stopped looking like a list that had failed and started looking
 * like a list that had finished.
 *
 * This file holds the screen to the same window contract the rest of the app
 * now uses:
 *   1. a failed page keeps the rows it did not touch on screen and says so,
 *      with a retry that re-issues the same cursor;
 *   2. scrolling to the end must not keep re-firing the page that failed;
 *   3. `nextCursor === null` is the server's own end, so the end row may say
 *      it — and names which tab it ran out of;
 *   4. switching tabs opens a new window: the previous tab's cursor cannot page
 *      it and its rows cannot stand in for the new tab's rows.
 */

const h = vi.hoisted(() => ({
  getMyAuctionBids: vi.fn(),
  getWatchlist: vi.fn(),
  listAuctions: vi.fn(),
  navigate: vi.fn(),
  goBack: vi.fn(),
  nowMs: Date.parse('2026-01-01T00:00:00.000Z'),
  resync: vi.fn(),
  markResyncFailed: vi.fn(),
  clearResyncFailed: vi.fn(),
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

vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false, isConnected: true, connectionType: 'wifi' }),
}));

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value.toFixed(2)}` }),
}));

// The clock supplies the "4h left" column only. Its resync lifecycle is what
// triggers an extra board probe, and none of this file is about time labels.
// The real hook returns useCallback-stable handles. Returning fresh ones per
// render would re-create the screen's fetch callback and re-fire its window
// effect forever, which is a bug in this double and not in the screen.
vi.mock('../hooks/useServerClock', () => ({
  useBucketedServerClock: () => ({
    minuteClock: h.nowMs,
    secondClock: h.nowMs,
    serverNowMs: h.nowMs,
    offsetMs: 0,
    resync: h.resync,
    needsResync: false,
    resyncFailed: false,
    markResyncFailed: h.markResyncFailed,
    clearResyncFailed: h.clearResyncFailed,
  }),
}));

vi.mock('../services/marketApi', () => ({
  getMyAuctionBids: (...args: unknown[]) => h.getMyAuctionBids(...args),
  getWatchlist: (...args: unknown[]) => h.getWatchlist(...args),
  listAuctions: (...args: unknown[]) => h.listAuctions(...args),
  addToWatchlist: vi.fn(),
  removeFromWatchlist: vi.fn(),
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

// The shared FlashList harness models `EmptyComponent`, not `ListEmptyComponent`,
// and this screen's loading / empty / error states live in ListEmptyComponent.
// The end-of-window row lives in ListFooterComponent, so both must render here.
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
      const asNode = (component: React.ReactNode | React.ComponentType | undefined) =>
        typeof component === 'function'
          ? ReactModule.createElement(component as React.ComponentType, {})
          : component ?? null;
      return ReactModule.createElement(
        'FlashList',
        rest,
        asNode(ListHeaderComponent),
        data.length === 0 ? asNode(ListEmptyComponent) : null,
        data.map((item, index) =>
          ReactModule.createElement(
            ReactModule.Fragment,
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem ? renderItem({ item, index }) : null,
          ),
        ),
        refreshControl,
        asNode(ListFooterComponent),
      );
    },
  };
});

vi.mock('../components/trade', async () => {
  const ReactModule = await import('react');
  return { TradeHeader: () => ReactModule.createElement('TradeHeader') };
});

vi.mock('../components/AppRefreshControl', async () => {
  const ReactModule = await import('react');
  return { AppRefreshControl: () => ReactModule.createElement('AppRefreshControl') };
});

vi.mock('react-native-safe-area-context', async () => {
  const ReactModule = await import('react');
  return {
    SafeAreaView: ({ children }: { children?: React.ReactNode }) =>
      ReactModule.createElement('SafeAreaView', null, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

// The skeleton's shimmer drives Reanimated repeats the shared harness does not
// model. No assertion here is about skeleton geometry — only that a page in
// flight does not blank the rows already on screen.
vi.mock('../components/SkeletonLoader', async () => {
  const ReactModule = await import('react');
  return {
    SkeletonLoader: (props: Record<string, unknown>) =>
      ReactModule.createElement('SkeletonLoader', props),
  };
});

import MyBidsScreen from '../screens/MyBidsScreen';

type BidRow = {
  id: number;
  auctionId: string;
  amountGbp: number;
  createdAt: string;
  bidState: 'leading' | 'outbid' | 'won' | 'lost';
  auction: {
    id: string;
    title: string;
    imageUrl: string | null;
    currentBidGbp: number;
    bidCount: number;
    endsAt: string;
    lifecycle: string;
    terminalReason: string | null;
    sellerUsername: string;
  };
};

function bidRow(id: number, auctionId: string): BidRow {
  return {
    id,
    auctionId,
    amountGbp: 120,
    createdAt: `2026-01-0${id}T00:00:00.000Z`,
    bidState: 'leading',
    auction: {
      id: auctionId,
      title: `Lot ${auctionId}`,
      imageUrl: null,
      currentBidGbp: 120,
      bidCount: 3,
      endsAt: '2026-02-01T00:00:00.000Z',
      lifecycle: 'live',
      terminalReason: null,
      sellerUsername: 'seller',
    },
  };
}

function watchRow(auctionId: string) {
  return {
    id: auctionId,
    title: `Watched ${auctionId}`,
    imageUrl: null,
    currentBidGbp: 80,
    bidCount: 1,
    startsAt: '2026-01-01T00:00:00.000Z',
    endsAt: '2026-02-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    lifecycle: 'live',
    terminalReason: null,
    seller: { id: 'seller-1', username: 'seller', displayName: null, avatar: null },
  };
}

async function openMyBids() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(MyBidsScreen));
  });
  await settle();
  return renderer;
}

// fetchItems answers through a .then/.finally chain, so a state update lands
// more than one microtask after the response.
async function settle() {
  for (let index = 0; index < 8; index += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

const jsonText = (node: unknown): string[] => {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(jsonText);
  if (typeof node === 'object' && node !== null) {
    const children = (node as { children?: unknown }).children;
    return children === undefined ? [] : jsonText(children);
  }
  return [];
};

const screenText = (renderer: TestRenderer.ReactTestRenderer) =>
  jsonText(renderer.toJSON()).join('\n');

const findByA11yLabel = (root: TestRenderer.ReactTestInstance, label: string) =>
  root.findAll((node) => typeof node.type === 'string' && node.props?.accessibilityLabel === label);

const bidRows = (renderer: TestRenderer.ReactTestRenderer) =>
  screenText(renderer).match(/Lot auc-\d+/g) ?? [];

const endReachedOf = (renderer: TestRenderer.ReactTestRenderer) => {
  const [list] = renderer.root.findAll(
    (node) => typeof node.type === 'string' && typeof node.props?.onEndReached === 'function',
  );
  return () => act(() => { list.props.onEndReached(); });
};

beforeEach(() => {
  vi.clearAllMocks();
  h.listAuctions.mockResolvedValue({ items: [], nextCursor: null, serverNow: '2026-01-01T00:00:00.000Z' });
  h.getWatchlist.mockResolvedValue({ items: [], nextCursor: null });
});

describe('MyBidsScreen — the bid window', () => {
  it('keeps the bids already on screen when the next page fails, and says so', async () => {
    h.getMyAuctionBids
      .mockResolvedValueOnce({ items: [bidRow(1, 'auc-1')], nextCursor: 'CURSOR_2' })
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ items: [bidRow(2, 'auc-2')], nextCursor: null });

    const renderer = await openMyBids();
    expect(bidRows(renderer)).toEqual(['Lot auc-1']);

    const scrollToEnd = endReachedOf(renderer);
    scrollToEnd();
    await settle();

    // A dropped page must not read as the end of the list, and must not blank
    // the window: the row is the screen's own, and it offers the way back.
    expect(screenText(renderer)).toContain("Couldn't load more.");
    expect(screenText(renderer)).not.toContain("Couldn't load bids");
    expect(bidRows(renderer)).toEqual(['Lot auc-1']);

    const retry = findByA11yLabel(renderer.root, 'Try again');
    expect(retry).toHaveLength(1);
    act(() => { retry[0].props.onPress(); });
    await settle();

    // The retry re-issues the cursor the window stopped at — it does not
    // restart from the top and it does not skip a page.
    expect(h.getMyAuctionBids).toHaveBeenLastCalledWith('active', 'CURSOR_2');
    expect(bidRows(renderer)).toEqual(['Lot auc-1', 'Lot auc-2']);

    act(() => renderer.unmount());
  });

  it('does not keep re-firing a page that already failed while the user scrolls', async () => {
    h.getMyAuctionBids
      .mockResolvedValueOnce({ items: [bidRow(1, 'auc-1')], nextCursor: 'CURSOR_2' })
      .mockRejectedValueOnce(new Error('network'));

    const renderer = await openMyBids();
    const scrollToEnd = endReachedOf(renderer);

    scrollToEnd();
    await settle();
    expect(h.getMyAuctionBids).toHaveBeenCalledTimes(2);

    // One failed page is one failure. Repeated scrolling must not turn it into
    // a request loop behind a list the user is already reading.
    scrollToEnd();
    scrollToEnd();
    await settle();
    expect(h.getMyAuctionBids).toHaveBeenCalledTimes(2);

    act(() => renderer.unmount());
  });

  it('says where the window ended, in the words of the tab it ran out of', async () => {
    h.getMyAuctionBids.mockResolvedValue({ items: [bidRow(1, 'auc-1')], nextCursor: null });
    h.getWatchlist.mockResolvedValue({ items: [watchRow('watch-9')], nextCursor: null });

    const renderer = await openMyBids();
    expect(screenText(renderer)).toContain("That's every auction you're in right now");
    expect(screenText(renderer)).not.toContain('Loading more bids');

    // The same primitive on the Watching tab must name watched auctions, not
    // bids — the end claim belongs to the window it is describing.
    const watching = findByA11yLabel(renderer.root, 'Show watched auctions')[0];
    act(() => { watching.props.onPress(); });
    await settle();

    expect(h.getWatchlist).toHaveBeenCalled();
    expect(screenText(renderer)).toContain("That's everything you're watching");
    expect(screenText(renderer)).not.toContain("That's every auction you're in right now");

    act(() => renderer.unmount());
  });

  it('opens a new window on tab switch: no borrowed rows, no borrowed cursor', async () => {
    let openWonPage: (page: unknown) => void = () => {};
    h.getMyAuctionBids
      .mockResolvedValueOnce({ items: [bidRow(1, 'auc-1')], nextCursor: 'CURSOR_2' })
      .mockImplementationOnce(
        () => new Promise((resolve) => { openWonPage = resolve; }),
      );
    h.getWatchlist.mockResolvedValue({ items: [], nextCursor: null });

    const renderer = await openMyBids();
    expect(bidRows(renderer)).toEqual(['Lot auc-1']);

    const won = findByA11yLabel(renderer.root, 'Show won auctions')[0];
    act(() => { won.props.onPress(); });
    await settle();

    // Only the new tab's first page has been asked for, and the old tab's
    // cursor was never allowed to page it.
    expect(h.getMyAuctionBids).toHaveBeenCalledTimes(2);
    expect(h.getMyAuctionBids).toHaveBeenLastCalledWith('won', undefined);

    // While that page is in flight the previous tab's rows are already gone.
    // A tab showing another tab's activity is its own kind of lie, and an old
    // cursor paging a new filter is worse: it skips rows silently.
    expect(bidRows(renderer)).toEqual([]);

    await act(async () => {
      openWonPage({ items: [bidRow(3, 'auc-3')], nextCursor: null });
    });
    await settle();
    expect(bidRows(renderer)).toEqual(['Lot auc-3']);

    // The new window has its own end, taken from its own response.
    const scrollToEnd = endReachedOf(renderer);
    scrollToEnd();
    await settle();
    expect(h.getMyAuctionBids).toHaveBeenCalledTimes(2);

    act(() => renderer.unmount());
  });
});
