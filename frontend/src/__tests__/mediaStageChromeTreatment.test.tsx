/**
 * Media-treatment closure for the fullscreen stage.
 *
 * Observable acceptance for the stage's media treatment:
 *  - the bottom chrome recedes on idle so the frame shows media, not bars;
 *    Close stays reachable through the recede, and paging brings the chrome
 *    back (AGENTS §4; REA: Pinterest's closeup surface keeps its chrome in
 *    transient `closeup_drawer_*` layers, not persistent bars);
 *  - Close's containment matches the canvas — a transparent 44pt target on a
 *    scrim-backed stage, the smallest local treatment on an inherited light
 *    surface, so legibility is always owned by exactly one layer;
 *  - video posters and filmstrip thumbnails receive the blurhash/LQIP seam
 *    and the authored focal point, so first paint is a placeholder and crops
 *    are focal-aware instead of blind centre crops (AGENTS §15).
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { StyleSheet } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIGHT_COLORS } from '../constants/colors';

const { addBackListener, backListeners, scrollToIndex, scrollFilmstrip, dimensions,
  cachedImageProps, videoPlayer, replaceAsync } = vi.hoisted(() => {
  const listeners = new Set<(event: string) => boolean>();
  const replace = vi.fn(async (_source: unknown) => undefined);
  const player = {
    currentTime: 0,
    duration: 0,
    muted: true,
    loop: false,
    replaceAsync: replace,
    play: vi.fn(),
    pause: vi.fn(),
    addListener: vi.fn(() => ({ remove: vi.fn() })),
  };
  return {
    backListeners: listeners,
    addBackListener: vi.fn((_event: string, listener: (event: string) => boolean) => {
      listeners.add(listener);
      return { remove: () => listeners.delete(listener) };
    }),
    scrollToIndex: vi.fn(),
    scrollFilmstrip: vi.fn(),
    dimensions: { width: 390, height: 844, scale: 2, fontScale: 1 },
    cachedImageProps: [] as Record<string, unknown>[],
    videoPlayer: player,
    replaceAsync: replace,
  };
});

vi.mock('react-native-web', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  BackHandler: { addEventListener: addBackListener, removeEventListener: vi.fn() },
  useWindowDimensions: () => ({ ...dimensions }),
  // The web shim answers addEventListener with undefined; the native module
  // this stage ships against always answers with a subscription. Model the
  // native contract so unmount cleanup exercises the real path.
  AppState: {
    currentState: 'active',
    addEventListener: vi.fn(() => ({ remove: vi.fn() })),
  },
}));

vi.mock('react-native-gesture-handler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-native-gesture-handler')>();
  return {
    ...actual,
    GestureDetector: ({ gesture, children }: { gesture: unknown; children: React.ReactNode }) =>
      React.createElement('GestureDetector', { gesture }, children),
    FlatList: React.forwardRef((props: Record<string, unknown>, ref) => {
      React.useImperativeHandle(ref, () => ({
        scrollToIndex: props.testID === 'stage-filmstrip' ? scrollFilmstrip : scrollToIndex,
        scrollToOffset: vi.fn(),
      }));
      return React.createElement('FlatList', props);
    }),
  };
});

vi.mock('expo-video', () => ({
  useVideoPlayer: (_source: unknown, setup?: (instance: typeof videoPlayer) => void) => {
    React.useEffect(() => setup?.(videoPlayer), []);
    return videoPlayer;
  },
  VideoView: (props: Record<string, unknown>) => React.createElement('VideoView', props),
}));

vi.mock('../theme/ThemeContext', () => ({ useAppTheme: () => ({ colors: LIGHT_COLORS }) }));
vi.mock('../hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
vi.mock('../hooks/useMotionConfig', () => ({ useMotionConfig: () => ({ spring: { tap: {}, lift: {}, entrance: {} } }) }));
vi.mock('expo-linear-gradient', () => ({ LinearGradient: () => null }));
vi.mock('../components/common/AppIcon', () => ({ AppIcon: () => null }));
vi.mock('../components/AnimatedPressable', () => ({
  AnimatedPressable: (props: Record<string, unknown>) => React.createElement('Pressable', props),
}));
vi.mock('../utils/imagePreloader', () => ({ preloadCriticalImages: vi.fn(async () => undefined) }));
vi.mock('../components/CachedImage', () => ({
  CachedImage: (props: Record<string, unknown>) => {
    cachedImageProps.push(props);
    return React.createElement('GalleryImage', props);
  },
  resolveCachedImageSourceUri: (uri: string) => uri,
}));

import { MediaStage } from '../components/media/MediaStage';
import type { MediaStageItem } from '../contracts/mediaStage';

const imageItem = (uri: string): MediaStageItem => ({ uri, kind: 'image' });

const mountStage = async (overrides: Partial<React.ComponentProps<typeof MediaStage>> = {}) => {
  let tree!: TestRenderer.ReactTestRenderer;
  const onClose = vi.fn();
  await act(async () => {
    tree = TestRenderer.create(
      <MediaStage
        items={[imageItem('first.jpg'), imageItem('second.jpg')]}
        initialIndex={0}
        onClose={onClose}
        chrome="filmstrip"
        testIDs={{ pager: 'stage-pager', filmstrip: 'stage-filmstrip', chrome: 'stage-chrome' }}
        {...overrides}
      />,
    );
  });
  return { tree, onClose };
};

const pagerProps = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAllByType('FlatList' as never).find(node => node.props.testID === 'stage-pager')!;
const filmstripProps = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAllByType('FlatList' as never).find(node => node.props.testID === 'stage-filmstrip')!;
const chromeNode = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findAllByProps({ testID: 'stage-chrome' })[0];
const closeNode = (tree: TestRenderer.ReactTestRenderer) =>
  tree.root.findByProps({ accessibilityLabel: 'Close fullscreen viewer' });
const cachedImageFor = (uri: string) =>
  cachedImageProps.filter(props => props.uri === uri).at(-1);

describe('MediaStage chrome treatment', () => {
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => { callback(); return 1; });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    backListeners.clear();
    addBackListener.mockClear();
    scrollToIndex.mockClear();
    scrollFilmstrip.mockClear();
    replaceAsync.mockClear();
    cachedImageProps.length = 0;
    dimensions.width = 390;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('recedes the bottom chrome on idle, keeps Close reachable, and re-surfaces on paging', async () => {
    vi.useFakeTimers();
    const { tree } = await mountStage();
    expect(chromeNode(tree).props.accessibilityElementsHidden).toBe(false);

    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(chromeNode(tree).props.accessibilityElementsHidden).toBe(true);
    // Navigation is never hidden by the recede — Close survives it.
    expect(closeNode(tree).props.accessibilityLabel).toBe('Close fullscreen viewer');

    const pager = pagerProps(tree);
    await act(async () => {
      // A real swipe begins a drag (which releases the opening alignment
      // pin) before the pager reports the newly viewable page.
      pager.props.onScrollBeginDrag();
      pager.props.onViewableItemsChanged({
        viewableItems: [{ index: 1, item: pager.props.data[1], isViewable: true }],
      });
    });
    expect(chromeNode(tree).props.accessibilityElementsHidden).toBe(false);

    // The re-surfaced chrome re-arms the same idle recede.
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(chromeNode(tree).props.accessibilityElementsHidden).toBe(true);
    await act(async () => { tree.unmount(); });
  });

  it('leaves a single-frame stage without a recede timer', async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const { tree } = await mountStage({ items: [imageItem('only.jpg')] });
    // No filmstrip exists to recede, so nothing arms the idle recede.
    expect(tree.root.findAllByProps({ testID: 'stage-filmstrip' })).toHaveLength(0);
    expect(setTimeoutSpy.mock.calls.filter(([, delay]) => delay === 3000)).toHaveLength(0);
    setTimeoutSpy.mockRestore();
    await act(async () => { tree.unmount(); });
  });

  it('clears the recede timer when the stage unmounts', async () => {
    vi.useFakeTimers();
    const setTimeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { tree } = await mountStage();
    // The recede arm is the only 3000ms timer the stage owns.
    const armIndex = setTimeoutSpy.mock.calls.findIndex(([, delay]) => delay === 3000);
    expect(armIndex).toBeGreaterThanOrEqual(0);
    const recedeTimer = setTimeoutSpy.mock.results[armIndex].value;
    await act(async () => { tree.unmount(); });
    expect(clearTimeoutSpy).toHaveBeenCalledWith(recedeTimer);
    setTimeoutSpy.mockRestore();
    clearTimeoutSpy.mockRestore();
  });

  it('keeps Close a transparent target on a scrim-backed stage and locally scrimmed on an inherited surface', async () => {
    const { tree: darkTree } = await mountStage();
    const darkClose = StyleSheet.flatten(closeNode(darkTree).props.style) as { backgroundColor?: string };
    expect(darkClose.backgroundColor).toBeUndefined();
    await act(async () => { darkTree.unmount(); });

    const { tree: lightTree } = await mountStage({ canvasColor: '#FFFFFF' });
    const lightClose = StyleSheet.flatten(closeNode(lightTree).props.style) as { backgroundColor?: string };
    expect(lightClose.backgroundColor).toBe(LIGHT_COLORS.overlay);
    await act(async () => { lightTree.unmount(); });
  });

  it('gives the video poster the blurhash/LQIP seam instead of a flat first paint', async () => {
    const { tree } = await mountStage({
      items: [
        { id: 'v1', uri: 'clip.mp4', kind: 'video', posterUri: 'poster-hash.jpg', blurhash: 'LGF5]+Yk^6#M@-5c,1J5@[or[Q6.', lqip: 'data:image/jpeg;base64,AAAA' },
        { id: 'v2', uri: 'clip2.mp4', kind: 'video', posterUri: 'poster-lqip.jpg', lqip: 'data:image/jpeg;base64,BBBB' },
        imageItem('still.jpg'),
      ],
    });
    const pager = pagerProps(tree);
    const renderPage = (index: number) => pager.props.renderItem({ item: pager.props.data[index], index });

    let hashPage!: TestRenderer.ReactTestRenderer;
    await act(async () => { hashPage = TestRenderer.create(renderPage(0)); });
    const hashPoster = cachedImageFor('poster-hash.jpg');
    expect(hashPoster).toBeDefined();
    expect(hashPoster!.blurhash).toBe('LGF5]+Yk^6#M@-5c,1J5@[or[Q6.');
    // Blurhash wins over LQIP — one placeholder seam, in pipeline order.
    expect(hashPoster!.previewUri).toBeUndefined();
    await act(async () => { hashPage.unmount(); });

    let lqipPage!: TestRenderer.ReactTestRenderer;
    await act(async () => { lqipPage = TestRenderer.create(renderPage(1)); });
    const lqipPoster = cachedImageFor('poster-lqip.jpg');
    expect(lqipPoster).toBeDefined();
    expect(lqipPoster!.previewUri).toBe('data:image/jpeg;base64,BBBB');
    expect(lqipPoster!.blurhash).toBeUndefined();
    await act(async () => { lqipPage.unmount(); tree.unmount(); });
  });

  it('crops filmstrip thumbnails on the authored focal point, not the blind centre', async () => {
    const focal = { x: 0.3, y: 0.7 };
    const { tree } = await mountStage({
      items: [
        { id: 'f1', uri: 'focal.jpg', kind: 'image', focalPoint: focal },
        imageItem('plain.jpg'),
      ],
    });
    const strip = filmstripProps(tree);
    const thumb = strip.props.renderItem({ item: strip.props.data[0], index: 0 });
    let thumbTree!: TestRenderer.ReactTestRenderer;
    await act(async () => { thumbTree = TestRenderer.create(thumb); });
    const thumbnail = cachedImageFor('focal.jpg');
    expect(thumbnail).toBeDefined();
    expect(thumbnail!.focalPoint).toEqual(focal);
    expect(thumbnail!.contentFit).toBe('cover');
    await act(async () => { thumbTree.unmount(); tree.unmount(); });
  });
});