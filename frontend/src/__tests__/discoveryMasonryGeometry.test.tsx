/**
 * Masonry geometry fidelity — Pinterest base.apk evidence applied.
 *
 * Packaged-resource findings under test:
 *   - `integer/pin_grid_cols`: 2 columns default, 3 @ w590dp, 4 @ w900dp,
 *     5 @ w1200dp — resolved by `resolveDiscoveryFeedColumns`.
 *   - Assembler/renderer column agreement: the scene used to author
 *     `span: 2` units against a hard-coded 3-column renderer, demoting
 *     heroes to fractional-width orphans. Every full-width unit must
 *     carry `span === numColumns` for the SAME value the renderer uses.
 *   - `layout/feed_section_title_view.xml`: a lone start-aligned title on
 *     the grid rail — the DiscoverySectionHeader must render the title
 *     (and only optional affordances), aligned to the shared grid rail.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { StyleSheet, Text, View } from 'react-native';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';
import type { LookApiItem } from '../services/looksApi';
import type { Moodboard, MoodboardItem } from '../services/moodboardApi';
import type { GalleriaCollection } from '../services/galleriaApi';
import {
  assembleDiscoveryFeed,
  DISCOVERY_FEED_COLUMNS,
  insertCollectionRailUnit,
  resolveDiscoveryFeedColumns,
} from '../utils/discoveryFeedAssembly';
import type {
  ListingFeedUnit,
  MoodboardFeedUnit,
  RecommendationBreakFeedUnit,
} from '../contracts/discoveryFeedUnit';
import { DISCOVERY_GRID_GAP, DISCOVERY_GRID_INSET, DISCOVERY_GRID_PADDING } from '../components/discovery/unifiedDiscoveryStyles';

// ── Module-boundary mocks for the header render test (same convention as
// discoveryMediaStates.test.tsx). ──
vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }),
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/AnimatedPressable', () => ({
  // Host element keeps pressability props readable in the tree without
  // pulling reanimated into the test transform (same convention as
  // browseExploreEntries.test.tsx).
  AnimatedPressable: (props: Record<string, unknown>) =>
    React.createElement('animated-pressable', props),
}));

import { DiscoverySectionHeader } from '../components/discover/DiscoverySectionHeader';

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

describe('resolveDiscoveryFeedColumns — packaged pin_grid_cols ladder', () => {
  it('matches integer/pin_grid_cols: 2 default, 3 @ w590, 4 @ w900, 5 @ w1200', () => {
    expect(resolveDiscoveryFeedColumns(360)).toBe(2);
    expect(resolveDiscoveryFeedColumns(393)).toBe(2);
    expect(resolveDiscoveryFeedColumns(589)).toBe(2);
    expect(resolveDiscoveryFeedColumns(590)).toBe(3);
    expect(resolveDiscoveryFeedColumns(768)).toBe(3);
    expect(resolveDiscoveryFeedColumns(899)).toBe(3);
    expect(resolveDiscoveryFeedColumns(900)).toBe(4);
    expect(resolveDiscoveryFeedColumns(1199)).toBe(4);
    expect(resolveDiscoveryFeedColumns(1200)).toBe(5);
    // The canonical phone count stays the packaged default — Discover's
    // previous hard-coded 3 authored spans the renderer never honoured.
    expect(DISCOVERY_FEED_COLUMNS).toBe(2);
  });
});

describe('assembleDiscoveryFeed — spans agree with the renderer columns', () => {
  const landscapeListing = listing('hero', { mediaAspectRatio: 1.4 });

  it('hero listings carry span === numColumns at every ladder rung', () => {
    for (const columns of [2, 3, 4, 5]) {
      const units = assembleDiscoveryFeed([landscapeListing, listing('a'), listing('b')], columns);
      const hero = units.find((u) => u.id === 'listing:hero') as ListingFeedUnit;
      expect(hero.span).toBe(columns);
    }
  });

  it('phone-width hero is a true full-width unit, not a 2-of-3 orphan', () => {
    // Regression: the scene passed 3 columns to the renderer while heroes
    // were authored for 2 — a hero rendered at ⅔ width inside the stagger.
    const phoneColumns = resolveDiscoveryFeedColumns(390);
    const units = assembleDiscoveryFeed([landscapeListing, listing('a')], phoneColumns);
    const hero = units.find((u) => u.id === 'listing:hero') as ListingFeedUnit;
    expect(phoneColumns).toBe(2);
    expect(hero.span).toBe(phoneColumns);
  });

  it('breaks and moodboards span the full column count', () => {
    const units = assembleDiscoveryFeed([listing('a'), listing('b'), listing('c')], 2, {
      looks: [look()],
      moodboards: [moodboard()],
    });
    for (const unit of units) {
      if (unit.type === 'recommendation_break') {
        expect((unit as RecommendationBreakFeedUnit).span).toBe(2);
      }
      if (unit.type === 'moodboard') {
        expect((unit as MoodboardFeedUnit).span).toBe(2);
      }
    }
    expect(units.some((u) => u.type === 'recommendation_break')).toBe(true);
    expect(units.some((u) => u.type === 'moodboard')).toBe(true);
  });

  it('collection rail spans the full column count when woven in', () => {
    const listings = Array.from({ length: 8 }, (_, i) => listing(`l${i}`));
    const units = insertCollectionRailUnit(
      assembleDiscoveryFeed(listings, 2),
      [{ id: 'col-1', title: 'Vintage coats' } as unknown as GalleriaCollection],
      2,
    );
    const rail = units.find((u) => u.type === 'collection_rail');
    expect(rail?.span).toBe(2);
  });
});

describe('grid gutter constants — adopted discovery grid grammar', () => {
  it('pins the canonical 8pt inter-brick gutter and 16pt edge rail', () => {
    // Adopted grammar: Pinterest's packaged 9dp `pin_grid_cell_margin`
    // quantizes to the 4pt scale's 8pt rung; the 16dp keyline is the one
    // true gutter (cross-reference-aesthetics.md: "16dp keyline is the one
    // true gutter").
    expect(DISCOVERY_GRID_GAP).toBe(8);
    expect(DISCOVERY_GRID_PADDING).toBe(16);
    // The container inset derives from the same constants — one source of
    // truth for the bleed math headers opt out with.
    expect(DISCOVERY_GRID_INSET).toBeCloseTo(DISCOVERY_GRID_PADDING - DISCOVERY_GRID_GAP / 2, 5);
  });
});

describe('DiscoverySectionHeader — single rail-aligned title', () => {
  it('renders the title on the grid rail with no kicker when omitted', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<DiscoverySectionHeader title="Fresh finds" />);
    });
    const texts = tree.root.findAllByType(Text);
    expect(texts).toHaveLength(1);
    expect(texts[0].props.children).toBe('Fresh finds');
    expect(texts[0].props.numberOfLines).toBe(1);
    // Container sits on the shared 16pt discovery rail — the packaged
    // section title is a lone edge-aligned text, not an inset block.
    const container = tree.root.findAllByType(View)[0];
    const flat = StyleSheet.flatten(container.props.style);
    expect(flat.paddingHorizontal).toBe(DISCOVERY_GRID_PADDING);
    expect(flat.marginBottom).toBe(8);
    await act(async () => { tree.unmount(); });
  });

  it('renders the optional action as a single trailing affordance', async () => {
    const onAction = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(
        <DiscoverySectionHeader kicker="curated" title="Collections" actionLabel="See all" onAction={onAction} />,
      );
    });
    const labels = tree.root.findAllByType(Text).map((node) => node.props.children);
    expect(labels).toEqual(['curated', 'Collections', 'See all']);
    await act(async () => { tree.unmount(); });
  });
});
