import { useCallback, useEffect, useRef } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import type { FlashListRef } from '@shopify/flash-list';
import type { DiscoveryFeedUnit } from '../../contracts/discoveryFeedUnit';
import type { UserSearchResult } from '../../services/profileApi';

type Scope = 'items' | 'people';
interface Position {
  identity: string;
  offset: number;
  anchor?: { key: string; viewOffset: number };
}
type ListRef<T> = { current: FlashListRef<T> | null };
type PendingRef = { current: Position | null };
type MutableNumber = { current: number };
type MutableString = { current: string };
type ScopeRef = { current: Scope };

function capturePosition<T extends { id: string }>(
  identity: string,
  offset: number,
  data: readonly T[],
  list: FlashListRef<T> | null,
): Position {
  const position: Position = { identity, offset };
  const index = list?.getFirstVisibleIndex?.();
  const headerOffset = list?.getFirstItemOffset?.() ?? 0;
  // The item anchor cannot preserve a viewport still inside the list header.
  if (offset <= headerOffset || index == null || index < 0) return position;
  const item = data[index];
  const layout = list?.getLayout?.(index);
  if (!item?.id || !layout || !Number.isFinite(layout.y) || !Number.isFinite(headerOffset)) return position;
  // FlashList's scrollToIndex adds getFirstItemOffset separately. Preserve the
  // signed distance from this item to the viewport, including when the tile's
  // top is just below the viewport because another masonry span is shorter.
  position.anchor = { key: item.id, viewOffset: offset - (layout.y + headerOffset) };
  return position;
}

function restorePosition<T extends { id: string }>(args: {
  pendingRef: PendingRef;
  listRef: ListRef<T>;
  data: readonly T[];
  identity: string;
  activeScope: ScopeRef;
  scope: Scope;
  currentIdentity: MutableString;
  sequence: MutableNumber;
  activeRestore: MutableNumber;
}) {
  const { pendingRef, listRef, data, identity, activeScope, scope, currentIdentity, sequence, activeRestore } = args;
  const pending = pendingRef.current;
  if (activeScope.current !== scope || !pending || pending.identity !== identity) return;
  pendingRef.current = null;
  const list = listRef.current;
  const index = pending.anchor ? data.findIndex((item) => item.id === pending.anchor?.key) : -1;
  const token = ++sequence.current;
  activeRestore.current = token;
  if (index < 0 || !pending.anchor || !list?.scrollToIndex) {
    list?.scrollToOffset?.({ offset: pending.offset, animated: false });
    return;
  }
  // FlashList v2 applies viewOffset after item layout and firstItemOffset. Its
  // positive and negative values preserve the item's exact prior screen edge.
  void list.scrollToIndex({ index, animated: false, viewPosition: 0, viewOffset: pending.anchor.viewOffset }).catch(() => {
    if (activeRestore.current !== token || activeScope.current !== scope || currentIdentity.current !== pending.identity) return;
    activeRestore.current = 0;
    list.scrollToOffset?.({ offset: pending.offset, animated: false });
  });
}

/** Keeps the two independently virtualized search lanes at their own place. */
export function useDiscoveryResultsScroll(
  itemIdentity: string,
  peopleIdentity: string,
  scope: Scope,
  itemData: readonly DiscoveryFeedUnit[] = [],
  peopleData: readonly UserSearchResult[] = [],
) {
  const itemsRef = useRef<FlashListRef<DiscoveryFeedUnit> | null>(null);
  const peopleRef = useRef<FlashListRef<UserSearchResult> | null>(null);
  const itemsPosition = useRef<Position>({ identity: itemIdentity, offset: 0 });
  const peoplePosition = useRef<Position>({ identity: peopleIdentity, offset: 0 });
  const previousItemIdentity = useRef(itemIdentity);
  const previousPeopleIdentity = useRef(peopleIdentity);
  const previousScope = useRef(scope);
  const activeScopeRef = useRef(scope);
  const itemIdentityRef = useRef(itemIdentity);
  const peopleIdentityRef = useRef(peopleIdentity);
  itemIdentityRef.current = itemIdentity;
  peopleIdentityRef.current = peopleIdentity;
  const latest = useRef({ itemIdentity, peopleIdentity, itemData, peopleData });
  latest.current = { itemIdentity, peopleIdentity, itemData, peopleData };
  activeScopeRef.current = scope;
  const pendingItemsRestore = useRef<Position | null>(null);
  const pendingPeopleRestore = useRef<Position | null>(null);
  const restoreSequence = useRef(0);
  const activeItemsRestore = useRef(0);
  const activePeopleRestore = useRef(0);

  const onItemsScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (activeScopeRef.current !== 'items') return;
    const offset = Math.max(0, event.nativeEvent.contentOffset.y);
    itemsPosition.current = capturePosition(latest.current.itemIdentity, offset, latest.current.itemData, itemsRef.current);
  }, []);
  const onPeopleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (activeScopeRef.current !== 'people') return;
    const offset = Math.max(0, event.nativeEvent.contentOffset.y);
    peoplePosition.current = capturePosition(latest.current.peopleIdentity, offset, latest.current.peopleData, peopleRef.current);
  }, []);
  const onItemsScrollBeginDrag = useCallback(() => {
    if (activeScopeRef.current !== 'items') return;
    pendingItemsRestore.current = null;
    activeItemsRestore.current = ++restoreSequence.current;
  }, []);
  const onPeopleScrollBeginDrag = useCallback(() => {
    if (activeScopeRef.current !== 'people') return;
    pendingPeopleRestore.current = null;
    activePeopleRestore.current = ++restoreSequence.current;
  }, []);
  const onItemsLoad = useCallback(() => {
    restorePosition({
      pendingRef: pendingItemsRestore,
      listRef: itemsRef,
      data: latest.current.itemData,
      identity: latest.current.itemIdentity,
      activeScope: activeScopeRef,
      scope: 'items',
      currentIdentity: itemIdentityRef,
      sequence: restoreSequence,
      activeRestore: activeItemsRestore,
    });
  }, []);
  const onPeopleLoad = useCallback(() => {
    restorePosition({
      pendingRef: pendingPeopleRestore,
      listRef: peopleRef,
      data: latest.current.peopleData,
      identity: latest.current.peopleIdentity,
      activeScope: activeScopeRef,
      scope: 'people',
      currentIdentity: peopleIdentityRef,
      sequence: restoreSequence,
      activeRestore: activePeopleRestore,
    });
  }, []);

  useEffect(() => {
    const scopeChanged = previousScope.current !== scope;
    if (scopeChanged) {
      // Cancel both lane restorations across the handoff. A rejected old
      // scroll promise must not apply a raw-offset fallback after a quick
      // switch away and back to the same scope.
      pendingItemsRestore.current = null;
      pendingPeopleRestore.current = null;
      activeItemsRestore.current = ++restoreSequence.current;
      activePeopleRestore.current = ++restoreSequence.current;
    }
    const itemIdentityChanged = previousItemIdentity.current !== itemIdentity;
    const peopleIdentityChanged = previousPeopleIdentity.current !== peopleIdentity;
    if (itemIdentityChanged) {
      previousItemIdentity.current = itemIdentity;
      itemsPosition.current = { identity: itemIdentity, offset: 0 };
      pendingItemsRestore.current = null;
      activeItemsRestore.current = ++restoreSequence.current;
      if (scope === 'items') itemsRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    }
    if (peopleIdentityChanged) {
      previousPeopleIdentity.current = peopleIdentity;
      peoplePosition.current = { identity: peopleIdentity, offset: 0 };
      pendingPeopleRestore.current = null;
      activePeopleRestore.current = ++restoreSequence.current;
      if (scope === 'people') peopleRef.current?.scrollToOffset?.({ offset: 0, animated: false });
    }
    if (!scopeChanged) return;
    previousScope.current = scope;
    const activeIdentityChanged = scope === 'items' ? itemIdentityChanged : peopleIdentityChanged;
    if (activeIdentityChanged) return;
    const saved = scope === 'items' ? itemsPosition.current : peoplePosition.current;
    const identity = scope === 'items' ? itemIdentity : peopleIdentity;
    const pending = saved.identity === identity ? { ...saved } : { identity, offset: 0 };
    if (scope === 'items') pendingItemsRestore.current = pending;
    else pendingPeopleRestore.current = pending;
  }, [itemIdentity, peopleIdentity, scope]);

  return {
    itemsRef, peopleRef,
    onItemsScroll, onPeopleScroll,
    onItemsScrollBeginDrag, onPeopleScrollBeginDrag,
    onItemsLoad, onPeopleLoad,
  };
}
