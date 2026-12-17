import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import { HomeMasonryFeed, extractFeedImageUri, type FeedDataItem } from '../components/home/HomeMasonryFeed';
import { composeHomeFeed, firstViewableHomeClip, homeFeedPlaybackKey, isLookItem, isLookMarker, isSupportMarker, mergeFeedByRecency, toHomeLookItemVM } from '../presentation/homeFeedComposition';
import { useViewabilityPlayback } from '../hooks/useViewabilityPlayback';
import { toHomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';
import type { LookApiItem } from '../services/looksApi';

vi.mock('@shopify/flash-list', () => ({ FlashList: (props: Record<string, unknown>) => React.createElement('feed-list', props) }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/discover/HomeDiscoveryCard', () => ({ HomeDiscoveryCard: (props: Record<string, unknown>) => React.createElement('product-card', props) }));
vi.mock('../components/home/HomeLookBreak', () => ({ HomeLookBreak: () => React.createElement('look-rail') }));
vi.mock('../components/look/LookMasonryTile', () => ({ LookMasonryTile: (props: Record<string, unknown>) => React.createElement('look-tile', props) }));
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

describe('Following tab union lane — looks interleaved with listings', () => {
  const look = (id: string, createdAt: string): LookApiItem => ({
    id, creatorId: 'creator-1',
    creator: { id: 'creator-1', username: 'creator1', avatar: null },
    title: id, caption: '', mediaUrl: `https://cdn.test/${id}.jpg`,
    mediaType: 'image', visibility: 'public', status: 'published',
    createdAt, tags: [], likeCount: 0, commentCount: 0, saveCount: 0,
    likedByViewer: false, savedByViewer: false,
  });

  it('interleaves the two sources by createdAt DESC — recency decides, not lane', () => {
    // Both sources arrive newest-first within themselves; the merge
    // interleaves them so a newer look outranks an older listing.
    const listings = [
      { item: { id: 'l1' }, at: '2026-12-03T00:00:00Z' },
      { item: { id: 'l2' }, at: '2026-12-01T00:00:00Z' },
    ];
    const looks = [
      { item: { id: 'k1' }, at: '2026-12-04T00:00:00Z' },
      { item: { id: 'k2' }, at: '2026-12-02T00:00:00Z' },
    ];
    expect(mergeFeedByRecency(listings, looks)).toEqual([
      { id: 'k1' }, { id: 'l1' }, { id: 'k2' }, { id: 'l2' },
    ]);
  });

  it('sorts rows with a missing or unparseable timestamp last and keeps source order on ties', () => {
    const merged = mergeFeedByRecency(
      [{ item: 'listed', at: null }, { item: 'dated', at: '2026-12-01T00:00:00Z' }],
      [{ item: 'junk', at: 'not-a-date' }, { item: 'tie-listing', at: '2026-12-01T00:00:00Z' }],
    );
    // The junk row sorts last (0 epoch), the dated rows lead, and the tie
    // keeps source order — listings ahead of looks (Array#sort is stable).
    expect(merged).toEqual(['dated', 'tie-listing', 'listed', 'junk']);
  });

  it('namespaces the look VM id so a keyset repeat cannot collide with a listing key', () => {
    const vm = toHomeLookItemVM(look('abc', '2026-12-01T00:00:00Z'));
    expect(vm.id).toBe('look_abc');
    expect(vm.type).toBe('look-item');
    expect(isLookItem(vm)).toBe(true);
    expect(isLookMarker(vm)).toBe(false);
    // The listing tile's key namespace is untouched.
    expect(isLookItem(product)).toBe(false);
  });

  it('a look tile never claims playback and prefetches its still cover', () => {
    const vm = toHomeLookItemVM(look('abc', '2026-12-01T00:00:00Z'));
    // The regression this guards: homeFeedPlaybackKey reads item.media, which
    // a look tile does not carry — without the guard it throws on every
    // viewability pass over the Following tab.
    expect(homeFeedPlaybackKey(vm)).toBeNull();
    expect(extractFeedImageUri(vm)).toBe('https://cdn.test/abc.jpg');

    const videoLook = toHomeLookItemVM({
      ...look('vid', '2026-12-01T00:00:00Z'),
      mediaType: 'video',
      mediaUrl: 'https://cdn.test/vid.m3u8',
      posterUrl: 'https://cdn.test/vid-poster.jpg',
    });
    expect(homeFeedPlaybackKey(videoLook)).toBeNull();
    // A video look's tile renders the poster — the m3u8 is never the key.
    expect(extractFeedImageUri(videoLook)).toBe('https://cdn.test/vid-poster.jpg');
  });

  it('the masonry renders a look item as one-cell tile and routes its press', async () => {
    const vm = toHomeLookItemVM(look('abc', '2026-12-01T00:00:00Z'));
    const openLook = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<HomeMasonryFeed
        feedOpacity={{ value: 1 } as React.ComponentProps<typeof HomeMasonryFeed>['feedOpacity']}
        data={[vm]} contentContainerStyle={{}} onScroll={vi.fn()}
        gridTileWidth={170} windowWidth={360} formatPrice={() => '£40'}
        onTilePress={vi.fn()} onLookTilePress={openLook} onTileLongPress={vi.fn()}
        onHideTile={vi.fn()} activePlaybackKey={null} />);
    });
    const grid = tree.root.findByType('feed-list' as never);
    expect(grid.props.getItemType(vm)).toBe('look-item');
    const layout: { span?: number } = {};
    grid.props.overrideItemLayout(layout, vm);
    // A single look occupies one row cell — not the full span the rails take.
    expect(layout.span).toBe(1);

    let tile!: TestRenderer.ReactTestRenderer;
    await act(async () => { tile = TestRenderer.create(grid.props.renderItem({ item: vm, index: 0 })); });
    const lookNode = tile.root.findByType('look-tile' as never);
    expect(lookNode.props.look.id).toBe('abc');
    expect(lookNode.props.tileWidth).toBe(170);
    lookNode.props.onPress('abc');
    expect(openLook).toHaveBeenCalledWith('abc');
    await act(async () => { tree.unmount(); tile.unmount(); });
  });
});
