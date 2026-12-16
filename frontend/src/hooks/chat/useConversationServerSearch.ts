import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { useDebouncedValue } from '../useDebouncedValue';
import {
  searchConversationMessagesOnApi,
  type ChatSearchResult,
} from '../../services/chatApi';

/**
 * In-conversation server search — the typeahead rhythm the discovery and
 * auction search surfaces settled on (180–400ms band): the request fires once
 * the input pauses, so typing never stacks one query per keystroke.
 */
const SERVER_SEARCH_DEBOUNCE_MS = 300;

export type ConversationServerSearchStatus = 'idle' | 'searching' | 'ready' | 'error';

/**
 * What the in-chat search may truthfully claim right now.
 *
 *  - `idle`    — no query; the label stays absent.
 *  - `matches` — the loaded scan found messages; the label reports position.
 *  - `failed`  — the search cannot complete: an older-history page (or the
 *    head sync, when no cursor exists yet) failed and blocks the coverage
 *    pass. The label says so and offers a retry.
 *  - `pending` — older history remains and can still be paged (or the head
 *    sync / endpoint query is still in flight). Claiming an empty result
 *    here would be the false empty this whole mechanism exists to remove.
 *  - `empty`   — the loaded scan is the whole conversation (no older
 *    history remains, or none ever existed): "no matches" is a true claim.
 */
export type ConversationSearchCoverage = 'idle' | 'matches' | 'failed' | 'pending' | 'empty';

export function resolveConversationSearchCoverage(input: {
  /** The loaded-history scan found at least one match. */
  hasMatches: boolean;
  /** The search field holds a non-empty query. */
  hasQuery: boolean;
  /** The server reports older history beyond the loaded window. */
  hasMoreOlder: boolean;
  /** An older-history page failed (blocks the warm pass). */
  olderHistoryError: boolean;
  /** The head sync failed. */
  syncError: boolean;
  /** The head sync has not settled yet — the loaded window is provisional. */
  syncPending: boolean;
  /** Older history can actually be paged in (a cursor exists). */
  canLoadOlderHistory: boolean;
  /** The endpoint query for the current query is still in flight. */
  serverSearchPending: boolean;
}): ConversationSearchCoverage {
  if (!input.hasQuery) return 'idle';
  if (input.hasMatches) return 'matches';
  if (!input.hasMoreOlder) return 'empty';
  if (input.olderHistoryError || (input.syncError && !input.canLoadOlderHistory)) {
    return 'failed';
  }
  if (input.syncPending || input.canLoadOlderHistory || input.serverSearchPending) {
    return 'pending';
  }
  return 'empty';
}

interface ServerSearchState {
  /** `${conversationId}\u0000${query}` — the identity this state answers. */
  identity: string;
  status: ConversationServerSearchStatus;
  results: ChatSearchResult[];
}

const IDLE_STATE: ServerSearchState = { identity: '', status: 'idle', results: [] };

// Stable empty results — a fresh `[]` per render would churn every memo
// downstream of the hook (the discovery-search pattern).
const EMPTY_SEARCH_RESULTS: ChatSearchResult[] = [];

/**
 * Whole-conversation search for the in-chat search bar.
 *
 * The loaded-history scan (useChatSearchScroll) is the immediate layer — it
 * answers instantly from messages already on the device. This hook extends
 * coverage beyond the loaded window by querying the server's conversation
 * search endpoint, which reports matching message IDs anywhere in the thread
 * (bounded, newest-first). Its coverage is honest about its limits: the
 * endpoint substring-matches message bodies stored as readable text —
 * bodies encrypted at rest cannot be matched server-side — so an empty
 * result here never claims the whole conversation was searched. The caller
 * combines it with the loaded scan and the history-warm pass to make the
 * "no matches" state truthful.
 *
 * The request is skipped entirely when there is no unloaded history
 * (`hasUnloadedHistory` false): the loaded scan then already covers the
 * whole conversation and the endpoint could only repeat it.
 */
export function useConversationServerSearch({
  conversationId,
  isActive,
  query,
  hasUnloadedHistory,
}: {
  conversationId: string | undefined;
  isActive: boolean;
  query: string;
  /** True while older history exists beyond the loaded window. */
  hasUnloadedHistory: boolean;
}): {
  status: ConversationServerSearchStatus;
  results: ChatSearchResult[];
  retry: () => void;
} {
  const [state, setState] = useState<ServerSearchState>(IDLE_STATE);
  const [retryCount, setRetryCount] = useState(0);
  const normalizedQuery = String(query ?? '').trim();
  const requestIdRef = useRef(0);
  const controllerRef = useRef<AbortController | null>(null);

  // The request identity: conversation + settled query + retry counter.
  // Memoized so unrelated renders cannot keep restarting the debounce
  // window (the discovery-search pattern).
  const searchInputs = useMemo(
    () => ({
      conversationId: conversationId ?? null,
      query: normalizedQuery,
      isActive,
      hasUnloadedHistory,
      retryCount,
    }),
    [conversationId, normalizedQuery, isActive, hasUnloadedHistory, retryCount],
  );
  const debouncedInputs = useDebouncedValue(searchInputs, SERVER_SEARCH_DEBOUNCE_MS, null);

  useEffect(() => {
    if (!debouncedInputs) return;
    const { conversationId: cid, query: q, isActive: active, hasUnloadedHistory: hasMore } = debouncedInputs;
    // Nothing to search beyond the loaded window — the loaded scan is the
    // whole conversation; the endpoint could only repeat it.
    if (!active || !cid || !q || !hasMore) return;

    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    controllerRef.current = controller;
    const identity = `${cid}\u0000${q}`;
    setState({ identity, status: 'searching', results: [] });

    let cancelled = false;
    (async () => {
      try {
        const response = await searchConversationMessagesOnApi(cid, q, {
          signal: controller.signal,
        });
        if (cancelled || requestId !== requestIdRef.current) return;
        setState({ identity, status: 'ready', results: response.results });
      } catch {
        if (cancelled || requestId !== requestIdRef.current) return;
        setState({ identity, status: 'error', results: [] });
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedInputs]);

  // Unmount drops the in-flight request; a superseded query is aborted by
  // the effect cleanup above, so a slow response from an old query can never
  // land in the new one's state.
  useEffect(() => () => controllerRef.current?.abort(), []);

  const retry = useCallback(() => setRetryCount((count) => count + 1), []);

  // State answers exactly one (conversation, query). Anything else reads as
  // not-yet-answered: a query whose debounce or request is still pending
  // reports 'searching' (no stale empty/error flash), and state from another
  // conversation or an older query is never surfaced.
  const currentIdentity = `${conversationId ?? ''}\u0000${normalizedQuery}`;
  const answered = state.identity === currentIdentity;
  const status: ConversationServerSearchStatus =
    !isActive || !conversationId || !normalizedQuery || !hasUnloadedHistory
      ? 'idle'
      : answered
        ? state.status
        : 'searching';
  const results = answered && state.status === 'ready' ? state.results : EMPTY_SEARCH_RESULTS;

  return { status, results, retry };
}