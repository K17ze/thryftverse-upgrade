import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../store/useStore';
import { fetchConversationsFromApi } from '../services/chatApi';

/**
 * useConversationManagementData — load gate for the conversation-management
 * surfaces (Archived / Muted). These screens render projections of the inbox
 * conversation set, but `conversationsLoaded` is only flipped by the inbox
 * hook — which lives on InboxScreen. Reaching this lane from Chat settings on
 * a cold start used to pin the skeleton forever.
 *
 * Contract:
 * - Every focus: fetch, upsert each remote conversation (which re-derives
 *   the muted/archived/request arrays from the server fields), then mark
 *   loaded. Cross-device mutes/archives made elsewhere surface truthfully;
 *   local rows never disappear mid-refresh because `upsertConversation`
 *   merges.
 * - `ready` mirrors `conversationsLoaded` — it flips true after the first
 *   fetch settles (success OR failure, matching the inbox gate) so screens
 *   never skeleton forever.
 * - `loadError` is only meaningful when nothing truthful is on screen; the
 *   caller decides between an error state (empty) and keeping the last good
 *   list (non-empty). `retry` re-runs the fetch.
 */
export function useConversationManagementData() {
  const conversationsLoaded = useStore((s) => s.conversationsLoaded);
  const upsertConversation = useStore((s) => s.upsertConversation);
  const markConversationsLoaded = useStore((s) => s.markConversationsLoaded);
  const [loadError, setLoadError] = useState(false);
  // Local "first attempt resolved" flag — the screen's gate must flip on this
  // screen's own fetch settling even if the store flag was left false by a
  // prior failure elsewhere (or is flipped by markConversationsLoaded in the
  // same tick). Either source resolving is enough to leave the skeleton.
  const [settled, setSettled] = useState(conversationsLoaded);
  // Request-ordering guard: focus refetches and manual retries can overlap;
  // only the newest response may upsert rows or move the error flag, so a
  // slower, staler fetch can't regress fresher conversation state. Mirrors
  // the syncRequestIdRef idiom in useInboxData/useConversationMessages.
  const syncRequestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++syncRequestIdRef.current;
    const isLatestSync = () => requestId === syncRequestIdRef.current;
    try {
      const remoteConversations = await fetchConversationsFromApi();
      if (!isLatestSync()) return;
      for (const conversation of remoteConversations) {
        upsertConversation(conversation);
      }
      setLoadError(false);
    } catch {
      if (isLatestSync()) {
        setLoadError(true);
      }
    } finally {
      // The inbox pattern resolves the gate on failure too — skeletons
      // settle into an error/empty surface rather than spinning forever.
      // These flags are monotonic (once true they stay true), so a stale
      // completion settling them early is harmless.
      markConversationsLoaded();
      setSettled(true);
    }
  }, [upsertConversation, markConversationsLoaded]);

  // Refetch on every focus — mirrors useInboxData so state mutated from a
  // chat screen or another device is reflected without a manual refresh.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  return {
    /** True once the first fetch attempt (or prior inbox load) settled. */
    ready: conversationsLoaded || settled,
    /** True when the most recent fetch failed. Pair with an empty list to
     *  decide between an error surface and the last truthful data. */
    loadError,
    retry: load,
  };
}
