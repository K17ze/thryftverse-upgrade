/**
 * Auction home: the loading skeleton must reserve the geometry the live
 * composition actually draws, on both viewport variants, and the three price
 * standings must be distinguishable without colour.
 *
 * Contract under test:
 *  - the featured skeleton box equals the featured image height LiveComposition
 *    passes to AuctionRunwayCard (a portrait crop of the featured column on
 *    wide viewports; a fixed editorial height on narrow ones) plus the runway
 *    card's reserved body block;
 *  - the supporting skeletons reserve the portrait-crop tile the composition
 *    now draws (the tile left the landscape outlier behind);
 *  - the narrow-viewport skeleton mirrors the narrow composition (full-width
 *    featured + supporting grid row) instead of collapsing a zero-width
 *    supporting column;
 *  - AuctionValueLockup states the three standings — starting / current /
 *    final — with distinct visible signatures (two qualifier words and a
 *    deliberate absence), never colour alone.
 *
 * Expected numbers are hard-coded from the published tokens (Space, Radius,
 * TypographyV2, AspectRatio), not re-derived through the implementation's
 * geometry module, so an unmirrored change to either side fails here.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, beforeEach, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: new Proxy({}, { get: () => '#111' }),
    isDark: false,
  }),
}));
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));

// Leaf cards captured as prop sinks — the same pattern the price-standing
// suite uses. The parity claim is about the numbers these leaves receive.
const runwayCalls: Array<Record<string, unknown>> = [];
vi.mock('../components/auction', () => ({
  AuctionRunwayCard: (props: Record<string, unknown>) => {
    runwayCalls.push(props);
    return null;
  },
  AuctionSupportingTile: () => null,
}));
vi.mock('../components/auctionhome/AuctionGridItem', () => ({
  AuctionGridItem: () => null,
}));

// The skeleton reads its layout from the hook; the composition takes it as a
// prop. Mock the hook so both can be handed the exact same viewport facts.
const mocks = vi.hoisted(() => ({ layout: null as unknown }));
vi.mock('../hooks/auctionhome/useAuctionHomeLayout', () => ({
  useAuctionHomeLayout: () => mocks.layout,
}));

import { AuctionSkeletons } from '../components/auction/AuctionSkeletons';
import { LiveComposition } from '../components/auctionhome/LiveComposition';
import { AuctionValueLockup } from '../components/auction/AuctionValueLockup';
import type { AuctionHomeItem } from '../utils/auctionHomeLogic';
import type { AuctionHomeLayout } from '../hooks/auctionhome';

// ── Published-token arithmetic the expectations below rest on ──
// Space: xxs 2, xs 4, sm 8, md 16 (md−2 = 14 top pad)
// TypographyV2 line heights: meta 16, priceHero 30, numericMeta 16,
//   priceList 28, priceGrid 21, body 20
// Runway body reserve   = 14 + 16 + 30 + 16 + 2 + 28 + 16 + (4×3) = 134
// Supporting tile body  =  4 + 16 + 16 + 21 + 16 + (2×3)          =  79
// Grid card body        =  8 + 16 + 21 + 20 + 16 + (4×3)          =  93
const RUNWAY_BODY = 134;
const SUPPORTING_BODY = 79;
const GRID_BODY = 93;

const WIDE_LAYOUT: AuctionHomeLayout = {
  width: 390,
  fullWidth: 358,
  gridColumns: 2,
  gridCardWidth: 167,
  categoryColumns: 3,
  categoryCardWidth: 108,
  isSmallWidth: false,
  featuredWidth: 222,
  supportingColumnWidth: 128,
};

const SMALL_LAYOUT: AuctionHomeLayout = {
  width: 320,
  fullWidth: 288,
  gridColumns: 2,
  gridCardWidth: 132,
  categoryColumns: 3,
  categoryCardWidth: 84,
  isSmallWidth: true,
  featuredWidth: 288,
  supportingColumnWidth: 0,
};

function styleValue(style: unknown, key: 'width' | 'height'): number | undefined {
  const parts = (Array.isArray(style) ? style : [style]).flat(Infinity) as Array<
    Record<string, number> | null
  >;
  for (const part of parts) {
    if (part && typeof part === 'object' && typeof part[key] === 'number') {
      return part[key] as number;
    }
  }
  return undefined;
}

function renderSkeleton(layout: AuctionHomeLayout) {
  mocks.layout = layout;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<AuctionSkeletons />);
  });
  return renderer;
}

function boxesWithTestId(renderer: TestRenderer.ReactTestRenderer, testID: string) {
  // Host instances only: react-native-web wraps View in a forwardRef
  // composite, so an unfiltered findAll matches every box twice.
  return renderer.root.findAll(
    (node) => typeof node.type === 'string' && node.props?.testID === testID,
    { deep: true },
  );
}

describe('AuctionSkeletons reserves the composition geometry', () => {
  it('wide viewport: the featured box is the portrait crop plus the runway body the card really draws', () => {
    const renderer = renderSkeleton(WIDE_LAYOUT);
    const [featured] = boxesWithTestId(renderer, 'auction-skeleton-featured');
    // round(222 / 0.75) = 296 media + 134 reserved body = 430.
    expect(styleValue(featured.props.style, 'width')).toBe(222);
    expect(styleValue(featured.props.style, 'height')).toBe(296 + RUNWAY_BODY);
  });

  it('wide viewport: supporting skeletons reserve the portrait-crop tile height', () => {
    const renderer = renderSkeleton(WIDE_LAYOUT);
    const supporting = boxesWithTestId(renderer, 'auction-skeleton-supporting');
    expect(supporting).toHaveLength(2);
    for (const tile of supporting) {
      // round(128 / 0.75) = 171 media + 79 reserved body = 250.
      expect(styleValue(tile.props.style, 'height')).toBe(171 + SUPPORTING_BODY);
    }
  });

  it('grid skeletons carry the grid card body reservation, not a one-line stub', () => {
    const renderer = renderSkeleton(WIDE_LAYOUT);
    const grids = boxesWithTestId(renderer, 'auction-skeleton-grid');
    expect(grids.length).toBeGreaterThanOrEqual(2);
    for (const grid of grids) {
      expect(styleValue(grid.props.style, 'width')).toBe(WIDE_LAYOUT.gridCardWidth);
      // 167 / 0.75 = 222.67 media + 93 reserved body.
      expect(styleValue(grid.props.style, 'height')).toBeCloseTo(167 / 0.75 + GRID_BODY, 1);
    }
  });

  it('narrow viewport: the skeleton mirrors the narrow composition — full-width featured, no collapsed support column', () => {
    const renderer = renderSkeleton(SMALL_LAYOUT);
    const [featured] = boxesWithTestId(renderer, 'auction-skeleton-featured');
    expect(styleValue(featured.props.style, 'width')).toBe(SMALL_LAYOUT.fullWidth);
    // Fixed 260 editorial height + 134 reserved body.
    expect(styleValue(featured.props.style, 'height')).toBe(260 + RUNWAY_BODY);
    // The narrow composition has no supporting column — the old skeleton drew
    // a zero-width one here; the new one reserves the supporting grid row.
    expect(boxesWithTestId(renderer, 'auction-skeleton-supporting')).toHaveLength(0);
  });
});

describe('LiveComposition draws with the reserved geometry', () => {
  const NOW = Date.parse('2026-12-15T12:00:00Z');
  const hours = (n: number) => n * 60 * 60 * 1000;

  function makeItem(id: string): AuctionHomeItem {
    return {
      id,
      listingId: `list_${id}`,
      sellerId: 'seller_1',
      sellerUsername: 'seller_one',
      sellerDisplayName: null,
      sellerAvatarUrl: null,
      title: `Piece ${id}`,
      imageUrl: '',
      brand: null,
      startsAt: new Date(NOW - hours(1)).toISOString(),
      endsAt: new Date(NOW + hours(1)).toISOString(),
      startingBidGbp: 80,
      currentBidGbp: 0,
      minimumNextBidGbp: 0,
      bidCount: 0,
      buyNowPriceGbp: null,
      reservePriceGbp: null,
      viewerState: 'not_participating',
      isWatched: false,
      winnerBidderId: null,
      cancelledAt: null,
      settledAt: null,
      lifecycle: 'unknown',
      terminalReason: null,
    };
  }

  beforeEach(() => {
    runwayCalls.length = 0;
  });

  it('the featured runway image height equals the featured skeleton media box on the wide viewport', () => {
    const skeleton = renderSkeleton(WIDE_LAYOUT);
    const [featured] = boxesWithTestId(skeleton, 'auction-skeleton-featured');
    const skeletonMedia = (styleValue(featured.props.style, 'height') as number) - RUNWAY_BODY;

    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <LiveComposition
          items={[makeItem('a'), makeItem('b'), makeItem('c')]}
          secondClock={NOW}
          formatValueLockup={(amountGbp: number) => ({ primaryText: `GBP:${amountGbp}`, equivalentText: null })}
          onPressItem={() => {}}
          layout={WIDE_LAYOUT}
        />,
      );
    });

    expect(runwayCalls).toHaveLength(1);
    expect(runwayCalls[0].imageHeight).toBe(skeletonMedia);
    expect(runwayCalls[0].imageHeight).toBe(296);
    act(() => { void renderer.unmount(); });
    act(() => { void skeleton.unmount(); });
  });
});

describe('the three price standings read distinctly without colour', () => {
  const render = (state: 'starting' | 'current' | 'final') => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <AuctionValueLockup primaryText="120" state={state} scale="supporting" />,
      );
    });
    const json = JSON.stringify(renderer.toJSON());
    act(() => { void renderer.unmount(); });
    return json;
  };

  it('starting states its opening ask with a qualifier word', () => {
    expect(render('starting')).toContain('auction.presentation.price.prefix.starting');
  });

  it('current states the running bid with a deliberate absence — no qualifier word', () => {
    const json = render('current');
    expect(json).toContain('120');
    expect(json).not.toContain('prefix');
  });

  it('final states the closing price with its own qualifier word', () => {
    expect(render('final')).toContain('auction.presentation.price.prefix.final');
  });

  it('no two standings render the same visible signature', () => {
    const signatures = [render('starting'), render('current'), render('final')];
    expect(new Set(signatures).size).toBe(3);
  });
});