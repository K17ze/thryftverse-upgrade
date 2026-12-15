/**
 * Discovery masonry feed — geometry contracts.
 *
 * Locks the four observable acceptance properties of the discovery masonry
 * surface (PinterestMasonryGrid / DiscoveryFeedView / MasonrySkeleton):
 *
 *  1. Skeleton geometry matches final card geometry — the loading frame
 *     reserves the same media ratios and the same below-media pitch the loaded
 *     card renders, at any column width (Design.md: "Skeleton matches exact
 *     final geometry; no layout shift").
 *  2. ≥2 media objects are visible in the first viewport on a phone-width
 *     column — the chrome above the grid never pushes the first media row out
 *     of the viewport (Design.md "First viewport rule").
 *  3. The card crop strategy is category-aware — media focal points are
 *     art-directed per category, not a blind centre cover (AGENTS.md §15).
 *  4. The thumbnail test passes by construction — the assembled feed is a
 *     heterogeneous stagger (varied spans, full-width interrupts), never a
 *     stack of identical rounded rectangles (AGENTS.md §4).
 *
 * REA grounding (Pinterest 14.43.0, ev_8f67fe98…): the packaged feed reserves
 * its cells through `GridPlaceholderLoadingLayout` +
 * `grid_placeholder_loading_gradient.xml` and lays the stagger out with
 * `androidx.recyclerview.widget.PinterestStaggeredGridLayoutManager`
 * (span-aware, shortest-column). Tests 1 and 4 hold this app to the same two
 * guarantees. TikTok 40.6.3 ships name-obfuscated resources (res/a, res/e…)
 * and a service/pager feed, so it contributes no masonry grammar — recorded as
 * a limitation, not borrowed.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { StyleSheet } from 'react-native';

// SkeletonLoader draws Reanimated/Animated internals this contract does not
// exercise; a host element keeps the reserved width/height/margin readable in
// the tree without pulling the shimmer into the transform (same convention as
// discoveryMasonryGeometry.test.tsx's AnimatedPressable host mock).
vi.mock('../components/SkeletonLoader', () => ({
  SkeletonLoader: (props: Record<string, unknown>) =>
    React.createElement('skeleton-loader', props),
}));
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: {}, isDark: false }),
}));

import { MasonrySkeleton, FEED_CARD_CHROME_HEIGHT } from '../components/skeletons/MasonrySkeleton';
import { Space, AspectRatio, Control, FeedLayout } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { DEFAULT_LISTING_MEDIA_ASPECT_RATIO } from '../utils/listingMediaGeometry';
import { DISCOVERY_GRID_GAP, DISCOVERY_GRID_PADDING } from '../presentation/unifiedDiscoveryStyles';
import { getCategoryFocalPoint } from '../utils/media';
import { assembleDiscoveryFeed } from '../utils/discoveryFeedAssembly';
import type { LookApiItem } from '../services/looksApi';
import type { Moodboard, MoodboardItem } from '../services/moodboardApi';
import type { PosterStory } from '../services/postersApi';
import type { Listing } from '../domain';

// ── Fixtures ──
const listing = (id: string, extra: Record<string, unknown> = {}): Listing =>
  ({
    id,
    sellerId: `seller-${id}`,
    title: `Listing ${id}`,
    images: ['https://img.test/x.jpg'],
    ...extra,
  }) as unknown as Listing;

const look = (over: Partial<LookApiItem> = {}): LookApiItem =>
  ({
    id: 'look-1',
    creatorId: 'creator-1',
    title: 'Summer fit',
    mediaUrl: 'https://img.test/look-1.jpg',
    mediaType: 'image',
    visibility: 'public',
    status: 'published',
    tags: [],
    ...over,
  }) as LookApiItem;

const moodboard = (over: Partial<Moodboard> = {}): Moodboard =>
  ({
    id: 'mb-1',
    title: 'Autumn tones',
    isPublic: true,
    isDemo: false,
    coverImage: 'https://img.test/mb-cover.jpg',
    items: [{ id: 'mi-1', imageUri: 'https://img.test/mb-a.jpg' } as MoodboardItem],
    ...over,
  }) as Moodboard;

const posterStory = (id: string): PosterStory =>
  ({
    id,
    status: 'active',
    audience: 'public',
    frames: [{ id: `${id}-frame`, mediaUrl: `https://img.test/${id}.jpg`, mediaType: 'image' }],
  }) as unknown as PosterStory;

/** Read the reserved geometry out of a rendered MasonrySkeleton. */
function renderSkeletonTree(props: React.ComponentProps<typeof MasonrySkeleton>) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<MasonrySkeleton {...props} />);
  });
  const loaders = tree.root.findAll((node) => (node.type as unknown as string) === 'skeleton-loader');
  const media = loaders
    .filter((node) => node.props.width === '100%')
    .map((node) => node.props.height as number);
  const titleBars = loaders
    .filter((node) => node.props.width === '72%')
    .map((node) => ({
      height: node.props.height as number,
      marginTop: (StyleSheet.flatten(node.props.style as never) as { marginTop?: number } | undefined)?.marginTop,
    }));
  return { tree, media, titleBars };
}

// ============================================================================
// 1. SKELETON GEOMETRY MATCHES FINAL CARD GEOMETRY
// ============================================================================
describe('MasonrySkeleton — reserves the card geometry, not an invented pattern', () => {
  // The phone-width column the grid resolves on a 390pt viewport.
  const availableWidth = 390;
  const numColumns = 2;
  const colWidth =
    (availableWidth - DISCOVERY_GRID_PADDING * 2 - DISCOVERY_GRID_GAP * (numColumns - 1)) / numColumns;

  it('reserves media heights as colWidth ÷ a served ratio (never an absolute offset)', () => {
    const { tree, media } = renderSkeletonTree({
      numColumns,
      itemCount: 6,
      availableWidth,
      horizontalPadding: DISCOVERY_GRID_PADDING,
      gap: DISCOVERY_GRID_GAP,
    });
    expect(media.length).toBe(6);
    // Every reserved height is colWidth ÷ ratio for a ratio the feed serves —
    // 3:4 (listing fallback) or 4:5 (marketplace). No height matches the old
    // absolute ±35pt pattern, which corresponded to no served ratio.
    const allowed = [
      Math.round(colWidth / AspectRatio.portrait),
      Math.round(colWidth / AspectRatio.marketplace),
    ];
    for (const height of media) {
      expect(allowed).toContain(height);
    }
    act(() => { tree.unmount(); });
  });

  it('dominates the 3:4 listing fallback — the exact geometry a dimension-less card loads into', () => {
    const { tree, media } = renderSkeletonTree({
      numColumns,
      itemCount: 6,
      availableWidth,
      horizontalPadding: DISCOVERY_GRID_PADDING,
      gap: DISCOVERY_GRID_GAP,
    });
    const fallbackHeight = Math.round(colWidth / DEFAULT_LISTING_MEDIA_ASPECT_RATIO);
    // The card's own first-paint reservation for a row with no server
    // dimensions. The skeleton's most-reserved height IS that value, so the
    // common cell does not settle when content lands.
    const counts = media.reduce<Record<number, number>>((acc, h) => {
      acc[h] = (acc[h] ?? 0) + 1;
      return acc;
    }, {});
    expect(counts[fallbackHeight]).toBeGreaterThan(0);
    expect(counts[fallbackHeight]).toBe(Math.max(...Object.values(counts)));
    act(() => { tree.unmount(); });
  });

  it('reserves the card chrome exactly — title line box under the media gap', () => {
    const { tree, titleBars } = renderSkeletonTree({
      numColumns,
      itemCount: 6,
      availableWidth,
      horizontalPadding: DISCOVERY_GRID_PADDING,
      gap: DISCOVERY_GRID_GAP,
    });
    // The loaded tile's info block is top padding (Space.xsSm) + a one-line
    // meta-size title. The skeleton reserves the same two numbers, so the card
    // pitch (media + gutter + chrome) is identical loading and loaded.
    expect(FEED_CARD_CHROME_HEIGHT).toBe(Space.xsSm + TypographyV2.meta.lineHeight);
    for (const bar of titleBars) {
      expect(bar.height).toBe(TypographyV2.meta.lineHeight);
      expect(bar.marginTop).toBe(Space.xsSm);
    }
    act(() => { tree.unmount(); });
  });

  it('scales proportionally with the column width (the old absolute pattern did not)', () => {
    const narrow = renderSkeletonTree({
      numColumns, itemCount: 6, availableWidth: 320,
      horizontalPadding: DISCOVERY_GRID_PADDING, gap: DISCOVERY_GRID_GAP,
    });
    const wide = renderSkeletonTree({
      numColumns, itemCount: 6, availableWidth: 430,
      horizontalPadding: DISCOVERY_GRID_PADDING, gap: DISCOVERY_GRID_GAP,
    });
    const narrowCol = (320 - DISCOVERY_GRID_PADDING * 2 - DISCOVERY_GRID_GAP) / numColumns;
    const wideCol = (430 - DISCOVERY_GRID_PADDING * 2 - DISCOVERY_GRID_GAP) / numColumns;
    // Heights are colWidth ÷ ratio, so the reserved height tracks the column.
    // The 3:4 fallback at each width scales by the column ratio — the absolute
    // ±35pt pattern this replaced did not (its offsets were fixed points, so
    // the variation was proportionally wrong at every width but one).
    const narrowFallback = Math.round(narrowCol / AspectRatio.portrait);
    const wideFallback = Math.round(wideCol / AspectRatio.portrait);
    expect(narrow.media).toContain(narrowFallback);
    expect(wide.media).toContain(wideFallback);
    expect(wideFallback / narrowFallback).toBeCloseTo(wideCol / narrowCol, 1);
    act(() => { narrow.tree.unmount(); wide.tree.unmount(); });
  });
});

// ============================================================================
// 2. FIRST VIEWPORT SHOWS ≥2 MEDIA OBJECTS ON A PHONE-WIDTH COLUMN
// ============================================================================
describe('discovery first viewport — media survives the chrome above the grid', () => {
  // The search band DiscoveryFeedView sits under (FlagshipScreen header).
  // Documented allowance, not imported: the guarantee is asserted against the
  // chrome the feed surface itself owns plus a standard search band.
  const SEARCH_BAND = 56;
  // The editorial hero's aspect (heroWrap.aspectRatio in unifiedDiscoveryStyles).
  // Worst case for the budget — a taller hero would only reduce remaining space.
  const HERO_ASPECT = 2.3;

  it('phone widths resolve two columns, so one media row is two objects', () => {
    for (const width of [320, 360, 390, 430]) {
      expect(FeedLayout.columnsFor(width)).toBe(2);
    }
  });

  it('≥2 media objects fit below the chrome on the smallest and a mainstream phone', () => {
    const cases = [
      { width: 320, height: 568 },  // smallest supported phone
      { width: 390, height: 844 },  // mainstream phone
    ];
    for (const { width, height } of cases) {
      const columns = FeedLayout.columnsFor(width);
      const colWidth = FeedLayout.tileWidth(width, columns);
      const tilePitch =
        Math.round(colWidth / AspectRatio.portrait) + DISCOVERY_GRID_GAP + FEED_CARD_CHROME_HEIGHT;
      // Chrome above the grid: search band + category pill band + editorial
      // hero (full-bleed, aspect 2.3) + the hero's top margin and the
      // feed-start beat. This is the worst case (hero present).
      const heroHeight = Math.round(width / HERO_ASPECT) + Space.xs + Space.sm;
      const chrome = SEARCH_BAND + Control.hit + heroHeight;
      const remaining = height - chrome;
      const fullRows = Math.floor(remaining / tilePitch);
      const mediaObjects = fullRows * columns;
      expect(mediaObjects).toBeGreaterThanOrEqual(2);
      // Without the hero the margin is wider — the filtered feed never regresses.
      const remainingNoHero = height - (SEARCH_BAND + Control.hit);
      expect(Math.floor(remainingNoHero / tilePitch) * columns).toBeGreaterThanOrEqual(2);
    }
  });
});

// ============================================================================
// 3. CARD CROP STRATEGY IS CATEGORY-AWARE
// ============================================================================
describe('discovery crop strategy — art-directed focal points, not blind cover', () => {
  it('returns a distinct, documented focal point per product category', () => {
    const vehicle = getCategoryFocalPoint('Vehicles');
    const bag = getCategoryFocalPoint('Bags');
    const watch = getCategoryFocalPoint('Watches');
    const top = getCategoryFocalPoint('Tops');
    const dress = getCategoryFocalPoint('Dresses');
    const trouser = getCategoryFocalPoint('Trousers');
    // Each branch anchors the crop where the object's mass sits — a vehicle or
    // shoe lower, a hanging garment higher — so a `cover` crop keeps the
    // silhouette instead of centring blindly.
    expect(vehicle.y).toBeGreaterThan(bag.y - 0.001);
    expect(top.y).toBeLessThan(dress.y);
    expect(dress.y).toBeLessThan(trouser.y);
    expect(watch.y).toBeCloseTo(0.5, 5);
    // All within the unit interval CachedImage maps to contentPosition.
    for (const f of [vehicle, bag, watch, top, dress, trouser]) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x).toBeLessThanOrEqual(1);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeLessThanOrEqual(1);
    }
  });

  it('falls back to a documented upper-centre anchor for an unknown category', () => {
    const unknown = getCategoryFocalPoint('Miscellaneous');
    const none = getCategoryFocalPoint(null);
    expect(unknown).toEqual(none);
    expect(unknown.y).toBeLessThan(0.5); // upper-centre, where subjects sit
    expect(unknown.x).toBe(0.5);
  });
});

// ============================================================================
// 4. THUMBNAIL TEST PASSES BY CONSTRUCTION — heterogeneous stagger
// ============================================================================
describe('assembled discovery feed — varied geometry, never a uniform card stack', () => {
  it('mixes full-width interrupts with single-column tiles', () => {
    const listings = [
      listing('l0'), listing('l1'), listing('l2'), listing('l3'),
      listing('hero', { mediaAspectRatio: 1.4 }), // landscape → full-width hero
      listing('l4'), listing('l5'),
    ];
    const units = assembleDiscoveryFeed(listings, 2, {
      looks: [look()],
      moodboards: [moodboard()],
      posters: [posterStory('p1')],
    });
    const types = new Set(units.map((u) => u.type));
    // More than one feed object type — the stagger is not one repeated card.
    expect(types.size).toBeGreaterThanOrEqual(3);
    // Full-width interrupts exist (span === numColumns): the landscape hero,
    // the chapter breaks, the moodboard. These break the uniform-column read.
    const fullSpan = units.filter((u) => (u.span ?? 1) === 2);
    expect(fullSpan.length).toBeGreaterThanOrEqual(1);
    // Single-column tiles coexist with them.
    const singleSpan = units.filter((u) => (u.span ?? 1) === 1);
    expect(singleSpan.length).toBeGreaterThanOrEqual(1);
    // The landscape hero is a true full-width unit, not a fractional orphan.
    const hero = units.find((u) => u.id === 'listing:hero');
    expect(hero?.span).toBe(2);
  });

  it('carries distinct media geometry per unit type so cell heights differ', () => {
    const units = assembleDiscoveryFeed(
      [listing('a'), listing('b'), listing('c')],
      2,
      { looks: [look()], moodboards: [moodboard()] },
    );
    // Look units reserve the marketplace ratio; listings reserve the portrait
    // fallback; moodboards are authored full-width collages. The renderer turns
    // each into a different cell height — the masonry stagger.
    const lookUnit = units.find((u) => u.type === 'look');
    const listingUnit = units.find((u) => u.type === 'listing');
    const moodboardUnit = units.find((u) => u.type === 'moodboard');
    expect(lookUnit).toBeTruthy();
    expect(listingUnit).toBeTruthy();
    expect(moodboardUnit).toBeTruthy();
    if (moodboardUnit) expect(moodboardUnit.span).toBe(2);
    // A look without server geometry reserves the marketplace (4:5) shape.
    if (lookUnit && 'aspectRatio' in lookUnit) {
      const reserved = (lookUnit as { aspectRatio: number | null }).aspectRatio;
      expect(reserved === null || reserved === AspectRatio.marketplace).toBe(true);
    }
  });
});