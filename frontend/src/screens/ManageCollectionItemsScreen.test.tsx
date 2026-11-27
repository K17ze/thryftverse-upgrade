import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  reorder: vi.fn(), add: vi.fn(), remove: vi.fn(), open: vi.fn(), show: vi.fn(),
  collection: { id: 'c1', itemIds: ['a', 'b'] },
  listings: [
    { id: 'a', title: 'First', price: 10, images: [] },
    { id: 'b', title: 'Second', price: 20, images: [] },
    { id: 'c', title: 'Third', price: 30, images: [] },
  ],
}));
vi.mock('../store/useStore', () => {
  const state = {
    collections: [mocks.collection], savedProducts: ['c'],
    reorderCollectionOnApi: mocks.reorder, addToCollectionOnApi: mocks.add,
    removeFromCollectionOnApi: mocks.remove,
  };
  return { useStore: Object.assign((selector: (value: typeof state) => unknown) => selector(state), { getState: () => state }) };
});
vi.mock('../hooks/useCollectionMembers', () => ({ useCollectionMembers: () => ({
  items: mocks.listings.slice(0, 2), unavailableIds: [], loading: false, refresh: vi.fn(),
}) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: mocks.listings }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), medium: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (n: number) => `£${n}` }) }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }) }));
vi.mock('../components/flagship', () => ({ FlagshipScreen: ({ children }: React.PropsWithChildren) => children, FlagshipHeader: () => null }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/EmptyState', () => ({ EmptyState: () => null }));
vi.mock('../components/ConfirmationSheet', () => ({ ConfirmationSheet: 'ConfirmationSheet' }));
vi.mock('../components/ui/Text', () => ({ BodyEmphasis: 'BodyEmphasis', Caption: 'Caption' }));
vi.mock('../platform/product/openProductDetail', () => ({ openProductDetail: mocks.open }));

import ManageCollectionItemsScreen from './ManageCollectionItemsScreen';
import { setI18nLocale } from '../i18n/i18n';

beforeEach(() => { setI18nLocale('en'); });

describe('collection management operations', () => {
  it('blocks a second membership change while a reorder is pending and stops row navigation', async () => {
    let finish!: () => void;
    mocks.reorder.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    mocks.add.mockResolvedValue(undefined);
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<ManageCollectionItemsScreen
      navigation={{ goBack: vi.fn() } as never} route={{ params: { collectionId: 'c1' } } as never} />); });
    const move = tree.root.findByProps({ accessibilityLabel: 'Move First later in this collection' });
    expect(move.props.style).toMatchObject({ width: 44, height: 44 });
    expect(move.props.accessibilityState.disabled).toBe(false);
    const add = tree.root.findByProps({ accessibilityLabel: 'Add Third to collection' });
    const open = tree.root.findByProps({ accessibilityLabel: 'First, £10' });
    expect(open.findAllByProps({ accessibilityLabel: 'Move First later in this collection' })).toHaveLength(0);
    expect(tree.root.findByProps({ accessibilityLabel: 'Remove First from collection' })).toBeTruthy();
    act(() => open.props.onPress());
    expect(mocks.open).toHaveBeenCalledOnce();
    mocks.open.mockClear();
    const event = { stopPropagation: vi.fn() };
    act(() => { move.props.onPress(event); add.props.onPress(); });
    expect(event.stopPropagation).toHaveBeenCalledOnce();
    expect(mocks.open).not.toHaveBeenCalled();
    expect(mocks.reorder).toHaveBeenCalledOnce();
    expect(mocks.add).not.toHaveBeenCalled();
    expect(tree.root.findByProps({ accessibilityLabel: 'Add Third to collection' }).props.disabled).toBe(true);
    await act(async () => { finish(); });
    await act(async () => { await tree.root.findByProps({ accessibilityLabel: 'Add Third to collection' }).props.onPress(); });
    expect(mocks.add).toHaveBeenCalledWith('c1', 'c');
    act(() => tree.unmount());
  });
});
