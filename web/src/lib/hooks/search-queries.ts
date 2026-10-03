'use client';

/**
 * Search-landing queries — live-mode data for the empty-query /search
 * surface. Trending pieces come from GET /feed/trending (backend-ranked),
 * trending queries from GET /search/trending (real query-frequency
 * tracker). Category covers and popular brands are derived by the
 * component from those same real listings — nothing is fabricated in
 * live mode.
 *
 * Fixture mode is the caller's concern: hooks are disabled and the
 * component falls back to the authored dataset.
 */

import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchTrendingFeed } from '@/lib/api/services/feed';
import { fetchTrendingSearches } from '@/lib/api/services/listings';
import { fetchAutocompleteSuggestions } from '@/lib/api/services/search';
import { DATA_MODE } from '@/lib/api/client';
import { normalizeTerm } from '@/components/search/match/searchTokens';
import type { Listing } from '@/lib/contracts/domain';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';

const LIVE = DATA_MODE === 'live';

// ---------------------------------------------------------------------------
// Shared query keys — every suggestion surface (the /search field, the global
// header's suggest layer, the landing's trending block) keys on these, so a
// prefix fetched once serves them all and React Query dedupes any concurrent
// subscribers into one wire call.
// ---------------------------------------------------------------------------
export const searchKeys = {
  /** Keyed on the NORMALIZED term (lowercase, diacritics + punctuation
   *  folded) — "Nike", "nike " and "Níke" share one cache entry. */
  autocomplete: (normalized: string) =>
    ['search', 'autocomplete', normalized] as const,
  trendingSearches: (limit: number) => ['search', 'trending', limit] as const,
};

/**
 * The 100 ms suggestion bar is a cache-hit contract, not a fetch-speed
 * contract: a prefix typed or revisited inside this window resolves from
 * the cache without touching the wire; past it, React Query still serves
 * the stale payload instantly while revalidating in the background.
 */
export const AUTOCOMPLETE_STALE_MS = 60_000;

/** Shared autocomplete query options — the wire call still sends the raw
 *  (trimmed, debounced) term; only the cache key normalizes. */
export function autocompleteQueryOptions(term: string) {
  return {
    queryKey: searchKeys.autocomplete(normalizeTerm(term)),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchAutocompleteSuggestions(term, 8, signal),
    staleTime: AUTOCOMPLETE_STALE_MS,
  };
}

/** Shared trending-searches options — the landing's block and the
 *  empty-query field dropdown read the same cache entry. */
export function trendingSearchesQueryOptions(limit = 6) {
  return {
    queryKey: searchKeys.trendingSearches(limit),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      fetchTrendingSearches(limit, signal),
    staleTime: 60_000,
  };
}

/** Real trending listings (backend-ranked) → discovery summaries. */
export function useTrendingListings(limit = 24) {
  const query = useQuery({
    queryKey: ['feed', 'trending', 'search-landing', limit],
    queryFn: ({ signal }) => fetchTrendingFeed(signal, { limit }),
    enabled: LIVE,
    staleTime: 60_000,
  });
  const listings = query.data?.listings ?? [];
  return { ...query, listings, items: listings.map(mapListingToDiscoverySummary) };
}

/** Real trending search queries — empty when the tracker has no data.
 *  `terms` is the flat string list (suggestion dropdowns); `entries`
 *  carries the measured `frequency` for surfaces that render demand
 *  evidence next to the query. */
export function useTrendingSearches(limit = 6) {
  const query = useQuery({ ...trendingSearchesQueryOptions(limit), enabled: LIVE });
  const entries = useMemo(() => query.data ?? [], [query.data]);
  const terms = useMemo(() => entries.map((e) => e.query), [entries]);
  return { ...query, entries, terms };
}

/** Brands ranked by presence among real listings — no min-count gate;
 *  whatever the live catalogue actually surfaces is the honest answer. */
export function rankBrands(listings: Listing[], limit = 5): string[] {
  const counts = new Map<string, number>();
  for (const l of listings) {
    if (!l.brand) continue;
    counts.set(l.brand, (counts.get(l.brand) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([brand]) => brand);
}

/** First real listing image per category id — a category with no live
 *  inventory simply has no cover and the caller hides it. */
export function coversByCategory(listings: Listing[]): Map<string, string> {
  const covers = new Map<string, string>();
  for (const l of listings) {
    const key = l.category.toLowerCase();
    if (!covers.has(key) && l.images?.[0]) {
      covers.set(key, l.images[0]);
    }
  }
  return covers;
}
