/**
 * usePinnedTools — React binding for {@link ToolPersonalization}.
 *
 * Loads pinned + recent tool state on mount and exposes synchronous-looking
 * mutators that persist to AsyncStorage and then mirror the result into state.
 * The hook keeps a single {@link ToolPersonalization} instance stable across
 * renders so concurrent mutations don't clobber each other through stale
 * reads.
 *
 * Consumers (the context tool rail) use `pinned` to render a persistent
 * shortcut row and `recent` to surface recently used tools in the overflow.
 * `isPinned` is synchronous against the in-memory snapshot so render-time
 * checks don't need to await.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ToolPersonalization } from './ToolPersonalization';
import type { PinnedTool, RecentTool } from './ToolPersonalization';

export interface UsePinnedToolsResult {
  pinned: PinnedTool[];
  recent: RecentTool[];
  pinTool: (toolId: string) => Promise<void>;
  unpinTool: (toolId: string) => Promise<void>;
  togglePin: (toolId: string) => Promise<void>;
  recordUse: (toolId: string) => Promise<void>;
  isPinned: (toolId: string) => boolean;
  loading: boolean;
  maxPinned: number;
  loadFailed: boolean;
  reload: () => Promise<void>;
  setToolPinned: (toolId: string, pinned: boolean) => Promise<void>;
}

export function usePinnedTools(): UsePinnedToolsResult {
  const managerRef = useRef<ToolPersonalization | null>(null);
  if (managerRef.current === null) {
    managerRef.current = new ToolPersonalization();
  }
  const manager = managerRef.current;

  // State for the full snapshot including pins, recency, and limit.
  // Initialized with default maxPinned before data arrives.
  const [snapshot, setSnapshot] = useState<{
    pinned: PinnedTool[];
    recent: RecentTool[];
    maxPinned: number;
  }>({
    pinned: [],
    recent: [],
    maxPinned: 4,
  });

  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const mountedRef = useRef(false);

  const commitSnapshot = useCallback((data: typeof snapshot) => {
    if (mountedRef.current) {
      setSnapshot({
        pinned: data.pinned,
        recent: data.recent,
        maxPinned: data.maxPinned,
      });
    }
  }, []);

  const refresh = useCallback(async () => {
    const data = await manager.loadData();
    commitSnapshot(data);
  }, [manager, commitSnapshot]);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      await refresh();
      if (mountedRef.current) {
        setLoadFailed(false);
      }
    } catch (e) {
      if (mountedRef.current) {
        setLoadFailed(true);
      }
    } finally {
      setLoading(false);
    }
  }, [refresh]);

  // Initial load.
  useEffect(() => {
    mountedRef.current = true;
    void reload();
    return () => {
      mountedRef.current = false;
    };
  }, [reload]);

  const pinTool = useCallback(
    async (toolId: string) => {
      await manager.pinTool(toolId);
      await refresh();
    },
    [manager, refresh],
  );

  const unpinTool = useCallback(
    async (toolId: string) => {
      await manager.unpinTool(toolId);
      await refresh();
    },
    [manager, refresh],
  );

  const togglePin = useCallback(
    async (toolId: string) => {
      const already = await manager.isPinned(toolId);
      if (already) {
        await manager.unpinTool(toolId);
      } else {
        await manager.pinTool(toolId);
      }
      await refresh();
    },
    [manager, refresh],
  );

  const recordUse = useCallback(
    async (toolId: string) => {
      try {
        await manager.recordToolUse(toolId);
        await refresh();
      } catch (e) {
        // Fire-and-forget: keep editing available, but log or ignore error
        // to prevent breaking UI flow.
      }
    },
    [manager, refresh],
  );

  const setToolPinned = useCallback(
    async (toolId: string, pinned: boolean) => {
      const data = await manager.setToolPinned(toolId, pinned);
      commitSnapshot(data);
    },
    [manager, commitSnapshot],
  );

  // Synchronous check against the current snapshot — safe to call during
  // render without an await.
  const isPinned = useCallback(
    (toolId: string) => snapshot.pinned.some((p) => p.toolId === toolId),
    [snapshot.pinned],
  );

  return {
    pinned: snapshot.pinned,
    recent: snapshot.recent,
    pinTool,
    unpinTool,
    togglePin,
    recordUse,
    isPinned,
    loading,
    maxPinned: snapshot.maxPinned,
    loadFailed,
    reload,
    setToolPinned,
  };
}
