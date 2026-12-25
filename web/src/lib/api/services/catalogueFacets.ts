import { z } from 'zod';
import { fetchJson } from '../http';
import { encodeFacetCsv } from '../encodedFacetCsv';

const optionSchema = z.object({ value: z.string().min(1), label: z.string().min(1), count: z.number().int().nonnegative() });
const groupSchema = z.object({ options: z.array(optionSchema), matchLeg: z.enum(['primary', 'fallback', 'browse']), truncated: z.boolean() });
const resultSchema = z.object({
  ok: z.literal(true), scope: z.literal('filtered_catalogue'), countMeaning: z.literal('all_other_supported_filters'),
  // All server-backed groups. Migration 418 added colours/materials;
  // the category wave added the alias-merged department group; conditions
  // has been emitted since the facet engine's first wave; the shipping
  // wave added the free-delivery boolean group (optional — a pre-deploy
  // payload simply lacks it and the sheet falls back to its held-set
  // count). The schema parses what the server states so no group is
  // silently dropped.
  groups: z.object({
    category: groupSchema,
    brands: groupSchema,
    sizes: groupSchema,
    conditions: groupSchema,
    colours: groupSchema,
    materials: groupSchema,
    /** Free-delivery facet — one 'free' option (seller-covered postage) with
     *  a whole-set self-relaxed count. Optional for rollout safety. */
    shipping: groupSchema.optional(),
  }),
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
  /** Declared colour/material (migration 418) — the counts must respect
   *  the same scope the result page filters, or they would describe a
   *  catalogue the buyer is not looking at. */
  colours?: string[];
  materials?: string[];
  priceMin?: number;
  priceMax?: number;
  includeSold: boolean;
  /** eBay "Accepts offers" (listings.accepts_offers, migration 378) —
   *  facet counts must respect the same scope the result page runs. */
  acceptsOffers?: boolean;
  /** Free-delivery refinement — facet counts must respect the same scope
   *  the result page runs (the shipping group self-relaxes its own clause). */
  freeDelivery?: boolean;
  /** eBay "Seller rating" floor — same scope discipline as acceptsOffers. */
  minSellerRating?: number;
}

export async function fetchCatalogueFacets(request: CatalogueFacetRequest, signal?: AbortSignal): Promise<CatalogueFacets> {
  const params = new URLSearchParams();
  const wire = { facetEncoding: 'uri', q: request.query, category: request.category, subcategory: request.subcategory,
    categories: encodeFacetCsv(request.categories), conditions: encodeFacetCsv(request.conditions), brands: encodeFacetCsv(request.brands), sizes: encodeFacetCsv(request.sizes),
    colours: encodeFacetCsv(request.colours), materials: encodeFacetCsv(request.materials),
    priceMin: request.priceMin, priceMax: request.priceMax, includeSold: request.includeSold ? 'true' : undefined,
    acceptsOffers: request.acceptsOffers ? 'true' : undefined,
    freeDelivery: request.freeDelivery ? 'true' : undefined,
    minSellerRating: request.minSellerRating };
  for (const [key, value] of Object.entries(wire)) if (value !== undefined && value !== '') params.set(key, String(value));
  const payload = await fetchJson<unknown>(`/search/facets?${params.toString()}`, undefined, { signal });
  return resultSchema.parse(payload);
}
