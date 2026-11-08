import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';
import type { ListingMediaRecord } from '../contracts/listingMedia';

const { measureCover } = vi.hoisted(() => ({ measureCover: vi.fn() }));
vi.mock('../utils/measuredMediaRatio', () => ({ useMeasuredMediaRatio: () => null, recordMeasuredMediaRatio: measureCover }));

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), success: vi.fn() }) }));
vi.mock('../hooks/useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: () => true }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (price: number) => `£${price}` }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../store/useStore', () => ({
  useStore: () => vi.fn(() => false),
}));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CardImage', props),
}));
vi.mock('../components/ImageEmptyGraphic', () => ({
  ImageEmptyGraphic: () => React.createElement('MissingImage'),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('CardButton', props),
}));
vi.mock('../components/AnimatedHeart', () => ({ AnimatedHeart: () => null }));
vi.mock('../components/product/SustainabilityBadge', () => ({ SustainabilityBadge: () => null }));
vi.mock('../components/StaggeredGridEntrance', () => ({
  StaggeredItem: ({ children }: { children: React.ReactNode }) => children,
}));
// ProductDiscoveryTile paints its DEP-008 bottom scrim with expo-linear-gradient;
// the native gradient view has no test-renderer host, so stub it like the
// image primitives above.
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
import { ProductCard, ProductDiscoveryTile } from '../components/ProductCard';

const listing = (id: string, image: string): Listing => ({
  id, sellerId: 'seller', title: 'Wool jumper', brand: null, size: null,
  condition: 'Good', price: 30, images: [image], likes: 0,
  category: 'clothing', description: 'Wool jumper',
});
const onPress = vi.fn();

describe('ProductCard recycled media', () => {
  it('inspects actual photos in discovery, retains open/preview and resets the recycled pager', async () => {
    const open = vi.fn(); const preview = vi.fn(); const save = vi.fn();
    const item = { ...listing('a', 'cover.jpg'), images: ['cover.jpg', 'back.jpg', 'cover.jpg', 'clip.mp4'] };
    let tree!: TestRenderer.ReactTestRenderer;
    const render = (id: string) => <ProductDiscoveryTile item={{ ...item, id }} downscaleWidth={180}
      onPress={open} onLongPress={preview} onSaveToggle={save} />;
    await act(async () => { tree = TestRenderer.create(render('a')); });
    const pager = () => tree.root.findByType('FlatList' as React.ElementType);
    expect(pager().props.data.map((photo: { uri: string }) => photo.uri)).toEqual(['cover.jpg', 'back.jpg']);
    expect(pager().props.getItemLayout(null, 1)).toEqual({ length: 180, offset: 180, index: 1 });
    expect(tree.root.findByType('CardButton' as React.ElementType).props.accessible).toBe(false);
    await act(async () => pager().props.onViewableItemsChanged({ viewableItems: [{ index: 1, isViewable: true }] }));
    expect(pager().props.accessibilityValue.now).toBe(2);

    let photo!: TestRenderer.ReactTestRenderer;
    await act(async () => { photo = TestRenderer.create(pager().props.renderItem({ item: pager().props.data[0], index: 0 })); });
    const press = photo.root.findByType('Pressable' as React.ElementType);
    const event = { stopPropagation: vi.fn() };
    await act(async () => press.props.onPress(event));
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    await act(async () => press.props.onLongPress(event));
    expect(preview).toHaveBeenCalledOnce();
    expect(pager().props.accessibilityActions).toContainEqual({ name: 'longpress', label: 'Listing actions' });
    await act(async () => pager().props.onAccessibilityAction({ nativeEvent: { actionName: 'longpress' } }));
    expect(preview).toHaveBeenCalledTimes(2);
    await act(async () => photo.root.findByType('CardImage' as React.ElementType).props.onLoad({ source: { width: 800, height: 1000 } }));
    expect(measureCover).toHaveBeenCalledWith('a', 800, 1000);
    await act(async () => tree.update(render('b')));
    expect(pager().props.accessibilityValue.now).toBe(1);
    await act(async () => { tree.unmount(); photo.unmount(); });
  });

  it('deduplicates delivery aliases and excludes opaque videos using canonical media metadata', async () => {
    const record = (uri: string, overrides: Partial<ListingMediaRecord> = {}): ListingMediaRecord => ({
      id: uri, uri, url: uri, kind: 'image', sortOrder: 0, width: 1000, height: 1200,
      focalPoint: null, poster: null, posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [], ...overrides,
    });
    const item = { ...listing('a', 'cover.jpg'), images: ['cover.jpg', 'alias.jpg', 'opaque-video', 'back.jpg'],
      media: [record('cover.jpg', { url: 'alias.jpg' }), record('opaque-video', { kind: 'video' }),
        record('back.jpg', { blurhash: 'back-hash', focalPoint: { x: 0.2, y: 0.7 } })] };
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<ProductDiscoveryTile item={item} downscaleWidth={180} onPress={vi.fn()} />); });
    const pager = tree.root.findByType('FlatList' as React.ElementType);
    expect(pager.props.data.map((photo: { uri: string }) => photo.uri)).toEqual(['cover.jpg', 'back.jpg']);
    expect(pager.props.data[1]).toMatchObject({ blurhash: 'back-hash', focalPoint: { x: 0.2, y: 0.7 } });
    let photo!: TestRenderer.ReactTestRenderer;
    await act(async () => { photo = TestRenderer.create(pager.props.renderItem({ item: pager.props.data[1], index: 1 })); });
    expect(photo.root.findByType('CardImage' as React.ElementType).props.onLoad).toBeUndefined();
    await act(async () => { tree.unmount(); photo.unmount(); });
  });

  it('shows a failure for the failed source and loads the next listing without remounting', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<ProductCard item={listing('a', 'https://img.test/a.jpg')} onPress={onPress} />);
    });
    const image = renderer.root.findByType('CardImage' as React.ElementType);
    const failFirstRequest = image.props.onError;
    await act(async () => failFirstRequest());
    expect(renderer.root.findAllByType('MissingImage' as React.ElementType)).toHaveLength(1);

    await act(async () => {
      renderer.update(<ProductCard item={listing('b', 'https://img.test/b.jpg')} onPress={onPress} />);
    });
    expect(renderer.root.findByType('CardImage' as React.ElementType).props.uri).toBe('https://img.test/b.jpg');
    expect(renderer.root.findAllByType('MissingImage' as React.ElementType)).toHaveLength(0);
    // A late failure from the previous request cannot hide the new source.
    await act(async () => failFirstRequest());
    expect(renderer.root.findByType('CardImage' as React.ElementType).props.uri).toBe('https://img.test/b.jpg');
    await act(async () => renderer.unmount());
  });
});
