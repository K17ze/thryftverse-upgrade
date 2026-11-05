import { useState, useRef, useEffect } from 'react';
import {
  fetchAutocompleteSuggestions,
  type AutocompleteSuggestion,
} from '../../services/searchAutocompleteApi';
import { Sentry } from '../../platform/monitoring';

// A failed suggestion fetch is reported once per session — the debounce
// would otherwise emit a monitoring event per keystroke on an outage.
let autocompleteFailureReported = false;
function reportAutocompleteFailure(err: unknown) {
  if (autocompleteFailureReported) return;
  autocompleteFailureReported = true;
  Sentry.captureException?.(
    err instanceof Error ? err : new Error('tag autocomplete fetch failed'),
  );
}

/**
 * Owns tag autocomplete state and the debounced fetch effect.
 * Takes the current tag input query and returns suggestions plus
 * visibility control for the autocomplete dropdown.
 */
export function useTagAutocomplete(query: string) {
  const [tagSuggestions, setTagSuggestions] = useState<AutocompleteSuggestion[]>([]);
  const [tagSuggestionsVisible, setTagSuggestionsVisible] = useState(false);
  const tagDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (tagDebounceRef.current) clearTimeout(tagDebounceRef.current);
    if (trimmed.length < 2) {
      setTagSuggestions([]);
      return;
    }
    // A new query cancels the previous in-flight read — a late resolve must
    // not overwrite fresher suggestions.
    let cancelled = false;
    tagDebounceRef.current = setTimeout(() => {
      fetchAutocompleteSuggestions(trimmed, undefined, 5)
        .then((res) => {
          if (cancelled) return;
          setTagSuggestions(res.suggestions.slice(0, 5));
        })
        // No unhandled rejection: suggestions degrade to empty and the
        // failure is reported once, not per keystroke.
        .catch((err) => {
          if (cancelled) return;
          setTagSuggestions([]);
          reportAutocompleteFailure(err);
        });
    }, 300);
    return () => {
      cancelled = true;
      if (tagDebounceRef.current) clearTimeout(tagDebounceRef.current);
    };
  }, [query]);

  return {
    tagSuggestions,
    tagSuggestionsVisible,
    setTagSuggestionsVisible,
    setTagSuggestions,
  };
}
