import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ViewToken } from 'react-native';
import type { FlatList } from 'react-native-gesture-handler';
import {
  mediaStageKey,
  mediaStagePageKey,
  type MediaStageItem,
} from '../contracts/mediaStage';

/**
 * Pager identity helpers. Both now resolve through the `MediaStageItem`
 * contract so a stage, its zoom locks and any external selection report use
 * one key grammar — previously each surface derived its own.
 */
export const commerceMediaKey = mediaStageKey;
export const commerceMediaPageKey = mediaStagePageKey;

function selectedKeyIndex(keys: readonly string[], selection: { key: string | undefined; index: number }): number {
  if (keys[selection.index] === selection.key && selection.key != null) return selection.index;
  return selection.key == null ? -1 : keys.indexOf(selection.key);
}

function boundIndex(index: number, count: number): number {
  return Number.isFinite(index) ? Math.max(0, Math.min(Math.trunc(index), count - 1)) : 0;
}

interface PagerArgs {
  items: readonly MediaStageItem[];
  initialIndex: number;
  pageWidth: number;
  visible?: boolean;
  /** Inline galleries accept external selections. Fullscreen uses a seed per opening. */
  followIndex?: boolean;
  onIndexChange?: (index: number) => void;
}

export function useCommerceMediaPager({
  items, initialIndex, pageWidth, visible = true, followIndex = false, onIndexChange,
}: PagerArgs) {
  const listRef = useRef<FlatList<MediaStageItem>>(null);
  const keys = useMemo(() => items.map(commerceMediaKey), [items]);
  const order = JSON.stringify(keys);
  const seedIndex = boundIndex(initialIndex, items.length);
  const initial = { key: keys[seedIndex], index: seedIndex };
  const [selection, setSelection] = useState(initial);
  const [zoomLocks, setZoomLocks] = useState<ReadonlySet<string>>(() => new Set());
  const selected = useRef(initial);
  // A pinch can begin before a native FlatList swipe has settled. Remember
  // the page whose image received the second pointer, stop the in-flight
  // scroll there, and ignore stale viewability reports until that page owns
  // the viewport again.
  const zoomOwner = useRef<{ key: string; mediaKey: string; index: number } | null>(null);
  const lastLayout = useRef<{ width: number; order: string; seedIndex: number; hasMedia: boolean } | null>(null);
  const waitingFor = useRef<number | undefined>(undefined);
  const openingSeed = useRef(initialIndex);
  const alignmentFrame = useRef<number | null>(null);
  const latest = useRef({ keys, items, visible, onIndexChange });
  latest.current = { keys, items, visible, onIndexChange };

  const select = useCallback((index: number, report: boolean) => {
    const { keys: currentKeys, visible: isVisible, onIndexChange: onChange } = latest.current;
    const key = currentKeys[index];
    if (!isVisible || key == null) return;
    if (selected.current.key === key && selected.current.index === index) return;
    selected.current = { key, index };
    setSelection(selected.current);
    if (report) onChange?.(index);
  }, []);

  const cancelAlignment = useCallback(() => {
    if (alignmentFrame.current != null) cancelAnimationFrame(alignmentFrame.current);
    alignmentFrame.current = null;
  }, []);
  useLayoutEffect(() => {
    latest.current.visible = visible;
    return () => {
      latest.current.visible = false;
      lastLayout.current = null;
      waitingFor.current = undefined;
      cancelAlignment();
    };
  }, [cancelAlignment, visible]);
  useLayoutEffect(() => {
    if (!visible) {
      lastLayout.current = null;
      waitingFor.current = undefined;
      cancelAlignment();
      return;
    }
    const prior = lastLayout.current;
    if (!prior) openingSeed.current = initialIndex;
    lastLayout.current = { width: pageWidth, order, seedIndex, hasMedia: keys.length > 0 };
    if (!keys.length) {
      zoomOwner.current = null;
      waitingFor.current = undefined;
      cancelAlignment();
      return;
    }
    if (zoomOwner.current) {
      const ownerIndex = keys.indexOf(zoomOwner.current.mediaKey);
      if (ownerIndex >= 0) zoomOwner.current = { ...zoomOwner.current, index: ownerIndex };
      else {
        zoomOwner.current = null;
      }
    }
    const opening = !prior?.hasMedia;
    const externalChange = followIndex && prior?.seedIndex !== seedIndex && selected.current.index !== seedIndex;
    const geometryChange = prior?.width !== pageWidth || prior?.order !== order;
    if (!opening && !externalChange && !geometryChange) return;
    const retained = selectedKeyIndex(keys, selected.current);
    const next = opening || externalChange
      ? boundIndex(followIndex ? initialIndex : openingSeed.current, keys.length)
      : retained >= 0 ? retained : boundIndex(selected.current.index, keys.length);
    waitingFor.current = next;
    cancelAlignment();
    select(next, !opening && !externalChange);
    alignmentFrame.current = requestAnimationFrame(() => {
      alignmentFrame.current = null;
      listRef.current?.scrollToIndex({ index: next, animated: false });
    });
    // The order signature compares identities, so unrelated metadata changes
    // do not reposition a list or cancel an alignment already queued.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, pageWidth, order, followIndex, initialIndex, seedIndex, select, cancelAlignment]);

  const onViewableItemsChanged = useCallback(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const { keys: currentKeys, visible: isVisible } = latest.current;
    if (!isVisible) return;
    if (zoomOwner.current) return;
    for (const token of viewableItems) {
      if (token.isViewable === false || token.index == null) continue;
      const key = currentKeys[token.index];
      if (key == null || (token.item?.uri && commerceMediaKey(token.item) !== key)) continue;
      if (waitingFor.current != null && token.index !== waitingFor.current) continue;
      waitingFor.current = undefined;
      select(token.index, true);
      break;
    }
  }, [select]);

  const onScrollBeginDrag = useCallback(() => {
    if (zoomOwner.current) {
      const index = zoomOwner.current.index;
      if (index != null) listRef.current?.scrollToIndex({ index, animated: false });
      return;
    }
    waitingFor.current = undefined;
    cancelAlignment();
  }, [cancelAlignment]);
  const jumpTo = useCallback((index: number, animated: boolean) => {
    if (latest.current.keys[index] == null) return;
    // Only the chosen thumbnail is an intentional change. Intermediate pages
    // crossed during a long animated jump must not move the parent selection.
    zoomOwner.current = null;
    waitingFor.current = index;
    cancelAlignment();
    select(index, true);
    listRef.current?.scrollToIndex({ index, animated });
  }, [select, cancelAlignment]);

  const setZoomLock = useCallback((key: string, locked: boolean) => {
    if (locked) {
      const { items: currentItems, keys: currentKeys } = latest.current;
      const index = currentItems.findIndex((item, itemIndex) => mediaStagePageKey(item, itemIndex) === key);
      if (index >= 0) {
        const isNewOwner = zoomOwner.current?.key !== key || zoomOwner.current.index !== index;
        zoomOwner.current = { key, mediaKey: currentKeys[index], index };
        if (isNewOwner) {
          waitingFor.current = index;
          cancelAlignment();
          select(index, true);
          // Correct the viewport to the page that received the second pointer.
          // scrollEnabled blocks later drags; this command asks the list to
          // settle an already-started drag on the zoom owner.
          listRef.current?.scrollToIndex({ index, animated: false });
        }
      }
    } else if (zoomOwner.current?.key === key) {
      const index = zoomOwner.current.index;
      zoomOwner.current = null;
      if (latest.current.keys[index] != null) {
        waitingFor.current = index;
        listRef.current?.scrollToIndex({ index, animated: false });
      }
    }
    setZoomLocks((previous) => {
      if (previous.has(key) === locked) return previous;
      const next = new Set(previous);
      if (locked) next.add(key);
      else next.delete(key);
      return next;
    });
  }, [cancelAlignment, select]);

  const indexOfSelection = selectedKeyIndex(keys, selection);
  const activeIndex = indexOfSelection >= 0 ? indexOfSelection : boundIndex(selection.index, keys.length);
  const activeItem = items[activeIndex];
  return {
    listRef, activeIndex, seedIndex, onViewableItemsChanged, onScrollBeginDrag, jumpTo, setZoomLock,
    scrollEnabled: !activeItem || !zoomLocks.has(commerceMediaPageKey(activeItem, activeIndex)),
  };
}
