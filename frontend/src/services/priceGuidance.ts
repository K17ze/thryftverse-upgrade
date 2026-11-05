import { useEffect, useRef, useState } from 'react';

import { fetchWithAuth, isRecord } from '../lib/apiClient';
import type { SoldCompsResult } from '../hooks/useSoldComps';

/**
 * Server price guidance — `GET /listings/price-guidance` (GAP shared
 * contract, BE3's endpoint). eBay grammar: "Market data — similar sold,
 * last 90 days" rendered beside the price input as a band the seller can
 * price into.
 *
 * Feature-flag-safe by construction: when the endpoint is not deployed
 * (404 or any non-2xx), or the payload fails shape validation, the client
 * reports `null` and the caller keeps the existing sold-comps path
 * untouched. Guidance never replaces a valid request with a synthetic one.
 */
export interface PriceGuidanceQuery {
  /** Taxonomy root id (the listings.category contract). */
  category?: string;
  /** Taxonomy leaf id (the listings.subcategory contract). */
  subcategory?: string;
  brand?: string;
  condition?: string;
}

export interface PriceGuidance {
  median: number | null;
  min: number | null;
  max: number | null;
  sampleSize: number;
  currency: string;
  windowDays: number;
  /** 'orders' = recent sales; 'listings' = similar active listings. */
  basis: 'orders' | 'listings';
  /** 'live' = freshly computed; 'stale' = cached beyond the freshness SLA. */
  freshness: 'live' | 'stale';
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Defensive payload read — a malformed response degrades to null, never
 *  to a partially-trusted band. */
export function parsePriceGuidancePayload(payload: unknown): PriceGuidance | null {
  if (!isRecord(payload)) return null;
  const median = isFiniteNumber(payload.median) ? payload.median : null;
  const min = isFiniteNumber(payload.min) ? payload.min : null;
  const max = isFiniteNumber(payload.max) ? payload.max : null;
  const sampleSize = isFiniteNumber(payload.sampleSize) ? Math.max(0, Math.floor(payload.sampleSize)) : 0;
  const currency = typeof payload.currency === 'string' && payload.currency.length > 0 ? payload.currency : 'GBP';
  const windowDays = isFiniteNumber(payload.windowDays) ? payload.windowDays : 90;
  const basis = payload.basis === 'listings' ? 'listings' : 'orders';
  const freshness = payload.freshness === 'stale' ? 'stale' : 'live';
  return { median, min, max, sampleSize, currency, windowDays, basis, freshness };
}

function guidancePath(query: PriceGuidanceQuery): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (trimmed) params.set(key, trimmed);
  }
  const qs = params.toString();
  return `/listings/price-guidance${qs ? `?${qs}` : ''}`;
}

/**
 * Fetch server price guidance. Returns null on any non-2xx (incl. the
 * pre-BE3 404) and on network failure — callers merge over the existing
 * client-side comps without a try/catch of their own.
 */
export async function fetchPriceGuidance(query: PriceGuidanceQuery): Promise<PriceGuidance | null> {
  try {
    const response = await fetchWithAuth(guidancePath(query), { method: 'GET' }, { maxRetries: 1 });
    if (!response.ok) return null;
    const payload = await response.json().catch(() => null);
    return parsePriceGuidancePayload(payload);
  } catch {
    return null;
  }
}

/** Stable serialization for effect deps — key order fixed, blanks dropped. */
export function priceGuidanceQueryKey(query: PriceGuidanceQuery): string {
  const entries = (['category', 'subcategory', 'brand', 'condition'] as const)
    .map((k) => [k, (query[k] ?? '').trim()] as const)
    .filter(([, v]) => v.length > 0);
  return entries.map(([k, v]) => `${k}=${v}`).join('&');
}

export interface PriceGuidanceState {
  /** Parsed guidance, or null while loading / when the endpoint is absent. */
  guidance: PriceGuidance | null;
  /** True once the first response (or failure) resolved. */
  settled: boolean;
}

/**
 * Fetch price guidance once per distinct query. Only fires when at least
 * one meaningful filter exists — an unscoped "everything" band would read
 * as guidance while saying nothing.
 */
export function usePriceGuidance(query: PriceGuidanceQuery): PriceGuidanceState {
  const [state, setState] = useState<PriceGuidanceState>({ guidance: null, settled: false });
  const key = priceGuidanceQueryKey(query);
  // The params object identity changes per render; the key is the real dep.
  const keyRef = useRef(key);
  keyRef.current = key;

  useEffect(() => {
    if (!key) {
      setState({ guidance: null, settled: true });
      return;
    }
    let cancelled = false;
    setState((prev) => (prev.settled ? { guidance: null, settled: false } : prev));
    void fetchPriceGuidance(query).then((guidance) => {
      if (!cancelled) setState({ guidance, settled: true });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return state;
}

/* ── Merge over client comps ─────────────────────────────────────────── */

export interface MergedPriceGuidance {
  /** Effective band for display + tap-to-set. Server wins per-field when
   *  it returned a real sample; otherwise the client comps pass through. */
  minPrice: number | null;
  maxPrice: number | null;
  medianPrice: number | null;
  sampleSize: number;
  /** True when a band exists to render (either source). */
  hasBand: boolean;
  /** Where the displayed band came from. 'server' only when the endpoint
   *  returned at least one priced sample — a 404/empty guidance response
   *  leaves the comps path as the source of truth (brief §1). */
  source: 'server' | 'comps' | 'none';
  basis: 'orders' | 'listings' | null;
  /** Server declared the data stale — the UI keeps the band but flags it. */
  stale: boolean;
}

/**
 * Merge the optional server guidance over the client sold-comps result.
 * Server numbers beat client-derived ones field-by-field (median/min/max);
 * an absent or empty guidance payload never erases real comps.
 */
export function mergeGuidanceWithComps(
  comps: SoldCompsResult,
  guidance: PriceGuidance | null,
): MergedPriceGuidance {
  const serverUsable = guidance !== null && guidance.sampleSize > 0 &&
    (guidance.median != null || (guidance.min != null && guidance.max != null));

  if (!serverUsable) {
    const hasBand = comps.hasComps && comps.minPrice != null && comps.maxPrice != null;
    return {
      minPrice: comps.minPrice,
      maxPrice: comps.maxPrice,
      medianPrice: comps.medianPrice,
      sampleSize: comps.sampleSize,
      hasBand,
      source: hasBand ? 'comps' : 'none',
      basis: 'orders',
      stale: false,
    };
  }

  const min = guidance!.min ?? comps.minPrice;
  const max = guidance!.max ?? comps.maxPrice;
  const median = guidance!.median ?? comps.medianPrice;
  return {
    minPrice: min,
    maxPrice: max,
    medianPrice: median,
    sampleSize: guidance!.sampleSize,
    hasBand: min != null && max != null,
    source: 'server',
    basis: guidance!.basis,
    stale: guidance!.freshness === 'stale',
  };
}
