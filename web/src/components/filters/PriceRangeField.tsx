'use client';

/**
 * PriceRangeField — the shared price-facet control behind both facet
 * surfaces (the desktop RefinementRail and the sub-lg FilterSheet): a
 * dual-thumb RangeSlider over the observed price spectrum, above the
 * paired min/max money inputs, kept in sync in both directions.
 *
 * Domain honesty: when the host supplies a `histogramScope` the field
 * fetches GET /search/price-histogram with the current facet state minus
 * the price bounds — the slider's domain is then the catalogue-wide
 * price spectrum of the filtered set (integer-pence buckets, ≤30), and
 * the bars draw behind the track inside the slider rail with the live
 * selection emphasised. The loaded result set arrives already
 * price-filtered, so when no histogram exists (no scope wired, a failed
 * or empty read) the domain falls back to the widest price span observed
 * while unfiltered — it holds steady while a bound is applied, the same
 * grammar eBay's price histogram keeps during refinement. A deep-linked
 * filter with no observed span falls back to the union of the loaded
 * span, the histogram domain and the applied bounds — the thumbs always
 * sit inside a truthful track. No histogram data → plain slider;
 * nothing is fabricated client-side.
 *
 * Commit grammar: the fields commit on Enter/blur (existing field
 * grammar); the slider commits once per gesture end — pointer release,
 * nav-key release, or blur — never per drag frame, so the URL write is
 * one replace, not history spam (useFacetParams already replaces on
 * price-only changes). A thumb dragged to a domain edge writes null:
 * at the spectrum's edge "unbounded" is the truthful state.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { RangeSlider } from '@/components/ui/RangeSlider';
import { formatPrice } from '@/lib/utils/format';
import type { Listing } from '@/lib/contracts/domain';
import { usePriceHistogram } from '@/lib/hooks/queries';
import { FIELD } from './FilterPrimitives';
import type { ListingFilters } from './filterTypes';

/** The rail's tighter h-10 field grammar (the sheet uses FIELD h-11). */
const RAIL_FIELD =
  'h-10 w-full rounded-lg border border-border bg-input pl-7 pr-2.5 text-body text-input-text placeholder:text-text-muted focus:border-text-muted';

interface PriceRangeFieldProps {
  /** The loaded result set — the fallback slider domain derives from
   *  its span when no histogram is wired. */
  listings: Listing[];
  filters: ListingFilters;
  onChange: (next: ListingFilters) => void;
  /** 'rail' = the desktop refinement column; 'sheet' = the mobile sheet. */
  variant: 'rail' | 'sheet';
  /**
   * The surface's server-side scope (search query, browse category/sub).
   * Presence enables the real price-histogram fetch — the request rides
   * this scope plus the facet state minus the price bounds. Absent →
   * the field fetches nothing and renders the plain slider.
   */
  histogramScope?: {
    query?: string;
    category?: string;
    subcategory?: string;
  };
}

interface Domain {
  min: number;
  max: number;
}

/** The price span of the loaded set, rounded outward to whole pounds. */
function spanOf(listings: Listing[]): Domain | null {
  let lo = Infinity;
  let hi = -Infinity;
  for (const l of listings) {
    if (!Number.isFinite(l.price)) continue;
    if (l.price < lo) lo = l.price;
    if (l.price > hi) hi = l.price;
  }
  if (!Number.isFinite(lo)) return null;
  return { min: Math.floor(lo), max: Math.ceil(hi) };
}

function parseBound(raw: string): number | null {
  const t = raw.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function PriceRangeField({
  listings,
  filters,
  onChange,
  variant,
  histogramScope,
}: PriceRangeFieldProps) {
  const [min, setMin] = useState(filters.priceMin?.toString() ?? '');
  const [max, setMax] = useState(filters.priceMax?.toString() ?? '');
  const minRef = useRef<HTMLInputElement>(null);
  const maxRef = useRef<HTMLInputElement>(null);

  // The histogram rides the server-side facet state minus the price
  // bounds — the bars always describe the full domain. No scope → no
  // fetch → plain slider.
  const { data: histogramData } = usePriceHistogram(
    histogramScope,
    filters,
    histogramScope !== undefined,
  );
  const histogram = useMemo(() => {
    if (
      !histogramData ||
      histogramData.buckets.length === 0 ||
      histogramData.minPence == null ||
      histogramData.maxPence == null
    ) {
      return null;
    }
    return {
      // The domain rounds outward to whole pounds — same outward rule
      // the observed span uses, so a bucket edge never lands outside
      // the track.
      domain: {
        min: Math.floor(histogramData.minPence / 100),
        max: Math.ceil(histogramData.maxPence / 100),
      },
      buckets: histogramData.buckets.map((b) => ({
        start: b.startPence / 100,
        end: b.endPence / 100,
        count: b.count,
      })),
    };
  }, [histogramData]);

  useEffect(() => {
    // External writes (chip removal, Back) must land — but a commit from
    // the sibling field firing while this input is focused would wipe
    // keystrokes mid-word. The focused field keeps its in-flight text;
    // blur commits it anyway.
    if (document.activeElement !== minRef.current) {
      setMin(filters.priceMin?.toString() ?? '');
    }
    if (document.activeElement !== maxRef.current) {
      setMax(filters.priceMax?.toString() ?? '');
    }
  }, [filters.priceMin, filters.priceMax]);

  const observed = useMemo(() => spanOf(listings), [listings]);
  const priceFiltered = filters.priceMin != null || filters.priceMax != null;

  // The widest unfiltered span stands while the result set is narrowed
  // by a bound — the slider can't derive a domain from a set the bound
  // already truncated. Ref (not state): it's only read while filtered,
  // and the filter write re-renders anyway.
  const lastUnfiltered = useRef<Domain | null>(null);
  useEffect(() => {
    if (!priceFiltered && observed) lastUnfiltered.current = observed;
  }, [priceFiltered, observed]);

  const domain = useMemo<Domain | null>(() => {
    if (!priceFiltered) {
      // The histogram domain is the catalogue-wide spectrum — strictly
      // more truthful than the loaded page's span when it's available.
      return histogram?.domain ?? observed;
    }
    // Union of every truthful source — the histogram domain, the last
    // unfiltered span, the loaded span, and the applied bounds (they
    // must sit inside the track or the thumbs pin at the edges).
    const lo = Math.min(
      histogram?.domain.min ?? Infinity,
      lastUnfiltered.current?.min ?? Infinity,
      observed?.min ?? Infinity,
      filters.priceMin ?? Infinity,
      filters.priceMax ?? Infinity,
    );
    const hi = Math.max(
      histogram?.domain.max ?? -Infinity,
      lastUnfiltered.current?.max ?? -Infinity,
      observed?.max ?? -Infinity,
      filters.priceMin ?? -Infinity,
      filters.priceMax ?? -Infinity,
    );
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo < 1) {
      return null;
    }
    return { min: lo, max: hi };
  }, [priceFiltered, observed, filters.priceMin, filters.priceMax, histogram]);

  // A bound typed-but-uncommitted still moves its thumb — the inputs and
  // the slider mirror each other live in both directions; only an
  // unparseable field falls back to the committed bound.
  const loVal = domain
    ? Math.min(
        Math.max(parseBound(min) ?? filters.priceMin ?? domain.min, domain.min),
        domain.max,
      )
    : 0;
  const hiVal = domain
    ? Math.min(
        Math.max(parseBound(max) ?? filters.priceMax ?? domain.max, loVal),
        domain.max,
      )
    : 0;

  const commitFields = () => {
    let nextMin = parseBound(min);
    let nextMax = parseBound(max);
    // An inverted pair sorts rather than dead-ending on zero matches —
    // the two bounds describe one range, not two filters.
    if (nextMin != null && nextMax != null && nextMin > nextMax) {
      [nextMin, nextMax] = [nextMax, nextMin];
    }
    // The fields normalise to the committed values even on a no-op
    // write — a retyped equivalent ("010") resolves to canonical form.
    setMin(nextMin?.toString() ?? '');
    setMax(nextMax?.toString() ?? '');
    if (nextMin === filters.priceMin && nextMax === filters.priceMax) return;
    onChange({ ...filters, priceMin: nextMin, priceMax: nextMax });
  };

  const commitSlider = (nLo: number, nHi: number) => {
    if (!domain) return;
    const nextMin = nLo > domain.min ? nLo : null;
    const nextMax = nHi < domain.max ? nHi : null;
    // A no-op commit still clears the fields — a thumb dragged to the
    // domain edge reads "unbounded", so the input empties rather than
    // holding the edge numeral against a null bound.
    setMin(nextMin?.toString() ?? '');
    setMax(nextMax?.toString() ?? '');
    if (nextMin === filters.priceMin && nextMax === filters.priceMax) return;
    onChange({ ...filters, priceMin: nextMin, priceMax: nextMax });
  };

  const fieldClass = variant === 'rail' ? RAIL_FIELD : `${FIELD} pl-7`;
  const glyphLeft = variant === 'rail' ? 'left-3' : 'left-3.5';

  return (
    <div className={variant === 'rail' ? 'pb-4 pt-1.5' : 'mt-2.5'}>
      {domain ? (
        <RangeSlider
          min={domain.min}
          max={domain.max}
          step={1}
          valueMin={loVal}
          valueMax={hiVal}
          minThumbLabel="Minimum price"
          maxThumbLabel="Maximum price"
          formatValue={formatPrice}
          histogram={histogram?.buckets}
          onChange={(nLo, nHi) => {
            setMin(String(nLo));
            setMax(String(nHi));
          }}
          onCommit={commitSlider}
          className="mb-3"
        />
      ) : null}
      <div className={`flex items-center ${variant === 'rail' ? 'gap-2' : 'gap-2.5'}`}>
        <div className="relative flex-1">
          <span
            className={`pointer-events-none absolute ${glyphLeft} top-1/2 -translate-y-1/2 text-body text-text-muted`}
            aria-hidden
          >
            £
          </span>
          <input
            ref={minRef}
            inputMode="decimal"
            value={min}
            onChange={(e) => setMin(e.target.value)}
            onBlur={commitFields}
            onKeyDown={(e) => e.key === 'Enter' && commitFields()}
            placeholder="Min"
            aria-label="Minimum price"
            className={fieldClass}
          />
        </div>
        <span className="text-text-muted" aria-hidden>
          –
        </span>
        <div className="relative flex-1">
          <span
            className={`pointer-events-none absolute ${glyphLeft} top-1/2 -translate-y-1/2 text-body text-text-muted`}
            aria-hidden
          >
            £
          </span>
          <input
            ref={maxRef}
            inputMode="decimal"
            value={max}
            onChange={(e) => setMax(e.target.value)}
            onBlur={commitFields}
            onKeyDown={(e) => e.key === 'Enter' && commitFields()}
            placeholder="Max"
            aria-label="Maximum price"
            className={fieldClass}
          />
        </div>
      </div>
    </div>
  );
}
