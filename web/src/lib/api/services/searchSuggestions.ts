import { fetchJson } from '../http';
import { parseSearchSuggestions } from '../../../../../packages/contracts/searchSuggestions.js';

export async function fetchSearchSuggestions(signal?: AbortSignal) {
  return parseSearchSuggestions(await fetchJson<unknown>('/search/conversational/suggestions', { signal }));
}
