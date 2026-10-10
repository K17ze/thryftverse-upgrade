'use client';

/**
 * Settings search — the Instagram/mobile grammar: a field at the top of
 * the settings index that swaps the sectioned hierarchy for a flat,
 * filtered list of real destinations. Every result activates something
 * true (route push, index sheet, or the theme toggle) — no dead rows.
 */

import { useMemo } from 'react';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';
import { SettingsRow } from './SettingsRow';
import { filterSettingsDestinations, type SettingsDestination } from './settingsDestinations';

interface SettingsSearchProps {
  query: string;
  onQueryChange: (q: string) => void;
  /** Fires for a picked destination — the view owns navigation, sheets
      and the theme toggle. */
  onActivate: (d: SettingsDestination) => void;
}

export function SettingsSearch({ query, onQueryChange, onActivate }: SettingsSearchProps) {
  const searching = query.trim().length > 0;
  const results = useMemo(() => filterSettingsDestinations(query), [query]);

  // Screen-reader mirror of the result state — the list itself isn't a
  // live region, so the count (and the no-match case) is announced here.
  const announcement = !searching
    ? ''
    : results.length === 0
      ? `No settings match “${query.trim()}”`
      : `${results.length} ${results.length === 1 ? 'setting matches' : 'settings match'}`;

  return (
    <>
      <div className="mb-6 px-4 sm:px-5" role="search">
        <ScopedSearchField
          value={query}
          onChange={onQueryChange}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && searching) {
              e.preventDefault();
              onQueryChange('');
            } else if (e.key === 'Enter' && results.length > 0) {
              // Flat-list grammar: Enter activates the top result.
              e.preventDefault();
              onActivate(results[0]);
            }
          }}
          placeholder="Search settings"
          aria-label="Search settings"
        />
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {searching ? (
        <div className="border-y border-border-subtle">
          {results.length === 0 ? (
            <p className="px-4 py-6 text-center text-body text-text-muted sm:px-5">
              No settings match &ldquo;{query.trim()}&rdquo;
            </p>
          ) : (
            <ul className="divide-y divide-border-subtle" aria-label="Settings search results">
              {results.map((d) => (
                <li key={d.id}>
                  <SettingsRow
                    icon={d.icon}
                    label={d.label}
                    subtitle={d.section}
                    onClick={() => onActivate(d)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </>
  );
}
