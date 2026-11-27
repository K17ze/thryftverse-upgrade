import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { HomeMasonryFeed, extractFeedImageUri, type FeedDataItem } from '../components/home/HomeMasonryFeed';
import { composeHomeFeed, firstViewableHomeClip, homeFeedPlaybackKey, isLookMarker, isSupportMarker } from '../presentation/homeFeedComposition';
import { useViewabilityPlayback } from '../hooks/useViewabilityPlayback';
import { toHomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';

vi.mock('@shopify/flash-list', () => ({ FlashList: (props: Record<string, unknown>) => React.createElement('feed-list', props) }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/discover/HomeDiscoveryCard', () => ({ HomeDiscoveryCard: (props: Record<string, unknown>) => React.createElement('product-card', props) }));
vi.mock('../components/home/HomeLookBreak', () => ({ HomeLookBreak: () => React.createElement('look-rail') }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('animated-pressable', props) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));

const product = toHomeDiscoveryItemVM({ id: 'product', sellerId: 'seller', title: 'Coat', price: 40, brand: null, condition: 'Good', size: null, category: 'Outerwear', images: ['coat.jpg', 'detail.jpg'], likes: 0, description: '' }, { currency: 'GBP', isSaved: false });

describe('home heterogeneous discovery composition', () => {
  it('puts discovery after the first products and does not let supporting content disguise an empty feed', () => {
    const products = Array.from({ length: 14 }, (_, index) => ({ ...product, id: `item-${index}`, routeId: `listing-${index}` }));
    const looks = [{ id: 'look', mediaUri: 'look.jpg' }];
    expect(composeHomeFeed([], looks, true)).toEqual([]);
    const feed = composeHomeFeed(products, looks, true);
    expect(feed.slice(0, 4)).toEqual(products.slice(0, 4));
    expect(isSupportMarker(feed[4])).toBe(true);
    expect(isLookMarker(feed[13])).toBe(true);
    expect(feed.filter(item => !isSupportMarker(item) && !isLookMarker(item))).toEqual(products);
    expect(composeHomeFeed(products, [], false)).toEqual(products);
    expect(composeHomeFeed(products.slice(0, 2), [], true).slice(0, 2)).toEqual(products.slice(0, 2));
  });
  it('renders supporting discovery as a full-width module while preserving product controls and types', async () => {
    const data: FeedDataItem[] = [product, { id: 'home-discovery-support', type: 'support' }];
    const open = vi.fn(); const peek = vi.fn(); const hide = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<HomeMasonryFeed
      feedOpacity={{ value: 1 } as React.ComponentProps<typeof HomeMasonryFeed>['feedOpacity']}
      data={data} contentContainerStyle={{}} onScroll={vi.fn()}
      supportingContent={React.createElement('stories-and-history')}
      gridTileWidth={170} windowWidth={360} formatPrice={() => '£40'}
      onTilePress={open} onTileLongPress={peek} onHideTile={hide} activePlaybackKey={null} />); });
    const grid = tree.root.findByType('feed-list' as never);
    expect(grid.props.getItemType(data[0])).toBe('listing');
    expect(grid.props.getItemType(data[1])).toBe('support');
    const layout: { span?: number } = {};
    grid.props.overrideItemLayout(layout, data[1]);
    expect(layout.span).toBe(2);
    expect(extractFeedImageUri(data[1])).toBeNull();
    let module!: TestRenderer.ReactTestRenderer;
    await act(async () => { module = TestRenderer.create(grid.props.renderItem({ item: data[1], index: 1 })); });
    expect(module.root.findAllByType('stories-and-history' as never)).toHaveLength(1);
    let card!: TestRenderer.ReactTestRenderer;
    await act(async () => { card = TestRenderer.create(grid.props.renderItem({ item: data[0], index: 0 })); });
    const productNode = card.root.findByType('product-card' as never);
    expect(productNode.props.item.gallery).toHaveLength(2);
    productNode.props.onPress('product'); productNode.props.onLongPress(product);
    expect(open).toHaveBeenCalledWith('product'); expect(peek).toHaveBeenCalledWith(product);
    productNode.props.onFeedOptions(product);
    expect(hide).toHaveBeenCalledWith(product);
    await act(async () => { tree.unmount(); module.unmount(); card.unmount(); });
  });
  it('keeps playback attached to an eligible clip across modules, reorders and cover edits', () => {
    const rail = { id: 'support', type: 'support' } as const;
    const clip: typeof product = { ...product, id: 'clip', isVideo: true, media: { uri: 'opaque-video', kind: 'video' } };
    const items = [product, rail, clip];
    const viewable = items.map((item, index) => ({ item, index, key: item.id, isViewable: true }));
    expect(firstViewableHomeClip(viewable, items)).toBe(homeFeedPlaybackKey(clip));
    expect(firstViewableHomeClip(viewable, [clip, product, rail])).toBeNull();
    expect(firstViewableHomeClip(viewable, [product, rail, { ...clip, media: { uri: 'edited', kind: 'video' } }])).toBeNull();
    expect(firstViewableHomeClip(viewable.slice(0, 2), items)).toBeNull();
  });

  it('waits for a settled clip and cancels pending playback when covered or replaced', async () => {
    vi.useFakeTimers();
    let tree: TestRenderer.ReactTestRenderer | undefined;
    let playback!: ReturnType<typeof useViewabilityPlayback>;
    function Harness({ enabled }: { enabled: boolean }) {
      playback = useViewabilityPlayback(enabled, 350);
      return null;
    }
    try {
      await act(async () => { tree = TestRenderer.create(<Harness enabled />); });
      expect(playback.viewabilityConfig).toEqual({ itemVisiblePercentThreshold: 60, minimumViewTime: 0 });
      await act(async () => playback.setCandidateKey('first'));
      await act(async () => { vi.advanceTimersByTime(200); });
      await act(async () => playback.setCandidateKey('second'));
      await act(async () => { vi.advanceTimersByTime(349); });
      expect(playback.activeKey).toBeNull();
      await act(async () => { vi.advanceTimersByTime(1); });
      expect(playback.activeKey).toBe('second');
      await act(async () => tree!.update(<Harness enabled={false} />));
      expect(playback.activeKey).toBeNull();
      await act(async () => tree!.update(<Harness enabled />));
      expect(playback.activeKey).toBeNull();
      await act(async () => playback.reset());
      await act(async () => { vi.advanceTimersByTime(350); });
      expect(playback.activeKey).toBeNull();
    } finally {
      await act(async () => tree?.unmount());
      vi.useRealTimers();
    }
  });
});
