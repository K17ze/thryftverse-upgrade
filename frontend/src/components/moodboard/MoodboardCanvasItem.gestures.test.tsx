import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AspectRatio } from '../../theme/designTokens';

const mocks = vi.hoisted(() => ({
  gestures: [] as Array<{ kind: string; callbacks: Record<string, (...args: any[]) => void> }>,
  composedGesture: null as null | { kind: string },
}));

vi.mock('react-native-gesture-handler', () => {
  const create = (kind: string) => {
    const callbacks: Record<string, (...args: any[]) => void> = {};
    const gesture = {
      kind,
      callbacks,
      onStart(callback: (...args: any[]) => void) { callbacks.onStart = callback; return gesture; },
      onUpdate(callback: (...args: any[]) => void) { callbacks.onUpdate = callback; return gesture; },
      onEnd(callback: (...args: any[]) => void) { callbacks.onEnd = callback; return gesture; },
      minDistance() { return gesture; },
      minDuration() { return gesture; },
    };
    mocks.gestures.push(gesture);
    return gesture;
  };
  const combine = (kind: string) => (...gestures: unknown[]) => ({ kind, gestures });
  return {
    Gesture: {
      Pan: () => create('pan'),
      Pinch: () => create('pinch'),
      Rotation: () => create('rotation'),
      Tap: () => create('tap'),
      LongPress: () => create('longPress'),
      Race: combine('race'),
      Simultaneous: combine('simultaneous'),
    },
    GestureDetector: ({ children, gesture }: React.PropsWithChildren<{ gesture: { kind: string } }>) => {
      mocks.composedGesture = gesture;
      return <>{children}</>;
    },
  };
});
vi.mock('../../theme/ThemeContext', () => ({
  useAppTheme: () => ({ colors: new Proxy({}, { get: () => '#222' }) }),
}));
vi.mock('../../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: () => '£10' }) }));
vi.mock('../CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../common/AppIcon', () => ({ AppIcon: () => null }));

import { CanvasItem } from './MoodboardCanvasItem';
import type { MoodboardItem } from '../../services/moodboardApi';

beforeEach(() => { mocks.gestures.length = 0; mocks.composedGesture = null; });

describe('CanvasItem simultaneous transform callbacks', () => {
  it('commits the corrected shared center after pinch updates during a pan', () => {
    const onPositionCommit = vi.fn();
    const item: MoodboardItem = {
      id: 'item-1',
      sourceType: 'listing',
      listingId: 'listing-1',
      sourceLookId: null,
      mediaAssetId: null,
      imageUri: 'https://example.test/item.jpg',
      videoUri: '',
      mediaType: 'image',
      title: 'Test item',
      caption: '',
      price: 10,
      aspectRatio: AspectRatio.square,
      position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
      addedAt: '2026-01-01T00:00:00.000Z',
      isDemo: false,
      revision: 1,
    };

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CanvasItem
          item={item}
          canvasWidth={300}
          canvasHeight={300}
          isSelected
          multiSelectMode={false}
          reducedMotion
          onSelect={vi.fn()}
          onPositionCommit={onPositionCommit}
          onLongPress={vi.fn()}
        />,
      );
    });

    const pan = mocks.gestures.find((gesture) => gesture.kind === 'pan');
    const pinch = mocks.gestures.find((gesture) => gesture.kind === 'pinch');
    expect(pan?.callbacks.onStart).toBeDefined();
    expect(pinch?.callbacks.onStart).toBeDefined();

    act(() => {
      pan!.callbacks.onStart();
      pan!.callbacks.onUpdate({ translationX: 100, translationY: 100 });
      pinch!.callbacks.onStart();
      pinch!.callbacks.onUpdate({ scale: 2 });
      pan!.callbacks.onEnd();
    });

    expect(onPositionCommit).toHaveBeenCalledWith('item-1', {
      x: 0.6,
      y: 0.6,
      scale: 2,
      rotation: 0,
    });
    act(() => tree.unmount());
  });

  it('a public viewer can tap a canvas item but cannot start a transform gesture', () => {
    const onPositionCommit = vi.fn();
    const onSelect = vi.fn();
    const item: MoodboardItem = {
      id: 'public-item', sourceType: 'listing', listingId: 'listing-public',
      sourceLookId: null, mediaAssetId: null, imageUri: 'https://example.test/public.jpg',
      videoUri: '', mediaType: 'image', title: 'Public item', caption: '', price: 10,
      aspectRatio: AspectRatio.square,
      position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
      addedAt: '2026-01-01T00:00:00.000Z', isDemo: false, revision: 1,
    };

    let tree!: TestRenderer.ReactTestRenderer;
    act(() => {
      tree = TestRenderer.create(
        <CanvasItem
          item={item} canvasWidth={300} canvasHeight={300}
          isSelected={false} multiSelectMode={false} editable={false}
          reducedMotion onSelect={onSelect} onPositionCommit={onPositionCommit}
          onLongPress={vi.fn()}
        />,
      );
    });

    expect(mocks.composedGesture?.kind).toBe('tap');
    act(() => mocks.gestures.find((gesture) => gesture.kind === 'tap')?.callbacks.onEnd({ x: 10, y: 10 }));
    expect(onSelect).toHaveBeenCalledWith('public-item');
    expect(onPositionCommit).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});
