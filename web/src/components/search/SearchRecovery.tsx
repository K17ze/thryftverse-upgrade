'use client';

/**
 * SearchRecovery — the zero-result surface. Recovery, not a dead end:
 * popular searches derived from the fixture catalogue, category
 * suggestions from the real taxonomy (busiest departments, editorial
 * covers, live counts), and a clear-filters escape when facets are
 * active. Flat canvas — caption copy and chips carry it, no icon theatre.
 */

import Link from 'next/link';
import { CategoryTile } from './CategoryTile';
import { OutlineChip } from './OutlineChip';
import { POPULAR_SEARCHES } from './taxonomy';
import { useCategoryDirectory } from './useCategoryDirectory';
import { useTrendingSearches } from '@/lib/hooks/search-queries';
import { DATA_MODE } from '@/lib/api/client';

interface SearchRecoveryProps {
  query: string;
  /** Canonical near-miss correction that also came back empty — surfaced
   *  as the leading recovery offer rather than buried (Google grammar). */
  suggestion?: string | null;
  hasActiveFilters: boolean;
  onSelect: (term: string) => void;
}

export function SearchRecovery({
  query,
  suggestion,
  hasActiveFilters,
  onSelect,
}: SearchRecoveryProps) {
  const { categories } = useCategoryDirectory();
  // Live recovery rides the real query-frequency tracker; fixture falls
  // back to the authored set. A tracker with no data emits no chips —
  // popular terms are never fabricated.
  // Default limit keeps this on the landing's shared cache entry.
  const trending = useTrendingSearches();
  const popular =
    DATA_MODE === 'live'
      ? trending.terms.filter((t) => t.toLowerCase() !== query.toLowerCase())
      : POPULAR_SEARCHES;
  // Busiest departments with stock — every tile resolves to real items.
  const suggestions = [...categories]
    .sort((a, b) => b.count - a.count)
    .filter((c) => c.count > 0)
    .slice(0, 3);

  return (
    <div className="px-4 pb-20 pt-14 sm:px-6 lg:pt-20">
      {/* h2 — the results toolbar already carries the page's h1
          ("query" + count); this is the recovery message under it. */}
      <h2 className="text-section-title font-semibold text-text-primary">
        No results for “{query}”
      </h2>
      <p className="mt-1.5 text-caption text-text-muted">
        {/* Applied facets filter server-side in live mode — a zero-hit
            set may be their doing, so name them as a suspect instead of
            conflating it with a pure miss. */}
        {hasActiveFilters
          ? 'Check the spelling — or the filters above may be hiding matches.'
          : 'Check the spelling, or try a popular search.'}
      </p>

      {suggestion ? (
        <p className="mt-3 text-body text-text-primary">
          Did you mean{' '}
          <button
            type="button"
            onClick={() => onSelect(suggestion)}
            className="pressable rounded-md font-semibold text-brand hover:underline hover:underline-offset-2"
          >
            {suggestion}
          </button>
          ?
        </p>
      ) : null}

      {popular.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-1.5">
          {popular.map((term) => (
            <OutlineChip key={term} onClick={() => onSelect(term)}>
              {term}
            </OutlineChip>
          ))}
        </div>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="mt-9">
          <h2 className="text-label text-text-muted">
            Shop by category
          </h2>
          <div
            className="mt-2.5 grid max-w-column grid-cols-3 gap-2"
            role="list"
            aria-label="Category suggestions"
          >
            {suggestions.map((cat) => (
              <CategoryTile
                key={cat.slug}
                slug={cat.slug}
                name={cat.name}
                image={cat.image}
                count={cat.count}
                className="aspect-landscape w-full"
                sizes="(max-width: 640px) 33vw, 220px"
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-8 flex items-center gap-5 text-caption font-semibold">
        <Link
          href="/explore"
          className="pressable rounded-md text-text-primary underline underline-offset-4 hover:text-text-secondary"
        >
          Browse all
        </Link>
        {hasActiveFilters ? (
          <Link
            href={`/search?q=${encodeURIComponent(query)}`}
            className="pressable rounded-md text-text-secondary underline underline-offset-4 hover:text-text-primary"
          >
            Clear filters
          </Link>
        ) : null}
      </div>
    </div>
  );
}
