import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FeedLayout } from '../theme/designTokens';

/**
 * The Closet Saved / Wishlist inventory must be a virtualized list that owns
 * the tab's scroll, with the tab chrome as its list header and every
 * loading / empty / failed state inside its body.
 *
 * What this pins:
 *  - the saved set is handed to a recycling list as `data` (the thing
 *    virtualization acts on), not mapped into plain Views;
 *  - the chrome belongs to that one list as its header, counter-inset so the
 *    16pt keyline it was authored on survives the grid's content inset;
 *  - skeleton, load-failed and empty states are the list's own empty body, so
 *    the chrome above them is still rendered and usable (AGENTS.md §14);
 *  - tile geometry comes from the published grid contract (AGENTS.md §16),
 *    press and long-press still reach the right item, and no pagination
 *    affordance is invented for a set that has no next page (§11).
 *
 * Recycling, windowing and scroll performance are device properties and are
 * not claimed here.
 */

const h = vi.hoisted(() => ({
  listProps: [] as any[],
}));

vi.mock('@shopify/flash-list', async () => {
  const React = await import('react');
  /** Records what the app asked FlashList to own, and renders exactly that. */
  const FlashList = (props: any) => {
    h.listProps.push(props);
    const node = (component: any) => (typeof component === 'function'
      ? React.createElement(component)
      : component ?? null);
    return React.createElement(
      'FlashList',
      props,
      node(props.ListHeaderComponent),
      props.data?.length ? null : node(props.ListEmptyComponent),
      (props.data ?? []).map((item: any, index: number) => React.createElement(
        React.Fragment,
        { key: props.keyExtractor(item, index) },
        props.renderItem({ item, index }),
      )),
      node(props.ListFooterComponent),
    );
  };
  return { FlashList };
});

vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('tile-press', props),
}));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props),
}));
vi.mock('../components/ImageEmptyGraphic', () => ({
  ImageEmptyGraphic: (props: Record<string, unknown>) => React.createElement('image-empty', props),
}));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/EmptyState', () => ({
  EmptyState: (props: Record<string, unknown>) => React.createElement('empty-state', props),
}));
vi.mock('../components/flagship', () => ({ FlagshipEmptyGraphic: () => null }));
vi.mock('../components/closet/ClosetSkeletons', () => ({
  ClosetMosaicSkeleton: () => React.createElement('closet-skeleton'),
  ClosetBoardSkeleton: () => React.createElement('board-skeleton'),
}));

vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS, isDark: false }) };
});
vi.mock('../i18n/useAppTranslation', () => ({
  useAppTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('../store/useStore', () => ({
  useStore: (selector: any) => selector({
    isWishlisted: () => false,
    toggleWishlist: vi.fn(),
  }),
}));
vi.mock('../hooks/useProductSave', () => ({
  useProductSave: () => ({ saved: false, pending: false, toggle: vi.fn() }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), heavy: vi.fn(), success: vi.fn() }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (amount: number) => `£${amount}` }),
}));
vi.mock('../platform/product/wishlistFeedback', () => ({
  showWishlistChangeOutcome: vi.fn(),
}));

import { ClosetListingSection } from '../components/closet/ClosetListingSection';
import type { Listing } from '../domain';

const WINDOW_WIDTH = 375;

const makeItems = (count: number): Listing[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `item-${i + 1}`,
    title: `Item ${i + 1}`,
    price: 20 + i,
    brand: 'Nike',
    images: [`https://media.example/${i + 1}.jpg`],
  }) as unknown as Listing);

const CHROME = React.createElement('tab-chrome', { key: 'chrome' });

const renderSection = (overrides: Record<string, unknown> = {}) => {
  let tree!: TestRenderer.ReactTestRenderer;
  const onPressItem = vi.fn();
  const onItemLongPress = vi.fn();
  act(() => {
    tree = TestRenderer.create(
      <ClosetListingSection
        variant="saved"
        showSkeleton={false}
        items={makeItems(6)}
        onPressItem={onPressItem}
        onItemLongPress={onItemLongPress}
        onBrowse={vi.fn()}
        listHeader={CHROME}
        {...overrides}
      />,
    );
  });
  return { tree, onPressItem, onItemLongPress };
};

const listProps = () => h.listProps[h.listProps.length - 1];

const flattenedStyle = (node: any): Record<string, unknown> => {
  const style = node?.props?.style;
  if (!style) return {};
  const list = Array.isArray(style) ? style : [style];
  return Object.assign({}, ...list.filter(Boolean));
};

const findNodeWithStyle = (tree: TestRenderer.ReactTestRenderer, prop: string) =>
  tree.root.findAll((node) => prop in flattenedStyle(node));

/**
 * The tile root, in item order. Every tile also contains its own save /
 * wishlist `AnimatedPressable`, so type alone returns the toggles too; the
 * tile root is the only one that carries the press hint.
 */
const tileRoots = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (node) => node.type === ('tile-press' as never) && node.props.accessibilityHint !== undefined,
  );

beforeEach(() => {
  h.listProps.length = 0;
});

describe('Closet inventory rendering', () => {
  it('hands the saved set to a recycling grid instead of mapping it into Views', () => {
    const { tree } = renderSection();
    const props = listProps();
    const list = tree.root.findByType('FlashList' as never);

    expect(list).toBeTruthy();
    expect(props.data.map((item: Listing) => item.id)).toEqual(makeItems(6).map((i) => i.id));
    expect(props.numColumns).toBe(3);
    // Stable keys: the tile id, not its position in the array.
    expect(props.keyExtractor(makeItems(1)[0], 4)).toBe('item-1');
    // Every item renders through the grid's renderItem, with its save
    // affordance intact.
    expect(tileRoots(tree)).toHaveLength(6);
    expect(tree.root.findAllByType('tile-press' as never)).toHaveLength(12);
    act(() => tree.unmount());
  });

  it('gives the grid the tab chrome as its list header so the tab keeps one scroller', () => {
    const { tree } = renderSection();
    const props = listProps();

    expect(props.ListHeaderComponent).toBeTruthy();
    expect(tree.root.findAllByType('tab-chrome' as never)).toHaveLength(1);
    // The grid's content inset is counter-inset on the header, so chrome
    // authored on the 16pt keyline stays on it.
    const counterInsets = findNodeWithStyle(tree, 'marginHorizontal');
    expect(counterInsets.length).toBeGreaterThan(0);
    expect(flattenedStyle(counterInsets[0]).marginHorizontal).toBe(-FeedLayout.gridContentInset);
    act(() => tree.unmount());
  });

  it('renders the loading skeleton as the list body with the chrome still present', () => {
    const { tree } = renderSection({ items: [], showSkeleton: true });
    const props = listProps();

    expect(props.data).toEqual([]);
    expect(props.ListEmptyComponent).toBeTruthy();
    expect(tree.root.findAllByType('closet-skeleton' as never)).toHaveLength(1);
    expect(tree.root.findAllByType('tab-chrome' as never)).toHaveLength(1);
    act(() => tree.unmount());
  });

  it('treats a failed saved hydrate as a load failure with a retry, never as an empty closet', () => {
    const { tree } = renderSection({ items: [], syncFailed: true, onRetry: vi.fn() });
    const state = tree.root.findByType('empty-state' as never);

    expect(state.props.title).toBe('errors.loadFailedTitle');
    expect(state.props.subtitle).toBe('errors.loadFailedBody');
    expect(state.props.ctaLabel).toBe('common:buttons.retry');
    expect(tree.root.findAllByType('closet-skeleton' as never)).toHaveLength(0);
    act(() => tree.unmount());
  });

  it('names the real affordance in each tab\'s empty state', () => {
    const saved = renderSection({ items: [] });
    expect(saved.tree.root.findByType('empty-state' as never).props.title).toBe('empty.savedTitle');
    // The saved copy carries the privacy line, and names the bookmark, not the heart.
    expect(String(saved.tree.root.findByType('empty-state' as never).props.subtitle))
      .toContain('empty.savedPrivacy');
    act(() => saved.tree.unmount());

    const wishlist = renderSection({ items: [], variant: 'wishlist' });
    expect(wishlist.tree.root.findByType('empty-state' as never).props.title).toBe('empty.wishlistTitle');
    expect(String(wishlist.tree.root.findByType('empty-state' as never).props.subtitle))
      .toBe('empty.wishlistBody');
    act(() => wishlist.tree.unmount());
  });

  it('sizes every tile from the published grid contract', () => {
    const { tree } = renderSection();
    const expectedWidth = FeedLayout.tileWidth(WINDOW_WIDTH, 3);
    const media = tree.root.findAllByType('cached-image' as never);

    expect(media).toHaveLength(6);
    for (const image of media) {
      const style = flattenedStyle(image);
      expect(style.width).toBe(expectedWidth);
      expect(style.height).toBeGreaterThan(expectedWidth); // 3:4 portrait
    }
    act(() => tree.unmount());
  });

  it('opens the item that was pressed, and offers hold-to-file only on the Saved tab', () => {
    const saved = renderSection();
    const tiles = tileRoots(saved.tree);
    expect(tiles.map((node) => node.props.accessibilityLabel)).toEqual(
      makeItems(6).map((item) => `${item.title}, £${item.price}, Nike`),
    );
    expect(tiles[2].props.onLongPress).toBeTypeOf('function');

    act(() => { tiles[2].props.onPress(); });
    expect(saved.onPressItem).toHaveBeenCalledTimes(1);
    expect(saved.onPressItem.mock.calls[0][0].id).toBe('item-3');

    act(() => { tiles[1].props.onLongPress(); });
    expect(saved.onItemLongPress.mock.calls[0][0].id).toBe('item-2');
    act(() => saved.tree.unmount());

    const wishlist = renderSection({ variant: 'wishlist' });
    const wishlistTiles = tileRoots(wishlist.tree);
    // Wishlist tiles have no collection picker to open, so no long-press affordance.
    expect(wishlistTiles[0].props.onLongPress).toBeUndefined();
    act(() => wishlist.tree.unmount());
  });

  it('does not invent a next page for a set that is already complete', () => {
    const { tree } = renderSection();
    const props = listProps();

    // No end-reached handler and no load-more footer: the saved set is a
    // complete client-side set, so a pagination affordance would be a lie.
    expect(props.onEndReached).toBeUndefined();
    expect(props.ListFooterComponent ?? null).toBeNull();
    act(() => tree.unmount());
  });
});
