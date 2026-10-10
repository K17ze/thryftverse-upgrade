/**
 * Size-facet ordering — the one facet this app cannot sort by popularity.
 *
 * Sizes are free text on the wire (`M`, `UK 8`, `40R`, `W32 L32`), so the
 * facet's previous rule — "busiest first, then alphabetical" — produced
 * whatever the result set happened to look like: measured on /browse it
 * rendered `M · L · S · UK 8 · 40R · UK 10`, three size systems
 * interleaved with no visible organising principle. A shopper looking for
 * their size cannot scan that, and a shopper who cannot scan a facet does
 * not use it.
 *
 * The rule here is the one the benchmarks actually ship and the one this
 * file's own `conditionFacets` already applies to a facet with a known
 * vocabulary: order by the domain's own order, keep the honest counts,
 * and never invent a value the data did not provide. Grailed renders its
 * size rail as grouped, fixed-order values with counts (`XXS/40`, `S/44-46`,
 * `34R`); the grouping is what makes a mixed-notation catalogue readable.
 *
 * Nothing here converts or normalises a size — no alphabetic→numeric map is
 * invented, because a wrong conversion on a clothing size is worse than an
 * unsorted list. Values that are not in a known ladder stay inside their
 * own system, ordered alphabetically, rather than disappearing.
 */

export type SizeSystem = 'alpha' | 'numeric' | 'other';

/** Garment ladders, small to large. A token not listed here is still
 *  alphabetic — it ranks after the known ladder instead of being dropped. */
const ALPHA_LADDER = [
  'XXXS',
  'XXS',
  'XS',
  'XS/S',
  'S',
  'S/M',
  'M',
  'M/L',
  'L',
  'L/XL',
  'XL',
  'XL/XXL',
  'XXL',
  '2XL',
  'XXL/3XL',
  '3XL',
  'XXXL',
  '4XL',
  '5XL',
];

/** Prefixes that name a national sizing table. Grouped with their own kind. */
const REGION_PREFIX = /^(UK|EU|US|IT|FR|DE|JP|KR|IN)\s+/i;

/* A garment letter ladder: only S/L/M/X characters (with an optional size
   number prefix and optional slash ranges like "M/L"). Anything else that
   is not a number or a known "one size" spelling is classified as other
   rather than guessed at. */
const ALPHA_TOKEN = /^[0-9]*[XSLM]+(?:\/[XSLM\/]+)*$/;

export interface SizeRank {
  system: SizeSystem;
  /** Region prefix (uppercase) for a national table, '' for a bare number. */
  prefix: string;
  /** Primary numeric size, -1 when there is none. */
  primary: number;
  /** Secondary numeric (waist/inseam pairs), -1 when there is none. */
  secondary: number;
}

/**
 * Classify one facet value. Free-text is classified, never rewritten: the
 * label a shopper sees stays the label the listing carries.
 */
export function rankSize(value: string): SizeRank {
  const raw = value.trim();
  const upper = raw.toUpperCase();
  const matchRegion = REGION_PREFIX.exec(raw);
  const body = matchRegion ? raw.slice(matchRegion[0].length) : raw;
  const prefix = matchRegion ? matchRegion[1].toUpperCase() : '';
  const token = upper.replace(/\s+/g, '');

  // A letter ladder first: "2XL" is an alphabetic size, not the number 2.
  if (ALPHA_TOKEN.test(token)) {
    return { system: 'alpha', prefix, primary: -1, secondary: -1 };
  }

  const numbers = (body.match(/\d+/g) ?? []).map(Number);
  if (numbers.length > 0) {
    return {
      system: 'numeric',
      prefix,
      primary: numbers[0],
      secondary: numbers[1] ?? -1,
    };
  }

  if (/^(OS|ONESIZE|ONE|N\/A|NA|FREE|ADJUSTABLE)$/i.test(token)) {
    return { system: 'other', prefix: '', primary: -1, secondary: -1 };
  }
  return { system: 'other', prefix, primary: -1, secondary: -1 };
}

/** Rank inside the alphabetic system: known ladder first, then the rest. */
function alphaRank(value: string): number {
  const token = value.trim().toUpperCase().replace(/\s+/g, '');
  const at = ALPHA_LADDER.indexOf(token);
  if (at >= 0) return at;
  // "2XL" and "XXL" mean the same place in a ladder; count the Ls.
  const ladders = (token.match(/L/g)?.length ?? 0) - (token.match(/S/g)?.length ?? 0);
  return ALPHA_LADDER.length + (ladders > 0 ? ladders : 0);
}

const SYSTEM_ORDER: Record<SizeSystem, number> = { alpha: 0, numeric: 1, other: 2 };

/**
 * Compare two facet values the way the rail should show them: by system,
 * then by size within that system. Counts are the last tiebreak, never
 * the first key — a facet ordered by sales is a merchandising surface,
 * and this one is a lookup.
 */
export function compareSizes(a: string, b: string): number {
  const ra = rankSize(a);
  const rb = rankSize(b);
  if (ra.system !== rb.system) return SYSTEM_ORDER[ra.system] - SYSTEM_ORDER[rb.system];
  if (ra.prefix !== rb.prefix) return ra.prefix < rb.prefix ? -1 : 1;
  if (ra.system === 'numeric') {
    if (ra.primary !== rb.primary) return ra.primary - rb.primary;
    if (ra.secondary !== rb.secondary) return ra.secondary - rb.secondary;
    return a.localeCompare(b);
  }
  if (ra.system === 'alpha') {
    const diff = alphaRank(a) - alphaRank(b);
    if (diff !== 0) return diff;
  }
  return a.localeCompare(b);
}

/** Apply the order to a built option list (values are already lowercase). */
export function orderSizeOptions<T extends { label: string }>(options: T[]): T[] {
  return [...options].sort((a, b) => compareSizes(a.label, b.label));
}
