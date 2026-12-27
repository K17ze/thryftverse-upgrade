import { useCallback, useEffect, useRef, useState } from 'react';

import { useStore } from '../../store/useStore';
import { useAIPreferenceEnabled } from '../useAIPreferences';
import {
  fetchAutocomplete,
  fetchAutocompleteSuggestions,
  type AutocompleteSuggestion } from '../../services/searchAutocompleteApi';
import { fetchTrendingSearches } from '../../services/feedApi';
import {
  clearRecentSearches,
  loadRecentSearchStrings,
  subscribeRecentSearches } from '../../services/searchHistory';
import { dedupeTypeaheadSuggestions, dedupeTypeaheadTerms } from './typeaheadDedupe';

/**
 * Pinterest typeahead evidence (base.apk resources):
 *  - `layout/search_guide_*` + `search_typeahead_*` — the focused search
 *    surface is a suggestions layer, not the bare feed.
 *  - `dimen/search_autocomplete_recent_search_pill_height` = 44dp —
 *    recent queries render as bubbles.
 *  - `string/search_typeahead_no_suggestions`, `search_typeahead_*_footer`
 *    — the layer still owns quiet copy when it has nothing to show.
 *
 * Owns the data behind UnifiedDiscoveryScreen's search landing: the recents
 * bubble cloud, the backend trending list, and the suggestion rows shown
 * while the field is focused and no search is committed. Everything here is
 * real — recents come from the scoped AsyncStorage store, trending from the
 * backend query-frequency tracker (omitted when the serve is empty), and
 * suggestions are production-ranked: the backend `/search/autocomplete`
 * endpoint ranks catalogue, entity and recency matches for queries at the
 * live-search minimum, while the client-side catalogue covers the
 * sub-threshold character and serves as the endpoint's own fallback. The
 * `suggestionsAreLocal` flag keeps that fallback honest — the landing
 * labels on-device matches rather than passing them off as live ranking
 * (Design.md focused-search: "label that fallback honestly").
 */

/** Debounce between keystrokes and the suggestion refresh (the live search
 *  effect uses 180ms; the typeahead stays a touch snappier). */
const TYPEAHEAD_DEBOUNCE_MS = 120;
/** Design.md focused-search contract: "at most five production-ranked
 *  suggestions" follow the broad exact-query row. */
const SUGGESTION_LIMIT = 5;

export function useDiscoveryTypeahead(active: boolean, query: string) {
  const currentUserId = useStore((state) => state.currentUser?.id);
  const scope = currentUserId ?? 'guest';

  // The user's assisted-feature choice for search autocomplete (the
  // @thryftverse/ai_prefs store, owned by services/aiPreferences.ts). When it
  // is off — or the master switch is off — the ranked autocomplete rows are
  // suppressed below; recents and trending are not "autocomplete" and stay.
  // Fail-open to the default (on) until the store hydrates, so a user who has
  // never opened the AI-preferences screen sees no change.
  const autocompleteEnabled = useAIPreferenceEnabled('searchAutocomplete');

  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [trendingSearches, setTrendingSearches] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  // True when the rows on screen came from the on-device catalogue rather
  // than the backend ranking — either a sub-threshold query the endpoint
  // cannot serve, or the endpoint's own fallback after a failure.
  const [suggestionsAreLocal, setSuggestionsAreLocal] = useState(false);

  // ── Recents — re-read every time the landing opens and whenever the
  //  scoped store changes (a search submitted from another surface, a
  //  clear-all from Settings). `subscribeRecentSearches` is the canonical
  //  invalidation path — no focus-polling guesswork. ──
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const reload = () => {
      void loadRecentSearchStrings(currentUserId).then((terms) => {
        if (!cancelled) setRecentSearches(dedupeTypeaheadTerms(terms));
      });
    };
    reload();
    const unsubscribe = subscribeRecentSearches((changedScope) => {
      if (changedScope === scope) reload();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [active, currentUserId, scope]);

  // ── Trending — backend query-frequency truth, fetched once per open.
  //  An empty serve renders nothing (never an invented trend list). ──
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void fetchTrendingSearches(SUGGESTION_LIMIT).then((result) => {
      if (!cancelled) {
        setTrendingSearches(dedupeTypeaheadTerms(result.items.map((item) => item.query)));
      }
    });
    return () => { cancelled = true; };
  }, [active]);

  // ── Suggestions — while the field is focused and no search is committed,
  //  the landing shows ranked autocomplete rows so one keystroke still
  //  produces a path forward. Stale rows clear the moment the query moves
  //  (contract: "clear stale rows immediately when the query changes");
  //  the epoch drops out-of-order responses, and the endpoint's failure
  //  path is the client catalogue — never a dead list. ──
  const suggestionEpochRef = useRef(0);
  useEffect(() => {
    const epoch = ++suggestionEpochRef.current;
    const trimmed = query.trim();
    setSuggestions([]);
    setSuggestionsAreLocal(false);
    if (!active || !autocompleteEnabled || trimmed.length === 0) {
      setSuggestionsLoading(false);
      return;
    }
    setSuggestionsLoading(true);
    const timer = setTimeout(() => {
      // ≥2 chars: the production endpoint ranks suggestions and already
      // falls back to the client catalogue on failure (isDemo marks it).
      // 1 char: below the endpoint's minimum — the client catalogue is the
      // only honest source, so the rows are labelled local.
      const request = trimmed.length >= 2
        ? fetchAutocompleteSuggestions(trimmed, currentUserId, SUGGESTION_LIMIT)
            .then((result) => ({ rows: result.suggestions, isLocal: result.isDemo }))
        : fetchAutocomplete(trimmed, currentUserId)
            .then((result) => ({ rows: result.suggestions, isLocal: true }));
      void request
        .then(({ rows, isLocal }) => {
          if (epoch !== suggestionEpochRef.current) return;
          setSuggestions(dedupeTypeaheadSuggestions(rows).slice(0, SUGGESTION_LIMIT));
          setSuggestionsAreLocal(isLocal);
          setSuggestionsLoading(false);
        })
        .catch(() => {
          // Neither source should reject — the catalogue fallback is
          // synchronous-safe — but a thrown fetch must not leave the
          // pending line spinning forever.
          if (epoch !== suggestionEpochRef.current) return;
          setSuggestions([]);
          setSuggestionsAreLocal(true);
          setSuggestionsLoading(false);
        });
    }, TYPEAHEAD_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [active, query, currentUserId, autocompleteEnabled]);

  const clearRecent = useCallback(() => {
    // Observable result: the subscription above re-reads the list after the
    // scoped key is actually removed, so the cloud only empties when the
    // clear really happened.
    void clearRecentSearches(currentUserId);
  }, [currentUserId]);

  return {
    recentSearches,
    trendingSearches,
    suggestions,
    suggestionsLoading,
    suggestionsAreLocal,
    clearRecent };
}
