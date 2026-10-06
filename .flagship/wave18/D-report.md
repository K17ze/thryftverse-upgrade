# Wave 18 — Task D report: search autocomplete latency + entry-point depth

Audit ref: `research/uiux-quality-gap-audit-web-2026-10-02.md` §2.2.
Status: DONE. `npx tsc --noEmit` exit 0; scoped `npx eslint` clean.

## 1. Autocomplete — caching architecture

### Before (verified, not assumed)

The dispatch note was partially stale: `fetchAutocompleteSuggestions` was already
behind `useQuery` in `SearchClient.tsx` (220 ms debounce, `enabled` on
live+focused+device-pref+len≥2, `staleTime: 30s`, `retry: false`). So the current
path **did** cache — repeat prefixes within 30 s hit the cache. The real gaps:

- **Fragmented keys.** The /search field keyed on
  `['search','autocomplete','results-field', rawTerm]`; the global header's
  suggest layer (`useSuggestionOptions.ts`) keyed on
  `['search-suggest','autocomplete', rawTerm]`. Same prefix typed in the other
  field was a **different key → a second wire call**. React Query could not
  dedupe across surfaces because the keys never matched.
- **Un-normalized key.** "Nike" vs "nike " vs "Níke" were three cache entries.
- **No empty-query popular set.** Live mode returned `base = []` for an empty
  term — focusing the field opened nothing and fetched nothing.

### After

- `web/src/lib/hooks/search-queries.ts` now owns a shared key factory +
  options: `searchKeys.autocomplete(normalized)` →
  `['search','autocomplete', normalizeTerm(term)]` (lowercase, diacritics and
  punctuation folded — the same normalization the matcher uses),
  `AUTOCOMPLETE_STALE_MS = 60_000`, and `autocompleteQueryOptions(term)`
  (queryFn still sends the raw debounced term).
- `SearchClient.tsx` consumes `autocompleteQueryOptions(debouncedInput)`;
  debounce, `enabled` gate and `retry: false` are unchanged (no
  double-debounce, AI-pref-off still means zero wire calls).
- `useSuggestionOptions.ts` (header suggest layer) now consumes the same
  options → **one normalized keyspace across both fields**; concurrent
  subscribers dedupe into one in-flight request, and a prefix warmed by
  either field serves the other instantly.
- **Prefetch on input-focus:** `SearchClient` mounts a focus-gated
  `useQuery({ ...trendingSearchesQueryOptions(6), enabled: LIVE &&
  fieldFocused && autocompleteOn })`. The key is the landing's own
  `['search','trending',6]` entry, so on /search the popular set is already
  warm when the field is focused (SearchLanding's `useTrendingSearches`
  fetched it on mount); on a results view the first focus fires exactly one
  shared request. The empty-query dropdown now renders recent searches
  (clock) + trending queries (trending icon), deduped, ≤8 rows — first
  suggestions are instant on repeat visits.

**100 ms bar:** within the 60 s window repeat/revisited prefixes are pure
cache hits (~0 ms); past it, React Query still serves the stale payload
instantly and revalidates in the background (default gcTime). No duplicate
in-flight requests — same-key dedupe now actually spans both suggestion
surfaces.

## 2. Entry-point aggregated refinements

`SearchLanding` already presents them at the entry point: `TrendingShortcuts`
(real `GET /search/trending` terms + brands ranked from real trending listings,
fixture `TRENDING_SEARCHES`/`POPULAR_BRANDS` fallback, self-omits when empty)
and a "Shop by category" grid with live counts via `useCategoryDirectory`.
The remaining gap — the *field itself* presenting nothing on focus in live
mode — is now closed by the empty-query popular set above (deep links through
`runSearch`, matching the audit's "the entry point IS the refinement UI").
Search-volume counts are **not** rendered: `/search/trending` returns query
strings only, so Depop-style "+5k searches" counts would be fabricated —
omitted honestly.

## 3. Zero-result quality (verified)

All present, unchanged in behaviour:

- Did-you-mean + corrected-query swap: `suggestCorrection` → `isRelaxed`
  flow in `SearchClient`; notice links in `SearchResultsContainer`.
- **Remove-one-filter-at-a-time exists** (wave 16): `ActiveFilterChips` in
  the sticky results toolbar renders removable chips above `emptyContent` —
  the recovery surface never replaces the chrome.
- `SearchRecovery` now rides the **real** trending endpoint for its popular
  chips (was fixture `POPULAR_SEARCHES` even in live mode — semi-fabricated);
  fixture mode keeps the authored set; empty tracker → chips self-omit, and
  the term that just failed is filtered out. Category tiles, "Browse all"
  and "Clear filters" remain. Empty-query landing (`SearchLanding`) is a
  full discovery surface, not a dead end.

## 4. Saved searches (verified)

Full list/manage surface exists at `/saved` → "Searches" tab
(`web/src/app/saved/page.tsx`): run/replay via `searchHref`, per-search
alert toggle (`PATCH /users/me/saved-searches/:id`), delete, "N new" badges
from real `saved_search_match` notification events, sync-error/stale
disclosure, designed empty state. **Honest gaps:** no rename — the contract
(`services/saved.ts SavedSearch`) has no name field; the query is the label.
No alert *frequency* — the contract exposes only `alertsEnabled` boolean.

## Constraint check

Wave-16 mechanics untouched: `useFacetParams`, the 250 ms debounced live
filters, dormant `?category=`, mid-typing price preservation, `useSortParam`,
and `suggestDismissed`/`activeSug` a11y state all unchanged. New work only
added a focus-gated query and rewrote the empty-term branch of the rows memo.

## Files changed

- `web/src/lib/hooks/search-queries.ts` — `searchKeys`,
  `AUTOCOMPLETE_STALE_MS`, `autocompleteQueryOptions`,
  `trendingSearchesQueryOptions`; `useTrendingSearches` refactored onto the
  shared options.
- `web/src/components/search/SearchClient.tsx` — shared autocomplete
  options; focus-gated trending prefetch; empty-query popular-set rows.
- `web/src/components/search/SearchRecovery.tsx` — live trending chips with
  fixture fallback + self-omit.
- `web/src/components/layout/useSuggestionOptions.ts` — **outside ownership
  list, flagged**: minimal query-key change only (dropped its private
  `['search-suggest','autocomplete',…]` key + 30 s staleTime for the shared
  `autocompleteQueryOptions`). Required so both fields share one cache entry;
  no behaviour change beyond cross-surface dedupe.

## Integration notes for orchestrator

- If a `searchKeys`/`@/lib/hooks/search-queries` conflict arises with
  another task, the factory is additive — merge, don't replace.
- If a future contract adds saved-search `name` or alert frequency, the
  /saved tab and `useSavedSearches` are the surfaces to extend.
