import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import crypto from 'node:crypto';
import {
  extractImageFeatures,
  extractRemoteImageFeatures,
  computeSimilarity,
  mapWithConcurrency,
  type ImageFeatures,
  type NormalizedImageRegion,
} from '../lib/visualSimilarity.js';
import {
  rankCandidatesByUploadEmbedding,
  type UploadEmbeddingRanking,
} from '../lib/visualQueryEmbeddings.js';
import { resolveImageEncoder } from '../lib/mediaEmbeddings.js';
import { safeFetchMediaBuffer } from '../lib/safeRemoteMediaFetch.js';
import { loadListingMedia, listingMediaImageUrl } from '../lib/media/listingMediaProjection.js';
import type { RetrievalMeta, RetrievalFallbackReason } from '../lib/retrievalMeta.js';
import {
  REACH_LIMITED_MULTIPLIER,
  reachExcludedSql,
  reachJoinSql,
} from '../lib/sellerReach.js';
import logger from '../lib/logger.js';

type VisualSearchRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  /** Read-replica pool (falls back to primary when no replica is configured). */
  readDb: Pool;
};

/** R24/W26-G: a normalised region-of-interest rect on the query image. */
const visualSearchRegionSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.04).max(1),
    height: z.number().min(0.04).max(1),
  })
  .refine((r) => r.x + r.width <= 1.0001 && r.y + r.height <= 1.0001, {
    message: 'region must fit inside the image bounds',
  });

/** W26-G: cap on simultaneously selectable objects — keeps per-request
 *  feature-extraction fan-out bounded (one decode+extract per region). */
const MAX_OBJECT_REGIONS = 4;

const visualSearchBodySchema = z.object({
  imageUrl: z.string().url().optional(),
  imageBase64: z.string().optional(),
  query: z.string().trim().max(120).optional(),
  category: z.string().optional(),
  /**
   * W26-G repair (M1): per-object category union — pooled OR-wise with
   * `category` so a multi-object request widens the candidate pool to
   * every framed object's detected category instead of pinning it to the
   * primary object's chip.
   */
  categories: z
    .array(z.string().trim().min(1).max(80))
    .max(MAX_OBJECT_REGIONS)
    .optional(),
  brand: z.string().optional(),
  /** W26-G repair (M1): per-object brand union — OR-wise with `brand`. */
  brands: z
    .array(z.string().trim().min(1).max(80))
    .max(MAX_OBJECT_REGIONS)
    .optional(),
  size: z.string().optional(),
  condition: z.string().optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  /**
   * F08: Retrieval-scoped facet selections. Unlike a post-filter, facets are
   * applied inside the candidate SQL query so the candidate set itself
   * reflects the selection — matching rows beyond the recency-bounded
   * superset can surface, and an honest "no results" is returned when a
   * facet genuinely has no matches.
   *
   * Facet matching is honest text matching: a value matches when it appears
   * (case-insensitive, substring) in the listing title, description, brand,
   * or category. There is no dedicated colour/style column on `listings`,
   * and no image analysis is performed for facets.
   */
  facets: z
    .object({
      color: z.string().trim().min(1).max(60).optional(),
      /**
       * W26-G repair (M1): per-object colour union — pooled OR-wise with
       * `color` so each framed object's detected colour contributes a
       * candidate term rather than intersecting away secondary objects.
       */
      colors: z
        .array(z.string().trim().min(1).max(60))
        .max(MAX_OBJECT_REGIONS)
        .optional(),
      style: z.string().trim().min(1).max(60).optional(),
    })
    .optional(),
  /**
   * R24 region-of-interest: normalised crop rect ([0,1] fractions of the
   * query image) the user framed around the object they want to match.
   * Scoring then extracts features from that region instead of the whole
   * frame. Minimum 4% linear size — a sliver produces meaningless features.
   */
  region: visualSearchRegionSchema.optional(),
  /**
   * W26-G multi-object selection: one rect per detected/selected object.
   * Each region produces its own query feature set; an item's score is
   * its best match across regions and `objectScores`/`objectIndex`
   * annotate which object matched. `regions` wins when both fields are
   * sent; `region` stays supported for single-region callers (mobile).
   * An empty array means "no regions" — it is treated exactly like an
   * absent field (falls through to `region` / whole-image), not rejected.
   *
   * O27: facet scoping on multi-region requests is a *shared pool*
   * contract — `category`/`brand`/`facets.*` are member-visible filters
   * applied to the whole candidate pool regardless of which framed
   * object inspired them (the chips render as active filters). A
   * secondary object's detected facet values arrive via the plural
   * fields (`categories`/`brands`/`facets.colors`), which the backend
   * ORs into the pool; the server never derives per-region facets
   * itself, so singular fields on a multi-region request are honoured
   * as shared filters, not inferred to be region-1's.
   */
  regions: z
    .array(visualSearchRegionSchema)
    .max(MAX_OBJECT_REGIONS)
    .optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'similarity']).optional().default('similarity'),
  limit: z.coerce.number().int().min(1).max(100).optional().default(48),
});

/** Maximum base64 payload size (5 MB after encoding overhead). */
const MAX_BASE64_BYTES = 5 * 1024 * 1024;
/** How many candidate listings to score before ranking. */
const CANDIDATE_CAP = 60;
/** Concurrent image downloads during scoring — reduced from 8 to bound egress. */
const SCORING_CONCURRENCY = 4;
/**
 * W26-G: weight of the stored-embedding cosine when it blends with the
 * colour-histogram score for a covered candidate. The embedding is the
 * stronger signal (learned visual features vs. a colour heuristic) but
 * stays blended rather than absolute so identical-byte queries still
 * benefit from the colour leg's tiebreak resolution.
 */
const EMBEDDING_BLEND_WEIGHT = 0.65;

/**
 * O27: per-candidate retrieval provenance — which leg actually produced
 * this item's score. The response-level `similarityMethod` names the
 * highest-capability leg that contributed anywhere in the pool
 * ('media_embedding' as soon as one candidate was embedding-scored), so a
 * mixed response needs per-item truth: a consumer labelling a row must
 * not imply an embedding score that never happened for that item.
 *
 *   'media_embedding'           — a stored-embedding cosine contributed
 *                                 to the item's score (pure or blended
 *                                 with the colour leg, per
 *                                 EMBEDDING_BLEND_WEIGHT).
 *   'heuristic_color_features'  — colour-histogram score only; the item
 *                                 had no bound 'ready' embedding.
 *   'filter_only'               — the item surfaced on the shared query
 *                                 facets alone (no visual score — e.g. an
 *                                 undecodable candidate image), or the
 *                                 whole response ran without image
 *                                 scoring.
 */
type ItemMatchMethod =
  | 'media_embedding'
  | 'heuristic_color_features'
  | 'filter_only';

/**
 * F08: Canonical facet vocabularies for visual search. These mirror the
 * `COLOR_FACETS` / `STYLE_FACETS` lists in
 * `frontend/src/screens/VisualSearchScreen.tsx` — they are a request/response
 * contract, kept in sync deliberately so the response can report how many
 * candidates matched each facet value within the current filter scope.
 *
 * Facet values are matched as case-insensitive substrings against the
 * listing's title, description, brand and category (`FACET_SEARCHABLE_EXPR`).
 * This is honest text matching — the listings table has no colour/style
 * column and no image-derived facet data exists.
 */
const COLOR_FACET_VALUES = [
  'Black', 'White', 'Blue', 'Red', 'Green', 'Brown', 'Grey', 'Pink', 'Beige', 'Navy',
] as const;
const STYLE_FACET_VALUES = [
  'Vintage', 'Minimal', 'Streetwear', 'Y2K', 'Formal', 'Casual', 'Sportswear', 'Luxury',
] as const;

/**
 * The searchable text expression a facet value is matched against.
 * `concat_ws` skips NULL columns so a missing brand/category never produces
 * a NULL match result.
 */
const FACET_SEARCHABLE_EXPR = `concat_ws(' ', l.title, l.description, l.brand, l.category)`;

export interface VisualSearchFacetBucket {
  value: string;
  count: number;
}

export interface VisualSearchFacetMetadata {
  colors: VisualSearchFacetBucket[];
  styles: VisualSearchFacetBucket[];
}

/**
 * W26-G: server-derived refinement guides — the dominant facets of the
 * match pool itself, so the web refinement bar can offer chips grounded
 * in what actually matched rather than a static vocabulary. Counts are
 * computed over the candidate pool (the recency-bounded superset that
 * similarity ranking reorders), not the trimmed page — they describe
 * "what's in these results", which is what a refinement chip promises.
 */
export interface VisualSearchRefinementGuides {
  categories: VisualSearchFacetBucket[];
  brands: VisualSearchFacetBucket[];
  colors: VisualSearchFacetBucket[];
}

/** Max chips per guide dimension — enough to refine, short enough to scan. */
const REFINEMENT_GUIDE_LIMIT = 6;

function buildRefinementGuides(
  rows: readonly {
    category: string | null;
    brand: string | null;
    title: string;
    description: string | null;
  }[],
): VisualSearchRefinementGuides | null {
  if (rows.length === 0) return null;

  const countField = (
    key: 'category' | 'brand',
  ): VisualSearchFacetBucket[] => {
    const counts = new Map<string, { value: string; count: number }>();
    for (const row of rows) {
      const raw = row[key]?.trim();
      if (!raw) continue;
      const entry = counts.get(raw.toLowerCase()) ?? { value: raw, count: 0 };
      entry.count += 1;
      counts.set(raw.toLowerCase(), entry);
    }
    return [...counts.values()]
      .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
      .slice(0, REFINEMENT_GUIDE_LIMIT);
  };

  // Colour guides reuse the facet vocabulary's own matching rule — a
  // colour counts when the listing's searchable text names it (the same
  // substring semantics countFacetValues applies with ILIKE, evaluated
  // in-memory over the pool). No new matching semantics are invented here.
  const searchable = rows.map((row) =>
    [row.title, row.description, row.brand, row.category]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
  );
  const colors = COLOR_FACET_VALUES.map((value) => ({
    value,
    count: searchable.filter((text) => text.includes(value.toLowerCase()))
      .length,
  }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, REFINEMENT_GUIDE_LIMIT);

  const categories = countField('category');
  const brands = countField('brand');
  if (categories.length === 0 && brands.length === 0 && colors.length === 0) {
    return null;
  }
  return { categories, brands, colors };
}

/**
 * Merge a singular and a plural wire field into one trimmed,
 * case-insensitively deduped term list — W26-G repair (M1): multi-object
 * requests union each framed object's detected facet values rather than
 * constraining the pool to the primary object's chips.
 */
function dedupeTerms(terms: readonly (string | undefined | null)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const term of terms) {
    const value = term?.trim();
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/**
 * Count how many active listings match each facet value within a filter
 * scope. `scopeConditions`/`scopeArgs` must already be parameterised with
 * placeholders `$1..$n`; the per-value ILIKE patterns are appended starting
 * at `$n+1`. A single aggregate query with conditional `FILTER` counts
 * keeps this to one round-trip per facet dimension.
 */
async function countFacetValues(
  readDb: Pool,
  values: readonly string[],
  scopeConditions: string[],
  scopeArgs: unknown[],
): Promise<Record<string, number>> {
  if (values.length === 0) return {};
  const selectFragments = values.map(
    (_v, i) =>
      `COUNT(*) FILTER (WHERE ${FACET_SEARCHABLE_EXPR} ILIKE $${scopeArgs.length + i + 1})::int AS "f${i}"`,
  );
  const res = await readDb.query<Record<string, number | string>>(
    `
      SELECT ${selectFragments.join(', ')}
      FROM listings l
      ${reachJoinSql('reach_u', 'l.seller_id')}
      WHERE ${scopeConditions.join(' AND ')}
        ${reachExcludedSql('reach_u')}
    `,
    [...scopeArgs, ...values.map((v) => `%${v}%`)],
  );
  const row = res.rows[0] ?? {};
  const counts: Record<string, number> = {};
  values.forEach((v, i) => {
    counts[v] = Number(row[`f${i}`] ?? 0);
  });
  return counts;
}

/**
 * In-flight concurrency guard for visual search.
 *
 * Visual search is resource-intensive (image download + decode + per-candidate
 * scoring), so in addition to the per-route rate limit (10 req/min via
 * `@fastify/rate-limit`) we cap concurrent executions per user/IP. This is a
 * simple in-memory counter — sufficient for a single-process deployment and
 * intentionally not over-engineered. The counter is decremented in a
 * `finally` block so crashed handlers never leak slots.
 */
const VISUAL_SEARCH_MAX_CONCURRENT = 3;
const visualSearchInFlight = new Map<string, number>();

function resolveConcurrencyKey(request: FastifyRequest): string {
  // Prefer the authenticated user id when available so a logged-in user's
  // limit is stable across IP changes; fall back to the client IP otherwise.
  const userId = (request as FastifyRequest & { authUser?: { userId?: string } }).authUser?.userId;
  return userId ? `user:${userId}` : `ip:${request.ip}`;
}

function tryAcquireVisualSearchSlot(key: string): boolean {
  const current = visualSearchInFlight.get(key) ?? 0;
  if (current >= VISUAL_SEARCH_MAX_CONCURRENT) return false;
  visualSearchInFlight.set(key, current + 1);
  return true;
}

function releaseVisualSearchSlot(key: string): void {
  const current = visualSearchInFlight.get(key);
  if (current === undefined) return;
  if (current <= 1) {
    visualSearchInFlight.delete(key);
  } else {
    visualSearchInFlight.set(key, current - 1);
  }
}

/**
 * Decode the query image from the request payload into a Buffer.
 * Accepts raw base64 (with or without a data-URI prefix) or a remote URL.
 * Returns null when no image was supplied or validation fails.
 *
 * Security: remote URLs are fetched via `safeFetchMediaBuffer` which enforces
 * HTTPS, DNS/IP validation (SSRF prevention), redirect controls, byte caps,
 * and content-type/magic-bytes validation. Base64 payloads are capped at
 * MAX_BASE64_BYTES to prevent memory exhaustion.
 */
async function decodeQueryImage(
  payload: z.infer<typeof visualSearchBodySchema>,
): Promise<Buffer | null> {
  if (payload.imageBase64 && payload.imageBase64.trim().length > 0) {
    if (payload.imageBase64.length > MAX_BASE64_BYTES) {
      return null;
    }
    const stripped = payload.imageBase64.replace(/^data:[^;]+;base64,/, '');
    try {
      return Buffer.from(stripped, 'base64');
    } catch {
      return null;
    }
  }
  if (payload.imageUrl && payload.imageUrl.trim().length > 0) {
    const result = await safeFetchMediaBuffer(payload.imageUrl, {
      maxBytes: MAX_BASE64_BYTES,
    });
    return result?.buffer ?? null;
  }
  return null;
}

/**
 * Register the visual-search route on the Fastify instance:
 *   POST /visual-search — image-based product search
 *
 * Visual Search — honest heuristic implementation.
 *
 * When an image is supplied, the backend extracts a real colour-and-layout
 * feature vector from it (via sharp) and scores candidate listings by visual
 * similarity against their primary image. Results are ranked by similarity
 * and labelled with `similarityMethod: 'heuristic_color_features'` so the
 * frontend can describe the method truthfully. This is NOT an AI/ML model —
 * it is a deterministic colour-and-layout heuristic.
 *
 * W26-G + W28-E: the media-embedding leg ranks candidates on cosine
 * similarity to a query vector that is either a real request-time encoding
 * (when an encoder is registered via the W28-E seam and its lineage
 * matches the serving corpus) or the reused stored embedding of a
 * byte-identical media asset — `similarityMethod: 'media_embedding'` and
 * the `embeddingRanking` disclosure block report exactly which ran.
 * Uncovered candidates keep their colour-heuristic rank (see
 * lib/visualQueryEmbeddings.ts for the full contract).
 *
 * W26-G: `regions` (plural) frames multiple objects in one query — each
 * region scores independently and items carry per-object `objectScores` /
 * `objectIndex` annotations. Singular `region` remains supported.
 *
 * When no image is supplied (or it cannot be decoded), the route falls back
 * to a filtered SQL query and labels results `similarityMethod: 'filter_only'`
 * with `visualMatching: false`.
 */
export const registerVisualSearchRoutes = ({ app, db, readDb }: VisualSearchRouteDependencies): void => {
  app.post(
    '/visual-search',
    {
      // Visual search is substantially more expensive than regular search
      // (remote image download + decode + per-candidate feature scoring), so
      // it gets a stricter per-route rate limit than the global default.
      // See `@fastify/rate-limit` registration in index.ts for the baseline.
      config: {
        rateLimit: {
          max: 10,
          timeWindow: '1 minute',
        },
      },
    },
    async (request: FastifyRequest, reply: FastifyReply) => {
      // ── Concurrency guard (3 in-flight per user/IP) ───────────────────
      // Acquired before any heavy work and released in `finally` so a
      // crashed handler never leaks a slot.
      const concurrencyKey = resolveConcurrencyKey(request);
      if (!tryAcquireVisualSearchSlot(concurrencyKey)) {
        reply.code(429);
        return {
          ok: false,
          error: 'Too many concurrent visual search requests',
          retryAfterSeconds: 5,
        };
      }

      try {
        return await handleVisualSearch(request, reply, { db, readDb });
      } finally {
        releaseVisualSearchSlot(concurrencyKey);
      }
    },
  );
};

/**
 * Inner handler for POST /visual-search, extracted so the route wrapper can
 * enforce the concurrency guard around it via try/finally.
 */
async function handleVisualSearch(
  request: FastifyRequest,
  reply: FastifyReply,
  { db, readDb }: Omit<VisualSearchRouteDependencies, 'app'>,
) {
    const requestStartTime = Date.now();
    const payload = visualSearchBodySchema.parse(request.body ?? {});

    // Telemetry: record the request without storing the raw image URL.
    // A SHA-256 hash of the URL is stored instead so analytics can deduplicate
    // repeated queries without retaining a potentially sensitive URL that
    // could point to a user's personal photo. The expires_at column gives
    // the row a bounded lifetime for privacy compliance.
    if (payload.imageUrl) {
      try {
        const urlHash = crypto.createHash('sha256').update(payload.imageUrl).digest('hex');
        await db.query(
          `INSERT INTO visual_search_requests (id, image_url, created_at, expires_at)
           VALUES ($1, $2, NOW(), NOW() + INTERVAL '30 days')
           ON CONFLICT DO NOTHING`,
          [`vs_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`, urlHash]
        );
      } catch {
        // Telemetry is best-effort; never fail the request on it.
      }
    }

    // ── Build the filtered candidate set ────────────────────────────────
    // Base (non-facet) conditions are tracked separately so facet counts can
    // be scoped correctly: the count for each facet dimension is computed
    // under every other active filter EXCEPT that dimension itself — the
    // standard faceted-search convention that lets users see how many items
    // would match a different value in the same dimension.
    const baseConditions: string[] = ["l.status = 'active'"];
    const baseArgs: unknown[] = [];

    // W26-G repair (M1): singular + plural fields merge into one term
    // list. A single term keeps the original single-value predicate; a
    // union emits an ANY predicate so every framed object's detected
    // category/brand widens the pool instead of narrowing it.
    const categoryTerms = dedupeTerms([
      payload.category,
      ...(payload.categories ?? []),
    ]);
    if (categoryTerms.length === 1) {
      baseConditions.push(`l.category = $${baseArgs.length + 1}`);
      baseArgs.push(categoryTerms[0]);
    } else if (categoryTerms.length > 1) {
      baseConditions.push(`l.category = ANY($${baseArgs.length + 1}::text[])`);
      baseArgs.push(categoryTerms);
    }
    const brandTerms = dedupeTerms([payload.brand, ...(payload.brands ?? [])]);
    if (brandTerms.length === 1) {
      baseConditions.push(`l.brand ILIKE $${baseArgs.length + 1}`);
      baseArgs.push(`%${brandTerms[0]}%`);
    } else if (brandTerms.length > 1) {
      baseConditions.push(`l.brand ILIKE ANY($${baseArgs.length + 1}::text[])`);
      baseArgs.push(brandTerms.map((t) => `%${t}%`));
    }
    if (payload.size) {
      baseConditions.push(`l.size ILIKE $${baseArgs.length + 1}`);
      baseArgs.push(`%${payload.size}%`);
    }
    if (payload.condition) {
      baseConditions.push(`l.condition ILIKE $${baseArgs.length + 1}`);
      baseArgs.push(`%${payload.condition}%`);
    }
    if (payload.minPrice !== undefined) {
      baseConditions.push(`l.price_gbp >= $${baseArgs.length + 1}`);
      baseArgs.push(payload.minPrice);
    }
    if (payload.maxPrice !== undefined) {
      baseConditions.push(`l.price_gbp <= $${baseArgs.length + 1}`);
      baseArgs.push(payload.maxPrice);
    }
    if (payload.query) {
      baseConditions.push(
        `(l.title ILIKE $${baseArgs.length + 1} OR l.description ILIKE $${baseArgs.length + 1} OR l.brand ILIKE $${baseArgs.length + 1})`,
      );
      baseArgs.push(`%${payload.query}%`);
    }

    // F08: Facet selections are retrieval parameters, not post-filters.
    // They join the candidate WHERE clause so the SQL candidate set itself
    // is narrowed before the candidate cap and similarity ranking run.
    // W26-G repair (M1): `facets.color` + `facets.colors` merge into one
    // term list — a multi-object request unions each framed object's
    // detected colour so the pool widens (OR), never narrows.
    const colorFacets = dedupeTerms([
      payload.facets?.color,
      ...(payload.facets?.colors ?? []),
    ]);
    const styleFacet = payload.facets?.style?.trim() || undefined;

    // Appends the colour-facet predicate to a condition/arg set — one
    // term keeps the original single-value ILIKE; a union emits ILIKE ANY
    // over a single array parameter.
    const applyColorFacets = (conds: string[], condArgs: unknown[]): void => {
      if (colorFacets.length === 1) {
        conds.push(`${FACET_SEARCHABLE_EXPR} ILIKE $${condArgs.length + 1}`);
        condArgs.push(`%${colorFacets[0]}%`);
      } else if (colorFacets.length > 1) {
        conds.push(
          `${FACET_SEARCHABLE_EXPR} ILIKE ANY($${condArgs.length + 1}::text[])`,
        );
        condArgs.push(colorFacets.map((t) => `%${t}%`));
      }
    };

    const conditions = [...baseConditions];
    const args = [...baseArgs];
    applyColorFacets(conditions, args);
    if (styleFacet) {
      conditions.push(`${FACET_SEARCHABLE_EXPR} ILIKE $${args.length + 1}`);
      args.push(`%${styleFacet}%`);
    }

    // Candidate cap: fetch a bounded superset so similarity ranking has room
    // to reorder before trimming to the requested limit.
    const candidateCap = Math.min(CANDIDATE_CAP, Math.max(payload.limit * 3, 60));

    const result = await readDb.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      created_at: string;
      seller_username: string | null;
      seller_reach_state: string;
    }>(
      `
        SELECT
          l.id, l.seller_id, l.title, l.description, l.price_gbp, l.image_url,
          l.status, l.category, l.brand, l.size, l.condition, l.original_price_gbp, l.created_at,
          u.username AS seller_username,
          COALESCE(u.reach_state, 'normal') AS seller_reach_state
        FROM listings l
        LEFT JOIN users u ON u.id = l.seller_id
        WHERE ${conditions.join(' AND ')}
          ${reachExcludedSql('u')}
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT $${args.length + 1}
      `,
      [...args, candidateCap],
    );

    const candidateRows = result.rows;

    // F08: Facet metadata — kicked off after the candidate fetch so the
    // aggregate queries overlap the expensive image decode/scoring below.
    // - colour counts are scoped under every filter except the colour facet
    // - style counts are scoped under every filter except the style facet
    // - matchCount is the total under the full scope (all facets applied)
    const colorScopeConditions = [...baseConditions];
    const colorScopeArgs = [...baseArgs];
    if (styleFacet) {
      colorScopeConditions.push(`${FACET_SEARCHABLE_EXPR} ILIKE $${colorScopeArgs.length + 1}`);
      colorScopeArgs.push(`%${styleFacet}%`);
    }
    const styleScopeConditions = [...baseConditions];
    const styleScopeArgs = [...baseArgs];
    applyColorFacets(styleScopeConditions, styleScopeArgs);

    const facetMetaPromise = (async (): Promise<{
      facets: VisualSearchFacetMetadata;
      matchCount: number;
    } | null> => {
      try {
        const [colorCounts, styleCounts, matchRes] = await Promise.all([
          countFacetValues(readDb, COLOR_FACET_VALUES, colorScopeConditions, colorScopeArgs),
          countFacetValues(readDb, STYLE_FACET_VALUES, styleScopeConditions, styleScopeArgs),
          readDb.query<{ total: number | string }>(
            `SELECT COUNT(*)::int AS total
             FROM listings l
             ${reachJoinSql('reach_u', 'l.seller_id')}
             WHERE ${conditions.join(' AND ')}
               ${reachExcludedSql('reach_u')}`,
            args,
          ),
        ]);
        return {
          facets: {
            colors: COLOR_FACET_VALUES.map((v) => ({ value: v, count: colorCounts[v] ?? 0 })),
            styles: STYLE_FACET_VALUES.map((v) => ({ value: v, count: styleCounts[v] ?? 0 })),
          },
          matchCount: Number(matchRes.rows[0]?.total ?? 0),
        };
      } catch (err) {
        // Facet metadata is additive — a counting failure must never fail
        // the search itself. The response simply omits `facets`.
        logger.warn(
          { err: err instanceof Error ? err.message : String(err) },
          'visual_search.facet_count_failed',
        );
        return null;
      }
    })();

    // Resolve the primary image URL for each candidate (first listing_images
    // row, falling back to the legacy l.image_url column). The projected
    // media items are also reused below to serve `images`/`media` on the
    // response rows — a single media lookup covers both uses.
    const candidateIds = candidateRows.map((r) => r.id);
    const candidateMediaByListing = await loadListingMedia(readDb, candidateIds);

    const primaryImageByListing = new Map<string, string>();
    for (const [listingRowId, mediaItems] of candidateMediaByListing) {
      const primary = mediaItems[0];
      if (primary) {
        // Feature extraction fetches and decodes this URL — a video's uri is
        // an HLS playlist (undecodable text), so project the poster still.
        primaryImageByListing.set(listingRowId, listingMediaImageUrl(primary));
      }
    }
    for (const row of candidateRows) {
      if (!primaryImageByListing.has(row.id) && row.image_url) {
        primaryImageByListing.set(row.id, row.image_url);
      }
    }

    // ── Attempt real visual similarity scoring ───────────────────────────
    // W26-G multi-object: `regions` (plural) carries one rect per selected
    // object; `region` (singular) is the pre-W26 contract mobile still
    // sends. They resolve to one effective list — plural wins when both
    // arrive — and each region produces its own query feature set.
    const effectiveRegions: NormalizedImageRegion[] =
      payload.regions && payload.regions.length > 0
        ? payload.regions
        : payload.region
          ? [payload.region]
          : [];

    const queryBuffer = await decodeQueryImage(payload);
    let regionApplied = false;
    // One feature set per requested region — a degenerate crop falls back
    // to whole-image features inside the extractor, so the score it feeds
    // is still real. No regions → a single whole-image set, as before.
    // Entries stay index-aligned with `effectiveRegions` so per-object
    // scores can be attributed truthfully; a failed extraction leaves a
    // null slot rather than shifting the array.
    let queryFeatureSets: (ImageFeatures | null)[] = [];
    if (queryBuffer) {
      const targets: (NormalizedImageRegion | undefined)[] =
        effectiveRegions.length > 0 ? effectiveRegions : [undefined];
      queryFeatureSets = await Promise.all(
        targets.map(async (region) => {
          try {
            return await extractImageFeatures(queryBuffer, {
              region,
              // Truthful meta: the response only reports queryScope
              // 'region' when a crop actually ran — a degenerate region
              // falls back to whole-image scoring and must not be
              // claimed as ROI search.
              onRegionApplied: (applied) => {
                if (applied) regionApplied = true;
              },
            });
          } catch {
            return null;
          }
        }),
      );
    }

    const scoringFeatureSets = queryFeatureSets.filter(
      (f): f is ImageFeatures => f !== null,
    );
    const hasImageScoring = scoringFeatureSets.length > 0;

    // W26-G/W28-E embedding leg — whole-image queries ONLY. Stored
    // embeddings describe the whole asset they were generated from; a
    // cropped query has neither a stored vector nor a legitimately
    // croppable request-time encoding (the registered encoder embeds the
    // full upload), and anchoring one to the whole-frame bytes would
    // report a 'region' scope backed by an uncropped embedding. The leg
    // overlaps the histogram scoring below (lib/visualQueryEmbeddings.ts
    // documents the encoder seam + checksum-anchor fallback).
    const embeddingLegPromise: Promise<UploadEmbeddingRanking | null> =
      queryBuffer && effectiveRegions.length === 0
        ? rankCandidatesByUploadEmbedding(
            readDb,
            queryBuffer,
            candidateRows.map((r) => r.id),
          ).catch(() => null)
        : Promise.resolve(null);

    const imageSuppliedEarly = Boolean(payload.imageBase64?.trim() || payload.imageUrl?.trim());
    if (!hasImageScoring && imageSuppliedEarly) {
      logger.warn(
        {
          reason: 'image_decode_failed',
          hasBase64: Boolean(payload.imageBase64),
          hasImageUrl: Boolean(payload.imageUrl),
        },
        'visual_search.image_decode_failed',
      );
    }

    // Await the embedding leg kicked off alongside the histogram fetch —
    // it resolved while remote candidate images were downloading.
    const embeddingLeg = await embeddingLegPromise;
    const embeddingSimByListing = embeddingLeg?.similarityByListing;
    const embeddingScored =
      embeddingLeg?.status === 'scored' &&
      (embeddingSimByListing?.size ?? 0) > 0;

    type ScoredRow = (typeof candidateRows)[number] & {
      similarityScore: number | null;
      /** O27: which retrieval leg produced this item's score — the
       *  per-candidate truth behind the response-level similarityMethod. */
      matchMethod: ItemMatchMethod;
      /** W26-G: per-object scores aligned to the request's `regions`
       *  array — only populated for multi-object requests. */
      objectScores: (number | null)[] | null;
      /** Index into the request `regions` that produced the best score. */
      objectIndex: number | null;
    };

    let scoredRows: ScoredRow[];

    if (hasImageScoring || embeddingScored) {
      // Only histogram-score candidates that have a usable primary image,
      // and only when a query feature set exists to score against.
      const scoreableIndices: number[] = [];
      if (hasImageScoring) {
        for (let i = 0; i < candidateRows.length; i++) {
          const url = primaryImageByListing.get(candidateRows[i].id);
          if (url) scoreableIndices.push(i);
        }
      }

      const candidateFeatures =
        scoreableIndices.length > 0
          ? await mapWithConcurrency(
              scoreableIndices,
              SCORING_CONCURRENCY,
              async (idx) => {
                const url = primaryImageByListing.get(candidateRows[idx].id)!;
                return { idx, features: await extractRemoteImageFeatures(url) };
              },
            )
          : [];

      scoredRows = candidateRows.map((row) => ({
        ...row,
        similarityScore: null as number | null,
        // Until a leg scores the row it owes its place in the pool to the
        // shared query facets — 'filter_only', not a visual method.
        matchMethod: 'filter_only' as ItemMatchMethod,
        objectScores: null,
        objectIndex: null,
      }));

      // Histogram leg: each region's feature set contributes one score per
      // candidate; the item's colour score is its best match across
      // objects. Per-region scores ride along as `objectScores` when the
      // request selected more than one object.
      const multiObject = effectiveRegions.length > 1;
      const histScoreByIdx = new Map<number, number>();
      for (const entry of candidateFeatures) {
        if (!entry.features) continue;
        const regionScores = queryFeatureSets.map((qf) =>
          qf ? computeSimilarity(qf, entry.features as ImageFeatures) : null,
        );
        const scoredRegions = regionScores.filter(
          (s): s is number => s !== null,
        );
        if (scoredRegions.length === 0) continue;
        const best = Math.max(...scoredRegions);
        histScoreByIdx.set(entry.idx, best);
        if (multiObject) {
          scoredRows[entry.idx].objectScores = regionScores;
          scoredRows[entry.idx].objectIndex = regionScores.indexOf(best);
        }
      }

      for (let i = 0; i < scoredRows.length; i++) {
        const histScore = histScoreByIdx.get(i) ?? null;
        const embSim = embeddingSimByListing?.get(candidateRows[i].id);
        // W26-G blend: a stored-embedding cosine is the stronger signal
        // when the candidate is covered — colour features contribute a
        // tiebreak leg. Candidates with no 'ready' embedding keep their
        // pure histogram score (coverage is partial by construction —
        // nothing is silently dropped), and a candidate that could not be
        // histogram-scored still ranks on its embedding alone.
        let score: number | null;
        let matchMethod: ItemMatchMethod;
        if (embSim !== undefined) {
          // Covered candidates rank on the embedding cosine — blended
          // with the colour leg when a histogram score exists, or pure
          // when the candidate image couldn't be feature-extracted.
          score =
            histScore !== null
              ? EMBEDDING_BLEND_WEIGHT * embSim +
                (1 - EMBEDDING_BLEND_WEIGHT) * histScore
              : embSim;
          matchMethod = 'media_embedding';
        } else {
          score = histScore;
          matchMethod =
            histScore !== null ? 'heuristic_color_features' : 'filter_only';
        }
        if (score !== null) {
          scoredRows[i].matchMethod = matchMethod;
          // Reach demotion: 'limited' sellers keep 30% of scored
          // distribution (lib/sellerReach.ts); 'suspended' rows are already
          // excluded from the candidate set via reachExcludedSql.
          scoredRows[i].similarityScore =
            candidateRows[i].seller_reach_state === 'limited'
              ? score * REACH_LIMITED_MULTIPLIER
              : score;
        }
      }

      // Rank: scored candidates first (by similarity desc), unscored after.
      scoredRows.sort((a, b) => {
        const aScore = a.similarityScore ?? -1;
        const bScore = b.similarityScore ?? -1;
        if (bScore !== aScore) return bScore - aScore;
        // Tie-break by recency.
        return b.created_at.localeCompare(a.created_at);
      });
    } else {
      // No usable query image — fall back to filter-only ordering.
      const orderBy =
        payload.sort === 'price_asc'
          ? 'price_gbp ASC, id ASC'
          : payload.sort === 'price_desc'
            ? 'price_gbp DESC, id DESC'
            : 'created_at DESC, id DESC';
      // Re-query with the requested sort when no image scoring is possible.
      const fallback = await readDb.query<
        (typeof candidateRows)[number]
      >(
        `
          SELECT
            l.id, l.seller_id, l.title, l.description, l.price_gbp, l.image_url,
            l.status, l.category, l.brand, l.size, l.condition, l.original_price_gbp, l.created_at,
            u.username AS seller_username,
            COALESCE(u.reach_state, 'normal') AS seller_reach_state
          FROM listings l
          LEFT JOIN users u ON u.id = l.seller_id
          WHERE ${conditions.join(' AND ')}
            ${reachExcludedSql('u')}
          ORDER BY ${orderBy}
          LIMIT $${args.length + 1}
        `,
        [...args, payload.limit],
      );
      scoredRows = fallback.rows.map((row) => ({
        ...row,
        similarityScore: null,
        matchMethod: 'filter_only' as ItemMatchMethod,
        objectScores: null,
        objectIndex: null,
      }));
    }

    // Trim to the requested limit. Media rows were already loaded for the
    // full candidate set above — reuse that map instead of re-querying.
    const trimmed = scoredRows.slice(0, payload.limit);

    const imagesByListing = new Map<string, string[]>();
    for (const [listingRowId, mediaItems] of candidateMediaByListing) {
      imagesByListing.set(listingRowId, mediaItems.map(listingMediaImageUrl));
    }

    // O27: the response-level method names the highest-capability leg that
    // scored ≥1 candidate — 'media_embedding' as soon as one item carried
    // an embedding cosine. It is a pool-level claim, not a per-item one:
    // uncovered candidates keep heuristic scores and pool rows no leg
    // scored surfaced on the shared facets alone. Per-item `matchMethod`
    // on each result row carries the authoritative per-candidate truth,
    // and embeddingRanking.{scoredCandidates,candidateCount} exposes the
    // coverage fraction numerically.
    const similarityMethod: RetrievalMeta['method'] = embeddingScored
      ? 'media_embedding'
      : hasImageScoring
        ? 'heuristic_color_features'
        : 'filter_only';
    const visualMatching = hasImageScoring || embeddingScored;

    // Honest retrieval metadata. The method is the highest-capability leg
    // that actually produced scores: 'media_embedding' only when
    // stored-embedding cosine scored ≥1 candidate (coverage may be
    // partial — see each item's matchMethod), 'heuristic_color_features'
    // for the colour-and-layout heuristic, or 'filter_only' when no image
    // scoring ran. embedderConfigured is now live (W28-E): true only when an
    // image encoder actually resolved through the seam — it stays false
    // even on a scored media_embedding path when the query vector was
    // checksum-anchored with no encoder present. The fallbackReason
    // discloses why image scoring did not run so clients never imply
    // visual matching happened.
    const imageSupplied = Boolean(payload.imageBase64?.trim() || payload.imageUrl?.trim());
    const visualFallbackReason: RetrievalFallbackReason | undefined = visualMatching
      ? undefined
      : imageSupplied
        ? 'image_decode_failed'
        : 'no_image_supplied';
    const retrievalMeta: RetrievalMeta = {
      method: similarityMethod,
      fallbackReason: visualFallbackReason,
      embedderConfigured: resolveImageEncoder() !== null,
      // R24: disclose whether the supplied ROI actually cropped the query —
      // 'region' only when the extract ran, 'whole_image' when no region
      // was supplied or every crop was degenerate.
      queryScope: regionApplied ? 'region' : 'whole_image',
    };

    // W26-G: honest disclosure of the media-embedding leg — present
    // whenever a query image was supplied so clients can see exactly why
    // embedding ranking did or did not contribute.
    const embeddingRanking = queryBuffer
      ? {
          status:
            effectiveRegions.length > 0
              ? ('skipped_region_scope' as const)
              : (embeddingLeg?.status ?? 'unavailable'),
          scoredCandidates: embeddingLeg?.scoredCandidates ?? 0,
          // O27: the denominator for scoredCandidates — the candidate-pool
          // size, so clients can state coverage ("3 of 60") without
          // parsing the prose `note`. Still the honest denominator on a
          // skipped leg: 0 of N candidates were embedding-scored.
          candidateCount: candidateRows.length,
          ...(embeddingLeg?.method ? { method: embeddingLeg.method } : {}),
          ...(embeddingLeg?.degraded
            ? { degraded: true, degradedReason: embeddingLeg.degradedReason }
            : {}),
          // W28-E: disclose how the query vector was obtained and what the
          // encoder seam did — 'encoder' vs 'checksum_reuse' keeps a real
          // request-time encoding distinguishable from byte-identical
          // reuse on the wire.
          ...(embeddingLeg?.queryVectorSource
            ? { queryVectorSource: embeddingLeg.queryVectorSource }
            : {}),
          ...(embeddingLeg?.encoderStatus
            ? { encoderStatus: embeddingLeg.encoderStatus }
            : {}),
        }
      : undefined;

    // W26-G: refinement guides — dominant facets of the candidate pool,
    // so the client's refinement bar can offer chips grounded in what
    // actually matched. Computed over candidateRows (the match pool), not
    // the trimmed page.
    const refinementGuides = buildRefinementGuides(candidateRows);

    // F08: Await the facet-count aggregates kicked off alongside the
    // candidate fetch. `facets`/`matchCount` are omitted only if counting
    // failed — the search result itself is never blocked on them.
    const facetMeta = await facetMetaPromise;

    logger.info(
      {
        method: similarityMethod,
        visualMatching,
        candidateCount: candidateRows.length,
        resultCount: trimmed.length,
        matchCount: facetMeta?.matchCount ?? null,
        colorFacets: colorFacets.length > 0 ? colorFacets : null,
        styleFacet: styleFacet ?? null,
        hasImage: imageSupplied,
        fallbackReason: visualFallbackReason ?? null,
        regionCount: effectiveRegions.length,
        embeddingStatus: embeddingRanking?.status ?? null,
        embeddingScoredCandidates: embeddingLeg?.scoredCandidates ?? 0,
        latencyMs: Date.now() - requestStartTime,
        // Never log the raw image URL or base64 — only the hash if present
        imageUrlHash: payload.imageUrl
          ? crypto.createHash('sha256').update(payload.imageUrl).digest('hex').slice(0, 12)
          : null,
      },
      'visual_search.request_completed',
    );

    reply.code(200);
    return {
      ok: true,
      runtimeAvailable: true,
      // Truthful flag: true only when real visual feature scoring ran.
      visualMatching,
      similarityMethod,
      retrievalMeta,
      // The note only claims a blend when the histogram leg actually
      // contributed (repair N1), and names the embedding coverage so a
      // response-wide 'media_embedding' method never overstates how many
      // candidates the leg scored (repair L1).
      note: embeddingScored
        ? hasImageScoring
          ? `Results ranked by stored image embeddings blended with colour similarity — ${embeddingLeg?.scoredCandidates ?? 0} of ${candidateRows.length} candidates have embeddings; the rest keep their heuristic rank.`
          : `Results ranked by stored image embeddings — ${embeddingLeg?.scoredCandidates ?? 0} of ${candidateRows.length} candidates have embeddings; the rest are unranked.`
        : hasImageScoring
          ? 'Results ranked by colour & layout similarity (heuristic, not AI).'
          : 'No usable image supplied — results are matched by category, brand, and description.',
      // F08: Facet metadata. `facets` reports how many candidates matched
      // each facet value within the opposite-facet scope; `matchCount` is
      // the total number of listings matching the full filter scope before
      // the candidate cap / limit trim — so the UI can report honest counts.
      ...(facetMeta
        ? { facets: facetMeta.facets, matchCount: facetMeta.matchCount }
        : {}),
      ...(refinementGuides ? { refinementGuides } : {}),
      ...(embeddingRanking ? { embeddingRanking } : {}),
      items: trimmed.map((row) => ({
        id: row.id,
        sellerId: row.seller_id,
        title: row.title,
        description: row.description,
        priceGbp: Number(row.price_gbp),
        imageUrl: row.image_url,
        images: imagesByListing.get(row.id) ?? (row.image_url ? [row.image_url] : []),
        media: candidateMediaByListing.get(row.id) ?? [],
        status: row.status,
        category: row.category,
        brand: row.brand,
        size: row.size,
        condition: row.condition,
        originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
        createdAt: row.created_at,
        similarityScore: row.similarityScore,
        // O27: per-candidate retrieval truth — which leg produced this
        // item's score. The response-level similarityMethod stays
        // pool-level ('media_embedding' when ≥1 item was embedding-scored)
        // for contract compatibility; consumers labelling a row's
        // provenance must read this field.
        matchMethod: row.matchMethod,
        // W26-G: per-object annotation for multi-region requests —
        // objectScores aligns to the request `regions` array (null where
        // the item couldn't be scored under that object); objectIndex is
        // the region that produced the item's best score.
        ...(row.objectScores ? { objectScores: row.objectScores } : {}),
        ...(row.objectIndex !== null ? { objectIndex: row.objectIndex } : {}),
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
