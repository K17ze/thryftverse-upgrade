/**
 * Regression tests for audit-2026-09-28 findings 18, 19 and 20 —
 * discovery media integrity in PinterestMasonryGrid.
 *
 *   18 (P1): non-listing media units (look / poster / moodboard covers)
 *     rendered through bare ExpoImage with no onError or placeholder, so a
 *     failed decode left the parent's neutral fill carrying the whole tile.
 *     Every feed unit now decodes through the app's shared `CachedImage`, with
 *     the feed's own authored unavailable-media state supplied through its
 *     `fallback` slot: a missing or failed source keeps the authored frame and
 *     shows a quiet media-unavailable glyph — never a blank rect, never
 *     unrelated stock imagery, and never a second image component drifting out
 *     of step with the first.
 *   19 (P2): creator verification glyphs used `colors.brand` (near-black in
 *     the light theme) over a dark scrim — unreadable over imagery. They now
 *     use the media-overlay foreground role (colors.mediaOverlayText).
 *   20 (P2): the reduced-motion preference was read and discarded; media
 *     transitions were fixed at 160ms. Under reduced motion the swap is
 *     instant (transition 0).
 *
 * The grid renders through the real PinterestMasonryGrid component tree with
 * FlashList / expo-image / theme mocked at the module boundary, so the
 * assertions exercise real renderUnit + tile logic (same convention as
 * discoveryFailureAttribution.test.tsx).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import type { DiscoveryFeedUnit } from '../contracts/discoveryFeedUnit';
import { LIGHT_COLORS } from '../constants/colors';
import { Motion } from '../theme/motionTokens';

// ── Shared mutable harness ──
const h = vi.hoisted(() => ({
  reducedMotion: false,
}));

vi.mock('../hooks/useReducedMotion', () => ({
  useReducedMotion: () => h.reducedMotion,
}));

vi.mock('../theme/ThemeContext', () => ({
  // The real light palette: brand is near-black (#111111) while
  // mediaOverlayText is always light — the contrast finding 19 depends on.
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));

// The global setup mock only provides `default`; the grid uses the named
// `Image` export. Rendered as a host 'ExpoImage' node so tests can read
// props and fire onError/onLoad.
vi.mock('expo-image', () => {
  const React = require('react');
  return {
    Image: React.forwardRef((props: any, ref: any) =>
      React.createElement('ExpoImage', { ref, ...props })),
  };
});

vi.mock('expo-linear-gradient', () => {
  const React = require('react');
  return { LinearGradient: (props: any) => React.createElement('LinearGradient', props) };
});

// FlashList renders every item through the real renderItem so the unit
// tiles mount in the test tree.
vi.mock('@shopify/flash-list', () => {
  const React = require('react');
  return {
    FlashList: (props: any) =>
      React.createElement(
        'FlashList',
        props,
        props.ListHeaderComponent,
        (props.data ?? []).length === 0 ? props.ListEmptyComponent : null,
        (props.data ?? []).map((item: any, index: number) =>
          React.createElement(
            React.Fragment,
            { key: item.id ?? index },
            props.renderItem?.({ item, index }))),
      ),
  };
});

// Listing tiles are out of scope for these findings — stub the tile so the
// heavy ProductCard import chain (CachedImage, price/haptic hooks) never
// loads.
vi.mock('../components/ProductCard', () => {
  const React = require('react');
  return {
    ProductDiscoveryTile: (props: any) => React.createElement('ProductDiscoveryTile', props),
  };
});

// The feed renders through the real CachedImage. It used to be stubbed here
// because the tiles had their own image component; now they share the app's
// decoder, and that shared decoder is exactly what these tests need to see
// working (its placeholder precedence, its error state, its reset on a new
// source).

vi.mock('../components/skeletons/MasonrySkeleton', () => ({
  MasonrySkeleton: () => null,
}));
vi.mock('../components/flagship/skeleton/PremiumSkeletonTile', () => ({
  PremiumSkeletonTile: () => null,
}));
vi.mock('../components/EmptyState', () => ({
  EmptyState: () => null,
}));
vi.mock('../utils/imagePreloader', () => ({
  preloadCriticalImages: vi.fn(),
}));
import { PinterestMasonryGrid } from '../components/discover/PinterestMasonryGrid';

// ── Fixtures ──
const lookUnit = (over: Record<string, unknown> = {}): DiscoveryFeedUnit =>
  ({
    id: 'look:1',
    type: 'look',
    look: {
      id: 'look-1',
      creator: { username: 'ana', verified: true },
    },
    title: 'Summer fit',
    coverImageUri: 'https://img.test/look-1.jpg',
    aspectRatio: 0.8,
    itemIds: ['l1'],
    ...over,
  }) as unknown as DiscoveryFeedUnit;

const posterUnit = (over: Record<string, unknown> = {}): DiscoveryFeedUnit =>
  ({
    id: 'poster:1',
    type: 'poster',
    story: {
      id: 'story-1',
      creator: { username: 'bob', isVerified: true },
    },
    coverUri: 'https://img.test/poster-1.jpg',
    aspectRatio: 0.5625,
    ...over,
  }) as unknown as DiscoveryFeedUnit;

const moodboardUnit = (over: Record<string, unknown> = {}): DiscoveryFeedUnit =>
  ({
    id: 'moodboard:1',
    type: 'moodboard',
    moodboard: {
      id: 'mb-1',
      title: 'Autumn tones',
      curator: 'Studio K',
      items: [
        { imageUri: 'https://img.test/mb-a.jpg' },
        { imageUri: 'https://img.test/mb-b.jpg' },
      ],
    },
    coverUri: 'https://img.test/mb-cover.jpg',
    aspectRatio: 1.6,
    ...over,
  }) as unknown as DiscoveryFeedUnit;

const renderGrid = async (items: DiscoveryFeedUnit[], props: Record<string, unknown> = {}) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<PinterestMasonryGrid items={items} {...props} />);
  });
  return renderer;
};

const findImages = (root: TestRenderer.ReactTestInstance) =>
  root.findAll((n) => n.type === ('ExpoImage' as unknown));

// Host nodes only: the string-component mocks mean findAll matches both the
// composite and its rendered host element for the same props (same
// convention as discoveryFailureAttribution.test.tsx).
const findFallbacks = (root: TestRenderer.ReactTestInstance) =>
  root.findAll((n) => typeof n.type === 'string' && n.props?.testID === 'discovery-media-fallback');

const findIcon = (root: TestRenderer.ReactTestInstance, name: string) =>
  root.findAll((n) => n.type === ('Ionicons' as unknown) && n.props?.name === name);

const findAccessibleText = (root: TestRenderer.ReactTestInstance, text: string) =>
  root.findAll((node) => typeof node.props.accessibilityLabel === 'string'
    && node.props.accessibilityLabel.includes(text));

beforeEach(() => {
  h.reducedMotion = false;
});

describe('masonry state continuity', () => {
  it('keeps category navigation and refresh mounted through loading, empty and populated states', async () => {
    const onRefresh = vi.fn();
    const header = React.createElement('CategoryNavigation', { onSelect: vi.fn() });
    const refreshControl = React.createElement('RefreshControl', { onRefresh });
    const renderer = await renderGrid([], {
      isLoading: true,
      listHeaderComponent: header,
      refreshControl,
    });
    const list = renderer.root.find((node) => node.type === ('FlashList' as unknown));
    const navigation = renderer.root.find((node) => node.type === ('CategoryNavigation' as unknown));

    for (const items of [[], [lookUnit()]]) {
      await act(async () => {
        renderer.update(<PinterestMasonryGrid
          items={items}
          listHeaderComponent={header}
          refreshControl={refreshControl}
        />);
      });
      expect(renderer.root.find((node) => node.type === ('FlashList' as unknown))).toBe(list);
      expect(renderer.root.find((node) => node.type === ('CategoryNavigation' as unknown))).toBe(navigation);
      await act(async () => list.props.refreshControl.props.onRefresh());
    }
    expect(onRefresh).toHaveBeenCalledTimes(2);
    expect(findImages(renderer.root)).toHaveLength(1);
    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// Finding 18 — loading/error contract across every non-listing media type
// ============================================================================
describe('PinterestMasonryGrid — media failure keeps a coherent tile (finding 18)', () => {
  it('look cover failure renders a quiet media-unavailable fallback, keeping title context', async () => {
    const renderer = await renderGrid([lookUnit()]);

    const image = findImages(renderer.root)[0];
    expect(image.props.source.uri).toBe('https://img.test/look-1.jpg');
    expect(findFallbacks(renderer.root)).toHaveLength(0);

    await act(async () => {
      image.props.onError({ error: 'decode failed' });
    });

    // The image is replaced by the muted fallback; the tile's textual
    // identity (title + creator) still renders over the scrim.
    expect(findImages(renderer.root)).toHaveLength(0);
    expect(findFallbacks(renderer.root)).toHaveLength(1);
    expect(findAccessibleText(renderer.root, 'Summer fit, look by ana').length).toBeGreaterThan(0);

    await act(async () => renderer.unmount());
  });

  it('poster cover failure renders the same fallback contract', async () => {
    const renderer = await renderGrid([posterUnit()]);

    const image = findImages(renderer.root)[0];
    await act(async () => {
      image.props.onError({ error: 'network' });
    });

    expect(findFallbacks(renderer.root)).toHaveLength(1);
    expect(findAccessibleText(renderer.root, 'Poster by bob').length).toBeGreaterThan(0);

    await act(async () => renderer.unmount());
  });

  it('moodboard collage applies the contract per cell — a failed cell falls back without losing the rest', async () => {
    const renderer = await renderGrid([moodboardUnit()]);

    // Cover + 2 item cells = 3 media sources.
    const images = findImages(renderer.root);
    expect(images).toHaveLength(3);

    await act(async () => {
      images[1].props.onError({ error: '404' });
    });

    expect(findImages(renderer.root)).toHaveLength(2);
    expect(findFallbacks(renderer.root)).toHaveLength(1);
    expect(findAccessibleText(renderer.root, 'Autumn tones, moodboard by Studio K').length).toBeGreaterThan(0);

    await act(async () => renderer.unmount());
  });

  it('an empty cover source renders the fallback instead of a blank image', async () => {
    const renderer = await renderGrid([lookUnit({ coverImageUri: '  ' })]);

    expect(findImages(renderer.root)).toHaveLength(0);
    expect(findFallbacks(renderer.root)).toHaveLength(1);

    await act(async () => renderer.unmount());
  });

  it('a recycled cell carrying a new source recovers — failure is keyed to the failed URI', async () => {
    const renderer = await renderGrid([lookUnit()]);

    const image = findImages(renderer.root)[0];
    await act(async () => {
      image.props.onError({ error: 'decode failed' });
    });
    expect(findFallbacks(renderer.root)).toHaveLength(1);

    // FlashList recycles: the same tile slot receives a different unit.
    await act(async () => {
      renderer.update(
        <PinterestMasonryGrid
          items={[lookUnit({ id: 'look:1', coverImageUri: 'https://img.test/look-2.jpg' })]}
        />,
      );
    });

    expect(findFallbacks(renderer.root)).toHaveLength(0);
    expect(findImages(renderer.root)[0].props.source.uri).toBe('https://img.test/look-2.jpg');

    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// Finding 19 — verification glyphs use the media-overlay foreground role
// ============================================================================
describe('PinterestMasonryGrid — verification glyph contrast (finding 19)', () => {
  it('look creator check uses mediaOverlayText, not the near-black light-theme brand', async () => {
    const renderer = await renderGrid([lookUnit()]);

    const checks = findIcon(renderer.root, 'checkmark-circle');
    expect(checks).toHaveLength(1);
    expect(checks[0].props.color).toBe(LIGHT_COLORS.mediaOverlayText);
    expect(checks[0].props.color).not.toBe(LIGHT_COLORS.brand);
    // Controlled backing: the scrim shadow keeps the glyph legible over
    // arbitrary photography in both themes.
    expect(checks[0].props.style?.textShadowColor).toBe(LIGHT_COLORS.mediaOverlayScrim);

    await act(async () => renderer.unmount());
  });

  it('poster creator check uses the same overlay role', async () => {
    const renderer = await renderGrid([posterUnit()]);

    const checks = findIcon(renderer.root, 'checkmark-circle');
    expect(checks).toHaveLength(1);
    expect(checks[0].props.color).toBe(LIGHT_COLORS.mediaOverlayText);
    expect(checks[0].props.color).not.toBe(LIGHT_COLORS.brand);

    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// GAP (blurhash audit) — server-truth LQIP + focal forwarding
//
// Look/poster/moodboard units now carry optional blurhash/lqip/focalPoint,
// sourced from the media asset behind the rendered URI. The feed forwards them
// through the shared decoder's placeholder/contentPosition contract — absent
// values mean NO placeholder, never a fabricated one.
// ============================================================================
describe('PinterestMasonryGrid — placeholder + focal forwarding (blurhash audit)', () => {
  it('look cover forwards blurhash as the LQIP placeholder and focalPoint as contentPosition', async () => {
    const renderer = await renderGrid([lookUnit({
      blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.',
      focalPoint: { x: 0.4, y: 0.6 },
    })]);

    const image = findImages(renderer.root)[0];
    expect(image.props.placeholder).toEqual({ blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.' });
    // Same unit-interval → % mapping CachedImage applies.
    expect(image.props.contentPosition).toEqual({ top: '60%', left: '40%' });

    await act(async () => renderer.unmount());
  });

  it('falls back to the lqip data-URI as a preview layer when no blurhash exists', async () => {
    const renderer = await renderGrid([lookUnit({
      lqip: 'data:image/jpeg;base64,AAAA',
    })]);

    /* The shared decoder does not stuff an LQIP into `placeholder`: it paints
       the LQIP as its own layer under the real image, cropped identically, so
       the crossfade to full resolution does not shift the framing. That is the
       contract every other media surface in this app already uses. */
    const images = findImages(renderer.root);
    const preview = images.find((n) => n.props.source?.uri === 'data:image/jpeg;base64,AAAA');
    const cover = images.find((n) => n.props.source?.uri === 'https://img.test/look-1.jpg');
    expect(preview).toBeTruthy();
    expect(cover).toBeTruthy();
    const previewProps = preview!.props;
    const coverProps = cover!.props;
    expect(coverProps.placeholder).toBeUndefined();
    expect(previewProps.contentPosition).toBeUndefined();
    expect(coverProps.contentPosition).toBeUndefined();

    await act(async () => renderer.unmount());
  });

  it('fail-closed: a unit without placeholder fields renders no placeholder and no focal crop', async () => {
    const renderer = await renderGrid([lookUnit(), posterUnit()]);

    for (const image of findImages(renderer.root)) {
      expect(image.props.placeholder).toBeUndefined();
      expect(image.props.contentPosition).toBeUndefined();
    }

    await act(async () => renderer.unmount());
  });

  it('poster cover forwards the frame asset placeholder', async () => {
    const renderer = await renderGrid([posterUnit({
      blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
      focalPoint: { x: 0.5, y: 0.25 },
    })]);

    const image = findImages(renderer.root)[0];
    expect(image.props.placeholder).toEqual({ blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj' });
    expect(image.props.contentPosition).toEqual({ top: '25%', left: '50%' });

    await act(async () => renderer.unmount());
  });

  it('moodboard cells read per-source placeholders — cover from the unit, cells from items', async () => {
    const renderer = await renderGrid([moodboardUnit({
      blurhash: 'LKO2?U%2Tw=w]~RBVZRi};RPxuwH',
      focalPoint: { x: 0.3, y: 0.7 },
      moodboard: {
        id: 'mb-1',
        title: 'Autumn tones',
        curator: 'Studio K',
        items: [
          { imageUri: 'https://img.test/mb-a.jpg', blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.', focalPoint: { x: 0.5, y: 0.5 } },
          { imageUri: 'https://img.test/mb-b.jpg' }, // no source metadata — no placeholder
        ],
      },
    })]);

    const images = findImages(renderer.root);
    expect(images).toHaveLength(3);
    // Cover cell — unit-level cover_* contract.
    expect(images[0].props.placeholder).toEqual({ blurhash: 'LKO2?U%2Tw=w]~RBVZRi};RPxuwH' });
    expect(images[0].props.contentPosition).toEqual({ top: '70%', left: '30%' });
    // Item A — its own media-asset placeholder.
    expect(images[1].props.placeholder).toEqual({ blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.' });
    expect(images[1].props.contentPosition).toEqual({ top: '50%', left: '50%' });
    // Item B — nothing borrowed from siblings.
    expect(images[2].props.placeholder).toBeUndefined();
    expect(images[2].props.contentPosition).toBeUndefined();

    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// Finding 20 — reduced motion disables media transitions
// ============================================================================
describe('PinterestMasonryGrid — reduced motion (finding 20)', () => {
  it('renders media swaps instantly when reduced motion is enabled', async () => {
    h.reducedMotion = true;
    const renderer = await renderGrid([lookUnit(), posterUnit(), moodboardUnit()]);

    const images = findImages(renderer.root);
    // look (1) + poster (1) + moodboard (3 cells) — every media node honors it.
    expect(images).toHaveLength(5);
    for (const image of images) {
      expect(image.props.transition).toBe(0);
    }

    await act(async () => renderer.unmount());
  });

  it('uses the published media-load crossfade under normal motion', async () => {
    const renderer = await renderGrid([lookUnit(), posterUnit()]);

    const images = findImages(renderer.root);
    expect(images).toHaveLength(2);
    for (const image of images) {
      // The feed no longer hand-picks its own media crossfade. It uses the same
      // published transition every other media surface in the app uses.
      expect(image.props.transition).toBe(Motion.transitions.mediaLoad.duration);
    }

    await act(async () => renderer.unmount());
  });
});

// ============================================================================
// Saved state — a save toggle reaches the visible tile without a recycle
// ============================================================================
describe('PinterestMasonryGrid — saved state freshness', () => {
  it('forwards the inspected photo from a listing tile to its navigation owner', async () => {
    const onItemPress = vi.fn();
    const listing = { id: 'photo-listing', title: 'Coat', images: ['cover.jpg', 'detail.jpg'], price: 40 };
    const unit = { id: 'listing:photo-listing', type: 'listing', span: 1, listing } as unknown as DiscoveryFeedUnit;
    const renderer = await renderGrid([unit], { onItemPress });
    const tile = renderer.root.findAll(n => n.type === ('ProductDiscoveryTile' as unknown))[0];
    await act(async () => tile.props.onPress('detail.jpg'));
    expect(onItemPress).toHaveBeenCalledWith(listing, 'detail.jpg');
    await act(async () => renderer.unmount());
  });

  it('re-renders visible listing tiles when the saved set changes', async () => {
    const { useStore } = await import('../store/useStore');
    const previous = useStore.getState().savedProducts;
    act(() => { useStore.setState({ savedProducts: [] }); });
    const listingUnit = {
      id: 'listing:l1',
      type: 'listing',
      span: 1,
      listing: { id: 'l1', title: 'Coat', images: ['https://img.test/l1.jpg'], price: 40 },
    } as unknown as DiscoveryFeedUnit;
    // A stable store function — identical across renders, exactly like the
    // screens pass `useStore((s) => s.isSavedProduct)`.
    const isItemSaved = (id: string) => useStore.getState().savedProducts.includes(id);
    const renderer = await renderGrid([listingUnit], { isItemSaved });
    const tile = () => renderer.root.findAll((n) => n.type === ('ProductDiscoveryTile' as unknown))[0];
    expect(tile().props.isSaved).toBe(false);

    await act(async () => { useStore.setState({ savedProducts: ['l1'] }); });
    expect(tile().props.isSaved).toBe(true);

    await act(async () => renderer.unmount());
    act(() => { useStore.setState({ savedProducts: previous }); });
  });
});
