export interface SearchSuggestion {
  id: string;
  label: string;
  query: string;
  category: 'sustainable' | 'vintage' | 'designer' | 'furniture' | 'value';
}
export function parseSearchSuggestions(value: unknown): SearchSuggestion[];
