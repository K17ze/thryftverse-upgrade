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
// Seller reputation comes from the ONE published-review aggregate the seller
// profile and chat cards already share (lib/listingChatCardFacts.ts). It is
// imported, not re-implemented: a card and a profile must never disagree
// about the same seller's score.
import {
  publishedReviewJoinSql,
  resolveListingSellerStandings,
  type ListingSellerStanding,
} from '../lib/listingChatCardFacts.js';
import { computeCatalogueFacets } from '../lib/catalogueFacets.js';
import { calculatePlatformChargeGbp } from '../lib/orderPricing.js';
import {
  hashViewerExclusionSet,
  resolveViewerExcludedListingIds,
} from '../lib/viewerExclusions.js';
import {
  blendPromotedIntoResultsWithServed,
  fetchPromotedListingsForQuery,
  recordPromotionImpressions,
  PROMOTED_DISCLOSURE,
  type PromotedListingPlacement,
} from '../lib/promotionServing.js';
import { loadWishlistLikeCounts } from '../lib/wishlistLikeCounts.js';
import { getActiveBumpsForListings } from '../lib/listingBumps.js';

/**
 * Confidence floor for the live "did you mean" correction. The trigram leg
 * serves results from ~0.2 similarity; a CORRECTION is a stronger claim —
 * it tells the buyer what they probably meant — so it waits for a clearly
 * closer live term (0.35) and is suppressed when the best term is the
 * buyer's own query restated. Below the floor the response simply carries no
 * correction; clients fall back to honest zero-result recovery, never a
 * fabricated suggestion.
 */
const CORRECTION_MIN_SIMILARITY = 0.35;

type SearchExtendedRouteDependencies = {
  app: FastifyInstance;
  /** Primary pool â€” promoted-slot settlement and impression writes. */
  db: Pool;
  /** Read-replica pool (falls back to primary when no replica is configured). */
  readDb: Pool;
  redis: Redis;
};

// Exported so route-level tests can pin the wire contract (0-5 bounds,
// coercion) without booting the whole app.
export const searchListingsQuerySchema = z.object({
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
  /** Multi-select declared colour/material — CSV against the migration-418
   *  generated columns (exact match, union semantics like brands/sizes). */
  colours: z.string().min(1).optional(),
  materials: z.string().min(1).optional(),
  priceMin: z.coerce.number().min(0).optional(),
  priceMax: z.coerce.number().min(0).optional(),
  /** Optional floor on the seller's published review average (0-5) â€” the
   *  eBay "seller rating" facet. Semantics are deliberately strict: a seller
   *  with NO scored review has no rating, and no rating is not a high rating,
   *  so it never passes the floor (the SQL predicate is
   *  `avg_rating IS NOT NULL AND avg_rating >= min`, which excludes unrated
   *  sellers even at minSellerRating=0). Rated sellers are compared on the
   *  unrounded average; the card value is the same score shown at one
   *  decimal. A floor can therefore never round a seller INTO the result set.
   *  An empty wire value (`?minSellerRating=`) means "no floor" â€” coercing it
   *  to 0 would silently drop every unrated seller. */
  minSellerRating: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().min(0).max(5).optional(),
  ),
  /** The filter sheet's "Sold items" toggle â€” widens the status match
   *  beyond active rows. */
  includeSold: listingWireBoolean,
  sustainableOnly: listingWireBoolean,
  // eBay "Accepts offers" â€” listings.accepts_offers (migration 378).
  acceptsOffers: listingWireBoolean,
  /** eBay/Vinted "Free delivery" refinement — seller-covered postage only
   *  (`shipping_payer = 'seller'`, the same fact the tile's postage claim
   *  reads). Server-side predicate: the facet count, the result page and
   *  the tiles describe one delivery truth, over the WHOLE result set
   *  instead of the loaded page. */
  freeDelivery: listingWireBoolean,
  sort: z.enum(['relevance', 'recent', 'price_asc', 'price_desc', 'most_liked', 'ending_soon']).default('relevance'),
  page: z.coerce.number().int().min(1).max(100).default(1),
});

/**
 * The rating-floor predicate, applied to the joined `seller_reviews`
 * aggregate (`publishedReviewJoinSql`). It lives next to the query so the
 * filter and the emitted card read the same aggregate.
 *
 * The explicit `IS NOT NULL` is the honest half of the contract: a seller
 * with no scored review returns NULL for the average (no reviews at all, or
 * only automated feedback â€” order_reviews.rating is CHECK 1..5, so 0.0 would
 * be a number the server invented). A floor therefore excludes unrated
 * sellers even when the caller asks for 0.
 */
export function minSellerRatingPredicate(paramRef: string): string {
  return `seller_reviews.avg_rating IS NOT NULL AND seller_reviews.avg_rating >= ${paramRef}`;
}

/**
 * Card projection of the joined seller-review aggregate.
 *
 * - `sellerRating` is null when the seller has no scored published/restored
 *   review â€” never a fabricated 0.0.
 * - The numeric value is the average displayed at one decimal (4.333 â†’ 4.3).
 *   `minSellerRating` compares the UNROUNDED average in SQL, so the display
 *   rounding can never pull a below-floor seller into the page.
 * - `sellerFeedbackCount` is the published/restored review count (auto
 *   feedback included, matching the count the seller profile renders).
 */
export function sellerStandingForCard(row: {
  seller_rating?: string | number | null;
  seller_feedback_count?: string | number | null;
}): { sellerRating: number | null; sellerFeedbackCount: number } {
  const rating = row.seller_rating == null ? null : Number(row.seller_rating);
  const count = Number(row.seller_feedback_count ?? 0);
  return {
    sellerRating:
      rating !== null && Number.isFinite(rating)
        ? Math.round(rating * 10) / 10
        : null,
    sellerFeedbackCount:
      Number.isFinite(count) && count > 0 ? Math.trunc(count) : 0,
  };
}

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
  /** Optional seller-reputation floor (0-5). Unrated sellers never pass. */
  minSellerRating: number | undefined = undefined,
  /** Viewer hard-exclusion set (lib/viewerExclusions.ts) — hidden listings
   *  leave the page, the match count and the trgm fallback together. */
  excludeListingIds: string[] | undefined = undefined,
  /** Declared colour/material multi-select (migration 418 columns) — exact
   *  match, union semantics. Rides the shared predicate builder so the
   *  page, the match count and the trgm fallback all describe them. */
  colours: string[] | undefined = undefined,
  materials: string[] | undefined = undefined,
  /** eBay/Vinted "Free delivery" refinement — seller-covered postage only
   *  (`shipping_payer = 'seller'`). Rides the shared predicate builder, so
   *  the page, the match count and the trgm fallback all narrow to the same
   *  delivery truth; the facet chip count comes from the same predicate. */
  freeDelivery: boolean = false,
): Promise<Omit<CachedSearchResult, 'cachedAt' | 'fromCache' | 'stale'>> {
  const offset = (page - 1) * limit;

  const filterInput: ListingFilterInput = {
    q, category, categories, condition, conditions, size, brands, sizes,
    colours, materials,
    priceMin, priceMax, sustainableOnly, includeSold, acceptsOffers,
    excludeListingIds, freeDelivery,
  };
  const primaryPredicate = await buildListingPredicate(dbPool, 'search', 'primary', filterInput);

  // â”€â”€ Seller reputation, joined once per result set â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // The LATERAL below is the shared published-review aggregate
  // (lib/listingChatCardFacts.ts) evaluated per listed seller INSIDE this
  // statement â€” every card reads the same aggregate the seller profile and
  // chat cards use, and the page costs one statement, not one query per card.
  //
  // Plan: the LATERAL is correlated on l.seller_id, which
  // order_reviews_seller_idx (seller_id, created_at DESC â€” migration 042)
  // serves with an index scan. It cannot force a sequential scan of
  // order_reviews: the inner side has an equality on the indexed seller_id.
  // On an unfiltered page the LIMIT sits above the nested loop, so at most
  // `limit` sellers are probed. When minSellerRating is set the floor is a
  // WHERE predicate, so it must run before LIMIT to keep the page and the
  // match count truthful â€” the loop then probes until the page fills (still
  // one index scan per candidate seller), and the COUNT joins the aggregate
  // only because the floor was requested.
  const sellerReviewJoin = publishedReviewJoinSql('l.seller_id');
  const primaryConditions = [...primaryPredicate.conditions];
  const primaryArgs = [...primaryPredicate.args];
  if (minSellerRating !== undefined) {
    primaryArgs.push(minSellerRating);
    primaryConditions.push(minSellerRatingPredicate(`$${primaryArgs.length}`));
  }
  const filterIdx = primaryArgs.length + 1;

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
  // timestamp the tile renders â€” never a historical auction's ends_at.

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
      // expressions â€” `rank_score::numeric` would look for a real column
      // named rank_score and 42703. Order on the rank expression directly.
      // Reach demotion: a 'limited' seller's listings keep 30% of their
      // ranked distribution (sellerReach.ts); 'suspended' rows are excluded
      // by the WHERE clause entirely.
      // f_unaccent on the query side matches the folded search_vector and
      // trigram expression indexes from migration 327 â€” "cafe" must reach
      // the "cafÃ©" lexeme (R26). ASCII queries fold to themselves.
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
    /** Joined published-review aggregate â€” null when the seller has no
     *  scored review, 0 when there are none (never fabricated). */
    seller_rating?: string | number | null;
    seller_feedback_count?: string | number | null;
    brand: string | null;
    size: string | null;
    condition: string | null;
    category: string | null;
    colour: string | null;
    material: string | null;
    shipping_method?: string | null;
    shipping_payer?: string | null;
    shipping_cost_minor?: number | null;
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
        seller_reviews.avg_rating AS seller_rating,
        seller_reviews.review_count AS seller_feedback_count,
        l.brand,
        l.size,
        l.condition,
        l.category,
        l.colour,
        l.material,
        l.shipping_method,
        l.shipping_payer,
        l.shipping_cost_minor,
        l.accepts_offers,
        live_a.ends_at AS auction_ends_at,
        live_a.bid_count AS auction_bid_count,
        live_a.current_bid_gbp AS auction_current_bid_gbp${extraSelects.length ? `, ${extraSelects.join(', ')}` : ''}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${sellerReviewJoin}
      LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
      ${extraJoins.join('\n      ')}
      WHERE ${primaryConditions.join(' AND ')}
      ORDER BY ${orderBy}
      LIMIT $${filterIdx} OFFSET $${filterIdx + 1}
    `,
    [...primaryArgs, limit, offset]
  );

  // Truthful match count â€” the same WHERE the page ran under, minus
  // ordering/pagination, so clients can report "N results" over the
  // catalogue rather than the fetched page length. The aggregate join is
  // only attached when the rating floor needs it, so an ordinary query's
  // COUNT never pays for a projection it does not read. The LATERAL emits
  // exactly one row per listing, so COUNT(DISTINCT l.id) is unchanged by it.
  const countResult = await dbPool.query<{ total: number }>(
    `
      SELECT COUNT(DISTINCT l.id)::int AS total
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${minSellerRating !== undefined ? sellerReviewJoin : ''}
      ${extraJoins.join('\n      ')}
      WHERE ${primaryConditions.join(' AND ')}
    `,
    primaryArgs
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
    // Tile social proof (GAP-SOCIAL-01): one batched like-count read for the
    // whole page. The wire used to omit it even though `most_liked` sorts on it.
    const likeCounts = await loadWishlistLikeCounts(
      dbPool,
      result.rows.map((row) => row.id),
    );
    // Active paid bumps (migration 423) — one batched read stamps the honest
    // "Bumped" marker on the search wire, the same server truth the feed,
    // browse and the web/mobile tile contracts use.
    const bumpsByListing = await getActiveBumpsForListings(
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
      items: result.rows.map((row) => {
        // One aggregate row per seller rode the same statement as this page;
        // the projection is pure mapping, never a per-card query.
        const standing = sellerStandingForCard(row);
        return {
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
          // Declared colour/material (migration 418) — passed through as-is;
          // a row that declares neither stays null, never guessed from text.
          colour: row.colour,
          material: row.material,
          // The platform buyer-protection fee the checkout will charge on
          // this row's price — the SAME formula lib/orderPricing.ts owns, so
          // the tile's "incl. protection" figure can never disagree with the
          // PDP's commerce block. Server-computed: clients never re-derive.
          buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
          likes: likeCounts.get(row.id) ?? 0,
          bumped: bumpsByListing.has(row.id) ? true : undefined,
          bumpedUntil: bumpsByListing.get(row.id)?.expires_at ?? null,
          // Reputation rides the card itself (top-level contract), and the
          // existing seller block's nullable rating/reviewCount slots are
          // filled from the SAME standing so the two can never disagree.
          sellerRating: standing.sellerRating,
          sellerFeedbackCount: standing.sellerFeedbackCount,
          // Live-auction market state + declared postage posture â€” same
          // projection as GET /listings; NULL legs stay absent, never 0.
          auctionEndsAt: row.auction_ends_at ?? null,
          bidCount: row.auction_bid_count ?? null,
          currentBidGbp:
            row.auction_current_bid_gbp == null
              ? null
              : Number(row.auction_current_bid_gbp),
          shippingMethod: row.shipping_method ?? null,
          shippingPayer: row.shipping_payer ?? null,
          shippingCostMinor: row.shipping_cost_minor ?? null,
          openToOffers: row.accepts_offers ?? null,
          seller: row.seller_username
            ? {
                id: row.seller_id,
                username: row.seller_username,
                avatar: null,
                rating: standing.sellerRating,
                reviewCount: standing.sellerFeedbackCount,
                location: null,
              }
            : null,
        };
      }),
    };
  }

  // Fallback when full-text search returns nothing: substring matching
  // on the long-text columns + word-boundary matching on the categorical
  // columns (brand/category/size/condition â€” same legs as the primary
  // query), plus â€” for queries of 3+ characters â€” pg_trgm trigram
  // similarity on title/brand so typos ("nikee" â†’ "Nike", "totem" â†’
  // "Toteme") still surface results. Exact match clauses stay: they are
  // strictly stronger than trigrams for genuine hits and cover the
  // columns trigrams don't (description, category, size, condition).
  const useTrgmFallback = q.trim().length >= TRGM_MIN_QUERY_LENGTH;
  const fallbackPredicate = await buildListingPredicate(dbPool, 'search', 'fallback', filterInput);

  // The rating floor applies to the fallback leg too â€” a typo query must not
  // drop the seller-reputation filter. Same predicate, same joined aggregate.
  const fallbackConditions = [...fallbackPredicate.conditions];
  const fallbackArgs = [...fallbackPredicate.args];
  if (minSellerRating !== undefined) {
    fallbackArgs.push(minSellerRating);
    fallbackConditions.push(minSellerRatingPredicate(`$${fallbackArgs.length}`));
  }
  const fallbackFilterIdx = fallbackArgs.length + 1;

  // For relevance sort, rank trigram hits by their best title/brand
  // similarity â€” the ts_rank_cd expression is 0 for every row in this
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
    seller_rating?: string | number | null;
    seller_feedback_count?: string | number | null;
    brand: string | null;
    size: string | null;
    condition: string | null;
    category: string | null;
    colour: string | null;
    material: string | null;
    shipping_method?: string | null;
    shipping_payer?: string | null;
    shipping_cost_minor?: number | null;
    accepts_offers?: boolean | null;
    auction_ends_at?: string | null;
    auction_bid_count?: number | null;
    auction_current_bid_gbp?: number | string | null;
  }>(
    `
      SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp::text, l.image_url, l.created_at::text,
        u.username AS seller_username,
        seller_reviews.avg_rating AS seller_rating,
        seller_reviews.review_count AS seller_feedback_count,
        l.brand, l.size, l.condition, l.category,
        l.colour, l.material,
        l.shipping_method, l.shipping_payer, l.shipping_cost_minor, l.accepts_offers,
        live_a.ends_at AS auction_ends_at,
        live_a.bid_count AS auction_bid_count,
        live_a.current_bid_gbp AS auction_current_bid_gbp${extraSelects.length ? `, ${extraSelects.join(', ')}` : ''}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${sellerReviewJoin}
      LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
      ${extraJoins.join('\n      ')}
      WHERE ${fallbackConditions.join(' AND ')}
      ORDER BY ${fallbackOrderBy}
      LIMIT $${fallbackFilterIdx} OFFSET $${fallbackFilterIdx + 1}
    `,
    [...fallbackArgs, limit, offset]
  );

  // Same honest count for the fallback path â€” its WHERE is the substring
  // (+trigram) predicate, so it is counted separately. The aggregate join is
  // attached only when the floor is in the WHERE (mirroring the primary leg).
  const fallbackCountResult = await dbPool.query<{ total: number }>(
    `
      SELECT COUNT(DISTINCT l.id)::int AS total
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${minSellerRating !== undefined ? sellerReviewJoin : ''}
      ${extraJoins.join('\n      ')}
      WHERE ${fallbackConditions.join(' AND ')}
    `,
    fallbackArgs
  );
  const fallbackTotal = fallbackCountResult.rows[0]?.total ?? 0;

  const fallbackMediaByListing = await loadListingMedia(
    dbPool,
    fallback.rows.map((row) => row.id),
  );
  // Tile social proof (GAP-SOCIAL-01) — same batched read as the primary leg.
  const fallbackLikeCounts = await loadWishlistLikeCounts(
    dbPool,
    fallback.rows.map((row) => row.id),
  );
  // Active paid bumps — the typo-served fallback leg carries the same
  // server-stamped marker as the primary leg.
  const fallbackBumpsByListing = await getActiveBumpsForListings(
    dbPool,
    fallback.rows.map((row) => row.id),
  );
  // Honest disclosure: 'fts_no_matches_trgm' only when the trigram
  // similarity clauses were actually part of the fallback query â€”
  // sub-3-character queries ran substring matching alone.
  const fallbackReason: RetrievalFallbackReason = useTrgmFallback
    ? 'fts_no_matches_trgm'
    : 'fts_no_matches_ilike_fallback';
  // Live-index "did you mean" (GAP-SPELL-01): the primary FTS leg found
  // nothing, but the trigram leg did — the query approximates something
  // that exists in the live catalogue. Name it: the canonical term of the
  // highest-similarity active row (brand first, then the title's first
  // token). Emitted only above a confidence floor and only when it differs
  // from the query — never a fabricated correction, never a restatement of
  // the buyer's own words. A failed correction read never fails the search:
  // the typo-served results stand on their own.
  let correction: { term: string; similarity: number } | undefined;
  if (useTrgmFallback && fallback.rows.length > 0) {
    try {
      const correctionResult = await dbPool.query<{ term: string | null; sim: number }>(
        `SELECT
           COALESCE(NULLIF(BTRIM(l.brand), ''), NULLIF(split_part(BTRIM(l.title), ' ', 1), '')) AS term,
           MAX(GREATEST(
             similarity(f_unaccent(l.title), f_unaccent($1)),
             similarity(f_unaccent(COALESCE(l.brand, '')), f_unaccent($1))
           ))::float8 AS sim
         FROM listings l
         WHERE l.status = 'active'
           AND (
             f_unaccent(l.title) % f_unaccent($1)
             OR f_unaccent(COALESCE(l.brand, '')) % f_unaccent($1)
           )
         GROUP BY 1
         ORDER BY sim DESC
         LIMIT 1`,
        [q],
      );
      const best = correctionResult.rows[0];
      const term = best?.term?.trim();
      if (
        best &&
        term &&
        best.sim >= CORRECTION_MIN_SIMILARITY &&
        term.toLowerCase() !== q.trim().toLowerCase()
      ) {
        correction = { term, similarity: Math.round(best.sim * 100) / 100 };
      }
    } catch {
      // Degraded correction read — the results carry no correction claim.
    }
  }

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
    correction,
    items: fallback.rows.map((row) => {
      // Same joined aggregate, same mapping as the primary leg â€” a typo-served
      // card states the seller's standing exactly like a lexical one.
      const standing = sellerStandingForCard(row);
      return {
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
        colour: row.colour,
        material: row.material,
        buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
        likes: fallbackLikeCounts.get(row.id) ?? 0,
        bumped: fallbackBumpsByListing.has(row.id) ? true : undefined,
        bumpedUntil: fallbackBumpsByListing.get(row.id)?.expires_at ?? null,
        sellerRating: standing.sellerRating,
        sellerFeedbackCount: standing.sellerFeedbackCount,
        // Same live-auction + postage projection as the primary leg.
        auctionEndsAt: row.auction_ends_at ?? null,
        bidCount: row.auction_bid_count ?? null,
        currentBidGbp:
          row.auction_current_bid_gbp == null
            ? null
            : Number(row.auction_current_bid_gbp),
        shippingMethod: row.shipping_method ?? null,
        shippingPayer: row.shipping_payer ?? null,
        shippingCostMinor: row.shipping_cost_minor ?? null,
        openToOffers: row.accepts_offers ?? null,
        seller: row.seller_username
          ? {
              id: row.seller_id,
              username: row.seller_username,
              avatar: null,
              rating: standing.sellerRating,
              reviewCount: standing.sellerFeedbackCount,
              location: null,
            }
          : null,
      };
    }),
  };
}

// â”€â”€ Price histogram facet (W29-B) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// The range slider's distribution read. Accepts the union of the
// /search/listings and /listings filter params (the two contracts the web
// price facet can ride) and mirrors their match semantics: a usable query
// (q â‰¥ 2 chars) is the FTS path with the same trgm/substring fallback leg;
// anything else is the browse ILIKE predicate â€” the same rule the web
// `data.listings` router applies. The bucket plan itself lives in
// lib/priceHistogram.ts: MIN/MAX of the filtered set drives the layout and
// the per-bucket COUNT runs with the planned integer-pence width bound, so
// the boundary math has one tested source of truth. An empty set or a
// degenerate (min == max) domain emits { buckets: [] } â€” the honest "no
// distribution" signal; clients render the plain slider.

const priceHistogramQuerySchema = z.object({
  facetEncoding: z.literal('uri').optional(),
  q: z.string().trim().min(1).max(120).optional(),
  category: z.string().min(1).optional(),
  categories: z.string().min(1).optional(),
  /** Browse-only scope (GET /listings honours it; /search/listings does
   *  not) â€” accepted so a subcategory-railed surface still narrows. */
  subcategory: z.string().min(1).optional(),
  brand: z.string().min(1).optional(),
  brands: z.string().min(1).optional(),
  size: z.string().min(1).optional(),
  sizes: z.string().min(1).optional(),
  condition: z.string().min(1).optional(),
  conditions: z.string().min(1).optional(),
  /** Declared colour/material CSV — the facet and histogram statements must
   *  narrow to the SAME set the result routes filter, or the counts would
   *  describe a catalogue the buyer is not looking at. */
  colours: z.string().min(1).optional(),
  materials: z.string().min(1).optional(),
  /** Both bound spellings ride the wire: /listings uses min/maxPrice,
   *  /search/listings uses priceMin/priceMax â€” either resolves here. */
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  priceMin: z.coerce.number().min(0).optional(),
  priceMax: z.coerce.number().min(0).optional(),
  includeSold: listingWireBoolean,
  sustainableOnly: listingWireBoolean,
  acceptsOffers: listingWireBoolean,
  /** Free-delivery refinement, same wire contract as /search/listings — the
   *  histogram domain must describe the same delivery-narrowed set the
   *  results do, or the price bars would span a catalogue the buyer is not
   *  looking at. */
  freeDelivery: listingWireBoolean,
  /** Seller-rating floor, same wire contract as /search/listings. The facet and
   *  histogram statements must narrow to the SAME seller set the results do, or
   *  the counts and the price domain would describe a catalogue the buyer is not
   *  actually looking at. Unrated sellers are excluded even at 0. */
  minSellerRating: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    z.coerce.number().min(0).max(5).optional(),
  ),
  /** Requested bucket count â€” the plan clamps it to â‰¤ 30 regardless. */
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
  // The client routing rule, mirrored: q â‰¥ 2 is the search contract,
  // anything else is browse â€” so a 1-char q runs the ILIKE predicate.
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
    // the primary matched nothing â€” the histogram must describe the set
    // the user actually sees.
    if (n === 0 && leg !== legs[legs.length - 1]) continue;
    if (n === 0) return empty;

    const minPence = Number(stats.rows[0]!.min_pence);
    const maxPence = Number(stats.rows[0]!.max_pence);
    const plan = planPriceBuckets(minPence, maxPence, requestedBuckets);
    // Degenerate domain â€” a single price point has no distribution.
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
      // Interior zero-count buckets are real data â€” a gap in the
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
      // Disclose the leg the same way /search/listings does â€” a trgm-
      // served distribution is disclosed, never hidden.
      ...(leg === 'fallback' ? { fallback: true as const } : {}),
    };
  }
  return empty;
}

/**
 * Register the remaining inline search routes that are not already handled
 * by `registerSearchRoutes` in `search.ts`:
 *   GET /search/listings        â€” cached postgres full-text listing search
 *   GET /search/price-histogram â€” integer-pence price buckets for the
 *                                 range slider (W29-B)
 *   GET /search/analytics       â€” recent search analytics summary
 *
 * NOTE: `/search`, `/search/autocomplete`, `/search/health`,
 * `/search/semantic` and `/search/reindex` are registered by `search.ts`.
 * The `/search/autocomplete` route is solely owned by `search.ts`
 * (adapter-backed, Redis-cached suggestions, active-listing corroboration);
 * no duplicate is registered here. It records no search analytics: the
 * route is keystroke-debounced, and per-keystroke analytics would flood
 * the query-volume buckets with intermediate prefixes.
 */
// â”€â”€ Promoted ("Sponsored") slots â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
// Flat-fee paid placements (migration 301). Blended at response time â€”
// AFTER the cache read â€” so lazy daily-fee settlement runs per request and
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
  /** Declared colour/material (migration 418) — null when the row declares
   *  neither. Tiles render only what the row states. */
  colour: string | null;
  material: string | null;
  /** Platform buyer-protection fee at this row's price — lib/orderPricing.ts
   *  owns the formula; the tile's inclusive figure reads this, never a
   *  client-side rate. */
  buyerProtectionFeeGbp: number;
  /** Wishlist ("like") count — the tile's social-proof signal. A real
   *  integer: 0 means no likes, never "unknown". Batch-loaded per page
   *  (lib/wishlistLikeCounts.ts), so every card states the same demand
   *  figure the heart on the tile shows. */
  likes: number;
  /** Live-auction + declared-postage projection â€” NULL when the row
   *  carries no live auction or declaration (never fabricated). */
  auctionEndsAt: string | null;
  bidCount: number | null;
  currentBidGbp: number | null;
  shippingMethod: string | null;
  shippingPayer: string | null;
  /** Seller-declared postage cost (migration 424) — GBP minor units.
   *  NULL = undeclared: the tile states posture only, never a figure. */
  shippingCostMinor: number | null;
  /** Seller offer opt-out (migration 378) â€” boolean when the row declared
   *  it, null on promoted-unit passthroughs that predate the column. */
  openToOffers: boolean | null;
  /** Seller reputation carried by every card in this route. `null` means the
   *  seller has no scored published/restored review â€” never a fabricated 0.0;
   *  `sellerFeedbackCount` is 0 only when there is no published review. */
  sellerRating: number | null;
  sellerFeedbackCount: number;
  seller: { id: string; username: string; avatar: null; rating: number | null; reviewCount: number | null; location: null } | null;
  promoted?: boolean;
  disclosure?: string;
  /** Present on promoted units only â€” the client posts it to /promotions/:id/click on tap-through. */
  promotionId?: string;
  /** Active paid bump (migration 423) â€” server-stamped from the bump row;
   *  `bumpedUntil` is the ISO expiry. No row â‡’ absent â‡’ no marker. */
  bumped?: boolean;
  bumpedUntil?: string | null;
};

function toPromotedSearchItem(
  placement: PromotedListingPlacement,
  media: ListingMediaItem[],
  standing: ListingSellerStanding,
  likeCounts: Map<string, number>,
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
    colour: row.colour ?? null,
    material: row.material ?? null,
    buyerProtectionFeeGbp: calculatePlatformChargeGbp(Number(row.price_gbp)),
    // Sponsored units carry the same tile social proof as organic ones.
    likes: likeCounts.get(row.id) ?? 0,
    // Sponsored units carry the same market/postage projection as organic
    // rows â€” a promoted listing under a live auction must not render
    // less truthfully than its neighbours. The standing comes from the same
    // batched resolver the chat cards use, so the seller block states the
    // same reputation an organic card does (no separate aggregate here).
    auctionEndsAt: row.auction_ends_at ?? null,
    bidCount: row.auction_bid_count ?? null,
    currentBidGbp:
      row.auction_current_bid_gbp == null
        ? null
        : Number(row.auction_current_bid_gbp),
    shippingMethod: row.shipping_method ?? null,
    shippingPayer: row.shipping_payer ?? null,
    shippingCostMinor: row.shipping_cost_minor ?? null,
    openToOffers: row.accepts_offers ?? null,
    sellerRating: standing.sellerRating,
    sellerFeedbackCount: standing.sellerReviewCount,
    seller:
      standing.sellerUsername
        ? {
            id: row.seller_id,
            username: standing.sellerUsername,
            avatar: null,
            rating: standing.sellerRating,
            reviewCount: standing.sellerReviewCount,
            location: null,
          }
        : null,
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
      colours?: string[];
      materials?: string[];
      priceMin?: number;
      priceMax?: number;
      sustainableOnly?: boolean;
      acceptsOffers?: boolean;
      /** Rating floor the buyer set â€” sponsored units must obey it too. */
      minSellerRating?: number;
    },
    /** Viewer hard-exclusion set resolved once per request — a hidden
     *  listing is never a paid candidate, so it can never enter the
     *  blend's served set or an impression row (served-set discipline). */
    excludedListingIds: string[] = [],
  ): Promise<SearchListingItem[]> => {
    try {
      const viewerId = request.authUser?.userId ?? null;
      const organicIds = new Set(items.map((i) => i.id));
      // The full explicit filter set is forwarded so a Sponsored unit can
      // never violate a filter the buyer set (priceMax, condition, â€¦).
      const candidates = (await fetchPromotedListingsForQuery(db, {
        query: q,
        excludeListingIds:
          excludedListingIds.length > 0 ? excludedListingIds : undefined,
        filters: {
          category: filters.category ?? null,
          categories: filters.categories ?? null,
          condition: filters.condition ?? null,
          conditions: filters.conditions ?? null,
          size: filters.size ?? null,
          brands: filters.brands ?? null,
          sizes: filters.sizes ?? null,
          colours: filters.colours ?? null,
          materials: filters.materials ?? null,
          priceMin: filters.priceMin ?? null,
          priceMax: filters.priceMax ?? null,
          sustainableOnly: filters.sustainableOnly ?? null,
          acceptsOffers: filters.acceptsOffers ?? null,
        },
        viewerId,
        limit: 4,
      })).filter((p) => !organicIds.has(p.listing.id));

      if (candidates.length === 0) return items;

      // Reputation for the sponsored units: the paid-serving query does not
      // carry the review aggregate, so the SAME shared resolver the chat cards
      // use reads every candidate's standing in ONE batched statement (keyed
      // by listing id) â€” never a query per unit â€” and the rating floor is
      // applied here before a unit can occupy a slot. A throw fails the whole
      // blend closed (organic page unchanged), the route's existing promotion
      // error contract: a card may not be served while its stated facts are
      // unknown.
      const standings = await resolveListingSellerStandings(
        readDb,
        candidates.map((p) => p.listing.id),
      );
      // A candidate with no standing row (listing deleted between the two
      // reads) cannot state truthful reputation facts, so it is never served.
      const knownCandidates = candidates.filter((p) => standings.has(p.listing.id));
      const placements =
        filters.minSellerRating === undefined
          ? knownCandidates
          : knownCandidates.filter((p) => {
              const rating = standings.get(p.listing.id)!.sellerRating;
              // No rating is not a high rating â€” unrated sellers are excluded
              // by a floor, exactly like the SQL predicate (IS NOT NULL).
              return rating !== null && rating >= filters.minSellerRating!;
            });
      if (placements.length === 0) return items;

      const mediaByListing = await loadListingMedia(
        readDb,
        placements.map((p) => p.listing.id),
      );
      // Sponsored units carry the same tile social proof as organic ones —
      // one batched like-count read for the whole placement set.
      const likeCounts = await loadWishlistLikeCounts(
        readDb,
        placements.map((p) => p.listing.id),
      );
      // A bumped listing served through a Sponsored slot still carries its
      // bump marker â€” one batched read over the placement set, stamped onto
      // the freshly-built units so the two paid facts never contradict.
      const bumpsByListing = await getActiveBumpsForListings(
        readDb,
        placements.map((p) => p.listing.id),
      );
      const promotedItems = placements.map((p) => {
        const item = toPromotedSearchItem(
          p,
          mediaByListing.get(p.listing.id) ?? [],
          standings.get(p.listing.id)!,
          likeCounts,
        );
        const bump = bumpsByListing.get(p.listing.id);
        if (bump) {
          item.bumped = true;
          item.bumpedUntil = bump.expires_at;
        }
        return item;
      });
      const { items: blended, served } = blendPromotedIntoResultsWithServed(
        items,
        promotedItems,
      );

      // Served-impression truth: the blend's `served` set â€” not the
      // candidate list â€” is what was emitted into this response. On a page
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
    const { q, limit, category, condition, size, categories, conditions, brands, sizes, colours, materials, priceMin, priceMax, includeSold, sustainableOnly, acceptsOffers, minSellerRating, sort, page, facetEncoding, freeDelivery } =
      searchListingsQuerySchema.parse(request.query);
    const searchPolicyVersion = 'listing-search-postgres-v3.2';
    const startTime = Date.now();

    // Multi-value filters arrive as CSV strings; normalize to sorted
    // arrays (sorted for stable cache-key hashing).
    const brandList = listingCsvValues(brands, facetEncoding)?.sort();
    const sizeList = listingCsvValues(sizes, facetEncoding)?.sort();
    const categoryList = listingCsvValues(categories, facetEncoding)?.sort();
    const conditionList = listingCsvValues(conditions, facetEncoding)?.sort();
    const colourList = listingCsvValues(colours, facetEncoding)?.sort();
    const materialList = listingCsvValues(materials, facetEncoding)?.sort();

    // ── Viewer hard exclusion (search-department closure) ────────────────
    // The not_interested control previously bound only the personalised
    // feed serve; a viewer who hid a listing still saw it here, and this
    // route's cache is keyed without viewer identity. Strategy (Option A —
    // exclusion at the predicate, exclusion-set hash in the cache key):
    //
    //   - The exclusion set is resolved ONCE per request (lib/
    //     viewerExclusions.ts — the resolver the feed serve shares, so the
    //     S21-03 reversal semantics cannot drift between surfaces) and
    //     feeds three consumers from that single resolution: the organic
    //     SQL + match count + trgm fallback (buildListingPredicate), the
    //     cache identity below, and the promoted-candidate filter. Cost:
    //     two indexed point reads on user_id for authenticated viewers,
    //     zero for anonymous traffic (no identity, nothing to resolve).
    //   - Cache key: a hash of the SORTED exclusion set, present ONLY when
    //     the set is non-empty. Viewers with no exclusions — anonymous
    //     traffic and every viewer who never exercised the control — keep
    //     byte-identical keys and keep sharing the global entries, so the
    //     hit rate is untouched for the common case. Viewers who DID hide
    //     something get set-keyed entries: they share with any other
    //     viewer holding the identical set, and each entry lives at most
    //     the 60s TTL + 120s grace, so the fragmentation is bounded to
    //     the (small) hide-active population — not per-viewer-for-everyone.
    //   - Truthfulness: a hash hit proves the entry was computed under the
    //     viewer's CURRENT exclusion set (the hash and the SQL bind the
    //     same resolved set), so the served page, the total and every page
    //     reflect what is actually served — no post-cache filtering that
    //     would silently drop rows and desync the count. Rejected
    //     alternative (per-viewer keys for ALL viewers): fragments the
    //     shared cache into one entry per viewer per query — the hit rate
    //     collapses to ~0 for a 60s-TTL cache whose value IS the sharing.
    //   - Pre-deploy entries need no policy bump: they live in the
    //     no-exclusion key space, which remains exactly correct for
    //     no-exclusion viewers; hide-active viewers compute in the new
    //     set-keyed space and can never read a no-exclusion entry.
    //   - Fail-open on a read error (logged): a degraded control read
    //     narrows nothing and never fails a public discovery request —
    //     the same discipline as the feed's control reads and the
    //     promotion blend below.
    const viewerId = request.authUser?.userId ?? null;
    let excludedListingIds: string[] = [];
    if (viewerId) {
      try {
        excludedListingIds = await resolveViewerExcludedListingIds(readDb, viewerId);
      } catch (error) {
        request.log.warn({ err: error, userId: viewerId }, 'Viewer exclusion read failed');
      }
    }
    const viewerExclusionHash =
      excludedListingIds.length > 0 ? hashViewerExclusionSet(excludedListingIds) : undefined;

    // The same filter set the organic query applied â€” sponsored units are
    // held to it too (see applyPromotedSlots).
    const promotionFilters = {
      category,
      categories: categoryList,
      condition,
      conditions: conditionList,
      size,
      brands: brandList,
      sizes: sizeList,
      colours: colourList,
      materials: materialList,
      priceMin,
      priceMax,
      sustainableOnly,
      acceptsOffers,
      minSellerRating,
    };

    // Build cache params from the normalized query.
    //
    // `minSellerRating` MUST ride the filter bag: the cache hashes filters
    // generically (Object.entries in lib/searchCache.ts), so omitting it would
    // let a 4.5-floor request read a page computed for no floor. The field is
    // typed here rather than widening SearchQueryParams in lib (out of this
    // route's ownership); the hash itself already covers it at runtime.
    //
    // The policy version is NOT bumped for this additive change: retrieval
    // semantics are unchanged, and a pre-deploy entry can only be missing the
    // two new fields for one 60s TTL (120s grace) before it is recomputed â€”
    // it never carries a wrong rating.
    type SearchListingsCacheParams = SearchQueryParams & {
      filters: NonNullable<SearchQueryParams['filters']> & {
        minSellerRating?: number;
        /** Viewer-exclusion set identity (see the strategy note above).
         *  Typed here rather than widening SearchQueryParams in lib —
         *  same precedent as minSellerRating; the generic filters hash
         *  covers it, and `undefined` is dropped by the hash normaliser
         *  so no-exclusion viewers keep the pre-existing keys. */
        viewerExclusionHash?: string;
      };
    };
      const cacheParams: SearchListingsCacheParams = {
      q,
      filters: {
        category,
        categories: categoryList,
        condition,
        conditions: conditionList,
        size,
        brands: brandList,
        sizes: sizeList,
        colours: colourList,
        materials: materialList,
        priceMin,
        priceMax,
        sustainableOnly,
        acceptsOffers,
        minSellerRating,
        includeSold,
        freeDelivery,
        viewerExclusionHash,
      },
      sort,
      page,
      limit,
    };

    // â”€â”€ Cache-first read with stale-while-revalidate â”€â”€
    const revalidate = async (): Promise<void> => {
      const freshResult = await computeSearchResults(
        readDb, q, limit, category, condition, size, brandList, sizeList, priceMin, priceMax, sort, page,
        searchPolicyVersion, sustainableOnly, categoryList, conditionList, includeSold, acceptsOffers,
        minSellerRating, excludedListingIds, colourList, materialList, freeDelivery,
      );
      await setCachedSearchResult(redis, cacheParams, freshResult);
    };

    const cached = await getCachedOrRevalidate(redis, cacheParams, revalidate);
    const cachedItems = (cached?.items ?? []) as SearchListingItem[];
    // A cache entry written before this deploy predates the reputation and
    // like-count fields (GAP-SOCIAL-01). (60s TTL, 120s grace). Serving it
    // would emit cards with no seller standing and no tile social proof, so it
    // is recomputed once and overwritten rather than patched with a fabricated
    // null/0. Cached
    // results from an older retrieval policy may also contain broadened
    // matches for an out-of-range exact page; those are recomputed too.
    const cacheHasCurrentCardFacts = cachedItems.every(
      (item) =>
        'sellerRating' in item &&
        'sellerFeedbackCount' in item &&
        'likes' in item,
    );
    if (cached?.decision?.policyVersion === searchPolicyVersion && cacheHasCurrentCardFacts) {
      const responseTimeMs = Date.now() - startTime;
      const zeroResults = (cached.total ?? cachedItems.length) === 0;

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
        items: await applyPromotedSlots(request, cachedItems, q, promotionFilters, excludedListingIds),
        fromCache: true,
        responseTimeMs,
      };
    }

    // Cache miss: compute results from DB
    const computed = await computeSearchResults(
      readDb, q, limit, category, condition, size, brandList, sizeList, priceMin, priceMax, sort, page,
      searchPolicyVersion, sustainableOnly, categoryList, conditionList, includeSold, acceptsOffers,
      minSellerRating, excludedListingIds, colourList, materialList, freeDelivery,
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
      items: await applyPromotedSlots(request, computed.items as SearchListingItem[], q, promotionFilters, excludedListingIds),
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
        colours: listingCsvValues(p.colours, p.facetEncoding),
        materials: listingCsvValues(p.materials, p.facetEncoding),
        priceMin,
        priceMax,
        includeSold: p.includeSold,
        sustainableOnly: p.sustainableOnly,
        acceptsOffers: p.acceptsOffers,
        freeDelivery: p.freeDelivery,
        minSellerRating: p.minSellerRating,
      });
    } catch (err) {
      request.log.warn({ err }, 'catalogue facet query failed');
      reply.code(503);
      return { ok: false, error: 'Catalogue facets are temporarily unavailable', code: 'FACETS_UNAVAILABLE' };
    }
  });

  // â”€â”€ Price histogram facet â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // The same facet params as the result endpoints â€” the slider fetches with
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
      // Same contract line as GET /listings â€” the range can't be inverted.
      return { ok: false, error: 'priceMin must not exceed priceMax', code: 'INVALID_PRICE_RANGE' };
    }
    const startTime = Date.now();
    const q = p.q?.trim() || undefined;

    // Multi-value filters arrive as CSV strings; normalise to sorted
    // arrays (sorted for stable cache-key hashing â€” mirrors /search/listings).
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
      colours: csvList(p.colours),
      materials: csvList(p.materials),
      priceMin,
      priceMax,
      includeSold: p.includeSold,
      sustainableOnly: p.sustainableOnly,
      acceptsOffers: p.acceptsOffers,
      freeDelivery: p.freeDelivery,
      minSellerRating: p.minSellerRating,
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
        colours: filterInput.colours,
        materials: filterInput.materials,
        priceMin,
        priceMax,
        includeSold: p.includeSold,
        sustainableOnly: p.sustainableOnly,
        acceptsOffers: p.acceptsOffers,
        freeDelivery: p.freeDelivery,
        minSellerRating: p.minSellerRating,
      },
    };

    // â”€â”€ Cache-first read with the same stale-while-revalidate grammar â”€â”€
    const cached = await getCachedPriceHistogram(redis, cacheParams);
    if (cached) {
      if (cached.stale) {
        // Serve the stale distribution and refresh in the background â€”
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
    // Fire-and-forget â€” identical to /search/listings' cache write.
    void setCachedPriceHistogram(redis, cacheParams, computed);
    return {
      ...computed,
      fromCache: false,
      responseTimeMs: Date.now() - startTime,
    };
  });

  // â”€â”€ Search analytics endpoint â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  app.get('/search/analytics', async () => {
    const { getSearchAnalytics } = await import('../lib/searchCache.js');
    const analytics = await getSearchAnalytics(redis, 5);
    return { ok: true, analytics };
  });

  // â”€â”€ Trending searches endpoint â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Real trending queries from the frequency tracker (Redis sorted set
  // populated by trackQueryFrequency on every /search/listings call).
  // Returns only queries that crossed the hot threshold in the current
  // window â€” an empty list means there is no real trend data, and clients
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
