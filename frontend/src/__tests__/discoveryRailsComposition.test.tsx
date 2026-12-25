/**
 * Search + discovery rails — composition acceptance (2026-12-15 pass).
 *
 * Pins the three observable outcomes of the reference-grade pass at the
 * behaviour level, per THRYFTVERSE_FLAGSHIP_GOAL_PROMPT §3-4 and Design.md
 * "Search, filter and category placement":
 *
 *  1. The search-led header carries the published search capsule — the
 *     DiscoverySearchHeader no longer flattens AppSearchBar's contained
 *     field into a bare baseline, so the query is the dominant input of the
 *     screen it leads (REA 2026-12-15, Pinterest 14.43.0: the reference
 *     package names the search field as a contained component —
 *     `gestalt_searchfield.xml` / `gestalt_static_search_bar.xml`; the
 *     capsule geometry itself is the primitive's own, citing Pinterest
 *     `comp_searchfield_rounding` = 16dp / `comp_searchfield_minimum_height`
 *     = 48dp).
 *  2. One chip grammar per discovery surface — the category rail's chips
 *     draw the same hairline-outlined resting pill as the search-intent
 *     chips (`intentChipVisual`), so an overflowing rail cuts a partial pill
 *     at the edge (a scroll affordance) instead of bare text cut mid-glyph.
 *  3. Filtered-empty offers exactly one honest recovery — the feed's
 *     filtered-empty continues the query while the server has more pages
 *     and widens to All when the selection is exhausted, never both; and
 *     CategoryDetail keeps ONE intent band above the first media: applied
 *     facets render as removable chips inside the refinement rail (the
 *     stacked FilterAppliedRail row is gone), Clear all resets the full
 *     selection once, and the condition is stated once.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

// ── Shared mutable harness (hoisted so mock factories can close over it) ──
const h = vi.hoisted(() => {
  // Distinguishable theme colours so style-contract assertions can tell the
  // resting boundary from the selected fill apart.
  const colors: Record<string, string> = new Proxy({}, {
    get: (_t, key: string) => (key === '__isMockFunction' ? undefined : `#${key}`),
  }) as unknown as Record<string, string>;
  return {
    colors,
    stateProps: { current: null as any },
    searchBarProps: { current: null as any },
    filterAppliedRailMounts: { current: 0 },
    updateBrowseFilters: vi.fn(),
    activateBrowseContext: vi.fn(),
    browseFilters: {
      // Complete shape — the declared colour/material fields joined
      // BrowseFilterState with the migration-418 wave (inlined because
      // vi.hoisted runs before the file's imports); a partial fixture
      // crashes the filter chain's colour/material reads.
      query: '',
      sort: 'Recommended' as string,
      brands: [] as string[],
      sizes: [] as string[],
      colours: [] as string[],
      materials: [] as string[],
      condition: 'Any' as string,
      priceMin: null as number | null,
      priceMax: null as number | null,
      openToOffers: false,
      minSellerRating: null as number | null,
    },
    listings: [] as any[],
    categories: [] as any[],
    navigate: vi.fn(),
    goBack: vi.fn(),
    push: vi.fn(),
    replace: vi.fn(),
    onCategoryChange: vi.fn(),
    onEndReached: vi.fn(),
    onRetryPage: vi.fn(),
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

vi.mock('../components/common/AppIcon', async () => {
  const React = await import('react');
  return { AppIcon: (props: any) => React.createElement('AppIcon', props) };
});

vi.mock('../components/AnimatedPressable', async () => {
  const React = await import('react');
  // Host-element stand-in — keeps pressability props (onPress,
  // accessibilityLabel) readable in the tree without pulling reanimated and
  // the motion contexts into the render (same convention as
  // discoveryFailureAttribution.test.tsx).
  return {
    AnimatedPressable: (props: any) => React.createElement('animated-pressable', props),
  };
});

// FlagshipState captures its resolved action props so the single-action
// state machine can be asserted; the shells stay neutral hosts.
vi.mock('../components/flagship', async () => {
  const React = await import('react');
  return {
    FlagshipState: (props: any) => {
      h.stateProps.current = props;
      return React.createElement('FlagshipState', null);
    },
    FlagshipScreen: ({ header, children }: any) =>
      React.createElement(React.Fragment, null, header, children),
    FlagshipHeader: (props: any) =>
      React.createElement('FlagshipHeader', { title: props.title }),
  };
});

vi.mock('../components/discover/PinterestMasonryGrid', async () => {
  const React = await import('react');
  return { PinterestMasonryGrid: (props: any) => React.createElement('MasonryGrid', { itemCount: (props.items ?? []).length }) };
});

vi.mock('../components/skeletons/MasonrySkeleton', async () => {
  const React = await import('react');
  return { MasonrySkeleton: () => React.createElement('MasonrySkeleton', null) };
});

// The search field primitive is stubbed as a props recorder: the assertion is
// about what the header passes (no flattening override), and the capsule
// geometry belongs to the primitive itself.
vi.mock('../components/ui/AppSearchBar', async () => {
  const React = await import('react');
  return {
    AppSearchBar: (props: any) => {
      h.searchBarProps.current = props;
      return React.createElement('AppSearchBarStub', {
        placeholder: props.placeholder,
        accessibilityRole: 'search',
      });
    },
  };
});

vi.mock('../components/ui/SaveToCollectionModal', () => ({
  SaveToCollectionModal: () => null,
}));

vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => ({
    listings: h.listings,
    isSyncing: false,
    lastError: null,
    refreshListings: vi.fn(async () => {}),
    hasMore: false,
    isLoadingMore: false,
    loadMoreError: null,
    loadMoreListings: vi.fn(),
    retryLoadMoreListings: vi.fn(),
  }),
}));

vi.mock('../context/TaxonomyContext', () => ({
  useTaxonomy: () => ({ categories: h.categories }),
}));

vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: h.navigate,
    goBack: h.goBack,
    push: h.push,
    replace: h.replace,
  }),
  useRoute: () => ({ params: { categoryId: 'women' } }),
  useIsFocused: () => true,
}));

vi.mock('../store/useStore', () => {
  const state = () => ({
    browseFilters: h.browseFilters,
    updateBrowseFilters: h.updateBrowseFilters,
    isSavedProduct: () => false,
  });
  const useStore: any = (selector: (s: ReturnType<typeof state>) => unknown) => selector(state());
  useStore.getState = () => ({ ...state(), activateBrowseContext: h.activateBrowseContext });
  return { useStore };
});

vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v}` }),
}));

vi.mock('../hooks/useSaveToCollectionPicker', () => ({
  useSaveToCollectionPicker: () => ({
    savePickerItemId: null,
    savePickerPreview: undefined,
    handleQuickSave: vi.fn(),
    handleSaveLongPress: vi.fn(),
    closeSavePicker: vi.fn(),
  }),
}));

vi.mock('../components/filters/SortOptionsMenu', () => ({
  SortOptionsMenu: () => null,
}));

vi.mock('../components/filters/useContextualSortOptions', () => ({
  useContextualSortOptions: () => [
    { value: 'Recommended', label: 'Recommended' },
    { value: 'Newest', label: 'Newest' },
  ],
}));

// The component-boundary spy: CategoryDetail must no longer mount
// FilterAppliedRail as a second row above the grid.
vi.mock('../components/filters/FilterAppliedRail', async () => {
  const React = await import('react');
  return {
    FilterAppliedRail: (props: any) => {
      h.filterAppliedRailMounts.current += 1;
      return React.createElement('FilterAppliedRailStub', props);
    },
  };
});

vi.mock('../platform/product/openProductDetail', () => ({
  openProductDetail: vi.fn(),
}));

// The gesture-handler ScrollView the real rail wraps has no gesture system in
// Node (the shared harness models detectors, not scroll views), so the rail
// is stubbed as a children-passing host — the chips inside remain reachable.
vi.mock('../components/HorizontalRail', async () => {
  const React = await import('react');
  return {
    HorizontalRail: React.forwardRef((props: any, _ref: unknown) =>
      React.createElement('HorizontalRail', null, props.children)),
  };
});

import { DiscoveryFeedView } from '../components/discovery/DiscoveryFeedView';
import { DiscoverySearchHeader } from '../components/discovery/DiscoverySearchHeader';
import { createUnifiedDiscoveryStyles } from '../presentation/unifiedDiscoveryStyles';
import CategoryDetailScreen from '../screens/CategoryDetailScreen';

// ── Fixtures ──
const chip = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  label: 'Nike',
  filterKey: 'brand-nike',
  kind: 'brand',
  score: 90,
  isPersonalized: false,
  ...over,
});

const feedViewProps = (over: Record<string, unknown> = {}) => ({
  units: [],
  isLoading: false,
  showError: false,
  showEmpty: false,
  showFilteredEmpty: false,
  isOffline: false,
  activeCategory: 'All',
  onCategoryChange: h.onCategoryChange,
  categoryPills: [chip({ id: 'all', label: 'All', filterKey: 'all', kind: 'all' }), chip()],
  heroEditorial: undefined,
  collections: [],
  onListingPress: vi.fn(),
  onLookPress: vi.fn(),
  onPosterPress: vi.fn(),
  onMoodboardPress: vi.fn(),
  onCollectionPress: vi.fn(),
  onRefresh: vi.fn(),
  isRefreshing: false,
  hasMore: false,
  isLoadingMore: false,
  onEndReached: h.onEndReached,
  onRetryPage: h.onRetryPage,
  pageError: null,
  scrollRef: { current: null },
  ...over,
  // The mock handlers/refs are vi mocks; the view's prop type accepts them
  // only through this boundary cast.
} as unknown as React.ComponentProps<typeof DiscoveryFeedView>);

const listing = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  sellerId: 's1',
  title: 'Windbreaker',
  brand: 'Nike',
  size: 'M',
  condition: 'New with tags',
  price: 40,
  images: ['https://img.test/l1.jpg'],
  likes: null,
  category: 'women',
  subcategory: null,
  createdAt: '2026-01-01T00:00:00Z',
  ...over,
});

const womenRow = {
  id: 'women',
  name: 'Women',
  displayKey: 'women',
  type: 'category',
  parentId: null,
  sortOrder: 0,
};

const findByA11yLabel = (root: TestRenderer.ReactTestInstance, label: string) =>
  root.findAll((n) => typeof n.type === 'string' && n.props?.accessibilityLabel === label);

beforeEach(() => {
  h.stateProps.current = null;
  h.searchBarProps.current = null;
  h.filterAppliedRailMounts.current = 0;
  h.updateBrowseFilters.mockClear();
  h.activateBrowseContext.mockClear();
  h.onCategoryChange.mockClear();
  h.onEndReached.mockClear();
  h.onRetryPage.mockClear();
  h.browseFilters.query = '';
  h.browseFilters.sort = 'Recommended';
  h.browseFilters.brands = [];
  h.browseFilters.sizes = [];
  h.browseFilters.condition = 'Any';
  h.browseFilters.priceMin = null;
  h.browseFilters.priceMax = null;
  h.browseFilters.openToOffers = false;
  h.browseFilters.minSellerRating = null;
  h.listings = [];
  h.categories = [womenRow];
});

// Copy resolved from the real catalogues (the components import i18n for
// side effect), so the assertions fail if a key goes missing.
const discoveryT = async (key: string, opts?: Record<string, string | number | boolean>) => {
  const { namespaceT } = await import('../i18n/i18n');
  return namespaceT('discovery')(key, opts);
};
const searchT = async (key: string, opts?: Record<string, string | number | boolean>) => {
  const { namespaceT } = await import('../i18n/i18n');
  return namespaceT('search')(key, opts);
};
const filtersT = async (key: string, opts?: Record<string, string | number | boolean>) => {
  const { namespaceT } = await import('../i18n/i18n');
  return namespaceT('filters')(key, opts);
};

// ═══════════════════════════════════════════════════════════════════════════
// 1 — The search-led header carries the published capsule
// ═══════════════════════════════════════════════════════════════════════════

describe('DiscoverySearchHeader — the search-led band', () => {
  it('hands the field to AppSearchBar without a flattening container override', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DiscoverySearchHeader, {
          query: '',
          onQueryChange: vi.fn(),
          onSearchFocusChange: vi.fn(),
          onSubmitSearch: vi.fn(),
          onBack: vi.fn(),
          onVisualSearch: vi.fn(),
        }),
      );
    });
    // The header must not restyle the capsule: the flattening override is how
    // this screen became the only search surface in the app without the
    // published contained field.
    expect(h.searchBarProps.current).not.toBeNull();
    expect(h.searchBarProps.current.containerStyle ?? null).toBeNull();
    expect(h.searchBarProps.current.placeholder).toBeTruthy();
    // The search input and the visual-search camera both reach the tree.
    const inputs = renderer.root.findAll((n) => n.props?.accessibilityRole === 'search');
    expect(inputs.length).toBe(1);
    await act(async () => { renderer.unmount(); });
  });

  it('the flattening field styles are gone; the capsule slot replaces them', () => {
    // The hoisted mock colors are a Proxy over Record<string,string>; the
    // style factory's ThemeColors parameter accepts it via this boundary cast.
    const styles = createUnifiedDiscoveryStyles(h.colors as unknown as Parameters<typeof createUnifiedDiscoveryStyles>[0]);
    expect((styles as Record<string, unknown>).searchField).toBeUndefined();
    expect((styles as Record<string, unknown>).searchFieldWrap).toBeUndefined();
    expect((styles as Record<string, unknown>).searchFieldWrapFocused).toBeUndefined();
    expect(styles.searchFieldSlot).toEqual({ flex: 1 });
  });

  it('Refine appears only when offered, and its label carries the filter count', async () => {
    const withCount = await searchT('filters.a11yTriggerWithCount', { count: 2 });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DiscoverySearchHeader, {
          query: 'jacket',
          onQueryChange: vi.fn(),
          onSearchFocusChange: vi.fn(),
          onSubmitSearch: vi.fn(),
          onBack: vi.fn(),
          onVisualSearch: vi.fn(),
          onRefine: vi.fn(),
          activeFilterCount: 2,
        }),
      );
    });
    expect(findByA11yLabel(renderer.root, withCount).length).toBe(1);

    // Browse mode omits Refine — one trailing affordance, or none.
    await act(async () => { renderer.unmount(); });
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DiscoverySearchHeader, {
          query: '',
          onQueryChange: vi.fn(),
          onSearchFocusChange: vi.fn(),
          onSubmitSearch: vi.fn(),
          onBack: vi.fn(),
          onVisualSearch: vi.fn(),
        }),
      );
    });
    const refineLabel = await searchT('filters.a11yTrigger');
    expect(findByA11yLabel(renderer.root, refineLabel).length).toBe(0);
    await act(async () => { renderer.unmount(); });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 2 — One chip grammar per discovery surface
// ═══════════════════════════════════════════════════════════════════════════

describe('Discovery category rail — one chip grammar', () => {
  it('category chips and search-intent chips share one resting pill grammar', () => {
    const styles = createUnifiedDiscoveryStyles(h.colors as unknown as Parameters<typeof createUnifiedDiscoveryStyles>[0]);
    // Same hairline boundary value and same boundary colour on both rails'
    // resting chips — one system, not two (AGENTS §4 inconsistent primitives).
    expect(styles.categoryPillVisual.borderWidth).toBe(styles.intentChipVisual.borderWidth);
    expect(styles.categoryPillVisual.borderWidth).toBeGreaterThan(0);
    expect(styles.categoryPillVisual.borderColor).toBe(h.colors.border);
    expect(styles.intentChipVisual.borderColor).toBe(h.colors.border);
    // Selection stays the ink fill + inverse label, on both rails.
    expect(styles.categoryPillActive.backgroundColor).toBe(h.colors.textPrimary);
    expect(styles.intentChipVisualActive.backgroundColor).toBe(h.colors.textPrimary);
  });

  it('chips announce selection and route a tap to their category', async () => {
    const allLabel = await discoveryT('feed.categoryFilterA11y', { label: await discoveryT('feed.pillAll'), personalized: '' });
    const nikeLabel = await discoveryT('feed.categoryFilterA11y', { label: 'Nike', personalized: '' });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({ activeCategory: 'All' })),
      );
    });
    const allChipNodes = findByA11yLabel(renderer.root, allLabel);
    expect(allChipNodes.length).toBe(1);
    expect(allChipNodes[0].props.accessibilityState?.selected).toBe(true);
    const nikeChipNodes = findByA11yLabel(renderer.root, nikeLabel);
    expect(nikeChipNodes[0].props.accessibilityState?.selected).toBe(false);

    await act(async () => { nikeChipNodes[0].props.onPress(); });
    expect(h.onCategoryChange).toHaveBeenCalledWith('Nike');
    await act(async () => { renderer.unmount(); });
  });

  it('a personalised chip says so in its label', async () => {
    const personalized = await discoveryT('feed.personalized');
    const label = await discoveryT('feed.categoryFilterA11y', { label: 'Streetwear', personalized });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({
          categoryPills: [chip({ id: 'p1', label: 'Streetwear', filterKey: 'topic-streetwear', isPersonalized: true })],
        })),
      );
    });
    expect(findByA11yLabel(renderer.root, label).length).toBe(1);
    await act(async () => { renderer.unmount(); });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3 — Filtered-empty: one honest recovery per state
// ═══════════════════════════════════════════════════════════════════════════

describe('DiscoveryFeedView filtered-empty — one action', () => {
  it('exhausted selection widens to All, and the old second row is gone', async () => {
    const browseAll = await discoveryT('feed.browseAll');
    const loadMore = await discoveryT('feed.loadMoreItems');
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({ showFilteredEmpty: true, hasMore: false })),
      );
    });
    expect(h.stateProps.current?.actionLabel).toBe(browseAll);
    act(() => { h.stateProps.current.onAction(); });
    expect(h.onCategoryChange).toHaveBeenCalledWith('All');
    // The former stacked load-more row rendered its own labelled control —
    // exactly one recovery control may exist for one absence.
    expect(findByA11yLabel(renderer.root, loadMore).length).toBe(0);
    await act(async () => { renderer.unmount(); });
  });

  it('more pages exist: the single action continues the query', async () => {
    const loadMore = await discoveryT('feed.loadMoreItems');
    await act(async () => {
      TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({ showFilteredEmpty: true, hasMore: true })),
      );
    });
    expect(h.stateProps.current?.actionLabel).toBe(loadMore);
    act(() => { h.stateProps.current.onAction(); });
    expect(h.onEndReached).toHaveBeenCalled();
    expect(h.onCategoryChange).not.toHaveBeenCalled();
  });

  it('a failed continuation page offers the retry of that page', async () => {
    // Resolved through the same cross-namespace path the view uses.
    const { namespaceT } = await import('../i18n/i18n');
    const retryLabel = namespaceT('discovery')('common:buttons.retry');
    await act(async () => {
      TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({
          showFilteredEmpty: true,
          hasMore: true,
          pageError: 'boom',
        })),
      );
    });
    expect(h.stateProps.current?.actionLabel).toBe(retryLabel);
    act(() => { h.stateProps.current.onAction(); });
    expect(h.onRetryPage).toHaveBeenCalled();
    expect(h.onEndReached).not.toHaveBeenCalled();
  });

  it('hasMore without a continuation handler falls back to the widening action', async () => {
    const browseAll = await discoveryT('feed.browseAll');
    await act(async () => {
      TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({
          showFilteredEmpty: true,
          hasMore: true,
          onEndReached: undefined,
          onRetryPage: undefined,
        })),
      );
    });
    expect(h.stateProps.current?.actionLabel).toBe(browseAll);
  });

  it('an in-flight continuation marks the single action busy, not re-entrant', async () => {
    const loadingMore = await discoveryT('feed.loadingMoreItems');
    await act(async () => {
      TestRenderer.create(
        React.createElement(DiscoveryFeedView, feedViewProps({
          showFilteredEmpty: true,
          hasMore: true,
          isLoadingMore: true,
        })),
      );
    });
    expect(h.stateProps.current?.actionLabel).toBe(loadingMore);
    expect(h.stateProps.current?.busy).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 4 — CategoryDetail: one intent band above the first media
// ═══════════════════════════════════════════════════════════════════════════

describe('CategoryDetailScreen — the single refinement band', () => {
  it('renders applied facets as removable chips inside the band; the stacked rail is gone', async () => {
    h.browseFilters.brands = ['Nike'];
    h.listings = [listing()];
    const removeNike = await filtersT('applied.removeA11y', { value: 'Nike' });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(CategoryDetailScreen));
    });
    // The component-boundary regression: FilterAppliedRail is no longer
    // mounted as a second row above the grid.
    expect(h.filterAppliedRailMounts.current).toBe(0);
    // The applied chip lives on this screen (the band) and removes its facet.
    const chipNodes = findByA11yLabel(renderer.root, removeNike);
    expect(chipNodes.length).toBe(1);
    await act(async () => { chipNodes[0].props.onPress(); });
    expect(h.updateBrowseFilters).toHaveBeenCalledWith({ brands: [] });
    await act(async () => { renderer.unmount(); });
  });

  it('Clear all resets the full selection exactly once', async () => {
    h.browseFilters.brands = ['Nike'];
    h.browseFilters.priceMin = 10;
    h.listings = [listing()];
    const clearAllA11y = await filtersT('applied.clearAllA11y');
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(CategoryDetailScreen));
    });
    const clearNodes = findByA11yLabel(renderer.root, clearAllA11y);
    expect(clearNodes.length).toBe(1);
    await act(async () => { clearNodes[0].props.onPress(); });
    expect(h.updateBrowseFilters).toHaveBeenCalledWith({
      query: '',
      sort: 'Recommended',
      brands: [],
      sizes: [],
      condition: 'Any',
      priceMin: null,
      priceMax: null,
      openToOffers: false,
      freeDelivery: false,
      minSellerRating: null,
    });
    await act(async () => { renderer.unmount(); });
  });

  it('the condition is stated once — the duplicate condition pill is gone', async () => {
    h.browseFilters.condition = 'New with tags';
    h.listings = [listing()];
    const removeCondition = await filtersT('applied.removeA11y', { value: 'New with tags' });
    const { namespaceT } = await import('../i18n/i18n');
    const legacyConditionPill = namespaceT('browse')('filterBar.conditionA11y');
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(CategoryDetailScreen));
    });
    expect(findByA11yLabel(renderer.root, removeCondition).length).toBe(1);
    expect(findByA11yLabel(renderer.root, legacyConditionPill).length).toBe(0);
    await act(async () => { renderer.unmount(); });
  });

  it('filtered-empty states the absence once; the band above owns the only recovery', async () => {
    h.browseFilters.brands = ['Adidas'];
    h.listings = [listing({ brand: 'Nike' })];
    const noMatchTitle = await filtersT('noMatchTitle');
    const clearAllA11y = await filtersT('applied.clearAllA11y');
    const { namespaceT } = await import('../i18n/i18n');
    const browseAllCta = namespaceT('browse')('common:buttons.browseAll');
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(CategoryDetailScreen));
    });
    // The state block names the absence...
    const titles = renderer.root.findAll(
      (n) => typeof n.type === 'string' && n.children?.join('') === noMatchTitle,
    );
    expect(titles.length).toBe(1);
    // ...and the recovery exists exactly once — the band's Clear all. The
    // plain-empty "Browse all" CTA must not appear in a filtered absence.
    expect(findByA11yLabel(renderer.root, clearAllA11y).length).toBe(1);
    expect(findByA11yLabel(renderer.root, browseAllCta).length).toBe(0);
    await act(async () => { renderer.unmount(); });
  });
});