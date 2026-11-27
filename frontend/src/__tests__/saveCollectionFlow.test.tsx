import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const notifications = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('react-native', async () => {
  const surface = await import('./reactNativeTestSurface');
  const React = await import('react');
  return { ...surface, Keyboard: { dismiss: vi.fn() }, FlatList: ({ data, ListHeaderComponent, ListEmptyComponent, renderItem }: {
    data: { id: string }[]; ListHeaderComponent?: React.ReactNode; ListEmptyComponent?: React.ReactNode;
    renderItem: (entry: { item: { id: string } }) => React.ReactNode;
  }) => React.createElement(React.Fragment, null, ListHeaderComponent, data.length
    ? data.map(item => React.createElement(React.Fragment, { key: item.id }, renderItem({ item })))
    : ListEmptyComponent) };
});
vi.mock('../context/ToastContext', () => ({ useToast: () => notifications }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), success: vi.fn() }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: [] }) }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/ui/AppInput', async () => {
  const React = await import('react');
  return { AppInput: (props: React.ComponentProps<typeof import('../components/ui/AppInput').AppInput>) => React.createElement<Record<string, unknown>>('AppInput', { ...props }) };
});
vi.mock('../components/ui/AppButton', async () => {
  const React = await import('react');
  return { AppButton: (props: React.ComponentProps<typeof import('../components/ui/AppButton').AppButton>) => React.createElement('AppButton', props) };
});
vi.mock('../components/primitives/AppSwitch', async () => {
  const React = await import('react');
  return { AppSwitch: (props: React.ComponentProps<typeof import('../components/primitives/AppSwitch').AppSwitch>) => React.createElement('AppSwitch', props) };
});
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';
import { useStore, type Collection } from '../store/useStore';
import { useProductSocialState, type ProductSocialState } from '../platform/product/useProductSocialState';
import type { ProductDetailViewModel } from '../platform/product/productDetailViewModel';

function button(renderer: TestRenderer.ReactTestRenderer, label: string) {
  return renderer.root.find(node => typeof node.type === 'string' && node.props.accessibilityLabel === label);
}

function collection(name: string, index: number, itemIds: string[] = []): Collection {
  return { name, id: `collection-server-${index}`, itemIds, createdAt: 0, updatedAt: 0 };
}

beforeEach(() => {
  vi.clearAllMocks();
  useStore.setState({ collections: [], savedProducts: [], loadCollectionsFromApi: vi.fn().mockResolvedValue(undefined) });
});

describe('create and file a collection', () => {
  it('distinguishes an unloaded list from failure and a confirmed empty result', async () => {
    let fail!: (error: Error) => void;
    const load = vi.fn().mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject; }))
      .mockResolvedValueOnce(undefined);
    useStore.setState({ loadCollectionsFromApi: load });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<SaveToCollectionModal visible itemId="listing-id" onClose={vi.fn()} />);
    });
    expect(renderer.root.findAllByProps({ children: 'No collections yet.' })).toHaveLength(0);
    await act(async () => fail(new Error('offline')));
    expect(renderer.root.findAllByProps({ children: 'No collections yet.' })).toHaveLength(0);
    const retry = renderer.root.find((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Retry loading collections');
    await act(async () => retry.props.onPress());
    expect(load).toHaveBeenCalledTimes(2);
    expect(renderer.root.findAllByProps({ children: 'No collections yet.' }).length).toBeGreaterThan(0);
    await act(async () => renderer.unmount());
  });

  it('reports partial creation honestly when the collection exists but filing fails', async () => {
    const created = collection('Spring finds', 1);
    const create = vi.fn().mockImplementation(async () => {
      useStore.setState({ collections: [created] });
      return created.id;
    });
    const file = vi.fn().mockRejectedValue(new Error('offline'));
    useStore.setState({ createCollectionOnApi: create, addToCollectionOnApi: file });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<SaveToCollectionModal visible itemId="listing-id" onClose={vi.fn()} />);
    });
    const createButton = renderer.root.find((node) => typeof node.type === 'string' && node.props.accessibilityLabel === 'Create new collection');
    await act(async () => createButton.props.onPress());
    const input = renderer.root.find((node) => node.type === ('AppInput' as unknown));
    await act(async () => input.props.onChangeText('Spring finds'));
    const privacy = renderer.root.find((node) => node.type === ('AppSwitch' as unknown));
    await act(async () => privacy.props.onValueChange(true));
    const submit = renderer.root.find((node) => node.type === ('AppButton' as unknown) && node.props.title === 'Create and add');
    await act(async () => submit.props.onPress());
    expect(create).toHaveBeenCalledWith('Spring finds', undefined, true);
    expect(file).toHaveBeenCalledWith(created.id, 'listing-id');
    expect(button(renderer, 'Spring finds, 0 items').props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    expect(button(renderer, 'Check result')).toBeDefined();
    expect(notifications.show).not.toHaveBeenCalled();
    await act(async () => button(renderer, 'Check result').props.onPress());
    expect(button(renderer, 'Spring finds, 0 items').props.accessibilityState).toMatchObject({ checked: false, disabled: false });
    expect(create).toHaveBeenCalledTimes(1);
    expect(file).toHaveBeenCalledTimes(1);
    await act(async () => renderer.unmount());
  });

  it('preserves the verified state during a write and reads back its ambiguous result', async () => {
    const destination = collection('Weekend', 1);
    let rejectWrite!: (error: Error) => void;
    const add = vi.fn().mockImplementation(() => new Promise<void>((_, reject) => { rejectWrite = reject; }));
    const load = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
      useStore.setState({ collections: [{ ...destination, itemIds: ['listing-id'] }] });
    });
    useStore.setState({ collections: [destination], addToCollectionOnApi: add, loadCollectionsFromApi: load });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<SaveToCollectionModal visible itemId="listing-id" onClose={vi.fn()} />); });
    await act(async () => button(renderer, 'Weekend, 0 items').props.onPress());
    expect(button(renderer, 'Weekend, 0 items').props.accessibilityState).toMatchObject({ checked: false, busy: true });
    await act(async () => rejectWrite(new Error('response lost')));
    expect(button(renderer, 'Weekend, 0 items').props.accessibilityState).toMatchObject({ checked: false, disabled: true });
    await act(async () => button(renderer, 'Check result').props.onPress());
    expect(button(renderer, 'Weekend, 1 item').props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(add).toHaveBeenCalledTimes(1);
    expect(notifications.show).toHaveBeenCalledWith('In Weekend', 'success');
    await act(async () => renderer.unmount());
  });

  it('offers a newly found collection after an ambiguous create response', async () => {
    const existing = collection('Spring finds', 1);
    const candidate = collection('Spring finds', 2, ['other-item']);
    const create = vi.fn().mockRejectedValue(new Error('response lost'));
    const add = vi.fn();
    const load = vi.fn().mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
      useStore.setState({ collections: [existing, candidate] });
    });
    useStore.setState({
      collections: [existing], createCollectionOnApi: create, addToCollectionOnApi: add, loadCollectionsFromApi: load,
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<SaveToCollectionModal visible itemId="listing-id" onClose={vi.fn()} />); });
    await act(async () => button(renderer, 'Create new collection').props.onPress());
    await act(async () => button(renderer, 'Collection name').props.onChangeText('Spring finds'));
    const submit = renderer.root.find(node => node.type === ('AppButton' as unknown) && node.props.title === 'Create and add');
    await act(async () => submit.props.onPress());
    await act(async () => button(renderer, 'Check result').props.onPress());
    expect(button(renderer, 'Find a collection').props.value).toBe('Spring finds');
    expect(button(renderer, 'Spring finds, 1 item').props.accessibilityState.checked).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
    expect(add).not.toHaveBeenCalled();
    expect(notifications.show).toHaveBeenCalledWith('Found “Spring finds”. Choose it to add this item.', 'info');
    await act(async () => renderer.unmount());
  });

  it('filters a longer list while keeping membership scoped to the active item', async () => {
    useStore.setState({ collections: ['Workwear', 'Outerwear', 'Shirts', 'Weekend', 'Shoes', 'Gifts']
      .map((name, index) => collection(name, index, index === 1 ? ['listing-id'] : [])) });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<SaveToCollectionModal visible itemId="listing-id" onClose={vi.fn()} />); });
    await act(async () => button(renderer, 'Find a collection').props.onChangeText('WEAR'));
    expect(button(renderer, 'Workwear, 0 items')).toBeDefined();
    expect(button(renderer, 'Outerwear, 1 item').props.accessibilityState.checked).toBe(true);
    expect(renderer.root.findAllByProps({ accessibilityLabel: 'Weekend, 0 items' })).toHaveLength(0);
    await act(async () => renderer.update(<SaveToCollectionModal visible itemId="other-listing" onClose={vi.fn()} />));
    expect(button(renderer, 'Find a collection').props.value).toBe('');
    expect(button(renderer, 'Outerwear, 1 item').props.accessibilityState.checked).toBe(false);
    await act(async () => renderer.unmount());
  });

  it('can still file to a device collection when the account list is offline', async () => {
    const local = { ...collection('Archive', 1), id: 'collection_1792195200000_abcxyz123' };
    const add = vi.fn();
    useStore.setState({
      collections: [local], addToCollectionOnApi: add,
      loadCollectionsFromApi: vi.fn().mockRejectedValue(new Error('offline')),
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<SaveToCollectionModal visible itemId="listing-id" onClose={vi.fn()} />); });
    await act(async () => button(renderer, 'Archive, 0 items · On this device').props.onPress());
    expect(button(renderer, 'Archive, 1 item · On this device').props.accessibilityState.checked).toBe(true);
    expect(add).not.toHaveBeenCalled();
    await act(async () => renderer.unmount());
  });

  it('reads membership by listing ID and does not carry a market object’s sheet onto another listing', async () => {
    useStore.setState({ collections: [collection('Market', 1, ['auction-1'])] });
    let social!: ProductSocialState;
    function MarketSocialProbe({ listingId }: { listingId: string }) {
      social = useProductSocialState({ objectId: 'auction-1', underlyingListingId: listingId } as ProductDetailViewModel);
      return null;
    }
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<MarketSocialProbe listingId="listing-id" />); });
    expect(social.isSavedToCollection).toBe(false);
    await act(async () => social.openCollectionPicker());
    expect(social.collectionModalVisible).toBe(true);
    await act(async () => {
      useStore.setState({ collections: [collection('Market', 1, ['listing-id'])] });
    });
    expect(social.isSavedToCollection).toBe(true);
    await act(async () => renderer.update(<MarketSocialProbe listingId="other-listing" />));
    expect(social.collectionModalVisible).toBe(false);
    expect(social.isSavedToCollection).toBe(false);
    await act(async () => renderer.unmount());
  });
});
