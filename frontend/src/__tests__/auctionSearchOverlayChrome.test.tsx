/**
 * auctionSearchOverlayChrome.test.tsx — the auction search overlay's field
 * and idle grammar, locked after the chrome-convergence pass.
 *
 * The overlay had drifted from the app's own search system in three
 * observable ways; each is pinned here at the behaviour level, in the same
 * shapes the sibling search surfaces are locked in (DiscoverySearchHeader's
 * capsule wiring in discoveryRailsComposition, the landing's history rows in
 * discoverySearchLandingRecents):
 *
 *  1. The field was a hand-rolled TextInput — `surfaceAlt` fill, `Radius.md`,
 *     a hairline border, no published height — where discovery, inbox,
 *     settings and new-message search all render `AppSearchBar`, the published
 *     capsule (surface fill, Radius.xl, the 1pt `borderInteractive` boundary,
 *     the 48pt `ChromeGeometry.searchField`). The overlay now hands the field
 *     to the primitive; the only style it contributes is the band-width slot.
 *  2. A scope band restated, under a second hairline, the scope the
 *     placeholder already names in full per scope. It is gone: the
 *     `scopeNotice` string renders nowhere on this surface.
 *  3. The idle state was a pill cloud — recents wearing the queue-position
 *     `pending` concept, categories wearing a cart concept — where the
 *     surfaces that own this grammar ship flat 44pt history rows with the
 *     app's clock mark (DiscoverySearchLanding) and the category index's own
 *     tiles (VisualCategoryTile). Recents now render as rows on the published
 *     44pt rhythm carrying `concept="clock"`; categories render through the
 *     shared tile at the grid's resolved width.
 *
 * The cold-start fallback (no recents and no categories) is the auction
 * family's inline two-line note — SellerAuctionEmptyState's grammar — with
 * the idle hint as the title line and the recents note as the supporting
 * line, not a lone centred line.
 */
import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SearchOverlay } from '../components/auctionhome/SearchOverlay';

// ── Shared mutable harness (hoisted so mock factories can close over it) ──
const h = vi.hoisted(() => ({
  searchBarProps: { current: null as any },
  categoryTiles: { current: [] as any[] },
  onChangeQuery: vi.fn(),
  onSelectCategory: vi.fn(),
  onClearRecentSearches: vi.fn(),
  onClose: vi.fn(),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});

// `t` returns the key so assertions can name the exact string a surface
// renders; the two interpolated a11y keys carry their term so a row can be
// told which term it belongs to.
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({
    t: (key: string, values?: Record<string, string>) =>
      values?.term ? `${key}:${values.term}` : key,
  }),
}));

vi.mock('../components/AnimatedPressable', async () => {
  const React = await import('react');
  return {
    AnimatedPressable: (props: Record<string, unknown>) =>
      React.createElement('AnimatedPressable', props),
  };
});

vi.mock('../components/common/AppIcon', async () => {
  const React = await import('react');
  return {
    AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props),
  };
});

// The field primitive is stubbed as a props recorder: the assertion is about
// what the overlay passes (the scope placeholder, the width-only slot), and
// the capsule geometry itself belongs to the primitive.
vi.mock('../components/ui/AppSearchBar', async () => {
  const React = await import('react');
  return {
    AppSearchBar: (props: any) => {
      h.searchBarProps.current = props;
      return React.createElement('AppSearchBarStub', {
        placeholder: props.placeholder,
      });
    },
  };
});

// Same recorder shape for the category tile: the overlay's contract is what
// it hands the shared tile, not the tile's own drawing.
vi.mock('../components/discover/VisualCategoryTile', async () => {
  const React = await import('react');
  return {
    VisualCategoryTile: (props: any) => {
      h.categoryTiles.current.push(props);
      return React.createElement('VisualCategoryTileStub', { title: props.title });
    },
  };
});

vi.mock('../components/auction', async () => {
  const React = await import('react');
  return { AuctionSkeletons: (props: Record<string, unknown>) => React.createElement('AuctionSkeletons', props) };
});

vi.mock('../components/auctionhome/AuctionGridItem', async () => {
  const React = await import('react');
  return {
    AuctionGridItem: (props: Record<string, unknown>) => React.createElement('AuctionGridItem', props),
  };
});

vi.mock('../components/EmptyState', () => ({ EmptyState: () => null }));

vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn(), selection: vi.fn() } }));

// The layout hook reads the window; the test pins one deterministic width so
// the category grid's resolved cell width is a fact, not a device.
vi.mock('../hooks/auctionhome/useAuctionHomeLayout', () => ({
  useAuctionHomeLayout: () => ({
    width: 375,
    fullWidth: 343,
    gridColumns: 2,
    gridCardWidth: 167.5,
    categoryColumns: 3,
    categoryCardWidth: 109.67,
    isSmallWidth: false,
    featuredWidth: 212.66,
    supportingColumnWidth: 122.34,
  }),
}));

type OverlayProps = React.ComponentProps<typeof SearchOverlay>;

function renderOverlay(overrides: Partial<OverlayProps> = {}) {
  const props: OverlayProps = {
    scope: 'live',
    query: '',
    onChangeQuery: h.onChangeQuery,
    onClose: h.onClose,
    isSearching: false,
    searchState: { query: '', status: 'idle', items: [], cursor: null },
    secondClock: 1_700_000_000_000,
    formatValueLockup: () => ({ primaryText: '0 1ZE', equivalentText: null }),
    onPressItem: vi.fn(),
    refreshing: false,
    onRefresh: vi.fn(),
    onEndReached: vi.fn(),
    recentSearches: [],
    onClearRecentSearches: h.onClearRecentSearches,
    onSelectCategory: h.onSelectCategory,
    categoryWorlds: [],
    ...overrides,
  };
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => {
    renderer = TestRenderer.create(<SearchOverlay {...props} />);
  });
  return renderer;
}

function renderedTexts(renderer: TestRenderer.ReactTestRenderer): unknown[] {
  return renderer.root.findAllByType(Text).map((node) => node.props.children);
}

beforeEach(() => {
  h.searchBarProps.current = null;
  h.categoryTiles.current = [];
  h.onChangeQuery.mockClear();
  h.onSelectCategory.mockClear();
  h.onClearRecentSearches.mockClear();
  h.onClose.mockClear();
});

describe('auction search overlay — the search field', () => {
  it('hands the field to AppSearchBar with the scope placeholder and claims no capsule geometry', () => {
    renderOverlay({ scope: 'live' });

    // The field is the published primitive, not a hand-rolled TextInput: the
    // placeholder names the scope in full, exactly as the other search
    // surfaces' fields are handed to the primitive.
    expect(h.searchBarProps.current).not.toBeNull();
    expect(h.searchBarProps.current.placeholder).toBe('auction.search.placeholderLive');
    expect(h.searchBarProps.current.value).toBe('');
    expect(h.searchBarProps.current.onChangeText).toBe(h.onChangeQuery);
    // The only style the overlay contributes is the band-width slot — a fill,
    // boundary, radius or height here would re-state the capsule the
    // primitive owns.
    expect(h.searchBarProps.current.containerStyle).toEqual({ flex: 1 });
    // The keyboard contract the hand-rolled input carried is preserved.
    expect(h.searchBarProps.current.inputProps).toEqual({ autoFocus: true, returnKeyType: 'search' });

    // The close target survives the convergence: a labelled pressable that
    // closes the overlay.
    const renderer = renderOverlay();
    const close = renderer.root.find(
      (node) => node.type === ('AnimatedPressable' as never)
        && node.props.accessibilityLabel === 'auction.search.closeA11y',
    );
    act(() => { close.props.onPress(); });
    expect(h.onClose).toHaveBeenCalledOnce();
  });

  it('states the scope once — in the placeholder — with no restated band', () => {
    const renderer = renderOverlay({ scope: 'watching', recentSearches: ['nike'] });

    // The scope-notice sentence the band used to render appears nowhere.
    expect(renderedTexts(renderer)).not.toContain('auction.search.scopeNotice');
    // The scope label strings the band assembled are gone with it.
    const texts = renderedTexts(renderer);
    expect(texts).not.toContain('auction.search.scopeWatching');
    // The placeholder still carries the scope, per scope.
    expect(h.searchBarProps.current.placeholder).toBe('auction.search.placeholderWatching');
  });
});

describe('auction search overlay — idle recents', () => {
  it('renders recents as flat 44pt rows carrying the app clock mark, and runs the picked term', () => {
    const renderer = renderOverlay({ recentSearches: ['leather tote', 'linen jacket'] });

    const rows = renderer.root.findAll(
      (node) => node.type === ('AnimatedPressable' as never)
        && String(node.props.accessibilityLabel).startsWith('search:autocomplete.recentA11y:'),
    );
    expect(rows).toHaveLength(2);
    // The published 44pt row rhythm — the same minHeight the discovery
    // landing's history rows declare.
    expect(rows[0].props.style[0].minHeight).toBeGreaterThanOrEqual(44);
    expect(rows[1].props.style[0].minHeight).toBeGreaterThanOrEqual(44);
    // A history row carries the app's own clock noun — the glyph the icon
    // vocabulary names for history — not the queue-position `pending`
    // concept the pill cloud wore, and not a vendor glyph name.
    expect(rows[0].findByType('AppIcon' as never).props.concept).toBe('clock');
    expect(rows[1].findByType('AppIcon' as never).props.concept).toBe('clock');
    // The term is the row's content, and its accessible name is the
    // catalogue's recent-search label for that term.
    expect(rows[0].findAllByType(Text).some((node) => node.props.children === 'leather tote')).toBe(true);
    expect(rows[0].props.accessibilityLabel).toBe('search:autocomplete.recentA11y:leather tote');

    act(() => { rows[1].props.onPress(); });
    expect(h.onChangeQuery).toHaveBeenCalledWith('linen jacket');
  });

  it('keeps the clear-recent action on the section header', () => {
    const renderer = renderOverlay({ recentSearches: ['nike'] });
    const clear = renderer.root.find(
      (node) => node.type === ('AnimatedPressable' as never)
        && node.props.accessibilityLabel === 'search:autocomplete.clearRecentA11y',
    );
    act(() => { clear.props.onPress(); });
    expect(h.onClearRecentSearches).toHaveBeenCalledOnce();
  });
});

describe('auction search overlay — idle categories', () => {
  it('renders categories through the category index tile at the grid width, and selects the category name', () => {
    renderOverlay({
      categoryWorlds: [
        { categoryKey: 'watches', displayName: 'Watches', representativeImageUrl: null, representativeCoverMedia: null, availableCount: 12 },
        { categoryKey: 'bags', displayName: 'Bags', representativeImageUrl: null, representativeCoverMedia: null },
        { categoryKey: 'sneakers', displayName: 'Sneakers', representativeImageUrl: null, representativeCoverMedia: null },
      ],
    });

    // At least two tiles share the viewport — three worlds, two-up on a
    // phone width — each the shared index tile, not a pill with a cart glyph.
    expect(h.categoryTiles.current).toHaveLength(3);
    expect(h.categoryTiles.current.map((p) => p.categoryId)).toEqual(['watches', 'bags', 'sneakers']);
    expect(h.categoryTiles.current.map((p) => p.title)).toEqual(['Watches', 'Bags', 'Sneakers']);
    expect(h.categoryTiles.current.every((p) => p.width > 0)).toBe(true);
    // The tile's spoken name is the catalogue's category label, not a
    // hand-written English sentence.
    expect(h.categoryTiles.current[0].accessibilityLabel).toBe('search:autocomplete.categoryA11y:Watches');

    act(() => { h.categoryTiles.current[1].onPress(); });
    expect(h.onSelectCategory).toHaveBeenCalledWith('Bags');
  });
});

describe('auction search overlay — cold-start fallback', () => {
  it('is a quiet two-line note, not a lone centred line', () => {
    const renderer = renderOverlay({ recentSearches: [], categoryWorlds: [] });

    const texts = renderedTexts(renderer);
    // The two lines: what the field accepts, and what the surface keeps.
    expect(texts).toContain('auction.search.idleHint');
    expect(texts).toContain('auction.search.idleRecentNote');
    // Neither idle section exists to restate.
    expect(texts).not.toContain('search:sections.recentSearches');
    expect(texts).not.toContain('search:sections.browseCategories');
  });
});
