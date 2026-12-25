import { useEffect, useState } from 'react';

import { fetchTrendingSearches } from '../../services/feedApi';

/**
 * Real trending terms for the search zero-result recovery — the backend
 * query-frequency tracker's truth, fetched once when the zero state could
 * show. An empty serve yields no chips: popular searches are never
 * fabricated (AGENTS.md §11). The recovery offers tappable paths forward
 * instead of a dead end (Vinted/eBay grammar), and the screen owns the
 * commit — this hook only reads.
 */
export function useSearchRecovery(enabled: boolean): string[] {
  const [terms, setTerms] = useState<string[]>([]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void fetchTrendingSearches(6).then((result) => {
      if (!cancelled) {
        setTerms(result.items.map((item) => item.query));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return terms;
}