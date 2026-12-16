/**
 * Auction card family — cover-media placeholder lock.
 *
 * The discovery feed's tiles ship a BlurHash/LQIP placeholder pipeline
 * (HomeDiscoveryCard: blurhash prop, LQIP fallback, authored focal point,
 * rendition ladder). The auction card family consumed a bare `imageUrl`
 * and flashed empty/gray while the feed flashed the image's own blur —
 * the auction list wire emitted no media derivatives. The wire now carries
 * `coverMedia` (the projection of the media row that owns the row's
 * imageUrl) and every card must consume it through the feed's exact
 * grammar, resolved once in `auctionCardMedia.ts`:
 *
 *   1. the authored focal point wins; the category heuristic is the
 *      fallback when the media row carries none (never a fabricated one);
 *   2. BlurHash is the placeholder; the 20px LQIP is the fallback only
 *      when no blurhash exists;
 *   3. the rendition ladder serves image covers only — a video cover's
 *      imageUrl is already its poster still;
 *   4. a null/absent projection degrades to exactly the pre-derivative
 *      render: category-anchored cover, no placeholder, no ladder.
 *
 * Expected values are literals, not `getCategoryFocalPoint(...)` on both
 * sides: the utility's own table is locked by discoveryFeedGeometry.test.tsx.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { AuctionGridCard } from '../components/auction/AuctionGridCard';
import { AuctionSupportingTile } from '../components/auction/AuctionSupportingTile';
import { AuctionRunwayCard } from '../components/auction/AuctionRunwayCard';
import { ResultRow } from '../components/auction/ResultRow';
import { UpcomingRow } from '../components/auction/UpcomingRow';
import { CategoryRailTile } from '../components/auction/CategoryRailTile';
import { AuctionGridItem } from '../components/auctionhome/AuctionGridItem';
import { toViewModel, type AuctionHomeItem } from '../utils/auctionHomeLogic';
import type { MarketAuction } from '../services/marketApi';

// Same boundary mocks as auctionCardFocalCrop.test.tsx: the node harness
// needs host primitives, and none of these locks assert on styling.
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: new Proxy({}, { get: (_t, key) => (key === 'background' || key === 'surface' ? '#fff' : '#111') }),
    isDark: false,
  }),
}));
vi.mock('../theme/typography.v2', () => {
  const role = { size: 14, lineHeight: 20, fontFamily: 'System', weight: '400', letterSpacing: 0 };
  return {
    TypographyV2: new Proxy({}, { get: () => role }),
    MAX_FONT_SCALE: new Proxy({}, { get: () => 2 }),
    TABULAR_FIGURE_FEATURES: { fontVariant: ['tabular-nums'] },
    numericNumericMetaStyle: {},
  };
});
vi.mock('react-native', () => ({
  View: 'View',
  Text: 'Text',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: unknown) => styles, hairlineWidth: 1, flatten: (s: unknown) => s },
  useWindowDimensions: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
  Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
  I18nManager: { isRTL: false },
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: 'CachedImage' }));
vi.mock('../components/auction/AuctionCountdown', () => ({ AuctionCountdown: 'AuctionCountdown' }));
vi.mock('../components/auction/AuctionStateBadge', () => ({ AuctionStateBadge: 'AuctionStateBadge' }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: 'AppIcon' }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../utils/haptics', () => ({ haptics: { tap: () => {} } }));
// AuctionGridItem reads `valueStateForStanding` from this module; the lockup
// itself is chrome these locks do not exercise.
vi.mock('../components/auction/AuctionValueLockup', () => ({
  AuctionValueLockup: 'AuctionValueLockup',
  valueStateForStanding: () => 'current',
}));
// Capture what AuctionGridItem hands the card — the thread-through lock.
const captured = vi.hoisted(() => ({ cardProps: [] as Array<Record<string, unknown>> }));
vi.mock('../components/auction', () => ({
  AuctionGridCard: (props: Record<string, unknown>) => {
    captured.cardProps.push(props);
    return null;
  },
}));

const BLURHASH = 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.';
const LQIP = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const LADDER = [
  {
    variant: 'webp_400w',
    url: 'https://cdn.example.test/cover.webp',
    width: 400,
    height: 533,
    format: 'webp',
    contentType: 'image/webp',
  },
];

const IMAGE_COVER = {
  kind: 'image' as const,
  blurhash: BLURHASH,
  lqip: LQIP,
  focalPoint: { x: 0.3, y: 0.7 },
  derivatives: LADDER,
};

const VIDEO_COVER = {
  kind: 'video' as const,
  blurhash: BLURHASH,
  lqip: null,
  focalPoint: null,
  // A video asset's ladder is HLS renditions — never a sized image source.
  derivatives: [
    {
      variant: 'thumb_2s',
      url: 'https://cdn.example.test/thumb.jpg',
      width: null,
      height: null,
      format: 'jpeg',
      contentType: 'image/jpeg',
    },
  ],
};

type CachedImageProps = {
  blurhash?: string;
  previewUri?: string;
  focalPoint?: { x: number; y: number };
  derivatives?: unknown[];
  downscaleWidth?: number;
};

function imagePropsOf(renderer: TestRenderer.ReactTestRenderer): CachedImageProps {
  // The CachedImage mock renders as a host string component, so match on the
  // element type rather than a composite type.
  const images = renderer.root.findAll(
    (node) => (node.type as unknown) === 'CachedImage',
  );
  expect(images.length).toBeGreaterThan(0);
  return images[0].props as CachedImageProps;
}

function renderWith(element: React.ReactElement): TestRenderer.ReactTestRenderer {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(element);
  });
  return renderer;
}

const cardBaseProps = {
  title: 'Vintage denim jacket',
  imageUrl: 'https://example.test/a.jpg',
  primaryText: '24.60 1ZE',
  equivalentText: '£18.00',
  bidCount: 3,
  countdownText: '2h left',
  state: 'live' as const,
  onPress: () => {},
};

describe('AuctionGridCard — cover-media placeholder grammar', () => {
  it('ships the blurhash placeholder, the authored focal point and the rendition ladder', () => {
    const renderer = renderWith(
      <AuctionGridCard {...cardBaseProps} category="Watches" coverMedia={IMAGE_COVER} cardWidth={200} />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBe(BLURHASH);
    // BlurHash wins — the LQIP never rides beside it as a second placeholder.
    expect(props.previewUri).toBeUndefined();
    // The authored focal point beats the category heuristic ({0.5, 0.5} for Watches).
    expect(props.focalPoint).toEqual({ x: 0.3, y: 0.7 });
    // The same ladder the feed serves, by identity.
    expect(props.derivatives).toBe(LADDER);
    expect(props.downscaleWidth).toBe(200);
  });

  it('falls back to the LQIP placeholder only when the media row has no blurhash', () => {
    const renderer = renderWith(
      <AuctionGridCard
        {...cardBaseProps}
        coverMedia={{ ...IMAGE_COVER, blurhash: null, focalPoint: null }}
        cardWidth={200}
      />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBeUndefined();
    expect(props.previewUri).toBe(LQIP);
    // No authored focal point → the utility's neutral default, never a fabricated one.
    expect(props.focalPoint).toEqual({ x: 0.5, y: 0.46 });
  });

  it('keeps the rendition ladder image-context-only on a video cover', () => {
    const renderer = renderWith(
      <AuctionGridCard {...cardBaseProps} coverMedia={VIDEO_COVER} cardWidth={200} />,
    );
    const props = imagePropsOf(renderer);
    // The row's imageUrl IS the poster; a video's HLS ladder must never
    // become the image source.
    expect(props.derivatives).toBeUndefined();
    expect(props.blurhash).toBe(BLURHASH);
    // No authored focal point → neutral default.
    expect(props.focalPoint).toEqual({ x: 0.5, y: 0.46 });
  });

  it('degrades to the pre-derivative render when the projection is null — no fabricated placeholder', () => {
    const renderer = renderWith(
      <AuctionGridCard {...cardBaseProps} category="Bags" coverMedia={null} cardWidth={200} />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBeUndefined();
    expect(props.previewUri).toBeUndefined();
    expect(props.derivatives).toBeUndefined();
    // Exactly the treatment the family shipped before the wire carried
    // derivatives: the category focal heuristic ({0.5, 0.56} for Bags).
    expect(props.focalPoint).toEqual({ x: 0.5, y: 0.56 });
  });
});

describe('AuctionGridItem — cover-media thread-through', () => {
  const NOW = Date.parse('2026-12-16T12:00:00Z');
  const iso = (ms: number) => new Date(ms).toISOString();

  function makeItem(overrides: Partial<AuctionHomeItem> = {}): AuctionHomeItem {
    return {
      id: 'a1',
      listingId: 'l1',
      sellerId: 's1',
      sellerUsername: 'seller1',
      sellerDisplayName: 'Seller One',
      sellerAvatarUrl: null,
      title: 'Vintage denim jacket',
      imageUrl: 'https://example.test/jacket.jpg',
      brand: 'Nike',
      startsAt: iso(NOW - 60 * 60 * 1000),
      endsAt: iso(NOW + 2 * 60 * 60 * 1000),
      startingBidGbp: 40,
      currentBidGbp: 57,
      minimumNextBidGbp: 60,
      bidCount: 12,
      buyNowPriceGbp: null,
      reservePriceGbp: null,
      viewerState: 'seller',
      isWatched: false,
      winnerBidderId: null,
      cancelledAt: null,
      settledAt: null,
      lifecycle: 'live',
      terminalReason: null,
      category: 'Jackets',
      ...overrides,
    };
  }

  it('threads the row cover projection to the card', () => {
    captured.cardProps.length = 0;
    act(() => {
      TestRenderer.create(
        <AuctionGridItem
          item={makeItem({ coverMedia: IMAGE_COVER })}
          secondClock={NOW}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null })}
          onPress={() => {}}
        />,
      );
    });
    expect(captured.cardProps).toHaveLength(1);
    expect(captured.cardProps[0].coverMedia).toBe(IMAGE_COVER);
  });

  it('threads an absent projection as null — the card, not the rail, owns the degradation', () => {
    captured.cardProps.length = 0;
    act(() => {
      TestRenderer.create(
        <AuctionGridItem
          item={makeItem()}
          secondClock={NOW}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null })}
          onPress={() => {}}
        />,
      );
    });
    expect(captured.cardProps).toHaveLength(1);
    expect(captured.cardProps[0].coverMedia).toBeNull();
  });
});

describe('auction row and tile family — every image-bearing member consumes the projection', () => {
  const NOW = Date.parse('2026-12-16T12:00:00Z');
  const iso = (ms: number) => new Date(ms).toISOString();

  function makeItem(overrides: Partial<AuctionHomeItem> = {}): AuctionHomeItem {
    return {
      id: 'a1',
      listingId: 'l1',
      sellerId: 's1',
      sellerUsername: 'seller1',
      sellerDisplayName: 'Seller One',
      sellerAvatarUrl: null,
      title: 'Vintage denim jacket',
      imageUrl: 'https://example.test/jacket.jpg',
      brand: 'Nike',
      startsAt: iso(NOW - 60 * 60 * 1000),
      endsAt: iso(NOW + 2 * 60 * 60 * 1000),
      startingBidGbp: 40,
      currentBidGbp: 57,
      minimumNextBidGbp: 60,
      bidCount: 12,
      buyNowPriceGbp: null,
      reservePriceGbp: null,
      viewerState: 'seller',
      isWatched: false,
      winnerBidderId: null,
      cancelledAt: null,
      settledAt: null,
      lifecycle: 'live',
      terminalReason: null,
      category: 'Bags',
      ...overrides,
    };
  }

  const rowItem = makeItem({ coverMedia: IMAGE_COVER });
  const lockup = (amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null });

  it('ResultRow ships the blurhash, authored focal and ladder', () => {
    const renderer = renderWith(
      <ResultRow item={rowItem} secondClock={NOW} onPress={() => {}} formatValueLockup={lockup} />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBe(BLURHASH);
    expect(props.focalPoint).toEqual({ x: 0.3, y: 0.7 });
    expect(props.derivatives).toBe(LADDER);
  });

  it('ResultRow degrades cleanly on a null projection — category anchor, no placeholder', () => {
    const renderer = renderWith(
      <ResultRow
        item={makeItem({ coverMedia: null })}
        secondClock={NOW}
        onPress={() => {}}
        formatValueLockup={lockup}
      />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBeUndefined();
    expect(props.previewUri).toBeUndefined();
    expect(props.derivatives).toBeUndefined();
    expect(props.focalPoint).toEqual({ x: 0.5, y: 0.56 });
  });

  it('UpcomingRow ships the grammar and degrades cleanly', () => {
    const withCover = renderWith(
      <UpcomingRow item={rowItem} onPress={() => {}} formatValueLockup={lockup} />,
    );
    expect(imagePropsOf(withCover).blurhash).toBe(BLURHASH);
    expect(imagePropsOf(withCover).focalPoint).toEqual({ x: 0.3, y: 0.7 });

    const withoutCover = renderWith(
      <UpcomingRow item={makeItem({ coverMedia: null })} onPress={() => {}} formatValueLockup={lockup} />,
    );
    const props = imagePropsOf(withoutCover);
    expect(props.blurhash).toBeUndefined();
    expect(props.focalPoint).toEqual({ x: 0.5, y: 0.56 });
  });

  it('AuctionRunwayCard ships the grammar in both render variants', () => {
    for (const metadataBelow of [false, true]) {
      const renderer = renderWith(
        <AuctionRunwayCard
          {...cardBaseProps}
          category="Watches"
          coverMedia={IMAGE_COVER}
          bidCount={rowItem.bidCount}
          metadataBelow={metadataBelow}
        />,
      );
      const props = imagePropsOf(renderer);
      expect(props.blurhash).toBe(BLURHASH);
      expect(props.focalPoint).toEqual({ x: 0.3, y: 0.7 });
      expect(props.derivatives).toBe(LADDER);
    }
  });

  it('AuctionSupportingTile ships the grammar', () => {
    const renderer = renderWith(
      <AuctionSupportingTile
        title={rowItem.title}
        imageUrl={rowItem.imageUrl}
        brand={rowItem.brand}
        category={rowItem.category}
        coverMedia={IMAGE_COVER}
        primaryText="24.60 1ZE"
        timeText="2h left"
        state="live"
        onPress={() => {}}
      />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBe(BLURHASH);
    expect(props.focalPoint).toEqual({ x: 0.3, y: 0.7 });
    expect(props.derivatives).toBe(LADDER);
  });

  it('CategoryRailTile consumes the representative image projection', () => {
    const renderer = renderWith(
      <CategoryRailTile
        world={{
          categoryKey: 'watches',
          displayName: 'Watches',
          representativeImageUrl: 'https://example.test/datejust.jpg',
          representativeCoverMedia: IMAGE_COVER,
        }}
        onPress={() => {}}
        cardWidth={120}
      />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBe(BLURHASH);
    expect(props.focalPoint).toEqual({ x: 0.3, y: 0.7 });
    expect(props.derivatives).toBe(LADDER);
  });

  it('CategoryRailTile degrades cleanly when the world carries no projection', () => {
    const renderer = renderWith(
      <CategoryRailTile
        world={{
          categoryKey: 'bags',
          displayName: 'Bags',
          representativeImageUrl: 'https://example.test/bag.jpg',
          representativeCoverMedia: null,
        }}
        onPress={() => {}}
        cardWidth={120}
      />,
    );
    const props = imagePropsOf(renderer);
    expect(props.blurhash).toBeUndefined();
    expect(props.derivatives).toBeUndefined();
    // The rail tile's own category anchors the crop — its documented default.
    expect(props.focalPoint).toEqual({ x: 0.5, y: 0.56 });
  });
});

describe('toViewModel — cover-media thread from the wire', () => {
  function makeApiRow(overrides: Partial<MarketAuction> = {}): MarketAuction {
    return {
      id: 'a1',
      listingId: 'l1',
      seller: { id: 's1', username: 'seller1', displayName: null, avatarUrl: null },
      title: 'Vintage denim jacket',
      imageUrl: 'https://example.test/jacket.jpg',
      brand: null,
      category: 'Jackets',
      conditionLabel: null,
      startsAt: '2026-12-16T11:00:00.000Z',
      endsAt: '2026-12-16T14:00:00.000Z',
      startingBidGbp: 40,
      currentBidGbp: 57,
      minimumNextBidGbp: 60,
      buyNowPriceGbp: null,
      reservePriceGbp: null,
      bidCount: 12,
      lifecycle: 'live',
      terminalReason: null,
      viewerState: 'not_participating',
      isWatched: false,
      hasWinner: false,
      winnerBidderId: null,
      createdAt: '2026-12-15T09:00:00.000Z',
      ...overrides,
    };
  }

  it('threads the wire projection onto the view model', () => {
    const vm = toViewModel(makeApiRow({ coverMedia: IMAGE_COVER }));
    expect(vm.coverMedia).toBe(IMAGE_COVER);
  });

  it('states an absent projection as null — the cards then render the plain image', () => {
    const vm = toViewModel(makeApiRow());
    expect(vm.coverMedia).toBeNull();
  });
});