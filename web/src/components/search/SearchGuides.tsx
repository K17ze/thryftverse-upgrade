'use client';

/**
 * SearchGuides — Pinterest SearchGuide grammar for the post-submit view:
 * a horizontally scrollable rail of query-APPENDING refinement chips
 * directly under the search field, at the start of the screen. Tapping a
 * guide appends its qualifier to the submitted query — "jacket" offers
 * "jacket denim", "jacket leather" — refining the query in place, never
 * replacing it and never navigating to another surface.
 *
 * Three neighbours it must not be confused with:
 * - ActiveFilterChips remove constraints from the current view; a guide
 *   adds vocabulary to the query. Guides carry no × and never touch the
 *   facet set.
 * - The trailing "Related searches" row proposes standalone queries at
 *   the end of the results; guides refine the query already submitted,
 *   at the head of the screen (Pinterest: guides under the field, scroll
 *   horizontally, never truncate the text to fit).
 * - Trending/recent shortcuts start a search from nothing; guides only
 *   exist once a search has been submitted.
 *
 * Derivation is truthful: qualifiers are the brand, size and category
 * values actually present in the current result set, ranked by how many
 * results carry each value (busiest first). A value the query already
 * names is never offered again, and nothing outside the result set is
 * suggested — the rail renders nothing when there is no result set to
 * derive from.
 */

import { useMemo } from 'react';
import { OutlineChip } from './OutlineChip';
import type { Listing } from '@/lib/contracts/domain';
import { categoryLabel } from './categoryDirectoryStore';
import { normalizeTerm } from './searchMatch';

/**
 * Appended-query guides for a submitted search — `"<query> <qualifier>"`
 * for each qualifier vocabulary the result set carries, busiest first.
 * Same noise floor as relatedSearches: values under two characters
 * (normalized) are dropped, and anything the query already covers —
 * whole value or inside it — never comes back as a guide.
 */
export function deriveSearchGuides(
  query: string,
  listings: Listing[],
  limit = 8,
): string[] {
  const q = query.trim();
  if (!q || listings.length === 0) return [];
  const queryNorm = normalizeTerm(q);
  const queryCollapsed = queryNorm.replace(/\s+/g, '');

  const counts = new Map<string, { label: string; count: number }>();
  const add = (raw: string | null | undefined) => {
    const value = raw?.trim();
    if (!value) return;
    const norm = normalizeTerm(value);
    if (norm.length < 2) return;
    if (norm === queryNorm || norm.replace(/\s+/g, '') === queryCollapsed) {
      return;
    }
    if (queryNorm.includes(norm)) return;
    const existing = counts.get(norm);
    if (existing) existing.count += 1;
    else counts.set(norm, { label: value, count: 1 });
  };
  for (const l of listings) {
    add(l.brand);
    add(l.size);
    add(categoryLabel(l.category));
  }

  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map((x) => `${q} ${x.label}`);
}

interface SearchGuidesProps {
  query: string;
  /** The current result set — the only source the rail may suggest from. */
  listings: Listing[];
  /** Receives the full appended query — the host submits it through the
   *  same runSearch path as every other query submission. */
  onSelect: (appendedQuery: string) => void;
}

export function SearchGuides({ query, listings, onSelect }: SearchGuidesProps) {
  const guides = useMemo(
    () => deriveSearchGuides(query, listings),
    [query, listings],
  );
  if (guides.length === 0) return null;
  return (
    <nav
      aria-label="Search guides — selecting one appends it to your search"
      className="no-scrollbar flex gap-1.5 overflow-x-auto px-4 pb-1 pt-3 sm:px-6"
    >
      {guides.map((term) => (
        <OutlineChip
          key={term.toLowerCase()}
          onClick={() => onSelect(term)}
          className="whitespace-nowrap"
        >
          {term}
        </OutlineChip>
      ))}
    </nav>
  );
}
