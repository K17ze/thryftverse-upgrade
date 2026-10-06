'use client';

/**
 * TrendingShortcuts — the discovery query-shortcut block shared by the
 * /search landing and the Explore header. One labeled section: trending
 * queries as chips, then a quiet hairline and a single-line brand row at
 * text-link weight ("Popular brands — A · B · C"). Brands recede to a
 * scan-line so the section reads as one discovery unit, not two stacked
 * chip groups.
 */

import { Fragment } from 'react';
import { Chip } from '@/components/ui/Chip';
import { SectionHeader } from '@/components/ui/SectionHeader';
import type { TrendingTerm } from '@/lib/api/services/listings';

interface TrendingShortcutsProps {
  /** Plain strings (fixture dataset) or measured entries — when a term
   *  carries a real backend `frequency` the chip shows the demand count
   *  ("+8.8k searches", Depop's verified PRSA grammar). Counts absent
   *  from the payload stay omitted rather than rendered as zero. */
  terms: (string | TrendingTerm)[];
  brands: string[];
  onSelect: (term: string) => void;
  className?: string;
  /** Override for the header's gutter-bleed classes — page hosts need the
   *  -mx offset (default); a host that docks the block into a grid column
   *  collapses it at that breakpoint so the title stays on the column edge. */
  headerClassName?: string;
}

function formatFrequency(n: number): string {
  if (n < 1000) return `${n}`;
  const k = n / 1000;
  return `${k >= 10 ? Math.round(k) : k.toFixed(1).replace(/\.0$/, '')}k`;
}

export function TrendingShortcuts({
  terms,
  brands,
  onSelect,
  className = '',
  headerClassName,
}: TrendingShortcutsProps) {
  if (terms.length === 0 && brands.length === 0) return null;
  return (
    <section className={className}>
      {/* Hosts pad their own gutter (px-4/sm:px-6) — the negative margin
          lets SectionHeader's built-in padding land the title on it. */}
      <SectionHeader
        title="Trending"
        className={headerClassName ?? '-mx-4 sm:-mx-6'}
      />
      {terms.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {terms.map((entry) => {
            const term = typeof entry === 'string' ? entry : entry.query;
            const frequency =
              typeof entry === 'string' ? undefined : entry.frequency;
            return (
              <Chip key={term} icon="trending" onClick={() => onSelect(term)}>
                {term}
                {frequency !== undefined ? (
                  <span className="ml-1 text-text-muted">
                    +{formatFrequency(frequency)} searches
                  </span>
                ) : null}
              </Chip>
            );
          })}
        </div>
      ) : null}
      {brands.length > 0 ? (
        <div
          className={`flex items-center border-t border-border-subtle ${
            terms.length > 0 ? 'mt-3.5 pt-2' : 'mt-2'
          }`}
        >
          <span className="shrink-0 py-1.5 pr-2 text-body font-medium text-text-muted">
            Popular brands
          </span>
          {/* Scrollable single line — every brand stays reachable on
              narrow viewports instead of truncating. */}
          <div className="no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto">
            {brands.map((brand, i) => (
              <Fragment key={brand}>
                {i > 0 ? (
                  <span aria-hidden className="shrink-0 px-0.5 text-text-muted">
                    ·
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => onSelect(brand)}
                  className="pressable relative inline-flex h-9 shrink-0 items-center px-1.5 text-caption font-medium text-text-secondary after:absolute after:-inset-y-1 after:content-[''] hover:text-text-primary"
                >
                  {brand}
                </button>
              </Fragment>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
