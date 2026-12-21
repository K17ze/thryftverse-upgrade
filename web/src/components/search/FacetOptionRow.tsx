'use client';

/**
 * FacetOptionRow — single facet row in RefinementRail. Checkbox grammar by
 * default (multi-select groups); `radio` switches to the single-select
 * grammar (the Seller-rating floors — selecting a rung replaces the floor).
 * Shows selected state, optional colour swatch, label, and result count in
 * tabular numerals; `showCount={false}` omits the numeral entirely for
 * groups the facet engine cannot honestly tally (rating floors).
 */

import { CheckMark, RadioMark } from '@/components/ui/CheckMark';
import type { FacetOption } from './facetCounts';

interface FacetOptionRowProps {
  option: FacetOption;
  selected: boolean;
  onToggle: () => void;
  countsKnown?: boolean;
  /** Single-select radio grammar instead of checkbox. */
  radio?: boolean;
  /** Render the count column — false for groups with no honest tally. */
  showCount?: boolean;
}

export function FacetOptionRow({ option, selected, onToggle, countsKnown = true, radio = false, showCount = true }: FacetOptionRowProps) {
  return (
    <li>
      <button
        type="button"
        role={radio ? 'radio' : 'checkbox'}
        aria-checked={selected}
        onClick={onToggle}
        className="pressable flex h-11 w-full items-center gap-2.5 text-left"
      >
        {radio ? (
          <RadioMark checked={selected} />
        ) : (
          <CheckMark checked={selected} />
        )}
        {option.swatch ? (
          <span
            aria-hidden
            className="h-3.5 w-3.5 shrink-0 rounded-full border border-border"
            style={{ backgroundColor: option.swatch }}
          />
        ) : null}
        <span
          className={`min-w-0 flex-1 truncate text-body ${
            selected ? 'font-medium text-text-primary' : 'text-text-secondary'
          }`}
        >
          {option.label}
        </span>
        {showCount ? (
          <span className="tnum shrink-0 text-caption text-text-muted" aria-label={countsKnown && option.count !== null ? undefined : 'Count unavailable'}>
            {(countsKnown ? option.count : null) ?? '—'}
          </span>
        ) : null}
      </button>
    </li>
  );
}
