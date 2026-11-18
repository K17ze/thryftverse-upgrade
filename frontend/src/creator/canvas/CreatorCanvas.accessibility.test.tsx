import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { goldenLookFixture } from '../core/projectStore/composition';
import { CreatorCanvas } from './CreatorCanvas';

vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222222' }) }),
}));
vi.mock('./layers/LayerRenderer', () => ({ LayerRenderer: () => null }));
vi.mock('./layers/AlignmentGuides', () => ({ AlignmentGuides: () => null }));
vi.mock('./SafeZoneOverlay', () => ({ SafeZoneOverlay: () => null }));
vi.mock('../../components/AnimatedPressable', () => ({ AnimatedPressable: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('react-native-gesture-handler', async () => {
  const ReactModule = await import('react');
  return {
    GestureHandlerRootView: ({ children, ...props }: React.PropsWithChildren<Record<string, unknown>>) =>
      ReactModule.createElement('CanvasRoot', props, children),
  };
});

describe('CreatorCanvas accessibility actions', () => {
  it('reads nativeEvent.actionName and navigates within the selected group without invoking touch toggling', () => {
    const document = goldenLookFixture();
    const onLayerPress = vi.fn();
    const onAccessibilityLayerSelect = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => {
      renderer = TestRenderer.create(
        <CreatorCanvas
          document={document}
          page={document.pages[0]}
          canvasWidth={320}
          canvasHeight={400}
          mode="edit"
          selectedLayerId="media_primary"
          selectedLayerIds={['media_primary', 'text_headline']}
          onLayerPress={onLayerPress}
          onAccessibilityLayerSelect={onAccessibilityLayerSelect}
        />,
      );
    });

    const root = renderer.root.findByProps({ accessibilityRole: 'image' });
    expect(root.props.accessibilityActions).toHaveLength(4);
    expect(root.props.accessibilityActions[2].label).toBe('Select top selected layer');
    act(() => root.props.onAccessibilityAction({ nativeEvent: { actionName: 'selectNextLayer' } }));

    expect(onAccessibilityLayerSelect).toHaveBeenCalledWith('text_headline');
    expect(onLayerPress).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });
});
