import { useCallback, useEffect, useRef } from 'react';
import type { FlashListRef } from '@shopify/flash-list';
import type { FeedDataItem } from '../presentation/homeFeedComposition';

interface SavedPosition {
  offset: number;
  anchor?: { id: string; viewOffset: number };
}

type FeedMode = 'foryou' | 'following';

/** Keeps each Home feed at its own masonry position when users switch tabs. */
export function useHomeFeedScrollRestoration(args: {
  feedMode: FeedMode;
  ownerId: string;
  refinementKey: string;
  data: readonly FeedDataItem[];
  listRef: { current: FlashListRef<FeedDataItem> | null };
}) {
  const { feedMode, ownerId, refinementKey, data, listRef } = args;
  const positionsRef = useRef(new Map<FeedMode, SavedPosition>());
  const latestDataRef = useRef(data);
  latestDataRef.current = data;
  const activeModeRef = useRef(feedMode);
  const previousRef = useRef({ feedMode, ownerId, refinementKey });
  const restoreSequenceRef = useRef(0);
  const pendingModeRef = useRef<FeedMode | null>(null);
  const hasItems = data.length > 0;

  const captureCurrentPosition = useCallback((offset: number) => {
    if (pendingModeRef.current === activeModeRef.current && latestDataRef.current.length === 0) return;
    const list = listRef.current;
    const safeOffset = Number.isFinite(offset) ? Math.max(0, offset) : 0;
    const saved: SavedPosition = { offset: safeOffset };
    const index = list?.getFirstVisibleIndex?.();
    const headerOffset = list?.getFirstItemOffset?.() ?? 0;
    if (safeOffset > headerOffset && index != null && index >= 0) {
      const item = latestDataRef.current[index];
      const layout = list?.getLayout?.(index);
      if (item?.id && layout && Number.isFinite(layout.y) && Number.isFinite(headerOffset)) {
        saved.anchor = { id: item.id, viewOffset: safeOffset - (layout.y + headerOffset) };
      }
    }
    positionsRef.current.set(activeModeRef.current, saved);
  }, [listRef]);

  useEffect(() => {
    const previous = previousRef.current;
    const ownerOrRefinementChanged = previous.ownerId !== ownerId || previous.refinementKey !== refinementKey;
    const feedChanged = previous.feedMode !== feedMode;
    previousRef.current = { feedMode, ownerId, refinementKey };
    activeModeRef.current = feedMode;
    const list = listRef.current;

    if (ownerOrRefinementChanged) {
      positionsRef.current.clear();
      pendingModeRef.current = null;
      restoreSequenceRef.current += 1;
      list?.scrollToOffset?.({ offset: 0, animated: false });
      return;
    }
    if (feedChanged) pendingModeRef.current = feedMode;
    if (pendingModeRef.current !== feedMode) return;

    const saved = positionsRef.current.get(feedMode);
    // A temporarily empty lane will clamp a deep scroll to zero. Wait for
    // its items before resolving the anchor against the current layout.
    if (saved && saved.offset > 0 && !hasItems) {
      list?.scrollToOffset?.({ offset: 0, animated: false });
      return;
    }
    const restoreToken = ++restoreSequenceRef.current;
    const frame = requestAnimationFrame(() => {
      if (restoreSequenceRef.current !== restoreToken) return;
      pendingModeRef.current = null;
      const currentList = listRef.current;
      if (!saved?.anchor || !currentList?.scrollToIndex) {
        currentList?.scrollToOffset?.({ offset: saved?.offset ?? 0, animated: false });
        return;
      }
      const index = latestDataRef.current.findIndex((item) => item.id === saved.anchor?.id);
      if (index < 0) {
        currentList.scrollToOffset?.({ offset: saved.offset, animated: false });
        return;
      }
      void currentList.scrollToIndex({
        index,
        animated: false,
        viewPosition: 0,
        viewOffset: saved.anchor.viewOffset,
      }).catch(() => {
        if (restoreSequenceRef.current === restoreToken) {
          currentList.scrollToOffset?.({ offset: saved.offset, animated: false });
        }
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      restoreSequenceRef.current += 1;
    };
  }, [feedMode, ownerId, refinementKey, listRef, hasItems]);

  return { captureCurrentPosition };
}
