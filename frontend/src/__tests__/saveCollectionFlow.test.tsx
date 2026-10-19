import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const notifications = vi.hoisted(() => ({ show: vi.fn() }));
vi.mock('react-native', async () => {
  const surface = await import('./reactNativeTestSurface');
  const React = await import('react');
  // Render the list's state slots; virtualization and native layout are not modeled.
  return { ...surface, FlatList: ({ data, ListHeaderComponent, ListEmptyComponent }: {
    data: unknown[]; ListHeaderComponent?: React.ReactNode; ListEmptyComponent?: React.ReactNode;
  }) => React.createElement(React.Fragment, null, ListHeaderComponent, data.length ? null : ListEmptyComponent) };
});
vi.mock('../context/ToastContext', () => ({ useToast: () => notifications }));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), success: vi.fn() }) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: [] }) }));
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../platform/keyboard/KeyboardProvider', async () => {
  const React = await import('react');
  return { KeyboardStickyView: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children) };
});
vi.mock('../components/ui/AppInput', async () => {
  const React = await import('react');
  return { AppInput: (props: React.ComponentProps<typeof import('../components/ui/AppInput').AppInput>) => React.createElement<Record<string, unknown>>('AppInput', { ...props }) };
});
vi.mock('../components/ui/AppButton', async () => {
  const React = await import('react');
  return { AppButton: (props: React.ComponentProps<typeof import('../components/ui/AppButton').AppButton>) => React.createElement('AppButton', props) };
});

import { SaveToCollectionModal } from '../components/closet/SaveToCollectionModal';
import { useStore } from '../store/useStore';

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
    const create = vi.fn().mockResolvedValue('collection-server-id');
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
    const submit = renderer.root.find((node) => node.type === ('AppButton' as unknown) && node.props.title === 'Create');
    await act(async () => submit.props.onPress());
    expect(create).toHaveBeenCalledWith('Spring finds');
    expect(file).toHaveBeenCalledWith('collection-server-id', 'listing-id');
    expect(notifications.show).toHaveBeenCalledWith("Collection created. Couldn't add item.", 'info');
    expect(notifications.show).not.toHaveBeenCalledWith('Added to new collection', 'success');
    await act(async () => renderer.unmount());
  });
});
