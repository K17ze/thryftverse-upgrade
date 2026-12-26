import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  create: vi.fn(), add: vi.fn(), show: vi.fn(), replace: vi.fn(), track: vi.fn(),
  listings: [
    { id: 'a', title: 'Jacket', price: 10, images: [] },
    { id: 'b', title: 'Shoes', price: 20, images: [] },
  ],
}));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ replace: mocks.replace, goBack: vi.fn(), navigate: vi.fn() }) }));
vi.mock('../store/useStore', () => ({ useStore: (selector: (value: unknown) => unknown) => selector({
  createCollectionOnApi: mocks.create, addToCollectionOnApi: mocks.add, savedProducts: ['a', 'b'],
}) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: mocks.listings }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), medium: vi.fn() }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (n: number) => `£${n}` }) }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }) }));
vi.mock('../analytics', () => ({ track: mocks.track }));
vi.mock('../components/flagship', () => ({
  FlagshipScreen: ({ children, header }: React.PropsWithChildren<{ header: React.ReactNode }>) => <>{header}{children}</>,
  FlagshipHeader: ({ rightAction }: { rightAction: React.ReactNode }) => <>{rightAction}</>,
}));
vi.mock('../platform/keyboard/KeyboardProvider', () => ({ KeyboardAwareScrollView: ({ children }: React.PropsWithChildren) => <>{children}</> }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
vi.mock('../components/ui/AppInput', () => ({ AppInput: 'AppInput' }));
vi.mock('../components/ui/AppButton', () => ({ AppButton: 'AppButton' }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));

import CreateCollectionScreen from './CreateCollectionScreen';
import { ApiRequestError } from '../lib/apiClient';
import { setAccountScope } from '../lib/accountScope';
import { setI18nLocale } from '../i18n/i18n';

beforeEach(() => { vi.clearAllMocks(); setAccountScope('user-1'); setI18nLocale('en'); });

describe('collection creation outcome', () => {
  it('prevents duplicate submissions and reports unconfirmed item additions separately', async () => {
    let resolveCreate!: (id: string) => void;
    mocks.create.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveCreate = resolve; }));
    mocks.add.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Add Jacket to collection' }).props.onPress();
      tree.root.findByProps({ accessibilityLabel: 'Add Shoes to collection' }).props.onPress();
    });
    const submit = tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0];
    act(() => { submit.props.onPress(); submit.props.onPress(); });
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.editable).toBe(false);
    await act(async () => { resolveCreate('server-id'); });
    expect(mocks.add).toHaveBeenCalledTimes(2);
    expect(mocks.show).toHaveBeenCalledWith('Collection created. Check 1 item that could not be confirmed.', 'info');
    expect(mocks.show).not.toHaveBeenCalledWith('Collection created', 'success');
    expect(mocks.replace).toHaveBeenCalledWith('CollectionDetail', { collectionId: 'server-id' });
    act(() => tree.unmount());
  });

  it('does not report creation success when the outcome is unknown', async () => {
    mocks.create.mockRejectedValueOnce(new Error('timeout'));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    await act(async () => { await tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0].props.onPress(); });
    expect(mocks.show).toHaveBeenCalledWith('Could not confirm collection creation. Check your collections before trying again.', 'error');
    expect(mocks.replace).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('says the collection was not created when offline before sending', async () => {
    mocks.create.mockRejectedValueOnce(Object.assign(new Error('offline'), { details: { status: 'not_sent' } }));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    await act(async () => { await tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0].props.onPress(); });
    expect(mocks.show).toHaveBeenCalledWith('You are offline. The collection was not created. Reconnect and try again.', 'error');
    expect(mocks.replace).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  // eBay's watch-list uniqueness grammar (bc_watch_common_list_rename_name_not_unique,
  // OBSERVED via REA): the server's name-uniqueness rejection gets its own
  // honest line — a duplicate name is a reason, not an unknown failure.
  it('says the name is already in use when the server rejects a duplicate', async () => {
    mocks.create.mockRejectedValueOnce(new ApiRequestError('Request failed (409)', 409, {
      ok: false, error: 'You already have a collection with this name', code: 'COLLECTION_NAME_IN_USE',
    }));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    await act(async () => { await tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0].props.onPress(); });
    expect(mocks.show).toHaveBeenCalledWith('You already have a collection with this name.', 'error');
    expect(mocks.replace).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('does not add items or navigate into a different account after creation resolves', async () => {
    let resolveCreate!: (id: string) => void;
    mocks.create.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveCreate = resolve; }));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Add Jacket to collection' }).props.onPress(); });
    act(() => { tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0].props.onPress(); });
    setAccountScope('user-2');
    await act(async () => { resolveCreate('server-id'); });
    expect(mocks.add).not.toHaveBeenCalled();
    expect(mocks.show).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('stops further item additions and analytics when the account changes during an add', async () => {
    let resolveAdd!: () => void;
    mocks.create.mockResolvedValueOnce('server-id');
    mocks.add.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveAdd = resolve; }));
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    act(() => {
      tree.root.findByProps({ accessibilityLabel: 'Add Jacket to collection' }).props.onPress();
      tree.root.findByProps({ accessibilityLabel: 'Add Shoes to collection' }).props.onPress();
    });
    await act(async () => { tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0].props.onPress(); });
    setAccountScope('user-2');
    await act(async () => { resolveAdd(); });
    expect(mocks.add).toHaveBeenCalledTimes(1);
    expect(mocks.track).not.toHaveBeenCalled();
    expect(mocks.show).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('finishes the initiated same-account item additions without updating an unmounted screen', async () => {
    let resolveCreate!: (id: string) => void;
    mocks.create.mockImplementationOnce(() => new Promise<string>((resolve) => { resolveCreate = resolve; }));
    mocks.add.mockResolvedValueOnce(undefined);
    let tree!: TestRenderer.ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<CreateCollectionScreen />); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Collection name input' }).props.onChangeText('Autumn'); });
    act(() => { tree.root.findByProps({ accessibilityLabel: 'Add Jacket to collection' }).props.onPress(); });
    act(() => { tree.root.findAllByProps({ accessibilityLabel: 'Create collection' })[0].props.onPress(); });
    act(() => tree.unmount());
    await act(async () => { resolveCreate('server-id'); });
    expect(mocks.add).toHaveBeenCalledWith('server-id', 'a');
    expect(mocks.show).not.toHaveBeenCalled();
    expect(mocks.replace).not.toHaveBeenCalled();
  });
});
