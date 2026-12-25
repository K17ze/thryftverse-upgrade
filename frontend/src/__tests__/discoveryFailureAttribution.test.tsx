/**
 * Regression tests for PKG-07 — FRESH-03 (failed-page retry on a populated
 * result list), FRESH-08 (editorial hero is a real navigation target or
 * honestly non-interactive), FRESH-10 (per-module failure attribution), and
 * S20-05 (recommendation controls surface persistence state; hides do not
 * filter explicit search results).
 *
 * The screen tests exercise the production UnifiedDiscoveryScreen with the
 * discovery hooks barrel and child views mocked at the module boundary, so
 * the assertions run against real screen logic (hiddenListingIds filtering,
 * the feedback-notice state machine, undo window). On the pre-fix code the
 * hidden item was filtered out of search results too, the notice strip did
 * not exist, and there was no retry for a failed persistence write.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { DiscoveryFeedUnit } from '../contracts/discoveryFeedUnit';
import type { DiscoveryListingSummary } from '../contracts/DiscoveryListingSummary';
import type { FeedControlResult } from '../services/recommendationFeedbackApi';

// ── Shared mutable harness (hoisted so mock factories can close over it) ──
const h = vi.hoisted(() => {
  const colors = new Proxy({}, { get: () => '#000000' });
  const allChip = {
    id: 'all',
    label: 'All',
    filterKey: 'all',
    kind: 'all' as const,
    score: 100,
    isPersonalized: false,
  };
  return {
    colors,
    allChip,
    feedViewProps: { current: null as any },
    searchViewProps: { current: null as any },
    searchHeaderProps: { current: null as any },
    gridProps: { current: null as any },
    markItemNotInterested: vi.fn(
      async (..._args: unknown[]): Promise<FeedControlResult> => ({ persisted: true })),
    showFewerLikeThis: vi.fn(
      async (..._args: unknown[]): Promise<FeedControlResult> => ({ persisted: true })),
    undoItemNotInterested: vi.fn(
      async (..._args: unknown[]): Promise<FeedControlResult> => ({ persisted: true })),
    forYouRefresh: vi.fn(async (..._args: unknown[]) => {}),
    dismissListing: vi.fn((..._args: unknown[]) => {}),
    storeState: {
      currentUser: { id: 'u1' } as { id: string } | null,
      isSavedProduct: () => false,
      savedSearches: [] as unknown[],
      addSavedSearch: vi.fn(),
      browseContextKey: 'discovery',
      browseFiltersByContext: {},
      browseFilters: {
        brands: [] as string[],
        sizes: [] as string[],
        condition: 'Any',
        priceMin: null as number | null,
        priceMax: null as number | null,
        sort: 'Recommended',
      },
      updateBrowseFilters: vi.fn(),
      activateBrowseContext: vi.fn(),
    },
    content: {
      looks: [] as unknown[],
      posters: [] as unknown[],
      moodboards: [] as unknown[],
      collections: [] as unknown[],
      editorials: [] as unknown[],
      isDiscoveryLoading: false,
      discoveryFailed: false,
      staleModules: [] as string[],
      loadDiscoveryContent: vi.fn(async () => {}),
    },
    categories: {
      activeCategory: 'All',
      activeSignalChip: allChip,
      categoryPills: [allChip],
      handleCategoryChange: vi.fn(),
    },
    feed: {
      forYouFeed: {
        items: [] as unknown[],
        listings: [] as unknown[],
        requestId: undefined as string | undefined,
        policyVersion: undefined as string | undefined,
        isLoading: false,
        dismissListing: (...args: unknown[]) => h.dismissListing(...args),
        refresh: (...args: unknown[]) => h.forYouRefresh(...args),
      },
      refreshListings: vi.fn(async () => {}),
      feedUnits: [] as unknown[],
      hasAnyContent: true,
      showLoadingSkeleton: false,
      showError: false,
      showEmpty: false,
      showFilteredEmpty: false,
      lastError: null as string | null,
      isSyncing: false,
      feedHasMore: false,
      feedIsLoadingMore: false,
      loadMore: undefined as unknown,
    },
    search: {
      query: '',
      committedQuery: '',
      setQuery: vi.fn(),
      setIsSearchFocused: vi.fn(),
      isSearchingMode: false,
      searchScope: 'items' as 'items' | 'people',
      setSearchScope: vi.fn(),
      searchResults: [] as unknown[],
      isSearching: false,
      searchError: null as string | null,
      retrySearch: vi.fn(),
      searchPageError: null as string | null,
      retrySearchPage: vi.fn(),
      searchUsedFallback: false,
      searchHasMore: false,
      isSearchingMore: false,
      loadMoreSearch: vi.fn(),
      peopleResults: [] as unknown[],
      isSearchingPeople: false,
      peopleError: null as string | null,
      retryPeopleSearch: vi.fn(),
      activeSearchFilterCount: 0,
      clearSearchFilters: vi.fn(),
      handleSubmitSearch: vi.fn(),
    },
    typeahead: {
      recentSearches: [] as string[],
      trendingSearches: [] as string[],
      suggestions: [] as unknown[],
      clearRecent: vi.fn(),
    },
  };
});

// ── react-native — string-component mock (same convention as
//  coownDistributionDepth.test.tsx) so the real views render host nodes. ──
vi.mock('react-native', async () => {
  const React = await import('react');
  const createMock = (name: string) =>
    React.forwardRef((props: any, ref: any) =>
      React.createElement(name, { ref, ...props }));
  return {
    View: createMock('View'),
    Text: createMock('Text'),
    Pressable: createMock('Pressable'),
    ScrollView: createMock('ScrollView'),
    RefreshControl: createMock('RefreshControl'),
    Modal: createMock('Modal'),
    ActivityIndicator: createMock('ActivityIndicator'),
    TextInput: createMock('TextInput'),
    KeyboardAvoidingView: createMock('KeyboardAvoidingView'),
    StyleSheet: {
      create: (s: any) => s,
      hairlineWidth: 0.5,
      absoluteFill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    },
    Platform: { OS: 'ios', select: (o: any) => o.ios },
    Dimensions: { get: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }) },
    useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
    Appearance: { getColorScheme: () => 'light', addChangeListener: () => ({ remove: () => {} }) },
    I18nManager: { isRTL: false },
    // The feed now reads the OS reduce-motion preference (the segment-switch
    // content transition collapses through useMotionConfig), so the local
    // surface must carry AccessibilityInfo like the global one does.
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
      addEventListener: () => ({ remove: () => {} }),
    },
  };
});

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: h.colors, isDark: false }),
}));

vi.mock('expo-linear-gradient', async () => {
  const React = await import('react');
  return { LinearGradient: (props: any) => React.createElement('LinearGradient', props) };
});

vi.mock('../components/CachedImage', async () => {
  const React = await import('react');
  return { CachedImage: (props: any) => React.createElement('CachedImage', props) };
});

vi.mock('../components/OfflineBanner', async () => {
  const React = await import('react');
  return { OfflineBanner: (props: any) => React.createElement('OfflineBanner', props) };
});

vi.mock('../components/skeletons/MasonrySkeleton', async () => {
  const React = await import('react');
  return { MasonrySkeleton: (props: any) => React.createElement('Skeleton', props) };
});

vi.mock('../components/flagship', async () => {
  const React = await import('react');
  return {
    FlagshipState: (props: any) => React.createElement('FlagshipState', props),
    FlagshipScreen: ({ header, children }: any) =>
      React.createElement(React.Fragment, null, header, children),
  };
});

vi.mock('../components/discover/PinterestMasonryGrid', async () => {
  const React = await import('react');
  const { DiscoveryCollectionRailCard } = await import(
    '../components/discovery/DiscoveryCollectionRailCard');
  const { namespaceT } = await import('../i18n/i18n');
  const discoveryT = namespaceT('discovery');
  return {
    PinterestMasonryGrid: (props: any) => {
      h.gridProps.current = props;
      // The real grid renders `collection_rail` units through its internal
      // renderItem; this shallow mock reproduces just the rail's contract
      // nodes — the cached cards and, when the unit carries `refreshFailed`,
      // its inline retry — so module-attribution assertions still run
      // against the real composed feed units.
      const unitNodes = (props.items ?? []).flatMap((item: any) => {
        if (item?.type !== 'collection_rail') return [];
        const label = discoveryT('feed.moduleCollections');
        return [
          ...(item.collections ?? []).map((c: any) =>
            React.createElement(DiscoveryCollectionRailCard, {
              key: c.id,
              collection: c,
              onPress: () => {},
            })),
          ...(item.refreshFailed
            ? [React.createElement('Pressable', {
                key: `${item.id}-retry`,
                accessibilityRole: 'button',
                accessibilityLabel: discoveryT('feed.moduleFailedA11y', { label }),
              })]
            : []),
        ];
      });
      return React.createElement(
        'MasonryGrid',
        props,
        [props.listHeaderComponent, ...unitNodes, props.listFooterAccessory],
      );
    },
  };
});

vi.mock('../components/HorizontalRail', async () => {
  const React = await import('react');
  return {
    HorizontalRail: (props: any) => React.createElement('HorizontalRail', props, props.children),
  };
});

vi.mock('../components/discovery/DiscoveryCollectionRailCard', async () => {
  const React = await import('react');
  return {
    DiscoveryCollectionRailCard: (props: any) =>
      React.createElement('RailCard', props),
  };
});

vi.mock('../components/discovery/DiscoveryPeopleResultRow', async () => {
  const React = await import('react');
  return {
    DiscoveryPeopleResultRow: (props: any) => React.createElement('PeopleRow', props),
  };
});

vi.mock('../components/common/AppIcon', async () => {
  const React = await import('react');
  return { AppIcon: (props: any) => React.createElement('AppIcon', props) };
});

vi.mock('../components/AnimatedPressable', async () => {
  const React = await import('react');
  // Host-element stand-in — keeps pressability props (onPress,
  // accessibilityLabel) readable in the tree without pulling reanimated and
  // the motion/accessibility contexts into the test render (same convention
  // as discoveryMasonryGeometry.test.tsx).
  return {
    AnimatedPressable: (props: any) => React.createElement('animated-pressable', props),
  };
});

// ── Screen-level mocks: the hooks barrel and child views are stubbed so the
//  assertions run against the real screen orchestration. ──
vi.mock('../hooks/discovery', () => ({
  useDiscoveryContent: () => h.content,
  useDiscoveryCategories: () => h.categories,
  useDiscoveryFeed: () => h.feed,
  useDiscoverySearch: () => h.search,
  // Same barrel stub as the four hooks above: the screen reads the landing
  // sources off `typeahead.*`, so the mock mirrors the hook's return shape.
  useDiscoveryTypeahead: () => h.typeahead,
  // Zero-result recovery reads the real trending tracker; the feed-control
  // tests assert nothing about it, so a stable empty set keeps the mock
  // honest (no fabricated trends) without wiring the fetch.
  useSearchRecovery: () => [],
}));

vi.mock('../components/discovery', () => ({
  DiscoveryFeedView: (props: any) => {
    h.feedViewProps.current = props;
    return null;
  },
  DiscoverySearchResultsView: (props: any) => {
    h.searchViewProps.current = props;
    return null;
  },
  DiscoverySearchHeader: (props: unknown) => {
    h.searchHeaderProps.current = props;
    return null;
  },
  createUnifiedDiscoveryStyles: () => ({}),
}));

vi.mock('../components/ui/SaveToCollectionModal', () => ({
  SaveToCollectionModal: () => null,
}));
vi.mock('../components/ModalBottomSheet', () => ({
  ModalBottomSheet: ({ visible, header, children }: { visible: boolean; header: React.ReactNode; children: React.ReactNode }) =>
    visible ? <>{header}{children}</> : null,
}));
vi.mock('../components/algorithm/FeedExplanationSheet', () => ({
  FeedExplanationSheet: () => null,
}));
vi.mock('../platform/product/openProductDetail', () => ({
  openProductDetail: vi.fn(),
}));
vi.mock('../hooks/useConnectivity', () => ({
  useConnectivity: () => ({ isOffline: false }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn(), success: vi.fn() }),
}));
// The results view formats price chips via the currency context; the test
// renders it bare, so a GBP-shaped stub stands in for the provider.
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({
    formatFromFiat: (amount: number) => `£${amount}`,
    currencySymbol: '£',
  }),
}));
vi.mock('../hooks/useSaveToCollectionPicker', () => ({
  useSaveToCollectionPicker: () => ({
    savePickerItemId: null,
    handleQuickSave: vi.fn(),
    handleSaveLongPress: vi.fn(),
    closeSavePicker: vi.fn(),
  }),
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (s: typeof h.storeState) => unknown) => selector(h.storeState);
  useStore.getState = () => h.storeState;
  return { useStore };
});
vi.mock('../services/recommendationFeedbackApi', () => ({
  markItemNotInterested: (...args: unknown[]) => h.markItemNotInterested(...args),
  showFewerLikeThis: (...args: unknown[]) => h.showFewerLikeThis(...args),
  undoItemNotInterested: (...args: unknown[]) => h.undoItemNotInterested(...args),
}));
vi.mock('../navigation/types', () => ({}));
import { DiscoveryFeedView } from '../components/discovery/DiscoveryFeedView';
import { DiscoverySearchResultsView } from '../components/discovery/DiscoverySearchResultsView';
import UnifiedDiscoveryScreen from '../screens/UnifiedDiscoveryScreen';

// ── Fixtures ──
const listingSummary = (id: string): DiscoveryListingSummary =>
  ({
    id,
    sellerId: `seller-${id}`,
    title: `Jacket ${id}`,
    brand: null,
    size: null,
    condition: null,
    price: 20,
    images: [`https://img.test/${id}.jpg`],
    likes: null,
    category: 'women',
    createdAt: '2026-01-01T00:00:00Z',
  }) as unknown as DiscoveryListingSummary;

const listingUnit = (id: string): DiscoveryFeedUnit =>
  ({
    id: `listing:${id}`,
    type: 'listing',
    listing: listingSummary(id),
    mediaUri: `https://img.test/${id}.jpg`,
    aspectRatio: 1,
  }) as DiscoveryFeedUnit;

const editorial = {
  id: 'e1',
  title: 'The Archive Edit',
  excerpt: '',
  heroImage: 'https://img.test/hero.jpg',
  author: 'Ana',
  authorAvatar: '',
  publishedAt: '2026-01-01T00:00:00Z',
  readTime: '4 min',
  content: [],
  isDemo: false,
} as any;

const collection = {
  id: 'c1',
  title: 'Archive',
  subtitle: '',
  curator: 'Curator',
  curatorAvatar: '',
  coverImage: 'https://img.test/c1.jpg',
  theme: 'Archive',
  publishedAt: '2026-01-01T00:00:00Z',
  itemIds: [],
  isDemo: false,
} as any;

const feedViewProps = (over: Record<string, unknown> = {}) => ({
  units: [listingUnit('x1')],
  isLoading: false,
  showError: false,
  showEmpty: false,
  showFilteredEmpty: false,
  isOffline: false,
  activeCategory: 'All',
  onCategoryChange: vi.fn(),
  categoryPills: [h.allChip],
  heroEditorial: undefined,
  collections: [] as any[],
  onListingPress: vi.fn(),
  onLookPress: vi.fn(),
  onPosterPress: vi.fn(),
  onMoodboardPress: vi.fn(),
  onCollectionPress: vi.fn(),
  onRefresh: vi.fn(),
  isRefreshing: false,
  hasMore: false,
  isLoadingMore: false,
  scrollRef: { current: null },
  ...over,
});

const searchViewProps = (over: Record<string, unknown> = {}) => ({
  units: [listingUnit('x1')],
  isSearching: false,
  isSearchingPeople: false,
  peopleResults: [],
  searchScope: 'items' as const,
  searchError: null,
  onRetry: vi.fn(),
  onScopeChange: vi.fn(),
  activeFilterCount: 0,
  onOpenFilters: vi.fn(),
  onClearFilters: vi.fn(),
  onListingPress: vi.fn(),
  onLookPress: vi.fn(),
  onPosterPress: vi.fn(),
  onMoodboardPress: vi.fn(),
  onUserPress: vi.fn(),
  ...over,
});

// Host nodes only — the string-component mocks mean findAll matches both
// the composite (Pressable) and its rendered host element for the same
// props; restricting to string types dedupes to the single host node.
const findByA11yLabel = (root: TestRenderer.ReactTestInstance, label: string) =>
  root.findAll((n) => typeof n.type === 'string' && n.props?.accessibilityLabel === label);

const jsonText = (node: any): string[] => {
  if (node == null || typeof node === 'boolean') return [];
  if (typeof node === 'string' || typeof node === 'number') return [String(node)];
  if (Array.isArray(node)) return node.flatMap(jsonText);
  return node.children ? jsonText(node.children) : [];
};

const screenText = (renderer: TestRenderer.ReactTestRenderer) =>
  jsonText(renderer.toJSON()).join('\n');

// ============================================================================
// FRESH-03 — failed-page retry strip on a populated result list
// ============================================================================
describe('DiscoverySearchResultsView — failed-page retry (FRESH-03)', () => {
  it('shows the confirmed total beside an independent sort action', async () => {
    const onSortChange = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoverySearchResultsView {...searchViewProps({
        units: [listingUnit('one')],
        resultCount: 72,
        resultCountExact: true,
        hasMore: true,
        sort: 'Recommended',
        onSortChange,
      })} />);
    });
    expect(screenText(renderer)).toContain('72 results');
    expect(screenText(renderer)).not.toContain('more available');
    // The trigger names the sort it will change and states the current one;
    // the rows inside the sheet are named "Sort by …" as radios.
    const sort = findByA11yLabel(renderer.root, 'Sort, currently Best Match')[0];
    expect(sort).toBeDefined();
    act(() => sort.props.onPress());
    expect(findByA11yLabel(renderer.root, 'Best Match')[0].props.accessibilityState.checked).toBe(true);
    act(() => findByA11yLabel(renderer.root, 'Newly listed')[0].props.onPress());
    expect(onSortChange).toHaveBeenCalledWith('Newest');
    expect(findByA11yLabel(renderer.root, 'Best Match')).toHaveLength(0);
    expect(findByA11yLabel(renderer.root, 'Items')[0].props).toMatchObject({
      accessibilityRole: 'tab',
      accessibilityState: { selected: true },
    });
    act(() => renderer.unmount());
  });

  it('marks a loaded count as partial when the total is unavailable', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoverySearchResultsView {...searchViewProps({
        units: [listingUnit('one')], resultCount: 50, hasMore: true,
      })} />);
    });
    expect(screenText(renderer)).toContain('50 shown');
    expect(screenText(renderer)).toContain('more available');
    act(() => renderer.unmount());
  });
  it('renders an inline retry strip when a page fails on a populated list', async () => {
    const onRetryPage = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoverySearchResultsView
          {...searchViewProps({
            pageError: 'Couldn’t load more results.',
            onRetryPage,
            resultCount: 1,
          })}
        />,
      );
    });

    const retry = findByA11yLabel(renderer.root, 'Retry loading more results');
    expect(retry).toHaveLength(1);
    expect(screenText(renderer)).toContain('Couldn’t load more results.');

    act(() => { retry[0].props.onPress(); });
    expect(onRetryPage).toHaveBeenCalledTimes(1);

    act(() => renderer.unmount());
  });

  it('does not render the strip on an empty result set', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoverySearchResultsView
          {...searchViewProps({
            units: [],
            pageError: 'Couldn’t load more results.',
            onRetryPage: vi.fn(),
          })}
        />,
      );
    });
    expect(findByA11yLabel(renderer.root, 'Retry loading more results')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  // Search-department wave: the relevance-feedback affordance. The grid
  // has always supported the tile long-press independently of the save
  // long-press; the search lane simply never passed it through.
  it('passes the listing long-press through to the masonry grid', async () => {
    const onListingLongPress = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoverySearchResultsView {...searchViewProps({ onListingLongPress })} />,
      );
    });
    expect(h.gridProps.current.onListingLongPress).toBe(onListingLongPress);
    act(() => renderer.unmount());
  });
});

// ============================================================================
// The People scope is a windowed rail: virtualized rows, a continuation trigger
// at the end of the window, and a footer that only ever says what the window
// actually knows.
// ============================================================================
describe('DiscoverySearchResultsView — the people window', () => {
  const personRow = (id: string) => ({
    id,
    username: `@${id}`,
    displayName: null,
    avatar: null,
    isFollowing: false,
  });

  const peopleProps = (over: Record<string, unknown> = {}) => searchViewProps({
    units: [],
    searchScope: 'people',
    peopleResults: [personRow('sam'), personRow('sana')],
    ...over,
  });

  const peopleRows = (renderer: TestRenderer.ReactTestRenderer) =>
    renderer.root.findAll(
      (node) => node.type === ('PeopleRow' as unknown as React.ElementType),
    );

  it('renders the people rail as a list that asks for the next window at its end', async () => {
    const onEndReachedPeople = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoverySearchResultsView {...peopleProps({
        peopleHasMore: true,
        onEndReachedPeople,
      })} />);
    });

    expect(peopleRows(renderer)).toHaveLength(2);

    // The rail owns its own continuation trigger instead of being a bounded
    // ScrollView that stops at whatever the first window happened to return.
    const list = renderer.root.findAll((node) =>
      typeof node.type !== 'string' && typeof node.props?.onEndReached === 'function',
    );
    expect(list.length).toBeGreaterThanOrEqual(1);
    act(() => list[0].props.onEndReached());
    expect(onEndReachedPeople).toHaveBeenCalledOnce();

    act(() => renderer.unmount());
  });

  it('names the window as loading only while a page is actually in flight', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoverySearchResultsView {...peopleProps({
        peopleHasMore: true,
        peopleIsLoadingMore: true,
        onEndReachedPeople: vi.fn(),
      })} />);
    });
    expect(screenText(renderer)).toContain('Loading more results');
    expect(peopleRows(renderer)).toHaveLength(2);
    act(() => renderer.unmount());
  });

  it('offers a retry for the failed page without hiding the people already loaded', async () => {
    const onRetryPeoplePage = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoverySearchResultsView {...peopleProps({
        peopleHasMore: true,
        peoplePageError: 'Couldn’t load more results.',
        onRetryPeoplePage,
        peopleError: null,
      })} />);
    });

    // A failed page is not a failed search: the rows already on screen stay,
    // and the full-screen people error is not brought back.
    expect(peopleRows(renderer)).toHaveLength(2);
    expect(screenText(renderer)).not.toContain('Couldn’t search people');

    const retry = findByA11yLabel(renderer.root, 'Retry loading more results');
    expect(retry).toHaveLength(1);
    act(() => retry[0].props.onPress());
    expect(onRetryPeoplePage).toHaveBeenCalledOnce();

    act(() => renderer.unmount());
  });

  it('says nothing at the end of a search that has simply run out of matches', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoverySearchResultsView {...peopleProps({
        peopleHasMore: false,
        onEndReachedPeople: vi.fn(),
      })} />);
    });
    expect(peopleRows(renderer)).toHaveLength(2);
    expect(screenText(renderer)).not.toContain('Loading more results');
    expect(findByA11yLabel(renderer.root, 'Retry loading more results')).toHaveLength(0);
    act(() => renderer.unmount());
  });
});

// ============================================================================
// FRESH-10 + FRESH-08 — module attribution and editorial hero
// ============================================================================
describe('DiscoveryFeedView — per-module failure attribution (FRESH-10)', () => {
  it('keeps category navigation and page recovery available with zero filtered matches', async () => {
    const onCategoryChange = vi.fn();
    const onEndReached = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoveryFeedView {...feedViewProps({
        units: [], activeCategory: 'Shoes', showFilteredEmpty: true, hasMore: true,
        onCategoryChange, onEndReached,
      })} />);
    });
    const all = findByA11yLabel(renderer.root, 'Filter by All');
    expect(all).toHaveLength(1);
    act(() => all[0].props.onPress());
    expect(onCategoryChange).toHaveBeenCalledWith('All');
    // One honest recovery for the filtered absence (2026-12-15 rails pass):
    // while the server still has pages for this selection, the single state
    // action continues the query — the old stacked "Browse all" + load-more
    // row offered two competing actions for one absence.
    const state = renderer.root.findByType('FlagshipState' as unknown as React.ElementType);
    expect(state.props.title).toBe('No shoes in these items');
    expect(state.props.actionLabel).toBe('Load more items');
    act(() => state.props.onAction());
    expect(onEndReached).toHaveBeenCalledOnce();
    expect(findByA11yLabel(renderer.root, 'Load more items')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('keeps categories but shows connectivity recovery for an offline filtered-empty feed', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoveryFeedView {...feedViewProps({
        units: [], activeCategory: 'Shoes', showFilteredEmpty: true, isOffline: true, hasMore: true, onEndReached: vi.fn(),
      })} />);
    });
    expect(findByA11yLabel(renderer.root, 'Filter by All')).toHaveLength(1);
    expect(findByA11yLabel(renderer.root, 'Load more items')).toHaveLength(0);
    expect(renderer.root.findByType('FlagshipState' as unknown as React.ElementType).props.variant).toBe('offline');
    act(() => renderer.unmount());
  });

  it('routes an empty filtered window’s failed continuation only to page retry', async () => {
    const onEndReached = vi.fn();
    const onRetryPage = vi.fn();
    const onRetryListings = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoveryFeedView {...feedViewProps({
        units: [], activeCategory: 'Shoes', showFilteredEmpty: true, hasMore: true, pageError: true,
        listingsError: 'page request failed', onEndReached, onRetryPage, onRetryListings,
      })} />);
    });
    // The failed continuation is the single state action (2026-12-15 rails
    // pass) — no second labelled row, and it retries only the failed page.
    const state = renderer.root.findByType('FlagshipState' as unknown as React.ElementType);
    expect(state.props.actionLabel).toBe('Retry');
    act(() => state.props.onAction());
    expect(onRetryPage).toHaveBeenCalledOnce();
    expect(onEndReached).not.toHaveBeenCalled();
    expect(onRetryListings).not.toHaveBeenCalled();
    expect(findByA11yLabel(renderer.root, 'Retry')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('removes unrelated editorial and collection modules while a category is selected', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoveryFeedView {...feedViewProps({
        activeCategory: 'Shoes', heroEditorial: editorial, onEditorialPress: vi.fn(), collections: [collection],
      })} />);
    });
    expect(findByA11yLabel(renderer.root, editorial.title)).toHaveLength(0);
    expect(h.gridProps.current.items.some((unit: DiscoveryFeedUnit) => unit.type === 'collection_rail')).toBe(false);
    act(() => renderer.unmount());
  });

  it('renders an inline retry at a failed module’s position', async () => {
    const onModuleRetry = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryFeedView
          {...feedViewProps({ staleModules: ['collections'], collections: [], onModuleRetry })}
        />,
      );
    });

    const retry = findByA11yLabel(renderer.root, "Collections couldn't load. Tap to retry.");
    expect(retry).toHaveLength(1);
    act(() => { retry[0].props.onPress(); });
    expect(onModuleRetry).toHaveBeenCalledTimes(1);
    expect(onModuleRetry).toHaveBeenCalledWith('collections');

    act(() => renderer.unmount());
  });

  it('keeps cached collections visible AND attributes the stale refresh', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryFeedView
          {...feedViewProps({ staleModules: ['collections'], collections: [collection], onModuleRetry: vi.fn() })}
        />,
      );
    });

    // Cached content stays on screen (the rail card renders) and the failure
    // is still attributed inline — never silently absent.
    expect(renderer.root.findAll((n) => n.type === ('RailCard' as unknown))).toHaveLength(1);
    expect(
      findByA11yLabel(renderer.root, "Collections couldn't load. Tap to retry."),
    ).toHaveLength(1);

    act(() => renderer.unmount());
  });

  it('attributes feed-woven module failures and the listings sync error', async () => {
    const onModuleRetry = vi.fn();
    const onRetryListings = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryFeedView
          {...feedViewProps({
            staleModules: ['looks', 'posters', 'moodboards', 'editorials'],
            listingsError: 'Listings sync failed',
            onModuleRetry,
            onRetryListings,
          })}
        />,
      );
    });

    const labels = renderer.root
      .findAll((n) => typeof n.type === 'string'
        && typeof n.props?.accessibilityLabel === 'string'
        && n.props.accessibilityLabel.includes("couldn't load"))
      .map((n) => n.props.accessibilityLabel);
    expect(labels).toEqual(expect.arrayContaining([
      "Looks couldn't load. Tap to retry.",
      "Posters couldn't load. Tap to retry.",
      "Moodboards couldn't load. Tap to retry.",
      "Editorial couldn't load. Tap to retry.",
      "Latest items couldn't load. Tap to retry.",
    ]));
    expect(labels).toHaveLength(5);
    const listingsRetry = findByA11yLabel(renderer.root, "Latest items couldn't load. Tap to retry.");
    act(() => listingsRetry[0].props.onPress());
    expect(onRetryListings).toHaveBeenCalledOnce();
    expect(onModuleRetry).not.toHaveBeenCalled();

    act(() => renderer.unmount());
  });

  it('suppresses module retry rows while offline (the banner owns the state)', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryFeedView
          {...feedViewProps({ staleModules: ['collections'], collections: [], isOffline: true })}
        />,
      );
    });
    expect(
      findByA11yLabel(renderer.root, "Collections couldn't load. Tap to retry."),
    ).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('shows retry-in-progress as a disabled busy action for that module', async () => {
    const onModuleRetry = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<DiscoveryFeedView {...feedViewProps({
        staleModules: ['collections'], loadingModules: ['collections'], collections: [], onModuleRetry,
      })} />);
    });
    const retry = findByA11yLabel(renderer.root, "Collections couldn't load. Tap to retry.");
    expect(retry).toHaveLength(1);
    expect(retry[0].props.accessibilityState).toEqual({ disabled: true, busy: true });
    expect(retry[0].props.disabled).toBe(true);
    expect(onModuleRetry).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});

describe('DiscoveryFeedView — editorial hero destination (FRESH-08)', () => {
  it('is a real navigation target when a handler is provided', async () => {
    const onEditorialPress = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryFeedView
          {...feedViewProps({ heroEditorial: editorial, onEditorialPress })}
        />,
      );
    });

    const hero = findByA11yLabel(renderer.root, 'The Archive Edit');
    expect(hero).toHaveLength(1);
    expect(hero[0].props.accessibilityRole).toBe('button');
    act(() => { hero[0].props.onPress(); });
    expect(onEditorialPress).toHaveBeenCalledTimes(1);

    act(() => renderer.unmount());
  });

  it('renders non-interactive without a handler — no fake affordance', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <DiscoveryFeedView {...feedViewProps({ heroEditorial: editorial })} />,
      );
    });

    expect(
      findByA11yLabel(renderer.root, 'The Archive Edit'),
    ).toHaveLength(0);
    expect(screenText(renderer)).toContain('The Archive Edit');

    act(() => renderer.unmount());
  });
});

// ============================================================================
// S20-05 — recommendation controls: persistence states, undo, and the
// recommendation-vs-search scope boundary
// ============================================================================
describe('UnifiedDiscoveryScreen — feed-control persistence (S20-05)', () => {
  const nav = { navigate: vi.fn(), goBack: vi.fn(), dispatch: vi.fn() } as any;
  const route = { key: 'k', name: 'UnifiedDiscovery', params: {} } as any;

  const mountScreen = async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<UnifiedDiscoveryScreen navigation={nav} route={route} />);
    });
    return renderer;
  };

  const hideFromFeedControls = (renderer: TestRenderer.ReactTestRenderer, id = 'x1') => {
    const target = listingSummary(id);
    act(() => { h.feedViewProps.current.onListingLongPress(target); });
    const row = findByA11yLabel(renderer.root, `Not interested in Jacket ${id}`);
    expect(row).toHaveLength(1);
    act(() => { row[0].props.onPress(); });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    h.markItemNotInterested.mockResolvedValue({ persisted: true });
    h.showFewerLikeThis.mockResolvedValue({ persisted: true });
    h.undoItemNotInterested.mockResolvedValue({ persisted: true });
    h.feed.feedUnits = [listingUnit('x1')];
    h.feed.lastError = null;
    h.search.isSearchingMode = false;
    h.search.searchResults = [];
    h.search.query = '';
    h.search.committedQuery = '';
    h.search.searchScope = 'items';
    h.content.staleModules = [];
    h.feedViewProps.current = null;
    h.searchViewProps.current = null;
    h.searchHeaderProps.current = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens item refinements for the committed search and hides the action in People', async () => {
    h.search.query = 'COATS';
    h.search.committedQuery = 'Coats';
    h.search.isSearchingMode = true;
    const renderer = await mountScreen();
    act(() => h.searchHeaderProps.current.onRefine());
    expect(nav.navigate).toHaveBeenCalledWith('Filter', {
      categoryId: 'search', browseContextKey: 'discovery', searchQuery: 'Coats',
    });
    h.search.searchScope = 'people';
    await act(async () => { renderer.update(<UnifiedDiscoveryScreen navigation={nav} route={route} />); });
    expect(h.searchHeaderProps.current.onRefine).toBeUndefined();
    act(() => renderer.unmount());
  });

  it('filters a hidden listing from the feed but NOT from explicit search results', async () => {
    const renderer = await mountScreen();
    expect(h.feedViewProps.current.units.map((u: any) => u.id)).toEqual(['listing:x1']);

    hideFromFeedControls(renderer);

    // Hidden from the personalised feed…
    expect(h.feedViewProps.current.units.map((u: any) => u.id)).toEqual([]);

    // …but an explicit text search for it is direct user intent — the
    // recommendation preference must not suppress the result.
    h.search.isSearchingMode = true;
    h.search.query = 'jacket';
    h.search.searchResults = [listingUnit('x1')];
    await act(async () => {
      renderer.update(<UnifiedDiscoveryScreen navigation={nav} route={route} />);
    });
    expect(h.searchViewProps.current.units.map((u: any) => u.id)).toEqual(['listing:x1']);

    act(() => renderer.unmount());
  });

  // ── Search-department wave: the relevance-feedback affordance ──
  // Search results lacked the feed's long-press → feedback sheet, so
  // search-mode negatives never reached the exclusion machinery. The lane
  // now wires the SAME gesture and the SAME sheet (one gesture system);
  // the hide writes honest search attribution.

  it('wires the same long-press gesture into the search results lane', async () => {
    h.search.isSearchingMode = true;
    h.search.query = 'jacket';
    h.search.searchResults = [listingUnit('x1')];
    const renderer = await mountScreen();

    // The search lane receives the feed's handler — one gesture, one sheet.
    expect(typeof h.searchViewProps.current.onListingLongPress).toBe('function');
    const target = listingSummary('x1');
    act(() => { h.searchViewProps.current.onListingLongPress(target); });

    // The feed-control sheet opens with the same rows.
    const row = findByA11yLabel(renderer.root, `Not interested in Jacket x1`);
    expect(row).toHaveLength(1);
    expect(findByA11yLabel(renderer.root, 'Show less like Jacket x1')).toHaveLength(1);

    act(() => renderer.unmount());
  });

  it('a search-mode hide persists with honest search attribution', async () => {
    h.search.isSearchingMode = true;
    h.search.query = 'jacket';
    h.search.searchResults = [listingUnit('x1')];
    const renderer = await mountScreen();

    const target = listingSummary('x1');
    act(() => { h.searchViewProps.current.onListingLongPress(target); });
    const row = findByA11yLabel(renderer.root, 'Not interested in Jacket x1');
    expect(row).toHaveLength(1);
    act(() => { row[0].props.onPress(); });

    // Queued locally first — the undo window is still open.
    expect(h.markItemNotInterested).not.toHaveBeenCalled();
    expect(screenText(renderer)).toContain('Hidden from your feed');

    await act(async () => { vi.advanceTimersByTime(4000); });
    await act(async () => {});

    expect(h.markItemNotInterested).toHaveBeenCalledTimes(1);
    // A search serve has no impression request id — the write is
    // unattributed and the surface is named honestly.
    expect(h.markItemNotInterested.mock.calls[0][1]).toEqual({ surface: 'search' });

    act(() => renderer.unmount());
  });

  it('keeps "Why am I seeing this?" feed-only — a search match has no serve signals', async () => {
    // Feed mode: the row is present (the serve's signals are real).
    let renderer = await mountScreen();
    const target = listingSummary('x1');
    act(() => { h.feedViewProps.current.onListingLongPress(target); });
    expect(findByA11yLabel(renderer.root, 'Why am I seeing Jacket x1')).toHaveLength(1);
    act(() => renderer.unmount());

    // Search mode: the item was placed by the query, not by feed signals —
    // the explanation sheet's no-attribution fallback would cite profile
    // topics as fabricated placement reasons, so the row is absent.
    h.search.isSearchingMode = true;
    h.search.query = 'jacket';
    h.search.searchResults = [listingUnit('x1')];
    renderer = await mountScreen();
    act(() => { h.searchViewProps.current.onListingLongPress(target); });
    expect(findByA11yLabel(renderer.root, `Not interested in Jacket x1`)).toHaveLength(1);
    expect(findByA11yLabel(renderer.root, 'Why am I seeing Jacket x1')).toHaveLength(0);

    act(() => renderer.unmount());
  });

  it('queues the durable write and surfaces a retry when persistence fails', async () => {
    h.markItemNotInterested.mockResolvedValue({ persisted: false, failure: 'unavailable' });
    const renderer = await mountScreen();

    hideFromFeedControls(renderer);
    // Nothing persisted yet — the undo window is still open.
    expect(h.markItemNotInterested).not.toHaveBeenCalled();
    expect(screenText(renderer)).toContain('Hidden from your feed');

    await act(async () => { vi.advanceTimersByTime(4000); });
    await act(async () => {});
    expect(h.markItemNotInterested).toHaveBeenCalledTimes(1);

    // The failure is honest: a retry affordance, not silence.
    expect(screenText(renderer)).toContain("Couldn't save this preference");
    const retry = findByA11yLabel(renderer.root, 'Retry saving preference');
    expect(retry).toHaveLength(1);

    h.markItemNotInterested.mockResolvedValueOnce({ persisted: true });
    await act(async () => { retry[0].props.onPress(); });
    expect(h.markItemNotInterested).toHaveBeenCalledTimes(2);
    await act(async () => {});
    expect(screenText(renderer)).toContain("won't be recommended again");

    act(() => renderer.unmount());
  });

  it('says session-only for guests instead of offering a dead retry', async () => {
    h.markItemNotInterested.mockResolvedValue({ persisted: false, failure: 'anonymous' });
    const renderer = await mountScreen();

    hideFromFeedControls(renderer);
    await act(async () => { vi.advanceTimersByTime(4000); });
    await act(async () => {});

    expect(screenText(renderer)).toContain('Hidden for this session');
    expect(findByA11yLabel(renderer.root, 'Retry saving preference')).toHaveLength(0);

    act(() => renderer.unmount());
  });

  it('undo inside the window cancels the write and restores the tile', async () => {
    const renderer = await mountScreen();
    hideFromFeedControls(renderer);
    expect(h.feedViewProps.current.units.map((u: any) => u.id)).toEqual([]);

    await act(async () => { vi.advanceTimersByTime(1000); });
    const undo = findByA11yLabel(renderer.root, 'Undo hiding Jacket x1');
    expect(undo).toHaveLength(1);
    await act(async () => { undo[0].props.onPress(); });

    // Restored locally and the durable write never fired — a true reversal.
    expect(h.feedViewProps.current.units.map((u: any) => u.id)).toEqual(['listing:x1']);
    await act(async () => { vi.advanceTimersByTime(6000); });
    expect(h.markItemNotInterested).not.toHaveBeenCalled();
    expect(h.forYouRefresh).toHaveBeenCalled();

    act(() => renderer.unmount());
  });

  it('flushes a queued hide on unmount — the explicit choice still persists', async () => {
    const renderer = await mountScreen();
    hideFromFeedControls(renderer);
    expect(h.markItemNotInterested).not.toHaveBeenCalled();

    act(() => renderer.unmount());
    expect(h.markItemNotInterested).toHaveBeenCalledTimes(1);
  });

  // ── S21-03: queued writes are bound to the action-time identity ──
  it('binds the delayed hide write to the account captured at hide-time', async () => {
    const renderer = await mountScreen();
    hideFromFeedControls(renderer);

    // The account switches inside the undo window — the queued job must
    // still present the ORIGINAL identity to the service, never re-resolve
    // whoever is signed in when the timer fires.
    h.storeState.currentUser = { id: 'u2' };
    await act(async () => { vi.advanceTimersByTime(4000); });
    await act(async () => {});

    expect(h.markItemNotInterested).toHaveBeenCalledTimes(1);
    expect(h.markItemNotInterested.mock.calls[0][2]).toEqual({ userId: 'u1' });

    h.storeState.currentUser = { id: 'u1' };
    act(() => renderer.unmount());
  });

  it('the unmount flush also submits under the captured identity', async () => {
    const renderer = await mountScreen();
    hideFromFeedControls(renderer);
    h.storeState.currentUser = { id: 'u2' };

    act(() => renderer.unmount());
    expect(h.markItemNotInterested).toHaveBeenCalledTimes(1);
    expect(h.markItemNotInterested.mock.calls[0][2]).toEqual({ userId: 'u1' });
    h.storeState.currentUser = { id: 'u1' };
  });
});

// ============================================================================
// S21-02 — the editorial hero navigates to the piece's own article screen
// ============================================================================
describe('UnifiedDiscoveryScreen — editorial destination identity (S21-02)', () => {
  const nav = { navigate: vi.fn(), goBack: vi.fn(), dispatch: vi.fn() } as any;
  const route = { key: 'k', name: 'UnifiedDiscovery', params: {} } as any;

  beforeEach(() => {
    vi.clearAllMocks();
    h.feed.feedUnits = [listingUnit('x1')];
    h.content.editorials = [editorial];
    h.storeState.currentUser = { id: 'u1' };
  });

  it('navigates to GalleriaEditorial with the piece ID — not a generic section push', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<UnifiedDiscoveryScreen navigation={nav} route={route} />);
    });

    act(() => { h.feedViewProps.current.onEditorialPress(editorial); });
    expect(nav.navigate).toHaveBeenCalledWith('GalleriaEditorial', { editorialId: 'e1' });

    act(() => renderer.unmount());
  });
});
