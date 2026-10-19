import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import { ProfileHero } from '../components/profile/ProfileHero';
import { ProfileShopTile } from '../components/profile/ProfileShopTile';
import { UserProfileListStates } from '../components/userprofile/UserProfileListStates';
import { IconSize } from '../theme/iconTokens';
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
  it('renders the seller rating from the aggregate and routes the tap to the Reviews tab', () => {
    const onTabSelect = vi.fn();
    const renderer = renderHero({ onTabSelect });

    const texts = allText(renderer);
    expect(texts).toContain('4.8');
    expect(texts).toContain('(23)');

    const ratingPressables = findByA11yLabel(
      renderer,
      'Rated 4.8 from 23 reviews — view reviews',
    );
    expect(ratingPressables).toHaveLength(1);
    const row = ratingPressables[0];
    expect(row.props.accessibilityRole).toBe('button');
    act(() => row.props.onPress());
    expect(onTabSelect).toHaveBeenCalledWith('Reviews');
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
    // The rating still renders — seller-trust fields compose, not replace.
    expect(texts).toContain('4.8');
    act(() => renderer.unmount());
  });

  it('renders the rating star at the metadata icon band, filled state', () => {
    const renderer = renderHero();
    const icons = renderer.root.findAll((node) => String(node.type) === 'Ionicons');
    const stars = icons.filter((i) => i.props.name === 'star');
    expect(stars.length).toBeGreaterThanOrEqual(1);
    for (const star of stars) {
      expect(star.props.size).toBe(IconSize.xs);
    }
    act(() => renderer.unmount());
  });

  it('uses the Depop lowercase stat-caption grammar on the seam stats', () => {
    // Depop shop header: "followers", "following", "sold" captions are
    // lowercase (strings: followers / profile_header_section_sold_caption).
    const renderer = renderHero();
    const texts = allText(renderer);
    expect(texts).toContain('for sale');
    expect(texts).toContain('followers');
    expect(texts).toContain('sold');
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
