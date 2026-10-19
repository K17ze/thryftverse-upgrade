import { useCallback, useEffect, useRef, useState } from 'react';

import { useStore } from '../../store/useStore';
import {
  fetchAutocomplete,
  type AutocompleteSuggestion } from '../../services/searchAutocompleteApi';
import { fetchTrendingSearches } from '../../services/feedApi';
import {
  clearRecentSearches,
  loadRecentSearchStrings,
  subscribeRecentSearches } from '../../services/searchHistory';

/**
 * Pinterest typeahead evidence (base.apk resources):
 *  - `layout/search_guide_*` + `search_typeahead_*` — the focused search
 *    surface is a suggestions layer, not the bare feed.
 *  - `dimen/search_autocomplete_recent_search_pill_height` = 44dp —
 *    recent queries render as bubbles.
 *  - `string/typeahead_autocomplete_suggestions_single_tab_phone` = 8 —
 *    eight suggestions per phone viewport.
 *  - `string/search_typeahead_no_suggestions`, `search_typeahead_*_footer`
 *    — the layer still owns quiet copy when it has nothing to show.
 *
 * Owns the data behind UnifiedDiscoveryScreen's search landing: the recents
 * bubble cloud, the backend trending list, and the sub-threshold suggestion
 * rows shown while the typed query is still under the live-search minimum
 * (`isSearchingMode` starts at 2 characters). Everything here is real —
 * recents come from the scoped AsyncStorage store, trending from the backend
 * query-frequency tracker (omitted when the serve is empty), suggestions
 * from the shared autocomplete catalogue. Nothing is fabricated, so the
 * landing simply shows less when a source has nothing honest to say.
 */

/** Debounce between keystrokes and the suggestion refresh (the live search
 *  effect uses 180ms; the typeahead stays a touch snappier). */
const TYPEAHEAD_DEBOUNCE_MS = 120;
/** Pinterest ships 8 single-tab phone suggestions — same ceiling here. */
const SUGGESTION_LIMIT = 8;

export function useDiscoveryTypeahead(active: boolean, query: string) {
  const currentUserId = useStore((state) => state.currentUser?.id);
  const scope = currentUserId ?? 'guest';

  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [trendingSearches, setTrendingSearches] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<AutocompleteSuggestion[]>([]);

  // ── Recents — re-read every time the landing opens and whenever the
  //  scoped store changes (a search submitted from another surface, a
  //  clear-all from Settings). `subscribeRecentSearches` is the canonical
  //  invalidation path — no focus-polling guesswork. ──
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const reload = () => {
      void loadRecentSearchStrings(currentUserId).then((terms) => {
        if (!cancelled) setRecentSearches(terms);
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
        setTrendingSearches(result.items.map((item) => item.query));
      }
    });
    return () => { cancelled = true; };
  }, [active]);

  // ── Sub-threshold suggestions — while the typed query is below the
  //  live-search minimum the landing shows catalogue autocomplete rows so
  //  one keystroke still produces a path forward. At the live-search
  //  threshold the results grid owns the surface and this clears. ──
  const suggestionEpochRef = useRef(0);
  useEffect(() => {
    const epoch = ++suggestionEpochRef.current;
    const trimmed = query.trim();
    if (!active || trimmed.length === 0) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(() => {
      void fetchAutocomplete(trimmed, currentUserId).then((result) => {
        if (epoch === suggestionEpochRef.current) {
          setSuggestions(result.suggestions.slice(0, SUGGESTION_LIMIT));
        }
      });
    }, TYPEAHEAD_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [active, query, currentUserId]);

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
    clearRecent };
}
