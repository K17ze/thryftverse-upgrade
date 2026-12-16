import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CoOwnMarketControls, shouldStackMarketControls } from '../components/coown/CoOwnMarketControls';
import CoOwnHubScreen from '../screens/SyndicateHubScreen';

const mock = vi.hoisted(() => ({
  catalogue: vi.fn(), holdings: vi.fn(), watchlist: vi.fn(), show: vi.fn(), navigate: vi.fn(),
  state: { currentUser: { id: 'reader' }, coOwnWatchlist: [] as string[], coOwnWatchStatus: {}, toggleCoOwnWatch: vi.fn() },
  listings: [],
}));
vi.mock('react-native', async () => ({ ...(await import('./reactNativeTestSurface')), Keyboard: { dismiss: vi.fn() } }));
vi.mock('../services/marketApi', () => ({ listCoOwnAssetsPage: mock.catalogue, fetchCoOwnHoldings: mock.holdings, fetchCoOwnWatchlistPage: mock.watchlist }));
vi.mock('../services/coOwnPortfolio', () => ({ fetchCoOwnPortfolioProjection: async (userId: string) => {
  const result = await mock.holdings(userId);
  return Array.isArray(result) ? { positions: result, partial: false } : result;
} }));
vi.mock('../store/useStore', () => ({ useStore: (select: (state: typeof mock.state) => unknown) => select(mock.state) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: mock.listings }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mock.show }) }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value}` }) }));
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), selection: vi.fn() } }));
vi.mock('@react-navigation/native', () => {
  const navigation = { navigate: mock.navigate, canGoBack: () => false };
  const route = { params: undefined };
  return { useNavigation: () => navigation, useRoute: () => route,
    useFocusEffect: (effect: () => (() => void) | undefined) => React.useEffect(effect, [effect]) };
});
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children, header }: { children: React.ReactNode; header?: React.ReactNode }) => <>{header}{children}</>,
  FlagshipHeader: ({ rightAction }: { rightAction?: React.ReactNode }) => rightAction,
}));
vi.mock('../components/coown', async () => {
  const { Text } = await import('react-native');
  return { CoOwnSegmentTabs: (props: Record<string, unknown>) => React.createElement('MarketSegments', props), CoOwnHubSkeleton: () => null, CoOwnOfflineBanner: () => null,
    CoOwnMarketHighlightsCarousel: () => null,
    CoOwnCompactPositionCard: (props: Record<string, unknown>) => React.createElement('HubPosition', props, <Text>{String(props.title)}</Text>),
    CoOwnStateCanvas: ({ title, onAction, actionLabel }: { title: string; onAction?: () => void; actionLabel?: string }) =>
      React.createElement('MarketState', { onAction, actionLabel }, <Text>{title}</Text>),
    CoOwnInstrumentCard: (props: Record<string, unknown>) => React.createElement('HubInstrument', props, <Text>{String(props.title)}</Text>),
    // Stubs for the two components the hub mounts alongside the rows. These tests
    // assert portfolio data behaviour — which positions render, which counts are
    // truthful during a partial refresh — not these components' internals, so they
    // only need to exist and pass their numbers through where observable.
    CoOwnLedgerSummary: (props: Record<string, unknown>) => React.createElement('HubLedger', props),
    CoOwnSupportCTA: () => null,
    COOWN_POSITION_CARD_WIDTH: 200 };
});

const asset = (id: string, title: string, price = 10) => ({ id, title, listingId: id, issuerId: 'issuer',
  totalUnits: 100, availableUnits: 50, unitPriceGbp: price, unitPriceStable: price,
  holders: 3, isOpen: true, offeringStatus: 'offering', marketStatus: 'pre_market',
  settlementMode: 'ONEZE', createdAt: '2026-10-01T00:00:00Z' });
type Page = { items: ReturnType<typeof asset>[]; nextCursor: string | null };
function deferred() {
  let resolve!: (page: Page) => void;
  const promise = new Promise<Page>(done => { resolve = done; });
  return { promise, resolve };
}
const trees: TestRenderer.ReactTestRenderer[] = [];
async function mount() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<CoOwnHubScreen />); });
  trees.push(tree);
  return tree;
}
const controls = (tree: TestRenderer.ReactTestRenderer) => tree.root.findByType(CoOwnMarketControls);
const text = (tree: TestRenderer.ReactTestRenderer) => tree.root.findAll(node => String(node.type) === 'Text')
  .flatMap(node => node.children.filter(child => typeof child === 'string')).join(' ');
const button = (tree: TestRenderer.ReactTestRenderer, label: string) => tree.root.findAll(node =>
  typeof node.type === 'string' && node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  mock.state.currentUser = { id: 'reader' };
  mock.catalogue.mockReset().mockResolvedValue({ items: [asset('initial', 'Initial market')], nextCursor: null });
  mock.holdings.mockReset().mockResolvedValue([]);
  mock.watchlist.mockReset().mockResolvedValue({ items: [], nextCursor: null });
  mock.state.coOwnWatchlist = [];
});
afterEach(() => { act(() => { trees.splice(0).forEach(tree => tree.unmount()); }); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('Co-Own catalogue interactions', () => {
  it('stacks search and sort when measured width or text scale makes the inline row tight', async () => {
    const tree = await mount();
    const root = tree.root.findAll(node => String(node.type) === 'View' && typeof node.props.onLayout === 'function')[0];
    const flatten = (style: unknown): Record<string, unknown> => Array.isArray(style)
      ? style.reduce<Record<string, unknown>>((result, part) => Object.assign(result, flatten(part)), {})
      : (style && typeof style === 'object' ? style as Record<string, unknown> : {});

    act(() => root.props.onLayout({ nativeEvent: { layout: { width: 320, height: 60, x: 0, y: 0 } } }));
    expect(flatten(root.props.style).flexDirection).toBe('column');
    const sort = button(tree, 'Sort markets: Newest');
    expect(flatten(sort.props.style).minHeight).toBe(44);
    expect(text(tree)).toContain('Newest');

    expect(shouldStackMarketControls(375, 1)).toBe(false);
    expect(shouldStackMarketControls(375, 1.25)).toBe(true);
  });

  it('renders account positions outside the loaded catalogue using the reported valuation', async () => {
    mock.holdings.mockResolvedValue({ partial: false, positions: [{ assetId: 'owned-outside-page', title: 'Owned archival piece',
      unitsOwned: 3, totalUnits: 0, ownershipPct: 0, unitPriceGbp: 50, currentValueGbp: 137.25,
      avgEntryPriceGbp: 40, unrealizedPnlGbp: 17.25, imageUrl: null, mark: { source: 'last' } }] });
    const tree = await mount();
    const position = tree.root.findByType('HubPosition' as never);
    expect(position.props.title).toBe('Owned archival piece');
    expect(position.props.positionValueLabel).toBe('£137.25');
    expect(position.props.ownershipPct).toBeNull();
    act(() => position.props.onPress());
    expect(mock.navigate).toHaveBeenLastCalledWith('AssetDetail', { assetId: 'owned-outside-page' });
  });

  it('preserves unpriced positions and acknowledged rows during a partial portfolio refresh', async () => {
    mock.holdings.mockResolvedValue({ partial: false, positions: [{ assetId: 'unpriced', title: 'Unpriced owned piece',
      unitsOwned: 2, totalUnits: 0, unitPriceGbp: null, currentValueGbp: null, avgEntryPriceGbp: 40, unrealizedPnlGbp: null }] });
    const tree = await mount();
    expect(tree.root.findByType('HubPosition' as never).props.positionValueLabel).toBe('Valuation unavailable');
    mock.holdings.mockResolvedValue({ partial: true, positions: [] });
    const list = tree.root.find(node => typeof node.props.refreshControl?.props.onRefresh === 'function');
    await act(async () => list.props.refreshControl.props.onRefresh());
    expect(tree.root.findByType('HubPosition' as never).props.title).toBe('Unpriced owned piece');
    expect(button(tree, 'Retry loading positions')).toBeDefined();
    mock.holdings.mockResolvedValue({ partial: false, positions: [] });
    await act(async () => button(tree, 'Retry loading positions').props.onPress());
    expect(tree.root.findAllByType('HubPosition' as never)).toHaveLength(0);
  });

  it('does not show the previous account’s positions while the next account resolves', async () => {
    mock.holdings.mockResolvedValue({ partial: false, positions: [{ assetId: 'private', title: 'Reader owned piece',
      unitsOwned: 1, totalUnits: 0, unitPriceGbp: null, currentValueGbp: null, avgEntryPriceGbp: 40, unrealizedPnlGbp: null }] });
    const tree = await mount();
    mock.state.currentUser = { id: 'another-reader' };
    mock.holdings.mockReturnValue(new Promise(() => {}));
    await act(async () => tree.update(<CoOwnHubScreen />));
    expect(tree.root.findAllByType('HubPosition' as never)).toHaveLength(0);
  });
  it('uses the settled market price and GBP denomination from the shared asset payload', async () => {
    mock.catalogue.mockResolvedValue({ items: [{ ...asset('priced', 'Market quote', 100), lastTradePriceGbp: 125 }], nextCursor: null });
    const tree = await mount();
    const card = tree.root.findByType('HubInstrument' as never);
    expect(card.props.unitPriceLabel).toBe('£125.00');
  });

  it('supports the web high-to-low price option using server ordering', async () => {
    const tree = await mount();
    act(() => button(tree, 'Sort markets: Newest').props.onPress());
    act(() => button(tree, 'Reference price: high to low').props.onPress());
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'offerings', search: undefined, sort: 'price_desc' });
    expect(controls(tree).props.sort).toBe('price_desc');
  });
  it('exposes the same department destinations without a row of unexplained glyphs', async () => {
    const tree = await mount();
    act(() => button(tree, 'Co-Own menu').props.onPress());
    expect(button(tree, 'Co-Own menu').props.accessibilityState.expanded).toBe(true);
    for (const label of ['Orders', 'Income', 'Price alerts', 'Guide to Co-Own', 'Issue an asset']) {
      expect(button(tree, label)).toBeDefined();
    }
    for (const label of ['Pools', 'Market tape', 'Leaderboard']) expect(button(tree, label)).toBeUndefined();
    act(() => button(tree, 'Income').props.onPress());
    expect(mock.navigate).toHaveBeenLastCalledWith('DistributionHistory');
    expect(button(tree, 'Co-Own menu').props.accessibilityState.expanded).toBe(false);
  });
  it('keeps same-criteria results on refresh failure with an actionable stale-state notice', async () => {
    const tree = await mount();
    mock.catalogue.mockRejectedValueOnce(new Error('network unavailable'));
    const list = tree.root.find(node => typeof node.props.refreshControl?.props.onRefresh === 'function');
    await act(async () => list.props.refreshControl.props.onRefresh());
    expect(text(tree)).toContain('Initial market');
    expect(text(tree)).toContain("Couldn't refresh markets. Showing previous results.");
    // The toast belongs to the load channel only: a failed refresh over
    // retained results rides the inline band — no toast over markets the
    // reader can still see (useWalletData's error-channel split).
    expect(mock.show).not.toHaveBeenCalled();
    mock.catalogue.mockResolvedValue({ items: [asset('fresh', 'Refreshed market')], nextCursor: null });
    await act(async () => button(tree, 'Retry refreshing markets').props.onPress());
    expect(text(tree)).toContain('Refreshed market');
    expect(text(tree)).not.toContain("Couldn't refresh markets.");
  });

  it('toasts only when the first catalogue load fails, not on a later refresh', async () => {
    mock.catalogue.mockRejectedValueOnce(new Error('offline'));
    const tree = await mount();
    // Nothing ever loaded — the load channel keeps the toast and the canvas.
    expect(text(tree)).toContain("Couldn't load markets");
    expect(mock.show).toHaveBeenCalledWith('Failed to load marketplace', 'error');
  });

  it('retires old results on filter change and retries failed criteria without presenting an empty result', async () => {
    const tree = await mount();
    mock.catalogue.mockRejectedValueOnce(new Error('offline'));
    act(() => controls(tree).props.onQueryChange('watch'));
    expect(text(tree)).not.toContain('Initial market');
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(text(tree)).toContain("Couldn't load markets");
    expect(text(tree)).not.toContain('No matching markets');
    expect(controls(tree).props.query).toBe('watch');
    mock.catalogue.mockResolvedValue({ items: [asset('watch', 'Watch result')], nextCursor: null });
    await act(async () => tree.root.find(node => String(node.type) === 'MarketState').props.onAction());
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'offerings', search: 'watch', sort: 'newest' });
    expect(text(tree)).toContain('Watch result');
    expect(mock.holdings).toHaveBeenCalledTimes(1);
    expect(mock.watchlist).toHaveBeenCalledTimes(1);
  });

  it('requests the selected market lifecycle and rejects a late response from the old segment', async () => {
    const initial = deferred();
    mock.catalogue.mockReturnValueOnce(initial.promise);
    const tree = await mount();
    mock.catalogue.mockResolvedValue({ items: [{ ...asset('trading', 'Trading market'), availableUnits: 0,
      offeringStatus: 'allocated', marketStatus: 'trading' }], nextCursor: null });
    act(() => tree.root.find(node => String(node.type) === 'MarketSegments').props.onSelect('trading'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'trading', search: undefined, sort: 'newest' });
    await act(async () => initial.resolve({ items: [asset('old', 'Old offering')], nextCursor: null }));
    expect(text(tree)).toContain('Trading market');
    expect(text(tree)).not.toContain('Old offering');
    expect(tree.root.find(node => String(node.type) === 'MarketSegments').props.counts).toBeUndefined();
  });

  it('honors sorting before the initial response finishes', async () => {
    const initial = deferred();
    mock.catalogue.mockReturnValueOnce(initial.promise);
    const tree = await mount();
    act(() => controls(tree).props.onSortChange('price'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'offerings', search: undefined, sort: 'price_asc' });
    await act(async () => initial.resolve({ items: [asset('stale', 'Stale initial market')], nextCursor: null }));
    expect(text(tree)).not.toContain('Stale initial market');
    expect(mock.holdings).toHaveBeenCalledTimes(1);
    expect(mock.watchlist).toHaveBeenCalledTimes(1);
  });

  it('reloads the unfiltered catalogue when search is cleared before any response arrives', async () => {
    const initial = deferred(), searching = deferred(), cleared = deferred();
    mock.catalogue.mockReturnValueOnce(initial.promise)
      .mockReturnValueOnce(searching.promise).mockReturnValueOnce(cleared.promise);
    const tree = await mount();
    act(() => controls(tree).props.onQueryChange('watch'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    act(() => controls(tree).props.onQueryChange(''));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.catalogue).toHaveBeenCalledTimes(3);
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'offerings', search: undefined, sort: 'newest' });
    await act(async () => cleared.resolve({ items: [asset('all', 'All markets result')], nextCursor: null }));
    await act(async () => searching.resolve({ items: [asset('search', 'Obsolete search result')], nextCursor: null }));
    await act(async () => initial.resolve({ items: [asset('old', 'Obsolete initial result')], nextCursor: null }));
    expect(text(tree)).toContain('All markets result');
    expect(text(tree)).not.toContain('Obsolete');
  });

  it('keeps search reachable for empty results and fetches only the catalogue while typing', async () => {
    const tree = await mount();
    mock.catalogue.mockResolvedValue({ items: [], nextCursor: null });
    act(() => controls(tree).props.onQueryChange('no match'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'offerings', search: 'no match', sort: 'newest' });
    expect(mock.holdings).toHaveBeenCalledTimes(1);
    expect(mock.watchlist).toHaveBeenCalledTimes(1);
    expect(controls(tree).props.query).toBe('no match');
    expect(text(tree)).toContain('No matching markets');
    act(() => button(tree, 'Clear market search').props.onPress());
    expect(controls(tree).props.query).toBe('');
  });

  it('rejects an older query response even when it finishes last', async () => {
    const tree = await mount();
    const first = deferred(), second = deferred();
    mock.catalogue.mockImplementation(({ search }: { search?: string }) => search === 'bag' ? first.promise : second.promise);
    act(() => controls(tree).props.onQueryChange('bag'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    act(() => controls(tree).props.onQueryChange('watch'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    await act(async () => second.resolve({ items: [asset('new', 'Watch market')], nextCursor: null }));
    await act(async () => first.resolve({ items: [asset('old', 'Bag market')], nextCursor: null }));
    const rendered = text(tree);
    expect(rendered).toContain('Watch market');
    expect(rendered).not.toContain('Bag market');
  });

  it('retains server matches by issuer and category instead of filtering them out by title', async () => {
    const tree = await mount();
    mock.catalogue.mockResolvedValue({ items: [{ ...asset('seller-match', 'Vintage timepiece'),
      category: 'Watches', issuer: { username: 'archive_shop' } }], nextCursor: null });
    act(() => controls(tree).props.onQueryChange('archive_shop'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(text(tree)).toContain('Vintage timepiece');
    act(() => controls(tree).props.onQueryChange('watches'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(text(tree)).toContain('Vintage timepiece');
  });

  it('fetches and pages the watchlist endpoint when the watchlist segment is active', async () => {
    mock.state.coOwnWatchlist = ['w1', 'w2'];
    mock.watchlist.mockResolvedValue({ items: [asset('w1', 'Watched one')], nextCursor: 'watch-cursor-2' });
    const tree = await mount();
    act(() => tree.root.find(node => String(node.type) === 'MarketSegments').props.onSelect('watchlist'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.watchlist).toHaveBeenLastCalledWith({ limit: 50, search: undefined, sort: 'newest' });
    expect(text(tree)).toContain('Watched one');
    mock.watchlist.mockResolvedValue({ items: [asset('w2', 'Watched two')], nextCursor: null });
    const list = tree.root.find(node => String(node.type) === 'FlashList');
    await act(async () => list.props.onEndReached());
    // Paging in the watchlist segment hits the watchlist endpoint, not the
    // public catalogue — the cursor belongs to the watchlist page stream.
    expect(mock.watchlist).toHaveBeenLastCalledWith({ limit: 50, cursor: 'watch-cursor-2', search: undefined, sort: 'newest' });
    expect(text(tree)).toContain('Watched two');
    expect(mock.catalogue).not.toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'watch-cursor-2' }));
  });

  it('refetches the watchlist with live criteria while typing in the watchlist segment', async () => {
    mock.state.coOwnWatchlist = ['w1'];
    const tree = await mount();
    act(() => tree.root.find(node => String(node.type) === 'MarketSegments').props.onSelect('watchlist'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    mock.watchlist.mockClear();
    act(() => controls(tree).props.onQueryChange('rolex'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    // The watchlist is the displayed catalogue in this segment — a
    // catalogue-only criteria reload still refetches it, while personal
    // holdings stay untouched.
    expect(mock.watchlist).toHaveBeenLastCalledWith({ limit: 50, search: 'rolex', sort: 'newest' });
    expect(mock.holdings).toHaveBeenCalledTimes(1);
  });

  it('discards a watchlist page response that resolves after a criteria refresh', async () => {
    mock.state.coOwnWatchlist = ['w1', 'w2'];
    mock.watchlist.mockResolvedValue({ items: [asset('w1', 'Watched one')], nextCursor: 'watch-cursor-2' });
    const tree = await mount();
    act(() => tree.root.find(node => String(node.type) === 'MarketSegments').props.onSelect('watchlist'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    const pageTwo = deferred();
    mock.watchlist.mockReturnValueOnce(pageTwo.promise);
    const list = tree.root.find(node => String(node.type) === 'FlashList');
    await act(async () => list.props.onEndReached());
    expect(mock.watchlist).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'watch-cursor-2' }));
    act(() => controls(tree).props.onQueryChange('gmt'));
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    await act(async () => pageTwo.resolve({ items: [asset('w2', 'Stale page')], nextCursor: null }));
    expect(text(tree)).not.toContain('Stale page');
  });

  it('opens a single-choice sort sheet, commits selection and supports dismiss without changing it', async () => {
    const tree = await mount();
    act(() => button(tree, 'Sort markets: Newest').props.onPress());
    const choose = button(tree, 'Reference price: low to high');
    expect(choose.props.accessibilityRole).toBe('radio');
    expect(choose.props.accessibilityState.checked).toBe(false);
    act(() => choose.props.onPress());
    expect(controls(tree).props.sort).toBe('price');
    expect(text(tree)).toContain('Price ↑');
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(mock.catalogue).toHaveBeenLastCalledWith({ limit: 60, segment: 'offerings', search: undefined, sort: 'price_asc' });
    act(() => button(tree, 'Sort markets: Reference price: low to high').props.onPress());
    act(() => button(tree, 'Close sort options').props.onPress());
    expect(controls(tree).props.sort).toBe('price');
  });
});
