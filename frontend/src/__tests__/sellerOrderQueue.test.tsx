import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SellerOrdersModule, type SellerOrdersModuleProps } from '../components/seller/SellerOrdersModule';

vi.mock('react-native', async () => import('./reactNativeTestSurface'));
vi.mock('../theme/ThemeContext', async () => {
  const { LIGHT_COLORS } = await import('../constants/colors');
  return { useAppTheme: () => ({ colors: LIGHT_COLORS }) };
});
vi.mock('../components/AnimatedPressable', async () => {
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: Pressable };
});
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));

const trees: TestRenderer.ReactTestRenderer[] = [];
afterEach(() => { act(() => trees.splice(0).forEach(tree => tree.unmount())); });
function render(overrides: Partial<SellerOrdersModuleProps> = {}) {
  const props: SellerOrdersModuleProps = {
    orders: [{ id: 'order-1', title: 'Linen jacket', imageUri: null, totalGbp: 42,
      status: 'paid', createdAt: '2026-01-01', shipByDate: '2020-01-01' }],
    tasks: [], topTask: null, pendingOrdersCount: 1, orders30dCount: 1,
    formatMoney: value => `£${value}`, onOpenOrder: vi.fn(), onNavigateToTask: vi.fn(), onViewAllOrders: vi.fn(),
    ...overrides,
  };
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => { tree = TestRenderer.create(<SellerOrdersModule {...props} />); });
  trees.push(tree);
  return { tree, props };
}
const copy = (tree: TestRenderer.ReactTestRenderer) => tree.root.findAll(node => String(node.type) === 'Text')
  .flatMap(node => node.children.filter(child => typeof child === 'string')).join(' ');

describe('Seller order work queue', () => {
  it('announces the operative deadline and opens the real order and all-orders destinations', () => {
    const { tree, props } = render();
    const controls = tree.root.findAll(node => typeof node.type === 'string' && typeof node.props.onPress === 'function');
    const order = controls.find(node => node.props.accessibilityLabel === 'Linen jacket, £42, Overdue');
    expect(order).toBeDefined();
    act(() => order!.props.onPress());
    expect(props.onOpenOrder).toHaveBeenCalledWith('order-1');
    act(() => controls.find(node => String(node.props.accessibilityLabel).startsWith('View all orders'))!.props.onPress());
    expect(props.onViewAllOrders).toHaveBeenCalledOnce();
    expect(copy(tree)).toContain('Overdue');
  });

  it('does not present an old shipping deadline on a dispatched order', () => {
    const { tree } = render({ orders: [{ id: 'shipped', title: 'Shoes', imageUri: null, totalGbp: 20,
      status: 'in_transit', createdAt: '2026-01-01', shipByDate: '2020-01-01' }] });
    expect(copy(tree)).toContain('In transit');
    expect(copy(tree)).not.toContain('Overdue');
  });

  it('exposes loading and avoids a false empty result after order loading fails', () => {
    const { tree } = render({ orders: [], isOrdersLoading: true });
    expect(tree.root.findAll(node => node.props.accessibilityLabel === 'Loading orders').length).toBeGreaterThan(0);
    const failed = render({ orders: [], ordersFailed: true }).tree;
    expect(copy(failed)).not.toContain('All clear');
  });
});
