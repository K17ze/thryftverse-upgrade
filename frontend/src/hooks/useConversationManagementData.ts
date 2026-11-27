import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useStore } from '../store/useStore';
import { fetchConversationsFromApi } from '../services/chatApi';

/**
 * The server's maximum window for one conversation request. These screens want
 * as much of the list as one request can honestly carry.
 */
const CONVERSATION_WINDOW_LIMIT = 120;
/**
 * How far the lane will follow the cursor. An Archived or Muted screen is not a
 * feed — it is a list a user works through in bulk, so it continues to the end
 * rather than stopping at a page. The bound exists so a pathological account
 * (thousands of archived threads) cannot make one focus event issue dozens of
 * requests; past it the lane shows the deepest window it fetched and no more.
 */
const MAX_CONVERSATION_WINDOWS = 5;

/**
 * useConversationManagementData — load gate for the conversation-management
 * surfaces (Archived / Muted). These screens render projections of the inbox
 * conversation set, but `conversationsLoaded` is only flipped by the inbox
 * hook — which lives on InboxScreen. Reaching this lane from Chat settings on
 * a cold start used to pin the skeleton forever.
 *
 * Contract:
 * - Every focus: fetch the deepest window the server allows, then keep
 *   fetching after the cursor it returns until it says the list ends or the
 *   bound is reached. These screens act on whole conversations (restore,
 *   delete), so a projection that silently stopped at the first page would let
 *   a bulk action miss rows the user can see are missing.
 * - Each row is upserted (which re-derives the muted/archived/request arrays
 *   from the server fields), then the lane is marked loaded. Cross-device
 *   mutes/archives made elsewhere surface truthfully; local rows never
 *   disappear mid-refresh because `upsertConversation` merges.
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
  // only the newest fetch may upsert rows or move the error flag, so a
  // slower, staler fetch can't regress fresher conversation state. Mirrors
  // the syncRequestIdRef idiom in useInboxData/useConversationMessages.
  const syncRequestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++syncRequestIdRef.current;
    const isLatestSync = () => requestId === syncRequestIdRef.current;
    // Ids already merged in this fetch. The windows themselves do not
    // overlap — each starts after the last row of the previous one — but a
    // new message between requests re-ranks the list, so a row can legitimately
    // appear again. Upserting it twice is harmless; fetching it twice is the
    // reason the cursor is carried rather than a page count.
    const seen = new Set<string>();
    try {
      let cursor: string | null = null;
      for (let window = 0; window < MAX_CONVERSATION_WINDOWS; window += 1) {
        const page = await fetchConversationsFromApi(
          cursor
            ? { before: cursor, limit: CONVERSATION_WINDOW_LIMIT }
            : { limit: CONVERSATION_WINDOW_LIMIT },
        );
        // A fetch that resolves after a newer one started is stale — dropping
        // it whole keeps last-writer-wins from regressing fresher rows.
        if (!isLatestSync()) return;

        for (const conversation of page.items) {
          if (seen.has(conversation.id)) continue;
          seen.add(conversation.id);
          upsertConversation(conversation);
        }

        if (!page.hasMore || !page.nextCursor) break;
        cursor = page.nextCursor;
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
