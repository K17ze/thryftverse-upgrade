import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { z } from 'zod';
import { createSearchAdapter, type SearchQuery, type SearchBackend } from '../lib/searchAdapter.js';
import {
  configureSearchIndex,
  reindexListingsBlueGreen,
  syncListingsToSearchIndex,
} from '../lib/searchSync.js';
import { semanticSearch, checkEmbedderReadiness } from '../lib/vectorSearch.js';
import {
  getCachedAutocomplete,
  setCachedAutocomplete,
  type AutocompleteSuggestion,
} from '../lib/searchCache.js';
import type { RetrievalMeta } from '../lib/retrievalMeta.js';
// The private-profile privacy policy is the shared gate authority
// (lib/socialPrivacyGate.ts, owned by the profile surface) — the boards
// scope must honour the same gate as GET /moodboards so a private-profile
// creator's boards cannot be found through search.
import { privateProfileGateConditionSql } from '../lib/socialPrivacyGate.js';

type ApiError = Error & { code: string; statusCode?: number };

type CreateApiError = (code: string, message: string, details?: Record<string, unknown>) => ApiError;

type ResolveAuthenticatedUserId = (
  request: FastifyRequest,
  requestedUserId?: string,
) => string;

type ServeMode = 'personalized' | 'degraded_lexical' | 'cold_start';

function deriveServeMode(
  backend: SearchBackend,
  embedderReady: boolean,
  method: RetrievalMeta['method'],
  degraded?: boolean,
): ServeMode {
  if (degraded) {
    // A configured shared backend is down and the adapter is serving the
    // process-local fallback — that is degraded lexical serving, not a
    // personalization cold start.
    return 'degraded_lexical';
  }
  if (backend === 'in_memory' || backend === 'elasticsearch_placeholder') {
    return 'cold_start';
  }
  if (backend === 'meilisearch' && embedderReady && method === 'hybrid') {
    return 'personalized';
  }
  return 'degraded_lexical';
}

type SearchRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  /** Suggestion cache for GET /search/autocomplete — required so the
   *  typeahead's settled keystrokes are served from Redis instead of the
   *  adapter + corroboration query every time. */
  redis: Redis;
  createApiError: CreateApiError;
  resolveAuthenticatedUserId: ResolveAuthenticatedUserId;
};

const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(120),
  /**
   * Result scope. 'items' (default) is the legacy adapter-backed listing
   * search — its response shape is unchanged. 'people' and 'boards' are
   * served by postgres (users / moodboards are not indexed in Meilisearch —
   * only the listings index exists — so they use the same ILIKE matching as
   * /users/search and /moodboards?q=). 'all' fuses all three scopes into one
   * ranked `results` list via reciprocal rank fusion.
   */
  scope: z.enum(['items', 'people', 'boards', 'all']).default('items'),
  category: z.string().min(1).optional(),
  condition: z.string().min(1).optional(),
  size: z.string().min(1).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  // eBay "Accepts offers" — listings.accepts_offers (migration 378). Item
  // scope only; inert for people/boards like the other item filters.
  acceptsOffers: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  // The upper bound is enforced in the handler (SEARCH_MAX_OFFSET) instead of
  // here so the 400 names the ceiling and a code instead of surfacing the
  // generic zod shape error the client cannot interpret.
  offset: z.coerce.number().int().min(0).default(0),
});

const autocompleteSchema = z.object({
  q: z.string().trim().min(1).max(120),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

const semanticSearchSchema = z.object({
  query: z.string().trim().min(1).max(120),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  filters: z.record(z.string(), z.unknown()).optional(),
});

// ── Pagination contract ───────────────────────────────────────────────────────
// The item leg is adapter-backed: the adapter is queried from offset 0 into a
// bounded over-fetch window, every hit is re-checked against live listings,
// and only then is the requested page sliced out. That window is finite, so an
// offset past SEARCH_MAX_OFFSET cannot be served — before this guard the route
// accepted such offsets and returned an empty page even when the catalogue
// had matches, silently pretending the result set had ended. Deeper offsets
// are now an explicit 400 (OFFSET_TOO_LARGE) that names the ceiling.
//
// The ceiling is (max offset + max page + the 50-row safety margin the live
// re-check can consume), so any offset/limit pair inside the contract always
// has a full fetched window to slice the page from.
//
// The ceiling applies to every scope, including the postgres people/boards
// legs that could technically page deeper, so one number describes the whole
// endpoint instead of a per-scope contract a client cannot discover.
const SEARCH_MAX_OFFSET = 150;
const SEARCH_MAX_LIMIT = 100; // must mirror searchQuerySchema's limit max
const SEARCH_FETCH_MARGIN = 50;
const SEARCH_FETCH_CEILING =
  SEARCH_MAX_OFFSET + SEARCH_MAX_LIMIT + SEARCH_FETCH_MARGIN;

// The adapter exposes no hit total: `search()` returns SearchResult[] only,
// Meilisearch's estimatedTotalHits is dropped in lib/searchAdapter.ts, and
// `retrievalInfo()` carries capability metadata but no count. `total` is
// therefore a postgres COUNT over the same live-row predicate the page is
// served under, and every search response names that provenance via
// `totalSource` instead of implying the search engine computed it.
const TOTAL_SOURCE = 'postgres_count' as const;

type ItemSearchFilters = NonNullable<SearchQuery['filters']>;

/**
 * Lexical terms bound into the item COUNT predicate. Mirrors the in-memory
 * adapter's tokenization (lowercase alphanumeric runs of >= 2 chars — see
 * lib/searchIndex.ts tokenize()) and is a conservative approximation of
 * Meilisearch's word matching: the count answers "how many live catalogue
 * rows does this lexical query match", never "how many documents the ranker
 * scored". Terms are pure [a-z0-9], so they cannot smuggle LIKE wildcards
 * into the pattern.
 */
function lexicalTerms(q: string): string[] {
  return [
    ...new Set(
      q
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((term) => term.length >= 2),
    ),
  ];
}

/**
 * Truthful item-scope match count (audit: `total` used to be the page
 * length). The COUNT runs over the rows the page is allowed to serve:
 * status='active', the exact structured filters handed to the adapter, the
 * same bidirectional block exclusion as the page, and a lexical term
 * predicate over the indexed text fields (title/brand/description/category/
 * condition — the Meilisearch searchableAttributes contract configured in
 * lib/searchSync.ts). It returns null only when the driver yields no count
 * row (a real `SELECT COUNT(*)` always returns one), letting the caller keep
 * the page it already resolved instead of inventing a zero.
 */
async function countVisibleItemMatches(
  db: Pool,
  q: string,
  filters: ItemSearchFilters,
  excludedSellerIds: string[],
): Promise<number | null> {
  const terms = lexicalTerms(q);
  if (terms.length === 0) {
    // The in-memory ranker needs at least one token to produce candidates,
    // so a query with no usable terms has no matches by the same contract.
    return 0;
  }

  const params: unknown[] = [terms];
  const bind = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const conditions: string[] = [
    `l.status = 'active'`,
    `EXISTS (
       SELECT 1 FROM unnest($1::text[]) AS terms(term)
       WHERE l.title ILIKE '%' || term || '%'
          OR l.description ILIKE '%' || term || '%'
          OR COALESCE(l.brand, '') ILIKE '%' || term || '%'
          OR COALESCE(l.category, '') ILIKE '%' || term || '%'
          OR COALESCE(l.condition, '') ILIKE '%' || term || '%'
     )`,
  ];
  if (filters.category !== undefined) {
    conditions.push(`l.category = ${bind(filters.category)}`);
  }
  if (filters.condition !== undefined) {
    conditions.push(`l.condition = ${bind(filters.condition)}`);
  }
  if (filters.size !== undefined) {
    conditions.push(`l.size = ${bind(filters.size)}`);
  }
  if (filters.minPrice !== undefined) {
    conditions.push(`l.price_gbp >= ${bind(filters.minPrice)}`);
  }
  if (filters.maxPrice !== undefined) {
    conditions.push(`l.price_gbp <= ${bind(filters.maxPrice)}`);
  }
  // Migration 378 made the column NOT NULL DEFAULT true, so this is the
  // exact DB mirror of the adapter's `acceptsOffers = true` filter. Absent /
  // false leaves every row in, exactly like the adapter.
  if (filters.acceptsOffers === true) {
    conditions.push(`l.accepts_offers = TRUE`);
  }
  if (excludedSellerIds.length > 0) {
    conditions.push(`NOT (l.seller_id = ANY(${bind(excludedSellerIds)}::text[]))`);
  }

  const result = await db.query<{ total?: number }>(
    `SELECT COUNT(*)::int AS total
     FROM listings l
     WHERE ${conditions.join(' AND ')}`,
    params,
  );
  const total = result.rows[0]?.total;
  return typeof total === 'number' ? total : null;
}

// ── Scoped (non-item) search ──────────────────────────────────────────────────
// Users and moodboards are not indexed in the search backend — only the
// listings index exists — so the people/boards scopes are always served by
// postgres ILIKE matching, mirroring /users/search and /moodboards?q=. The
// CASE tiers reproduce the /users/search match ordering and double as the
// scope-native score field that the fused 'all' mode ranks on.
//
// SCOPED_SEARCH_ENGINE_VERSION identifies the scoped-search SQL contract in
// retrievalMeta.searchEngineVersion.

const SCOPED_SEARCH_ENGINE_VERSION = 'scoped-search-postgres-v1';

type BoardSearchRow = {
  id: string;
  creator_id: string;
  title: string;
  description: string;
  cover_image_url: string;
  theme: string;
  item_count: number;
  created_at: string;
  updated_at: string;
  curator_username: string | null;
  curator_name: string | null;
  curator_avatar: string | null;
  score: string | number;
};

type PersonSearchRow = {
  id: string;
  username: string;
  display_name: string | null;
  avatar: string | null;
  is_following: boolean;
  score: string | number;
};

/**
 * Shared WHERE for the boards page and its COUNT mirror ($1 = query text,
 * $2 = excluded creator ids, $3 = viewer id — bound NULL for anonymous) —
 * one predicate so the reported total cannot drift from the rows the page
 * actually ran over. The privacy leg is the shared SQL mirror of
 * canViewPrivateSocialContent (users.ts): a private-profile creator's boards
 * are hidden from non-followers, exactly as GET /moodboards hides them. An
 * anonymous viewer ($3 NULL) sees public-profile creators only.
 */
const BOARD_SEARCH_PREDICATE = `
        m.visibility = 'public'
        AND m.deleted_at IS NULL
        AND (m.title ILIKE '%' || $1 || '%' OR m.description ILIKE '%' || $1 || '%')
        AND NOT (m.creator_id = ANY($2::text[]))
        AND u.is_erased = FALSE
        AND u.deleted_at IS NULL
        AND ${privateProfileGateConditionSql({ viewerParamIndex: 3, creatorIdColumn: 'm.creator_id' })}`;

/**
 * Public moodboards matching the query on title/description — same
 * visibility gate and ILIKE matching as GET /moodboards, plus the
 * bidirectional block exclusion this endpoint applies to every scope.
 * Cover falls back to the board's first item media so search tiles never
 * carry a fabricated image.
 */
async function searchPublicBoards(
  db: Pool,
  q: string,
  opts: { limit: number; offset: number; excludedCreatorIds: string[]; viewerUserId: string | null },
): Promise<BoardSearchRow[]> {
  const result = await db.query<BoardSearchRow>(
    `
      SELECT
        m.id, m.creator_id, m.title, m.description, m.theme,
        m.created_at::text, m.updated_at::text,
        COALESCE(
          NULLIF(m.cover_image_url, ''),
          (SELECT CASE WHEN mi.media_type = 'video' AND mi.poster_url <> ''
                       THEN mi.poster_url ELSE mi.media_url END
           FROM moodboard_items mi
           WHERE mi.moodboard_id = m.id AND mi.deleted_at IS NULL
           ORDER BY mi.sort_order
           LIMIT 1),
          ''
        ) AS cover_image_url,
        (SELECT COUNT(*)::int FROM moodboard_items mi
         WHERE mi.moodboard_id = m.id AND mi.deleted_at IS NULL) AS item_count,
        u.username AS curator_username,
        u.display_name AS curator_name,
        u.avatar AS curator_avatar,
        CASE
          WHEN lower(m.title) = lower($1) THEN 1.0
          WHEN lower(m.title) LIKE lower($1) || '%' THEN 0.8
          WHEN lower(m.title) LIKE '%' || lower($1) || '%' THEN 0.6
          ELSE 0.4
        END AS score
      FROM moodboards m
      LEFT JOIN users u ON u.id = m.creator_id
      WHERE ${BOARD_SEARCH_PREDICATE}
      ORDER BY score DESC, m.updated_at DESC, m.id ASC
      LIMIT $4 OFFSET $5
    `,
    [q, opts.excludedCreatorIds, opts.viewerUserId, opts.limit, opts.offset]
  );
  return result.rows;
}

/**
 * COUNT mirror of searchPublicBoards. `total` used to be the page length, so
 * any short page — including a legitimate deep page — looked like the whole
 * result set. Returns null when the driver yields no count row (never for a
 * real SELECT COUNT) so the caller can retain the page it already resolved
 * instead of inventing a zero.
 */
async function countPublicBoards(
  db: Pool,
  q: string,
  excludedCreatorIds: string[],
  viewerUserId: string | null,
): Promise<number | null> {
  const result = await db.query<{ total?: number }>(
    `SELECT COUNT(*)::int AS total
     FROM moodboards m
     LEFT JOIN users u ON u.id = m.creator_id
     WHERE ${BOARD_SEARCH_PREDICATE}`,
    [q, excludedCreatorIds, viewerUserId]
  );
  const total = result.rows[0]?.total;
  return typeof total === 'number' ? total : null;
}

/**
 * Shared WHERE for the people page and its COUNT mirror ($1 = query text,
 * $2 = viewer id, $3 = excluded user ids) — one predicate so the reported
 * total cannot drift from the rows the page actually ran over.
 */
const PEOPLE_SEARCH_PREDICATE = `
        (u.username ILIKE '%' || $1 || '%' OR u.display_name ILIKE '%' || $1 || '%')
        AND u.is_erased = FALSE
        AND u.deleted_at IS NULL
        AND u.search_visibility = 'visible'
        AND ($2::text IS NULL OR u.id <> $2)
        AND NOT (u.id = ANY($3::text[]))`;

/**
 * People scope — mirrors /users/search: only users who opted into search
 * visibility, not erased/deleted, not blocked in either direction, and the
 * viewer is excluded from their own results. Scores mirror the tiered
 * match ordering (exact > username prefix > display-name prefix > infix).
 */
async function searchVisiblePeople(
  db: Pool,
  q: string,
  opts: {
    limit: number;
    offset: number;
    viewerUserId: string | null;
    excludedUserIds: string[];
  },
): Promise<PersonSearchRow[]> {
  const result = await db.query<PersonSearchRow>(
    `
      SELECT
        u.id, u.username, u.display_name, u.avatar,
        ($2::text IS NOT NULL AND EXISTS (
          SELECT 1 FROM user_follows f
          WHERE f.follower_id = $2 AND f.following_id = u.id
        )) AS is_following,
        CASE
          WHEN lower(u.username) = lower($1) THEN 1.0
          WHEN lower(u.username) LIKE lower($1) || '%' THEN 0.8
          WHEN lower(u.display_name) LIKE lower($1) || '%' THEN 0.65
          WHEN lower(u.username) LIKE '%' || lower($1) || '%' THEN 0.5
          ELSE 0.35
        END AS score
      FROM users u
      WHERE ${PEOPLE_SEARCH_PREDICATE}
      ORDER BY score DESC, u.username ASC
      LIMIT $4 OFFSET $5
    `,
    [q, opts.viewerUserId, opts.excludedUserIds, opts.limit, opts.offset]
  );
  return result.rows;
}

/**
 * COUNT mirror of searchVisiblePeople — same visibility opt-in, erased/
 * deleted exclusion, self-exclusion and block list as the page. Null means
 * the driver returned no count row; the caller then keeps the resolved page
 * length rather than reporting zero matches.
 */
async function countVisiblePeople(
  db: Pool,
  q: string,
  opts: { viewerUserId: string | null; excludedUserIds: string[] },
): Promise<number | null> {
  const result = await db.query<{ total?: number }>(
    `SELECT COUNT(*)::int AS total
     FROM users u
     WHERE ${PEOPLE_SEARCH_PREDICATE}`,
    [q, opts.viewerUserId, opts.excludedUserIds]
  );
  const total = result.rows[0]?.total;
  return typeof total === 'number' ? total : null;
}

function mapBoardHit(row: BoardSearchRow) {
  return {
    type: 'board' as const,
    id: row.id,
    title: row.title,
    description: row.description,
    coverImage: row.cover_image_url,
    curator: row.curator_name ?? row.curator_username ?? row.creator_id,
    curatorUsername: row.curator_username,
    curatorAvatar: row.curator_avatar,
    creatorId: row.creator_id,
    itemCount: Number(row.item_count),
    theme: row.theme,
    isPublic: true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    score: Number(row.score),
  };
}

function mapPersonHit(row: PersonSearchRow) {
  return {
    type: 'person' as const,
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    avatar: row.avatar,
    isFollowing: row.is_following,
    score: Number(row.score),
  };
}

// ── Fused ranking (scope='all') ───────────────────────────────────────────────
// Scopes produce incomparable raw scores (adapter _rankingScore / in-memory
// rank vs the CASE tiers above), so fusion ranks by *position* — reciprocal
// rank fusion: score = 1 / (RRF_K + rank within scope). Scope-internal order
// is preserved verbatim and the top hit of each scope interleaves naturally.
// The fused `score` is the ordering key; `rawScore` keeps the scope's own
// relevance signal for display/debug.

const RRF_K = 60;

type FusedHitType = 'item' | 'person' | 'board';

export type FusedSearchHit = {
  /** Prefixed id (`item:lst_1`) — raw id lives on `data.id`. */
  id: string;
  type: FusedHitType;
  score: number;
  rawScore: number;
  data: Record<string, unknown>;
};

export function fuseScopedHits(
  scopes: Array<{
    type: FusedHitType;
    entries: Array<{ id: string; score: number; data: Record<string, unknown> }>;
  }>,
): FusedSearchHit[] {
  const fused: FusedSearchHit[] = [];
  for (const scopeResult of scopes) {
    scopeResult.entries.forEach((entry, index) => {
      fused.push({
        id: `${scopeResult.type}:${entry.id}`,
        type: scopeResult.type,
        score: 1 / (RRF_K + index + 1),
        rawScore: entry.score,
        data: entry.data,
      });
    });
  }
  // Stable sort: equal RRF scores keep scope order (items → people → boards).
  fused.sort((a, b) => b.score - a.score);
  return fused;
}

/**
 * The autocomplete serve path for one prefix: adapter terms corroborated
 * against active listings, uncapped (the caller slices to its own limit).
 *
 * Shared by the route and the startup autocomplete prewarm so a cached
 * entry always carries the same visibility guarantee as a miss-path
 * response — a term is suggested only while at least one ACTIVE listing
 * still corroborates it. Exported for the boot warm path.
 */
export async function serveAutocompleteSuggestions(
  db: Pool,
  q: string,
  fetchLimit: number,
): Promise<AutocompleteSuggestion[]> {
  const adapter = createSearchAdapter();
  // Over-fetch so suggestions backed only by non-public listings can be
  // dropped without starving the response.
  const suggestions = await adapter.autocomplete(q, fetchLimit);
  if (suggestions.length === 0) {
    return [];
  }
  // Serving-time safety net (same visibility policy as the items legs):
  // suggestion terms are derived from listing title/description/brand/
  // category/size/condition, and the index can carry non-public statuses
  // (single-listing sync indexes draft/paused documents). A suggestion is
  // served only when at least one ACTIVE listing still corroborates it —
  // anything else is dropped, never suggested. LIKE wildcards in suggestion
  // text are escaped so corroboration matches the literal term.
  const escapeLike = (value: string) =>
    value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const pairs = suggestions.map((entry) => ({
    entry,
    escaped: escapeLike(entry.text),
  }));
  const corroborated = await db.query<{ text: string }>(
    `SELECT s.text
     FROM unnest($1::text[]) AS s(text)
     WHERE EXISTS (
       SELECT 1 FROM listings l
       WHERE l.status = 'active'
         AND (l.title ILIKE '%' || s.text || '%' ESCAPE '\\'
           OR l.description ILIKE '%' || s.text || '%' ESCAPE '\\'
           OR l.brand ILIKE '%' || s.text || '%' ESCAPE '\\'
           OR l.category ILIKE '%' || s.text || '%' ESCAPE '\\'
           OR l.size ILIKE '%' || s.text || '%' ESCAPE '\\'
           OR l.condition ILIKE '%' || s.text || '%' ESCAPE '\\')
     )`,
    [pairs.map((p) => p.escaped)],
  );
  const corroboratedSet = new Set(corroborated.rows.map((r) => r.text));
  return pairs
    .filter((p) => corroboratedSet.has(p.escaped))
    .map((p) => p.entry);
}

/**
 * Register search-related routes on the Fastify instance:
 *   GET  /search              — scoped search: items (SearchAdapter) +
 *                               people/boards (postgres) + fused 'all' mode
 *   GET  /search/autocomplete — autocomplete suggestions (Redis-cached)
 *   GET  /search/health       — search backend health check
 *   GET  /search/readiness    — embedder readiness probe
 *   POST /search/semantic     — semantic (hybrid/vector) search
 *   POST /search/reindex      — admin-only full reindex trigger
 */
export function registerSearchRoutes({
  app,
  db,
  redis,
  createApiError: _createApiError,
  resolveAuthenticatedUserId,
}: SearchRouteDependencies): void {
  app.get('/search', async (request, reply) => {
    const parsed = searchQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid search query', details: parsed.error.flatten() };
    }

    const { q, scope, category, condition, size, minPrice, maxPrice, acceptsOffers, limit, offset } = parsed.data;
    const viewerUserId = request.authUser?.userId ?? null;

    // Reject an offset the adapter window cannot reach before doing any
    // lookup: the pre-fix handler accepted it, sliced an empty range out of a
    // capped fetch, and returned an empty page with a "total" equal to that
    // page — a silent lie. Naming the ceiling (and a code clients can branch
    // on) is the honest replacement for truncation.
    if (offset > SEARCH_MAX_OFFSET) {
      reply.code(400);
      return {
        ok: false,
        error: `offset must be at most ${SEARCH_MAX_OFFSET}`,
        code: 'OFFSET_TOO_LARGE',
        maxOffset: SEARCH_MAX_OFFSET,
      };
    }

    // Sellers/creators blocked in either direction must not surface in any
    // scope. Blocks change too fast to index, so we over-fetch and filter at
    // read time — requesting extra rows keeps filtered pages full.
    let excludedSellerIds: Set<string> | null = null;
    if (viewerUserId) {
      const blockedResult = await db.query<{ other_id: string }>(
        `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS other_id
         FROM user_blocks
         WHERE blocker_id = $1 OR blocked_id = $1`,
        [viewerUserId]
      );
      if (blockedResult.rows.length > 0) {
        excludedSellerIds = new Set(blockedResult.rows.map((r) => r.other_id));
      }
    }
    const excludedIdList = excludedSellerIds ? [...excludedSellerIds] : [];

    // ── Single-scope postgres paths (people / boards) ──
    // The structured filters (category, price bounds, …) are item-only —
    // they are silently inert for the people/boards scopes.
    if (scope === 'boards' || scope === 'people') {
      try {
        // The page and its true match count run concurrently over the same
        // predicate: the SQL scopes have a real OFFSET, but their `total`
        // used to be the page length, so a short (or empty) page looked like
        // the entire result set.
        let hits: Array<ReturnType<typeof mapBoardHit> | ReturnType<typeof mapPersonHit>>;
        let totalMatches: number | null;
        if (scope === 'boards') {
          const [boardRows, boardCount] = await Promise.all([
            searchPublicBoards(db, q, {
              limit,
              offset,
              excludedCreatorIds: excludedIdList,
              viewerUserId,
            }),
            countPublicBoards(db, q, excludedIdList, viewerUserId),
          ]);
          hits = boardRows.map(mapBoardHit);
          totalMatches = boardCount;
        } else {
          const [personRows, personCount] = await Promise.all([
            searchVisiblePeople(db, q, {
              limit,
              offset,
              viewerUserId,
              excludedUserIds: excludedIdList,
            }),
            countVisiblePeople(db, q, {
              viewerUserId,
              excludedUserIds: excludedIdList,
            }),
          ]);
          hits = personRows.map(mapPersonHit);
          totalMatches = personCount;
        }
        return {
          ok: true,
          query: q,
          scope,
          total: totalMatches ?? hits.length,
          totalSource: TOTAL_SOURCE,
          retrievalMeta: {
            method: 'lexical',
            embedderConfigured: false,
            searchEngineVersion: SCOPED_SEARCH_ENGINE_VERSION,
          } satisfies RetrievalMeta,
          items: hits,
        };
      } catch (error) {
        request.log.error({ err: error, query: q, scope }, 'Scoped search request failed');
        reply.code(500);
        return { ok: false, error: 'Search failed' };
      }
    }

    // The item leg always over-fetches: every returned id is re-checked
    // against live listings before render (index lag can surface
    // sold/paused/deleted rows, and the index document carries no seller
    // id), so extra rows keep the page full when the filter drops stale
    // hits. The adapter is queried from offset 0 and the page is sliced
    // after filtering; the offset guard above keeps the requested page
    // inside SEARCH_FETCH_CEILING, so a served page is never cut short by a
    // fetch cap.
    const fetchLimit = Math.min(
      limit + offset + SEARCH_FETCH_MARGIN,
      SEARCH_FETCH_CEILING,
    );

    const filters: ItemSearchFilters = {
      category,
      condition,
      size,
      minPrice,
      maxPrice,
      acceptsOffers,
    };
    const query: SearchQuery = {
      query: q,
      filters,
      limit: fetchLimit,
      offset: 0,
    };

    // ── Fused 'all' scope ──
    // Runs the three scopes concurrently, then merges into one ranked list.
    // Reciprocal rank fusion is rank-based, so fetching the top
    // (offset + limit) entries per scope is enough to slice any page inside
    // the contract. The pre-fix handler ignored `offset` here entirely and
    // silently answered page 1 for every deeper request.
    if (scope === 'all') {
      const fusedDepth = offset + limit;
      try {
        const adapter = createSearchAdapter();
        const [
          itemResults,
          peopleRows,
          boardRows,
          itemMatches,
          peopleMatches,
          boardMatches,
        ] = await Promise.all([
          adapter.search({ ...query, offset: 0 }),
          searchVisiblePeople(db, q, {
            limit: fusedDepth,
            offset: 0,
            viewerUserId,
            excludedUserIds: excludedIdList,
          }),
          searchPublicBoards(db, q, {
            limit: fusedDepth,
            offset: 0,
            excludedCreatorIds: excludedIdList,
            viewerUserId,
          }),
          countVisibleItemMatches(db, q, filters, excludedIdList),
          countVisiblePeople(db, q, {
            viewerUserId,
            excludedUserIds: excludedIdList,
          }),
          countPublicBoards(db, q, excludedIdList, viewerUserId),
        ]);

        // Batch-resolve seller + card fields for the item leg in one query:
        // drops blocked sellers (same policy as scope=items) and attaches
        // the real cover/seller fields the fused tile needs — the index
        // document carries neither. The `status = 'active'` predicate is
        // also the serving-time safety net: the index can lag listing state
        // (sold/deleted/paused rows linger until the remove write lands),
        // so an id absent from cardById is dropped, never rendered.
        const cardById = new Map<
          string,
          { sellerId: string; imageUrl: string | null; sellerUsername: string | null }
        >();
        if (itemResults.length > 0) {
          const cardRows = await db.query<{
            id: string;
            seller_id: string;
            image_url: string | null;
            seller_username: string | null;
          }>(
            `SELECT l.id, l.seller_id, l.image_url, u.username AS seller_username
             FROM listings l
             LEFT JOIN users u ON u.id = l.seller_id
             WHERE l.id = ANY($1::text[])
               AND l.status = 'active'`,
            [itemResults.map((r) => r.id)]
          );
          for (const row of cardRows.rows) {
            cardById.set(row.id, {
              sellerId: row.seller_id,
              imageUrl: row.image_url,
              sellerUsername: row.seller_username,
            });
          }
        }
        const visibleItems = itemResults
          .filter((result) => {
            const card = cardById.get(result.id);
            if (!card) return false;
            return !excludedSellerIds || !excludedSellerIds.has(card.sellerId);
          })
          .slice(0, fusedDepth);

        const fusedAll = fuseScopedHits([
          {
            type: 'item',
            entries: visibleItems.map((result) => ({
              id: result.id,
              score: result.score,
              data: {
                ...result.document,
                imageUrl: cardById.get(result.id)?.imageUrl ?? null,
                sellerUsername: cardById.get(result.id)?.sellerUsername ?? null,
              } as Record<string, unknown>,
            })),
          },
          {
            type: 'person',
            entries: peopleRows.map((row) => {
              const { type: _type, score, ...data } = mapPersonHit(row);
              return { id: row.id, score, data };
            }),
          },
          {
            type: 'board',
            entries: boardRows.map((row) => {
              const { type: _type, score, ...data } = mapBoardHit(row);
              return { id: row.id, score, data };
            }),
          },
        ]);
        const fused = fusedAll.slice(offset, offset + limit);

        const info = adapter.retrievalInfo();
        const readiness = await checkEmbedderReadiness();
        const retrievalMeta: RetrievalMeta = {
          method: 'lexical',
          embedderConfigured: info.embedderConfigured,
          searchEngineVersion: info.searchEngineVersion,
          // backend/degraded describe the item leg — people/boards are
          // postgres lexical in every deployment (no boards index exists).
          backend: info.backend,
          degraded: info.degraded === true ? true : undefined,
        };
        const serveMode = deriveServeMode(info.backend, readiness.ready, retrievalMeta.method, info.degraded);
        return {
          ok: true,
          query: q,
          scope,
          // True match count across the three scopes — never the page
          // length. `counts` describes each scope's contribution to the
          // fused window (before the page slice), so a top-N fusion cannot
          // be mistaken for a full catalogue page.
          total:
            (itemMatches ?? visibleItems.length) +
            (peopleMatches ?? peopleRows.length) +
            (boardMatches ?? boardRows.length),
          totalSource: TOTAL_SOURCE,
          counts: {
            items: visibleItems.length,
            people: peopleRows.length,
            boards: boardRows.length,
          },
          retrievalMeta,
          serveMode,
          results: fused,
        };
      } catch (error) {
        request.log.error({ err: error, query: q, scope }, 'Fused search request failed');
        reply.code(500);
        return { ok: false, error: 'Search failed' };
      }
    }

    try {
      const adapter = createSearchAdapter();
      // The page and its true match count run concurrently. The adapter
      // returns no hit total (see countVisibleItemMatches), so the COUNT is
      // the only truthful source for `total`; it is never the page length.
      const [adapterResults, totalMatches] = await Promise.all([
        adapter.search(query),
        countVisibleItemMatches(db, q, filters, excludedIdList),
      ]);
      let results = adapterResults;
      if (results.length > 0) {
        // Serving-time safety net (same policy as scope=all): the index can
        // lag listing state — sold/paused/deleted rows linger until the
        // remove write lands — and the index document carries no seller id,
        // so every returned id is re-checked against live rows. An id
        // absent from sellerById is stale: dropped, never rendered.
        const sellerRows = await db.query<{ id: string; seller_id: string }>(
          `SELECT id, seller_id FROM listings
           WHERE id = ANY($1::text[]) AND status = 'active'`,
          [results.map((r) => r.id)]
        );
        const sellerById = new Map(sellerRows.rows.map((r) => [r.id, r.seller_id]));
        results = results.filter((result) => {
          const sellerId = sellerById.get(result.id);
          if (sellerId === undefined) return false;
          return !excludedSellerIds || !excludedSellerIds.has(sellerId);
        });
      }
      results = results.slice(offset, offset + limit);
      const info = adapter.retrievalInfo();
      const readiness = await checkEmbedderReadiness();
      const retrievalMeta: RetrievalMeta = {
        method: 'lexical',
        embedderConfigured: info.embedderConfigured,
        searchEngineVersion: info.searchEngineVersion,
        backend: info.backend,
        degraded: info.degraded === true ? true : undefined,
      };
      const serveMode = deriveServeMode(info.backend, readiness.ready, retrievalMeta.method, info.degraded);
      return {
        ok: true,
        query: q,
        scope,
        total: totalMatches ?? results.length,
        totalSource: TOTAL_SOURCE,
        retrievalMeta,
        serveMode,
        items: results.map((result) => ({
          score: result.score,
          ...result.document,
          // Discriminator last so an index document can never shadow it.
          type: 'item' as const,
        })),
      };
    } catch (error) {
      request.log.error({ err: error, query: q }, 'Search request failed');
      reply.code(500);
      return { ok: false, error: 'Search failed' };
    }
  });

  app.get('/search/autocomplete', async (request, reply) => {
    const parsed = autocompleteSchema.safeParse(request.query);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid autocomplete query', details: parsed.error.flatten() };
    }

    const { q, limit } = parsed.data;

    // Cache-first read — the typeahead debounces at ~120ms, so without a
    // cache every settled keystroke paid for an adapter query plus the
    // corroboration statement. A Redis failure degrades to a miss (the
    // adapter path still serves); it never fails the request.
    let cached: AutocompleteSuggestion[] | null = null;
    try {
      cached = await getCachedAutocomplete(redis, q);
    } catch {
      cached = null;
    }

    try {
      const suggestions =
        cached ?? (await serveAutocompleteSuggestions(db, q, Math.min(limit * 2, 40)));
      if (cached === null) {
        // Cache the FULL corroborated list — the cache key is the prefix
        // only, so the entry must stay limit-agnostic and each request
        // slices its own page. Fire-and-forget, like /search/listings.
        void setCachedAutocomplete(redis, q, suggestions).catch(() => {});
      }
      const info = createSearchAdapter().retrievalInfo();
      const readiness = await checkEmbedderReadiness();
      const retrievalMeta: RetrievalMeta = {
        method: 'lexical',
        embedderConfigured: info.embedderConfigured,
        searchEngineVersion: info.searchEngineVersion,
        backend: info.backend,
        degraded: info.degraded === true ? true : undefined,
      };
      const serveMode = deriveServeMode(info.backend, readiness.ready, retrievalMeta.method, info.degraded);
      return {
        ok: true,
        query: q,
        suggestions: suggestions.slice(0, limit),
        retrievalMeta,
        serveMode,
        fromCache: cached !== null,
      };
    } catch (error) {
      request.log.error({ err: error, query: q }, 'Autocomplete request failed');
      reply.code(500);
      return { ok: false, error: 'Autocomplete failed' };
    }
  });

  app.get('/search/health', async (_request, reply) => {
    try {
      const adapter = createSearchAdapter();
      const info = adapter.retrievalInfo();
      const healthy = await adapter.health();
      reply.code(healthy ? 200 : 503);
      // Report which backend actually serves and whether the configured
      // shared backend is degraded — a 200 here must mean the configured
      // backend answers, never that the in-memory fallback does.
      return {
        ok: healthy,
        backend: info.backend,
        degraded: info.degraded === true,
        searchEngineVersion: info.searchEngineVersion ?? null,
      };
    } catch (error) {
      reply.code(503);
      return { ok: false, error: 'Search backend unhealthy' };
    }
  });

  app.get('/search/readiness', async (_request, reply) => {
    try {
      const adapter = createSearchAdapter();
      const info = adapter.retrievalInfo();
      const readiness = await checkEmbedderReadiness();
      reply.code(readiness.ready ? 200 : 503);
      return {
        ok: readiness.ready,
        embedder: {
          ready: readiness.ready,
          names: readiness.embedderNames,
          reason: readiness.reason ?? null,
        },
        backend: info.backend,
        degraded: info.degraded === true,
        searchEngineVersion: info.searchEngineVersion ?? null,
      };
    } catch (error) {
      reply.code(503);
      return { ok: false, error: 'Readiness probe failed' };
    }
  });

  app.post('/search/semantic', async (request, reply) => {
    const parsed = semanticSearchSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid semantic search request', details: parsed.error.flatten() };
    }

    const { query, limit, filters } = parsed.data;
    const viewerUserId = request.authUser?.userId ?? null;

    // Same read-time filtering as lexical search — over-fetch and filter
    // against live rows since neither blocks nor listing status are
    // trustworthy in the index (single-listing sync can index
    // draft/paused documents and risk_pending evictions are best-effort).
    let excludedSellerIds: Set<string> | null = null;
    if (viewerUserId) {
      const blockedResult = await db.query<{ other_id: string }>(
        `SELECT CASE WHEN blocker_id = $1 THEN blocked_id ELSE blocker_id END AS other_id
         FROM user_blocks
         WHERE blocker_id = $1 OR blocked_id = $1`,
        [viewerUserId]
      );
      if (blockedResult.rows.length > 0) {
        excludedSellerIds = new Set(blockedResult.rows.map((r) => r.other_id));
      }
    }

    try {
      const adapter = createSearchAdapter();
      const info = adapter.retrievalInfo();
      // Candidate window: always over-fetch because every returned id is
      // re-checked against live listings below, so extra rows keep the page full
      // when the filter drops stale or non-public hits. The same number is used
      // as the `hasMore` denominator, so the two can never drift apart.
      const semanticFetchLimit = Math.min(limit + 50, 200);
      const { results, retrievalMeta } = await semanticSearch(query, {
        limit: semanticFetchLimit,
        filters,
      });
      let visibleResults = results;
      if (results.length > 0) {
        // Serving-time safety net (same policy as the lexical /search
        // items leg): an id absent from sellerById is non-public or gone
        // — dropped, never rendered. The same lookup carries seller_id
        // for the bidirectional block exclusion.
        const sellerRows = await db.query<{ id: string; seller_id: string }>(
          `SELECT id, seller_id FROM listings
           WHERE id = ANY($1::text[]) AND status = 'active'`,
          [results.map((r) => r.id)]
        );
        const sellerById = new Map(sellerRows.rows.map((r) => [r.id, r.seller_id]));
        visibleResults = results
          .filter((result) => {
            const sellerId = sellerById.get(result.id);
            if (sellerId === undefined) return false;
            return !excludedSellerIds || !excludedSellerIds.has(sellerId);
          })
          .slice(0, limit);
      }
      const readiness = await checkEmbedderReadiness();
      const serveMode = deriveServeMode(info.backend, readiness.ready, retrievalMeta.method, info.degraded);
      // Semantic search is top-K only: the vector adapter exposes no match count
      // and this route takes no `offset`, so there is no corpus total to report.
      // `total` is therefore the number of items in THIS response (page length) and
      // is labelled as such — the lexical /search reports a real count with
      // `totalSource: 'postgres_count'`, and a client must not treat these two the
      // same. `hasMore` is the only honest "there may be more" signal available: it
      // means the adapter's candidate window came back saturated, so items beyond
      // the page may exist.
      return {
        ok: true,
        query,
        total: visibleResults.length,
        totalSource: 'page_length' as const,
        hasMore: results.length >= semanticFetchLimit,
        retrievalMeta: {
          ...retrievalMeta,
          backend: info.backend,
          degraded: info.degraded === true ? true : undefined,
        },
        serveMode,
        items: visibleResults.map((result) => ({
          score: result.score,
          ...result.document,
        })),
      };
    } catch (error) {
      request.log.error({ err: error, query }, 'Semantic search request failed');
      reply.code(500);
      return { ok: false, error: 'Semantic search failed' };
    }
  });

  app.post('/search/reindex', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    if (request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden: admin role required' };
    }

    request.log.info({ actorUserId }, 'Admin triggered full search reindex');

    try {
      // Blue/green: build a versioned staging index and atomically swap it
      // live — an admin reindex can never corrupt the serving index.
      // Degrades to in-place when Meilisearch isn't configured.
      const result = await reindexListingsBlueGreen(db);
      if (!result.ok) {
        // A held reindex lease is contention, not a server fault — report
        // 409 so the caller can retry instead of paging on a false 500.
        reply.code(result.error?.startsWith('reindex_in_progress') ? 409 : 500);
        return { ok: false, error: result.error ?? 'Reindex failed' };
      }
      return {
        ok: true,
        mode: result.mode,
        swapped: result.swapped,
        synced: result.synced,
        failed: result.failed,
        total: result.total,
      };
    } catch (error) {
      request.log.error({ err: error }, 'Full reindex failed');
      reply.code(500);
      return { ok: false, error: 'Reindex failed' };
    }
  });
}
