import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: {} }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('animated-pressable', props) }));
vi.mock('../components/SharedTransitionView', () => ({ SharedTransitionView: (props: Record<string, unknown>) => React.createElement('shared-transition', props) }));
vi.mock('../components/CachedImage', () => ({ CachedImage: (props: Record<string, unknown>) => React.createElement('cached-image', props) }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));

import { ClosetGridItem } from '../components/myprofile/ClosetGridItem';
import { shopTileWidth } from '../hooks/myprofile';
import type { Listing } from '../domain';

const renderTile = (item: Listing) => {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(<ClosetGridItem item={item} cardHeight={120}
      isReorderMode={false} isFeatured={false} featuredRank={0} priceLabel="£20"
      onPress={() => {}} onTogglePin={() => {}} onShiftLeft={() => {}} onShiftRight={() => {}} />);
  });
  return tree;
};

describe('ClosetGridItem media kind', () => {
  it('renders a video poster as an image', () => {
    const item = { id: 'item', title: 'Coat', images: ['https://media.example/opaque'], media: [
      { uri: 'https://media.example/opaque', kind: 'video', poster: 'https://media.example/poster' },
    ] } as unknown as Listing;
    const tree = renderTile(item);
    expect(tree.root.findByType('cached-image' as never).props).toMatchObject({
      uri: 'https://media.example/poster', mediaKind: 'image',
    });
    act(() => tree.unmount());
  });

  it('keeps an opaque video source on the video path when no poster exists', () => {
    const item = { id: 'item', title: 'Coat', images: ['https://media.example/opaque'], media: [
      { uri: 'https://media.example/opaque', kind: 'video' },
    ] } as unknown as Listing;
    const tree = renderTile(item);
    expect(tree.root.findByType('cached-image' as never).props).toMatchObject({
      uri: 'https://media.example/opaque', mediaKind: 'video',
    });
    act(() => tree.unmount());
  });

  // The mosaic renders its cells from the published FeedLayout width, so the
  // rendition the tile requests must be that same width — not a whole column's
  // worth more. A tile that asks for a wider image than it draws is the same
  // layout/tile disagreement that made the shop grid's cells unequal.
  it('requests its rendition at the width the grid actually renders', () => {
    const item = { id: 'item', title: 'Coat', images: ['https://media.example/a.jpg'], media: [] } as unknown as Listing;
    const tree = renderTile(item);
    const { downscaleWidth } = tree.root.findByType('cached-image' as never).props;
    expect(downscaleWidth).toBe(shopTileWidth(375));
    expect(downscaleWidth).toBeLessThan(Math.floor(375 / 3));
    act(() => tree.unmount());
  });
});
