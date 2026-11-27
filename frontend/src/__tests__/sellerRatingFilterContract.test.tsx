/**
 * Seller-rating floor — filter-sheet UI, persisted state and the client-side
 * snapshot predicate.
 *
 * The floor is a strict facet: `null` is "any" (no constraint), and any real
 * floor excludes sellers with no rating, because "no rating" is not a good
 * rating. The server applies exactly that predicate on /search/listings; the
 * local browse snapshot mirrors it here.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Rendering surface ──────────────────────────────────────────────────────
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('./reactNativeTestSurface');
  return { AnimatedPressable: Pressable };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
// The screen module imports the feature-flag + telemetry boundaries at module
// scope even though this suite only mounts the seller-rating section.
vi.mock('../analytics', () => ({
  useFeatureFlag: () => false,
  identifyUser: vi.fn(),
  resetIdentity: vi.fn(),
}));
vi.mock('../analytics/track', () => ({ track: vi.fn() }));

// Selector-driven store fake — the browse filter-status hook reads through it.
const store = vi.hoisted(() => ({
  browseFilters: {
    query: '',
    sort: 'Recommended',
    brands: [] as string[],
    sizes: [] as string[],
    condition: 'Any',
    priceMin: null as number | null,
    priceMax: null as number | null,
    openToOffers: false,
    minSellerRating: null as number | null,
  } as BrowseFilterState,
  updateBrowseFilters: vi.fn(),
}));
vi.mock('../store/useStore', () => {
  const useStore: any = (selector: (state: typeof store) => unknown) => selector(store);
  useStore.getState = () => store;
  return { useStore };
});
vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => ({
    listings: [],
    source: 'api',
    isSyncing: false,
    lastError: null,
    refreshListings: vi.fn(),
  }),
}));
vi.mock('../context/TaxonomyContext', () => ({
  useTaxonomy: () => ({ brands: [], conditions: [] }),
}));
import { DEFAULT_BROWSE_FILTERS } from '../store/browseFilterContexts';
import {
  SELLER_RATING_ANY,
  SELLER_RATING_FOUR_POINT_EIGHT_STARS,
  SELLER_RATING_FOUR_STARS,
  SELLER_RATING_OPTIONS,
  SellerRatingSection,
} from '../screens/FilterScreen';
import { useFilterScreenState } from '../hooks/filters/useFilterScreenState';
import { useBrowseListings } from '../hooks/browse/useBrowseListings';
import { useFilterResultCount } from '../hooks/filters/useFilterResultCount';
import { useBrowseFilterStatus } from '../hooks/browse/useBrowseFilterStatus';
import type { BrowseFilterState } from '../store/useStore';
import type { Listing } from '../domain/listing';
import type { DynamicSignalChip } from '../services/algorithmicSignalsService';

const ALL_SIGNAL: DynamicSignalChip = {
  id: 'all', label: 'All', filterKey: 'all', kind: 'all', score: 0, isPersonalized: false };

// ── Fixtures ───────────────────────────────────────────────────────────────
const listing = (id: string, rating: number | null | undefined): Listing => ({
  id,
  title: `Listing ${id}`,
  brand: 'Nike',
  size: 'M',
  condition: 'Good',
  price: 40,
  images: [],
  likes: 0,
  sellerId: 'seller-1',
  seller: {
    id: 'seller-1',
    username: 'seller',
    avatar: null,
    rating: rating ?? null,
    reviewCount: null,
  },
  category: 'men',
  description: '',
});

const UNRATED: Listing = {
  ...listing('unrated', null),
  seller: { id: 'seller-1', username: 'seller', avatar: null },
};

const LISTINGS = [
  listing('rated-4.9', 4.9),
  listing('rated-4.8', 4.8),
  listing('rated-4.2', 4.2),
  UNRATED,
];

function renderProbe<T>(useHook: () => T): { read: () => T; unmount: () => void } {
  let captured!: T;
  function Probe() {
    captured = useHook();
    return null;
  }
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(React.createElement(Probe));
  });
  return { read: () => captured, unmount: () => act(() => tree.unmount()) };
}

const isHost = (node: TestRenderer.ReactTestInstance, name: string) =>
  typeof node.type === 'string' && node.type === name;

// ── Defaults ───────────────────────────────────────────────────────────────
describe('minSellerRating state defaults', () => {
  it('defaults to null — no floor, so unfiltered browse stays unfiltered', () => {
    expect(DEFAULT_BROWSE_FILTERS.minSellerRating).toBeNull();
    expect(DEFAULT_BROWSE_FILTERS.openToOffers).toBe(false);
  });
});

// ── Section rendering + writes ─────────────────────────────────────────────
describe('SellerRatingSection', () => {
  const render = (value: number | null, onChange = vi.fn()) => {
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <SellerRatingSection expanded onToggle={() => {}} value={value} onChange={onChange} />,
      );
    });
    return tree;
  };

  const radios = (tree: TestRenderer.ReactTestRenderer) =>
    tree.root.findAll((node) =>
      isHost(node, 'Pressable') &&
      node.props.accessibilityRole === 'radio');

  it('renders exactly the real options — Any plus the rated floors', () => {
    const tree = render(null);
    expect(radios(tree).map((node) => node.props.accessibilityLabel)).toEqual([
      'Any seller rating',
      'Seller rating 4 out of 5 or higher',
      'Seller rating 4.8 out of 5 or higher',
    ]);
    expect(SELLER_RATING_OPTIONS.map((option) => option.value)).toEqual([null, 4, 4.8]);
    act(() => tree.unmount());
  });

  it('writes the option value — never a label — when a row is pressed', () => {
    const onChange = vi.fn();
    const tree = render(null, onChange);

    const fourPointEight = tree.root.find((node) =>
      isHost(node, 'Pressable') &&
      node.props.accessibilityLabel === 'Seller rating 4.8 out of 5 or higher');
    act(() => fourPointEight.props.onPress());
    expect(onChange).toHaveBeenLastCalledWith(4.8);

    const four = tree.root.find((node) =>
      isHost(node, 'Pressable') &&
      node.props.accessibilityLabel === 'Seller rating 4 out of 5 or higher');
    act(() => four.props.onPress());
    expect(onChange).toHaveBeenLastCalledWith(4);

    const any = tree.root.find((node) =>
      isHost(node, 'Pressable') &&
      node.props.accessibilityLabel === 'Any seller rating');
    act(() => any.props.onPress());
    expect(onChange).toHaveBeenLastCalledWith(null);

    act(() => tree.unmount());
  });

  it('marks only the selected option checked and says unrated sellers are hidden', () => {
    const tree = render(4.8);
    const checked = radios(tree).filter((node) => node.props.accessibilityState?.checked === true);
    expect(checked).toHaveLength(1);
    expect(checked[0].props.accessibilityLabel).toBe('Seller rating 4.8 out of 5 or higher');

    const note = tree.root.findAll((node) =>
      isHost(node, 'Text') &&
      node.props.children === 'Sellers without a rating aren’t shown.');
    expect(note).toHaveLength(1);
    act(() => tree.unmount());
  });
});

// ── Sheet active-count + clear-all ─────────────────────────────────────────
describe('useFilterScreenState — the floor participates in active-count and clear-all', () => {
  it('counts the floor and clears it with the rest of the draft', () => {
    const state = renderProbe(() => useFilterScreenState(DEFAULT_BROWSE_FILTERS));
    expect(state.read().sellerRating).toBeNull();
    expect(state.read().activeFilterCount).toBe(0);
    expect(state.read().hasActiveSelection).toBe(false);

    act(() => state.read().setSellerRating(SELLER_RATING_FOUR_POINT_EIGHT_STARS));
    expect(state.read().activeFilterCount).toBe(1);
    expect(state.read().hasActiveSelection).toBe(true);

    act(() => state.read().handleClear());
    expect(state.read().sellerRating).toBeNull();
    expect(state.read().activeFilterCount).toBe(0);
    expect(state.read().hasActiveSelection).toBe(false);
    state.unmount();
  });

  it('seeds the draft from the persisted floor', () => {
    const state = renderProbe(() =>
      useFilterScreenState({ ...DEFAULT_BROWSE_FILTERS, minSellerRating: SELLER_RATING_FOUR_STARS }));
    expect(state.read().sellerRating).toBe(SELLER_RATING_FOUR_STARS);
    expect(state.read().activeFilterCount).toBe(1);
    state.unmount();
  });
});

// ── Local snapshot predicate ───────────────────────────────────────────────
describe('useBrowseListings — local seller-rating predicate', () => {
  const readLocal = (minSellerRating: number | null) => {
    const probe = renderProbe(() => useBrowseListings({
      listings: LISTINGS,
      backendListings: null,
      browseFilters: { ...DEFAULT_BROWSE_FILTERS, minSellerRating },
      categoryId: 'all',
      title: 'All',
      activeSignal: ALL_SIGNAL,
    }));
    return probe;
  };

  it('excludes unrated sellers and rated sellers below the floor', () => {
    const probe = readLocal(4.8);
    expect(probe.read().displayListings.map((item) => item.id)).toEqual(['rated-4.9', 'rated-4.8']);
    probe.unmount();
  });

  it('compares rated sellers against a lower floor', () => {
    const probe = readLocal(4);
    expect(probe.read().displayListings.map((item) => item.id)).toEqual([
      'rated-4.9', 'rated-4.8', 'rated-4.2',
    ]);
    probe.unmount();
  });

  it('does not constrain the snapshot when no floor is set', () => {
    const probe = readLocal(null);
    expect(probe.read().displayListings.map((item) => item.id)).toEqual([
      'rated-4.9', 'rated-4.8', 'rated-4.2', 'unrated',
    ]);
    probe.unmount();
  });
});

// ── Result count ───────────────────────────────────────────────────────────
describe('useFilterResultCount — counts the floor the same way', () => {
  const countFor = (minSellerRating: number | null): ReturnType<typeof useFilterResultCount> => {
    const probe = renderProbe(() => useFilterResultCount({
      listings: LISTINGS,
      categoryId: 'search',
      query: '',
      selectedBrands: [],
      selectedSizes: [],
      selectedCondition: 'Any',
      priceMin: '',
      priceMax: '',
      openToOffers: false,
      minSellerRating,
    }));
    const count = probe.read();
    probe.unmount();
    return count;
  };

  it('excludes unrated sellers even at floor 0 and matches the local grid', () => {
    expect(countFor(4.8)).toBe(2);
    expect(countFor(4)).toBe(3);
    expect(countFor(0)).toBe(3);
    expect(countFor(null)).toBe(4);
  });
});

// ── Browse-surface applied state ───────────────────────────────────────────
describe('useBrowseFilterStatus — the floor is an applied filter', () => {
  beforeEach(() => {
    store.browseFilters = { ...DEFAULT_BROWSE_FILTERS };
    store.updateBrowseFilters.mockReset();
  });

  it('marks a rating-only filter as active and includes it in clear-all', () => {
    store.browseFilters = { ...DEFAULT_BROWSE_FILTERS, minSellerRating: SELLER_RATING_FOUR_STARS };
    const probe = renderProbe(() => useBrowseFilterStatus(store.browseFilters, store.updateBrowseFilters));
    expect(probe.read().hasActiveFilters).toBe(true);
    expect(probe.read().hasAnyFiltering).toBe(true);

    act(() => probe.read().handleClearFilters());
    expect(store.updateBrowseFilters).toHaveBeenCalledWith(
      expect.objectContaining({ minSellerRating: SELLER_RATING_ANY }),
    );
    probe.unmount();
  });
});
