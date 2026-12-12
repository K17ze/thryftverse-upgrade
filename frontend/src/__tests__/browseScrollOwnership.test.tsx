import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { BrowseResults } from '../components/browse/BrowseResults';
import { createBrowseStyles } from '../components/browse/browseStyles';

vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: vi.fn() }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../components/discover/PinterestMasonryGrid', () => ({
  PinterestMasonryGrid: (props: Record<string, unknown>) => React.createElement('grid', props,
    props.listHeaderComponent as React.ReactNode, props.listEmptyComponent as React.ReactNode),
}));
vi.mock('../components/EmptyState', () => ({ EmptyState: (props: Record<string, unknown>) => React.createElement('empty-state', props) }));
vi.mock('../components/skeletons/MasonrySkeleton', () => ({ MasonrySkeleton: (props: Record<string, unknown>) => React.createElement('skeleton', props) }));
vi.mock('../components/RefreshIndicator', () => ({ RefreshIndicator: () => null }));
vi.mock('../platform/product/openProductDetail', () => ({ openProductDetail: vi.fn() }));

const listing = { id: 'real-listing', title: 'Coat', brand: null, size: null, condition: 'Very good' as const, sellerId: 'seller', price: 40, images: [], likes: 0, category: 'Outerwear', description: '', status: 'active' as const };
const defaults: React.ComponentProps<typeof BrowseResults> = {
  styles: createBrowseStyles(LIGHT_COLORS), colors: LIGHT_COLORS,
  scrollY: { value: 0 } as React.ComponentProps<typeof BrowseResults>['scrollY'],
  refreshing: false, onRefresh: vi.fn(), backendLoading: false, showSkeleton: false,
  backendError: null, lastError: null, displayListings: [listing], hasAnyFiltering: false,
  categoryId: 'all', columns: 2, onClearFilters: vi.fn(), onRetryListings: vi.fn(),
  listHeaderComponent: React.createElement('header-control'), scrollRef: { current: null },
};
const grid = (tree: TestRenderer.ReactTestRenderer) => tree.root.findByType('grid' as never);

describe('browse scroll and recovery ownership', () => {
  it('keeps the same grid, controls and ref through populated, loading, failed and empty responses', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<BrowseResults {...defaults} />); });
    const owner = grid(tree);
    for (const state of [
      { backendLoading: true },
      { backendError: 'Network unavailable', displayListings: [] },
      { displayListings: [], hasAnyFiltering: true },
      { displayListings: [] },
      { displayListings: [listing] },
    ]) {
      await act(async () => tree.update(<BrowseResults {...defaults} {...state} />));
      expect(grid(tree)).toBe(owner);
      expect(grid(tree).props.scrollRef).toBe(defaults.scrollRef);
      expect(tree.root.findAllByType('header-control' as never)).toHaveLength(1);
      if (state.backendLoading || state.backendError || state.displayListings?.length === 0) {
        expect(grid(tree).props.items).toHaveLength(0);
        expect(grid(tree).props.listEmptyComponent).toBeTruthy();
      }
    }
    grid(tree).props.onScroll({ nativeEvent: { contentOffset: { y: 216 } } });
    expect(defaults.scrollY.value).toBe(216);
    await act(async () => tree.unmount());
  });

  it('requires explicit retry after page failure and keeps retry bound to the failed page', async () => {
    const next = vi.fn(); const retry = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<BrowseResults {...defaults} hasMore onEndReached={next} />); });
    grid(tree).props.onEndReached();
    expect(next).toHaveBeenCalledOnce();
    await act(async () => tree.update(<BrowseResults {...defaults} hasMore onEndReached={next} pageError="Network unavailable" onRetryPage={retry} />));
    expect(grid(tree).props.onEndReached).toBeUndefined();
    const retryControl = tree.root.findAllByProps({ accessibilityLabel: 'results.retryMore' }).find(node => typeof node.type === 'string')!;
    await act(async () => retryControl.props.onPress());
    expect(retry).toHaveBeenCalledOnce();
    expect(grid(tree).props.items).toHaveLength(1);
    await act(async () => tree.update(<BrowseResults {...defaults} backendLoading hasMore onEndReached={next} />));
    expect(grid(tree).props.onEndReached).toBeUndefined();
    await act(async () => tree.unmount());
  });

  it('lets a locally filtered empty page load or retry more items without claiming the search is complete', async () => {
    const next = vi.fn(); const retry = vi.fn(); const clear = vi.fn();
    const props = { ...defaults, displayListings: [], hasAnyFiltering: true, hasLoadedSignalSource: true, hasMore: true, onEndReached: next, onRetryPage: retry, onClearFilters: clear };
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<BrowseResults {...props} />); });
    let empty = tree.root.findByType('empty-state' as never);
    expect(empty.props.title).toBe('results.noMatchLoadedTitle');
    expect(empty.props.ctaLabel).toBe('results.loadMore');
    empty.props.onCtaPress();
    expect(next).toHaveBeenCalledOnce();
    empty.props.onSecondaryCtaPress();
    expect(clear).toHaveBeenCalledOnce();

    await act(async () => tree.update(<BrowseResults {...props} isLoadingMore />));
    empty = tree.root.findByType('empty-state' as never);
    expect(empty.props.subtitle).toBe('results.loadingMore');
    expect(empty.props.onCtaPress).toBeUndefined();

    await act(async () => tree.update(<BrowseResults {...props} pageError="offline" />));
    empty = tree.root.findByType('empty-state' as never);
    expect(empty.props.subtitle).toBe('results.moreUnavailable');
    empty.props.onCtaPress();
    expect(retry).toHaveBeenCalledOnce();

    await act(async () => tree.update(<BrowseResults {...props} hasMore={false} />));
    expect(tree.root.findByType('empty-state' as never).props.title).toBe('results.noMatchTitle');
    await act(async () => tree.unmount());
  });
});

