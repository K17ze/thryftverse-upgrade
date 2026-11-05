import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import type { AuthenticatedUser } from '../lib/auth.js';
import {
  buildListingCompsQuery,
  buildOrderCompsQuery,
  chooseGuidanceBasis,
  hasAnyGuidanceFilter,
  parseAttributesParam,
  PRICE_GUIDANCE_CURRENCY,
  PRICE_GUIDANCE_MAX_PRICE_GBP,
  PRICE_GUIDANCE_MIN_ORDER_SAMPLES,
  PRICE_GUIDANCE_WINDOW_DAYS,
  resolveCompetitiveBand,
  resolveGuidanceFreshness,
  resolvePricePosition,
  summarizePriceSamples,
  type PriceGuidanceFilters,
} from '../lib/priceGuidance.js';

// ── Pre-listing price guidance ─────────────────────────────────────────
//
// GET /listings/price-guidance — "what should I price this at" for a
// listing that does not exist yet (BE3; GAP #8, R4#7). eBay grammar:
// market data over similar items sold in the last 90 days, a median with
// maximum buyer visibility, and a competitiveness band verdict on a
// proposed price. Full data policy lives in lib/priceGuidance.ts.
//
// Auth posture: the URL shape matches the public PDP-read allowlist in
// index.ts (/listings/[^/]+), so the global preHandler treats it as
// public and only optional-authenticates — this handler therefore enforces
// auth itself, exactly the /listings/:id/interact pattern: price guidance
// is a seller tool, not a browse surface (eBay gates it inside the
// authenticated listing flow too). It is a pure read on readDb, safe under
// the per-user rate limiter that never runs for public routes.
//
// Response is the flat GAP wire contract — the FE3 client reads
// {median,min,max,sampleSize,currency,windowDays,basis,freshness}
// directly off the body; `ok` rides along for envelope consistency.
// Empty markets answer sampleSize:0 with nulls — the honest "no
// guidance" signal (404-safe: a thin market is not a missing resource).

type ListingPricingRouteDependencies = {
  app: FastifyInstance;
  readDb: Pool;
  optionalAuthenticate: (
    request: {
      headers: Record<string, string | string[] | undefined>;
      authUser?: AuthenticatedUser;
    },
    requestPath: string,
  ) => Promise<void>;
};

// The GAP query contract ships every key possibly-empty
// (?category=&brand=…): empty strings mean "no filter", never a 400.
const emptyToAbsent = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
};

const querySchema = z.object({
  category: z.string().max(120).transform(emptyToAbsent).optional(),
  subcategory: z.string().max(120).transform(emptyToAbsent).optional(),
  brand: z.string().max(120).transform(emptyToAbsent).optional(),
  condition: z.string().max(120).transform(emptyToAbsent).optional(),
  /** JSON-encoded flat attribute map — e.g. {"boxIncluded":true}. */
  attributes: z.string().max(2000).transform(emptyToAbsent).optional(),
  /** Optional proposed price — earns the band verdict in the response. */
  price: z.string().max(20).transform(emptyToAbsent).optional(),
});

export const registerListingPricingRoutes = ({
  app,
  readDb,
  optionalAuthenticate,
}: ListingPricingRouteDependencies) => {
  app.get('/listings/price-guidance', async (request, reply) => {
    // The path is on the public-route allowlist, so the global preHandler
    // will not have required a token — enforce the seller-tool posture here.
    await optionalAuthenticate(request, '/listings/price-guidance');
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Authentication required' };
    }

    const query = querySchema.parse(request.query ?? {});

    let proposedPriceGbp: number | null = null;
    if (query.price !== undefined) {
      const parsed = Number(query.price);
      if (
        !Number.isFinite(parsed) ||
        parsed < 0 ||
        parsed > PRICE_GUIDANCE_MAX_PRICE_GBP
      ) {
        reply.code(400);
        return {
          ok: false,
          error: 'price must be a non-negative number within a sane bound',
        };
      }
      proposedPriceGbp = parsed;
    }

    const filters: PriceGuidanceFilters = {
      category: query.category ?? null,
      subcategory: query.subcategory ?? null,
      brand: query.brand ?? null,
      condition: query.condition ?? null,
      attributes: null,
    };
    if (query.attributes !== undefined) {
      const parsedAttributes = parseAttributesParam(query.attributes);
      if (!parsedAttributes.ok) {
        reply.code(400);
        return { ok: false, error: parsedAttributes.error };
      }
      filters.attributes = parsedAttributes.value;
    }

    // A totally unfiltered query would average £2 socks against £2000
    // watches — a fabricated signal, not guidance. Empty-but-honest beats
    // misleading; the FE renders "no guidance" either way.
    if (!hasAnyGuidanceFilter(filters)) {
      return {
        ok: true,
        median: null,
        min: null,
        max: null,
        sampleSize: 0,
        currency: PRICE_GUIDANCE_CURRENCY,
        windowDays: PRICE_GUIDANCE_WINDOW_DAYS,
        basis: 'orders' as const,
        freshness: 'stale' as const,
        competitiveBand: null,
        pricePosition: null,
        generatedAt: new Date().toISOString(),
      };
    }

    // Primary basis: real sale rows (orders ⋈ sold listings, 90d window).
    const orderQuery = buildOrderCompsQuery(filters);
    const orderResult = await readDb.query<{
      price_gbp: number | string;
      occurred_at: string | Date | null;
    }>(orderQuery.text, orderQuery.params);
    const orderSamples = orderResult.rows.map((row) => ({
      priceGbp: Number(row.price_gbp),
      occurredAt: row.occurred_at,
    }));

    // Thin order evidence (<3) → try the asking-price market before
    // settling: whichever basis has strictly more rows wins the numbers.
    let basis: 'orders' | 'listings' = 'orders';
    let samples = orderSamples;
    if (orderSamples.length < PRICE_GUIDANCE_MIN_ORDER_SAMPLES) {
      const listingQuery = buildListingCompsQuery(filters);
      const listingResult = await readDb.query<{
        price_gbp: number | string;
        occurred_at: string | Date | null;
      }>(listingQuery.text, listingQuery.params);
      const listingSamples = listingResult.rows.map((row) => ({
        priceGbp: Number(row.price_gbp),
        occurredAt: row.occurred_at,
      }));
      if (
        chooseGuidanceBasis(orderSamples.length, listingSamples.length) ===
        'listings'
      ) {
        basis = 'listings';
        samples = listingSamples;
      }
    }

    const summary = summarizePriceSamples(samples);
    const freshness = resolveGuidanceFreshness(summary.newestAt, new Date());

    return {
      ok: true,
      median: summary.median,
      min: summary.min,
      max: summary.max,
      sampleSize: summary.sampleSize,
      currency: PRICE_GUIDANCE_CURRENCY,
      windowDays: PRICE_GUIDANCE_WINDOW_DAYS,
      basis,
      freshness,
      // Band verdict only when the caller proposed a price AND the sample
      // can support a verdict — a 1–2-row band would be fabricated.
      competitiveBand:
        proposedPriceGbp !== null &&
        summary.sampleSize >= PRICE_GUIDANCE_MIN_ORDER_SAMPLES
          ? resolveCompetitiveBand(
              proposedPriceGbp,
              summary.min,
              summary.median,
              summary.max,
            )
          : null,
      // Positional fact vs the observed range — valid on any non-empty
      // sample (null when nothing was observed at all).
      pricePosition:
        proposedPriceGbp !== null && summary.sampleSize > 0
          ? resolvePricePosition(proposedPriceGbp, summary.min, summary.max)
          : null,
      generatedAt: new Date().toISOString(),
    };
  });
};
