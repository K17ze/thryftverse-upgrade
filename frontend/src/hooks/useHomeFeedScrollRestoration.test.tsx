import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FlashListRef } from '@shopify/flash-list';
import type { FeedDataItem } from '../presentation/homeFeedComposition';
import { useHomeFeedScrollRestoration } from './useHomeFeedScrollRestoration';

let current!: ReturnType<typeof useHomeFeedScrollRestoration>;
function Probe({ feedMode, data, listRef, ownerId = 'user-1', refinementKey = 'all' }: {
  feedMode: 'foryou' | 'following';
  data: FeedDataItem[];
  listRef: { current: FlashListRef<FeedDataItem> | null };
  ownerId?: string;
  refinementKey?: string;
}) {
  current = useHomeFeedScrollRestoration({ feedMode, data, ownerId, refinementKey, listRef });
  return null;
}

function item(id: string) { return { id } as FeedDataItem; }

describe('useHomeFeedScrollRestoration', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('restores each feed by its visible item when masonry order changes', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    const scrollToIndex = vi.fn(() => Promise.resolve());
    const scrollToOffset = vi.fn();
    const list = {
      getFirstVisibleIndex: () => 1,
      getFirstItemOffset: () => 80,
      getLayout: () => ({ x: 0, y: 200, width: 100, height: 300 }),
      scrollToIndex,
      scrollToOffset,
    };
    const raf = vi.fn((callback: FrameRequestCallback) => { callback(0); return 1; });
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const listRef = { current: list as unknown as FlashListRef<FeedDataItem> };

    act(() => { renderer = TestRenderer.create(<Probe feedMode="foryou" data={[item('a'), item('anchor'), item('c')]} listRef={listRef} />); });
    current.captureCurrentPosition(310);

    act(() => { renderer.update(<Probe feedMode="following" data={[item('f1')]} listRef={listRef} />); });
    await act(async () => { await Promise.resolve(); });
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false });

    act(() => { renderer.update(<Probe feedMode="foryou" data={[]} listRef={listRef} />); });
    await act(async () => { await Promise.resolve(); });
    expect(scrollToIndex).not.toHaveBeenCalled();
    act(() => { renderer.update(<Probe feedMode="foryou" data={[item('c'), item('new'), item('anchor'), item('a')]} listRef={listRef} />); });
    await act(async () => { await Promise.resolve(); });
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 2, animated: false, viewPosition: 0, viewOffset: 30 });
    act(() => renderer.unmount());
  });

  it('resets saved positions when the account or refinement changes', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    const scrollToOffset = vi.fn();
    const raf = vi.fn((callback: FrameRequestCallback) => { callback(0); return 1; });
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const listRef = { current: { scrollToOffset } as unknown as FlashListRef<FeedDataItem> };
    act(() => { renderer = TestRenderer.create(<Probe feedMode="foryou" data={[item('a')]} listRef={listRef} />); });
    current.captureCurrentPosition(480);
    act(() => { renderer.update(<Probe feedMode="following" data={[item('f1')]} listRef={listRef} />); });
    act(() => { renderer.update(<Probe feedMode="foryou" data={[item('a')]} listRef={listRef} refinementKey="boots" />); });
    expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false });
    act(() => renderer.unmount());
  });
});
