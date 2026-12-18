import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { validateCompositionDocument } from '../lib/compositionValidation.js';
import {
  mediaAssetPlaceholderByIdSql,
  projectMediaPlaceholder,
  type MediaPlaceholderSource,
} from '../lib/media/mediaPlaceholder.js';
// The private-profile privacy policy is the shared gate authority
// (lib/socialPrivacyGate.ts, owned by the profile surface; re-exported from
// users.ts). The looks routes must honour the same predicate, so a private
// creator's content cannot be reached through a look list or a look detail.
import { canViewPrivateSocialContent, privateProfileGateConditionSql } from '../lib/socialPrivacyGate.js';

/** Same shape as lib/workerRuntime.ts queueUserNotification — duplicated as
 *  a type (not imported) so this module stays free of the workerRuntime
 *  import graph; the call site (index.ts) passes the canonical
 *  implementation. Optional: unit-test harnesses that register the routes
 *  with a fake pool omit it, and a comment then persists without a
 *  notification — an emit path that needs a real database cannot run in
 *  those harnesses, and a missing dependency must not fabricate one. */
export type LookQueueNotificationFn = (input: {
  userId: string;
  title: string;
  body: string;
  payload?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  eventType?: string;
  actorUserId?: string;
  imageUrl?: string;
  route?: Record<string, unknown>;
  idempotencyKey?: string;
}) => Promise<string | null>;

type LookRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
  queueNotification?: LookQueueNotificationFn;
};

/**
 * Notification window for look-comment engagement. One notification per
 * (look, actor) per window, ever: the idempotency key the emitter builds
 * carries the window index, so a burst of comments from one person on one
 * look mints a single row, and the next window can raise one more. The
 * window is six hours — long enough that a back-and-forth on the same look
 * does not stack rows, short enough that a comment the next day still
 * tells. The registry's per-(look, actor) aggregationTemplate merges the
 * survivors across windows in the feed.
 */
const LOOK_COMMENT_NOTIFY_WINDOW_MS = 6 * 60 * 60 * 1000;

const lookIdParamsSchema = z.object({ lookId: z.string().min(2).max(120) });

const commentParamsSchema = z.object({
  lookId: z.string().min(2).max(120),
  commentId: z.string().min(2).max(120),
});

const createLookBodySchema = z.object({
  id: z.string().min(2).max(120),
  title: z.string().max(120).default(''),
  caption: z.string().max(2200).default(''),
  mediaUrl: z.string().url().min(3),
  mediaFinalizationId: z.string().min(2).max(160).optional(),
  mediaAssetId: z.string().min(2).max(160).optional(),
  mediaType: z.enum(['image', 'video']).default('image'),
  mediaUrls: z.array(
    z.object({
      url: z.string().url(),
      mediaType: z.enum(['image', 'video']).default('image'),
      mediaFinalizationId: z.string().optional(),
      mediaAssetId: z.string().optional(),
    })
  ).max(10).optional(),
  compositionDocument: z.unknown().optional(),
  visibility: z.enum(['public', 'followers', 'private']).default('public'),
  tags: z.array(
    z.object({
      id: z.string().min(2).max(120),
      listingId: z.string().max(120).optional(),
      label: z.string().max(200).default(''),
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
    })
  ).default([]),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
});

// ── For You ranking ───────────────────────────────────────────────────
//
// `sort=foryou` has been in the schema since this route existed and ranked
// nothing: every request fell through to ORDER BY l.created_at DESC, so a
// client asking for the ranked discovery feed was handed the newest looks and
// the parameter's name was a claim the server did not keep. This is that rank.
//
// Two signals, both already stored and already printed on the tiles the rank
// orders:
//
//   engagement  = likes + 2 * comments + 3 * saves
//       Weighted by what each signal costs the reader: a like is a tap, a
//       comment is authored text, a save is a curation decision that outlives
//       the feed. The counts are the same rows enrichLooks counts for
//       likeCount / commentCount / saveCount — the order a person sees must be
//       built from the numbers they can see beside it.
//   freshness   = 0.5 ^ (ageHours / 168)
//       A one-week half-life. 168 h is the decay horizon the product already
//       uses for looks (routes/feed.ts: `Math.exp(-ageHours / 168)`), so this
//       lane is expressed as the true half-life the parameter names rather
//       than a new, faster, invented one.
//
//   score = 0.7 * freshness + 0.1 + 0.6 * engagement / (engagement + 12)
//
//   • engagement saturates: 12 weighted signals reach ~0.3 of the 0.6 band,
//     100 reach ~0.54. No look wins discovery forever, and a difference of one
//     like between two quiet looks is not amplified into a large one.
//   • the 0.1 floor is the cold-start guard: a public look published five
//     minutes ago and not yet engaged is still ahead of a stale unengaged one.
//   • with no engagement at all the order degenerates to newest-first — the
//     order this route used to return. The rank changes an order only where a
//     real signal says to.
//   • the bands are sized so a fully saturated look buys roughly 470 hours of
//     standing against a brand-new unengaged one — under three half-lives.
//     Engagement keeps a look discoverable for a couple of weeks; it does not
//     make it permanent, which matters on a surface whose tags go sold.
//
// Nothing invented: no view counts (the route has none), no dwell or session
// data (this endpoint is stateless), no creator-affinity term — follow
// affinity is `sort=following`'s job, and folding it in here would make two
// lanes that differ only in degree.
//
// The score is rounded to 6 decimal places and the keyset compares the rounded
// value, so a page boundary is reproducible: an unrounded double recomputed a
// second later can shift by 1e-12 and skip or repeat a look at the edge.
const LOOK_RANK_HALF_LIFE_HOURS = 168;
const LOOK_RANK_WEIGHTS = { like: 1, comment: 2, save: 3 } as const;
const LOOK_RANK_FRESHNESS_WEIGHT = 0.7;
const LOOK_RANK_ENGAGEMENT_WEIGHT = 0.6;
const LOOK_RANK_ENGAGEMENT_KNEE = 12;
const LOOK_RANK_FLOOR = 0.1;
/** Decimal places the rank key is compared and carried at. */
const LOOK_RANK_PRECISION = 6;

/** The profile above, as values the SQL is built from — exported so the
 *  ranking test pins the query against the same numbers instead of a copy. */
export const LOOK_RANK_PROFILE = {
  halfLifeHours: LOOK_RANK_HALF_LIFE_HOURS,
  weights: LOOK_RANK_WEIGHTS,
  freshnessWeight: LOOK_RANK_FRESHNESS_WEIGHT,
  engagementWeight: LOOK_RANK_ENGAGEMENT_WEIGHT,
  engagementKnee: LOOK_RANK_ENGAGEMENT_KNEE,
  floor: LOOK_RANK_FLOOR,
  precision: LOOK_RANK_PRECISION,
} as const;

/** Per-look engagement counts as a lateral aggregate over the indexed
 *  look_id columns — the same three tables enrichLooks reads, scoped to the
 *  candidate rows instead of summed across the whole table. */
const LOOK_RANK_ENGAGEMENT_JOIN_SQL = `
  LEFT JOIN LATERAL (
    SELECT
      (SELECT COUNT(*)::int FROM look_likes look_rank_likes WHERE look_rank_likes.look_id = l.id) AS rank_like_count,
      (SELECT COUNT(*)::int FROM look_comments look_rank_comments WHERE look_rank_comments.look_id = l.id) AS rank_comment_count,
      (SELECT COUNT(*)::int FROM look_saves look_rank_saves WHERE look_rank_saves.look_id = l.id) AS rank_save_count
  ) look_rank_engagement ON TRUE
`;

const lookRankEngagementTermSql = () =>
  `(COALESCE(look_rank_engagement.rank_like_count, 0) * ${LOOK_RANK_WEIGHTS.like}`
  + ` + COALESCE(look_rank_engagement.rank_comment_count, 0) * ${LOOK_RANK_WEIGHTS.comment}`
  + ` + COALESCE(look_rank_engagement.rank_save_count, 0) * ${LOOK_RANK_WEIGHTS.save})`;

/**
 * The rank score as SQL. `$anchor` is the parameter index holding the decay
 * anchor; the anchor is bound per request (and carried in the cursor) rather
 * than read as NOW(), because the cursor's rank leg must be compared against
 * the same instant the page it came from was scored at.
 *
 * Every literal here is emitted from the profile above, so the query and the
 * documented formula cannot drift: looksForyouRank.test.ts asserts the legs
 * against LOOK_RANK_PROFILE rather than against a typed-out copy.
 *
 * The arithmetic is spelled in double precision with explicit casts because the
 * score is built from EXTRACT (numeric on PG14+, double precision before it) and
 * integer counts: left implicit, Postgres would pick the type per version, and
 * `ROUND(...::numeric, 6)` needs one value it can render exactly.
 */
export function lookRankScoreSql(anchorParamIndex: number): string {
  const engagement = lookRankEngagementTermSql();
  const ageHours =
    `GREATEST(0::double precision, EXTRACT(EPOCH FROM ($${anchorParamIndex}::timestamptz - l.created_at))::double precision) / 3600.0`;
  return `ROUND((`
    + `${LOOK_RANK_FRESHNESS_WEIGHT}::double precision`
    + ` * POWER(0.5::double precision, ${ageHours} / ${LOOK_RANK_HALF_LIFE_HOURS}::double precision)`
    + ` + ${LOOK_RANK_FLOOR}::double precision`
    + ` + ${LOOK_RANK_ENGAGEMENT_WEIGHT}::double precision * ((${engagement})::double precision`
    + ` / ((${engagement})::double precision + ${LOOK_RANK_ENGAGEMENT_KNEE}::double precision))`
    + `)::numeric, ${LOOK_RANK_PRECISION})`;
}

/** Microsecond UTC text — a JS Date would truncate to ms and lose same-millisecond
 *  siblings at a page boundary (same reason the related-looks cursor formats it in SQL). */
const LOOK_RANK_TIMESTAMP_SQL =
  `to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

// ── Look list cursors ─────────────────────────────────────────────────
//
// A cursor may only carry its lane's ordering key. The newest-first lanes page
// on a timestamp; the ranked lane pages on (score, created_at, id), so its
// cursor carries all three plus the anchor the score was computed against.
// An opaque, self-describing cursor also means a client that stored a timestamp
// cursor from before this order existed is not silently paginated wrongly.

const LOOK_LIST_CURSOR_MAX_LENGTH = 240;

type LookListTimeCursor = { kind: 'time'; at: string };

export type LookListRankCursor = {
  kind: 'rank';
  score: string;
  createdAt: string;
  id: string;
  anchor: string;
};

export type LookListCursor = LookListTimeCursor | LookListRankCursor;

/** The score is carried as the exact rounded text Postgres produced, so a
 *  decode compares the same numeric value the page was ordered by. */
export function encodeLookRankCursor(cursor: Omit<LookListRankCursor, 'kind'>): string {
  return Buffer.from(
    `rank|${cursor.score}|${cursor.createdAt}|${cursor.id}|${cursor.anchor}`,
    'utf8',
  ).toString('base64url');
}

function decodeLookRankCursor(raw: string): LookListRankCursor | null {
  const parts = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (parts.length !== 5 || parts[0] !== 'rank') return null;
  const [, score, createdAt, id, anchor] = parts;
  if (!/^\d+(\.\d+)?$/.test(score ?? '')) return null;
  if (!createdAt || !Number.isFinite(Date.parse(createdAt))) return null;
  if (!id || !anchor || !Number.isFinite(Date.parse(anchor))) return null;
  return { kind: 'rank', score, createdAt, id, anchor };
}

/**
 * Resolve a `cursor` parameter to the cursor its lane understands. Returns null
 * for anything neither: a forged value restarts from the first page rather than
 * 500-ing, and an empty ranked page then tells the client the walk ended.
 */
export function parseLookListCursor(raw: string | undefined | null): LookListCursor | null {
  if (!raw) return null;
  if (z.string().datetime().safeParse(raw).success) return { kind: 'time', at: raw };
  return decodeLookRankCursor(raw);
}

const listLooksQuerySchema = z.object({
  creatorId: z.string().optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  // Three orders, each with the cursor shape that order can page on:
  //   foryou  — the engagement-weighted, recency-decayed discovery rank below;
  //   following — the follow-filtered newest-first lane (the creator you
  //     follow is the ranking; time is the order);
  //   recent — newest-first, the order every /looks request actually produced
  //     before the rank existed, now named instead of implied. A creator's own
  //     catalogue (profile tab, pickers) asks for it explicitly: a person's
  //     newest work must lead their own grid.
  sort: z.enum(['foryou', 'following', 'recent']).default('foryou'),
  // The saved lane (?saved=true): the caller's own look saves, newest save
  // first. Boolean-ish strings are accepted and only 'true'/'1' enable the
  // lane — z.coerce.boolean() would read 'false' as true, which would silently
  // turn a caller asking for the discovery feed into the saved feed.
  saved: z.enum(['true', '1', 'false', '0']).optional()
    .transform((value) => value === 'true' || value === '1'),
  // Two cursor shapes, by lane (see parseLookListCursor): an ISO timestamp for
  // the newest-first lanes, and the opaque rank key the foryou lane mints.
  // Widened from z.string().datetime() so a rank cursor is not rejected —
  // garbage still fails, through the refine.
  cursor: z.string().max(LOOK_LIST_CURSOR_MAX_LENGTH).optional()
    .refine(
      (value) => value === undefined || parseLookListCursor(value) !== null,
      'Unrecognised looks cursor',
    ),
  limit: z.coerce.number().int().min(1).max(120).default(40),
});

const patchLookBodySchema = z.object({
  title: z.string().max(120).optional(),
  caption: z.string().max(2200).optional(),
  mediaUrl: z.string().url().optional(),
  mediaFinalizationId: z.string().min(2).max(160).optional(),
  mediaAssetId: z.string().min(2).max(160).optional(),
  mediaType: z.enum(['image', 'video']).optional(),
  mediaUrls: z.array(
    z.object({
      url: z.string().url(),
      mediaType: z.enum(['image', 'video']).default('image'),
      mediaFinalizationId: z.string().optional(),
      mediaAssetId: z.string().optional(),
    })
  ).max(10).optional(),
  compositionDocument: z.unknown().nullable().optional(),
  visibility: z.enum(['public', 'followers', 'private']).optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  tags: z.array(z.object({
    id: z.string().min(2).max(120),
    listingId: z.string().min(2).max(120).optional(),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    label: z.string().max(200).default(''),
  })).optional(),
});

const createCommentBodySchema = z.object({
  id: z.string().min(2).max(120),
  body: z.string().trim().min(1).max(1000),
  parentId: z.string().min(2).max(120).optional(),
});

type VerifiedLookMedia = {
  finalizationId: string;
  mediaAssetId: string | null;
  resolvedUrl: string;
  /** Still-image rendition — set when the asset pipeline produced a poster. */
  posterUrl: string | null;
  /** Progressive MP4 for downloads — the original upload object. */
  progressiveUrl: string | null;
};

type LookMediaVerification =
  | { ok: true; media: VerifiedLookMedia }
  | {
      ok: false;
      status: 409 | 422;
      error: string;
      code: 'MEDIA_FINALIZATION_REQUIRED' | 'MEDIA_RECEIPT_MISMATCH' | 'MEDIA_NOT_PUBLISHED';
      mediaStatus?: string;
    };

async function verifyLookMedia(
  client: PoolClient,
  input: {
    actorUserId: string;
    lookId: string;
    mediaUrl: string;
    mediaType: 'image' | 'video';
    mediaFinalizationId?: string;
    mediaAssetId?: string;
  },
): Promise<LookMediaVerification> {
  if (!input.mediaFinalizationId) {
    return {
      ok: false,
      status: 422,
      error: 'Verified upload finalization is required',
      code: 'MEDIA_FINALIZATION_REQUIRED',
    };
  }

  const verified = await client.query<{
    id: string;
    owner_id: string;
    public_url: string;
    folder: string;
    content_type: string;
    status: string;
    scope: string;
    scope_ref_id: string | null;
    media_asset_id: string | null;
    media_asset_status: string | null;
    canonical_url: string | null;
    media_asset_poster_url: string | null;
  }>(
    `SELECT finalization.id, finalization.owner_id,
            finalization.public_url, finalization.folder,
            finalization.content_type, finalization.status,
            finalization.scope, finalization.scope_ref_id,
            finalization.media_asset_id,
            asset.status AS media_asset_status,
            asset.canonical_url,
            asset.metadata->>'posterUrl' AS media_asset_poster_url
     FROM upload_finalizations finalization
     LEFT JOIN media_assets asset ON asset.id = finalization.media_asset_id
     WHERE finalization.id = $1
     LIMIT 1
     FOR UPDATE OF finalization`,
    [input.mediaFinalizationId],
  );
  const receipt = verified.rows[0];
  const expectedContentPrefix = input.mediaType === 'video' ? 'video/' : 'image/';
  const suppliedUrlMatches = receipt
    && (receipt.public_url === input.mediaUrl || receipt.canonical_url === input.mediaUrl);
  const suppliedAssetMatches = !input.mediaAssetId
    || receipt?.media_asset_id === input.mediaAssetId;
  const scopeMatches = !receipt?.scope_ref_id || receipt.scope_ref_id === input.lookId;

  if (
    !receipt
    || receipt.owner_id !== input.actorUserId
    || receipt.status !== 'finalized'
    || receipt.folder !== 'looks'
    || receipt.scope !== 'look'
    || !receipt.content_type.startsWith(expectedContentPrefix)
    || !suppliedUrlMatches
    || !suppliedAssetMatches
    || !scopeMatches
  ) {
    return {
      ok: false,
      status: 422,
      error: 'Primary media does not match its verified upload',
      code: 'MEDIA_RECEIPT_MISMATCH',
    };
  }

  if (
    config.mediaPublicationGateEnabled
    && (receipt.media_asset_status !== 'published' || !receipt.canonical_url)
  ) {
    return {
      ok: false,
      status: 409,
      error: 'Primary media is still processing or under review',
      code: 'MEDIA_NOT_PUBLISHED',
      mediaStatus: receipt.media_asset_status ?? 'missing',
    };
  }

  return {
    ok: true,
    media: {
      finalizationId: receipt.id,
      mediaAssetId: receipt.media_asset_status === 'published'
        ? receipt.media_asset_id
        : null,
      resolvedUrl: config.mediaPublicationGateEnabled
        ? receipt.canonical_url!
        : (receipt.canonical_url ?? receipt.public_url),
      posterUrl: receipt.media_asset_poster_url ?? null,
      progressiveUrl: receipt.public_url,
    },
  };
}

async function bindLookMedia(
  client: PoolClient,
  input: { actorUserId: string; lookId: string; media: VerifiedLookMedia },
): Promise<void> {
  await client.query(
    `UPDATE upload_finalizations
     SET scope = 'look', scope_ref_id = $2, updated_at = NOW()
     WHERE id = $1`,
    [input.media.finalizationId, input.lookId],
  );

  await client.query(
    `UPDATE media_bindings
     SET removed_at = NOW()
     WHERE target_type = 'look'
       AND target_ref_id = $1
       AND role = 'cover'
       AND removed_at IS NULL
       AND ($2::text IS NULL OR media_asset_id <> $2)`,
    [input.lookId, input.media.mediaAssetId],
  );

  if (!input.media.mediaAssetId) return;
  await client.query(
    `INSERT INTO media_bindings (
       id, media_asset_id, owner_id, target_type,
       target_ref_id, role, sort_order
     )
     VALUES ($1, $2, $3, 'look', $4, 'cover', 0)
     ON CONFLICT (media_asset_id, target_type, target_ref_id, role)
     DO UPDATE SET removed_at = NULL, sort_order = EXCLUDED.sort_order`,
    [
      `mbind_${crypto.randomUUID()}`,
      input.media.mediaAssetId,
      input.actorUserId,
      input.lookId,
    ],
  );
}

type LookRow = {
  id: string;
  creator_id: string;
  title: string;
  caption: string;
  media_url: string;
  media_type: 'image' | 'video';
  poster_url: string | null;
  download_media_url: string | null;
  composition_document: unknown | null;
  status: string;
  visibility: string;
  created_at: string;
  updated_at: string;
  creator_username: string | null;
  creator_avatar: string | null;
  creator_verified: boolean | null;
  source_look_id: string | null;
  media_asset_id: string | null;
  /** JSONB placeholder projection of the cover media asset, or NULL. */
  cover_media: MediaPlaceholderSource | null;
  /** The save timestamp — selected only by the saved lane (?saved=true),
   *  where it is the ordering key and the cursor's column. */
  saved_at?: string | null;
};

const LOOK_SELECT_COLUMNS = `
  l.id, l.creator_id, l.title, l.caption, l.media_url, l.media_type,
  l.poster_url, l.download_media_url,
  l.composition_document, l.status, l.visibility, l.media_asset_id,
  l.created_at, l.updated_at, l.source_look_id,
  ${mediaAssetPlaceholderByIdSql('l.media_asset_id')} AS cover_media,
  u.username AS creator_username,
  u.avatar AS creator_avatar,
  EXISTS (
    SELECT 1 FROM seller_trust_evidence ste
    WHERE ste.seller_id = l.creator_id
      AND ste.code IN ('identity_checked', 'trader_verified')
      AND ste.state = 'active'
      AND (ste.expires_at IS NULL OR ste.expires_at > NOW())
  ) AS creator_verified
`;

/**
 * Enrich a batch of look rows with tags, like/comment/save counts, and the
 * authenticated viewer's liked/saved state.
 */
async function enrichLooks(
  db: Pool,
  lookRows: LookRow[],
  viewerUserId: string | null
): Promise<Array<Record<string, unknown>>> {
  const lookIds = lookRows.map((r) => r.id);

  const tagsResult = lookIds.length
    ? await db.query<{
        look_id: string;
        id: string;
        listing_id: string | null;
        label: string;
        x: string;
        y: string;
      }>(
        `SELECT look_id, id, listing_id, label, x, y FROM look_tags WHERE look_id = ANY($1)`,
        [lookIds]
      )
    : { rows: [] };

  const tagsByLook = new Map<string, Array<Record<string, unknown>>>();
  for (const t of tagsResult.rows) {
    const arr = tagsByLook.get(t.look_id) ?? [];
    arr.push({
      id: t.id,
      listingId: t.listing_id,
      label: t.label,
      x: Number(t.x),
      y: Number(t.y),
    });
    tagsByLook.set(t.look_id, arr);
  }

  const likeCountsResult = lookIds.length
    ? await db.query<{ look_id: string; count: string }>(
        `SELECT look_id, COUNT(*)::text AS count FROM look_likes WHERE look_id = ANY($1) GROUP BY look_id`,
        [lookIds]
      )
    : { rows: [] };
  const likeCountMap = new Map<string, number>();
  for (const r of likeCountsResult.rows) {
    likeCountMap.set(r.look_id, Number(r.count));
  }

  const commentCountsResult = lookIds.length
    ? await db.query<{ look_id: string; count: string }>(
        `SELECT look_id, COUNT(*)::text AS count FROM look_comments WHERE look_id = ANY($1) GROUP BY look_id`,
        [lookIds]
      )
    : { rows: [] };
  const commentCountMap = new Map<string, number>();
  for (const r of commentCountsResult.rows) {
    commentCountMap.set(r.look_id, Number(r.count));
  }

  const saveCountsResult = lookIds.length
    ? await db.query<{ look_id: string; count: string }>(
        `SELECT look_id, COUNT(*)::text AS count FROM look_saves WHERE look_id = ANY($1) GROUP BY look_id`,
        [lookIds]
      )
    : { rows: [] };
  const saveCountMap = new Map<string, number>();
  for (const r of saveCountsResult.rows) {
    saveCountMap.set(r.look_id, Number(r.count));
  }

  let viewerLikesSet = new Set<string>();
  let viewerSavesSet = new Set<string>();
  if (viewerUserId && lookIds.length) {
    const viewerLikesResult = await db.query<{ look_id: string }>(
      `SELECT look_id FROM look_likes WHERE user_id = $1 AND look_id = ANY($2)`,
      [viewerUserId, lookIds]
    );
    viewerLikesSet = new Set(viewerLikesResult.rows.map((r) => r.look_id));

    const viewerSavesResult = await db.query<{ look_id: string }>(
      `SELECT look_id FROM look_saves WHERE user_id = $1 AND look_id = ANY($2)`,
      [viewerUserId, lookIds]
    );
    viewerSavesSet = new Set(viewerSavesResult.rows.map((r) => r.look_id));
  }

  // Batch-fetch carousel media (additional slides beyond the primary media_url).
  const carouselMediaResult = lookIds.length
    ? await db.query<{
        look_id: string;
        media_url: string;
        media_type: 'image' | 'video';
        poster_url: string | null;
        download_media_url: string | null;
        slide_media: MediaPlaceholderSource | null;
      }>(
        `SELECT look_id, media_url, media_type, poster_url, download_media_url,
                ${mediaAssetPlaceholderByIdSql('look_media.media_asset_id')} AS slide_media
         FROM look_media
         WHERE look_id = ANY($1)
         ORDER BY look_id, position ASC`,
        [lookIds]
      )
    : { rows: [] };
  const carouselMediaByLook = new Map<string, Array<{ url: string; mediaType: 'image' | 'video'; posterUrl: string | null; downloadUrl: string | null } & ReturnType<typeof projectMediaPlaceholder>>>();
  for (const m of carouselMediaResult.rows) {
    const arr = carouselMediaByLook.get(m.look_id) ?? [];
    const slidePlaceholder = projectMediaPlaceholder(m.slide_media);
    arr.push({ url: m.media_url, mediaType: m.media_type, posterUrl: m.poster_url, downloadUrl: m.download_media_url, ...slidePlaceholder });
    carouselMediaByLook.set(m.look_id, arr);
  }

  // Batch-fetch source look creator info for repost attribution.
  const sourceLookIds = lookRows
    .map((r) => r.source_look_id)
    .filter((id): id is string => id !== null && id !== undefined);
  const sourceLookMap = new Map<string, { creatorId: string; creatorUsername: string | null; creatorAvatar: string | null }>();
  if (sourceLookIds.length) {
    const sourceResult = await db.query<{
      id: string;
      creator_id: string;
      creator_username: string | null;
      creator_avatar: string | null;
    }>(
      `SELECT l.id, l.creator_id,
              u.username AS creator_username,
              u.avatar AS creator_avatar
       FROM looks l
       LEFT JOIN users u ON u.id = l.creator_id
       WHERE l.id = ANY($1)`,
      [sourceLookIds]
    );
    for (const r of sourceResult.rows) {
      sourceLookMap.set(r.id, {
        creatorId: r.creator_id,
        creatorUsername: r.creator_username,
        creatorAvatar: r.creator_avatar,
      });
    }
  }

  return lookRows.map((row) => {
    const coverPlaceholder = projectMediaPlaceholder(row.cover_media);
    return {
    id: row.id,
    creatorId: row.creator_id,
    creator: {
      id: row.creator_id,
      username: row.creator_username,
      avatar: row.creator_avatar,
      verified: Boolean(row.creator_verified),
    },
    title: row.title,
    caption: row.caption,
    mediaUrl: row.media_url,
    mediaType: row.media_type,
    mediaAssetId: row.media_asset_id,
    posterUrl: row.poster_url,
    downloadUrl: row.download_media_url,
    // LQIP contract for cover tiles — decodable blurhash / LQIP data URI /
    // authored focal point, all null when the pipeline hasn't produced them.
    blurhash: coverPlaceholder.blurhash,
    lqip: coverPlaceholder.lqip,
    focalPoint: coverPlaceholder.focalPoint,
    mediaUrls: carouselMediaByLook.get(row.id) ?? [],
    compositionDocument: row.composition_document,
    visibility: row.visibility,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    sourceLookId: row.source_look_id,
    ...(row.source_look_id && sourceLookMap.has(row.source_look_id)
      ? { sourceLook: sourceLookMap.get(row.source_look_id) }
      : {}),
    tags: tagsByLook.get(row.id) ?? [],
    likeCount: likeCountMap.get(row.id) ?? 0,
    commentCount: commentCountMap.get(row.id) ?? 0,
    saveCount: saveCountMap.get(row.id) ?? 0,
    likedByViewer: viewerLikesSet.has(row.id),
    savedByViewer: viewerSavesSet.has(row.id),
    };
  });
}

// ── Related-looks keyset cursor ────────────────────────────────────

type RelatedLooksCursor = { overlap: number; createdAt: string; id: string };

/** Opaque to clients: base64url of `overlap|createdAt|id`. */
export function encodeRelatedLooksCursor(cursor: RelatedLooksCursor): string {
  return Buffer.from(`${cursor.overlap}|${cursor.createdAt}|${cursor.id}`, 'utf8').toString('base64url');
}

/**
 * Malformed cursors restart from the first page rather than 500 — the
 * client treats the cursor as opaque and may hold one minted before this
 * format (a bare ISO timestamp), which also lands here.
 */
export function decodeRelatedLooksCursor(raw: string | undefined): RelatedLooksCursor | null {
  if (!raw) return null;
  const parts = Buffer.from(raw, 'base64url').toString('utf8').split('|');
  if (parts.length !== 3) return null;
  const [overlapRaw, createdAt, id] = parts;
  const overlap = Number(overlapRaw);
  if (!Number.isInteger(overlap) || overlap < 0) return null;
  if (Number.isNaN(Date.parse(createdAt)) || !id) return null;
  return { overlap, createdAt, id };
}

// ── Look access control ────────────────────────────────────────────

type LookAccessRow = {
  id: string;
  creator_id: string;
  status: 'draft' | 'published' | 'archived';
  visibility: 'public' | 'followers' | 'private';
  /** The creator's private_profile flag; NULL when the creator row is missing. */
  creator_private: boolean | null;
  /** Whether the viewer follows the look's creator. */
  viewer_follows_creator: boolean;
  /** Title and cover media — carried for the comment-notification emitter
   *  (the notification's object label and thumbnail). Never rendered here. */
  title: string;
  media_url: string;
};

/**
 * The one look-visibility predicate, shared by every look route that resolves
 * access to a single look (detail, like, save, comment, repost). Mirrors
 * lookVisibilityConditionSql exactly:
 *
 *  - the creator's own looks are always accessible (any status/visibility);
 *  - otherwise the creator's private-profile gate applies — a private profile
 *    hides its social content from non-followers, the same rule as the
 *    profile aggregate's canViewPrivateSocialContent — and then the per-look
 *    tier: public = anyone, followers = followers only, private = the creator.
 *
 * Fail-closed: a missing creator row (NULL) reads as private.
 */
function canViewerAccessLook(
  look: LookAccessRow,
  viewerUserId: string | null
): boolean {
  if (viewerUserId && look.creator_id === viewerUserId) {
    return true;
  }
  if (look.status !== 'published') {
    return false;
  }
  // The self leg is handled above, so the predicate runs with isSelf: false.
  const gate = canViewPrivateSocialContent({
    isSelf: false,
    privateProfile: look.creator_private !== false,
    isFollowing: look.viewer_follows_creator,
  });
  if (!gate) return false;
  if (look.visibility === 'public') return true;
  if (look.visibility === 'followers') return look.viewer_follows_creator;
  return false;
}

/**
 * The one SQL visibility predicate for look lists (creator tab, global feed,
 * related looks). Mirrors canViewerAccessLook exactly — same legs, same
 * order: own looks, then the creator's private-profile gate, then the
 * per-look tier. Requires the query to LEFT JOIN users as `u` on
 * l.creator_id (both list queries do). `viewerParamIndex` is the 1-based
 * placeholder holding the viewer id; `null` (anonymous) drops the own-leg
 * and every follow check. Fail-closed on a missing creator row: the FK makes
 * an orphan look unreachable in production, the guard keeps the predicate
 * honest.
 */
export function lookVisibilityConditionSql(viewerParamIndex: number | null): string {
  const viewer = viewerParamIndex === null ? null : `$${viewerParamIndex}`;
  const follows = viewer
    ? `EXISTS (SELECT 1 FROM user_follows uf WHERE uf.follower_id = ${viewer} AND uf.following_id = l.creator_id)`
    : 'FALSE';
  // The owner-gate leg is the shared SQL mirror of canViewPrivateSocialContent
  // (users.ts) — the same machinery every other gated read runs. Composed
  // here under the per-look tier, never re-implemented.
  return `(
    ${privateProfileGateConditionSql({ viewerParamIndex, creatorIdColumn: 'l.creator_id' })}
    AND (
      l.visibility = 'public'
      OR (l.visibility = 'followers' AND ${follows})
    )
  )`;
}

async function getAccessibleLook(
  db: Pool,
  lookId: string,
  viewerUserId: string | null
): Promise<LookAccessRow | null> {
  const result = await db.query<LookAccessRow>(
    `SELECT l.id, l.creator_id, l.status, l.visibility, l.title, l.media_url,
            u.private_profile AS creator_private,
            EXISTS (
              SELECT 1 FROM user_follows uf
              WHERE uf.follower_id = $1 AND uf.following_id = l.creator_id
            ) AS viewer_follows_creator
     FROM looks l
     LEFT JOIN users u ON u.id = l.creator_id
     WHERE l.id = $2
     LIMIT 1`,
    [viewerUserId, lookId]
  );
  const row = result.rows[0];
  if (!row) return null;
  if (!canViewerAccessLook(row, viewerUserId)) return null;
  return row;
}

// ── Cross-route look-source resolution ──────────────────────────────
// Moodboard curation (routes/moodboards.ts) adds and renders looks that
// belong to OTHER creators. Both directions must run the one visibility
// policy above — never a second, looser copy of it.

export type LookSourceProjection = {
  id: string;
  creatorId: string;
  /** Creator display name — attribution for surfaces that curate the look. */
  creatorName: string | null;
  creatorAvatar: string | null;
  title: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  posterUrl: string;
  status: 'draft' | 'published' | 'archived';
};

/** Query seam shared by Pool and transaction clients. */
type LookSourceQueryClient = {
  query: <T = any>(text: string, values?: any[]) => Promise<{ rows: T[] }>;
};

/**
 * Resolve a batch of look ids to their live media + creator attribution for
 * one viewer, through the ONE look-visibility policy (canViewerAccessLook —
 * the same gate the detail, like, save, comment and repost routes run).
 *
 * Ids whose row is gone (looks are hard-deleted), or whose look the viewer
 * cannot access (private tier, followers tier after an unfollow, a private
 * profile the viewer does not follow) are absent from the map — callers
 * degrade honestly rather than rendering what the policy hides. One round
 * trip regardless of batch size.
 */
export async function resolveVisibleLookSources(
  db: LookSourceQueryClient,
  lookIds: string[],
  viewerUserId: string | null
): Promise<Map<string, LookSourceProjection>> {
  const out = new Map<string, LookSourceProjection>();
  const ids = [...new Set(lookIds.filter((id) => typeof id === 'string' && id.length > 0))];
  if (ids.length === 0) return out;
  const result = await db.query<LookAccessRow & {
    media_type: string;
    poster_url: string | null;
    creator_name: string | null;
    creator_avatar: string | null;
  }>(
    `SELECT l.id, l.creator_id, l.status, l.visibility, l.title, l.media_url,
            l.media_type, l.poster_url,
            u.display_name AS creator_name, u.avatar AS creator_avatar,
            EXISTS (
              SELECT 1 FROM user_follows uf
              WHERE uf.follower_id = $1 AND uf.following_id = l.creator_id
            ) AS viewer_follows_creator
     FROM looks l
     LEFT JOIN users u ON u.id = l.creator_id
     WHERE l.id = ANY($2)`,
    [viewerUserId, ids]
  );
  for (const row of result.rows) {
    if (!canViewerAccessLook(row, viewerUserId)) continue;
    out.set(row.id, {
      id: row.id,
      creatorId: row.creator_id,
      creatorName: row.creator_name,
      creatorAvatar: row.creator_avatar,
      title: row.title,
      mediaUrl: row.media_url,
      mediaType: row.media_type === 'video' ? 'video' : 'image',
      posterUrl: row.poster_url ?? '',
      status: row.status,
    });
  }
  return out;
}

/**
 * Register look routes on the Fastify instance:
 *   POST   /looks                          — create a look
 *   GET    /looks                          — list looks (public/auth;
 *                                            ?sort=foryou ranks the published
 *                                            pool by engagement over the
 *                                            recency decay, ?sort=following and
 *                                            ?sort=recent are newest-first,
 *                                            ?saved=true reads the caller's
 *                                            own saves, newest save first; each
 *                                            lane pages on its own cursor)
 *   GET    /looks/:lookId                  — look detail
 *   PATCH  /looks/:lookId                  — update a look (owner/admin)
 *   DELETE /looks/:lookId                  — delete a look (owner/admin)
 *   POST   /looks/:lookId/repost           — repost a look (attribution preserved)
 *   GET    /looks/:lookId/related          — list related looks (tag overlap)
 *   POST   /looks/:lookId/like             — like a look
 *   DELETE /looks/:lookId/like             — unlike a look
 *   POST   /looks/:lookId/save             — save a look
 *   DELETE /looks/:lookId/save             — unsave a look
 *   GET    /looks/:lookId/comments         — list comments
 *   POST   /looks/:lookId/comments         — add a comment (notifies the
 *                                            look creator, or the resolved
 *                                            root author for a reply;
 *                                            windowed per (look, actor))
 *   DELETE /looks/:lookId/comments/:commentId — delete a comment (owner/admin)
 */
export const registerLookRoutes = ({ app, db, resolveAuthenticatedUserId, queueNotification }: LookRouteDependencies): void => {
  app.post('/looks', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const payload = createLookBodySchema.parse(request.body);
    const payloadHash = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('hex');

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [payload.id]);

      const existing = await client.query<{
        creator_id: string;
        publication_payload_hash: string | null;
      }>(
        `SELECT creator_id, publication_payload_hash
         FROM looks
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [payload.id]
      );

      if (existing.rowCount) {
        const row = existing.rows[0];
        if (
          row.creator_id === actorUserId
          && row.publication_payload_hash === payloadHash
        ) {
          await client.query('COMMIT');
          reply.code(200);
          return { ok: true, lookId: payload.id, replayed: true };
        }
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: row.creator_id === actorUserId
            ? 'Publication key was already used with different content'
            : 'Look ID belongs to another creator',
          code: 'IDEMPOTENCY_CONFLICT',
        };
      }

      const mediaVerification = await verifyLookMedia(client, {
        actorUserId,
        lookId: payload.id,
        mediaUrl: payload.mediaUrl,
        mediaType: payload.mediaType,
        mediaFinalizationId: payload.mediaFinalizationId,
        mediaAssetId: payload.mediaAssetId,
      });
      if (!mediaVerification.ok) {
        await client.query('ROLLBACK');
        reply.code(mediaVerification.status);
        return {
          ok: false,
          error: mediaVerification.error,
          code: mediaVerification.code,
          ...(mediaVerification.mediaStatus
            ? { mediaStatus: mediaVerification.mediaStatus }
            : {}),
        };
      }

      // Validate the composition document envelope (version, type, id)
      // before persisting. The body is stored as opaque JSONB for WYSIWYG
      // rendering, but the envelope must match the publication context.
      const compositionValidation = validateCompositionDocument(
        payload.compositionDocument,
        { type: 'look', id: payload.id },
      );
      if (!compositionValidation.ok) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: compositionValidation.error,
          code: compositionValidation.code,
        };
      }

      await client.query(
        `INSERT INTO looks (
           id, creator_id, title, caption, media_url, media_type,
           poster_url, download_media_url,
           composition_document, status, visibility,
           upload_finalization_id, media_asset_id, publication_payload_hash
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          payload.id,
          actorUserId,
          payload.title,
          payload.caption,
          mediaVerification.media.resolvedUrl,
          payload.mediaType,
          payload.mediaType === 'video' ? mediaVerification.media.posterUrl : null,
          payload.mediaType === 'video' ? mediaVerification.media.progressiveUrl : null,
          payload.compositionDocument ?? null,
          payload.status,
          payload.visibility,
          mediaVerification.media.finalizationId,
          mediaVerification.media.mediaAssetId,
          payloadHash,
        ]
      );

      for (const tag of payload.tags) {
        const tagId = `${payload.id}_${tag.id}`;
        await client.query(
          `INSERT INTO look_tags (id, look_id, listing_id, label, x, y)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO UPDATE
           SET look_id = EXCLUDED.look_id,
               listing_id = EXCLUDED.listing_id,
               label = EXCLUDED.label,
               x = EXCLUDED.x,
               y = EXCLUDED.y`,
          [tagId, payload.id, tag.listingId ?? null, tag.label, tag.x, tag.y]
        );
      }

      await bindLookMedia(client, {
        actorUserId,
        lookId: payload.id,
        media: mediaVerification.media,
      });

      // Insert carousel slides (positions 1..N; position 0 is the primary media_url).
      if (payload.mediaUrls && payload.mediaUrls.length) {
        const totalSlides = 1 + payload.mediaUrls.length;
        if (totalSlides > 10) {
          await client.query('ROLLBACK');
          reply.code(422);
          return {
            ok: false,
            error: 'A look may have at most 10 media slides (1 primary + 9 carousel)',
            code: 'TOO_MANY_MEDIA_SLIDES',
          };
        }

        for (let i = 0; i < payload.mediaUrls.length; i++) {
          const slide = payload.mediaUrls[i];
          const position = i + 1;
          let resolvedUrl = slide.url;
          let mediaAssetId = slide.mediaAssetId ?? null;
          let slidePosterUrl: string | null = null;
          let slideDownloadUrl: string | null = null;

          if (slide.mediaFinalizationId) {
            const slideVerification = await verifyLookMedia(client, {
              actorUserId,
              lookId: payload.id,
              mediaUrl: slide.url,
              mediaType: slide.mediaType,
              mediaFinalizationId: slide.mediaFinalizationId,
              mediaAssetId: slide.mediaAssetId,
            });
            if (!slideVerification.ok) {
              await client.query('ROLLBACK');
              reply.code(slideVerification.status);
              return {
                ok: false,
                error: slideVerification.error,
                code: slideVerification.code,
                ...(slideVerification.mediaStatus
                  ? { mediaStatus: slideVerification.mediaStatus }
                  : {}),
              };
            }
            resolvedUrl = slideVerification.media.resolvedUrl;
            mediaAssetId = slideVerification.media.mediaAssetId;
            slidePosterUrl = slideVerification.media.posterUrl;
            slideDownloadUrl = slideVerification.media.progressiveUrl;
          }

          await client.query(
            `INSERT INTO look_media (
               id, look_id, media_url, media_type, position,
               media_finalization_id, media_asset_id,
               poster_url, download_media_url
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              `lmedia_${crypto.randomUUID()}`,
              payload.id,
              resolvedUrl,
              slide.mediaType,
              position,
              slide.mediaFinalizationId ?? null,
              mediaAssetId,
              slide.mediaType === 'video' ? slidePosterUrl : null,
              slide.mediaType === 'video' ? slideDownloadUrl : null,
            ]
          );
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    reply.code(201);
    return { ok: true, lookId: payload.id };
  });

  app.get('/looks', async (request) => {
    const params = listLooksQuerySchema.parse(request.query ?? {});
    const viewerUserId = request.authUser?.userId ?? null;

    // The saved lane (?saved=true) — the caller's own look saves, newest save
    // first. It replaces the discovery lanes' ordering and filters:
    //   • `sort` does not apply (a saved look from an unfollowed creator must
    //     not vanish because a follow filter was also sent);
    //   • a non-published `status` does not apply — the lane always renders
    //     published looks, so a save of the caller's own draft never surfaces
    //     as content;
    //   • `creatorId` still composes ("my saves of this creator's looks") —
    //     the join pins the viewer at $1, so it narrows on top;
    //   • the ordering key is the SAVE timestamp (look_saves.created_at), so
    //     the cursor pages on save time, not the look's publish time — the
    //     same datetime-cursor shape as the discovery lanes, with their
    //     documented same-instant limitation.
    // Visibility is fail-closed through the shared gate exactly like every
    // other list: a look downgraded to a tier the caller no longer passes
    // (private tier, followers tier after unfollow, private profile) stops
    // rendering even though the save row survives.
    const savedLane = Boolean(params.saved) && Boolean(viewerUserId);
    if (params.saved && !viewerUserId) {
      // Saved is inherently personal; an anonymous caller has no saves. Same
      // posture as sort=following below.
      return { items: [], nextCursor: null };
    }

    // The caller's own non-published looks (the drafts / archived tab) are a
    // work queue, not a discovery feed — newest-first is the order that means
    // something in it, so the rank is not applied there. Every published lane,
    // including a creator-scoped one, answers `sort=foryou` with the rank; a
    // catalogue that wants publish time asks for `sort=recent` by name.
    const ownDraftsLane =
      !savedLane && Boolean(params.status) && params.status !== 'published';
    const rankedLane = !savedLane && !ownDraftsLane && params.sort === 'foryou';
    const requestedCursor = parseLookListCursor(params.cursor);

    const conditions: string[] = ['1 = 1'];
    const args: unknown[] = [];

    // The saved lane's viewer id is pushed FIRST so the FROM-clause join can
    // reference it as $1 and every later condition keeps composing off
    // args.length exactly as the discovery lanes do.
    if (savedLane) {
      args.push(viewerUserId);
    }

    if (params.creatorId) {
      // Composes with the saved lane ("my saves of this creator's looks") —
      // the join pins the viewer at $1, so this narrows on top of it.
      conditions.push(`l.creator_id = $${args.length + 1}`);
      args.push(params.creatorId);
    }

    if (!savedLane && params.sort === 'following') {
      if (!viewerUserId) {
        return { items: [], nextCursor: null };
      }
      conditions.push(`EXISTS (
        SELECT 1 FROM user_follows uf
        WHERE uf.follower_id = $${args.length + 1}
          AND uf.following_id = l.creator_id
      )`);
      args.push(viewerUserId);
    }

    // A cursor is only honoured by the lane that can page on its key. A value
    // neither lane understands (a rank cursor sent to a newest-first lane, e.g.
    // a client that switched `sort` mid-session) is dropped rather than
    // guessed at: the request is answered as a first page.
    const timeCursor = requestedCursor?.kind === 'time' ? requestedCursor.at : null;
    const rankCursor = rankedLane && requestedCursor?.kind === 'rank' ? requestedCursor : null;

    if (timeCursor) {
      // The ranked lane also accepts an ISO cursor. Pre-upgrade clients hold
      // one, and a publish-time bound is the only meaning it can carry here:
      // the bound stays, the order becomes the rank, and from this page on the
      // lane mints its own rank cursor. The honest edge of that compatibility
      // path: a bound on publish time and an order on rank are different keys,
      // so a look that ranks below the bound but was published after it can
      // surface on a later page.
      const cursorColumn = savedLane ? 'saved.created_at' : 'l.created_at';
      conditions.push(`${cursorColumn} < $${args.length + 1}::timestamptz`);
      args.push(timeCursor);
    }

    if (!savedLane && params.status && params.status !== 'published') {
      if (!viewerUserId) {
        return { items: [] };
      }
      conditions.push(`l.status = $${args.length + 1}`);
      args.push(params.status);
      conditions.push(`l.creator_id = $${args.length + 1}`);
      args.push(viewerUserId);
    } else {
      conditions.push(`l.status = 'published'`);
      if (viewerUserId) {
        if (savedLane) {
          // The join's $1 already carries the viewer — the gate reuses it
          // instead of pushing a second copy of the same id.
          conditions.push(lookVisibilityConditionSql(1));
        } else {
          conditions.push(lookVisibilityConditionSql(args.length + 1));
          args.push(viewerUserId);
        }
      } else {
        conditions.push(lookVisibilityConditionSql(null));
      }
    }

    if (!savedLane && params.creatorId && viewerUserId && params.creatorId !== viewerUserId && params.status && params.status !== 'published') {
      // The creator-tab draft/archived guard — the saved lane forces the
      // published path, so it never reaches this state.
      return { items: [] };
    }

    // The rank is computed once, in the CTE, and both the ordering and the
    // cursor predicate read that one value — a score re-evaluated in the WHERE
    // clause could disagree with the score the same row was sorted by.
    let rankAnchor: string | null = null;
    let looksResult: { rows: Array<LookRow & { rank_score?: string; rank_created_at?: string }> };

    if (rankedLane) {
      // The decay anchor. A continuation pins the anchor its page was scored
      // at — the score decays as the clock moves, so re-anchoring mid-session
      // would reshuffle rows the client already holds and skip the ones it has
      // not reached. A first page anchors on now, and every cursor this page
      // mints carries that same instant forward.
      rankAnchor = rankCursor?.anchor ?? new Date().toISOString();
      const anchorIndex = args.length + 1;
      args.push(rankAnchor);

      let keysetCondition = '';
      if (rankCursor) {
        const scoreIndex = args.length + 1;
        const createdAtIndex = args.length + 2;
        const idIndex = args.length + 3;
        args.push(rankCursor.score, rankCursor.createdAt, rankCursor.id);
        keysetCondition = `(rank_score < $${scoreIndex}::numeric
          OR (rank_score = $${scoreIndex}::numeric
              AND (created_at, id) < ($${createdAtIndex}::timestamptz, $${idIndex}::text)))`;
      }

      looksResult = await db.query<LookRow & { rank_score: string; rank_created_at: string }>(
        `
          WITH ranked_looks AS (
            SELECT ${LOOK_SELECT_COLUMNS},
              ${lookRankScoreSql(anchorIndex)} AS rank_score,
              ${LOOK_RANK_TIMESTAMP_SQL} AS rank_created_at
            FROM looks l
            LEFT JOIN users u ON u.id = l.creator_id
            ${LOOK_RANK_ENGAGEMENT_JOIN_SQL}
            WHERE ${conditions.join(' AND ')}
          )
          SELECT * FROM ranked_looks
          ${keysetCondition ? `WHERE ${keysetCondition}` : ''}
          ORDER BY rank_score DESC, created_at DESC, id DESC
          LIMIT $${args.length + 1}
        `,
        [...args, params.limit + 1]
      );
    } else {
      looksResult = await db.query<LookRow>(
        `
          SELECT ${LOOK_SELECT_COLUMNS}${savedLane ? ', saved.created_at AS saved_at' : ''}
          FROM looks l
          ${savedLane ? 'JOIN look_saves saved ON saved.look_id = l.id AND saved.user_id = $1' : ''}
          LEFT JOIN users u ON u.id = l.creator_id
          WHERE ${conditions.join(' AND ')}
          ORDER BY ${savedLane ? 'saved.created_at' : 'l.created_at'} DESC
          LIMIT $${args.length + 1}
        `,
        [...args, params.limit + 1]
      );
    }

    const hasMore = looksResult.rows.length > params.limit;
    const pageRows = hasMore ? looksResult.rows.slice(0, params.limit) : looksResult.rows;
    const items = await enrichLooks(db, pageRows, viewerUserId);
    // One cursor per order: the ranked lane carries its full rank key, the
    // saved lane carries the last row's SAVE time (its ordering key, not the
    // look's publish time), and the newest-first lanes carry the publish time.
    let nextCursor: string | null = null;
    const lastRow = pageRows[pageRows.length - 1];
    if (hasMore && lastRow) {
      if (rankedLane) {
        const rankScore = lastRow.rank_score;
        const rankCreatedAt = lastRow.rank_created_at;
        // A rank page that did not come back with its rank key cannot continue
        // the walk — inventing a key would skip or repeat rows, so the cursor
        // honestly says stop.
        nextCursor = rankScore != null && rankCreatedAt && rankAnchor
          ? encodeLookRankCursor({
              // Postgres renders numeric as text; carrying that text unchanged
              // is what makes the next page's `rank_score = $n::numeric`
              // compare the same value this page was ordered by.
              score: String(rankScore),
              // Microsecond text straight from Postgres: the JS Date in
              // `created_at` truncates to ms and skips same-millisecond
              // siblings at the boundary.
              createdAt: rankCreatedAt,
              id: lastRow.id,
              anchor: rankAnchor,
            })
          : null;
      } else if (savedLane) {
        nextCursor = lastRow.saved_at ?? null;
      } else {
        nextCursor = lastRow.created_at ?? null;
      }
    }

    return { items, nextCursor };
  });

  app.get('/looks/:lookId', async (request, reply) => {
    const { lookId } = lookIdParamsSchema.parse(request.params);
    const viewerUserId = request.authUser?.userId ?? null;

    const accessRow = await getAccessibleLook(db, lookId, viewerUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    const lookResult = await db.query<LookRow>(
      `SELECT ${LOOK_SELECT_COLUMNS} FROM looks l LEFT JOIN users u ON u.id = l.creator_id WHERE l.id = $1 LIMIT 1`,
      [lookId]
    );

    if (!lookResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    const enriched = (await enrichLooks(db, [lookResult.rows[0]], viewerUserId))[0];

    return { ok: true, look: enriched };
  });

  app.patch('/looks/:lookId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);
    const payload = patchLookBodySchema.parse(request.body);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query<{
        creator_id: string;
        media_url: string;
        media_type: 'image' | 'video';
      }>(
        `SELECT creator_id, media_url, media_type
         FROM looks
         WHERE id = $1
         LIMIT 1
         FOR UPDATE`,
        [lookId],
      );
      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'Look not found' });
      }
      if (existing.rows[0].creator_id !== actorUserId && request.authUser?.role !== 'admin') {
        await client.query('ROLLBACK');
        return reply.code(403).send({ error: 'Not authorised to edit this look' });
      }

      let verifiedMedia: VerifiedLookMedia | null = null;
      const primaryMediaChanged = (
        payload.mediaUrl !== undefined
        && payload.mediaUrl !== existing.rows[0].media_url
      ) || (
        payload.mediaType !== undefined
        && payload.mediaType !== existing.rows[0].media_type
      ) || payload.mediaFinalizationId !== undefined
        || payload.mediaAssetId !== undefined;
      if (primaryMediaChanged) {
        const mediaVerification = await verifyLookMedia(client, {
          actorUserId,
          lookId,
          mediaUrl: payload.mediaUrl ?? existing.rows[0].media_url,
          mediaType: payload.mediaType ?? existing.rows[0].media_type,
          mediaFinalizationId: payload.mediaFinalizationId,
          mediaAssetId: payload.mediaAssetId,
        });
        if (!mediaVerification.ok) {
          await client.query('ROLLBACK');
          return reply.code(mediaVerification.status).send({
            error: mediaVerification.error,
            code: mediaVerification.code,
            ...(mediaVerification.mediaStatus
              ? { mediaStatus: mediaVerification.mediaStatus }
              : {}),
          });
        }
        verifiedMedia = mediaVerification.media;
      }

      // Build the update only after media ownership and lifecycle checks pass.
      const updates: string[] = [];
      const values: unknown[] = [];
      let paramIdx = 1;
      if (payload.title !== undefined) { updates.push(`title = $${paramIdx++}`); values.push(payload.title); }
      if (payload.caption !== undefined) { updates.push(`caption = $${paramIdx++}`); values.push(payload.caption); }
      if (verifiedMedia) {
        const isVideoMedia = (payload.mediaType ?? existing.rows[0].media_type) === 'video';
        updates.push(`media_url = $${paramIdx++}`); values.push(verifiedMedia.resolvedUrl);
        updates.push(`poster_url = $${paramIdx++}`); values.push(isVideoMedia ? verifiedMedia.posterUrl : null);
        updates.push(`download_media_url = $${paramIdx++}`); values.push(isVideoMedia ? verifiedMedia.progressiveUrl : null);
        updates.push(`upload_finalization_id = $${paramIdx++}`); values.push(verifiedMedia.finalizationId);
        updates.push(`media_asset_id = $${paramIdx++}`); values.push(verifiedMedia.mediaAssetId);
      }
      if (payload.mediaType !== undefined) { updates.push(`media_type = $${paramIdx++}`); values.push(payload.mediaType); }
      if (payload.compositionDocument !== undefined) {
        // Validate the composition document envelope on update too.
        if (payload.compositionDocument !== null) {
          const compositionValidation = validateCompositionDocument(
            payload.compositionDocument,
            { type: 'look', id: lookId },
          );
          if (!compositionValidation.ok) {
            await client.query('ROLLBACK');
            return reply.code(422).send({
              error: compositionValidation.error,
              code: compositionValidation.code,
            });
          }
        }
        updates.push(`composition_document = $${paramIdx++}::jsonb`);
        values.push(payload.compositionDocument === null ? null : JSON.stringify(payload.compositionDocument));
      }
      if (payload.visibility !== undefined) { updates.push(`visibility = $${paramIdx++}`); values.push(payload.visibility); }
      if (payload.status !== undefined) { updates.push(`status = $${paramIdx++}`); values.push(payload.status); }
      // A later edit means the original create payload is no longer an exact
      // representation of this row; fail closed if that create is replayed.
      updates.push('publication_payload_hash = NULL');
      updates.push('updated_at = NOW()');

      if (updates.length > 1 || payload.tags !== undefined) {
        values.push(lookId);
        await client.query(`UPDATE looks SET ${updates.join(', ')} WHERE id = $${paramIdx}`, values);
      }

      if (payload.tags !== undefined) {
        await client.query('DELETE FROM look_tags WHERE look_id = $1', [lookId]);
        for (const tag of payload.tags) {
          await client.query(
            `INSERT INTO look_tags (id, look_id, listing_id, x, y, label)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [`${lookId}_${tag.id}`, lookId, tag.listingId ?? null, tag.x, tag.y, tag.label]
          );
        }
      }
      if (verifiedMedia) {
        await bindLookMedia(client, { actorUserId, lookId, media: verifiedMedia });
      }

      // Replace carousel slides when provided. Existing rows are deleted and
      // re-inserted so the position sequence stays contiguous. Only entries
      // carrying a mediaFinalizationId are verified (others are treated as
      // already-published URLs, e.g. copied during a repost).
      if (payload.mediaUrls !== undefined) {
        const totalSlides = 1 + payload.mediaUrls.length;
        if (totalSlides > 10) {
          await client.query('ROLLBACK');
          return reply.code(422).send({
            error: 'A look may have at most 10 media slides (1 primary + 9 carousel)',
            code: 'TOO_MANY_MEDIA_SLIDES',
          });
        }

        await client.query('DELETE FROM look_media WHERE look_id = $1', [lookId]);

        for (let i = 0; i < payload.mediaUrls.length; i++) {
          const slide = payload.mediaUrls[i];
          const position = i + 1;
          let resolvedUrl = slide.url;
          let mediaAssetId = slide.mediaAssetId ?? null;
          let slidePosterUrl: string | null = null;
          let slideDownloadUrl: string | null = null;

          if (slide.mediaFinalizationId) {
            const slideVerification = await verifyLookMedia(client, {
              actorUserId,
              lookId,
              mediaUrl: slide.url,
              mediaType: slide.mediaType,
              mediaFinalizationId: slide.mediaFinalizationId,
              mediaAssetId: slide.mediaAssetId,
            });
            if (!slideVerification.ok) {
              await client.query('ROLLBACK');
              return reply.code(slideVerification.status).send({
                error: slideVerification.error,
                code: slideVerification.code,
                ...(slideVerification.mediaStatus
                  ? { mediaStatus: slideVerification.mediaStatus }
                  : {}),
              });
            }
            resolvedUrl = slideVerification.media.resolvedUrl;
            mediaAssetId = slideVerification.media.mediaAssetId;
            slidePosterUrl = slideVerification.media.posterUrl;
            slideDownloadUrl = slideVerification.media.progressiveUrl;
          }

          await client.query(
            `INSERT INTO look_media (
               id, look_id, media_url, media_type, position,
               media_finalization_id, media_asset_id,
               poster_url, download_media_url
             )
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [
              `lmedia_${crypto.randomUUID()}`,
              lookId,
              resolvedUrl,
              slide.mediaType,
              position,
              slide.mediaFinalizationId ?? null,
              mediaAssetId,
              slide.mediaType === 'video' ? slidePosterUrl : null,
              slide.mediaType === 'video' ? slideDownloadUrl : null,
            ]
          );
        }
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    return { ok: true, lookId };
  });

  app.delete('/looks/:lookId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const ownerResult = await client.query<{ creator_id: string }>(
        `SELECT creator_id FROM looks WHERE id = $1 LIMIT 1 FOR UPDATE`,
        [lookId],
      );

      const owner = ownerResult.rows[0];
      if (!owner) {
        await client.query('ROLLBACK');
        reply.code(404);
        return { ok: false, error: 'Look not found' };
      }

      if (owner.creator_id !== actorUserId && request.authUser?.role !== 'admin') {
        await client.query('ROLLBACK');
        reply.code(403);
        return { ok: false, error: 'Forbidden' };
      }

      await client.query(
        `UPDATE media_bindings
         SET removed_at = NOW()
         WHERE target_type = 'look'
           AND target_ref_id = $1
           AND removed_at IS NULL`,
        [lookId],
      );
      await client.query(`DELETE FROM looks WHERE id = $1`, [lookId]);
      await client.query('COMMIT');
      return { ok: true };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  // ── Look repost ────────────────────────────────────────────────────

  app.post('/looks/:lookId/repost', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);

    // 1. Fetch the source look (must be published + public)
    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    // 2. Fetch the full source look data
    const sourceResult = await db.query<LookRow>(
      `SELECT ${LOOK_SELECT_COLUMNS} FROM looks l LEFT JOIN users u ON u.id = l.creator_id WHERE l.id = $1 LIMIT 1`,
      [lookId]
    );
    if (!sourceResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }
    const source = sourceResult.rows[0];

    // 3. Prevent self-repost
    if (source.creator_id === actorUserId) {
      reply.code(422);
      return { ok: false, error: 'Cannot repost your own look' };
    }

    // 4. Generate a new look ID
    const newLookId = `repost_${crypto.randomUUID()}`;

    // 5. Create the repost — copies media, tags, composition, but NOT media verification
    //    (the media is already verified from the original). Sets source_look_id for attribution.
    const client = await db.connect();
    try {
      await client.query('BEGIN');

      await client.query(
        `INSERT INTO looks (
          id, creator_id, title, caption, media_url, media_type,
          poster_url, download_media_url,
          composition_document, status, visibility,
          source_look_id, reposted_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'published', 'public', $10, NOW())`,
        [
          newLookId,
          actorUserId,
          source.title,
          source.caption,
          source.media_url,
          source.media_type,
          source.poster_url,
          source.download_media_url,
          source.composition_document,
          lookId,
        ]
      );

      // Copy carousel slides — reposting a multi-slide look must not
      // silently drop slides 2..N.
      await client.query(
        `INSERT INTO look_media (
           id, look_id, media_url, media_type, position,
           media_finalization_id, media_asset_id,
           poster_url, download_media_url
         )
         SELECT 'lmedia_' || gen_random_uuid()::text,
                $2, media_url, media_type, position,
                media_finalization_id, media_asset_id,
                poster_url, download_media_url
         FROM look_media
         WHERE look_id = $1`,
        [lookId, newLookId]
      );

      // Copy tags from the source look
      const tagsResult = await client.query<{ id: string; listing_id: string | null; label: string; x: string; y: string }>(
        `SELECT id, listing_id, label, x, y FROM look_tags WHERE look_id = $1`,
        [lookId]
      );
      for (const tag of tagsResult.rows) {
        const newTagId = `${newLookId}_${tag.id.replace(`${lookId}_`, '')}`;
        await client.query(
          `INSERT INTO look_tags (id, look_id, listing_id, label, x, y)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING`,
          [newTagId, newLookId, tag.listing_id, tag.label, Number(tag.x), Number(tag.y)]
        );
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    reply.code(201);
    return { ok: true, lookId: newLookId };
  });

  // ── Related looks ──────────────────────────────────────────────────

  app.get('/looks/:lookId/related', async (request) => {
    const { lookId } = lookIdParamsSchema.parse(request.params);
    const viewerUserId = request.authUser?.userId ?? null;
    const query = z.object({
      cursor: z.string().max(200).optional(),
      limit: z.coerce.number().int().min(1).max(60).default(24),
    }).parse(request.query ?? {});
    const cursor = decodeRelatedLooksCursor(query.cursor);

    // 1. Get the source look's tag listing_ids
    const sourceTags = await db.query<{ listing_id: string | null }>(
      `SELECT listing_id FROM look_tags WHERE look_id = $1 AND listing_id IS NOT NULL`,
      [lookId]
    );
    const sourceListingIds = sourceTags.rows.map(r => r.listing_id).filter(Boolean) as string[];

    // 2. Get the source look's creator (to exclude)
    const sourceLook = await db.query<{ creator_id: string }>(
      `SELECT creator_id FROM looks WHERE id = $1 LIMIT 1`,
      [lookId]
    );
    const sourceCreatorId = sourceLook.rows[0]?.creator_id;

    const conditions: string[] = [
      `l.status = 'published'`,
      `l.id <> $1`,
    ];
    const args: unknown[] = [lookId];
    let argIdx = 2;

    if (sourceCreatorId) {
      conditions.push(`l.creator_id <> $${argIdx++}`);
      args.push(sourceCreatorId);
    }

    if (viewerUserId) {
      conditions.push(lookVisibilityConditionSql(argIdx++));
      args.push(viewerUserId);
    } else {
      conditions.push(lookVisibilityConditionSql(null));
    }

    // Rank key: (tag overlap DESC, created_at DESC, id DESC). The cursor
    // carries the whole key — a created_at-only cursor under an overlap-first
    // order skips older high-overlap looks and repeats newer low-overlap ones.
    let relatedSelect = '';
    let overlapExpr = '0';
    if (sourceListingIds.length > 0) {
      relatedSelect = `
        LEFT JOIN (
          SELECT look_id, COUNT(*)::int AS overlap_count
          FROM look_tags
          WHERE listing_id = ANY($${argIdx++}::text[])
          GROUP BY look_id
        ) overlap ON overlap.look_id = l.id
      `;
      args.push(sourceListingIds);
      overlapExpr = 'COALESCE(overlap.overlap_count, 0)';
    }

    if (cursor) {
      const o = argIdx++;
      const c = argIdx++;
      const i = argIdx++;
      conditions.push(
        `(${overlapExpr} < $${o}::int
          OR (${overlapExpr} = $${o}::int AND (l.created_at, l.id) < ($${c}::timestamptz, $${i}::text)))`,
      );
      args.push(cursor.overlap, cursor.createdAt, cursor.id);
    }

    const looksResult = await db.query<LookRow & { related_overlap: number; related_created_at: string }>(
      `
      SELECT ${LOOK_SELECT_COLUMNS}, ${overlapExpr} AS related_overlap,
        to_char(l.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS related_created_at
      FROM looks l
      LEFT JOIN users u ON u.id = l.creator_id
      ${relatedSelect}
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${overlapExpr} DESC, l.created_at DESC, l.id DESC
      LIMIT $${argIdx}
      `,
      [...args, query.limit + 1]
    );

    const hasMore = looksResult.rows.length > query.limit;
    const pageRows = hasMore ? looksResult.rows.slice(0, query.limit) : looksResult.rows;
    const items = await enrichLooks(db, pageRows, viewerUserId);
    const last = pageRows[pageRows.length - 1];
    const nextCursor = hasMore && last
      ? encodeRelatedLooksCursor({
          overlap: Number(last.related_overlap) || 0,
          // Microsecond text from Postgres: a JS Date would truncate to ms and
          // skip same-millisecond siblings at the page boundary.
          createdAt: last.related_created_at,
          id: last.id,
        })
      : null;

    return { items, nextCursor };
  });

  // ── Look likes ─────────────────────────────────────────────────────

  app.post('/looks/:lookId/like', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    await db.query(
      `INSERT INTO look_likes (look_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [lookId, actorUserId]
    );

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_likes WHERE look_id = $1`,
      [lookId]
    );

    return { ok: true, likeCount: Number(countResult.rows[0]?.count ?? 0), likedByViewer: true };
  });

  app.delete('/looks/:lookId/like', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    await db.query(
      `DELETE FROM look_likes WHERE look_id = $1 AND user_id = $2`,
      [lookId, actorUserId]
    );

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_likes WHERE look_id = $1`,
      [lookId]
    );

    return { ok: true, likeCount: Number(countResult.rows[0]?.count ?? 0), likedByViewer: false };
  });

  // ── Look saves ─────────────────────────────────────────────────────

  app.post('/looks/:lookId/save', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    await db.query(
      `INSERT INTO look_saves (look_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [lookId, actorUserId]
    );

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_saves WHERE look_id = $1`,
      [lookId]
    );

    return { ok: true, saveCount: Number(countResult.rows[0]?.count ?? 0), savedByViewer: true };
  });

  app.delete('/looks/:lookId/save', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    await db.query(
      `DELETE FROM look_saves WHERE look_id = $1 AND user_id = $2`,
      [lookId, actorUserId]
    );

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_saves WHERE look_id = $1`,
      [lookId]
    );

    return { ok: true, saveCount: Number(countResult.rows[0]?.count ?? 0), savedByViewer: false };
  });

  // ── Look comments ──────────────────────────────────────────────────

  app.get('/looks/:lookId/comments', async (request, reply) => {
    const { lookId } = lookIdParamsSchema.parse(request.params);
    const viewerUserId = request.authUser?.userId ?? null;

    const accessRow = await getAccessibleLook(db, lookId, viewerUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    const commentsResult = await db.query<{
      id: string;
      look_id: string;
      author_id: string;
      parent_id: string | null;
      body: string;
      created_at: string;
      updated_at: string;
      deleted_at: string | null;
      author_username: string | null;
      author_avatar: string | null;
      author_verified: boolean;
      like_count: string;
      reply_count: string;
      liked_by_viewer: boolean;
    }>(
      `
        SELECT c.id, c.look_id, c.author_id, c.parent_id, c.body, c.created_at, c.updated_at,
          c.deleted_at,
          u.username AS author_username,
          u.avatar AS author_avatar,
          EXISTS (
            SELECT 1 FROM seller_trust_evidence ste
            WHERE ste.seller_id = c.author_id
              AND ste.code IN ('identity_checked', 'trader_verified')
              AND ste.state = 'active'
              AND (ste.expires_at IS NULL OR ste.expires_at > NOW())
          ) AS author_verified,
          COALESCE(lc.like_count, '0') AS like_count,
          COALESCE(rc.reply_count, '0') AS reply_count,
          COALESCE(lv.liked, false) AS liked_by_viewer
        FROM look_comments c
        LEFT JOIN users u ON u.id = c.author_id
        LEFT JOIN (
          SELECT comment_id, COUNT(*)::text AS like_count
          FROM look_comment_likes GROUP BY comment_id
        ) lc ON lc.comment_id = c.id
        LEFT JOIN (
          SELECT parent_id, COUNT(*)::text AS reply_count
          FROM look_comments
          WHERE parent_id IS NOT NULL AND deleted_at IS NULL
          GROUP BY parent_id
        ) rc ON rc.parent_id = c.id
        LEFT JOIN (
          SELECT comment_id, true AS liked
          FROM look_comment_likes WHERE user_id = $2
        ) lv ON lv.comment_id = c.id
        WHERE c.look_id = $1
          AND (
            c.deleted_at IS NULL
            OR EXISTS (
              SELECT 1 FROM look_comments r
              WHERE r.parent_id = c.id AND r.deleted_at IS NULL
            )
          )
        ORDER BY c.parent_id NULLS FIRST, c.created_at ASC
        LIMIT 500
      `,
      [lookId, viewerUserId]
    );

    return {
      items: commentsResult.rows.map((row) => ({
        id: row.id,
        lookId: row.look_id,
        authorId: row.author_id,
        parentId: row.parent_id,
        author: {
          id: row.author_id,
          username: row.author_username,
          avatar: row.author_avatar,
          verified: Boolean(row.author_verified),
        },
        // Tombstones never serve their body (privacy) — the UI renders a
        // "Deleted comment" placeholder so live replies keep their context.
        body: row.deleted_at ? '' : row.body,
        deleted: row.deleted_at !== null,
        likeCount: Number(row.like_count),
        likedByViewer: row.liked_by_viewer,
        replyCount: Number(row.reply_count),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })),
    };
  });

  app.post('/looks/:lookId/comments', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId } = lookIdParamsSchema.parse(request.params);
    const payload = createCommentBodySchema.parse(request.body);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    // Validate parentId if provided: must be a live root comment on the same look
    let resolvedParentId: string | null = null;
    let replyTargetAuthorId: string | null = null;
    if (payload.parentId) {
      const parentResult = await db.query<{ id: string; parent_id: string | null; deleted_at: string | null; author_id: string }>(
        `SELECT id, parent_id, deleted_at, author_id FROM look_comments WHERE id = $1 AND look_id = $2 LIMIT 1`,
        [payload.parentId, lookId]
      );
      const parent = parentResult.rows[0];
      if (!parent || parent.deleted_at) {
        reply.code(404);
        return { ok: false, error: 'Parent comment not found' };
      }
      // Flatten replies-to-replies to the root (Instagram 2-level model)
      resolvedParentId = parent.parent_id ?? parent.id;
      // The notified author is the RESOLVED root's author: a reply-to-reply
      // reads as a reply to the root thread in the flattened sheet, so the
      // person it tells is the thread's author, not the comment it tapped.
      if (parent.parent_id) {
        const rootResult = await db.query<{ author_id: string }>(
          `SELECT author_id FROM look_comments WHERE id = $1 AND look_id = $2 AND deleted_at IS NULL LIMIT 1`,
          [resolvedParentId, lookId]
        );
        replyTargetAuthorId = rootResult.rows[0]?.author_id ?? parent.author_id;
      } else {
        replyTargetAuthorId = parent.author_id;
      }
    }

    // Idempotent insert: replaying the same client-generated id after an
    // unknown-outcome network drop must never duplicate the comment (§37.7).
    await db.query(
      `INSERT INTO look_comments (id, look_id, author_id, body, parent_id)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO NOTHING`,
      [payload.id, lookId, actorUserId, payload.body, resolvedParentId]
    );

    const commentResult = await db.query<{
      id: string;
      author_id: string;
      parent_id: string | null;
      body: string;
      created_at: string;
      updated_at: string;
      author_username: string | null;
      author_avatar: string | null;
      author_verified: boolean;
    }>(
      `
        SELECT c.id, c.author_id, c.parent_id, c.body, c.created_at, c.updated_at,
          u.username AS author_username,
          u.avatar AS author_avatar,
          EXISTS (
            SELECT 1 FROM seller_trust_evidence ste
            WHERE ste.seller_id = c.author_id
              AND ste.code IN ('identity_checked', 'trader_verified')
              AND ste.state = 'active'
              AND (ste.expires_at IS NULL OR ste.expires_at > NOW())
          ) AS author_verified
        FROM look_comments c
        LEFT JOIN users u ON u.id = c.author_id
        WHERE c.id = $1 LIMIT 1
      `,
      [payload.id]
    );

    const row = commentResult.rows[0];
    if (!row) {
      reply.code(500);
      return { ok: false, error: 'Failed to create comment' };
    }

    // A conflicting id owned by someone else is a client bug, not a replay.
    if (row.author_id !== actorUserId) {
      reply.code(409);
      return { ok: false, error: 'Comment id already in use' };
    }

    // ── Comment-engagement notification ──
    // A comment on a look tells its creator; a reply tells the resolved
    // root thread's author. The comment is already durable at this point —
    // the notification is best-effort and NEVER fails the request: a queue
    // outage must not turn a posted comment into an error. Self-comments
    // notify nobody (the recipient IS the actor). The windowed idempotency
    // key collapses a burst of comments from one person on one look to a
    // single row per LOOK_COMMENT_NOTIFY_WINDOW_MS.
    const notificationRecipientId = resolvedParentId ? replyTargetAuthorId : accessRow.creator_id;
    if (queueNotification && notificationRecipientId && notificationRecipientId !== actorUserId) {
      const isReply = Boolean(resolvedParentId);
      const windowIndex = Math.floor(Date.now() / LOOK_COMMENT_NOTIFY_WINDOW_MS);
      const preview = row.body.trim().slice(0, 140);
      // Two explicit calls, one per event type: the notification contract
      // test scans every emit site for a literal eventType, so the type is
      // written at the call, never resolved through a variable.
      try {
        if (isReply) {
          await queueNotification({
            userId: notificationRecipientId,
            title: 'New reply on your look',
            body: preview || 'Someone replied to your comment.',
            eventType: 'look_comment_replyed',
            actorUserId,
            payload: {
              event: 'look_comment_replyed',
              // The registry's per-(look, actor) aggregation key names both.
              actorUserId,
              lookId,
              lookTitle: accessRow.title || null,
              lookImage: accessRow.media_url || null,
              commentId: row.id,
              parentCommentId: resolvedParentId,
            },
            // The look detail is the object — the conversation continues there.
            route: { screen: 'LookDetail', params: { lookId } },
            imageUrl: accessRow.media_url || undefined,
            idempotencyKey: `look_reply_${lookId}_${actorUserId}_${windowIndex}`,
            metadata: { source: 'look_comment' },
          });
        } else {
          await queueNotification({
            userId: notificationRecipientId,
            title: 'New comment on your look',
            body: preview || 'Someone commented on your look.',
            eventType: 'look_commented',
            actorUserId,
            payload: {
              event: 'look_commented',
              actorUserId,
              lookId,
              lookTitle: accessRow.title || null,
              lookImage: accessRow.media_url || null,
              commentId: row.id,
              parentCommentId: null,
            },
            route: { screen: 'LookDetail', params: { lookId } },
            imageUrl: accessRow.media_url || undefined,
            idempotencyKey: `look_comment_${lookId}_${actorUserId}_${windowIndex}`,
            metadata: { source: 'look_comment' },
          });
        }
      } catch {
        // The comment stands; the notification is a convenience, not part of
        // the write. A dropped emit is logged by the queue itself upstream.
      }
    }

    reply.code(201);
    return {
      ok: true,
      comment: {
        id: row.id,
        lookId,
        authorId: row.author_id,
        parentId: row.parent_id,
        author: {
          id: row.author_id,
          username: row.author_username,
          avatar: row.author_avatar,
          verified: Boolean(row.author_verified),
        },
        body: row.body,
        deleted: false,
        likeCount: 0,
        likedByViewer: false,
        replyCount: 0,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    };
  });

  app.delete('/looks/:lookId/comments/:commentId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId, commentId } = commentParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    const commentResult = await db.query<{ author_id: string; deleted_at: string | null }>(
      `SELECT author_id, deleted_at FROM look_comments WHERE id = $1 AND look_id = $2 LIMIT 1`,
      [commentId, lookId]
    );

    const comment = commentResult.rows[0];
    if (!comment || comment.deleted_at) {
      reply.code(404);
      return { ok: false, error: 'Comment not found' };
    }

    if (comment.author_id !== actorUserId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden' };
    }

    // Tombstone model (X/Threads): a deleted comment with live replies keeps
    // its row so the reply thread survives; leaf comments are hard-deleted.
    const repliesResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_comments WHERE parent_id = $1 AND deleted_at IS NULL`,
      [commentId]
    );
    const hasLiveReplies = Number(repliesResult.rows[0]?.count ?? 0) > 0;

    if (hasLiveReplies) {
      await db.query(`UPDATE look_comments SET deleted_at = NOW() WHERE id = $1`, [commentId]);
    } else {
      await db.query(`DELETE FROM look_comments WHERE id = $1`, [commentId]);
    }
    return { ok: true };
  });

  // ── Comment likes ───────────────────────────────────────────────────

  app.post('/looks/:lookId/comments/:commentId/like', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId, commentId } = commentParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    const commentResult = await db.query<{ id: string }>(
      `SELECT id FROM look_comments WHERE id = $1 AND look_id = $2 LIMIT 1`,
      [commentId, lookId]
    );
    if (!commentResult.rows[0]) {
      reply.code(404);
      return { ok: false, error: 'Comment not found' };
    }

    await db.query(
      `INSERT INTO look_comment_likes (comment_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [commentId, actorUserId]
    );

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_comment_likes WHERE comment_id = $1`,
      [commentId]
    );

    return { ok: true, likeCount: Number(countResult.rows[0]?.count ?? 0), likedByViewer: true };
  });

  app.delete('/looks/:lookId/comments/:commentId/like', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { lookId, commentId } = commentParamsSchema.parse(request.params);

    const accessRow = await getAccessibleLook(db, lookId, actorUserId);
    if (!accessRow) {
      reply.code(404);
      return { ok: false, error: 'Look not found' };
    }

    await db.query(
      `DELETE FROM look_comment_likes WHERE comment_id = $1 AND user_id = $2`,
      [commentId, actorUserId]
    );

    const countResult = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM look_comment_likes WHERE comment_id = $1`,
      [commentId]
    );

    return { ok: true, likeCount: Number(countResult.rows[0]?.count ?? 0), likedByViewer: false };
  });
};
