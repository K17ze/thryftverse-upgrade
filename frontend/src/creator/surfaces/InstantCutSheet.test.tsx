import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

const harness = vi.hoisted(() => ({
  haptic: {
    light: vi.fn(),
    medium: vi.fn(),
    selection: vi.fn(),
  },
  autoCompose: vi.fn(),
}));

vi.mock('react-native', async () => import('../../__tests__/reactNativeTestSurface'));
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#FFFFFF',
      brand: '#2255CC',
      border: '#DDDDDD',
      borderSubtle: '#EEEEEE',
      textInverse: '#FFFFFF',
      textMuted: '#777777',
      textPrimary: '#111111',
    },
  }),
}));
vi.mock('../../hooks/useHaptic', () => ({ useHaptic: () => harness.haptic }));
vi.mock('../shared/CreatorAnimations', () => ({
  SheetContainer: ({ children, ...props }: { children?: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('SheetContainer', props, children),
}));
vi.mock('../shared/sheetChrome', async () => {
  const actual = await vi.importActual<typeof import('../shared/sheetChrome')>('../shared/sheetChrome');
  return { ...actual, useSheetContentWidth: () => 640 };
});
vi.mock('../look/layout/autoCompose', () => ({
  autoCompose: (...args: unknown[]) => {
    harness.autoCompose(...args);
    return {
      defaultLayout: { id: 'hero', name: 'Hero' },
      alternatives: [{ id: 'pair', name: 'Pair' }],
    };
  },
}));
vi.mock('../look/layout/LayoutPreviewRenderer', () => ({
  LayoutPreviewRenderer: (props: Record<string, unknown>) => React.createElement('LayoutPreviewRenderer', props),
}));
vi.mock('../../components/common/AppIcon', () => ({
  AppIcon: (props: Record<string, unknown>) => React.createElement('AppIcon', props),
}));

import { InstantCutSheet } from './InstantCutSheet';

function mount({ visible = true, onClose = vi.fn(), onPublish = vi.fn(), onOpenEditor = vi.fn() } = {}) {
  let tree!: TestRenderer.ReactTestRenderer;
  act(() => {
    tree = TestRenderer.create(
      <InstantCutSheet
        visible={visible}
        assetUris={['one.jpg', 'two.jpg']}
        onClose={onClose}
        onPublish={onPublish}
        onOpenEditor={onOpenEditor}
      />,
    );
  });
  return { tree, onClose, onPublish, onOpenEditor };
}

describe('InstantCutSheet host migration', () => {
  it('reaches SheetContainer and sizes composition from the capped sheet frame', () => {
    const { tree, onClose } = mount();
    // Host lookups are cast `as never` repo-wide: a host component in this
    // harness reports its own name, which RTR's ElementType does not overlap.
    const host = tree.root.findByType('SheetContainer' as never);
    const preview = tree.root.findAllByType('LayoutPreviewRenderer' as never)
      .find((node) => node.props.width === 592)!;

    expect(host.props.visible).toBe(true);
    expect(host.props.onClose).toBe(onClose);
    expect(harness.autoCompose).toHaveBeenCalledWith(['one.jpg', 'two.jpg'], 640, 512);
    expect(preview.props.width).toBe(592);
    expect(preview.props.height).toBe(592 * 0.8);
    expect(tree.root.findAllByType('Modal' as never)).toHaveLength(0);
    tree.unmount();
  });

  it('preserves reset-on-open, selection, editor, publish, and close callbacks', () => {
    const { tree, onClose, onPublish, onOpenEditor } = mount();

    const layoutButtons = tree.root.findAll(
      (node) => node.props.accessibilityLabel === 'Layout: Pair',
    );
    act(() => layoutButtons[0]!.props.onPress());
    act(() => tree.root.findByProps({ accessibilityLabel: 'Open in editor' }).props.onPress());
    expect(onOpenEditor).toHaveBeenCalledWith('pair');
    expect(harness.haptic.light).toHaveBeenCalledTimes(1);
    expect(harness.haptic.selection).toHaveBeenCalledTimes(1);

    act(() => tree.root.findByProps({ accessibilityLabel: 'Publish instant cut' }).props.onPress());
    expect(onPublish).toHaveBeenCalledWith('pair');
    expect(harness.haptic.medium).toHaveBeenCalledTimes(1);

    act(() => tree.root.findByProps({ accessibilityLabel: 'Close instant cut' }).props.onPress());
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => tree.update(
      <InstantCutSheet
        visible={false}
        assetUris={['one.jpg', 'two.jpg']}
        onClose={onClose}
        onPublish={onPublish}
        onOpenEditor={onOpenEditor}
      />,
    ));
    act(() => tree.update(
      <InstantCutSheet
        visible
        assetUris={['one.jpg', 'two.jpg']}
        onClose={onClose}
        onPublish={onPublish}
        onOpenEditor={onOpenEditor}
      />,
    ));
    act(() => tree.root.findByProps({ accessibilityLabel: 'Publish instant cut' }).props.onPress());
    expect(onPublish).toHaveBeenLastCalledWith('hero');
    tree.unmount();
  });
});
