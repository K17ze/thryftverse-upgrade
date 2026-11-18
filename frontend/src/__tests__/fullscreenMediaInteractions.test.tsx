import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const { addBackListener, removeBackListener, backListeners, scrollToIndex } = vi.hoisted(() => {
  const listeners = new Set<(event: string) => boolean>();
  return {
    backListeners: listeners,
    addBackListener: vi.fn((_event: string, listener: (event: string) => boolean) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    }),
    removeBackListener: vi.fn(),
    scrollToIndex: vi.fn(),
  };
});

vi.mock('react-native-web', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  BackHandler: { addEventListener: addBackListener, removeEventListener: removeBackListener },
}));

vi.mock('react-native-gesture-handler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native-gesture-handler')>();
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: unknown; children: React.ReactNode }) =>
      React.createElement('GestureDetector', { gesture }, children),
    FlatList: React.forwardRef((props: Record<string, unknown>, ref) => {
      React.useImperativeHandle(ref, () => ({ scrollToIndex, scrollToOffset: vi.fn() }));
      return React.createElement('FlatList', props);
    }),
  };
});
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ spring: { tap: {}, lift: {}, entrance: {} } }) }));
vi.mock('../components/CachedImage', () => ({ CachedImage: () => null }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('Pressable', props) }));
import { FullscreenMediaViewer } from '../components/product/FullscreenMediaViewer';

const mountViewer = async (visible = true) => {
  let tree!: TestRenderer.ReactTestRenderer;
  const onClose = vi.fn();
  await act(async () => {
    tree = TestRenderer.create(<FullscreenMediaViewer images={['photo.jpg']} initialIndex={0} visible={visible} onClose={onClose} />);
  });
  return { tree, onClose };
};

describe('fullscreen media gestures and system back', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    backListeners.clear();
    addBackListener.mockClear();
    removeBackListener.mockClear();
    scrollToIndex.mockClear();
  });

  it('restores paging and dismiss gestures when a pinch ends at 1x', async () => {
    const { tree } = await mountViewer();
    const list = tree.root.findByType('FlatList' as never);
    let page!: TestRenderer.ReactTestRenderer;
    await act(async () => { page = TestRenderer.create((list.props.renderItem as (x: unknown) => React.ReactElement)({ item: { uri: 'photo.jpg', kind: 'image' }, index: 0 })); });
    const getComposed = () => page.root.findByType('GestureDetector' as never).props.gesture as { kind: string; gestures: unknown[] };
    const getRace = () => getComposed().gestures.find((g: any) => g.kind === 'race') as any;
    const getPanZoom = () => getRace().gestures.find((g: any) => g.kind === 'pan' && 'enabled' in g.handler()) as any;
    const getPanDismiss = () => getRace().gestures.find((g: any) => g.kind === 'pan' && 'activeOffsetY' in g.handler()) as any;
    const getPinch = () => getComposed().gestures.find((g: any) => g.kind === 'pinch') as any;
    await act(async () => { getPinch().handler().onUpdate({ scale: 2 }); getPinch().handler().onEnd(); });
    expect(getPanZoom().handler().enabled).toBe(true);
    await act(async () => { getPinch().handler().onUpdate({ scale: 0.5 }); getPinch().handler().onEnd(); });
    expect(getPanZoom().handler().enabled).toBe(false);
    expect(getPanDismiss().handler().enabled).toBe(true);
    await act(async () => { page.unmount(); tree.unmount(); });
  });

  it('prioritizes double tap over single tap and ignores canceled taps', async () => {
    const { tree } = await mountViewer();
    const list = tree.root.findByType('FlatList' as never);
    let page!: TestRenderer.ReactTestRenderer;
    const toggleChrome = vi.fn();
    await act(async () => {
      const element = list.props.renderItem({ item: { uri: 'photo.jpg', kind: 'image' }, index: 0 });
      page = TestRenderer.create(React.cloneElement(element, { onToggleChrome: toggleChrome }));
    });
    const composed = page.root.findByType('GestureDetector' as never).props.gesture as any;
    const race = composed.gestures.find((g: any) => g.kind === 'race');
    const exclusive = race.gestures.find((g: any) => g.kind === 'exclusive');
    expect(exclusive.gestures.map((g: any) => g.handler().numberOfTaps)).toEqual([2, undefined]);
    const singleTap = exclusive.gestures[1];
    const onEnd = singleTap.handler().onEnd;
    expect(onEnd).toBeTypeOf('function');
    await act(async () => { (onEnd as (event: unknown, success: boolean) => void)({}, false); });
    expect(toggleChrome).not.toHaveBeenCalled();
    await act(async () => { (onEnd as (event: unknown, success: boolean) => void)({}, true); });
    expect(toggleChrome).toHaveBeenCalledOnce();
    await act(async () => { page.unmount(); tree.unmount(); });
  });

  it('consumes Android hardware back while visible and removes its listener when hidden', async () => {
    const { tree, onClose } = await mountViewer();
    expect(addBackListener).toHaveBeenCalledOnce();
    expect(addBackListener.mock.calls[0][1]('hardwareBackPress')).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
    await act(async () => { tree.update(<FullscreenMediaViewer images={['photo.jpg']} initialIndex={0} visible={false} onClose={onClose} />); });
    expect(backListeners.size).toBe(0);
    await act(async () => tree.unmount());
  });

  it('does not reset the viewer when its parent synchronizes a new active index', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const firstHandler = vi.fn();
    const nextHandler = vi.fn();
    const images = ['first.jpg', 'second.jpg'];
    const onClose = vi.fn();
    await act(async () => { tree = TestRenderer.create(<FullscreenMediaViewer images={images} initialIndex={0} visible onClose={onClose} onActiveIndexChange={firstHandler} />); });
    const callback = tree.root.findByType('FlatList' as never).props.onViewableItemsChanged;
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    await act(async () => { callback({ viewableItems: [{ index: 1 }] }); });
    expect(firstHandler).toHaveBeenCalledWith(1);
    await act(async () => { tree.update(<FullscreenMediaViewer images={images} initialIndex={1} visible onClose={onClose} onActiveIndexChange={nextHandler} />); });
    const updatedCallback = tree.root.findByType('FlatList' as never).props.onViewableItemsChanged;
    expect(updatedCallback).toBe(callback);
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    await act(async () => { updatedCallback({ viewableItems: [{ index: 0 }] }); });
    expect(nextHandler).toHaveBeenCalledWith(0);
    await act(async () => tree.unmount());
  });

  it('clamps the current page if media is removed while open', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const onIndex = vi.fn();
    const onClose = vi.fn();
    await act(async () => { tree = TestRenderer.create(<FullscreenMediaViewer images={['first.jpg', 'second.jpg']} initialIndex={1} visible onClose={onClose} onActiveIndexChange={onIndex} />); });
    await act(async () => { tree.update(<FullscreenMediaViewer images={['first.jpg']} initialIndex={1} visible onClose={onClose} onActiveIndexChange={onIndex} />); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 0, animated: false });
    expect(onIndex).toHaveBeenCalledWith(0);
    await act(async () => tree.unmount());
  });

  it('opens the requested page when initially empty media arrives later', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const onClose = vi.fn();
    await act(async () => { tree = TestRenderer.create(<FullscreenMediaViewer images={[]} initialIndex={1} visible onClose={onClose} />); });
    expect(scrollToIndex).not.toHaveBeenCalled();
    await act(async () => { tree.update(<FullscreenMediaViewer images={['first.jpg', 'second.jpg']} initialIndex={1} visible onClose={onClose} />); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 1, animated: false });
    await act(async () => tree.unmount());
  });

  it('seeds the current requested page when reopened', async () => {
    let tree!: TestRenderer.ReactTestRenderer;
    const onClose = vi.fn();
    const images = ['first.jpg', 'second.jpg'];
    await act(async () => { tree = TestRenderer.create(<FullscreenMediaViewer images={images} initialIndex={0} visible onClose={onClose} />); });
    await act(async () => { tree.update(<FullscreenMediaViewer images={images} initialIndex={0} visible={false} onClose={onClose} />); });
    await act(async () => { tree.update(<FullscreenMediaViewer images={images} initialIndex={1} visible onClose={onClose} />); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 1, animated: false });
    expect(scrollToIndex).toHaveBeenCalledTimes(2);
    await act(async () => tree.unmount());
  });
});
