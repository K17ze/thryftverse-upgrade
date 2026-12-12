import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AuctionHomeScreen from '../screens/AuctionHomeScreen';

/**
 * Scroll ownership for the auction home.
 *
 * The defect was structural: a vertical results list (FlashList) was rendered
 * inside the screen's vertical ScrollView, and the curated scope grids were
 * eagerly mapped inside that same ScrollView. These tests assert the owning
 * list, not pixel output: with filters active the results list is the page's
 * only vertical scroll owner and carries the home chrome as its header; with
 * filters inactive the scope cards and the explore feed are rows of that one
 * list instead of a mapped subtree.
 */

const h = vi.hoisted(() => ({
  filters: {} as any,
  layout: {} as any,
  viewModel: {} as any,
  home: {} as any,
  browse: {} as any,
  search: {} as any,
  refresh: vi.fn(),
  valueLockup: (amount: number) => ({ primaryText: `${amount} 1ZE`, equivalentText: null as string | null }),
}));

vi.mock('@shopify/flash-list', async () => {
  const React = await import('react');
  /** FlashList v2 contract used by the app: header, data rows, empty slot and
   *  footer. The host renders exactly what FlashList is asked to mount; the
   *  test asserts what belongs to `data`, which is what virtualization acts on. */
  const FlashList = (props: any) => {
    const {
      data = [],
      renderItem,
      keyExtractor,
      ListHeaderComponent,
      ListEmptyComponent,
      ListFooterComponent,
    } = props;
    const header = typeof ListHeaderComponent === 'function'
      ? React.createElement(ListHeaderComponent)
      : ListHeaderComponent;
    const footer = typeof ListFooterComponent === 'function'
      ? React.createElement(ListFooterComponent)
      : ListFooterComponent;
    const empty = data.length === 0 && ListEmptyComponent
      ? (typeof ListEmptyComponent === 'function'
        ? React.createElement(ListEmptyComponent)
        : ListEmptyComponent)
      : null;
    return React.createElement(
      'FlashList',
      props,
      header,
      empty,
      data.map((item: any, index: number) => React.createElement(
        React.Fragment,
        { key: keyExtractor ? keyExtractor(item, index) : index },
        renderItem ? renderItem({ item, index }) : null,
      )),
      footer,
    );
  };
  return { FlashList };
});

vi.mock('../hooks/auctionhome', () => ({
  useAuctionHomeFilters: () => h.filters,
  useAuctionHomeLayout: () => h.layout,
  useAuctionHomeRefresh: () => h.refresh,
  useAuctionHomeViewModel: () => h.viewModel,
  useAuctionValueLockup: () => ({ formatValueLockup: h.valueLockup, currencySymbol: '£' }),
}));

vi.mock('../hooks/auction', () => ({
  useAuctionHomeData: () => h.home,
  useAuctionSearch: () => h.search,
  useAuctionBrowse: () => h.browse,
}));

vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});

vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));

vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), selection: vi.fn() } }));

vi.mock('../components/auction', async () => {
  const React = await import('react');
  const host = (name: string) => (props: Record<string, unknown>) => React.createElement(name, props);
  return {
    AuctionMarketHeader: host('AuctionMarketHeader'),
    AuctionSegmentRail: host('AuctionSegmentRail'),
    AuctionSkeletons: host('AuctionSkeletons'),
    AuctionAttentionStrip: host('AuctionAttentionStrip'),
    UpcomingRow: host('UpcomingRow'),
    ResultRow: host('ResultRow'),
    FilterSheet: () => null,
    SegmentContentTransition: ({ children }: { children: React.ReactNode }) =>
      React.createElement(React.Fragment, null, children),
  };
});

vi.mock('../components/auctionhome/AuctionGridItem', async () => {
  const React = await import('react');
  return {
    AuctionGridItem: (props: Record<string, unknown>) =>
      React.createElement('AuctionGridItem', props),
  };
});

vi.mock('../components/common/AppIcon', async () => {
  const React = await import('react');
  return {
    AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props),
  };
});

vi.mock('../components/EmptyState', async () => {
  const React = await import('react');
  return {
    EmptyState: (props: Record<string, unknown>) => React.createElement('EmptyState', props),
  };
});

const HOME_DATA = {
  attentionItem: null,
  attentionReason: null,
  activity: {
    activeCount: 0,
    needsAttentionCount: 0,
    leadingCount: 0,
    outbidCount: 0,
    watchingCount: 0,
    unresolvedWonCount: 0,
  },
  closingSoon: [],
  live: [],
  upcoming: [],
  categoryWorlds: [],
  recentlyClosed: [],
  sellerAuctions: [],
  watchlist: [],
  serverNow: null,
};

function makeItem(id: string) {
  return { id } as any;
}

function resetState() {
  h.layout = {
    width: 375,
    fullWidth: 343,
    gridCardWidth: 167.5,
    categoryCardWidth: 109.67,
    isSmallWidth: false,
    featuredWidth: 212.66,
    supportingColumnWidth: 122.34,
  };
  h.filters = {
    browseState: { scope: 'live', sort: 'recommended', categories: ['shoes'] },
    setBrowseState: vi.fn(),
    filterSheetVisible: false,
    setFilterSheetVisible: vi.fn(),
    draftBrowse: { scope: 'live', sort: 'recommended', categories: [] },
    setDraftBrowse: vi.fn(),
    openFilterSheet: vi.fn(),
    applyDraftFilters: vi.fn(),
    resetDraftFilters: vi.fn(),
    clearAllFilters: vi.fn(),
    setScope: vi.fn(),
    removeFilterChip: vi.fn(),
  };
  h.viewModel = {
    categoryOptions: [],
    categoryLabels: {},
    categoryCounts: {},
    filterResultCount: undefined,
    activeFilterChips: [],
    hasActiveMarket: true,
    hasAnyContent: true,
    dedupedWatchlist: [],
    scopeSegments: [{ key: 'live', label: 'Live' }],
    headerContext: undefined,
    compactHeaderContext: undefined,
    attentionProps: null,
    scopeItems: [],
    exploreFeedItems: [],
  };
  h.home = {
    homeData: HOME_DATA,
    loading: false,
    refreshing: false,
    setRefreshing: vi.fn(),
    error: null,
    facets: null,
    facetsLoading: false,
    browseRefreshTick: 0,
    setBrowseRefreshTick: vi.fn(),
    fetchHome: vi.fn(async () => {}),
    secondClock: 1_700_000_000_000,
    minuteClock: 1_700_000_000_000,
  };
  h.browse = {
    browseResult: { status: 'ready', items: [makeItem('browse-1'), makeItem('browse-2'), makeItem('browse-3')], cursor: null },
    isLoadingMoreBrowse: false,
    loadMoreBrowse: vi.fn(),
  };
  h.search = {
    searchOverlayVisible: false,
    setSearchOverlayVisible: vi.fn(),
    searchState: { status: 'idle' },
    setSearchState: vi.fn(),
    searchQuery: '',
    debouncedQuery: '',
    searchReqIdRef: { current: 0 },
    recentSearches: [],
    clearRecentSearches: vi.fn(),
    handleSearchChange: vi.fn(),
    handleClearSearch: vi.fn(),
    isLoadingMoreSearch: false,
    loadMoreSearch: vi.fn(),
  };
}

function flashLists(tree: TestRenderer.ReactTestRenderer) {
  return tree.root.findAll((node) => node.type === ('FlashList' as never));
}

function verticalScrollViews(tree: TestRenderer.ReactTestRenderer) {
  return tree.root.findAll(
    (node) => node.type === ('ScrollView' as never) && !node.props.horizontal,
  );
}

function list(tree: TestRenderer.ReactTestRenderer) {
  return flashLists(tree)[0];
}

async function renderScreen() {
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => { tree = TestRenderer.create(<AuctionHomeScreen />); });
  return tree;
}

describe('auction home scroll ownership', () => {
  beforeEach(resetState);

  it('keeps the browse results list as the only vertical scroll owner through every result outcome', async () => {
    const tree = await renderScreen();

    expect(flashLists(tree)).toHaveLength(1);
    expect(verticalScrollViews(tree)).toHaveLength(0);

    let activeList = list(tree);
    expect(activeList.findAllByType('AuctionMarketHeader' as never)).toHaveLength(1);
    expect(activeList.props.data).toHaveLength(3);
    expect(activeList.props.ListEmptyComponent).toBeUndefined();

    for (const browseResult of [
      { status: 'loading', items: [], cursor: null },
      { status: 'auth', items: [], cursor: null },
      { status: 'error', items: [], cursor: null },
      { status: 'empty', items: [], cursor: null },
      { status: 'ready', items: [makeItem('browse-1'), makeItem('browse-2'), makeItem('browse-3')], cursor: null },
    ]) {
      h.browse.browseResult = browseResult;
      await act(async () => { tree.update(<AuctionHomeScreen />); });

      expect(flashLists(tree)).toHaveLength(1);
      expect(verticalScrollViews(tree)).toHaveLength(0);

      activeList = list(tree);
      // The chrome stays inside the owning list in every outcome: a state
      // change must never swap the results list back under a ScrollView.
      expect(activeList.findAllByType('AuctionMarketHeader' as never)).toHaveLength(1);

      if (browseResult.status === 'ready') {
        expect(activeList.props.data).toHaveLength(3);
        expect(activeList.props.ListEmptyComponent).toBeUndefined();
      } else {
        expect(activeList.props.data).toHaveLength(0);
        expect(activeList.props.ListEmptyComponent).toBeTruthy();
        if (browseResult.status === 'loading') {
          expect(activeList.findAllByType('AuctionSkeletons' as never)).toHaveLength(1);
        } else {
          expect(activeList.findAllByType('EmptyState' as never)).toHaveLength(1);
        }
      }
    }

    await act(async () => tree.unmount());
  });

  it('virtualizes upcoming scope cards and the explore feed as rows of the one home list', async () => {
    h.filters.browseState = { scope: 'upcoming', sort: 'recommended', categories: [] };
    h.viewModel.scopeItems = Array.from({ length: 30 }, (_, index) => makeItem(`upcoming-${index}`));
    h.viewModel.exploreFeedItems = Array.from({ length: 5 }, (_, index) => makeItem(`explore-${index}`));
    h.browse.browseResult = { status: 'idle', items: [], cursor: null };

    const tree = await renderScreen();
    const activeList = list(tree);

    expect(flashLists(tree)).toHaveLength(1);
    expect(verticalScrollViews(tree)).toHaveLength(0);
    expect(activeList.findAllByType('AuctionMarketHeader' as never)).toHaveLength(1);

    // 30 scope rows, one "More to explore" heading, then three two-card rows.
    expect(activeList.props.data).toHaveLength(34);
    expect(activeList.props.data[0].kind).toBe('upcoming');
    expect(activeList.props.data[29].kind).toBe('upcoming');
    expect(activeList.props.data[30].kind).toBe('explore-heading');

    const exploreGridRows = activeList.props.data.filter((row: any) => row.kind === 'grid');
    expect(exploreGridRows).toHaveLength(3);
    expect(exploreGridRows.map((row: any) => row.items.length)).toEqual([2, 2, 1]);
    expect(exploreGridRows[0].cardWidth).toBe(h.layout.gridCardWidth);

    // The scope cards are rendered by the owning list's data, not mapped into
    // its header: every row is a data row and carries a stable key.
    expect(activeList.findAllByType('UpcomingRow' as never)).toHaveLength(30);
    expect(activeList.findAllByType('AuctionGridItem' as never)).toHaveLength(5);

    await act(async () => tree.unmount());
  });

  it('virtualizes the watching grid as two-card rows of the one home list', async () => {
    h.filters.browseState = { scope: 'watching', sort: 'recommended', categories: [] };
    h.viewModel.scopeItems = Array.from({ length: 5 }, (_, index) => makeItem(`watch-${index}`));
    h.browse.browseResult = { status: 'idle', items: [], cursor: null };

    const tree = await renderScreen();
    const activeList = list(tree);
    const rows = activeList.props.data;

    expect(flashLists(tree)).toHaveLength(1);
    expect(verticalScrollViews(tree)).toHaveLength(0);

    expect(rows).toHaveLength(3);
    expect(rows.map((row: any) => row.kind)).toEqual(['grid', 'grid', 'grid']);
    expect(rows.map((row: any) => row.items.length)).toEqual([2, 2, 1]);
    expect(rows[0].items.map((item: any) => item.id)).toEqual(['watch-0', 'watch-1']);
    expect(rows.every((row: any) => row.cardWidth === h.layout.gridCardWidth)).toBe(true);

    await act(async () => tree.unmount());
  });
});
