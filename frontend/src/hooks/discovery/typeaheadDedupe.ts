import type { AutocompleteSuggestion } from '../../services/searchAutocompleteApi';

function termIdentity(term: string): string {
  return term.trim().toLocaleLowerCase();
}

/** Keep the first display spelling and rank when old history or a backend repeats a term. */
export function dedupeTypeaheadTerms(terms: readonly string[]): string[] {
  const seen = new Set<string>();
  return terms.filter((term) => {
    const key = termIdentity(term);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Suggestions are ranked; for duplicate text keep the first ranked result. */
export function dedupeTypeaheadSuggestions(
  suggestions: readonly AutocompleteSuggestion[],
): AutocompleteSuggestion[] {
  const seen = new Set<string>();
  return suggestions.filter((suggestion) => {
    const termKey = termIdentity(suggestion.query);
    if (!termKey) return false;
    // Distinct authoritative taxonomy nodes can share a display name (for
    // example, Shoes under different departments). Preserve those routes;
    // collapse duplicate responses for the same node. Other suggestion
    // types have no route identity and dedupe by their visible term.
    const key = suggestion.type === 'category' && suggestion.categoryId
      ? `category:${suggestion.categoryId}`
      : `term:${termKey}`;
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
