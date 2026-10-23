import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSharedValue } from 'react-native-reanimated';
import { LIGHT_COLORS } from '../constants/colors';
import { CommerceMediaStage } from '../components/commerce/CommerceMediaStage';

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('expo-image', () => ({ Image: Object.assign(() => null, { prefetch: vi.fn(async () => true) }) }));
vi.mock('react-native-gesture-handler', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  FlatList: React.forwardRef((props: Record<string, unknown>, ref) => React.createElement('detail-gallery', { ...props, ref })),
}));

afterEach(() => { vi.unstubAllGlobals(); });

describe('product gallery entry and scrolling', () => {
  it('starts at the inspected photo, uses measured page offsets and cancels pending scroll work on close', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let frameId = 0;
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    }));
    const cancel = vi.fn((id: number) => frames.delete(id));
    vi.stubGlobal('cancelAnimationFrame', cancel);
    const scrollToIndex = vi.fn();
    const scrollToOffset = vi.fn();
    const onActiveIndexChange = vi.fn();
    function Screen({ initialIndex }: { initialIndex: number }) {
      const scrollY = useSharedValue(0);
      return <CommerceMediaStage objectId="jacket" topInset={0} scrollY={scrollY}
        images={['cover.jpg', 'detail.jpg', 'label.jpg']} initialIndex={initialIndex}
        onBack={() => undefined} onShare={() => undefined} onOpenFullscreen={() => undefined}
        onActiveIndexChange={onActiveIndexChange} showDefaultControls={false} />;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<Screen initialIndex={2} />, {
        createNodeMock: element => element.type === 'detail-gallery' ? { scrollToIndex, scrollToOffset } : null,
      });
    });
    const gallery = () => tree.root.findByType('detail-gallery' as never);
    expect(gallery().props.initialScrollIndex).toBe(2);
    const layout = gallery().props.getItemLayout(null, 2);
    expect(layout.length).toBeGreaterThan(0);
    expect(layout.offset).toBe(layout.length * 2);
    await act(async () => { frames.get(frameId)?.(0); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 2, animated: false });
    await act(async () => gallery().props.onScrollToIndexFailed({ index: 2 }));
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: layout.offset, animated: false });
    await act(async () => gallery().props.onViewableItemsChanged({ viewableItems: [{ index: 1 }] }));
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);
    await act(async () => tree.update(<Screen initialIndex={1} />));
    const pendingFrame = frameId;
    await act(async () => tree.unmount());
    expect(cancel).toHaveBeenCalledWith(pendingFrame);
    expect(frames.has(pendingFrame)).toBe(false);
  });
});
