import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const { addBackListener, removeBackListener, backListeners } = vi.hoisted(() => {
  const listeners = new Set<(event: string) => boolean>();
  return {
    backListeners: listeners,
    addBackListener: vi.fn((_event: string, listener: (event: string) => boolean) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    }),
    removeBackListener: vi.fn(),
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
    FlatList: React.forwardRef((props: Record<string, unknown>, ref) =>
      React.createElement('FlatList', { ...props, ref })),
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
    backListeners.clear();
    addBackListener.mockClear();
    removeBackListener.mockClear();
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
});
