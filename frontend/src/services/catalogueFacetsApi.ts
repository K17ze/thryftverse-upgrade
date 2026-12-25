import { z } from 'zod';
import { fetchJson } from '../lib/apiClient';
import { appendListingFacetSelections } from './listingFacetParams';

const groupSchema = z.object({
  options: z.array(z.object({
    value: z.string().min(1),
    label: z.string().min(1),
    count: z.number().int().nonnegative(),
  })),
  matchLeg: z.enum(['primary', 'fallback', 'browse']),
  truncated: z.boolean(),
});
const facetsSchema = z.object({
  ok: z.literal(true),
  scope: z.literal('filtered_catalogue'),
  countMeaning: z.literal('all_other_supported_filters'),
  // All six server-backed groups — migration 418 added colours/materials
  // and the category wave added the alias-merged department group; the
  // schema parses what the server states so no group is silently dropped.
  groups: z.object({
    category: groupSchema,
    brands: groupSchema,
    sizes: groupSchema,
    conditions: groupSchema,
    colours: groupSchema,
    materials: groupSchema,
  }),
});

export type CatalogueFacets = z.infer<typeof facetsSchema>;

export interface CatalogueFacetRequest {
  query?: string;
  category?: string;
  subcategory?: string;
  brands?: readonly string[];
  sizes?: readonly string[];
  /** Declared colour/material (migration 418) — the counts must respect the
   *  same scope the result surface filters, or they would describe a
   *  catalogue the buyer is not looking at. */
  colours?: readonly string[];
  materials?: readonly string[];
  condition?: string;
  priceMin?: number;
  priceMax?: number;
  acceptsOffers?: boolean;
  minSellerRating?: number;
}

export async function fetchCatalogueFacets(request: CatalogueFacetRequest, signal?: AbortSignal): Promise<CatalogueFacets> {
  const params = new URLSearchParams();
  const { query, category, subcategory, condition, priceMin, priceMax, acceptsOffers, minSellerRating } = request;
  if (query?.trim()) params.set('q', query.trim());
  if (category) params.set('category', category);
  if (subcategory) params.set('subcategory', subcategory);
  if (condition) params.set('condition', condition);
  if (priceMin !== undefined) params.set('priceMin', String(priceMin));
  if (priceMax !== undefined) params.set('priceMax', String(priceMax));
  if (acceptsOffers) params.set('acceptsOffers', '1');
  if (minSellerRating !== undefined) params.set('minSellerRating', String(minSellerRating));
  appendListingFacetSelections(params, request);
  const payload = await fetchJson<unknown>(`/search/facets?${params}`, undefined, { signal });
  return facetsSchema.parse(payload);
}
