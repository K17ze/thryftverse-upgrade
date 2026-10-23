import { z } from 'zod';
import { fetchJson } from '../http';
import { encodeFacetCsv } from '../encodedFacetCsv';

const optionSchema = z.object({ value: z.string().min(1), label: z.string().min(1), count: z.number().int().nonnegative() });
const groupSchema = z.object({ options: z.array(optionSchema), matchLeg: z.enum(['primary', 'fallback', 'browse']), truncated: z.boolean() });
const resultSchema = z.object({
  ok: z.literal(true), scope: z.literal('filtered_catalogue'), countMeaning: z.literal('all_other_supported_filters'),
  groups: z.object({ brands: groupSchema, sizes: groupSchema }),
});
export type CatalogueFacets = z.infer<typeof resultSchema>;
export type CatalogueFacetGroup = CatalogueFacets['groups']['brands'];

export interface CatalogueFacetRequest {
  query?: string;
  category?: string;
  subcategory?: string;
  categories: string[];
  conditions: string[];
  brands: string[];
  sizes: string[];
  priceMin?: number;
  priceMax?: number;
  includeSold: boolean;
  /** eBay "Accepts offers" (listings.accepts_offers, migration 378) —
   *  facet counts must respect the same scope the result page runs. */
  acceptsOffers?: boolean;
}

export async function fetchCatalogueFacets(request: CatalogueFacetRequest, signal?: AbortSignal): Promise<CatalogueFacets> {
  const params = new URLSearchParams();
  const wire = { facetEncoding: 'uri', q: request.query, category: request.category, subcategory: request.subcategory,
    categories: encodeFacetCsv(request.categories), conditions: encodeFacetCsv(request.conditions), brands: encodeFacetCsv(request.brands), sizes: encodeFacetCsv(request.sizes),
    priceMin: request.priceMin, priceMax: request.priceMax, includeSold: request.includeSold ? 'true' : undefined,
    acceptsOffers: request.acceptsOffers ? 'true' : undefined };
  for (const [key, value] of Object.entries(wire)) if (value !== undefined && value !== '') params.set(key, String(value));
  const payload = await fetchJson<unknown>(`/search/facets?${params.toString()}`, undefined, { signal });
  return resultSchema.parse(payload);
}
