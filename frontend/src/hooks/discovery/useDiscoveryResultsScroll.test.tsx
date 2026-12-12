import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';
import { useDiscoveryResultsScroll } from './useDiscoveryResultsScroll';
import type { DiscoveryFeedUnit } from '../../contracts/discoveryFeedUnit';
import type { UserSearchResult } from '../../services/profileApi';

type Scope = 'items' | 'people';
let current!: ReturnType<typeof useDiscoveryResultsScroll>;
function Probe({ itemIdentity, peopleIdentity, scope, items = [], people = [] }: {
  itemIdentity: string;
  peopleIdentity: string;
  scope: Scope;
  items?: DiscoveryFeedUnit[];
  people?: UserSearchResult[];
}) {
  current = useDiscoveryResultsScroll(itemIdentity, peopleIdentity, scope, items, people);
  return null;
}

describe('useDiscoveryResultsScroll', () => {
  it('restores each lane after it is remounted and drops offsets for a new result identity', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe itemIdentity="coats|filters-a" peopleIdentity="coats|u1" scope="items" />); });
    const itemsScrollToOffset = vi.fn();
    current.itemsRef.current = { scrollToOffset: itemsScrollToOffset } as unknown as NonNullable<typeof current.itemsRef.current>;
    act(() => current.onItemsScroll({ nativeEvent: { contentOffset: { y: 480 } } } as any));
    act(() => { renderer.update(<Probe itemIdentity="coats|filters-a" peopleIdentity="coats|u1" scope="people" />); });

    const peopleScrollToOffset = vi.fn();
    current.peopleRef.current = { scrollToOffset: peopleScrollToOffset } as unknown as NonNullable<typeof current.peopleRef.current>;
    act(() => { renderer.update(<Probe itemIdentity="coats|filters-a" peopleIdentity="coats|u1" scope="items" />); });
    act(() => { current.onPeopleLoad(); }); // a late callback from the now inactive lane is ignored
    act(() => { current.onItemsLoad(); });
    expect(peopleScrollToOffset).not.toHaveBeenCalled();
    expect(itemsScrollToOffset).toHaveBeenNthCalledWith(1, { offset: 480, animated: false });

    act(() => { renderer.update(<Probe itemIdentity="coats|filters-a" peopleIdentity="coats|u1" scope="people" />); });
    act(() => { current.onPeopleLoad(); });
    act(() => current.onPeopleScroll({ nativeEvent: { contentOffset: { y: 120 } } } as any));
    act(() => { renderer.update(<Probe itemIdentity="coats|filters-a" peopleIdentity="coats|u1" scope="items" />); });
    act(() => current.onItemsLoad());
    expect(itemsScrollToOffset).toHaveBeenNthCalledWith(2, { offset: 480, animated: false });

    act(() => { renderer.update(<Probe itemIdentity="coats|filters-b" peopleIdentity="coats|u1" scope="items" />); });
    act(() => current.onItemsLoad());
    act(() => { renderer.update(<Probe itemIdentity="coats|filters-b" peopleIdentity="coats|u1" scope="people" />); });
    act(() => {
      current.onPeopleScroll({ nativeEvent: { contentOffset: { y: 0 } } } as any);
      current.onPeopleLoad();
    });
    expect(peopleScrollToOffset).toHaveBeenNthCalledWith(2, { offset: 120, animated: false });

    act(() => { renderer.update(<Probe itemIdentity="boots|filters-a" peopleIdentity="boots|u1" scope="people" />); });
    act(() => { renderer.update(<Probe itemIdentity="boots|filters-a" peopleIdentity="boots|u1" scope="items" />); });
    act(() => current.onItemsLoad());
    act(() => { renderer.update(<Probe itemIdentity="boots|filters-a" peopleIdentity="boots|u1" scope="people" />); });
    act(() => current.onPeopleLoad());
    expect(peopleScrollToOffset).toHaveBeenNthCalledWith(3, { offset: 0, animated: false });
    act(() => renderer.unmount());
  });

  it('restores the same item identity at its new masonry index with its in-item offset', () => {
    const items = [{ id: 'a' }, { id: 'anchor' }, { id: 'c' }] as DiscoveryFeedUnit[];
    const reordered = [{ id: 'c' }, { id: 'new' }, { id: 'anchor' }, { id: 'a' }] as DiscoveryFeedUnit[];
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe itemIdentity="q|f" peopleIdentity="q" scope="items" items={items} />); });
    const scrollToIndex = vi.fn(() => Promise.resolve());
    const scrollToOffset = vi.fn();
    current.itemsRef.current = {
      getFirstVisibleIndex: () => 1,
      getLayout: () => ({ x: 0, y: 200, width: 100, height: 280 }),
      getFirstItemOffset: () => 24,
      scrollToIndex,
      scrollToOffset,
    } as unknown as NonNullable<typeof current.itemsRef.current>;
    act(() => current.onItemsScroll({ nativeEvent: { contentOffset: { y: 300 } } } as any));
    act(() => { renderer.update(<Probe itemIdentity="q|f" peopleIdentity="q" scope="people" items={items} />); });
    act(() => { renderer.update(<Probe itemIdentity="q|f" peopleIdentity="q" scope="items" items={reordered} />); });
    act(() => current.onItemsLoad());
    expect(scrollToIndex).toHaveBeenCalledWith({ index: 2, animated: false, viewPosition: 0, viewOffset: 76 });
    expect(scrollToOffset).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('falls back to the raw offset when a saved masonry anchor is no longer in results', () => {
    const items = [{ id: 'a' }, { id: 'removed-anchor' }, { id: 'c' }] as DiscoveryFeedUnit[];
    const afterRefresh = [{ id: 'a' }, { id: 'c' }] as DiscoveryFeedUnit[];
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe itemIdentity="q|f" peopleIdentity="q" scope="items" items={items} />); });
    const scrollToIndex = vi.fn(() => Promise.resolve());
    const scrollToOffset = vi.fn();
    current.itemsRef.current = {
      getFirstVisibleIndex: () => 1,
      getLayout: () => ({ x: 100, y: 180, width: 100, height: 320 }),
      getFirstItemOffset: () => 20,
      scrollToIndex,
      scrollToOffset,
    } as unknown as NonNullable<typeof current.itemsRef.current>;
    act(() => current.onItemsScroll({ nativeEvent: { contentOffset: { y: 240 } } } as any));
    act(() => { renderer.update(<Probe itemIdentity="q|f" peopleIdentity="q" scope="people" items={items} />); });
    act(() => { renderer.update(<Probe itemIdentity="q|f" peopleIdentity="q" scope="items" items={afterRefresh} />); });
    act(() => current.onItemsLoad());
    expect(scrollToIndex).not.toHaveBeenCalled();
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: 240, animated: false });
    act(() => renderer.unmount());
  });

  it('lets an explicit user drag cancel a pending restore', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe itemIdentity="q|f" peopleIdentity="q" scope="items" />); });
    const scrollToOffset = vi.fn();
    current.itemsRef.current = { scrollToOffset } as unknown as NonNullable<typeof current.itemsRef.current>;
    act(() => current.onItemsScroll({ nativeEvent: { contentOffset: { y: 320 } } } as any));
    act(() => { renderer.update(<Probe itemIdentity="q|f" peopleIdentity="q" scope="people" />); });
    act(() => { renderer.update(<Probe itemIdentity="q|f" peopleIdentity="q" scope="items" />); });
    act(() => current.onItemsScrollBeginDrag());
    act(() => current.onItemsScroll({ nativeEvent: { contentOffset: { y: 96 } } } as any));
    act(() => current.onItemsLoad());
    expect(scrollToOffset).not.toHaveBeenCalled();
    act(() => renderer.unmount());
  });

  it('starts a changed active result identity at the top', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe itemIdentity="q|old-filters" peopleIdentity="q" scope="items" />); });
    const scrollToOffset = vi.fn();
    current.itemsRef.current = { scrollToOffset } as unknown as NonNullable<typeof current.itemsRef.current>;
    act(() => { renderer.update(<Probe itemIdentity="q|new-filters" peopleIdentity="q" scope="items" />); });
    expect(scrollToOffset).toHaveBeenCalledWith({ offset: 0, animated: false });
    act(() => renderer.unmount());
  });

  it('restores the unchanged target lane when only the inactive identity changes during a scope switch', () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    act(() => { renderer = TestRenderer.create(<Probe itemIdentity="q|a" peopleIdentity="q" scope="people" />); });
    const peopleScrollToOffset = vi.fn();
    current.peopleRef.current = { scrollToOffset: peopleScrollToOffset } as unknown as NonNullable<typeof current.peopleRef.current>;
    act(() => current.onPeopleScroll({ nativeEvent: { contentOffset: { y: 132 } } } as any));
    act(() => { renderer.update(<Probe itemIdentity="q|a" peopleIdentity="q" scope="items" />); });
    act(() => { renderer.update(<Probe itemIdentity="q|b" peopleIdentity="q" scope="people" />); });
    act(() => current.onPeopleLoad());
    expect(peopleScrollToOffset).toHaveBeenCalledWith({ offset: 132, animated: false });
    act(() => renderer.unmount());
  });
});
