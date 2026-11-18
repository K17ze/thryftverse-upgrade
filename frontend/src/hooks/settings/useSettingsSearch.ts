import React from 'react';
import { useSettingsPreferences } from '../../context/SettingsPreferencesContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ROUTE_METADATA, type DestinationMeta } from './settingsRouteMetadata';

export interface UseSettingsSearchResult {
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  isSearching: boolean;
  searchResults: DestinationMeta[];
  showAdvancedDeveloper: boolean;
}

// Canonical section names (English, persisted in ROUTE_METADATA) → catalogue keys.
// The gate below must keep comparing the canonical English section; only display
// copy resolves through the catalogue.
const SECTION_KEY: Record<string, string> = {
  'Your account': 'yourAccount',
  'Buying & selling': 'buyingSelling',
  'Connected services': 'connectedServices',
  Experience: 'experience',
  'Help & legal': 'helpLegal',
  Notifications: 'notifications',
  Advanced: 'advanced',
};

/**
 * Inline settings search — the search field at the top of the settings list
 * filters destinations in-place against label, section and searchTerms
 * (fuzzy substring matching across all three fields). Labels and sections
 * resolve through settings.search.* so the query matches the language the
 * user actually sees; searchTerms stay English keywords (commandPalette
 * precedent — ids, keywords and routes are locale-independent).
 */
export function useSettingsSearch(): UseSettingsSearchResult {
  const { developerMode } = useSettingsPreferences();
  const { t, i18n } = useAppTranslation('settings');
  const [searchQuery, setSearchQuery] = React.useState('');

  const isSearching = searchQuery.trim().length > 0;
  const q = searchQuery.toLowerCase().trim();

  // ── Developer eligibility gate ──
  // The "Advanced" section is hidden from ordinary consumers.
  // It is revealed only when the user has enabled developer mode
  // (Settings → About → tap version 7 times). Per spec 18, developer mode
  // keeps only raw debugging tools — not consumer agent features, which now
  // live in the normal "Connected services" section above.
  const showAdvancedDeveloper = developerMode;

  const searchResults = React.useMemo(() => {
    if (!isSearching) return [];
    return ROUTE_METADATA
      .filter((d) => !(d.section === 'Advanced' && !showAdvancedDeveloper))
      .map((d) => {
        const sectionKey = SECTION_KEY[d.section];
        return {
          ...d,
          label: t(`search.routes.${d.key}.label`, { defaultValue: d.label }),
          section: sectionKey
            ? t(`search.sections.${sectionKey}`, { defaultValue: d.section })
            : d.section,
        };
      })
      .filter(
        (d) =>
          d.searchTerms.toLowerCase().includes(q) ||
          d.label.toLowerCase().includes(q) ||
          d.section.toLowerCase().includes(q),
      );
  }, [isSearching, q, showAdvancedDeveloper, t, i18n.language]);

  return {
    searchQuery,
    setSearchQuery,
    isSearching,
    searchResults,
    showAdvancedDeveloper,
  };
}
