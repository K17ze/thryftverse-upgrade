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
import { reachExcludedSql, reachRankMultiplierExpr } from '../lib/sellerReach.js';
import { categoryAliasTerms, categoryAliasTermsMany } from '../lib/taxonomyValidation.js';
import {
  blendPromotedIntoResults,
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

// pg_trgm fallback tuning (migration 298). The `%` operator respects
// pg_trgm.similarity_threshold (default 0.3); the explicit similarity()
// predicates widen the net slightly below that so near-miss titles and
// brands still surface. Trigrams are only meaningful at 3+ characters —
// below that similarity() returns garbage, so short queries stay on the
// substring-only fallback.
const TRGM_MIN_QUERY_LENGTH = 3;
const TRGM_TITLE_THRESHOLD = 0.2;
const TRGM_BRAND_THRESHOLD = 0.25;

/**
 * Word-boundary match for the short categorical columns (brand, category,
 * size, condition). Raw `POSITION(q IN field)` substring matching let an
 * infix query land inside a larger token — 'men' matched category
 * 'women' and 'tote' matched brand 'Toteme'. Controlled-vocabulary
 * columns instead require the folded query to occur delimited by word
 * boundaries on both ends (`\m`…`\M`), tolerating a trailing 's'/'es'
 * plural so 'bag' still reaches category 'bags' and 'watch' reaches
 * 'watches'. `h&m` still reaches 'H&M' (the '&' is a literal).
 *
 * The query side is regexp-escaped inline before the anchors are
 * concatenated — metacharacters in q ('.*', '(', '[') can only match
 * literally, so a hostile or malformed q cannot widen the leg. The
 * query text stays a bound $-parameter throughout; nothing is
 * interpolated into the SQL.
 *
 * Title and description keep POSITION substring legs: long-text fields
 * legitimately match infix ('crew' inside 'crewneck').
 */
const categoricalWordMatch = (columnSql: string, queryParam: string): string =>
  `f_unaccent(lower(COALESCE(${columnSql}, ''))) ~* ('\\m' || ` +
  `regexp_replace(f_unaccent(lower(${queryParam})), ` +
  `'([.\\\\^$*+?()\\[\\]{}|])', '\\\\\\1', 'g')` +
  ` || '(e?s)?\\M')`;

const searchListingsQuerySchema = z.object({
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
  includeSold: z.coerce.boolean().optional().default(false),
  sustainableOnly: z.coerce.boolean().optional().default(false),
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
): Promise<Omit<CachedSearchResult, 'cachedAt' | 'fromCache' | 'stale'>> {
  const offset = (page - 1) * limit;

  // Build dynamic WHERE clause for filters
  const filterConditions: string[] = [];
  const filterArgs: unknown[] = [];
  let filterIdx = 2; // $1 is the query text

  if (categories && categories.length > 0) {
    // The filter sheet's multi-select — expanded through the taxonomy
    // alias map so node ids, display keys and stored display names all
    // resolve (l.category is mixed-vocabulary across clients).
    filterConditions.push(`LOWER(l.category) = ANY($${filterIdx++})`);
    filterArgs.push(await categoryAliasTermsMany(dbPool, categories));
  } else if (category) {
    // Single-select — same alias resolution so a route slug ('hobbies')
    // matches rows stored under the display name ('Hobbies & collectables').
    filterConditions.push(`LOWER(l.category) = ANY($${filterIdx++})`);
    filterArgs.push(await categoryAliasTerms(dbPool, category));
  }
  if (conditions && conditions.length > 0) {
    filterConditions.push(`l.condition = ANY($${filterIdx++})`);
    filterArgs.push(conditions);
  } else if (condition) {
    filterConditions.push(`l.condition = $${filterIdx++}`);
    filterArgs.push(condition);
  }
  if (size) {
    filterConditions.push(`l.size = $${filterIdx++}`);
    filterArgs.push(size);
  }
  if (brands && brands.length > 0) {
    filterConditions.push(`l.brand = ANY($${filterIdx++})`);
    filterArgs.push(brands);
  }
  if (sizes && sizes.length > 0) {
    filterConditions.push(`l.size = ANY($${filterIdx++})`);
    filterArgs.push(sizes);
  }
  if (priceMin !== undefined) {
    filterConditions.push(`l.price_gbp >= $${filterIdx++}`);
    filterArgs.push(priceMin);
  }
  if (priceMax !== undefined) {
    filterConditions.push(`l.price_gbp <= $${filterIdx++}`);
    filterArgs.push(priceMax);
  }
  if (sustainableOnly) {
    filterConditions.push(`l.sustainability_grade IN ('A', 'B')`);
  }

  const filterClause = filterConditions.length > 0
    ? `AND ${filterConditions.join(' AND ')}`
    : '';

  // Status scope — 'Sold items' widens the match to the sold ledger;
  // sponsored slots keep their own active-only contract regardless.
  const statusClause = includeSold
    ? `l.status IN ('active', 'sold')`
    : `l.status = 'active'`;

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
        live_a.ends_at AS auction_ends_at,
        live_a.bid_count AS auction_bid_count,
        live_a.current_bid_gbp AS auction_current_bid_gbp${extraSelects.length ? `, ${extraSelects.join(', ')}` : ''}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
      ${extraJoins.join('\n      ')}
      WHERE ${statusClause}
        AND (
          l.search_vector @@ websearch_to_tsquery('simple', f_unaccent($1))
          OR ${categoricalWordMatch('l.brand', '$1')}
          OR ${categoricalWordMatch('l.category', '$1')}
          OR ${categoricalWordMatch('l.size', '$1')}
          OR ${categoricalWordMatch('l.condition', '$1')}
        )
        ${reachExcludedSql('u')}
        ${filterClause}
      ORDER BY ${orderBy}
      LIMIT $${filterIdx} OFFSET $${filterIdx + 1}
    `,
    [q, ...filterArgs, limit, offset]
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
      WHERE ${statusClause}
        AND (
          l.search_vector @@ websearch_to_tsquery('simple', f_unaccent($1))
          OR ${categoricalWordMatch('l.brand', '$1')}
          OR ${categoricalWordMatch('l.category', '$1')}
          OR ${categoricalWordMatch('l.size', '$1')}
          OR ${categoricalWordMatch('l.condition', '$1')}
        )
        ${reachExcludedSql('u')}
        ${filterClause}
    `,
    [q, ...filterArgs]
  );
  const total = countResult.rows[0]?.total ?? 0;

  if (result.rowCount && result.rowCount > 0) {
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
  const trgmClause = useTrgmFallback
    ? `
          OR f_unaccent(l.title) % f_unaccent($1)
          OR similarity(f_unaccent(l.title), f_unaccent($1)) > ${TRGM_TITLE_THRESHOLD}
          OR f_unaccent(COALESCE(l.brand, '')) % f_unaccent($1)
          OR similarity(f_unaccent(COALESCE(l.brand, '')), f_unaccent($1)) > ${TRGM_BRAND_THRESHOLD}`
    : '';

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
    auction_ends_at?: string | null;
    auction_bid_count?: number | null;
    auction_current_bid_gbp?: number | string | null;
  }>(
    `
      SELECT l.id, l.seller_id, l.title, l.description, l.price_gbp::text, l.image_url, l.created_at::text,
        u.username AS seller_username,
        l.brand, l.size, l.condition, l.category,
        l.shipping_method, l.shipping_payer,
        live_a.ends_at AS auction_ends_at,
        live_a.bid_count AS auction_bid_count,
        live_a.current_bid_gbp AS auction_current_bid_gbp${extraSelects.length ? `, ${extraSelects.join(', ')}` : ''}
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      LEFT JOIN auctions live_a ON live_a.listing_id = l.id AND live_a.status = 'live'
      ${extraJoins.join('\n      ')}
      WHERE ${statusClause}
        AND (
          POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title))) > 0
          OR POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.description))) > 0
          OR ${categoricalWordMatch('l.brand', '$1')}
          OR ${categoricalWordMatch('l.category', '$1')}
          OR ${categoricalWordMatch('l.size', '$1')}
          OR ${categoricalWordMatch('l.condition', '$1')}${trgmClause}
        )
        ${reachExcludedSql('u')}
        ${filterClause}
      ORDER BY ${fallbackOrderBy}
      LIMIT $${filterIdx} OFFSET $${filterIdx + 1}
    `,
    [q, ...filterArgs, limit, offset]
  );

  // Same honest count for the fallback path — its WHERE is the substring
  // (+trigram) predicate, so it is counted separately.
  const fallbackCountResult = await dbPool.query<{ total: number }>(
    `
      SELECT COUNT(DISTINCT l.id)::int AS total
      FROM listings l
      LEFT JOIN users u ON u.id = l.seller_id
      ${extraJoins.join('\n      ')}
      WHERE ${statusClause}
        AND (
          POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.title))) > 0
          OR POSITION(f_unaccent(lower($1)) IN f_unaccent(lower(l.description))) > 0
          OR ${categoricalWordMatch('l.brand', '$1')}
          OR ${categoricalWordMatch('l.category', '$1')}
          OR ${categoricalWordMatch('l.size', '$1')}
          OR ${categoricalWordMatch('l.condition', '$1')}${trgmClause}
        )
        ${reachExcludedSql('u')}
        ${filterClause}
    `,
    [q, ...filterArgs]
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
  includeSold: z.coerce.boolean().optional().default(false),
  sustainableOnly: z.coerce.boolean().optional().default(false),
  /** Requested bucket count — the plan clamps it to ≤ 30 regardless. */
  buckets: z.coerce.number().int().min(1).max(120).default(20),
});

type HistogramMatchLeg = 'primary' | 'fallback' | 'browse';

interface PriceHistogramFilterInput {
  q?: string;
  category?: string;
  categories?: string[];
  subcategory?: string;
  brand?: string;
  brands?: string[];
  size?: string;
  sizes?: string[];
  condition?: string;
  conditions?: string[];
  priceMin?: number;
  priceMax?: number;
  includeSold: boolean;
  sustainableOnly: boolean;
}

/**
 * Build the WHERE conditions + bound args for one histogram leg — the same
 * predicates the parent endpoint applies for each dimension:
 *   'primary'  — /search/listings' FTS + substring match
 *   'fallback' — its trgm/substring zero-result leg (same thresholds)
 *   'browse'   — GET /listings' ILIKE match
 * Structured facets differ subtly between the two parents (search matches
 * brand/size/condition exactly, browse substring-matches); `mode` selects
 * which grammar the leg runs under.
 */
async function histogramWhere(
  dbPool: Pool,
  leg: HistogramMatchLeg,
  mode: 'search' | 'browse',
  f: PriceHistogramFilterInput,
): Promise<{ conditions: string[]; args: unknown[] }> {
  const conditions: string[] = [
    f.includeSold ? `l.status IN ('active', 'sold')` : `l.status = 'active'`,
  ];
  const args: unknown[] = [];
  const bind = (v: unknown) => {
    args.push(v);
    return `$${args.length}`;
  };

  if (f.q) {
    if (leg === 'primary') {
      const i = bind(f.q);
      // Same compound match as computeSearchResults' primary query —
      // FTS over the folded vector plus infix checks on the metadata
      // columns the tsvector doesn't weight well.
      conditions.push(`(
          l.search_vector @@ websearch_to_tsquery('simple', f_unaccent(${i}))
          OR ${categoricalWordMatch('l.brand', i)}
          OR ${categoricalWordMatch('l.category', i)}
          OR ${categoricalWordMatch('l.size', i)}
          OR ${categoricalWordMatch('l.condition', i)}
        )`);
    } else if (leg === 'fallback') {
      const i = bind(f.q);
      // The zero-result leg: substring matching on the long-text columns
      // plus word-boundary matching on the categorical columns, plus —
      // at 3+ chars only — pg_trgm similarity on title/brand (same
      // thresholds as computeSearchResults; shorter strings make
      // trigrams garbage).
      const trgmClause =
        f.q.trim().length >= TRGM_MIN_QUERY_LENGTH
          ? `
          OR f_unaccent(l.title) % f_unaccent(${i})
          OR similarity(f_unaccent(l.title), f_unaccent(${i})) > ${TRGM_TITLE_THRESHOLD}
          OR f_unaccent(COALESCE(l.brand, '')) % f_unaccent(${i})
          OR similarity(f_unaccent(COALESCE(l.brand, '')), f_unaccent(${i})) > ${TRGM_BRAND_THRESHOLD}`
          : '';
      conditions.push(`(
          POSITION(f_unaccent(lower(${i})) IN f_unaccent(lower(l.title))) > 0
          OR POSITION(f_unaccent(lower(${i})) IN f_unaccent(lower(l.description))) > 0
          OR ${categoricalWordMatch('l.brand', i)}
          OR ${categoricalWordMatch('l.category', i)}
          OR ${categoricalWordMatch('l.size', i)}
          OR ${categoricalWordMatch('l.condition', i)}${trgmClause}
        )`);
    } else {
      const i = bind(`%${f.q}%`);
      // GET /listings' match predicate — plain ILIKE over the four
      // searchable columns (browse mode, q ≥ 1).
      conditions.push(`(
          l.title ILIKE ${i}
          OR COALESCE(l.description, '') ILIKE ${i}
          OR COALESCE(l.brand, '') ILIKE ${i}
          OR COALESCE(l.category, '') ILIKE ${i}
        )`);
    }
  }

  if (f.categories && f.categories.length > 0) {
    conditions.push(`LOWER(l.category) = ANY(${bind(await categoryAliasTermsMany(dbPool, f.categories))})`);
  } else if (f.category) {
    conditions.push(`LOWER(l.category) = ANY(${bind(await categoryAliasTerms(dbPool, f.category))})`);
  }
  if (f.subcategory) {
    const subTerms = await categoryAliasTerms(dbPool, f.subcategory);
    conditions.push(`l.subcategory ILIKE ANY(${bind(subTerms.map((t) => `%${t}%`))})`);
  }
  if (f.brands && f.brands.length > 0) {
    // Search matches the stored brand exactly; browse substring-matches.
    conditions.push(
      mode === 'search'
        ? `l.brand = ANY(${bind(f.brands)})`
        : `l.brand ILIKE ANY(${bind(f.brands.map((b) => `%${b}%`))})`,
    );
  } else if (f.brand) {
    conditions.push(`l.brand ILIKE ${bind(`%${f.brand}%`)}`);
  }
  if (f.sizes && f.sizes.length > 0) {
    conditions.push(
      mode === 'search'
        ? `l.size = ANY(${bind(f.sizes)})`
        : `l.size ILIKE ANY(${bind(f.sizes.map((s) => `%${s}%`))})`,
    );
  } else if (f.size) {
    conditions.push(
      mode === 'search'
        ? `l.size = ${bind(f.size)}`
        : `l.size ILIKE ${bind(`%${f.size}%`)}`,
    );
  }
  if (f.conditions && f.conditions.length > 0) {
    conditions.push(`l.condition = ANY(${bind(f.conditions)})`);
  } else if (f.condition) {
    conditions.push(
      mode === 'search'
        ? `l.condition = ${bind(f.condition)}`
        : `l.condition ILIKE ${bind(`%${f.condition}%`)}`,
    );
  }
  if (f.priceMin !== undefined) {
    conditions.push(`l.price_gbp >= ${bind(f.priceMin)}`);
  }
  if (f.priceMax !== undefined) {
    conditions.push(`l.price_gbp <= ${bind(f.priceMax)}`);
  }
  if (f.sustainableOnly) {
    conditions.push(`l.sustainability_grade IN ('A', 'B')`);
  }
  return { conditions, args };
}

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
  const mode: 'search' | 'browse' = q && q.length >= 2 ? 'search' : 'browse';
  const legs: HistogramMatchLeg[] =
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
    const { conditions, args } = await histogramWhere(dbPool, leg, mode, {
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
       WHERE ${conditions.join(' AND ')}
         ${reachExcludedSql('u')}`,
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
         ${reachExcludedSql('u')}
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
      const blended = blendPromotedIntoResults(items, promotedItems);

      void recordPromotionImpressions(
        db,
        placements.map((p) => ({ promotionId: p.promotionId, listingId: p.listing.id })),
        viewerId,
        'search',
      ).catch((impressionErr) =>
        request.log.warn({ err: impressionErr }, 'promotion impression logging failed'),
      );

      return blended;
    } catch (promotionErr) {
      request.log.warn({ err: promotionErr }, 'promoted slot blending failed for /search/listings');
      return items;
    }
  };

  app.get('/search/listings', async (request) => {
    const { q, limit, category, condition, size, categories, conditions, brands, sizes, priceMin, priceMax, includeSold, sustainableOnly, sort, page } =
      searchListingsQuerySchema.parse(request.query);
    const searchPolicyVersion = 'listing-search-postgres-v3.1';
    const startTime = Date.now();

    // Multi-value filters arrive as CSV strings; normalize to sorted
    // arrays (sorted for stable cache-key hashing).
    const brandList = brands ? brands.split(',').map((b) => b.trim()).filter(Boolean).sort() : undefined;
    const sizeList = sizes ? sizes.split(',').map((s) => s.trim()).filter(Boolean).sort() : undefined;
    const categoryList = categories ? categories.split(',').map((c) => c.trim()).filter(Boolean).sort() : undefined;
    const conditionList = conditions ? conditions.split(',').map((c) => c.trim()).filter(Boolean).sort() : undefined;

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
        searchPolicyVersion, sustainableOnly, categoryList, conditionList, includeSold,
      );
      await setCachedSearchResult(redis, cacheParams, freshResult);
    };

    const cached = await getCachedOrRevalidate(redis, cacheParams, revalidate);
    if (cached) {
      const responseTimeMs = Date.now() - startTime;
      const zeroResults = cached.items.length === 0;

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
      searchPolicyVersion, sustainableOnly, categoryList, conditionList, includeSold,
    );

    const responseTimeMs = Date.now() - startTime;
    const zeroResults = computed.items.length === 0;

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
    const csvList = (raw?: string) =>
      raw ? raw.split(',').map((v) => v.trim()).filter(Boolean).sort() : undefined;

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
    };

    const cacheParams: PriceHistogramQueryParams = {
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
