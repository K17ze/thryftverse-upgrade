import React from 'react';
import { View } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The app harness mocks react-native-reanimated so withTiming/withDelay
// return without ever invoking their completion callbacks — the same
// failure mode as the device-reproduced stuck pinned layer. The JS-side
// guard timer must therefore deliver the terminal state on its own.
vi.mock('../../hooks/useReducedMotion', () => ({ useReducedMotion: () => false }));
vi.mock('expo-image', async () => {
  const React = await import('react');
  return {
    Image: React.forwardRef<unknown, Record<string, unknown>>((props, ref) =>
      React.createElement('Image', { ref, ...props })),
  };
});
import {
  CreatorEntryEditorCrossfade,
  containFitFrame,
  type CreatorEntryEditorCrossfadeProps,
} from './CreatorEntryEditorCrossfade';

// Only host elements are counted — the harness View/ReanimatedView mocks
// are forwardRef composites that would otherwise double-count props.
const pinnedLayerNodes = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (node) => typeof node.type === 'string' && node.props?.accessibilityElementsHidden === true);
const entryNodes = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    (node) => typeof node.type === 'string' && node.props?.testID === 'entry-content');

function crossfadeProps(overrides: Partial<CreatorEntryEditorCrossfadeProps> = {}): CreatorEntryEditorCrossfadeProps {
  return {
    showEntry: true,
    entryElement: <View testID="entry-content" />,
    editorElement: <View testID="editor-content" />,
    pinnedMediaUri: 'file:///pinned.jpg',
    pinnedMediaKind: 'image',
    ...overrides,
  };
}

describe('CreatorEntryEditorCrossfade — completion guard', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('force-unmounts the pinned layer and the entry when animation callbacks never fire', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const props = crossfadeProps();
    act(() => { tree = TestRenderer.create(<CreatorEntryEditorCrossfade {...props} />); });
    // Flip to the editor: the pinned layer mounts and animations start.
    act(() => { tree.update(<CreatorEntryEditorCrossfade {...props} showEntry={false} />); });
    // With dropped callbacks the pinned layer + entry stay mounted — the
    // stuck-state reproduction. The guard must rescue it.
    expect(pinnedLayerNodes(tree)).toHaveLength(1);
    expect(entryNodes(tree)).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(pinnedLayerNodes(tree)).toHaveLength(0);
    expect(entryNodes(tree)).toHaveLength(0);
    act(() => { tree.unmount(); });
  });

  it('unmounts the entry on the same guard window when no media is pinned', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const props = crossfadeProps({ pinnedMediaUri: null });
    act(() => { tree = TestRenderer.create(<CreatorEntryEditorCrossfade {...props} />); });
    act(() => { tree.update(<CreatorEntryEditorCrossfade {...props} showEntry={false} />); });
    expect(pinnedLayerNodes(tree)).toHaveLength(0);
    expect(entryNodes(tree)).toHaveLength(1);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(entryNodes(tree)).toHaveLength(0);
    act(() => { tree.unmount(); });
  });

  it('cancels a pending guard when the direction flips back', () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const props = crossfadeProps();
    act(() => { tree = TestRenderer.create(<CreatorEntryEditorCrossfade {...props} />); });
    act(() => { tree.update(<CreatorEntryEditorCrossfade {...props} showEntry={false} />); });
    // Flip back to the entry before the guard window elapses.
    act(() => { tree.update(<CreatorEntryEditorCrossfade {...props} showEntry />); });
    act(() => { vi.advanceTimersByTime(1000); });
    // The second transition's guard also fired — editor must be unmounted
    // and the entry visible, with no stale pinned layer.
    expect(pinnedLayerNodes(tree)).toHaveLength(0);
    expect(entryNodes(tree)).toHaveLength(1);
    act(() => { tree.unmount(); });
  });
});

describe('containFitFrame', () => {
  it('returns a full-width letterboxed band for landscape media', () => {
    const frame = containFitFrame(16 / 9, 375, 812);
    expect(frame.width).toBeCloseTo(375, 5);
    expect(frame.height).toBeCloseTo(375 / (16 / 9), 5);
    expect(frame.left).toBeCloseTo(0, 5);
    expect(frame.top).toBeCloseTo((812 - 375 / (16 / 9)) / 2, 5);
  });

  it('height-bounds media taller than the viewport', () => {
    const frame = containFitFrame(0.4, 375, 812);
    expect(frame.height).toBeCloseTo(812, 5);
    expect(frame.width).toBeCloseTo(812 * 0.4, 5);
    expect(frame.top).toBeCloseTo(0, 5);
    expect(frame.left).toBeCloseTo((375 - 812 * 0.4) / 2, 5);
  });
});
