import { describe, it, expect, vi, beforeEach } from 'vitest';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';

/**
 * CartScreen — the bag's review surface. Pins the two states a buyer actually
 * sees (empty bag, populated bag) and the one mutation the row offers (remove),
 * against the REAL store so the screen→store wiring is what is under test.
 */

const mockColors: Record<string, string> = new Proxy({}, { get: () => '#222' }) as never;

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: mockColors, isDark: false }),
}));
vi.mock('../i18n/useAppTranslation', () => {
  const t = (key: string) => key;
  return { useAppTranslation: () => ({ t }) };
});
vi.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: vi.fn(), goBack: vi.fn() }),
}));
vi.mock('../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), success: vi.fn(), error: vi.fn(), selection: vi.fn() }),
}));
vi.mock('../hooks/useFormattedPrice', () => ({
  useFormattedPrice: () => ({ formatFromFiat: (v: number) => `£${v.toFixed(2)}` }),
}));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('expo-status-bar', () => ({
  StatusBar: () => null,
  setStatusBarStyle: vi.fn(),
}));
vi.mock('@shopify/flash-list', async () => {
  const React = await import('react');
  // Render exactly what FlashList is asked to mount, so the test asserts on the
  // bag's data rather than on virtualization internals.
  const FlashList = (props: {
    data?: unknown[];
    renderItem?: (info: { item: unknown; index: number }) => React.ReactNode;
    keyExtractor?: (item: unknown, index: number) => string;
    [key: string]: unknown;
  }) => {
    const { data = [], renderItem, keyExtractor } = props;
    return React.createElement(
      'FlashList',
      props,
      data.map((item, index) =>
        React.createElement(
          React.Fragment,
          { key: keyExtractor ? keyExtractor(item, index) : index },
          renderItem ? renderItem({ item, index }) : null,
        ),
      ),
    );
  };
  return { FlashList };
});

import CartScreen from '../screens/CartScreen';
import { useStore } from '../store/useStore';
import type { Listing } from '../services/listingsApi';

function listing(overrides: Partial<Listing> = {}): Listing {
  return {
    id: 'l1',
    title: 'Vintage jacket',
    brand: null,
    size: null,
    condition: null,
    price: 25,
    images: ['https://img/1.jpg'],
    likes: 0,
    sellerId: 's1',
    category: null,
    description: null,
    ...overrides,
  } as Listing;
}

function texts(node: unknown, acc: string[] = []): string[] {
  if (typeof node === 'string') { acc.push(node); return acc; }
  if (Array.isArray(node)) { node.forEach((n) => texts(n, acc)); return acc; }
  if (node && typeof node === 'object') {
    const children = (node as { children?: unknown }).children;
    if (children) texts(children, acc);
  }
  return acc;
}

function render() {
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<CartScreen />); });
  return { renderer, all: () => texts(renderer.toJSON()).join('\n') };
}

describe('CartScreen — the bag review surface', () => {
  beforeEach(() => {
    useStore.getState().clearCart();
  });

  it('renders the empty state when the bag is empty', () => {
    const { all, renderer } = render();
    const body = all();
    expect(body).toContain('cart.title');
    expect(body).toContain('cart.emptyTitle');
    expect(body).toContain('cart.emptyCta');
    act(() => renderer.unmount());
  });

  it('renders bagged items and the subtotal when populated', () => {
    act(() => { useStore.getState().addToCart(listing({ id: 'a', title: 'Leather jacket', price: 80 })); });
    act(() => { useStore.getState().addToCart(listing({ id: 'b', title: 'Denim jeans', price: 45 })); });
    const { all, renderer } = render();
    const body = all();
    expect(body).toContain('Leather jacket');
    expect(body).toContain('Denim jeans');
    expect(body).toContain('cart.subtotal');
    expect(body).toContain('£125.00');
    act(() => renderer.unmount());
  });

  it('clears the whole bag through the two-step confirmation', () => {
    act(() => { useStore.getState().addToCart(listing({ id: 'a', title: 'Jacket' })); });
    act(() => { useStore.getState().addToCart(listing({ id: 'b', title: 'Jeans' })); });
    const { renderer } = render();
    const find = (label: string) => renderer.root.findAll(
      (node) => {
        const props = node.props as { accessibilityLabel?: string; onPress?: unknown };
        return props?.accessibilityLabel === label && typeof props.onPress === 'function';
      },
      { deep: true },
    )[0];
    // Step 1: "Clear bag" reveals the confirmation — it must NOT clear yet.
    act(() => { find('cart.clearBagA11y').props.onPress(); });
    expect(useStore.getState().cartItems).toHaveLength(2);
    // Step 2: confirming empties the bag.
    act(() => { find('cart.clearA11y').props.onPress(); });
    expect(useStore.getState().cartItems).toHaveLength(0);
    act(() => renderer.unmount());
  });

  it('removes a bagged item when its remove control is pressed', () => {
    act(() => { useStore.getState().addToCart(listing({ id: 'a', title: 'Jacket' })); });
    const { renderer } = render();
    const candidates = renderer.root.findAll(
      (node) => {
        const props = node.props as { accessibilityLabel?: string; onPress?: unknown };
        return props?.accessibilityLabel === 'cart.removeA11y' && typeof props.onPress === 'function';
      },
      { deep: true },
    );
    expect(candidates.length).toBeGreaterThan(0);
    act(() => { (candidates[0].props as { onPress: () => void }).onPress(); });
    expect(useStore.getState().cartItems).toHaveLength(0);
    act(() => renderer.unmount());
  });
});
