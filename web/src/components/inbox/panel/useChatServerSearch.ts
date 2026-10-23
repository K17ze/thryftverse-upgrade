'use client';

/**
 * useChatServerSearch — server-side in-conversation message search, the
 * web port of mobile searchConversationMessagesOnApi. Live mode only:
 * the loaded-window client filter stays the fixture-mode and
 * offline/failure fallback (AGENTS.md honest states — a dead edge falls
 * back rather than fabricating matches).
 *
 * The edge returns message ids, not bodies: the feed filters the loaded
 * messages to the server's id set, and `total` tells the empty-state
 * whether "no matches" means the whole conversation or just the loaded
 * window.
 */

import { useEffect, useRef, useState } from 'react';
import { DATA_MODE } from '@/lib/api/client';
import { searchConversationMessages } from '@/lib/api/services/chat';

const DEBOUNCE_MS = 300;

export interface ServerSearchMatches {
  /** Ids the server matched — the authoritative filter for loaded rows. */
  ids: Set<string>;
  /** Total matches across the full history (loaded + unloaded). */
  total: number;
}

export function useChatServerSearch(
  conversationId: string,
  searchQuery: string,
): { serverMatches: ServerSearchMatches | null; searchFailed: boolean } {
  const live = DATA_MODE === 'live';
  const query = searchQuery.trim();
  const [result, setResult] = useState<
    (ServerSearchMatches & { query: string }) | null
  >(null);
  const [failed, setFailed] = useState(false);
  // Generation guard — a late answer for an older query must not land.
  const generation = useRef(0);

  useEffect(() => {
    if (!live || !query) {
      setResult(null);
      setFailed(false);
      return;
    }
    const gen = ++generation.current;
    const t = setTimeout(() => {
      searchConversationMessages(conversationId, query)
        .then((res) => {
          if (generation.current !== gen) return;
          setResult({
            ids: new Set(res.results.map((r) => r.messageId)),
            total: res.results.length,
            query,
          });
          setFailed(false);
        })
        .catch(() => {
          if (generation.current !== gen) return;
          setResult(null);
          setFailed(true);
        });
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [live, conversationId, query]);

  // Only a result answering the current query counts — while the
  // debounce/fetch for the newest query is in flight the feed falls
  // back to the loaded-window filter instead of showing stale ids.
  const serverMatches =
    result && result.query === query ? { ids: result.ids, total: result.total } : null;

  return { serverMatches, searchFailed: failed && Boolean(query) };
}
