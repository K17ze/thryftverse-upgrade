import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { goldenLookFixture } from '../core/projectStore/composition';
import { FrameTray } from './FrameTray';

vi.mock('../../components/AnimatedPressable', () => ({ AnimatedPressable: 'Pressable' }));
vi.mock('../../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('../../hooks/useHaptic', () => ({
  useHaptic: () => ({ light: vi.fn(), medium: vi.fn(), selection: vi.fn() }),
}));
vi.mock('../../theme/motionTokens', () => ({ Motion: { duration: { pressRelease: 0, railSwap: 0 } } }));
vi.mock('react-native-reanimated', () => ({
  default: { View: 'AnimatedView', ScrollView: 'AnimatedScrollView' },
  useSharedValue: (value: unknown) => ({ value }),
  useAnimatedStyle: (fn: () => unknown) => fn(),
  useAnimatedRef: () => ({ current: null }),
  useAnimatedScrollHandler: () => vi.fn(),
  scrollTo: vi.fn(),
  withTiming: (value: unknown) => value,
  runOnJS: (fn: unknown) => fn,
}));

describe('FrameTray accessibility', () => {
  it('opens the selected frame options through the native accessibility action', () => {
    const page = { ...goldenLookFixture().pages[0], layers: [] };
    const onLongPressPage = vi.fn();
    const onSelectPage = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(<FrameTray pages={[page, { ...page, id: 'second' }]}
        activePageIndex={0} onSelectPage={onSelectPage} onLongPressPage={onLongPressPage}
        onAddPage={vi.fn()} onCollapse={vi.fn()} bottomOffset={0} />);
    });
    const frames = renderer.root.findAll((node) =>
      node.props.accessibilityActions?.some((action: { name: string }) => action.name === 'frameOptions'));
    expect(frames).toHaveLength(2);
    act(() => frames[1].props.onAccessibilityAction({ nativeEvent: { actionName: 'frameOptions' } }));
    expect(onLongPressPage).toHaveBeenCalledWith(1);
    expect(onSelectPage).not.toHaveBeenCalled();
    act(() => frames[1].props.onAccessibilityAction({ nativeEvent: { actionName: 'other' } }));
    expect(onLongPressPage).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });
});
