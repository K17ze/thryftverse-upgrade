import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const { addBackListener, removeBackListener, backListeners, scrollToIndex, scrollFilmstrip, dimensions } = vi.hoisted(() => {
  const listeners = new Set<(event: string) => boolean>();
  return {
    backListeners: listeners,
    addBackListener: vi.fn((_event: string, listener: (event: string) => boolean) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    }),
    removeBackListener: vi.fn(),
    scrollToIndex: vi.fn(),
    scrollFilmstrip: vi.fn(),
    dimensions: { width: 390, height: 844, scale: 2, fontScale: 1 },
  };
});

vi.mock('react-native-web', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  BackHandler: { addEventListener: addBackListener, removeEventListener: removeBackListener },
  useWindowDimensions: () => ({ ...dimensions }),
}));

vi.mock('react-native-gesture-handler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native-gesture-handler')>();
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: unknown; children: React.ReactNode }) =>
      React.createElement('GestureDetector', { gesture }, children),
    FlatList: React.forwardRef((props: Record<string, unknown>, ref) => {
      React.useImperativeHandle(ref, () => ({
        scrollToIndex: props.testID === 'fullscreen-photo-thumbnails' ? scrollFilmstrip : scrollToIndex,
        scrollToOffset: vi.fn(),
      }));
      return React.createElement('FlatList', props);
    }),
  };
});
vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ spring: { tap: {}, lift: {}, entrance: {} } }) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => {
    const [failed, setFailed] = React.useState(false);
    if (failed) {
      return React.createElement('Pressable', {
        accessibilityRole: 'button',
        accessibilityLabel: 'Retry photo',
        onPress: () => setFailed(false),
      });
    }
    return React.createElement('GalleryImage', {
      ...props,
      onError: () => {
        setFailed(true);
        (props.onError as (() => void) | undefined)?.();
      },
    });
  },
  resolveCachedImageSourceUri: (uri: string) => uri,
}));
vi.mock('../utils/imagePreloader', () => ({ preloadCriticalImages: vi.fn(async () => undefined) }));
vi.mock('../components/AnimatedPressable', () => ({ AnimatedPressable: (props: Record<string, unknown>) => React.createElement('Pressable', props) }));
import { FullscreenMediaViewer } from '../components/product/FullscreenMediaViewer';

const pager = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAllByType('FlatList' as never).find(node => node.props.testID === 'fullscreen-media-pager')!;
const filmstrip = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAllByType('FlatList' as never).find(node => node.props.testID === 'fullscreen-photo-thumbnails')!;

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
    scrollFilmstrip.mockClear();
    dimensions.width = 390;
  });

  it('restores paging and dismiss gestures when a pinch ends at 1x', async () => {
    const { tree } = await mountViewer();
    const list = pager(tree);
    let page!: TestRenderer.ReactTestRenderer;
    await act(async () => { page = TestRenderer.create((list.props.renderItem as (x: unknown) => React.ReactElement)({ item: { uri: 'photo.jpg', kind: 'image' }, index: 0 })); });
    const getComposed = () => page.root.findByType('GestureDetector' as never).props.gesture as { kind: string; gestures: unknown[] };
    const getRace = () => getComposed().gestures.find((g: any) => g.kind === 'race') as any;
    const getPanZoom = () => getRace().gestures.find((g: any) => g.kind === 'pan' && 'enabled' in g.handler()) as any;
    const getPanDismiss = () => getRace().gestures.find((g: any) => g.kind === 'pan' && 'activeOffsetY' in g.handler()) as any;
    const getPinch = () => getComposed().gestures.find((g: any) => g.kind === 'pinch') as any;
    await act(async () => { getPinch().handler().onTouchesDown({ numberOfTouches: 2 }); });
    expect(pager(tree).props.scrollEnabled).toBe(false);
    await act(async () => { getPinch().handler().onFinalize({}, false); });
    expect(pager(tree).props.scrollEnabled).toBe(true);
    await act(async () => { getPinch().handler().onUpdate({ scale: 2 }); getPinch().handler().onEnd(); });
    expect(getPanZoom().handler().enabled).toBe(true);
    expect(pager(tree).props.scrollEnabled).toBe(false);
    await act(async () => { getPinch().handler().onUpdate({ scale: 0.5 }); getPinch().handler().onEnd(); });
    expect(getPanZoom().handler().enabled).toBe(false);
    expect(getPanDismiss().handler().enabled).toBe(true);
    expect(pager(tree).props.scrollEnabled).toBe(true);
    await act(async () => { page.unmount(); tree.unmount(); });
  });

  it('pins an in-flight swipe to the pinched page, ignores stale visibility, and keeps thumbnail jumps available', async () => {
    const images = ['first.jpg', 'second.jpg'];
    const onActiveIndexChange = vi.fn();
    const onClose = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<FullscreenMediaViewer images={images} initialIndex={0} visible onClose={onClose} onActiveIndexChange={onActiveIndexChange} />);
    });
    const reportVisible = (index: number) => pager(tree).props.onViewableItemsChanged({
      viewableItems: [{ index, item: { uri: images[index], kind: 'image' }, isViewable: true }],
    });
    await act(async () => {
      pager(tree).props.onScrollBeginDrag();
      reportVisible(1);
    });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);

    let page!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      const element = pager(tree).props.renderItem({ item: pager(tree).props.data[0], index: 0 });
      page = TestRenderer.create(element);
    });
    const gesture = page.root.findByType('GestureDetector' as never).props.gesture as any;
    const pinch = gesture.gestures.find((entry: any) => entry.kind === 'pinch');
    await act(async () => { pinch.handler().onTouchesDown({ numberOfTouches: 2 }); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 0, animated: false });
    expect(pager(tree).props.scrollEnabled).toBe(false);
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);

    const alignmentsDuringHandoff = scrollToIndex.mock.calls.length;
    await act(async () => {
      reportVisible(1);
      pinch.handler().onTouchesDown({ numberOfTouches: 3 });
    });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(0);
    expect(scrollToIndex).toHaveBeenCalledTimes(alignmentsDuringHandoff);

    await act(async () => { pinch.handler().onFinalize({}, false); });
    expect(pager(tree).props.scrollEnabled).toBe(true);
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 0, animated: false });

    const thumb = filmstrip(tree).props.renderItem({ item: images.map(uri => ({ uri, kind: 'image' }))[1], index: 1 });
    await act(async () => { thumb.props.onPress(); });
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 1, animated: false });
    await act(async () => { page.unmount(); tree.unmount(); });
  });

  it('prioritizes double tap over single tap and ignores canceled taps', async () => {
    const { tree } = await mountViewer();
    const list = pager(tree);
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
    const callback = pager(tree).props.onViewableItemsChanged;
    expect(scrollToIndex).toHaveBeenCalledTimes(1);
    pager(tree).props.onScrollBeginDrag();
    await act(async () => { callback({ viewableItems: [{ index: 1 }] }); });
    expect(firstHandler).toHaveBeenCalledWith(1);
    await act(async () => { tree.update(<FullscreenMediaViewer images={images} initialIndex={1} visible onClose={onClose} onActiveIndexChange={nextHandler} />); });
    const updatedCallback = pager(tree).props.onViewableItemsChanged;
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

  it('holds media identity across reorder, URL changes and rotation, and centers the matching thumbnail', async () => {
    const before = [
      { id: 'cover', uri: 'cover.jpg', kind: 'image' as const },
      { id: 'detail', uri: 'detail.jpg', kind: 'image' as const },
      { id: 'clip', uri: 'video-stream', kind: 'video' as const },
    ];
    const after = [{ ...before[1], uri: 'detail-refreshed.jpg' }, before[2], before[0]];
    const onActiveIndexChange = vi.fn();
    const onClose = vi.fn();
    const render = (media: typeof before) => <FullscreenMediaViewer media={media}
      initialIndex={1} visible onClose={onClose} onActiveIndexChange={onActiveIndexChange} />;
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(render(before)); });
    await act(async () => { tree.update(render(after)); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 0, animated: false });
    expect(scrollFilmstrip).toHaveBeenLastCalledWith({ index: 0, viewPosition: 0.5, animated: false });
    const report = pager(tree).props.onViewableItemsChanged;
    await act(async () => { report({ viewableItems: [{ index: 0, item: before[0], isViewable: true }] }); });
    expect(onActiveIndexChange.mock.calls).toEqual([[0]]);
    await act(async () => { report({ viewableItems: [{ index: 0, item: after[0], isViewable: true }] }); });
    dimensions.width = 844;
    await act(async () => { tree.update(render(after)); });
    expect(scrollToIndex).toHaveBeenLastCalledWith({ index: 0, animated: false });
    expect(pager(tree).props.getItemLayout(null, 1).offset).toBe(844);
    const videoThumb = filmstrip(tree).props.renderItem({ item: after[1], index: 1 });
    let thumb!: TestRenderer.ReactTestRenderer;
    await act(async () => { thumb = TestRenderer.create(videoThumb); });
    expect(thumb.root.findAllByType('GalleryImage' as never)).toHaveLength(0);
    await act(async () => { thumb.unmount(); tree.unmount(); });
  });

  it('keeps Close available when the filmstrip recedes and retries a failed photo without changing page', async () => {
    const onClose = vi.fn();
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<FullscreenMediaViewer images={['first.jpg', 'second.jpg']}
      initialIndex={0} visible onClose={onClose} />); });
    const imagePage = () => pager(tree).props.renderItem({ item: pager(tree).props.data[0], index: 0 });
    await act(async () => imagePage().props.onToggleChrome());
    const controls = tree.root.findAllByProps({ testID: 'fullscreen-filmstrip-controls' });
    expect(controls.some(node => node.props.accessibilityElementsHidden === true)).toBe(true);
    const close = tree.root.findByType('Pressable' as never);
    expect(close.props.accessibilityLabel).toBe('Close fullscreen viewer');
    let page!: TestRenderer.ReactTestRenderer;
    await act(async () => { page = TestRenderer.create(imagePage()); });
    const image = () => page.root.findByType('GalleryImage' as never);
    await act(async () => image().props.onError());
    const retry = page.root.findByType('Pressable' as never);
    expect(retry.props.accessibilityLabel).toBe('Retry photo');
    await act(async () => retry.props.onPress());
    expect(image().props.uri).toBe('first.jpg');
    await act(async () => image().props.onLoad({ source: { width: 1200, height: 1600 } }));
    await act(async () => { close.props.onPress(); page.unmount(); tree.unmount(); });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
