import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';
import type { ListingMediaRecord } from '../contracts/listingMedia';
import { resolveServerListingMediaAspectRatio } from '../utils/listingMediaGeometry';
import { toHomeDiscoveryItemVM } from '../presentation/homeDiscoveryViewModel';
import { assembleDiscoveryFeed } from '../utils/discoveryFeedAssembly';

const { measureCover } = vi.hoisted(() => ({ measureCover: vi.fn() }));
vi.mock('../utils/measuredMediaRatio', () => {
  const measuredMediaRatioKey = (owner: string, ownerId: string, mediaId: string | null | undefined, uri: string | null | undefined) =>
    !ownerId || !uri?.trim() ? null : JSON.stringify(['rendered-cover', owner, ownerId, mediaId ?? null, uri]);
  const recordMeasuredMediaRatio: (key: string | null | undefined, width: unknown, height: unknown) => void =
    (key, width, height) => { if (!key) return; measureCover(key, width, height); };
  return {
    useMeasuredMediaRatio: () => null,
    recordMeasuredMediaRatio,
    measuredMediaRatioKey,
    // Same composition the real owner applies: no measurement key when the
    // caller already has an authoritative ratio.
    useMediaAspectRatio: ({ owner, ownerId, mediaId, uri, authoritative, reservation }: {
      owner: string; ownerId: string; mediaId?: string | null; uri?: string | null;
      authoritative?: number | null; reservation: number;
    }) => {
      const sourceUri = typeof uri === 'string' ? uri.trim() : '';
      const measurementKey = authoritative == null ? measuredMediaRatioKey(owner, ownerId, mediaId, sourceUri) : null;
      return {
        sourceUri,
        measurementKey,
        ratio: authoritative ?? reservation,
        onLoad: (event: { source: { width: number; height: number } }) => {
          recordMeasuredMediaRatio(measurementKey, event.source.width, event.source.height);
        },
      };
    },
  };
});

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
  resolveCachedImageSourceUri: (uri: string) => uri,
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
  it('does not borrow another image’s derivatives, placeholder or geometry for an unmatched cover', async () => {
    const otherImage: ListingMediaRecord = {
      id: 'other', uri: 'other.jpg', url: 'other.jpg', kind: 'image', sortOrder: 1,
      width: 1200, height: 800, focalPoint: { x: 0.1, y: 0.2 },
      poster: null, posterVerifiedAt: null, blurhash: 'other-hash', lqip: 'other-preview',
      derivatives: [{ variant: 'jpeg_400', url: 'other-400.jpg', width: 400, height: 267, format: 'jpeg', contentType: 'image/jpeg' }],
    };
    const item = { ...listing('a', 'cover.jpg'), media: [otherImage], mediaAspectRatio: 1.5, mediaWidth: 1200, mediaHeight: 800 };
    expect(resolveServerListingMediaAspectRatio(item)).toBeNull();
    const home = toHomeDiscoveryItemVM(item, { isSaved: false, currency: 'GBP' });
    expect(home.media.uri).toBe('cover.jpg');
    expect(home.media.derivatives).toBeUndefined();
    expect(home.media.blurhash).toBeUndefined();
    expect(home.media.lqip).toBeUndefined();
    expect(home.media.focalPoint).not.toEqual(otherImage.focalPoint);
    /* The two surfaces use opposite conventions on purpose: the feed unit's
       `aspectRatio` is width ÷ height (0.75 = 3:4 portrait), the home card's
       `mediaHeightRatio` is height ÷ width (900/1600 of the same image). */
    expect(home.mediaHeightRatio).toBeCloseTo(4 / 3);
    for (const element of [
      <ProductCard key="card" item={item} onPress={onPress} />,
      <ProductDiscoveryTile key="tile" item={item} downscaleWidth={180} onPress={onPress} />,
    ]) {
      let tree!: TestRenderer.ReactTestRenderer;
      await act(async () => { tree = TestRenderer.create(element); });
      const image = tree.root.findByType('CardImage' as React.ElementType);
      expect(image.props.uri).toBe('cover.jpg');
      expect(image.props.derivatives).toBeUndefined();
      expect(image.props.blurhash).toBeUndefined();
      expect(image.props.previewUri).toBeUndefined();
      expect(image.props.focalPoint).not.toEqual(otherImage.focalPoint);
      await act(async () => tree.unmount());
    }
  });

  it('uses the matching cover record even when a different image appears first', () => {
    const item = { ...listing('a', 'cover.jpg'), media: [
      { kind: 'image', uri: 'other.jpg', width: 1200, height: 800 },
      { kind: 'image', uri: 'canonical.jpg', url: 'cover.jpg', width: 600, height: 800 },
    ] };
    expect(resolveServerListingMediaAspectRatio(item)).toBe(0.75);
  });

  it('uses the first real still when a video has an opaque URL', async () => {
    const record = (uri: string, kind: 'image' | 'video', width: number, height: number): ListingMediaRecord => ({
      id: uri, uri, url: uri, kind, sortOrder: 0, width, height, focalPoint: null,
      poster: null, posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [],
    });
    const video = record('opaque-video', 'video', 1600, 900);
    const still = record('still.jpg', 'image', 600, 800);
    const item = { ...listing('a', video.uri), images: ['', video.uri, still.uri], media: [video, still] };
    expect(resolveServerListingMediaAspectRatio(item)).toBe(0.75);
    expect(assembleDiscoveryFeed([item], 2)[0]).toMatchObject({ mediaUri: 'still.jpg', aspectRatio: 0.75 });
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<ProductDiscoveryTile item={item} downscaleWidth={180} onPress={onPress} />); });
    expect(tree.root.findByType('CardImage' as React.ElementType).props.uri).toBe('still.jpg');
    await act(async () => tree.unmount());

    const videoOnly = { ...item, images: [video.uri], media: [video] };
    await act(async () => { tree = TestRenderer.create(<ProductDiscoveryTile item={videoOnly} downscaleWidth={180} onPress={onPress} />); });
    expect(tree.root.findAllByType('CardImage' as React.ElementType)).toHaveLength(0);
    await act(async () => tree.unmount());
  });

  it('reserves geometry for the displayed still instead of the first video', () => {
    const record = (uri: string, kind: 'image' | 'video', width: number | null, height: number | null): ListingMediaRecord => ({
      id: uri, uri, url: uri, kind, sortOrder: 0, width, height, focalPoint: null,
      poster: null, posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [],
    });
    const video = record('video-source', 'video', 1600, 900);
    const still = record('still.jpg', 'image', 600, 800);
    const item = { ...listing('a', video.uri), images: [video.uri, still.uri], media: [video, still],
      mediaAspectRatio: 1600 / 900, mediaWidth: 1600, mediaHeight: 900 };
    expect(resolveServerListingMediaAspectRatio(item)).toBe(0.75);
    expect(assembleDiscoveryFeed([item], 2)[0]).toMatchObject({ mediaUri: still.uri, aspectRatio: 0.75 });
    expect(toHomeDiscoveryItemVM(item, { isSaved: false, currency: 'GBP' }).mediaHeightRatio).toBeCloseTo(900 / 1600);
    expect(resolveServerListingMediaAspectRatio({ ...item, media: [video, { ...still, width: null, height: null }] })).toBeNull();
  });

  it('keys measured geometry to the rendered cover across Home and Discover, not the recycled listing id', async () => {
    const mediaRecord = (id: string, uri: string): ListingMediaRecord => ({
      id, uri, url: uri, kind: 'image', sortOrder: 0, width: null, height: null,
      focalPoint: null, poster: null, posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [],
    });
    const item = { ...listing('same-listing', 'old-cover.jpg'), media: [mediaRecord('old-media', 'old-cover.jpg')] };
    const home = toHomeDiscoveryItemVM(item, { isSaved: false, currency: 'GBP' });
    const firstKey = home.media.measurementKey;
    expect(firstKey).toBe(JSON.stringify(['rendered-cover', 'listing', 'same-listing', 'old-media', 'old-cover.jpg']));

    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<ProductDiscoveryTile item={item} downscaleWidth={180} onPress={onPress} />); });
    const firstImage = tree.root.findByType('CardImage' as React.ElementType);
    expect(firstImage.props.uri).toBe('old-cover.jpg');
    const lateOldLoad = firstImage.props.onLoad;

    const replacement = { ...item, images: ['new-cover.jpg'], media: [mediaRecord('new-media', 'new-cover.jpg')] };
    await act(async () => { tree.update(<ProductDiscoveryTile item={replacement} downscaleWidth={180} onPress={onPress} />); });
    const newImage = tree.root.findByType('CardImage' as React.ElementType);
    expect(newImage.props.uri).toBe('new-cover.jpg');
    const newKey = JSON.stringify(['rendered-cover', 'listing', 'same-listing', 'new-media', 'new-cover.jpg']);
    expect(newKey).not.toBe(firstKey);
    await act(async () => lateOldLoad({ source: { width: 800, height: 600 } }));
    expect(measureCover).toHaveBeenLastCalledWith(firstKey, 800, 600);
    await act(async () => newImage.props.onLoad({ source: { width: 600, height: 800 } }));
    expect(measureCover).toHaveBeenLastCalledWith(newKey, 600, 800);
    await act(async () => tree.unmount());
  });

  it('honours an explicit image kind even when the URI resembles a video', async () => {
    const still: ListingMediaRecord = {
      id: 'still', uri: 'cover.mp4', url: 'cover.mp4', kind: 'image', sortOrder: 0,
      width: 600, height: 800, focalPoint: null, poster: null, posterVerifiedAt: null,
      blurhash: null, lqip: null, derivatives: [],
    };
    const item = { ...listing('a', still.uri), media: [still] };
    expect(assembleDiscoveryFeed([item], 2)[0]).toMatchObject({ mediaUri: still.uri, aspectRatio: 0.75 });
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<ProductDiscoveryTile item={item} downscaleWidth={180} onPress={onPress} />); });
    const image = tree.root.findByType('CardImage' as React.ElementType);
    expect(image.props.uri).toBe(still.uri);
    expect(image.props.mediaKind).toBe('image');
    await act(async () => tree.unmount());
  });

  it('prefers a canonical cover URI over another record’s conflicting alias', async () => {
    const record = (id: string, uri: string, url: string, kind: 'image' | 'video', width: number, height: number): ListingMediaRecord => ({
      id, uri, url, kind, width, height, sortOrder: 0, focalPoint: null, poster: null,
      posterVerifiedAt: null, blurhash: null, lqip: null, derivatives: [],
    });
    const video = record('video', 'opaque-video', 'cover.jpg', 'video', 1600, 900);
    const still = record('still', 'cover.jpg', 'another-alias.jpg', 'image', 600, 800);
    const item = { ...listing('a', still.uri), media: [video, still], mediaAspectRatio: 1600 / 900 };
    expect(resolveServerListingMediaAspectRatio(item)).toBe(0.75);
    expect(assembleDiscoveryFeed([item], 2)[0]).toMatchObject({ mediaUri: still.uri, aspectRatio: 0.75 });
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<ProductDiscoveryTile item={item} downscaleWidth={180} onPress={onPress} />); });
    expect(tree.root.findByType('CardImage' as React.ElementType).props.mediaKind).toBe('image');
    await act(async () => tree.unmount());
  });

  it('keeps the full product card’s video source for a video-only listing', async () => {
    const item = { ...listing('a', 'opaque-video'), media: [{
      id: 'video', uri: 'opaque-video', url: 'opaque-video', kind: 'video', sortOrder: 0,
      width: 600, height: 800, focalPoint: null, poster: null, posterVerifiedAt: null, blurhash: null, lqip: null,
      derivatives: [{ variant: 'jpeg_400', url: 'poster.jpg', width: 400, height: 533, format: 'jpeg', contentType: 'image/jpeg' }],
    } as ListingMediaRecord] };
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<ProductCard item={item} onPress={onPress} />); });
    const image = tree.root.findByType('CardImage' as React.ElementType);
    expect(image.props.uri).toBe('opaque-video');
    expect(image.props.mediaKind).toBe('video');
    expect(image.props.derivatives).toBeUndefined();
    await act(async () => tree.unmount());
  });

  it('inspects actual photos in discovery, retains open/preview and resets the recycled pager', async () => {
    const open = vi.fn(); const preview = vi.fn(); const save = vi.fn();
    const item = { ...listing('a', 'cover.jpg'), images: ['cover.jpg', 'back.jpg', 'cover.jpg', 'clip.mp4'] };
    const homeKey = toHomeDiscoveryItemVM(item, { isSaved: false, currency: 'GBP' }).media.measurementKey;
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
    expect(homeKey).toBe(JSON.stringify(['rendered-cover', 'listing', 'a', null, 'cover.jpg']));
    expect(measureCover).toHaveBeenCalledWith(homeKey, 800, 1000);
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
