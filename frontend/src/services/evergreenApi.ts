import { fetchJson } from '../lib/apiClient';
import { ENABLE_RUNTIME_MOCKS } from '../constants/runtimeFlags';

/**
 * GET /feed/evergreen — the home's evergreen entry blocks: whole-catalogue
 * brand and department aggregates (the mobile parity of the web home's
 * "Popular categories" / "Popular brands" bands). The endpoint is the
 * honest version of a feed-sample tally — real counts, real covers, real
 * destinations.
 *
 * Coverage semantics are fail-closed and stated: `coverage: 'sampled'`
 * means a leg hit its scan bound — the counts describe the scan window,
 * not the exhaustive catalogue. An empty block means no active rows — the
 * rail drops it; an entry never links to a dead end.
 *
 * Fixture-design mode never fetches (there is no backend to consult, and
 * a dead request would be dishonest); a failed read returns null so the
 * rail stays absent rather than fabricating aggregates.
 */
export interface EvergreenBrand {
  name: string;
  count: number;
  cover: string | null;
  /** Settled-sale count — present only when the endpoint ranked the brands
   *  by demand (brandMetric 'sales'). The tile's "N sold" reads this; the
   *  supply-side fallback ('listings') carries no sales figure. */
  sales?: number;
}

export interface EvergreenCategory {
  /** Canonical taxonomy node id — the destination's facet value. */
  id: string;
  name: string;
  count: number;
  cover: string | null;
}

export interface EvergreenPayload {
  ok: true;
  coverage: 'full' | 'sampled';
  scanned: number;
  /** Which claim the brand chips make — 'sales' (settled orders, Vinted's
   *  "best selling" grammar) or 'listings' (supply-side fallback when the
   *  sales pool is too thin). */
  brandMetric: 'sales' | 'listings';
  brands: EvergreenBrand[];
  categories: EvergreenCategory[];
}

export async function fetchEvergreen(): Promise<EvergreenPayload | null> {
  if (ENABLE_RUNTIME_MOCKS) return null;
  try {
    const payload = await fetchJson<EvergreenPayload>('/feed/evergreen');
    if (!payload?.ok) return null;
    return payload;
  } catch {
    // A failed aggregate read never blocks the home — the rail is absent,
    // honestly, rather than fabricated from the feed sample.
    return null;
  }
}
