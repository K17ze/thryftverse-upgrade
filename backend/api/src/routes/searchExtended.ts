import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import type { Pool } from 'pg';
import { z } from 'zod';
import {
  getCachedOrRevalidate,
  setCachedSearchResult,
  getCachedPriceHistogram,
  setCachedPriceHistogram,
  recordSearchAnalytics,
  trackQueryFrequency,
  type SearchQueryParams,
  type CachedSearchResult,
  type PriceHistogramQueryParams,
  type CachedPriceHistogram,
} from '../lib/searchCache.js';
import {
  planPriceBuckets,
  bucketBounds,
} from '../lib/priceHistogram.js';
import type { RetrievalMeta, RetrievalFallbackReason } from '../lib/retrievalMeta.js';
import {
  loadListingMedia,
  listingImageUrls,
  type ListingMediaItem,
} from '../lib/media/listingMediaProjection.js';
import { reachRankMultiplierExpr } from '../lib/sellerReach.js';
import { buildListingPredicate, listingCsvValues, listingQueryMode, listingWireBoolean, TRGM_MIN_QUERY_LENGTH, type ListingFilterInput } from '../lib/listingPredicates.js';
import { computeCatalogueFacets } from '../lib/catalogueFacets.js';
import {
  blendPromotedIntoResultsWithServed,
  fetchPromotedListingsForQuery,
  recordPromotionImpressions,
  PROMOTED_DISCLOSURE,
  type PromotedListingPlacement,
} from '../lib/promotionServing.js';

type SearchExtendedRouteDependencies = {
  app: FastifyInstance;
  /** Primary pool — promoted-slot settlement and impression writes. */
  db: Pool;
  /** Read-replica pool (falls back to primary when no replica is configured). */
  readDb: Pool;
  redis: Redis;
};

const searchListingsQuerySchema = z.object({
  facetEncoding: z.literal('uri').optional(),
  q: z.string().trim().min(2).max(120),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  category: z.string().min(1).optional(),
  condition: z.string().min(1).optional(),
  size: z.string().min(1).optional(),
  /** Multi-value filters: comma-separated lists matching the Filter
   *  sheet's multi-select contract (brands[], sizes[], categories[],
   *  conditions[]). */
  categories: z.string().min(1).optional(),
  conditions: z.string().min(1).optional(),
  brands: z.string().min(1).optional(),
  sizes: z.string().min(1).optional(),
  priceMin: z.coerce.number().min(0).optional(),
  priceMax: z.coerce.number().min(0).optional(),
  /** The filter sheet's "Sold items" toggle — widens the status match
   *  beyond active rows. */
  includeSold: listingWireBoolean,
  sustainableOnly: listingWireBoolean,
  // eBay "Accepts offers" — listings.accepts_offers (migration 378).
  acceptsOffers: listingWireBoolean,
  sort: z.enum(['relevance', 'recent', 'price_asc', 'price_desc', 'most_liked', 'ending_soon']).default('relevance'),
  page: z.coerce.number().int().min(1).max(100).default(1),
});

/**
 * Compute search results from the database. Extracted as a helper
 * so it can be called both on cache miss and during background
 * revalidation. Exported for the search-eval harness (scripts/
 * run-search-eval.ts), which drives it over a fixture pool in
 * corpus-eval mode or a real pool under --live.
 */
export async function computeSearchResults(
  dbPool: Pool,
  q: string,
  limit: number,
  category: string | undefined,
  condition: string | undefined,
  size: string | undefined,
  brands: string[] | undefined,
  sizes: string[] | undefined,
  priceMin: number | undefined,
  priceMax: number | undefined,
  sort: string,
  page: number,
  searchPolicyVersion: string,
  sustainableOnly: boolean,
  categories: string[] | undefined = undefined,
  conditions: string[] | undefined = undefined,
  includeSold: boolean = false,
  acceptsOffers: boolean = false,
): Promise<Omit<CachedSearchResult, 'cachedAt' | 'fromCache' | 'stale'>> {
  const offset = (page - 1) * limit;

  const filterInput: ListingFilterInput = {
    q, category, categories, condition, conditions, size, brands, sizes,
    priceMin, priceMax, sustainableOnly, includeSold, acceptsOffers,
  };
  const primaryPredicate = await buildListingPredicate(dbPool, 'search', 'primary', filterInput);
  const filterIdx = primaryPredicate.args.length + 1;

  // Determine ORDER BY based on sort option
  const extraJoins: string[] = [];
  const extraSelects: string[] = [];
  if (sort === 'most_liked') {
    extraSelects.push('COALESCE(wl.like_count, 0) AS like_count');
    extraJoins.push(
      `LEFT JOIN (SELECT listing_id, COUNT(DISTINCT user_id) AS like_count FROM interactions WHERE action = 'wishlist' GROUP BY listing_id) wl ON wl.listing_id = l.id`,
    );
  }
  // The live-auction join is unconditional (see the FROM clauses): it
  // projects auctionEndsAt/bidCount/currentBidGbp on every row and is the
  // same join GET /listings uses, so the 'ending_soon' sort key IS the
  // timestamp the tile renders — never a historical auction's ends_at.

  let orderBy: string;
  switch (sort) {
    case 'recent':
      orderBy = 'l.created_at DESC, l.id DESC';
      break;
    case 'price_asc':
      orderBy = 'l.price_gbp ASC, l.id DESC';
      break;
    case 'price_desc':
      orderBy = 'l.price_gbp DESC, l.id DESC';
      break;
    case 'most_liked':
      orderBy = 'like_count DESC, l.created_at DESC, l.id DESC';
      break;
    case 'ending_soon':
      orderBy = 'live_a.ends_at ASC NULLS LAST, l.created_at DESC, l.id DESC';
      break;
    case 'relevance':
    default:
      // Postgres resolves bare output aliases in ORDER BY, but not inside
      // expressions — `rank_score::numeric` would look for a real column
      // named rank_score and 42703. Order on the rank expression directly.
      // Reach demotion: a 'limited' seller's listings keep 30% of their
      // ranked distribution (sellerReach.ts); 'suspended' rows are excluded
      // by the WHERE clause entirely.
      // f_unaccent on the query side matches the folded search_vector and
      // trigram expression indexes from migration 327 — "cafe" must reach
      // the "café" lexeme (R26). ASCII queries fold to themselves.
      orderBy = `ts_rank_cd(l.search_vector, websearch_to_tsquery('simple', f_unaccent($1))) * ${reachRankMultiplierExpr('u')} DESC, l.created_at DESC, l.id DESC`;
      break;
  }

  const result = await dbPool.query<{
    id: string;
    seller_id: string;
    title: string;
    description: string;
    price_gbp: string;
    image_url: string | null;
    created_at: string;
    rank_score: string;
    seller_username: string | null;
    brand: string | null;
    size: string | null;
    condition: string | null;
    category: string | null;
    shipping_method?: string | null;
    shipping_payer?: string | null;
    accepts_offers?: boolean | null;
    like_count?: string | number | null;
    ends_at?: string | null;
    auction_ends_at?: string | null;
    auction_bid_count?: number | null;
    auction_current_bid_gbp?: number | string | null;
  }>(
    `
      SELECT
        l.id,
        l.seller_id,
        l.title,
        l.description,
        l.price_gbp::text,
        l.image_url,
        l.created_at::text,
        ts_rank_cd(l.search_vector, websearch_to_tsquery('simple', f_unaccent($1)))::text AS rank_score,
        u.username AS seller_username,
        l.brand,
        l.size,
        l.condition,
        l.category,
        l.shipping_method,
        l.shipping_payer,
        l.accepts_offers,
        live_a.ends_at AS auction_ends_at,
        live_a.bid_count AS auction_bid_count,
        live_a.current_bid_gbp AS auction_current_bid_gbp${extraSelects.length ? `, ${extraSelects.join(', ')}` : ''}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
      ${extraJoins.join('\n      ')}
      WHERE ${primaryPredicate.conditions.join(' AND ')}
      ORDER BY ${orderBy}
      LIMIT $${filterIdx} OFFSET $${filterIdx + 1}
    `,
    [...primaryPredicate.args, limit, offset]
  );

  // Truthful match count — the same WHERE the page ran under, minus
  // ordering/pagination, so clients can report "N results" over the
  // catalogue rather than the fetched page length.
  const countResult = await dbPool.query<{ total: number }>(
    `
      SELECT COUNT(DISTINCT l.id)::int AS total
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${extraJoins.join('\n      ')}
      WHERE ${primaryPredicate.conditions.join(' AND ')}
    `,
    primaryPredicate.args
  );
  const total = countResult.rows[0]?.total ?? 0;

  // Pagination can yield an empty page while exact catalogue matches still
  // exist. Broaden retrieval only when the primary set itself is empty.
  // Retain an already-read page if rows disappeared before the count query.
  if (total > 0 || result.rows.length > 0) {
    const mediaByListing = await loadListingMedia(
      dbPool,
      result.rows.map((row) => row.id),
    );
    const retrievalMeta: RetrievalMeta = {
      method: 'lexical',
      embedderConfigured: false,
      searchEngineVersion: searchPolicyVersion,
    };
    return {
      ok: true,
      query: q,
      total,
      decision: {
        policyVersion: searchPolicyVersion,
        capabilityLevel: 'postgres_lexical',
        fallback: false,
      },
      retrievalMeta,
      items: result.rows.map((row) => ({
        id: row.id,
        sellerId: row.seller_id,
        title: row.title,
        description: row.description,
        priceGbp: Number(row.price_gbp),
        imageUrl: listingImageUrls(mediaByListing.get(row.id), row.image_url)[0] ?? row.image_url,
        images: listingImageUrls(mediaByListing.get(row.id), row.image_url),
        media: mediaByListing.get(row.id) ?? [],
        rank: Number(row.rank_score),
        createdAt: row.created_at,
        // Commerce facts are passed through as-is (including null). The
        // frontend renders only known facts and never fabricates a brand,
        // size, or condition (audit P0.4).
        brand: row.brand,
        size: row.size,
        condition: row.condition,
        category: row.category,
        // Live-auction market state + declared postage posture — same
        // projection as GET /listings; NULL legs stay absent, never 0.
        auctionEndsAt: row.auction_ends_at ?? null,
        bidCount: row.auction_bid_count ?? null,
        currentBidGbp:
          row.auction_current_bid_gbp == null
            ? null
            : Number(row.auction_current_bid_gbp),
        shippingMethod: row.shipping_method ?? null,
        shippingPayer: row.shipping_payer ?? null,
        openToOffers: row.accepts_offers ?? null,
        seller: row.seller_username
          ? {
              id: row.seller_id,
              username: row.seller_username,
              avatar: null,
              rating: null,
              reviewCount: null,
              location: null,
            }
          : null,
      })),
    };
  }

  // Fallback when full-text search returns nothing: substring matching
  // on the long-text columns + word-boundary matching on the categorical
  // columns (brand/category/size/condition — same legs as the primary
  // query), plus — for queries of 3+ characters — pg_trgm trigram
  // similarity on title/brand so typos ("nikee" → "Nike", "totem" →
  // "Toteme") still surface results. Exact match clauses stay: they are
  // strictly stronger than trigrams for genuine hits and cover the
  // columns trigrams don't (description, category, size, condition).
  const useTrgmFallback = q.trim().length >= TRGM_MIN_QUERY_LENGTH;
  const fallbackPredicate = await buildListingPredicate(dbPool, 'search', 'fallback', filterInput);

  // For relevance sort, rank trigram hits by their best title/brand
  // similarity — the ts_rank_cd expression is 0 for every row in this
  // query since none matched the tsvector. Non-relevance sorts keep the
  // caller's ordering unchanged.
  const fallbackOrderBy =
    sort === 'relevance' && useTrgmFallback
      ? `GREATEST(similarity(f_unaccent(l.title), f_unaccent($1)), similarity(f_unaccent(COALESCE(l.brand, '')), f_unaccent($1))) * ${reachRankMultiplierExpr('u')} DESC, l.created_at DESC, l.id DESC`
      : orderBy;

  const fallback = await dbPool.query<{
    id: string;
    seller_id: string;
    title: string;
    description: string;
    price_gbp: string;
    image_url: string | null;
    created_at: string;
    seller_username: string | null;
    brand: string | null;
    size: string | null;
    condition: string | null;
    category: string | null;
    shipping_method?: string | null;
    shipping_payer?: string | null;
    accepts_offers?: boolean | null;
    auction_ends_at?: string | null;
    auction_bid_count?: number | null;
    auction_current_bid_gbp?: number | string | null;
  }>(
    `
      SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp::text, l.image_url, l.created_at::text,
        u.username AS seller_username,
        l.brand, l.size, l.condition, l.category,
        l.shipping_method, l.shipping_payer, l.accepts_offers,
        live_a.ends_at AS auction_ends_at,
        live_a.bid_count AS auction_bid_count,
        live_a.current_bid_gbp AS auction_current_bid_gbp${extraSelects.length ? `, ${extraSelects.join(', ')}` : ''}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
      ${extraJoins.join('\n      ')}
      WHERE ${fallbackPredicate.conditions.join(' AND ')}
      ORDER BY ${fallbackOrderBy}
      LIMIT $${filterIdx} OFFSET $${filterIdx + 1}
    `,
    [...fallbackPredicate.args, limit, offset]
  );

  // Same honest count for the fallback path — its WHERE is the substring
  // (+trigram) predicate, so it is counted separately.
  const fallbackCountResult = await dbPool.query<{ total: number }>(
    `
      SELECT COUNT(DISTINCT l.id)::int AS total
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${extraJoins.join('\n      ')}
      WHERE ${fallbackPredicate.conditions.join(' AND ')}
    `,
    fallbackPredicate.args
  );
  const fallbackTotal = fallbackCountResult.rows[0]?.total ?? 0;

  const fallbackMediaByListing = await loadListingMedia(
    dbPool,
    fallback.rows.map((row) => row.id),
  );
  // Honest disclosure: 'fts_no_matches_trgm' only when the trigram
  // similarity clauses were actually part of the fallback query —
  // sub-3-character queries ran substring matching alone.
  const fallbackReason: RetrievalFallbackReason = useTrgmFallback
    ? 'fts_no_matches_trgm'
    : 'fts_no_matches_ilike_fallback';
  const retrievalMeta: RetrievalMeta = {
    method: 'lexical',
    fallbackReason,
    embedderConfigured: false,
    searchEngineVersion: searchPolicyVersion,
  };
  return {
    ok: true,
    query: q,
    fallback: true,
    total: fallbackTotal,
    decision: {
      policyVersion: searchPolicyVersion,
      capabilityLevel: 'postgres_lexical',
      fallback: true,
    },
    retrievalMeta,
    items: fallback.rows.map((row) => ({
      id: row.id,
      sellerId: row.seller_id,
      title: row.title,
      description: row.description,
      priceGbp: Number(row.price_gbp),
      imageUrl: listingImageUrls(fallbackMediaByListing.get(row.id), row.image_url)[0] ?? row.image_url,
      images: listingImageUrls(fallbackMediaByListing.get(row.id), row.image_url),
      media: fallbackMediaByListing.get(row.id) ?? [],
      rank: 0,
      createdAt: row.created_at,
      // Commerce facts passed through as-is (including null) so the
      // frontend renders only known facts (audit P0.4).
      brand: row.brand,
      size: row.size,
      condition: row.condition,
      category: row.category,
      // Same live-auction + postage projection as the primary leg.
      auctionEndsAt: row.auction_ends_at ?? null,
      bidCount: row.auction_bid_count ?? null,
      currentBidGbp:
        row.auction_current_bid_gbp == null
          ? null
          : Number(row.auction_current_bid_gbp),
      shippingMethod: row.shipping_method ?? null,
      shippingPayer: row.shipping_payer ?? null,
      openToOffers: row.accepts_offers ?? null,
      seller: row.seller_username
        ? {
            id: row.seller_id,
            username: row.seller_username,
            avatar: null,
            rating: null,
            reviewCount: null,
            location: null,
          }
        : null,
    })),
  };
}

// ── Price histogram facet (W29-B) ───────────────────────────────────────────
// The range slider's distribution read. Accepts the union of the
// /search/listings and /listings filter params (the two contracts the web
// price facet can ride) and mirrors their match semantics: a usable query
// (q ≥ 2 chars) is the FTS path with the same trgm/substring fallback leg;
// anything else is the browse ILIKE predicate — the same rule the web
// `data.listings` router applies. The bucket plan itself lives in
// lib/priceHistogram.ts: MIN/MAX of the filtered set drives the layout and
// the per-bucket COUNT runs with the planned integer-pence width bound, so
// the boundary math has one tested source of truth. An empty set or a
// degenerate (min == max) domain emits { buckets: [] } — the honest "no
// distribution" signal; clients render the plain slider.

const priceHistogramQuerySchema = z.object({
  facetEncoding: z.literal('uri').optional(),
  q: z.string().trim().min(1).max(120).optional(),
  category: z.string().min(1).optional(),
  categories: z.string().min(1).optional(),
  /** Browse-only scope (GET /listings honours it; /search/listings does
   *  not) — accepted so a subcategory-railed surface still narrows. */
  subcategory: z.string().min(1).optional(),
  brand: z.string().min(1).optional(),
  brands: z.string().min(1).optional(),
  size: z.string().min(1).optional(),
  sizes: z.string().min(1).optional(),
  condition: z.string().min(1).optional(),
  conditions: z.string().min(1).optional(),
  /** Both bound spellings ride the wire: /listings uses min/maxPrice,
   *  /search/listings uses priceMin/priceMax — either resolves here. */
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  priceMin: z.coerce.number().min(0).optional(),
  priceMax: z.coerce.number().min(0).optional(),
  includeSold: listingWireBoolean,
  sustainableOnly: listingWireBoolean,
  acceptsOffers: listingWireBoolean,
  /** Requested bucket count — the plan clamps it to ≤ 30 regardless. */
  buckets: z.coerce.number().int().min(1).max(120).default(20),
});

type PriceHistogramFilterInput = ListingFilterInput;

/**
 * Compute the price histogram over the filtered set. `matchLeg` chooses
 * the WHERE grammar; `stats` reports whether the leg matched anything so
 * the search path can escalate to its fallback exactly like the parent.
 * Exported for the route tests.
 */
export async function computePriceHistogram(
  dbPool: Pool,
  filters: PriceHistogramFilterInput,
  requestedBuckets: number,
): Promise<Omit<CachedPriceHistogram, 'cachedAt' | 'fromCache' | 'stale'>> {
  const q = filters.q?.trim() || undefined;
  // The client routing rule, mirrored: q ≥ 2 is the search contract,
  // anything else is browse — so a 1-char q runs the ILIKE predicate.
  const mode = listingQueryMode(q);
  const legs: Array<'primary' | 'fallback' | 'browse'> =
    mode === 'search' ? ['primary', 'fallback'] : ['browse'];

  const empty = {
    ok: true as const,
    currency: 'GBP' as const,
    minPence: null,
    maxPence: null,
    bucketWidthPence: null,
    buckets: [],
  };

  for (const leg of legs) {
    const { conditions, args } = await buildListingPredicate(dbPool, mode, leg, {
      ...filters,
      q,
    });
    const stats = await dbPool.query<{
      min_pence: string | null;
      max_pence: string | null;
      n: number;
    }>(
      `SELECT
         MIN(ROUND(l.price_gbp * 100))::bigint AS min_pence,
         MAX(ROUND(l.price_gbp * 100))::bigint AS max_pence,
         COUNT(*)::int AS n
       FROM listings l
       LEFT JOIN users u ON u.id = l.seller_id
       WHERE ${conditions.join(' AND ')}`,
      args,
    );
    const n = stats.rows[0]?.n ?? 0;
    // The search contract escalates to the trgm/substring leg only when
    // the primary matched nothing — the histogram must describe the set
    // the user actually sees.
    if (n === 0 && leg !== legs[legs.length - 1]) continue;
    if (n === 0) return empty;

    const minPence = Number(stats.rows[0]!.min_pence);
    const maxPence = Number(stats.rows[0]!.max_pence);
    const plan = planPriceBuckets(minPence, maxPence, requestedBuckets);
    // Degenerate domain — a single price point has no distribution.
    if (!plan) {
      return { ...empty, minPence, maxPence };
    }

    const counts = await dbPool.query<{ bucket_index: number; count: number }>(
      `SELECT
         FLOOR((ROUND(l.price_gbp * 100)::bigint - $${args.length + 1})::numeric
               / $${args.length + 2})::int AS bucket_index,
         COUNT(*)::int AS count
       FROM listings l
       LEFT JOIN users u ON u.id = l.seller_id
       WHERE ${conditions.join(' AND ')}
       GROUP BY bucket_index`,
      [...args, minPence, plan.widthPence],
    );
    const countByIndex = new Map(counts.rows.map((r) => [r.bucket_index, r.count]));
    const buckets = Array.from({ length: plan.bucketCount }, (_, i) => ({
      ...bucketBounds(plan, i),
      // Interior zero-count buckets are real data — a gap in the
      // distribution is what the histogram is FOR.
      count: countByIndex.get(i) ?? 0,
    }));

    return {
      ok: true as const,
      currency: 'GBP' as const,
      minPence,
      maxPence,
      bucketWidthPence: plan.widthPence,
      buckets,
      // Disclose the leg the same way /search/listings does — a trgm-
      // served distribution is disclosed, never hidden.
      ...(leg === 'fallback' ? { fallback: true as const } : {}),
    };
  }
  return empty;
}

/**
 * Register the remaining inline search routes that are not already handled
 * by `registerSearchRoutes` in `search.ts`:
 *   GET /search/listings        — cached postgres full-text listing search
 *   GET /search/price-histogram — integer-pence price buckets for the
 *                                 range slider (W29-B)
 *   GET /search/analytics       — recent search analytics summary
 *
 * NOTE: `/search`, `/search/autocomplete`, `/search/health`,
 * `/search/semantic` and `/search/reindex` are registered by `search.ts`.
 * The `/search/autocomplete` route is solely owned by `search.ts`
 * (adapter-backed with Redis caching and analytics); no duplicate is
 * registered here.
 */
// ── Promoted ("Sponsored") slots ──────────────────────────────────────────
// Flat-fee paid placements (migration 301). Blended at response time —
// AFTER the cache read — so lazy daily-fee settlement runs per request and
// served-impression facts are recorded for every response that actually
// carried the unit (cache-hit responses still serve + record). Organic
// order is untouched; each paid unit is stamped promoted+disclosure.
// Strictly additive: any failure is logged and organic results return
// unchanged.

type SearchListingItem = {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl: string | null;
  images: string[];
  media: unknown[];
  rank: number;
  createdAt: string;
  brand: string | null;
  size: string | null;
  condition: string | null;
  category: string | null;
  /** Live-auction + declared-postage projection — NULL when the row
   *  carries no live auction or declaration (never fabricated). */
  auctionEndsAt: string | null;
  bidCount: number | null;
  currentBidGbp: number | null;
  shippingMethod: string | null;
  shippingPayer: string | null;
  /** Seller offer opt-out (migration 378) — boolean when the row declared
   *  it, null on promoted-unit passthroughs that predate the column. */
  openToOffers: boolean | null;
  seller: { id: string; username: string; avatar: null; rating: null; reviewCount: null; location: null } | null;
  promoted?: boolean;
  disclosure?: string;
  /** Present on promoted units only — the client posts it to /promotions/:id/click on tap-through. */
  promotionId?: string;
};

function toPromotedSearchItem(
  placement: PromotedListingPlacement,
  media: ListingMediaItem[],
): SearchListingItem {
  const row = placement.listing;
  return {
    id: row.id,
    sellerId: row.seller_id,
    title: row.title,
    description: row.description ?? '',
    priceGbp: Number(row.price_gbp),
    imageUrl: listingImageUrls(media, row.image_url)[0] ?? row.image_url,
    images: listingImageUrls(media, row.image_url),
    media,
    promoted: true,
    disclosure: PROMOTED_DISCLOSURE,
    promotionId: placement.promotionId,
    rank: 0,
    createdAt: row.created_at,
    brand: row.brand,
    size: row.size,
    condition: row.condition,
    category: row.category,
    // Sponsored units carry the same market/postage projection as organic
    // rows — a promoted listing under a live auction must not render
    // less truthfully than its neighbours.
    auctionEndsAt: row.auction_ends_at ?? null,
    bidCount: row.auction_bid_count ?? null,
    currentBidGbp:
      row.auction_current_bid_gbp == null
        ? null
        : Number(row.auction_current_bid_gbp),
    shippingMethod: row.shipping_method ?? null,
    shippingPayer: row.shipping_payer ?? null,
    openToOffers: row.accepts_offers ?? null,
    seller: null,
  };
}

export const registerSearchExtendedRoutes = ({
  app,
  db,
  readDb,
  redis,
}: SearchExtendedRouteDependencies): void => {

  /**
   * Blends billed promoted placements into a finished organic page.
   * Runs at response time (not inside computeSearchResults) so cached
   * organic pages still settle the daily fee per request and record
   * served-impression facts honestly. Fail-open: promotion errors are
   * logged and the organic page is returned unchanged.
   */
  const applyPromotedSlots = async (
    request: FastifyRequest,
    items: SearchListingItem[],
    q: string,
    filters: {
      category?: string;
      categories?: string[];
      condition?: string;
      conditions?: string[];
      size?: string;
      brands?: string[];
      sizes?: string[];
      priceMin?: number;
      priceMax?: number;
      sustainableOnly?: boolean;
      acceptsOffers?: boolean;
    },
  ): Promise<SearchListingItem[]> => {
    try {
      const viewerId = request.authUser?.userId ?? null;
      const organicIds = new Set(items.map((i) => i.id));
      // The full explicit filter set is forwarded so a Sponsored unit can
      // never violate a filter the buyer set (priceMax, condition, …).
      const placements = (await fetchPromotedListingsForQuery(db, {
        query: q,
        filters: {
          category: filters.category ?? null,
          categories: filters.categories ?? null,
          condition: filters.condition ?? null,
          conditions: filters.conditions ?? null,
          size: filters.size ?? null,
          brands: filters.brands ?? null,
          sizes: filters.sizes ?? null,
          priceMin: filters.priceMin ?? null,
          priceMax: filters.priceMax ?? null,
          sustainableOnly: filters.sustainableOnly ?? null,
          acceptsOffers: filters.acceptsOffers ?? null,
        },
        viewerId,
        limit: 4,
      })).filter((p) => !organicIds.has(p.listing.id));

      if (placements.length === 0) return items;

      const mediaByListing = await loadListingMedia(
        readDb,
        placements.map((p) => p.listing.id),
      );
      const promotedItems = placements.map((p) =>
        toPromotedSearchItem(p, mediaByListing.get(p.listing.id) ?? []),
      );
      const { items: blended, served } = blendPromotedIntoResultsWithServed(
        items,
        promotedItems,
      );

      // Served-impression truth: the blend's `served` set — not the
      // candidate list — is what was emitted into this response. On a page
      // shorter than the slot rate the sponsored-share cap drops every
      // candidate, so `served` is empty and nothing is recorded; a page
      // that reached a boundary records exactly the units it carried.
      // The stamped unit's promotionId joins back to the placement that
      // paid for the slot. Policy: at-most-once per response (fire-and-
      // forget, failures logged not retried); every served response is a
      // distinct impression fact, so cache-hit re-serves still record.
      const servedPromotionIds = new Set(
        served
          .map((unit) => unit.promotionId)
          .filter((id): id is string => typeof id === 'string'),
      );
      const servedPlacements = placements.filter((p) =>
        servedPromotionIds.has(p.promotionId),
      );
      if (servedPlacements.length > 0) {
        void recordPromotionImpressions(
          db,
          servedPlacements.map((p) => ({
            promotionId: p.promotionId,
            listingId: p.listing.id,
          })),
          viewerId,
          'search',
        ).catch((impressionErr) =>
          request.log.warn({ err: impressionErr }, 'promotion impression logging failed'),
        );
      }

      return blended;
    } catch (promotionErr) {
      request.log.warn({ err: promotionErr }, 'promoted slot blending failed for /search/listings');
      return items;
    }
  };

  app.get('/search/listings', async (request) => {
    const { q, limit, category, condition, size, categories, conditions, brands, sizes, priceMin, priceMax, includeSold, sustainableOnly, acceptsOffers, sort, page, facetEncoding } =
      searchListingsQuerySchema.parse(request.query);
    const searchPolicyVersion = 'listing-search-postgres-v3.2';
    const startTime = Date.now();

    // Multi-value filters arrive as CSV strings; normalize to sorted
    // arrays (sorted for stable cache-key hashing).
    const brandList = listingCsvValues(brands, facetEncoding)?.sort();
    const sizeList = listingCsvValues(sizes, facetEncoding)?.sort();
    const categoryList = listingCsvValues(categories, facetEncoding)?.sort();
    const conditionList = listingCsvValues(conditions, facetEncoding)?.sort();

    // The same filter set the organic query applied — sponsored units are
    // held to it too (see applyPromotedSlots).
    const promotionFilters = {
      category,
      categories: categoryList,
      condition,
      conditions: conditionList,
      size,
      brands: brandList,
      sizes: sizeList,
      priceMin,
      priceMax,
      sustainableOnly,
      acceptsOffers,
    };

    // Build cache params from the normalized query
    const cacheParams: SearchQueryParams = {
      q,
      filters: {
        category,
        categories: categoryList,
        condition,
        conditions: conditionList,
        size,
        brands: brandList,
        sizes: sizeList,
        priceMin,
        priceMax,
        sustainableOnly,
        acceptsOffers,
        includeSold,
      },
      sort,
      page,
      limit,
    };

    // ── Cache-first read with stale-while-revalidate ──
    const revalidate = async (): Promise<void> => {
      const freshResult = await computeSearchResults(
        readDb, q, limit, category, condition, size, brandList, sizeList, priceMin, priceMax, sort, page,
        searchPolicyVersion, sustainableOnly, categoryList, conditionList, includeSold, acceptsOffers,
      );
      await setCachedSearchResult(redis, cacheParams, freshResult);
    };

    const cached = await getCachedOrRevalidate(redis, cacheParams, revalidate);
    // Cached results from an older retrieval policy may contain broadened
    // matches for an out-of-range exact page. Recompute before serving them.
    if (cached?.decision?.policyVersion === searchPolicyVersion) {
      const responseTimeMs = Date.now() - startTime;
      const zeroResults = (cached.total ?? cached.items.length) === 0;

      // Track analytics (fire-and-forget)
      void recordSearchAnalytics(redis, {
        query: q,
        responseTimeMs,
        zeroResults,
        cacheHit: true,
      });
      void trackQueryFrequency(redis, q);

      return {
        ...cached,
        items: await applyPromotedSlots(request, cached.items as SearchListingItem[], q, promotionFilters),
        fromCache: true,
        responseTimeMs,
      };
    }

    // ── Cache miss: compute results from DB ──
    const computed = await computeSearchResults(
      readDb, q, limit, category, condition, size, brandList, sizeList, priceMin, priceMax, sort, page,
      searchPolicyVersion, sustainableOnly, categoryList, conditionList, includeSold, acceptsOffers,
    );

    const responseTimeMs = Date.now() - startTime;
    const zeroResults = computed.total === 0;

    // Cache the result (fire-and-forget, don't block response)
    void setCachedSearchResult(redis, cacheParams, computed);

    // Track analytics and query frequency (fire-and-forget)
    void recordSearchAnalytics(redis, {
      query: q,
      responseTimeMs,
      zeroResults,
      cacheHit: false,
    });
    void trackQueryFrequency(redis, q);

    return {
      ...computed,
      items: await applyPromotedSlots(request, computed.items as SearchListingItem[], q, promotionFilters),
      fromCache: false,
      responseTimeMs,
    };
  });

  app.get('/search/facets', async (request, reply) => {
    const parsed = priceHistogramQuerySchema.omit({ buckets: true }).extend({
      q: z.string().trim().max(120).optional(),
    }).safeParse(request.query ?? {});
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid catalogue facet query', details: parsed.error.flatten() };
    }
    const p = parsed.data;
    const priceMin = p.priceMin ?? p.minPrice;
    const priceMax = p.priceMax ?? p.maxPrice;
    if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) {
      reply.code(400);
      return { ok: false, error: 'priceMin must not exceed priceMax', code: 'INVALID_PRICE_RANGE' };
    }
    try {
      return await computeCatalogueFacets(readDb, {
        q: p.q,
        category: p.category,
        categories: listingCsvValues(p.categories, p.facetEncoding),
        subcategory: p.subcategory,
        brand: p.brand,
        brands: listingCsvValues(p.brands, p.facetEncoding),
        size: p.size,
        sizes: listingCsvValues(p.sizes, p.facetEncoding),
        condition: p.condition,
        conditions: listingCsvValues(p.conditions, p.facetEncoding),
        priceMin,
        priceMax,
        includeSold: p.includeSold,
        sustainableOnly: p.sustainableOnly,
        acceptsOffers: p.acceptsOffers,
      });
    } catch (err) {
      request.log.warn({ err }, 'catalogue facet query failed');
      reply.code(503);
      return { ok: false, error: 'Catalogue facets are temporarily unavailable', code: 'FACETS_UNAVAILABLE' };
    }
  });

  // ── Price histogram facet ─────────────────────────────────────────────────
  // The same facet params as the result endpoints — the slider fetches with
  // the current facet state MINUS the price bounds so the domain never
  // collapses while a bound is applied (the bounds are still honoured when
  // a caller does send them). Cached under the same TTL/SWR grammar as the
  // result cache; paginating or sorting never refetches it.

  app.get('/search/price-histogram', async (request, reply) => {
    const parsed = priceHistogramQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid price histogram query', details: parsed.error.flatten() };
    }
    const p = parsed.data;
    const priceMin = p.priceMin ?? p.minPrice;
    const priceMax = p.priceMax ?? p.maxPrice;
    if (priceMin !== undefined && priceMax !== undefined && priceMin > priceMax) {
      reply.code(400);
      // Same contract line as GET /listings — the range can't be inverted.
      return { ok: false, error: 'priceMin must not exceed priceMax', code: 'INVALID_PRICE_RANGE' };
    }
    const startTime = Date.now();
    const q = p.q?.trim() || undefined;

    // Multi-value filters arrive as CSV strings; normalise to sorted
    // arrays (sorted for stable cache-key hashing — mirrors /search/listings).
    const csvList = (raw?: string) => listingCsvValues(raw, p.facetEncoding)?.sort();

    const filterInput = {
      q,
      category: p.category,
      categories: csvList(p.categories),
      subcategory: p.subcategory,
      brand: p.brand,
      brands: csvList(p.brands),
      size: p.size,
      sizes: csvList(p.sizes),
      condition: p.condition,
      conditions: csvList(p.conditions),
      priceMin,
      priceMax,
      includeSold: p.includeSold,
      sustainableOnly: p.sustainableOnly,
      acceptsOffers: p.acceptsOffers,
    };

    const cacheParams: PriceHistogramQueryParams = {
      policyVersion: 'listing-predicate-v1',
      q: q ?? '',
      buckets: p.buckets,
      filters: {
        category: p.category,
        categories: filterInput.categories,
        subcategory: p.subcategory,
        brand: p.brand,
        brands: filterInput.brands,
        size: p.size,
        sizes: filterInput.sizes,
        condition: p.condition,
        conditions: filterInput.conditions,
        priceMin,
        priceMax,
        includeSold: p.includeSold,
        sustainableOnly: p.sustainableOnly,
        acceptsOffers: p.acceptsOffers,
      },
    };

    // ── Cache-first read with the same stale-while-revalidate grammar ──
    const cached = await getCachedPriceHistogram(redis, cacheParams);
    if (cached) {
      if (cached.stale) {
        // Serve the stale distribution and refresh in the background —
        // a 60s-old histogram is still honest to draw.
        void computePriceHistogram(readDb, filterInput, p.buckets)
          .then((fresh) => setCachedPriceHistogram(redis, cacheParams, fresh))
          .catch(() => {});
      }
      return {
        ...cached,
        fromCache: true,
        responseTimeMs: Date.now() - startTime,
      };
    }

    const computed = await computePriceHistogram(readDb, filterInput, p.buckets);
    // Fire-and-forget — identical to /search/listings' cache write.
    void setCachedPriceHistogram(redis, cacheParams, computed);
    return {
      ...computed,
      fromCache: false,
      responseTimeMs: Date.now() - startTime,
    };
  });

  // ── Search analytics endpoint ─────────────────────────────────────────────────

  app.get('/search/analytics', async () => {
    const { getSearchAnalytics } = await import('../lib/searchCache.js');
    const analytics = await getSearchAnalytics(redis, 5);
    return { ok: true, analytics };
  });

  // ── Trending searches endpoint ────────────────────────────────────────────────
  // Real trending queries from the frequency tracker (Redis sorted set
  // populated by trackQueryFrequency on every /search/listings call).
  // Returns only queries that crossed the hot threshold in the current
  // window — an empty list means there is no real trend data, and clients
  // must not fabricate trends in that case.

  app.get('/search/trending', async (request) => {
    const querySchema = z.object({
      limit: z.coerce.number().int().min(1).max(20).default(6),
    });
    const { limit } = querySchema.parse(request.query);
    const { getHotQueryLabels } = await import('../lib/searchCache.js');
    const items = await getHotQueryLabels(redis, limit);
    return { ok: true, items };
  });
};
