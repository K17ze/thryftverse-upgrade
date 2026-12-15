/**
 * Home feed editorial-rhythm contract.
 *
 * The home feed's above-fold promise: ONE dominant media object (the
 * full-span hero at index 0), never two adjacent featured tiles, and a
 * loading skeleton that reserves the hero's exact final geometry. These are
 * the observable acceptance terms for the hero-led composition, pinned as
 * tests so a later pass cannot silently flatten the feed back into a field
 * of equal cards.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { FeedLayout } from '../../theme/designTokens';
import { LIGHT_COLORS } from '../../constants/colors';
import {
  HERO_MEDIA_HEIGHT_RATIO,
  editorialRowWidth,
  heroMediaHeight,
  isEditorialIndex,
  toEditorialTile,
} from './homeFeedEditorial';
import { composeHomeFeed, isSupportMarker, isLookMarker, type FeedDataItem } from '../../presentation/homeFeedComposition';
import { toHomeDiscoveryItemVM, type HomeDiscoveryItemVM } from '../../presentation/homeDiscoveryViewModel';
import { HomeMasonryFeed } from './HomeMasonryFeed';

vi.mock('@shopify/flash-list', () => ({ FlashList: (props: Record<string, unknown>) => React.createElement('feed-list', props) }));
vi.mock('../../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../discover/HomeDiscoveryCard', () => ({ HomeDiscoveryCard: (props: Record<string, unknown>) => React.createElement('product-card', props) }));
vi.mock('./HomeLookBreak', () => ({ HomeLookBreak: () => React.createElement('look-rail') }));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('animated-pressable', props) }));
vi.mock('../../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));

const baseVM = toHomeDiscoveryItemVM(
  { id: 'listing', sellerId: 'seller', title: 'Wool coat', price: 40, brand: 'Acne Studios', condition: 'Good', size: null, category: 'Outerwear', images: ['coat.jpg'], likes: 0, description: '' },
  { currency: 'GBP', isSaved: false },
);

describe('home feed editorial rhythm', () => {
  it('opens the feed with the hero and never places two editorial tiles adjacent', () => {
    expect(isEditorialIndex(0)).toBe(true);
    const editorial: number[] = [];
    for (let index = 0; index < 500; index++) {
      if (isEditorialIndex(index)) editorial.push(index);
    }
    for (let i = 1; i < editorial.length; i++) {
      expect(editorial[i] - editorial[i - 1], `gap after index ${editorial[i - 1]}`).toBeGreaterThan(1);
    }
    // Deterministic: the same sequence on every evaluation — data refreshes
    // never reshuffle the rhythm (randomness would jump the layout).
    for (let index = 0; index < 200; index++) {
      expect(isEditorialIndex(index)).toBe(editorial.includes(index));
    }
    // The first break after the hero lands inside the first screens of the
    // feed (rhythm blocks are 6–10 products) — the editorial cadence keeps
    // breaking above and just past the fold, never miles down.
    const firstBreakAfterHero = editorial[1];
    expect(firstBreakAfterHero).toBeGreaterThanOrEqual(6);
    expect(firstBreakAfterHero).toBeLessThanOrEqual(10);
  });

  it('the editorial tile is pure decoration: fixed hero frame, no measurement reservation, original untouched', () => {
    const source: HomeDiscoveryItemVM = {
      ...baseVM,
      mediaHeightRatio: 1.42,
      media: { ...baseVM.media, measurementKey: 'measured-key' },
    };
    const editorial = toEditorialTile(source);
    expect(editorial.featured).toBe(true);
    expect(editorial.mediaHeightRatio).toBe(HERO_MEDIA_HEIGHT_RATIO);
    expect(editorial.media.measurementKey).toBeUndefined();
    // Identity and media source survive verbatim — the hero is a composition
    // decision over real feed data, never a different item.
    expect(editorial.media.uri).toBe(source.media.uri);
    expect(editorial.identity).toBe(source.identity);
    expect(editorial.price).toBe(source.price);
    // The source VM is not mutated.
    expect(source.featured).toBeUndefined();
    expect(source.mediaHeightRatio).toBe(1.42);
    expect(source.media.measurementKey).toBe('measured-key');
  });

  it('hero geometry is one formula: the masonry width and the skeleton reservation cannot drift', () => {
    // Phone rungs of the published ladder — the hero is a full row on every.
    for (const width of [375, 390, 412, 590, 768]) {
      const columns = FeedLayout.columnsFor(width);
      const rowWidth = editorialRowWidth(FeedLayout.tileWidth(width, columns), columns);
      const heroHeight = heroMediaHeight(rowWidth);
      // Dominant by construction: the hero row is wider than any single tile
      // by close to the column count, and its media alone outweighs a tile.
      const tile = FeedLayout.tileWidth(width, columns);
      expect(rowWidth).toBeGreaterThan(tile * 1.8);
      expect(heroHeight).toBe(Math.round(rowWidth * HERO_MEDIA_HEIGHT_RATIO));
      // The dominant object stays dominant on a phone first viewport: at
      // least ~300pt of media above a caption line.
      if (columns === 2) expect(heroHeight).toBeGreaterThanOrEqual(300);
    }
  });

  it('full-span markers never strand a half row beside the hero', () => {
    const products = Array.from({ length: 16 }, (_, index) => ({
      ...baseVM,
      id: `item-${index}`,
      routeId: `listing-${index}`,
    }));
    const looks = [{ id: 'look', mediaUri: 'look.jpg' }];

    // Legacy two-column, no hero: the authored slots are unchanged.
    const legacy = composeHomeFeed(products, looks, true);
    expect(isSupportMarker(legacy[4])).toBe(true);
    expect(isLookMarker(legacy[13])).toBe(true);

    // Hero-led feed (index 0 editorial, two columns): the support rail must
    // shift to the next parity-safe slot so no half row is stranded beside it.
    const heroProducts = products.map((product, index) =>
      index === 0 ? toEditorialTile(product) : product);
    const heroFeed = composeHomeFeed(heroProducts, looks, true, 2);
    expect(isSupportMarker(heroFeed[0])).toBe(false);
    expect((heroFeed[0] as HomeDiscoveryItemVM).featured).toBe(true);
    expect(isSupportMarker(heroFeed[4])).toBe(false);
    expect(isSupportMarker(heroFeed[5])).toBe(true);
    // The hero consumes a full row without contributing a single-span tile,
    // so the looks break shifts one slot too: hero + 12 tiles = whole rows.
    expect(isLookMarker(heroFeed[13])).toBe(false);
    expect(isLookMarker(heroFeed[14])).toBe(true);

    // Three-column windows resolve their own parity — the marker positions
    // are checked against the live ladder count, not a phone assumption.
    const wide = composeHomeFeed(products, looks, true, 3);
    const supportAt = wide.findIndex(isSupportMarker);
    let singlesBeforeSupport = 0;
    for (let i = 0; i < supportAt; i++) {
      if (!isLookMarker(wide[i]) && !isSupportMarker(wide[i])) singlesBeforeSupport++;
    }
    expect(singlesBeforeSupport % 3).toBe(0);
  });

  it('the masonry renders the editorial tile at the shared full-row width and span', async () => {
    const hero = toEditorialTile({ ...baseVM, id: 'hero', routeId: 'listing-hero' });
    const regular = { ...baseVM, id: 'regular', routeId: 'listing-regular' };
    const data: FeedDataItem[] = [hero, regular];
    const open = vi.fn(); const peek = vi.fn(); const hide = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<HomeMasonryFeed
      feedOpacity={{ value: 1 } as React.ComponentProps<typeof HomeMasonryFeed>['feedOpacity']}
      data={data} contentContainerStyle={{}} onScroll={vi.fn()}
      gridTileWidth={170} windowWidth={360} formatPrice={() => '£40'}
      onTilePress={open} onTileLongPress={peek} onHideTile={hide} activePlaybackKey={null} />); });
    const grid = tree.root.findByType('feed-list' as never);

    // The editorial tile spans the whole resolved row …
    const heroLayout: { span?: number } = {};
    grid.props.overrideItemLayout(heroLayout, hero);
    expect(heroLayout.span).toBe(FeedLayout.columnsFor(360));
    const regularLayout: { span?: number } = {};
    grid.props.overrideItemLayout(regularLayout, regular);
    expect(regularLayout.span).toBe(1);

    // … and renders at exactly the width the skeleton reserves.
    let heroCard!: TestRenderer.ReactTestRenderer;
    await act(async () => { heroCard = TestRenderer.create(grid.props.renderItem({ item: hero, index: 0 })); });
    const heroNode = heroCard.root.findByType('product-card' as never);
    expect(heroNode.props.tileWidth).toBe(editorialRowWidth(170, 2));
    let regularCard!: TestRenderer.ReactTestRenderer;
    await act(async () => { regularCard = TestRenderer.create(grid.props.renderItem({ item: regular, index: 1 })); });
    const regularNode = regularCard.root.findByType('product-card' as never);
    expect(regularNode.props.tileWidth).toBe(170);
    await act(async () => { tree.unmount(); heroCard.unmount(); regularCard.unmount(); });
  });
});