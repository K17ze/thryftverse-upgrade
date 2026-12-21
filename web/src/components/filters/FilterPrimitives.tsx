'use client';

import React, { useId, useState } from 'react';
import { Chip } from '@/components/ui/Chip';
import { CheckMark, RadioMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import type { FacetOption } from '@/components/search/facetCounts';
import { ScopedSearchField } from '@/components/ui/ScopedSearchField';
import { facetOptionSearchSummary, matchingFacetOptions } from './facetOptionSearch';

export const FIELD =
  'h-11 w-full rounded-lg border border-border bg-input px-3.5 text-body text-input-text placeholder:text-text-muted focus:border-text-muted';

export const MAX_CHIP_OPTIONS = 8;

export function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-label text-text-muted">
      {children}
    </h3>
  );
}

/** Toggle one value in/out of a multi-select list (case-insensitive). */
export function toggleValue(list: string[], value: string): string[] {
  const v = value.toLowerCase();
  return list.some((x) => x.toLowerCase() === v)
    ? list.filter((x) => x.toLowerCase() !== v)
    : [...list, value];
}

/** Counted multi-select chips for a facet — the sheet counterpart of a rail checkbox group */
export function FacetChips({
  options,
  selected,
  onToggle,
  searchLabel,
  countsKnown = true,
  preserveValueCase = false,
}: {
  options: FacetOption[];
  selected: string[];
  onToggle: (o: FacetOption) => void;
  searchLabel?: 'brand' | 'size';
  countsKnown?: boolean;
  preserveValueCase?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [query, setQuery] = useState('');
  const [searchUsed, setSearchUsed] = useState(false);
  const statusId = useId();
  const searchable = !!searchLabel && (options.length > MAX_CHIP_OPTIONS || searchUsed);
  const searching = query.trim().length > 0;
  const matches = matchingFacetOptions(options, query);
  const visible = expanded || searching ? matches : matches.slice(0, MAX_CHIP_OPTIONS);
  const hidden = options.length - visible.length;
  const selectedCount = new Set(preserveValueCase ? selected : selected.map((value) => value.trim().toLowerCase())).size;

  return (
    <div className="mt-2.5">
      {searchable ? <ScopedSearchField value={query}
        aria-label={`Search ${searchLabel} options`} aria-describedby={searching ? statusId : undefined}
        placeholder={`Find a ${searchLabel}`} clearLabel={`Clear ${searchLabel} search`} className="mb-2.5"
        onFocus={() => setSearchUsed(true)} onChange={setQuery}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !query) return;
          event.preventDefault(); event.stopPropagation(); setQuery('');
        }}
      /> : null}
      {searchable ? <p id={statusId} role="status" aria-atomic="true" className={searching || selectedCount ? 'mb-2 text-caption text-text-secondary' : 'sr-only'}>
        {searching && searchLabel ? facetOptionSearchSummary(searchLabel, matches.length, selectedCount)
          : selectedCount ? `${selectedCount} selected` : ''}
      </p> : null}
      <div className="flex flex-wrap gap-1.5">
        {visible.map((o) => (
          <Chip
            key={o.value}
            selected={selected.some((s) => preserveValueCase ? s === o.value : s.trim().toLowerCase() === o.value)}
            onClick={() => onToggle(o)}
          >
            {o.swatch ? (
              <span
                aria-hidden
                className="h-3 w-3 rounded-full border border-border"
                style={{ backgroundColor: o.swatch }}
              />
            ) : null}
            {o.label}
            {/* Counter appended as "(12)" — eBay chip grammar: the
                numeral rides the label, never "12 selected". */}
            <span className="tnum opacity-60" aria-label={countsKnown && o.count !== null ? undefined : 'Count unavailable'}>({(countsKnown ? o.count : null) ?? '—'})</span>
          </Chip>
        ))}
      </div>
      {!searching && options.length > MAX_CHIP_OPTIONS ? (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          aria-expanded={expanded}
          className="pressable relative mt-2 flex h-8 items-center gap-1 rounded-md px-1 text-caption font-semibold text-text-secondary after:absolute after:-inset-y-1.5 after:content-[''] hover:text-text-primary"
        >
          {expanded ? 'Show less' : `Show ${hidden} more`}
          <Icon name={expanded ? 'chevronUp' : 'chevronDown'} size={14} />
        </button>
      ) : null}
    </div>
  );
}

/** Checkbox row grammar shared by Condition and the availability toggle */
export function CheckRow({
  label,
  checked,
  count,
  onToggle,
}: {
  label: string;
  checked: boolean;
  count?: number | null;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={onToggle}
      className="pressable flex h-11 w-full items-center gap-3 text-left"
    >
      <CheckMark checked={checked} />
      <span className="min-w-0 flex-1 text-body text-text-primary">
        {label}
      </span>
      {count !== undefined ? (
        <span className="tnum shrink-0 text-caption text-text-muted" aria-label={count === null ? 'Count unavailable' : undefined}>
          {count ?? '—'}
        </span>
      ) : null}
    </button>
  );
}

/** Single-select row grammar (the Seller-rating floors) — radio semantics:
 *  selecting a row replaces the floor, re-selecting clears it. The facet
 *  engine cannot tally floors, so no count column exists here. */
export function RadioRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={onToggle}
      className="pressable flex h-11 w-full items-center gap-3 text-left"
    >
      <RadioMark checked={checked} />
      <span className="min-w-0 flex-1 text-body text-text-primary">
        {label}
      </span>
    </button>
  );
}
