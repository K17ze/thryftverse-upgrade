import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';
import type { Listing } from '../domain';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), success: vi.fn() }) }));
vi.mock('../hooks/useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: () => true }) }));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (price: number) => `£${price}` }),
}));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../store/useStore', () => ({
  useStore: () => vi.fn(() => false),
}));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => React.createElement('CardImage', props),
}));
vi.mock('../components/ImageEmptyGraphic', () => ({
  ImageEmptyGraphic: () => React.createElement('MissingImage'),
}));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('CardButton', props),
}));
vi.mock('../components/AnimatedHeart', () => ({ AnimatedHeart: () => null }));
vi.mock('../components/product/SustainabilityBadge', () => ({ SustainabilityBadge: () => null }));
vi.mock('../components/StaggeredGridEntrance', () => ({
  StaggeredItem: ({ children }: { children: React.ReactNode }) => children,
}));

import { ProductCard } from '../components/ProductCard';

const listing = (id: string, image: string): Listing => ({
  id, sellerId: 'seller', title: 'Wool jumper', brand: null, size: null,
  condition: 'Good', price: 30, images: [image], likes: 0,
  category: 'clothing', description: 'Wool jumper',
});
const onPress = vi.fn();

describe('ProductCard recycled media', () => {
  it('shows a failure for the failed source and loads the next listing without remounting', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<ProductCard item={listing('a', 'https://img.test/a.jpg')} onPress={onPress} />);
    });
    const image = renderer.root.findByType('CardImage' as React.ElementType);
    const failFirstRequest = image.props.onError;
    await act(async () => failFirstRequest());
    expect(renderer.root.findAllByType('MissingImage' as React.ElementType)).toHaveLength(1);

    await act(async () => {
      renderer.update(<ProductCard item={listing('b', 'https://img.test/b.jpg')} onPress={onPress} />);
    });
    expect(renderer.root.findByType('CardImage' as React.ElementType).props.uri).toBe('https://img.test/b.jpg');
    expect(renderer.root.findAllByType('MissingImage' as React.ElementType)).toHaveLength(0);
    // A late failure from the previous request cannot hide the new source.
    await act(async () => failFirstRequest());
    expect(renderer.root.findByType('CardImage' as React.ElementType).props.uri).toBe('https://img.test/b.jpg');
    await act(async () => renderer.unmount());
  });
});
