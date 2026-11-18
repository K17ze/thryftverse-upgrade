import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ProfileHero } from '../components/profile/ProfileHero';
import { ProfileShopTile } from '../components/profile/ProfileShopTile';
import { UserProfileListStates } from '../components/userprofile/UserProfileListStates';
import type { PublicProfileStats } from '../services/profileApi';
import type { SellerTrustSummary } from '../platform/product/listingDetailContract';
import type { ListingApiItem } from '../services/listingsApi';

// i18n initialises on import (expo-localization is mocked in setup.ts);
// the real 'profile' namespace resource drives the rendered copy.
import '../i18n/i18n';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#FFFFFF',
      surfaceAlt: '#F5F5F5',
      border: '#DDDDDD',
      borderSubtle: '#E5E5E5',
      textPrimary: '#111111',
      textSecondary: '#666666',
      textMuted: '#999999',
      textInverse: '#FFFFFF',
      brand: '#0A66C2',
      successText: '#1A7F37',
      ratingStar: '#D49454',
    },
    isDark: false,
  }),
}));
vi.mock('expo-linear-gradient', () => {
  const React = require('react');
  return {
    LinearGradient: (props: Record<string, unknown>) =>
      React.createElement('LinearGradient', props),
  };
});
vi.mock('../components/flagship', () => {
  const React = require('react');
  return {
    FlagshipProfileMedia: (props: Record<string, unknown>) =>
      React.createElement('FlagshipProfileMedia', props),
  };
});
vi.mock('../components/CachedImage', () => {
  const React = require('react');
  return {
    CachedImage: (props: Record<string, unknown>) =>
      React.createElement('CachedImage', props),
  };
});
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), selection: vi.fn() }),
}));

const BASE_STATS: PublicProfileStats = {
  activeListingCount: 12,
  soldListingCount: 47,
  publishedLookCount: 3,
  followerCount: 210,
  followingCount: 87,
  reviewCount: 23,
  ratingAverage: 4.8,
};

function renderHero(props: Partial<React.ComponentProps<typeof ProfileHero>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ProfileHero
        targetProfile={{ username: 'sellerone', displayName: 'Seller One', createdAt: '2024-06-01T00:00:00Z' }}
        displayUsername="sellerone"
        displayCover=""
        viewer={null}
        stats={BASE_STATS}
        activeCount={BASE_STATS.activeListingCount}
        soldCount={BASE_STATS.soldListingCount}
        memberSince="June 2024"
        followPending={false}
        isBlocked={false}
        scrollY={{ value: 0 } as never}
        reducedMotion
        onFollowToggle={() => {}}
        onMessage={() => {}}
        onMore={() => {}}
        onOpenConnections={() => {}}
        onTabSelect={() => {}}
        onShopSegmentSelect={() => {}}
        {...props}
      />,
    );
  });
  return renderer;
}

function allText(renderer: TestRenderer.ReactTestRenderer): string[] {
  return renderer.root
    .findAll((node) => String(node.type) === 'Text')
    .flatMap((n) => {
      const children = n.props.children;
      if (typeof children === 'string') return [children];
      if (Array.isArray(children)) {
        const joined = children
          .filter((c): c is string | number => typeof c === 'string' || typeof c === 'number')
          .join('');
        return joined ? [joined] : [];
      }
      return [];
    });
}

function findByA11yLabel(renderer: TestRenderer.ReactTestRenderer, label: string) {
  // RN-web forwards accessibilityLabel to the host element, so both the
  // composite and the host child carry it — keep only the outermost match.
  return renderer.root.findAll(
    (node) =>
      node.props.accessibilityLabel === label &&
      !(node.parent && node.parent.props?.accessibilityLabel === label),
  );
}

describe('ProfileHero shop-identity trust line (public profile)', () => {
  it('does not present an aggregate rating in the hero after the rating segment was removed', () => {
    const renderer = renderHero();
    const texts = allText(renderer);
    expect(texts).not.toContain('4.8');
    expect(texts).not.toContain('(23)');
    expect(findByA11yLabel(renderer, 'Rated 4.8 from 23 reviews — view reviews')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('renders no rating segment when the aggregate reports no rating', () => {
    const stats: PublicProfileStats = { ...BASE_STATS, ratingAverage: null, reviewCount: 0 };
    const renderer = renderHero({ stats });

    const texts = allText(renderer);
    expect(texts.some((t) => /^\d\.\d$/.test(t))).toBe(false);
    expect(findByA11yLabel(renderer, 'Rated 4.8 from 23 reviews — view reviews')).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('keeps response time and tenure on the same muted line', () => {
    const renderer = renderHero({
      sellerTrust: {
        id: 'seller_1',
        username: 'sellerone',
        responseTimeLabel: 'within 2h',
      } as SellerTrustSummary,
    });

    const texts = allText(renderer);
    expect(texts).toContain('Replies within 2h');
    expect(texts).toContain('Joined June 2024');
    expect(texts).not.toContain('4.8');
    const sameMutedRow = renderer.root.findAll((node) =>
      String(node.type) === 'View' &&
      node.props.style?.flexDirection === 'row' &&
      node.findAll((child) => String(child.type) === 'Text' && child.props.children === 'Replies within 2h').length > 0 &&
      node.findAll((child) => String(child.type) === 'Text' && child.props.children === 'Joined June 2024').length > 0,
    );
    expect(sameMutedRow).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('does not render a rating star in the hero', () => {
    const renderer = renderHero();
    const icons = renderer.root.findAll((node) => String(node.type) === 'Ionicons');
    const stars = icons.filter((i) => i.props.name === 'star');
    expect(stars).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('shows lowercase for-sale, followers, and sold captions with working segment actions', () => {
    const onOpenConnections = vi.fn();
    const onShopSegmentSelect = vi.fn();
    const renderer = renderHero({ onOpenConnections, onShopSegmentSelect });
    const texts = allText(renderer);
    expect(texts).toContain('for sale');
    expect(texts).toContain('followers');
    expect(texts).toContain('sold');

    const forSale = findByA11yLabel(renderer, '12 for sale — view shop')[0];
    const followers = findByA11yLabel(renderer, '210 followers — view followers')[0];
    const sold = findByA11yLabel(renderer, '47 sold — view sold items')[0];
    expect(forSale).toBeDefined();
    expect(followers).toBeDefined();
    expect(sold).toBeDefined();
    act(() => forSale.props.onPress());
    act(() => followers.props.onPress());
    act(() => sold.props.onPress());
    expect(onShopSegmentSelect.mock.calls).toEqual([['forsale'], ['sold']]);
    expect(onOpenConnections).toHaveBeenCalledWith('followers');
    act(() => renderer.unmount());
  });
});

// ── Shop tile — Depop `item_grid_square_product` grammar ────────────────────
// Square, media-only cell in the edge-to-edge mosaic. Price and state ride
// in the accessibility label, not a caption row under the image.

const TILE_ITEM: ListingApiItem = {
  id: 'l1',
  title: 'Denim Jacket',
  priceGbp: 24,
  images: ['https://img.example/jacket.jpg'],
  status: 'active',
} as unknown as ListingApiItem;

const formatPrice = (n: number) => `£${n.toFixed(2)}`;

function renderTile(props: Partial<React.ComponentProps<typeof ProfileShopTile>> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(
      <ProfileShopTile
        item={TILE_ITEM}
        isSold={false}
        onPress={() => {}}
        formatPrice={formatPrice}
        cardWidth={130}
        cardHeight={130}
        {...props}
      />,
    );
  });
  return renderer;
}

describe('ProfileShopTile Depop mosaic grammar', () => {
  it('renders no caption text — the media is the label; price lives in the a11y label', () => {
    const renderer = renderTile();
    const texts = allText(renderer);
    expect(texts.some((t) => t.includes('£'))).toBe(false);
    expect(texts.some((t) => t.includes('Denim Jacket'))).toBe(false);
    const pressable = findByA11yLabel(renderer, 'Open listing Denim Jacket, £24.00');
    expect(pressable).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('carries the sold state in the tile label (Depop "Product is sold" grammar)', () => {
    const renderer = renderTile({ isSold: true });
    const pressable = findByA11yLabel(renderer, 'Open listing Denim Jacket, £24.00, Sold');
    expect(pressable).toHaveLength(1);
    act(() => renderer.unmount());
  });

  it('marks video-backed tiles for screen readers', () => {
    const videoItem = {
      ...TILE_ITEM,
      images: ['https://img.example/clip.mp4'],
      media: [{ uri: 'https://img.example/clip.mp4', kind: 'video', poster: 'https://img.example/poster.jpg' }],
    } as unknown as ListingApiItem;
    const renderer = renderTile({ item: videoItem });
    const pressable = findByA11yLabel(renderer, 'Open listing Denim Jacket, £24.00, video');
    expect(pressable).toHaveLength(1);
    expect(renderer.root.findByType('CachedImage' as never).props).toMatchObject({
      uri: 'https://img.example/poster.jpg', mediaKind: 'image',
    });
    act(() => renderer.unmount());
  });

  it('uses the explicit image kind when an image delivery URL ends in a video suffix', () => {
    const imageItem = {
      ...TILE_ITEM,
      images: ['https://media.example/opaque.mp4'],
      media: [{ uri: 'https://media.example/opaque.mp4', kind: 'image' }],
    } as unknown as ListingApiItem;
    const renderer = renderTile({ item: imageItem });
    expect(renderer.root.findByType('CachedImage' as never).props).toMatchObject({
      uri: 'https://media.example/opaque.mp4', mediaKind: 'image',
    });
    act(() => renderer.unmount());
  });

  it('keeps an opaque video source on the video path when no poster is available', () => {
    const videoItem = {
      ...TILE_ITEM,
      images: ['https://media.example/opaque'],
      media: [{ uri: 'https://media.example/opaque', kind: 'video' }],
    } as unknown as ListingApiItem;
    const renderer = renderTile({ item: videoItem });
    expect(renderer.root.findByType('CachedImage' as never).props).toMatchObject({
      uri: 'https://media.example/opaque', mediaKind: 'video',
    });
    act(() => renderer.unmount());
  });
});

// ── Empty states — Depop handle-interpolation grammar ───────────────────────

describe('Public shop empty states', () => {
  function renderStates(props: Partial<React.ComponentProps<typeof UserProfileListStates>> = {}) {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <UserProfileListStates
          activeTab="Listings"
          shopSegment="forsale"
          isLoading={false}
          hasError={false}
          isEmpty
          onRetry={() => {}}
          targetProfile={{ username: 'sellerone' } as never}
          storefrontSummary={null}
          {...props}
        />,
      );
    });
    return renderer;
  }

  it('names the shop by handle — "@name hasn\'t listed any items… yet"', () => {
    const renderer = renderStates();
    expect(allText(renderer)).toContain("@sellerone hasn't listed any items… yet");
    act(() => renderer.unmount());
  });

  it('sold segment gets its own single-line state', () => {
    const renderer = renderStates({ shopSegment: 'sold' });
    expect(allText(renderer)).toContain("@sellerone hasn't sold anything… yet");
    act(() => renderer.unmount());
  });
});
