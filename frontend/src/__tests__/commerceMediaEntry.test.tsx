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
    gallery().props.onScrollBeginDrag();
    await act(async () => gallery().props.onViewableItemsChanged({ viewableItems: [{ index: 1 }] }));
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(1);
    const callsBeforeEcho = frameId;
    await act(async () => tree.update(<Screen initialIndex={1} />));
    expect(frameId).toBe(callsBeforeEcho);
    await act(async () => tree.update(<Screen initialIndex={2} />));
    const pendingFrame = frameId;
    await act(async () => tree.unmount());
    expect(cancel).toHaveBeenCalledWith(pendingFrame);
    expect(frames.has(pendingFrame)).toBe(false);
  });
  it('keeps inspection controls outside photography and follows paging and thumbnail selection', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const pagerScroll = vi.fn();
    const thumbnailScroll = vi.fn();
    const onActiveIndexChange = vi.fn();
    const onOpenFullscreen = vi.fn();
    function Screen({ images }: { images: string[] }) {
      const scrollY = useSharedValue(0);
      return <CommerceMediaStage objectId="inspection-item" topInset={0} scrollY={scrollY} images={images}
        onBack={vi.fn()} onShare={vi.fn()} onOpenFullscreen={onOpenFullscreen}
        showDefaultControls={false} showPageIndicator={false} showThumbnailStrip
        thumbnailPlacement="below" onActiveIndexChange={onActiveIndexChange} />;
    }
    const images = Array.from({ length: 12 }, (_, index) => `item-${index}.jpg`);
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<Screen images={images} />, {
        createNodeMock: element => element.type === 'detail-gallery'
          ? { scrollToIndex: (element.props as { testID?: string }).testID === 'commerce-photo-thumbnails' ? thumbnailScroll : pagerScroll }
          : null,
      });
    });
    const pager = () => tree.root.findAllByType('detail-gallery' as never).find(node => node.props.pagingEnabled)!;
    const rail = () => tree.root.findAllByType('detail-gallery' as never).find(node => node.props.testID === 'commerce-photo-thumbnails')!;
    expect(pager().parent!.findAllByProps({ testID: 'commerce-photo-thumbnails' })).toHaveLength(0);
    expect(pager().parent!.findAllByProps({ accessibilityLabel: 'Open gallery, 12 photos' })).toHaveLength(0);
    const lastThumbnail = () => rail().props.renderItem({ item: rail().props.data[11], index: 11 });
    expect(lastThumbnail().props.accessibilityState.selected).toBe(false);
    await act(async () => lastThumbnail().props.onPress());
    expect(pagerScroll).toHaveBeenLastCalledWith({ index: 11, animated: false });
    await act(async () => pager().props.onViewableItemsChanged({ viewableItems: [{ index: 11 }] }));
    expect(onActiveIndexChange).toHaveBeenLastCalledWith(11);
    expect(lastThumbnail().props.accessibilityState.selected).toBe(true);
    const open = tree.root.findAllByProps({ accessibilityLabel: 'Open gallery, 12 photos' }).find(node => typeof node.props.onPress === 'function');
    await act(async () => open!.props.onPress());
    expect(onOpenFullscreen).toHaveBeenCalledWith(11);
    expect(thumbnailScroll).toHaveBeenLastCalledWith({ index: 11, viewPosition: 0.5, animated: false });
    expect(rail().props.getItemLayout(null, 11)).toEqual({ length: 60, offset: 660, index: 11 });
    await act(async () => tree.update(<Screen images={['only.jpg']} />));
    expect(tree.root.findAllByProps({ testID: 'commerce-photo-thumbnails' })).toHaveLength(0);
    await act(async () => tree.unmount());
  });
  it('reserves playback for the covering viewer while retaining the inline clip', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    function Screen({ suspended }: { suspended: boolean }) {
      return <CommerceMediaStage objectId="inspection-item" topInset={0} scrollY={useSharedValue(0)}
        media={[{ id: 'clip', uri: 'opaque-url', kind: 'video' }]} playbackSuspended={suspended}
        onBack={vi.fn()} onShare={vi.fn()} onOpenFullscreen={vi.fn()} />;
    }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Screen suspended={false} />); });
    const active = () => {
      const gallery = tree.root.findByType('detail-gallery' as never);
      return gallery.props.renderItem({ item: gallery.props.data[0], index: 0 }).props.isActive;
    };
    expect(active()).toBe(true);
    await act(async () => tree.update(<Screen suspended />));
    expect(active()).toBe(false);
    await act(async () => tree.unmount());
  });
});

describe('gallery caption-card page (wave 92 item 2)', () => {
  const images = ['cover.jpg', 'detail.jpg'];
  function Stage({ captionCard }: { captionCard?: { text: string } | null }) {
    return <CommerceMediaStage objectId="caption-item" topInset={0} scrollY={useSharedValue(0)}
      images={images} captionCard={captionCard}
      onBack={vi.fn()} onShare={vi.fn()} onOpenFullscreen={vi.fn()}
      showDefaultControls={false} showPageIndicator={false} />;
  }

  it('appends the caption page after the media pages without entering the media index space', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const story = 'A long-form seller story about provenance, wear and care that the body collapses.';
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      tree = TestRenderer.create(<Stage captionCard={{ text: story }} />);
    });
    const gallery = tree.root.findByType('detail-gallery' as never);
    // The pager's data stays photography-only — count badge, dots,
    // fullscreen, rail and analytics keep counting photos, and the card
    // rides the FlatList's trailing-page slot.
    expect(gallery.props.data).toHaveLength(2);
    const footer = gallery.props.ListFooterComponent as React.ReactElement | undefined;
    expect(footer).toBeDefined();
    // Rendering the appended page shows the real caption copy.
    let footerTree!: TestRenderer.ReactTestRenderer;
    await act(async () => { footerTree = TestRenderer.create(footer!); });
    const texts: string[] = [];
    const collect = (node: TestRenderer.ReactTestInstance | string | null) => {
      if (typeof node === 'string') { texts.push(node); return; }
      if (!node) return;
      for (const child of (node as TestRenderer.ReactTestInstance).children) collect(child);
    };
    collect(footerTree.root);
    expect(texts).toContain(story);
    await act(async () => { footerTree.unmount(); tree.unmount(); });
  });

  it('fails closed — absent or blank caption copy appends no page', async () => {
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Stage />); });
    expect(tree.root.findByType('detail-gallery' as never).props.ListFooterComponent).toBeUndefined();
    await act(async () => tree.unmount());
    await act(async () => { tree = TestRenderer.create(<Stage captionCard={null} />); });
    expect(tree.root.findByType('detail-gallery' as never).props.ListFooterComponent).toBeUndefined();
    await act(async () => tree.unmount());
    await act(async () => { tree = TestRenderer.create(<Stage captionCard={{ text: '   \n ' }} />); });
    expect(tree.root.findByType('detail-gallery' as never).props.ListFooterComponent).toBeUndefined();
    await act(async () => tree.unmount());
  });
});
