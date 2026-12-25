import { fetchJson } from '../http';
import { DATA_MODE } from '../client';

/**
 * GET /feed/evergreen — the home's evergreen entry blocks: whole-catalogue
 * brand and department aggregates (Vinted's "Most popular categories" /
 * "Best selling brands" grammar). The endpoint is the honest version of
 * what the home's client-side brand tally used to approximate from the
 * loaded feed page — real counts, real covers, real destinations.
 *
 * Coverage semantics are fail-closed and stated: `coverage: 'sampled'`
 * means a leg hit its scan bound — the counts describe the scan window,
 * not the exhaustive catalogue, and the client must not present them as
 * such. An empty block means no active rows — the module drops it; an
 * entry never links to a dead end.
 */
export interface EvergreenBrand {
  name: string;
  count: number;
  cover: string | null;
  /** Settled-sale count — present only when the endpoint ranked the brands
   *  by demand (brandMetric 'sales'). The chip's "N sold" reads this; the
   *  supply-side fallback ('listings') carries no sales figure and says so. */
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
   *  sales pool is too thin). The chip label reads this so it never
   *  overstates what the number is. */
  brandMetric: 'sales' | 'listings';
  brands: EvergreenBrand[];
  categories: EvergreenCategory[];
}

export async function fetchEvergreen(signal?: AbortSignal): Promise<EvergreenPayload | null> {
  if (DATA_MODE !== 'live') return null;
  try {
    const payload = await fetchJson<EvergreenPayload>('/feed/evergreen', undefined, { signal });
    if (!payload?.ok) return null;
    return payload;
  } catch {
    // A failed aggregate read never blocks the home — the band is absent,
    // honestly, rather than fabricated from the feed sample.
    return null;
  }
}
