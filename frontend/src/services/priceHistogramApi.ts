import { z } from 'zod';
import { fetchJson } from '../lib/apiClient';
import { appendListingFacetSelections } from './listingFacetParams';

/**
 * Price-histogram facet — GET /search/price-histogram (backend
 * searchExtended.ts). The range facet's distribution read: integer-pence
 * buckets over the filtered set's real MIN/MAX price, at most 30 of them.
 *
 * Facet-scope rule (the web's, mirrored exactly): the request carries the
 * current facet state MINUS the price bounds — the histogram IS the domain,
 * so it always describes the set under the non-price facets and never
 * collapses while a bound is applied. An empty set or a degenerate
 * (min == max) domain returns `{ buckets: [] }` — the honest "no
 * distribution" signal; consumers render the plain controls, never an empty
 * chart frame. A malformed payload fails the schema here and the calling
 * hook degrades it to "no distribution" — the read is progressive
 * enhancement, so failure must not become an error surface the filter
 * section doesn't own.
 */

const bucketSchema = z.object({
  startPence: z.number().int().nonnegative(),
  endPence: z.number().int().nonnegative(),
  count: z.number().int().nonnegative(),
});

const histogramSchema = z.object({
  ok: z.literal(true),
  minPence: z.number().int().nonnegative().nullable(),
  maxPence: z.number().int().nonnegative().nullable(),
  bucketWidthPence: z.number().int().positive().nullable(),
  buckets: z.array(bucketSchema),
  /** Present when the trgm/substring leg served the distribution. */
  fallback: z.literal(true).optional(),
});

export type PriceHistogramBucket = z.infer<typeof bucketSchema>;
export type PriceHistogram = z.infer<typeof histogramSchema>;

/** The non-price facet state the histogram request rides. Deliberately has
 *  no priceMin/priceMax — see the facet-scope rule above. */
export interface PriceHistogramRequest {
  query?: string;
  category?: string;
  subcategory?: string;
  brands?: readonly string[];
  sizes?: readonly string[];
  condition?: string;
  acceptsOffers?: boolean;
  minSellerRating?: number;
}

export async function fetchPriceHistogram(
  request: PriceHistogramRequest,
  signal?: AbortSignal,
): Promise<PriceHistogram> {
  const params = new URLSearchParams();
  const { query, category, subcategory, condition, acceptsOffers, minSellerRating } = request;
  if (query?.trim()) params.set('q', query.trim());
  if (category) params.set('category', category);
  if (subcategory) params.set('subcategory', subcategory);
  if (condition) params.set('condition', condition);
  if (acceptsOffers) params.set('acceptsOffers', '1');
  if (minSellerRating !== undefined) params.set('minSellerRating', String(minSellerRating));
  appendListingFacetSelections(params, request);
  const payload = await fetchJson<unknown>(`/search/price-histogram?${params}`, undefined, { signal });
  return histogramSchema.parse(payload);
}