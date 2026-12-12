import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';
import type { ListingMediaRecord } from '../contracts/listingMedia';
import { toHomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';
import { HomeDiscoveryCard } from '../components/discover/HomeDiscoveryCard';
import { DiscoveryMediaPager } from '../components/discover/DiscoveryMediaPager';

const { toggleSaved, toggleLiked } = vi.hoisted(() => ({ toggleSaved: vi.fn(), toggleLiked: vi.fn() }));
vi.mock('../store/useStore', () => ({ useStore: (select: (state: { toggleWishlist: typeof toggleLiked; isWishlisted: () => boolean }) => unknown) => select({ toggleWishlist: toggleLiked, isWishlisted: () => false }) }));
vi.mock('../hooks/useProductSave', () => ({ useProductSave: () => ({ saved: false, pending: false, toggle: toggleSaved }) }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ success: vi.fn() }) }));
vi.mock('../services/promotionsApi', () => ({ recordPromotionClick: vi.fn() }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('tile-pressable', props) }));
vi.mock('../components/SharedTransitionView', () => ({ SharedTransitionView: (props: Record<string, unknown>) => React.createElement('shared-media', props) }));
vi.mock('../components/DoubleTapHeart', () => ({ DoubleTapHeart: (props: Record<string, unknown>) => React.createElement('double-tap', props) }));
vi.mock('../components/ui/SaveToCollectionModal', () => ({ SaveToCollectionModal: () => null }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../components/MediaPreview', () => ({ MediaPreview: (props: Record<string, unknown>) => React.createElement('media-preview', props) }));
const { prefetchImages, resolveImageSource } = vi.hoisted(() => ({ prefetchImages: vi.fn(() => Promise.resolve()), resolveImageSource: vi.fn((uri: string) => `${uri}?sized`) }));
vi.mock('../utils/imagePreloader', () => ({ preloadCriticalImages: prefetchImages }));
vi.mock('../components/CachedImage', () => ({ resolveCachedImageSourceUri: resolveImageSource }));
// HomeDiscoveryCard paints its DEP-008 bottom scrim with expo-linear-gradient;
// the native gradient view has no test-renderer host, so stub it.
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
const listing: Listing = { id: 'listing', sellerId: 'seller', title: 'Jacket', price: 40, brand: null, size: null, condition: 'Good', category: 'Outerwear', images: [], likes: 0, description: '' };
const options = { isSaved: false, currency: 'GBP' };
const record = (uri: string, overrides: Partial<ListingMediaRecord> = {}): ListingMediaRecord => ({ id: uri, uri, url: uri, kind: 'image', sortOrder: 0, width: 1000, height: 1400, focalPoint: null, poster: null, posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [], ...overrides });

describe('discovery photo inspection', () => {
  it('wires the pager into the real card, preserves open/save/peek and resets photos for recycled listings', async () => {
    const item = toHomeDiscoveryItemVM({ ...listing, images: ['cover.jpg', 'detail.jpg'] }, options);
    const open = vi.fn(); const peek = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    const render = (id: string) => <HomeDiscoveryCard item={{ ...item, id: `item_${id}`, routeId: id }} tileWidth={170} formatPrice={() => '£40'} onPress={open} onLongPress={peek} />;
    await act(async () => { tree = TestRenderer.create(render('first')); });
    const pager = () => tree.root.findByType('FlatList' as never);
    await act(async () => pager().props.onViewableItemsChanged({ viewableItems: [{ index: 1, isViewable: true }] }));
    expect(pager().props.accessibilityValue.now).toBe(2);
    await act(async () => pager().props.onAccessibilityTap());
    expect(open).toHaveBeenCalledWith('first', 'detail.jpg');
    const save = tree.root.findAllByProps({ accessibilityLabel: 'Save item' }).find(node => typeof node.type === 'string')!;
    const stopPropagation = vi.fn();
    await act(async () => save.props.onPress({ stopPropagation }));
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(toggleSaved).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    await act(async () => tree.root.findByType('tile-pressable' as never).props.onLongPress());
    expect(peek).toHaveBeenCalledWith(expect.objectContaining({ routeId: 'first' }));
    await act(async () => tree.update(render('second')));
    expect(pager().props.accessibilityValue.now).toBe(1);
    await act(async () => tree.unmount());
  });
  it('projects only real unique stills in listing order, preserving per-photo media metadata', () => {
    const detail = record('detail.jpg', { blurhash: 'real-hash', focalPoint: { x: 0.3, y: 0.4 } });
    const item = toHomeDiscoveryItemVM({ ...listing, images: ['cover.jpg', 'detail.jpg', 'cover.jpg', 'clip.mp4', 'opaque-video', ''], media: [record('cover.jpg'), detail, record('opaque-video', { kind: 'video' })] }, options);
    expect(item.gallery?.map(photo => photo.uri)).toEqual(['cover.jpg', 'detail.jpg']);
    expect(item.gallery?.[1]).toMatchObject({ blurhash: 'real-hash', focalPoint: { x: 0.3, y: 0.4 }, width: 1000, height: 1400 });
    expect(item.gallery?.[0].blurhash).toBeUndefined();
  });

  it('keeps video-first listings on the existing video path even for opaque delivery URLs', () => {
    const item = toHomeDiscoveryItemVM({ ...listing, images: ['opaque-video', 'poster.jpg'], media: [record('opaque-video', { kind: 'video', poster: 'verified-poster.jpg' })] }, options);
    expect(item.isVideo).toBe(true);
    expect(item.media.posterUri).toBe('verified-poster.jpg');
    expect(item.gallery).toBeUndefined();
    expect(item.media.measurementKey).toBeUndefined();
  });

  it('updates a legacy cover frame from its decoded dimensions and keeps the same geometry when revisited', async () => {
    const makeItem = (uri: string) => toHomeDiscoveryItemVM({ ...listing, id: 'decoded-home-cover', images: [uri] }, options);
    const render = (uri: string) => <HomeDiscoveryCard item={makeItem(uri)} tileWidth={168} formatPrice={() => '£40'} onPress={vi.fn()} onLongPress={vi.fn()} />;
    let tree!: TestRenderer.ReactTestRenderer;
    const frameHeight = () => tree.root.findAllByType('View' as never)
      .map(node => node.props.style?.[1]?.height).find(height => typeof height === 'number');
    await act(async () => { tree = TestRenderer.create(render('landscape-cover.jpg')); });
    expect(frameHeight()).toBe(224);
    await act(async () => tree.root.findByType('media-preview' as never).props.onLoad({ source: { width: 1200, height: 800 } }));
    expect(frameHeight()).toBe(112);
    await act(async () => tree.update(render('replacement-cover.jpg')));
    expect(frameHeight()).toBe(224);
    await act(async () => tree.update(render('landscape-cover.jpg')));
    expect(frameHeight()).toBe(112);
    await act(async () => tree.unmount());
  });

  it('keeps the title and feed menu as distinct actions outside the media press target', async () => {
    const item = toHomeDiscoveryItemVM({ ...listing, images: ['cover.jpg'], likes: 12, promoted: true, disclosure: 'Sponsored' }, options);
    const open = vi.fn();
    const showOptions = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<HomeDiscoveryCard item={item} tileWidth={170} formatPrice={() => '£40'} onPress={open}
        onLongPress={vi.fn()} onFeedOptions={showOptions} />);
    });
    const pressTargets = tree.root.findAllByType('tile-pressable' as never);
    const media = pressTargets[0];
    const menu = pressTargets.find(node => node.props.accessibilityLabel === 'hide.affordance')!;
    expect(media.findAllByProps({ accessibilityLabel: 'hide.affordance' })).toHaveLength(0);
    expect(media.findAllByProps({ accessibilityLabel: 'Save item' })).toHaveLength(0);
    expect(tree.root.findAllByProps({ accessibilityLabel: 'Save item' }).length).toBeGreaterThan(0);
    expect(media.props.accessibilityLabel).toContain('Sponsored');
    // The feed menu is a distinct action, and its 44pt target is derived from
    // the compact visible shape rather than drawn as a 48pt box that would
    // set every caption row's height (AGENTS.md §4 hit-area/visible-shape).
    expect(menu.props.style).toMatchObject({ width: 28, height: 28 });
    expect(menu.props.hitSlop).toBeGreaterThanOrEqual(8);
    menu.props.onPress();
    expect(showOptions).toHaveBeenCalledWith(item);
    expect(open).not.toHaveBeenCalled();
    const caption = tree.root.findAllByType('Pressable' as never).find(node => node.props.accessibilityLabel?.includes('Jacket, £40'))!;
    caption.props.onPress();
    expect(open).toHaveBeenCalledWith('listing');
    await act(async () => tree.unmount());
  });

  it('updates the page from visible items, fits the complete photo and exposes accessible paging/open actions', async () => {
    const open = vi.fn(); const scrollToIndex = vi.fn();
    const media = [{ uri: 'cover.jpg', kind: 'image' as const }, { uri: 'detail.jpg', kind: 'image' as const, blurhash: 'detail-hash' }];
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<DiscoveryMediaPager media={media} width={170} height={220} title="Jacket" onOpen={open} />, { createNodeMock: element => element.type === 'FlatList' ? { scrollToIndex } : null }); });
    const pager = () => tree.root.findByType('FlatList' as never);
    expect(pager().props.accessibilityLabel).toBe('Jacket, photo 1 of 2');
    const photo = pager().props.renderItem({ item: media[1], index: 1 });
    let pageTree!: TestRenderer.ReactTestRenderer;
    await act(async () => { pageTree = TestRenderer.create(photo); });
    expect(pageTree.root.findByType('media-preview' as never).props).toMatchObject({ uri: 'detail.jpg', mediaKind: 'image', contentFit: 'contain', blurhash: 'detail-hash', shouldPlay: false });
    // A tap can arrive before viewability settles. Open the tapped photo,
    // not the previous page retained by the viewability callback.
    await act(async () => pageTree.root.findByType('Pressable' as never).props.onPress({ stopPropagation: vi.fn() }));
    expect(open).toHaveBeenLastCalledWith('detail.jpg');
    open.mockClear();
    await act(async () => pager().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 1, animated: false });
    await act(async () => pager().props.onViewableItemsChanged({ viewableItems: [{ index: 1, isViewable: true }] }));
    expect(pager().props.accessibilityValue.now).toBe(2);
    await act(async () => pager().props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }));
    expect(scrollToIndex).toHaveBeenCalledOnce();
    await act(async () => pager().props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenLastCalledWith('detail.jpg');
    await act(async () => { tree.unmount(); pageTree.unmount(); });
  });

  it('prefetches a bounded next-photo window using the rendered derivative cache key', async () => {
    const media = [
      { uri: 'cover.jpg', kind: 'image' as const },
      { uri: 'detail.jpg', kind: 'image' as const, derivatives: [{ variant: 'jpeg_320', url: 'detail-small.jpg', width: 320, height: 420, format: 'jpeg', contentType: 'image/jpeg' }] },
      { uri: 'label.jpg', kind: 'image' as const },
      { uri: 'back.jpg', kind: 'image' as const },
    ];
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<DiscoveryMediaPager media={media} width={170} height={220} title="Jacket" onOpen={vi.fn()} />); });
    expect(resolveImageSource).toHaveBeenCalledWith('detail.jpg', expect.objectContaining({ downscaleWidth: 170, mediaKind: 'image' }));
    expect(prefetchImages).toHaveBeenLastCalledWith(['detail.jpg?sized', 'label.jpg?sized'], { priority: 'low', maxConcurrent: 2, cachePolicy: 'disk' });
    await act(async () => tree.root.findByType('FlatList' as never).props.onViewableItemsChanged({ viewableItems: [{ index: 1, isViewable: true }] }));
    expect(prefetchImages).toHaveBeenLastCalledWith(['label.jpg?sized', 'back.jpg?sized'], { priority: 'low', maxConcurrent: 2, cachePolicy: 'disk' });
    await act(async () => tree.unmount());
  });
});
