/**
 * Auction card family — category-focal crop lock.
 *
 * Charter §15: "Do not rely on `cover` blindly. Use category-sensitive focal
 * positioning when supported safely." The browse card ships this treatment
 * (ProductCard: `focalPoint={primaryMedia?.focalPoint ?? getCategoryFocalPoint(item.category)}`);
 * the auction card family must not lag it — a blind center cover on a portrait
 * crop is exactly where shoe and bag silhouettes get cut at the edges.
 *
 * The `/auctions` wire has no per-media focalPoint on list rows (only the
 * detail media contract carries focalX/focalY), so the category heuristic is
 * the whole answer here. These locks pin two things per card:
 *
 *   1. the card threads its category into `CachedImage focalPoint`, and
 *   2. a lot whose payload carries no category still anchors on the utility's
 *      neutral default ({0.5, 0.46}) — the same fallback the browse card gets
 *      for a null category — never a fabricated category.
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
import { AuctionGridItem } from '../components/auctionhome/AuctionGridItem';
import type { AuctionHomeItem } from '../utils/auctionHomeLogic';

// Same boundary mocks as auctionCardWatchToggle.test.tsx: the node harness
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
// AuctionGridItem reads `valueStateForStanding` from this module; the lockup
// itself is chrome these locks do not exercise.
vi.mock('../components/auction/AuctionValueLockup', () => ({
  AuctionValueLockup: 'AuctionValueLockup',
  valueStateForStanding: () => 'current',
}));
// Capture what AuctionGridItem hands the card — the thread-through lock. The
// direct AuctionGridCard import above resolves to a different module id, so
// the card-level locks below still render the real component.
const captured = vi.hoisted(() => ({ cardProps: [] as Array<Record<string, unknown>> }));
vi.mock('../components/auction', () => ({
  AuctionGridCard: (props: Record<string, unknown>) => {
    captured.cardProps.push(props);
    return null;
  },
}));

function focalOf(renderer: TestRenderer.ReactTestRenderer) {
  // The CachedImage mock renders as a host string component, so match on the
  // element type rather than a composite type.
  const images = renderer.root.findAll(
    (node) => (node.type as unknown) === 'CachedImage',
  );
  expect(images.length).toBeGreaterThan(0);
  return images.map((image) => (image.props as { focalPoint?: { x: number; y: number } }).focalPoint);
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

describe('auction grid card — category focal crop', () => {
  it('anchors the cover crop on the category focal point, not a blind center cover', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AuctionGridCard {...cardBaseProps} category="Watches" />);
    });
    const [focal] = focalOf(renderer);
    expect(focal).toEqual({ x: 0.5, y: 0.5 });
  });

  it('keeps bag/shoe silhouettes off the crop edge (y 0.56 anchor)', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AuctionGridCard {...cardBaseProps} category="Bags" />);
    });
    const [focal] = focalOf(renderer);
    expect(focal).toEqual({ x: 0.5, y: 0.56 });
  });

  it('falls back to the neutral default when the payload carries no category — never a fabricated one', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<AuctionGridCard {...cardBaseProps} />);
    });
    const [focal] = focalOf(renderer);
    // The utility's documented null-category default — the same fallback the
    // browse card gets for a null category.
    expect(focal).toEqual({ x: 0.5, y: 0.46 });
  });
});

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

describe('AuctionGridItem — category thread-through', () => {
  it('passes the row category to the card so the focal crop has its source', () => {
    captured.cardProps.length = 0;
    act(() => {
      TestRenderer.create(
        <AuctionGridItem
          item={makeItem({ category: 'Vehicles' })}
          secondClock={NOW}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null })}
          onPress={() => {}}
        />,
      );
    });
    expect(captured.cardProps).toHaveLength(1);
    expect(captured.cardProps[0].category).toBe('Vehicles');
  });

  it('threads a null category through as null — the card, not the rail, owns the neutral fallback', () => {
    captured.cardProps.length = 0;
    act(() => {
      TestRenderer.create(
        <AuctionGridItem
          item={makeItem({ category: null })}
          secondClock={NOW}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null })}
          onPress={() => {}}
        />,
      );
    });
    expect(captured.cardProps).toHaveLength(1);
    expect(captured.cardProps[0].category).toBeNull();
  });
});

describe('auction card family — every image-bearing member anchors its crop', () => {
  const rowItem = makeItem({ category: 'Bags' });

  it('AuctionSupportingTile anchors on the category focal point', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <AuctionSupportingTile
          title={rowItem.title}
          imageUrl={rowItem.imageUrl}
          brand={rowItem.brand}
          category={rowItem.category}
          primaryText="24.60 1ZE"
          timeText="2h left"
          state="live"
          onPress={() => {}}
        />,
      );
    });
    const [focal] = focalOf(renderer);
    expect(focal).toEqual({ x: 0.5, y: 0.56 });
  });

  it('AuctionRunwayCard anchors on the category focal point in both variants', () => {
    for (const metadataBelow of [false, true]) {
      let renderer!: TestRenderer.ReactTestRenderer;
      act(() => {
        renderer = TestRenderer.create(
          <AuctionRunwayCard
            {...cardBaseProps}
            category="Vehicles"
            bidCount={rowItem.bidCount}
            metadataBelow={metadataBelow}
          />,
        );
      });
      const focals = focalOf(renderer);
      expect(focals[0]).toEqual({ x: 0.5, y: 0.58 });
    }
  });

  it('ResultRow anchors its thumbnail on the row category', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <ResultRow
          item={rowItem}
          secondClock={NOW}
          onPress={() => {}}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null })}
        />,
      );
    });
    const [focal] = focalOf(renderer);
    expect(focal).toEqual({ x: 0.5, y: 0.56 });
  });

  it('UpcomingRow anchors its thumbnail on the row category', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <UpcomingRow
          item={rowItem}
          onPress={() => {}}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `${amountGbp} 1ZE`, equivalentText: null })}
        />,
      );
    });
    const [focal] = focalOf(renderer);
    expect(focal).toEqual({ x: 0.5, y: 0.56 });
  });
});