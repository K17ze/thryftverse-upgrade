import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import {commandFingerprint} from '../../../../packages/domain/attempts.js';
import { publishRealtimeEvent } from '../lib/realtime.js';
import {
  listingImagePlaceholderByUrlSql,
  mediaAssetPlaceholderByIdSql,
  mediaAssetPlaceholderByUrlSql,
  projectMediaPlaceholder,
  type MediaPlaceholderSource,
} from '../lib/media/mediaPlaceholder.js';
import { resolveVisibleLookSources, type LookSourceProjection } from './looks.js';
import {
  buildMoodboardSnapshot,
  insertMoodboardVersion,
  type MoodboardSnapshot,
} from '../lib/moodboardSnapshot.js';
// The private-profile privacy policy is the shared gate authority
// (lib/socialPrivacyGate.ts, owned by the profile surface). A private
// profile hides its social content — Looks AND Boards — from non-followers;
// every board read path must honour the same predicate so the setting's
// promise holds wherever the board data is served.
import { canViewPrivateSocialContent, privateProfileGateConditionSql } from '../lib/socialPrivacyGate.js';

type ApiError = Error & { code: string; statusCode?: number };
type CreateApiError = (code: string, message: string, details?: Record<string, unknown>) => ApiError;
type ResolveAuthenticatedUserId = (request: FastifyRequest, requestedUserId?: string) => string;
type EnsureUserExists = (userId: string) => Promise<void>;

type MoodboardRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  createApiError: CreateApiError;
  resolveAuthenticatedUserId: ResolveAuthenticatedUserId;
  ensureUserExists: EnsureUserExists;
};

const listMoodboardsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(24),
  offset: z.coerce.number().int().min(0).default(0),
  q: z.string().trim().max(120).optional(),
  theme: z.string().trim().max(80).optional(),
  // Trash view (wave 87): owner-only listing of soft-deleted boards. The
  // default list never carries trashed rows; this flag inverts the predicate
  // for the restore surface and nothing else.
  trashed: z.coerce.boolean().default(false),
});

const publicMoodboardsQuerySchema = listMoodboardsQuerySchema.extend({
  creatorId: z.string().trim().min(1).max(120).optional(),
});

const relatedMoodboardsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(24).default(12),
  offset: z.coerce.number().int().min(0).default(0),
});

const createMoodboardSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  visibility: z.enum(['public', 'private']).default('private'),
  coverImageUrl: z.string().trim().max(1000).default(''),
  theme: z.string().trim().max(80).default('theme-linen'),
  // Authoring-session creation identity (migration 371 / R4). The editor
  // persists one key per board-creation session and retries carry it —
  // the backend dedupes on (creator_id, creation_key) so a dropped
  // response can never mint a second board. Optional: older clients and
  // non-editor creates keep the keyless path.
  creationKey: z.string().trim().min(1).max(120).optional(),
});

const updateMoodboardSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(2000).optional(),
  visibility: z.enum(['public', 'private']).optional(),
  coverImageUrl: z.string().trim().max(1000).optional(),
  theme: z.string().trim().max(80).optional(),
});

const addItemSchema = z.object({
  listingId: z.string().trim().max(120).optional(),
  lookId: z.string().trim().max(120).optional(),
  mediaUrl: z.string().trim().max(1000).default(''),
  mediaFinalizationId: z.string().trim().max(120).optional(),
  mediaAssetId: z.string().trim().max(120).optional(),
  mediaType: z.enum(['image', 'video']).default('image'),
  title: z.string().trim().max(200).default(''),
  priceGbp: z.coerce.number().min(0).default(0),
  // Create-time only: no op, route or UI updates an item's caption after
  // add (the op vocabulary has item.transform for position, not content).
  // The web canvas reads it as a third-priority title fallback; the mobile
  // app does not render it. An item.update op is a deliberate deferral —
  // a new op type + handler + realtime + client + editor affordance for a
  // field with no mobile reader is disproportionate (wave 88 ruling).
  caption: z.string().trim().max(500).default(''),
  aspectRatio: z.coerce.number().min(0.2).max(5).default(1),
  positionX: z.coerce.number().min(0).max(1).default(0.5),
  positionY: z.coerce.number().min(0).max(1).default(0.5),
  rotation: z.coerce.number().default(0),
  scale: z.coerce.number().min(0.1).max(10).default(1.0),
});

const updateItemPositionSchema = z.object({
  positionX: z.coerce.number().min(0).max(1).optional(),
  positionY: z.coerce.number().min(0).max(1).optional(),
  rotation: z.coerce.number().optional(),
  scale: z.coerce.number().min(0.1).max(10).optional(),
});

const reorderItemSchema = z.object({
  direction: z.enum(['front', 'back']),
});

const submitOperationSchema = z.object({
  clientOperationId: z.string().trim().min(1).max(120),
  baseRevision: z.coerce.number().int().min(0),
  type: z.enum(['item.add', 'item.transform', 'item.remove', 'item.reorder', 'board.theme', 'board.rename', 'board.visibility', 'board.update']),
  itemId: z.string().trim().max(120).optional(),
  payload: z.record(z.unknown()),
});

const createCommentSchema = z.object({
  itemId: z.string().trim().max(120).optional(),
  body: z.string().trim().min(1).max(2000),
});

const resolveCommentSchema = z.object({
  resolved: z.boolean(),
});

const createInviteSchema = z.object({
  role: z.enum(['editor', 'commenter', 'viewer']).default('editor'),
  recipientUserId: z.string().trim().max(120).optional(),
});

const acceptInviteSchema = z.object({
  token: z.string().trim().min(1).max(120),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['editor', 'commenter', 'viewer']),
});

const createVersionSchema = z.object({
  label: z.string().trim().max(120).optional(),
});

const pinVersionSchema = z.object({
  isPinned: z.boolean(),
});

type MoodboardRow = {
  id: string;
  creator_id: string;
  title: string;
  description: string;
  visibility: string;
  cover_image_url: string;
  theme: string;
  created_at: string;
  updated_at: string;
  revision: string | number;
  deleted_at: string | null;
  updated_by: string | null;
  curator_name: string | null;
  curator_avatar: string | null;
  /** JSONB placeholder projection of the cover media, or NULL. */
  cover_media: MediaPlaceholderSource | null;
};

/**
 * The moodboard_items row shape the item-read seam serves. Exported because
 * the poster routes' moodboard read maps its items through the SAME seam
 * (MOODBOARD_ITEM_SELECT_COLUMNS + resolveLookSourcesFor + mapItem) — the
 * re-resolve contract has no per-route copies.
 */
export type MoodboardItemRow = {
  id: string;
  moodboard_id: string;
  listing_id: string | null;
  source_type: string;
  source_look_id: string | null;
  media_type: string;
  media_url: string;
  poster_url: string;
  aspect_ratio: string | number;
  media_asset_id: string | null;
  title: string;
  price_gbp: string | number;
  caption: string;
  position_x: string | number;
  position_y: string | number;
  rotation: string | number;
  scale: string | number;
  sort_order: number;
  created_at: string;
  revision: string | number;
  deleted_at: string | null;
  /** JSONB placeholder projection of the item's media, or NULL. */
  item_media: MediaPlaceholderSource | null;
};

type MoodboardCommentRow = {
  id: string;
  board_id: string;
  author_id: string;
  item_id: string | null;
  body: string;
  resolved: boolean;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  author_name: string | null;
  author_avatar: string | null;
};

// The snapshot shape lives in lib/moodboardSnapshot.ts — the manual version
// route, the restore checkpoint and the publish checkpoint all build the
// same document through the shared builder.

const moodboardTopic = (boardId: string) => `moodboard:${boardId}`;

// ── Theme catalog — canonical source of truth for canvas themes ──
// The frontend mirrors these in LOCAL_THEME_FALLBACK for synchronous
// getThemeById() lookups; this route is the source of truth for the
// theme picker rail.
const MOODBOARD_THEMES = [
  { id: 'theme-linen', label: 'Linen', backgroundColor: '#F7F4EE', accentColor: '#8A6A3F', fontColor: '#2A2A2A' },
  { id: 'theme-noir', label: 'Noir', backgroundColor: '#1A1A1A', accentColor: '#C9A46A', fontColor: '#F4F0E8' },
  { id: 'theme-sage', label: 'Sage', backgroundColor: '#E8EDE6', accentColor: '#4A6741', fontColor: '#2A3A28' },
  { id: 'theme-blush', label: 'Blush', backgroundColor: '#F5E6E4', accentColor: '#9A6B7A', fontColor: '#4A2A30' },
  { id: 'theme-stone', label: 'Stone', backgroundColor: '#E5E2DC', accentColor: '#6B6B6B', fontColor: '#333333' },
  { id: 'theme-midnight', label: 'Midnight', backgroundColor: '#0F1A2E', accentColor: '#4A7AC4', fontColor: '#E8EDF5' },
];

const MOODBOARD_SELECT_COLUMNS = `
  m.id, m.creator_id, m.title, m.description, m.visibility,
  m.cover_image_url, m.theme, m.created_at, m.updated_at,
  m.revision, m.deleted_at, m.updated_by,
  COALESCE(
    ${mediaAssetPlaceholderByUrlSql('m.cover_image_url')},
    ${listingImagePlaceholderByUrlSql('m.cover_image_url')}
  ) AS cover_media,
  u.display_name AS curator_name, u.avatar AS curator_avatar
`;

export const MOODBOARD_ITEM_SELECT_COLUMNS = `
  id, moodboard_id, listing_id, source_type, source_look_id, media_type,
  media_url, poster_url, aspect_ratio, media_asset_id, title, price_gbp, caption,
  position_x, position_y, rotation, scale, sort_order, created_at,
  revision, deleted_at,
  COALESCE(
    ${mediaAssetPlaceholderByIdSql('moodboard_items.media_asset_id')},
    /* The URL fallback must name the URL the client actually renders —
       imageUri (poster still for video items), not the playable video URL. */
    ${listingImagePlaceholderByUrlSql(
      `CASE WHEN moodboard_items.media_type = 'video'
            THEN moodboard_items.poster_url
            ELSE moodboard_items.media_url END`,
    )}
  ) AS item_media
`;

/**
 * Map one item row, overlaying its look source's LIVE state when the row is
 * look-sourced.
 *
 * The media decision (item 4 of the looks backlog): look items RE-RESOLVE
 * against their source row at read time instead of trusting the add-time
 * snapshot. The look is the source of truth — a curator's board represents
 * "this look", so creator edits propagate, and a source that has since been
 * deleted or downgraded to a tier this viewer cannot pass degrades honestly
 * (empty media + `sourceUnavailable`) instead of rendering a stale snapshot
 * the viewer has no right to see. `lookSources` comes from
 * resolveVisibleLookSources (the one visibility policy); a look id missing
 * from it is gone or invisible to this viewer.
 */
export function mapItem(row: MoodboardItemRow, lookSources: Map<string, LookSourceProjection>) {
  const isVideo = row.media_type === 'video';
  const placeholder = projectMediaPlaceholder(row.item_media);
  const live = row.source_type === 'look' && row.source_look_id
    ? lookSources.get(row.source_look_id) ?? null
    : null;
  const unavailable = row.source_type === 'look' && !live;
  // A placeholder was resolved for the snapshot URL at query time — it is
  // only truthful while the live media is the same media. A changed source
  // drops it (fail-closed: null means the designed no-placeholder state).
  const placeholderLive =
    !live || (live.mediaUrl === row.media_url && live.posterUrl === (row.poster_url ?? ''));
  return {
    id: row.id,
    listingId: row.listing_id ?? '',
    sourceType: row.source_type,
    sourceLookId: row.source_look_id ?? null,
    mediaType: live ? live.mediaType : row.media_type,
    imageUri: unavailable
      ? ''
      : live
        ? (live.mediaType === 'video' ? (live.posterUrl || '') : live.mediaUrl)
        : (isVideo ? (row.poster_url || '') : row.media_url),
    videoUri: unavailable
      ? ''
      : live
        ? (live.mediaType === 'video' ? live.mediaUrl : '')
        : (isVideo ? row.media_url : ''),
    mediaAssetId: row.media_asset_id ?? null,
    // LQIP contract for the item's rendered image — null when the source
    // has no processed placeholder (unverified upload, pre-pipeline row).
    blurhash: placeholderLive ? placeholder.blurhash : null,
    lqip: placeholderLive ? placeholder.lqip : null,
    focalPoint: placeholderLive ? placeholder.focalPoint : null,
    title: live ? (live.title || row.title) : row.title,
    // Source-creator attribution for look items — carried for every visible
    // source, including the curator's own looks. Whether to RENDER it (only
    // when the source creator differs from the board's curator) is the
    // canvas's decision, not this seam's.
    sourceCreator: live
      ? { id: live.creatorId, name: live.creatorName, avatar: live.creatorAvatar }
      : null,
    // True when the item's look source is gone or invisible to this viewer —
    // the tile renders the honest unavailable state, never stale media.
    sourceUnavailable: unavailable,
    caption: row.caption ?? '',
    price: Number(row.price_gbp),
    aspectRatio: Number(row.aspect_ratio),
    position: {
      x: Number(row.position_x),
      y: Number(row.position_y),
      scale: Number(row.scale),
      rotation: Number(row.rotation),
    },
    addedAt: row.created_at,
    revision: Number(row.revision),
    isDemo: false,
  };
}

/**
 * Resolve the look sources for a batch of item rows for one viewer — one
 * query per board read, skipped entirely when the board holds no look
 * items. Every item-read site maps through this so the re-resolve contract
 * holds everywhere, including the write-path echoes — and the poster
 * routes' moodboard read (imported there; the seam is one, not a copy).
 */
export async function resolveLookSourcesFor(
  db: { query: <T = any>(text: string, values?: any[]) => Promise<{ rows: T[] }> },
  rows: MoodboardItemRow[],
  viewerUserId: string | null,
): Promise<Map<string, LookSourceProjection>> {
  const lookIds = rows
    .filter((row) => row.source_type === 'look' && row.source_look_id)
    .map((row) => row.source_look_id as string);
  if (lookIds.length === 0) return new Map<string, LookSourceProjection>();
  return resolveVisibleLookSources(db, lookIds, viewerUserId);
}

function mapMoodboard(
  row: MoodboardRow & { viewer_role?: string | null },
  items: ReturnType<typeof mapItem>[],
) {
  const coverPlaceholder = projectMediaPlaceholder(row.cover_media);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    curator: row.curator_name ?? null,
    curatorAvatar: row.curator_avatar ?? '',
    creatorId: row.creator_id,
    viewerRole: row.viewer_role ?? null,
    items,
    coverImage: row.cover_image_url,
    // Placeholder contract for coverImage — resolved through the asset that
    // produced the cover URL (or the legacy listing_images row behind it).
    // All null when the cover predates the pipeline.
    coverBlurhash: coverPlaceholder.blurhash,
    coverLqip: coverPlaceholder.lqip,
    coverFocalPoint: coverPlaceholder.focalPoint,
    isPublic: row.visibility === 'public',
    theme: row.theme,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    revision: Number(row.revision),
    deletedAt: row.deleted_at,
    isDemo: false,
  };
}

type QueryClient = {
  query: <T = any>(text: string, values?: any[]) => Promise<{ rows: T[]; rowCount?: number }>;
};

async function requireBoardCapability(
  client: QueryClient,
  boardId: string,
  actorUserId: string,
  _requiredRoles: string[],
): Promise<{ board: MoodboardRow | null; member: { role: string } | null }> {
  const result = await client.query<MoodboardRow & { role: string | null }>(
    `SELECT ${MOODBOARD_SELECT_COLUMNS}, mm.role
     FROM moodboards m
     LEFT JOIN users u ON u.id = m.creator_id
     LEFT JOIN moodboard_members mm ON mm.board_id = m.id AND mm.user_id = $2 AND mm.state = 'active'
     WHERE m.id = $1 AND m.deleted_at IS NULL
     FOR UPDATE OF m`,
    [boardId, actorUserId],
  );
  if (!result.rowCount) return { board: null, member: null };
  const row = result.rows[0];
  // Creator identity is authoritative even when a legacy board has no
  // owner membership row. Membership governs every other actor.
  return { board: row, member: row.creator_id === actorUserId ? { role: 'owner' } : row.role ? { role: row.role } : null };
}

function hasCapability(
  member: { role: string } | null,
  requiredRoles: string[],
  request: FastifyRequest,
): boolean {
  if (request.authUser?.role === 'admin') return true;
  if (!member) return false;
  return requiredRoles.includes(member.role);
}

// ── Board access control ───────────────────────────────────────────

type BoardAccessRow = {
  creator_id: string;
  visibility: string;
  /** The creator's private_profile flag; NULL/undefined when the creator row is missing. */
  creator_private: boolean | null | undefined;
  /** Whether the viewer follows the board's creator. */
  viewer_follows_creator: boolean;
  /** The viewer's active membership role, or null when not a member. */
  viewer_role: string | null;
};

/**
 * The one board-read predicate, mirroring the looks routes'
 * canViewerAccessLook exactly — same legs, same order:
 *
 *  - the creator's own boards are always accessible;
 *  - active membership is the access grant the owner extends explicitly and
 *    stands on its own leg — the same grant the per-board private rule has
 *    always honoured (an accepted editor/commenter invite must not 404 on its
 *    own board, whatever the owner's profile privacy is);
 *  - otherwise the creator's private-profile gate applies —
 *    canViewPrivateSocialContent: a private profile hides its boards from
 *    non-followers — and then the board's own tier: public boards pass,
 *    private boards never do for a non-member.
 *
 * Fail-closed: a missing creator row (NULL private_profile) reads as private.
 * The list surfaces carry the mirror of the gate leg in SQL
 * (privateProfileGateConditionSql from lib/socialPrivacyGate.ts); this
 * predicate is the single-row shape for detail/related/comments reads.
 */
function canViewerAccessBoard(
  board: BoardAccessRow,
  viewerUserId: string | null,
): boolean {
  if (viewerUserId && board.creator_id === viewerUserId) {
    return true;
  }
  if (board.viewer_role) {
    return true;
  }
  if (board.visibility !== 'public') {
    return false;
  }
  // The self leg is handled above, so the predicate runs with isSelf: false.
  return canViewPrivateSocialContent({
    isSelf: false,
    privateProfile: board.creator_private !== false,
    isFollowing: board.viewer_follows_creator,
  });
}

// ── Item source resolution — single trust boundary ──────────────────
// Both POST /items and the item.add ops path funnel through this helper.
// Denormalised item fields (media_url, title, price, media_type,
// aspect_ratio) are resolved server-side from the declared source;
// client-supplied values are accepted only as explicit overrides for
// fields the server cannot derive (e.g. a custom caption/title), never
// as a substitute for verification.

type ItemSourceInput = {
  listingId?: string | null;
  lookId?: string | null;
  mediaUrl?: string;
  mediaFinalizationId?: string | null;
  mediaAssetId?: string | null;
  mediaType?: 'image' | 'video';
  title?: string;
  priceGbp?: number;
  aspectRatio?: number;
};

type ResolvedItemSource = {
  ok: true;
  sourceType: 'listing' | 'media' | 'look' | 'note';
  listingId: string | null;
  sourceLookId: string | null;
  mediaUrl: string;
  posterUrl: string;
  mediaType: 'image' | 'video';
  mediaAssetId: string | null;
  title: string;
  priceGbp: number;
  aspectRatio: number;
};

type ItemSourceFailure = {
  ok: false;
  status: number;
  error: string;
  code?: string;
};

function clampAspectRatio(value: number | undefined | null): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 1.0;
  return Math.min(5, Math.max(0.2, n));
}

async function resolveItemSource(
  client: QueryClient,
  actorUserId: string,
  data: ItemSourceInput,
): Promise<ResolvedItemSource | ItemSourceFailure> {
  if (data.mediaFinalizationId) {
    // Verified upload receipt: owner + finalized, joined to the media
    // asset for kind/dimensions/canonical URL.
    const finResult = await client.query<{
      owner_id: string;
      status: string;
      public_url: string;
      media_asset_id: string | null;
      media_kind: string | null;
      width: number | null;
      height: number | null;
      canonical_url: string | null;
    }>(
      `SELECT uf.owner_id, uf.status, uf.public_url, uf.media_asset_id,
              ma.media_kind, ma.width, ma.height, ma.canonical_url
       FROM upload_finalizations uf
       LEFT JOIN media_assets ma ON ma.id = uf.media_asset_id
       WHERE uf.id = $1
       LIMIT 1`,
      [data.mediaFinalizationId]
    );
    const receipt = finResult.rows[0];
    if (
      !receipt
      || receipt.owner_id !== actorUserId
      || receipt.status !== 'finalized'
    ) {
      return {
        ok: false,
        status: 422,
        error: 'Media finalization receipt could not be verified',
        code: 'MEDIA_RECEIPT_MISMATCH',
      };
    }
    const assetAspectRatio =
      receipt.width && receipt.height ? receipt.width / receipt.height : null;
    return {
      ok: true,
      sourceType: 'media',
      listingId: null,
      sourceLookId: null,
      mediaUrl: receipt.public_url || receipt.canonical_url || (data.mediaUrl ?? ''),
      posterUrl: '',
      mediaType:
        receipt.media_kind === 'video'
          ? 'video'
          : receipt.media_kind === 'image'
            ? 'image'
            : data.mediaType === 'video'
              ? 'video'
              : 'image',
      mediaAssetId: receipt.media_asset_id,
      title: data.title ?? '',
      priceGbp: data.priceGbp ?? 0,
      aspectRatio: assetAspectRatio ?? clampAspectRatio(data.aspectRatio),
    };
  }

  if (data.mediaAssetId) {
    // Re-add path for previously-finalized media (e.g. keep-my-version
    // conflict resolution): the asset id locates the same verified
    // finalization receipt — identical trust semantics to
    // mediaFinalizationId, just addressed through the asset.
    const finResult = await client.query<{
      owner_id: string;
      status: string;
      public_url: string;
      media_asset_id: string | null;
      media_kind: string | null;
      width: number | null;
      height: number | null;
      canonical_url: string | null;
    }>(
      `SELECT uf.owner_id, uf.status, uf.public_url, uf.media_asset_id,
              ma.media_kind, ma.width, ma.height, ma.canonical_url
       FROM upload_finalizations uf
       LEFT JOIN media_assets ma ON ma.id = uf.media_asset_id
       WHERE uf.media_asset_id = $1 AND uf.status = 'finalized'
       ORDER BY uf.created_at DESC
       LIMIT 1`,
      [data.mediaAssetId]
    );
    const receipt = finResult.rows[0];
    if (!receipt || receipt.owner_id !== actorUserId) {
      return {
        ok: false,
        status: 422,
        error: 'Media asset could not be verified',
        code: 'MEDIA_RECEIPT_MISMATCH',
      };
    }
    const assetAspectRatio =
      receipt.width && receipt.height ? receipt.width / receipt.height : null;
    return {
      ok: true,
      sourceType: 'media',
      listingId: null,
      sourceLookId: null,
      mediaUrl: receipt.public_url || receipt.canonical_url || (data.mediaUrl ?? ''),
      posterUrl: '',
      mediaType:
        receipt.media_kind === 'video'
          ? 'video'
          : receipt.media_kind === 'image'
            ? 'image'
            : data.mediaType === 'video'
              ? 'video'
              : 'image',
      mediaAssetId: receipt.media_asset_id,
      title: data.title ?? '',
      priceGbp: data.priceGbp ?? 0,
      aspectRatio: assetAspectRatio ?? clampAspectRatio(data.aspectRatio),
    };
  }

  if (data.lookId) {
    // Published + visible-to-actor looks — a curator may save anyone's look
    // they can actually see onto their board. The gate is the one visibility
    // policy the look routes run (resolveVisibleLookSources →
    // canViewerAccessLook): the actor's own looks at any tier, other
    // creators' looks through the private-profile gate and the per-look
    // tier. A look is resolved into its playback URL (m3u8 for video),
    // poster frame and media kind server-side. Unpublished (the actor's own
    // draft) or invisible sources stay 422 — the same trust boundary as
    // before, widened from "own" to "visible".
    const visible = await resolveVisibleLookSources(client, [data.lookId], actorUserId);
    const look = visible.get(data.lookId);
    if (!look || look.status !== 'published') {
      return {
        ok: false,
        status: 422,
        error: 'Look source could not be verified',
        code: 'LOOK_SOURCE_INVALID',
      };
    }
    return {
      ok: true,
      sourceType: 'look',
      listingId: null,
      sourceLookId: look.id,
      mediaUrl: look.mediaUrl,
      posterUrl: look.mediaType === 'video' ? look.posterUrl : '',
      mediaType: look.mediaType,
      mediaAssetId: null,
      title: look.title || (data.title ?? ''),
      priceGbp: data.priceGbp ?? 0,
      aspectRatio: clampAspectRatio(data.aspectRatio),
    };
  }

  if (data.listingId) {
    // Listing tiles resolve their primary image, title and price from the
    // listings row — the client may hint via mediaUrl/title/priceGbp but
    // server values win whenever they exist. Listing videos are not
    // playable canvas items in this scope: the video's poster frame is
    // used and media_type stays 'image'.
    const listingResult = await client.query<{
      id: string;
      title: string;
      price_gbp: string | number | null;
      resolved_image_url: string;
    }>(
      `SELECT l.id, l.title, l.price_gbp,
              COALESCE(
                l.image_url,
                (SELECT COALESCE(
                          CASE WHEN li.media_type = 'video' THEN li.poster_url END,
                          li.image_url)
                 FROM listing_images li
                 WHERE li.listing_id = l.id ORDER BY li.sort_order LIMIT 1),
                ''
              ) AS resolved_image_url
       FROM listings l
       WHERE l.id = $1
       LIMIT 1`,
      [data.listingId]
    );
    const listing = listingResult.rows[0];
    if (!listing) {
      return {
        ok: false,
        status: 422,
        error: 'Listing source could not be verified',
        code: 'LISTING_SOURCE_INVALID',
      };
    }
    return {
      ok: true,
      sourceType: 'listing',
      listingId: listing.id,
      sourceLookId: null,
      mediaUrl: listing.resolved_image_url || (data.mediaUrl ?? ''),
      posterUrl: '',
      mediaType: 'image',
      mediaAssetId: null,
      title: listing.title || (data.title ?? ''),
      priceGbp: listing.price_gbp != null ? Number(listing.price_gbp) : (data.priceGbp ?? 0),
      aspectRatio: clampAspectRatio(data.aspectRatio),
    };
  }

  return {
    ok: false,
    status: 400,
    error: 'mediaFinalizationId, lookId or listingId required',
  };
}

export function registerMoodboardRoutes({
  app,
  db,
  createApiError: _createApiError,
  resolveAuthenticatedUserId,
  ensureUserExists,
}: MoodboardRouteDependencies): void {
  app.get('/moodboards', async (request) => {
    const { limit, offset, q, theme, creatorId } = publicMoodboardsQuerySchema.parse(request.query);
    const viewerUserId = request.authUser?.userId ?? null;

    const params: Array<string | number> = [];
    let whereClause = `WHERE m.visibility = 'public' AND m.deleted_at IS NULL`;
    if (q) {
      params.push(`%${q}%`);
      whereClause += ` AND (m.title ILIKE $${params.length} OR m.description ILIKE $${params.length} OR u.username ILIKE $${params.length} OR u.display_name ILIKE $${params.length})`;
    }
    if (theme) {
      params.push(theme);
      whereClause += ` AND m.theme = $${params.length}`;
    }
    if (creatorId) {
      params.push(creatorId);
      whereClause += ` AND m.creator_id = $${params.length}`;
    }
    // Privacy gate — a private-profile creator's boards are hidden from
    // non-followers (the promise the profile surface's copy makes: boards,
    // like looks, are hidden from people who don't follow). The gate leg is
    // the shared SQL mirror of canViewPrivateSocialContent; anonymous
    // viewers get the anonymous form (public-profile creators only).
    if (viewerUserId) {
      params.push(viewerUserId);
      whereClause += ` AND ${privateProfileGateConditionSql({ viewerParamIndex: params.length, creatorIdColumn: 'm.creator_id' })}`;
    } else {
      whereClause += ` AND ${privateProfileGateConditionSql({ viewerParamIndex: null, creatorIdColumn: 'm.creator_id' })}`;
    }
    // Fetch one row past the page so hasMore is truthful without a COUNT.
    params.push(limit + 1, offset);

    const result = await db.query<MoodboardRow>(
      `
        SELECT ${MOODBOARD_SELECT_COLUMNS}
        FROM moodboards m
        LEFT JOIN users u ON u.id = m.creator_id
        ${whereClause}
        ORDER BY m.updated_at DESC${creatorId ? ', m.id DESC' : ''}
        LIMIT $${params.length - 1} OFFSET $${params.length}
      `,
      params
    );

    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

    const moodboardIds = pageRows.map((r) => r.id);
    const itemsResult = moodboardIds.length
      ? await db.query<MoodboardItemRow>(
          `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
           FROM moodboard_items
           WHERE moodboard_id = ANY($1) AND deleted_at IS NULL
           ORDER BY sort_order`,
          [moodboardIds]
        )
      : { rows: [] };

    // Look items re-resolve for the (possibly anonymous) viewer — the public
    // list must not carry media a viewer has no right to see.
    const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, viewerUserId);
    const itemsByMoodboard = new Map<string, ReturnType<typeof mapItem>[]>();
    for (const itemRow of itemsResult.rows) {
      const arr = itemsByMoodboard.get(itemRow.moodboard_id) ?? [];
      arr.push(mapItem(itemRow, lookSources));
      itemsByMoodboard.set(itemRow.moodboard_id, arr);
    }

    return {
      items: pageRows.map((row) =>
        mapMoodboard(row, itemsByMoodboard.get(row.id) ?? [])
      ),
      hasMore,
      nextOffset: hasMore ? offset + pageRows.length : null,
    };
  });

  // ── GET /moodboards/themes — canvas theme catalog ──
  // Returns the canonical set of canvas themes. The frontend's
  // LOCAL_THEME_FALLBACK is a synchronous lookup cache for getThemeById();
  // this route is the source of truth for the theme picker rail.
  app.get('/moodboards/themes', async () => {
    return { items: MOODBOARD_THEMES };
  });

  // ── GET /moodboards/picker-items — listings the user can add to a board ──
  // Sources the picker from the user's saved/wishlisted listings, falling
  // back to recently viewed listings when the user has no saves. Requires
  // authentication — the picker is personalised per user.
  app.get('/moodboards/picker-items', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    await ensureUserExists(actorUserId);

    type PickerRow = {
      id: string;
      listing_id: string;
      image_url: string | null;
      title: string;
      price_gbp: string | number;
      created_at: string;
    };

    // 1. Saved / wishlisted listings (strongest intent)
    const savedResult = await db.query<PickerRow>(
      `SELECT DISTINCT ON (l.id)
              l.id, l.title, l.price_gbp, l.created_at,
              COALESCE(
                l.image_url,
                (SELECT COALESCE(
                          CASE WHEN li.media_type = 'video' THEN li.poster_url END,
                          li.image_url)
                 FROM listing_images li
                 WHERE li.listing_id = l.id ORDER BY li.sort_order LIMIT 1),
                ''
              ) AS image_url
       FROM interactions i
       JOIN listings l ON l.id = i.listing_id
       WHERE i.user_id = $1
         AND i.action IN ('wishlist', 'save')
         AND l.id IS NOT NULL
       ORDER BY l.id, i.created_at DESC
       LIMIT 24`,
      [actorUserId],
    );

    let rows = savedResult.rows;

    // 2. Fall back to recently viewed listings when the user has no saves
    if (rows.length === 0) {
      const viewedResult = await db.query<PickerRow>(
        `SELECT DISTINCT ON (l.id)
                l.id, l.title, l.price_gbp, l.created_at,
                COALESCE(
                  l.image_url,
                  (SELECT COALESCE(
                            CASE WHEN li.media_type = 'video' THEN li.poster_url END,
                            li.image_url)
                   FROM listing_images li
                   WHERE li.listing_id = l.id ORDER BY li.sort_order LIMIT 1),
                  ''
                ) AS image_url
         FROM interactions i
         JOIN listings l ON l.id = i.listing_id
         WHERE i.user_id = $1
           AND i.action IN ('view', 'qualified_detail_view')
           AND l.id IS NOT NULL
         ORDER BY l.id, i.created_at DESC
         LIMIT 24`,
        [actorUserId],
      );
      rows = viewedResult.rows;
    }

    return {
      items: rows.map((row) => ({
        id: row.id,
        listingId: row.id,
        imageUri: row.image_url ?? '',
        title: row.title,
        price: Number(row.price_gbp),
        position: { x: 0.5, y: 0.5, scale: 1, rotation: 0 },
        addedAt: row.created_at,
      })),
    };
  });

  // ── GET /me/moodboards — boards owned by or shared with the viewer ──
  // Returns boards where the authenticated user is the creator OR an active
  // member, excluding trashed boards. No visibility filter — the user sees
  // their own private boards here.
  app.get('/me/moodboards', async (request) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { limit, offset, q, theme, trashed } = listMoodboardsQuerySchema.parse(request.query);

    const params: Array<string | number> = [actorUserId];
    // Trash view: the owner's soft-deleted boards only. Trash is the owner's
    // affordance — delete and restore are both owner-only — so a member never
    // sees the owner's trash through this list.
    let whereClause = trashed
      ? `WHERE m.deleted_at IS NOT NULL AND m.creator_id = $1`
      : `WHERE m.deleted_at IS NULL AND (
      m.creator_id = $1
      OR EXISTS (
        SELECT 1 FROM moodboard_members mm
        WHERE mm.board_id = m.id AND mm.user_id = $1 AND mm.state = 'active'
      )
    )`;
    if (q) {
      params.push(`%${q}%`);
      whereClause += ` AND (m.title ILIKE $${params.length} OR m.description ILIKE $${params.length})`;
    }
    if (theme) {
      params.push(theme);
      whereClause += ` AND m.theme = $${params.length}`;
    }
    // Fetch one row past the page so hasMore is truthful without a COUNT.
    params.push(limit + 1, offset);

    const result = await db.query<MoodboardRow>(
      `
        SELECT ${MOODBOARD_SELECT_COLUMNS}
        FROM moodboards m
        LEFT JOIN users u ON u.id = m.creator_id
        ${whereClause}
        ORDER BY m.updated_at DESC
        LIMIT $${params.length - 1} OFFSET $${params.length}
      `,
      params
    );

    const hasMore = result.rows.length > limit;
    const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

    const moodboardIds = pageRows.map((r) => r.id);
    const itemsResult = moodboardIds.length
      ? await db.query<MoodboardItemRow>(
          `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
           FROM moodboard_items
           WHERE moodboard_id = ANY($1) AND deleted_at IS NULL
           ORDER BY sort_order`,
          [moodboardIds]
        )
      : { rows: [] };

    // The curator's own boards — the same re-resolve as every other read,
    // with the member as the viewer so an unavailable item stays visible
    // (and removable) to the person editing it.
    const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
    const itemsByMoodboard = new Map<string, ReturnType<typeof mapItem>[]>();
    for (const itemRow of itemsResult.rows) {
      const arr = itemsByMoodboard.get(itemRow.moodboard_id) ?? [];
      arr.push(mapItem(itemRow, lookSources));
      itemsByMoodboard.set(itemRow.moodboard_id, arr);
    }

    return {
      items: pageRows.map((row) =>
        mapMoodboard(row, itemsByMoodboard.get(row.id) ?? [])
      ),
      hasMore,
      nextOffset: hasMore ? offset + pageRows.length : null,
    };
  });

  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId',
    async (request, reply) => {
      const { moodboardId } = request.params;
      const viewerUserId = request.authUser?.userId ?? null;

      const result = await db.query<MoodboardRow & { viewer_role: string | null; creator_private: boolean | null; viewer_follows_creator: boolean }>(
        `
          SELECT ${MOODBOARD_SELECT_COLUMNS}, mm.role AS viewer_role,
                 u.private_profile AS creator_private,
                 EXISTS (
                   SELECT 1 FROM user_follows uf
                   WHERE uf.follower_id = $2 AND uf.following_id = m.creator_id
                 ) AS viewer_follows_creator
          FROM moodboards m
          LEFT JOIN users u ON u.id = m.creator_id
          LEFT JOIN moodboard_members mm
            ON mm.board_id = m.id AND mm.user_id = $2 AND mm.state = 'active'
          WHERE m.id = $1 AND m.deleted_at IS NULL
          LIMIT 1
        `,
        [moodboardId, viewerUserId]
      );

      if (!result.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const moodboard = result.rows[0];
      // One access predicate (canViewerAccessBoard): private boards are
      // readable by the creator and active members — an accepted
      // editor/commenter invite must not 404 on its own board — and a
      // private-profile creator's boards are withheld from non-followers.
      // Gated content answers the same honest 404 the looks routes return
      // for a gated look: no placeholder, no "private" hint.
      if (!canViewerAccessBoard(moodboard, viewerUserId)) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const itemsResult = await db.query<MoodboardItemRow>(
        `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
         FROM moodboard_items
         WHERE moodboard_id = $1 AND deleted_at IS NULL
         ORDER BY sort_order`,
        [moodboardId]
      );

      // The board's viewers — editors and public-board readers alike — get
      // the look sources re-resolved for themselves.
      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, viewerUserId);
      return mapMoodboard(moodboard, itemsResult.rows.map((row) => mapItem(row, lookSources)));
    }
  );

  // ── GET /moodboards/:moodboardId/related — continuation rail ──
  // Boards that share real moodboard_items listing overlap with this
  // board or come from the same curator, ranked overlap-first then
  // recency. Same visibility gate as the detail read — a private board's
  // related set must not leak its existence to non-members — and only
  // public boards are ever suggested. Same {items, hasMore, nextOffset}
  // page contract as the list routes.
  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/related',
    async (request, reply) => {
      const { moodboardId } = request.params;
      const viewerUserId = request.authUser?.userId ?? null;
      const { limit, offset } = relatedMoodboardsQuerySchema.parse(request.query);

      const sourceResult = await db.query<MoodboardRow & { viewer_role: string | null; creator_private: boolean | null; viewer_follows_creator: boolean }>(
        `
          SELECT ${MOODBOARD_SELECT_COLUMNS}, mm.role AS viewer_role,
                 u.private_profile AS creator_private,
                 EXISTS (
                   SELECT 1 FROM user_follows uf
                   WHERE uf.follower_id = $2 AND uf.following_id = m.creator_id
                 ) AS viewer_follows_creator
          FROM moodboards m
          LEFT JOIN users u ON u.id = m.creator_id
          LEFT JOIN moodboard_members mm
            ON mm.board_id = m.id AND mm.user_id = $2 AND mm.state = 'active'
          WHERE m.id = $1 AND m.deleted_at IS NULL
          LIMIT 1
        `,
        [moodboardId, viewerUserId]
      );

      if (!sourceResult.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const source = sourceResult.rows[0];
      // Same one access predicate as the detail read — a gated source board
      // must not leak its related set (or its existence) to a non-follower.
      if (!canViewerAccessBoard(source, viewerUserId)) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      // Fetch one row past the page so hasMore is truthful without a COUNT.
      // The suggestions carry the same privacy gate: a private-profile
      // creator's boards never surface in anyone else's rail.
      const relatedParams: Array<string | number> = [moodboardId, source.creator_id];
      let relatedGate: string;
      if (viewerUserId) {
        relatedParams.push(viewerUserId);
        relatedGate = ` AND ${privateProfileGateConditionSql({ viewerParamIndex: relatedParams.length, creatorIdColumn: 'm.creator_id' })}`;
      } else {
        relatedGate = ` AND ${privateProfileGateConditionSql({ viewerParamIndex: null, creatorIdColumn: 'm.creator_id' })}`;
      }
      relatedParams.push(limit + 1, offset);
      const result = await db.query<MoodboardRow>(
        `
          SELECT ${MOODBOARD_SELECT_COLUMNS}
          FROM moodboards m
          LEFT JOIN users u ON u.id = m.creator_id
          LEFT JOIN (
            SELECT mi.moodboard_id, COUNT(*) AS overlap_count
            FROM moodboard_items mi
            WHERE mi.deleted_at IS NULL
              AND mi.listing_id IS NOT NULL
              AND mi.listing_id IN (
                SELECT listing_id
                FROM moodboard_items
                WHERE moodboard_id = $1
                  AND deleted_at IS NULL
                  AND listing_id IS NOT NULL
              )
            GROUP BY mi.moodboard_id
          ) overlap ON overlap.moodboard_id = m.id
          WHERE m.visibility = 'public'
            AND m.deleted_at IS NULL
            AND m.id <> $1
            AND (m.creator_id = $2 OR COALESCE(overlap.overlap_count, 0) > 0)
            ${relatedGate}
          ORDER BY COALESCE(overlap.overlap_count, 0) DESC,
                   (m.creator_id = $2) DESC,
                   m.updated_at DESC
          LIMIT $${relatedParams.length - 1} OFFSET $${relatedParams.length}
        `,
        relatedParams
      );

      const hasMore = result.rows.length > limit;
      const pageRows = hasMore ? result.rows.slice(0, limit) : result.rows;

      const moodboardIds = pageRows.map((r) => r.id);
      const itemsResult = moodboardIds.length
        ? await db.query<MoodboardItemRow>(
            `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
             FROM moodboard_items
             WHERE moodboard_id = ANY($1) AND deleted_at IS NULL
             ORDER BY sort_order`,
            [moodboardIds]
          )
        : { rows: [] };

      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, viewerUserId);
      const itemsByMoodboard = new Map<string, ReturnType<typeof mapItem>[]>();
      for (const itemRow of itemsResult.rows) {
        const arr = itemsByMoodboard.get(itemRow.moodboard_id) ?? [];
        arr.push(mapItem(itemRow, lookSources));
        itemsByMoodboard.set(itemRow.moodboard_id, arr);
      }

      return {
        items: pageRows.map((row) =>
          mapMoodboard(row, itemsByMoodboard.get(row.id) ?? [])
        ),
        hasMore,
        nextOffset: hasMore ? offset + pageRows.length : null,
      };
    }
  );

  // ── GET /me/moodboards/by-creation-key/:creationKey — orphan recovery ──
  // Read-only resolution of an authoring-session creation key (371 / R4).
  // The editor calls this when a create attempt's outcome was lost: the
  // key finds the board an earlier commit produced, so the editor recovers
  // the orphaned board instead of spawning an untitled duplicate.
  // Creator-scoped — another user's key resolves to a plain 404.
  app.get<{ Params: { creationKey: string } }>(
    '/me/moodboards/by-creation-key/:creationKey',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { creationKey } = request.params;
      if (!creationKey || creationKey.length > 120) {
        reply.code(400);
        return { ok: false, error: 'Invalid creation key' };
      }

      const result = await db.query<MoodboardRow>(
        `SELECT ${MOODBOARD_SELECT_COLUMNS}
         FROM moodboards m
         LEFT JOIN users u ON u.id = m.creator_id
         WHERE m.creator_id = $1 AND m.creation_key = $2 AND m.deleted_at IS NULL
         LIMIT 1`,
        [actorUserId, creationKey]
      );

      if (!result.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const board = result.rows[0];
      const itemsResult = await db.query<MoodboardItemRow>(
        `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
         FROM moodboard_items
         WHERE moodboard_id = $1 AND deleted_at IS NULL
         ORDER BY sort_order`,
        [board.id]
      );

      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
      return mapMoodboard(board, itemsResult.rows.map((row) => mapItem(row, lookSources)));
    }
  );

  app.post('/moodboards', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    await ensureUserExists(actorUserId);

    const parsed = createMoodboardSchema.safeParse(request.body);
    if (!parsed.success) {
      reply.code(400);
      return { ok: false, error: 'Invalid moodboard', details: parsed.error.flatten() };
    }

    const data = parsed.data;
    const creationKey = data.creationKey ?? null;
    const id = randomUUID();
    const now = new Date();

    // ── Authoring-session replay (371 / R4) ──
    // A retry that lands after the original commit — dropped response,
    // relaunch recovery, offline-queue replay — finds the board by
    // (creator, creation_key) and returns it verbatim instead of minting a
    // second board and owner membership.
    if (creationKey) {
      const replayResult = await db.query<MoodboardRow>(
        `SELECT ${MOODBOARD_SELECT_COLUMNS}
         FROM moodboards m
         LEFT JOIN users u ON u.id = m.creator_id
         WHERE m.creator_id = $1 AND m.creation_key = $2 AND m.deleted_at IS NULL
         LIMIT 1`,
        [actorUserId, creationKey]
      );
      if (replayResult.rowCount) {
        const replayBoard = replayResult.rows[0];
        const itemsResult = await db.query<MoodboardItemRow>(
          `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
           FROM moodboard_items
           WHERE moodboard_id = $1 AND deleted_at IS NULL
           ORDER BY sort_order`,
          [replayBoard.id]
        );
        const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
        return mapMoodboard(replayBoard, itemsResult.rows.map((row) => mapItem(row, lookSources)));
      }
    }

    const client = await db.connect();
    let boardId: string | null = null;
    try {
      await client.query('BEGIN');
      // Two attempts bound the resolution loop: an ON CONFLICT skip means a
      // concurrent same-key insert won (speculative insertion waits for the
      // winner's transaction to settle, so its row is visible to the
      // follow-up SELECT under READ COMMITTED). If that winner's board was
      // concurrently trashed it has left the partial index, and the second
      // attempt inserts cleanly.
      for (let attempt = 0; attempt < 2 && boardId === null; attempt += 1) {
        const inserted = await client.query<{ id: string }>(
          `INSERT INTO moodboards (id, creator_id, title, description, visibility, cover_image_url, theme, creation_key, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
           ON CONFLICT (creator_id, creation_key)
           WHERE creation_key IS NOT NULL AND deleted_at IS NULL
           DO NOTHING
           RETURNING id`,
          [id, actorUserId, data.title, data.description, data.visibility, data.coverImageUrl, data.theme, creationKey, now]
        );
        if (inserted.rowCount && inserted.rows[0]) {
          boardId = inserted.rows[0].id;
          await client.query(
            `INSERT INTO moodboard_members (board_id, user_id, role, state) VALUES ($1, $2, 'owner', 'active')`,
            [boardId, actorUserId]
          );
          break;
        }
        const existing = await client.query<{ id: string }>(
          `SELECT id FROM moodboards
           WHERE creator_id = $1 AND creation_key = $2 AND deleted_at IS NULL
           LIMIT 1`,
          [actorUserId, creationKey]
        );
        boardId = existing.rows[0]?.id ?? null;
      }
      if (boardId === null) {
        // Neither inserted nor found a winner — cannot honestly resolve the
        // creation. Roll back (writes only happen on the insert branch) and
        // surface a real failure rather than returning a phantom board.
        await client.query('ROLLBACK');
        reply.code(409);
        return { ok: false, error: 'Moodboard creation could not be resolved — retry' };
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    const result = await db.query<MoodboardRow>(
      `SELECT ${MOODBOARD_SELECT_COLUMNS}
       FROM moodboards m
       LEFT JOIN users u ON u.id = m.creator_id
       WHERE m.id = $1`,
      [boardId]
    );

    const itemsResult = await db.query<MoodboardItemRow>(
      `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
       FROM moodboard_items
       WHERE moodboard_id = $1 AND deleted_at IS NULL
       ORDER BY sort_order`,
      [boardId]
    );

    const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
    return mapMoodboard(result.rows[0], itemsResult.rows.map((row) => mapItem(row, lookSources)));
  });

  app.patch<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const parsed = updateMoodboardSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid update', details: parsed.error.flatten() };
      }

      const data = parsed.data;
      const client = await db.connect();
      let updatedBoard: MoodboardRow | null = null;
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const sets: string[] = [];
        const params: Array<string | number> = [];
        let paramIdx = 1;
        if (data.title !== undefined) { sets.push(`title = $${paramIdx++}`); params.push(data.title); }
        if (data.description !== undefined) { sets.push(`description = $${paramIdx++}`); params.push(data.description); }
        if (data.visibility !== undefined) { sets.push(`visibility = $${paramIdx++}`); params.push(data.visibility); }
        if (data.coverImageUrl !== undefined) { sets.push(`cover_image_url = $${paramIdx++}`); params.push(data.coverImageUrl); }
        if (data.theme !== undefined) { sets.push(`theme = $${paramIdx++}`); params.push(data.theme); }
        sets.push(`updated_at = NOW()`);
        sets.push(`revision = revision + 1`);
        sets.push(`updated_by = $${paramIdx++}`);
        params.push(actorUserId);
        params.push(moodboardId);

        await client.query(
          `UPDATE moodboards SET ${sets.join(', ')} WHERE id = $${paramIdx}`,
          params
        );

        const result = await client.query<MoodboardRow>(
          `SELECT ${MOODBOARD_SELECT_COLUMNS}
           FROM moodboards m
           LEFT JOIN users u ON u.id = m.creator_id
           WHERE m.id = $1`,
          [moodboardId]
        );
        updatedBoard = result.rows[0];
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      const itemsResult = await db.query<MoodboardItemRow>(
        `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
         FROM moodboard_items
         WHERE moodboard_id = $1 AND deleted_at IS NULL
         ORDER BY sort_order`,
        [moodboardId]
      );

      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
      return mapMoodboard(updatedBoard!, itemsResult.rows.map((row) => mapItem(row, lookSources)));
    }
  );

  app.delete<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }
        // Retire the board's published story in the SAME transaction
        // (wave 87). The story's frame renders the LIVE board; a story
        // backed by a trashed board is a public error frame for every
        // viewer, so it cannot survive the board. Restoring the board does
        // not resurrect the story — republishing is the path back.
        const publishedResult = await client.query<{ published_poster_id: string | null }>(
          `SELECT published_poster_id FROM moodboards WHERE id = $1 LIMIT 1`,
          [moodboardId]
        );
        const publishedPosterId = publishedResult.rows[0]?.published_poster_id ?? null;
        if (publishedPosterId) {
          const storyResult = await client.query<{ id: string }>(
            `SELECT story_id AS id FROM posters WHERE id = $1 LIMIT 1`,
            [publishedPosterId]
          );
          const storyId = storyResult.rows[0]?.id;
          if (storyId) {
            // poster_stories → posters cascades; the board link is cleared
            // with it so the column never names a deleted poster.
            await client.query(`DELETE FROM poster_stories WHERE id = $1`, [storyId]);
          }
          await client.query(
            `UPDATE moodboards SET published_poster_id = NULL WHERE id = $1`,
            [moodboardId]
          );
        }
        await client.query(
          `UPDATE moodboards SET deleted_at = NOW(), revision = revision + 1, updated_at = NOW(), updated_by = $1 WHERE id = $2`,
          [actorUserId, moodboardId]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // ── POST /moodboards/:moodboardId/restore — owner-only un-trash a board ──
  app.post<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/restore',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const client = await db.connect();
      let restoredBoard: MoodboardRow | null = null;
      try {
        await client.query('BEGIN');
        // Lock the board row regardless of deleted_at so we can restore it.
        const lockResult = await client.query<MoodboardRow>(
          `SELECT ${MOODBOARD_SELECT_COLUMNS}
           FROM moodboards m
           LEFT JOIN users u ON u.id = m.creator_id
           WHERE m.id = $1
           FOR UPDATE OF m`,
          [moodboardId]
        );
        if (!lockResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        const board = lockResult.rows[0];
        const memberResult = await client.query<{ role: string }>(
          `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [moodboardId, actorUserId]
        );
        if (!hasCapability(memberResult.rows[0] ? { role: memberResult.rows[0].role } : null, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }
        const updateResult = await client.query<MoodboardRow>(
          `UPDATE moodboards
             SET deleted_at = NULL, revision = revision + 1, updated_at = NOW(), updated_by = $1
           WHERE id = $2
           RETURNING id, creator_id, title, description, visibility,
                     cover_image_url, theme, created_at, updated_at,
                     revision, deleted_at, updated_by`,
          [actorUserId, moodboardId]
        );
        restoredBoard = updateResult.rows[0];
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      const itemsResult = await db.query<MoodboardItemRow>(
        `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
         FROM moodboard_items
         WHERE moodboard_id = $1 AND deleted_at IS NULL
         ORDER BY sort_order`,
        [moodboardId]
      );

      // restoredBoard lacks curator joins; fetch a fully-joined row.
      const joined = await db.query<MoodboardRow>(
        `SELECT ${MOODBOARD_SELECT_COLUMNS}
         FROM moodboards m
         LEFT JOIN users u ON u.id = m.creator_id
         WHERE m.id = $1`,
        [moodboardId]
      );
      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
      return mapMoodboard(joined.rows[0], itemsResult.rows.map((row) => mapItem(row, lookSources)));
    }
  );

  app.post<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/items',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const parsed = addItemSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid item', details: parsed.error.flatten() };
      }

      const data = parsed.data;
      const itemId = randomUUID();
      const now = new Date();

      const client = await db.connect();
      let itemRow: MoodboardItemRow | null = null;
      let itemLookSources: Map<string, LookSourceProjection> | null = null;
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board || (board.visibility === 'private' && !member && request.authUser?.role !== 'admin')) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const resolved = await resolveItemSource(client, actorUserId, data);
        if (!resolved.ok) {
          await client.query('ROLLBACK');
          reply.code(resolved.status);
          return {
            ok: false,
            error: resolved.error,
            ...(resolved.code ? { code: resolved.code } : {}),
          };
        }

        const sortOrderResult = await client.query<{ max_sort: string | number | null }>(
          `SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`,
          [moodboardId]
        );
        const sortOrder = Number(sortOrderResult.rows[0].max_sort) + 1;
        const boardRevision = Number(board.revision);

        await client.query(
          `INSERT INTO moodboard_items
            (id, moodboard_id, listing_id, source_type, source_look_id,
             media_url, poster_url, media_type, media_asset_id,
             title, price_gbp, caption, aspect_ratio,
             position_x, position_y, rotation, scale, sort_order, created_at, revision)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
          [
            itemId,
            moodboardId,
            resolved.listingId,
            resolved.sourceType,
            resolved.sourceLookId,
            resolved.mediaUrl,
            resolved.posterUrl,
            resolved.mediaType,
            resolved.mediaAssetId,
            resolved.title,
            resolved.priceGbp,
            data.caption,
            resolved.aspectRatio,
            data.positionX,
            data.positionY,
            data.rotation,
            data.scale,
            sortOrder,
            now,
            boardRevision + 1,
          ]
        );

        // A board cover must be a renderable image — use the poster frame
        // for video items.
        const coverCandidate =
          resolved.mediaType === 'video'
            ? resolved.posterUrl
            : resolved.mediaUrl;
        if (coverCandidate) {
          // If no cover image is set on the moodboard, use the first item's media.
          await client.query(
            `UPDATE moodboards SET cover_image_url = $1, updated_at = NOW()
             WHERE id = $2 AND (cover_image_url = '' OR cover_image_url IS NULL)`,
            [coverCandidate, moodboardId]
          );
        }

        await client.query(
          `UPDATE moodboards SET updated_at = NOW(), revision = revision + 1, updated_by = $1 WHERE id = $2`,
          [actorUserId, moodboardId]
        );

        const itemResult = await client.query<MoodboardItemRow>(
          `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
           FROM moodboard_items WHERE id = $1`,
          [itemId]
        );
        itemRow = itemResult.rows[0];
        // The echo carries the same re-resolved contract as every read —
        // resolved inside the transaction on the same connection.
        if (itemRow) {
          itemLookSources = await resolveLookSourcesFor(client, [itemRow], actorUserId);
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return mapItem(
        itemRow!,
        itemLookSources ?? new Map<string, LookSourceProjection>(),
      );
    }
  );

  app.delete<{ Params: { moodboardId: string; itemId: string } }>(
    '/moodboards/:moodboardId/items/:itemId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, itemId } = request.params;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board || (board.visibility === 'private' && !member && request.authUser?.role !== 'admin')) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const result = await client.query(
          `UPDATE moodboard_items SET deleted_at = NOW(), revision = revision + 1 WHERE id = $1 AND moodboard_id = $2 AND deleted_at IS NULL`,
          [itemId, moodboardId]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Item not found' };
        }

        await client.query(
          `UPDATE moodboards SET updated_at = NOW(), revision = revision + 1, updated_by = $1 WHERE id = $2`,
          [actorUserId, moodboardId]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // Revive the original row for undo. Board-first locking serializes this
  // with other canvas writes; retries leave both revisions unchanged.
  app.post<{ Params: { moodboardId: string; itemId: string } }>(
    '/moodboards/:moodboardId/items/:itemId/restore',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, itemId } = request.params;
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        const isOwner = board?.creator_id === actorUserId;
        const isAdmin = request.authUser?.role === 'admin';
        if (!board || (board.visibility === 'private' && !isOwner && !isAdmin && !member)) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!isOwner && !hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const itemResult = await client.query<MoodboardItemRow>(
          `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
           FROM moodboard_items
           WHERE id = $1 AND moodboard_id = $2
           FOR UPDATE`,
          [itemId, moodboardId]
        );
        if (!itemResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Item not found' };
        }

        let item = itemResult.rows[0];
        let revision: number | null = null;
        if (item.deleted_at !== null) {
          const restored = await client.query<MoodboardItemRow>(
            `UPDATE moodboard_items SET deleted_at = NULL, revision = revision + 1
             WHERE id = $1 AND moodboard_id = $2 AND deleted_at IS NOT NULL
             RETURNING ${MOODBOARD_ITEM_SELECT_COLUMNS}`,
            [itemId, moodboardId]
          );
          item = restored.rows[0];
          const boardResult = await client.query<{ revision: string | number }>(
            `UPDATE moodboards SET updated_at = NOW(), revision = revision + 1, updated_by = $1
             WHERE id = $2 RETURNING revision`,
            [actorUserId, moodboardId]
          );
          revision = Number(boardResult.rows[0].revision);
        }
        await client.query('COMMIT');
        if (revision !== null) {
          void publishRealtimeEvent({
            topic: moodboardTopic(moodboardId),
            type: 'moodboard.item.restored',
            payload: { boardId: moodboardId, itemId, revision, actorId: actorUserId },
          }).catch(() => undefined);
        }
        const lookSources = await resolveLookSourcesFor(client, [item], actorUserId);
        return mapItem(item, lookSources);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  );

  // ── PATCH /moodboards/:moodboardId/items/:itemId — update item position ──
  app.patch<{ Params: { moodboardId: string; itemId: string } }>(
    '/moodboards/:moodboardId/items/:itemId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, itemId } = request.params;

      const parsed = updateItemPositionSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid position', details: parsed.error.flatten() };
      }

      const data = parsed.data;
      const sets: string[] = [];
      const args: (string | number)[] = [];
      let argIdx = 1;

      if (data.positionX !== undefined) { sets.push(`position_x = $${argIdx++}`); args.push(data.positionX); }
      if (data.positionY !== undefined) { sets.push(`position_y = $${argIdx++}`); args.push(data.positionY); }
      if (data.rotation !== undefined) { sets.push(`rotation = $${argIdx++}`); args.push(data.rotation); }
      if (data.scale !== undefined) { sets.push(`scale = $${argIdx++}`); args.push(data.scale); }

      if (sets.length === 0) {
        reply.code(400);
        return { ok: false, error: 'No position fields provided' };
      }

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board || (board.visibility === 'private' && !member && request.authUser?.role !== 'admin')) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        sets.push(`revision = revision + 1`);
        args.push(moodboardId, itemId);
        const result = await client.query(
          `UPDATE moodboard_items SET ${sets.join(', ')} WHERE moodboard_id = $${argIdx++} AND id = $${argIdx++} AND deleted_at IS NULL`,
          args
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Item not found' };
        }

        await client.query(
          `UPDATE moodboards SET updated_at = NOW(), revision = revision + 1, updated_by = $1 WHERE id = $2`,
          [actorUserId, moodboardId]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // ── PATCH /moodboards/:moodboardId/items/:itemId/reorder — reorder item layer ──
  app.patch<{ Params: { moodboardId: string; itemId: string } }>(
    '/moodboards/:moodboardId/items/:itemId/reorder',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, itemId } = request.params;

      const parsed = reorderItemSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid direction', details: parsed.error.flatten() };
      }

      const { direction } = parsed.data;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board || (board.visibility === 'private' && !member && request.authUser?.role !== 'admin')) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        // The board lock already serializes layer writes. PostgreSQL does
        // not allow row-lock clauses on aggregate queries.
        const boundary = await client.query<{ boundary_sort: string | number }>(
          direction === 'front'
            ? `SELECT COALESCE(MAX(sort_order), -1) AS boundary_sort FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`
            : `SELECT COALESCE(MIN(sort_order), 0) AS boundary_sort FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`,
          [moodboardId]
        );
        const newSort = Number(boundary.rows[0].boundary_sort) + (direction === 'front' ? 1 : -1);
        const result = await client.query(
          `UPDATE moodboard_items SET sort_order = $1, revision = revision + 1 WHERE id = $2 AND moodboard_id = $3 AND deleted_at IS NULL`,
          [newSort, itemId, moodboardId]
        );
        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Item not found' };
        }

        await client.query(
          `UPDATE moodboards SET updated_at = NOW(), revision = revision + 1, updated_by = $1 WHERE id = $2`,
          [actorUserId, moodboardId]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // ── GET /moodboards/:moodboardId/operations — operation log catchup ──
  // Returns operations applied after the given revision. Used by clients to
  // catch up after a conflict response — the catchup caller is the board's
  // own editor, so the read policy is the board read's ONE access predicate
  // (canViewerAccessBoard): owner, active member, or a public board whose
  // creator passes the shared private-profile gate. The op log carries item
  // payloads (declared mediaUrl/title/caption + source ids), so it must
  // never be a side door around the board read: a gated viewer gets the
  // same honest 404 the detail read returns.
  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/operations',
    async (request, reply) => {
      const { moodboardId } = request.params;
      const sinceRevision = Number((request.query as { since?: string }).since ?? 0);

      const viewerUserId = request.authUser?.userId ?? null;
      // The same board lookup as the detail read — the access predicate
      // needs the creator's private-profile flag, the viewer's follow edge
      // and the viewer's membership, not just the board's own visibility.
      const boardResult = await db.query<{
        visibility: string;
        creator_id: string;
        deleted_at: string | null;
        creator_private: boolean | null;
        viewer_follows_creator: boolean;
        viewer_role: string | null;
      }>(
        `SELECT m.visibility, m.creator_id, m.deleted_at,
                u.private_profile AS creator_private,
                EXISTS (
                  SELECT 1 FROM user_follows uf
                  WHERE uf.follower_id = $2 AND uf.following_id = m.creator_id
                ) AS viewer_follows_creator,
                mm.role AS viewer_role
         FROM moodboards m
         LEFT JOIN users u ON u.id = m.creator_id
         LEFT JOIN moodboard_members mm
           ON mm.board_id = m.id AND mm.user_id = $2 AND mm.state = 'active'
         WHERE m.id = $1 AND m.deleted_at IS NULL
         LIMIT 1`,
        [moodboardId, viewerUserId]
      );
      if (!boardResult.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }
      // The one board-read predicate — the op-log gate IS the board-read
      // gate: a private-profile creator's public board log is withheld from
      // non-followers exactly like the board itself, while active members
      // keep the grant the owner extended (the conflict-catchup caller).
      if (!canViewerAccessBoard(boardResult.rows[0], viewerUserId)) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const opsResult = await db.query<{
        id: string;
        board_id: string;
        actor_id: string;
        client_operation_id: string;
        base_revision: string | number;
        applied_revision: string | number;
        operation_type: string;
        item_id: string | null;
        payload: Record<string, unknown>;
        created_at: string;
      }>(
        `SELECT id, board_id, actor_id, client_operation_id, base_revision, applied_revision,
                operation_type, item_id, payload, created_at
         FROM moodboard_operations
         WHERE board_id = $1 AND applied_revision > $2
         ORDER BY applied_revision`,
        [moodboardId, sinceRevision]
      );

      return {
        items: opsResult.rows.map((r) => ({
          id: r.id,
          boardId: r.board_id,
          actorId: r.actor_id,
          clientOperationId: r.client_operation_id,
          baseRevision: Number(r.base_revision),
          appliedRevision: Number(r.applied_revision),
          operationType: r.operation_type,
          itemId: r.item_id,
          payload: r.payload,
          createdAt: r.created_at,
        })),
      };
    }
  );

  // ── POST /moodboards/:moodboardId/operations — idempotent LWW collaboration primitive ──
  // Clients send an optimistic operation with a client operation id (idempotency
  // key) and the base revision they believed they were editing against. The
  // server dedups retries, checks the base revision, applies the operation
  // server-authoritatively, assigns the canonical applied revision, and returns
  // conflict detail when the base revision is stale.
  app.post<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/operations',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const parsed = submitOperationSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid operation', details: parsed.error.flatten() };
      }

      const op = parsed.data;
      const operationId = randomUUID();
      const now = new Date();

      const client = await db.connect();
      try {
        await client.query('BEGIN');

        // 2. Lock the board row.
        const boardResult = await client.query<{ id: string; revision: string | number }>(
          `SELECT id, revision FROM moodboards WHERE id = $1 AND deleted_at IS NULL FOR UPDATE`,
          [moodboardId]
        );
        if (!boardResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        const boardRevision = Number(boardResult.rows[0].revision);

        // 3. Capability check.
        const memberResult = await client.query<{ role: string }>(
          `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [moodboardId, actorUserId]
        );
        const member = memberResult.rows[0] ? { role: memberResult.rows[0].role } : null;
        if (!hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { outcome: 'forbidden', recoverLocalCopy: true };
        }

        // 1. Idempotency insert. ON CONFLICT means a retried client operation id.
        const insertResult = await client.query<{ id: string; applied_revision: string | number }>(
          `INSERT INTO moodboard_operations (id, board_id, actor_id, client_operation_id, base_revision, applied_revision, operation_type, item_id, payload, created_at)
           VALUES ($1, $2, $3, $4, $5, $5, $6, $7, $8, $9)
           ON CONFLICT (board_id, client_operation_id) DO NOTHING
           RETURNING id, applied_revision`,
          [operationId, moodboardId, actorUserId, op.clientOperationId, op.baseRevision, op.type, op.itemId ?? null, JSON.stringify(op.payload), now]
        );

        if (!insertResult.rowCount) {
          // Duplicate — return the existing operation's canonical revision.
          const existing = await client.query<{ id: string; applied_revision: string | number; actor_id: string; operation_type: string; item_id: string | null; base_revision: string | number; payload: Record<string, unknown> }>(
            `SELECT id, applied_revision, actor_id, operation_type, item_id, base_revision, payload FROM moodboard_operations WHERE board_id = $1 AND client_operation_id = $2`,
            [moodboardId, op.clientOperationId]
          );
          const prior = existing.rows[0];
          if (!prior || prior.actor_id !== actorUserId || prior.operation_type !== op.type || prior.item_id !== (op.itemId ?? null) || Number(prior.base_revision) !== op.baseRevision || commandFingerprint(prior.payload) !== commandFingerprint(op.payload)) {
            await client.query('ROLLBACK'); reply.code(409);
            return {ok:false, code:'OPERATION_KEY_REUSED', error:'Operation identity was already used for a different edit'};
          }
          await client.query('COMMIT');
          return {
            outcome: 'duplicate',
            operationId: existing.rows[0]?.id,
            revision: Number(existing.rows[0]?.applied_revision),
          };
        }

        // 4. Base revision conflict check.
        if (boardRevision !== op.baseRevision) {
          const sinceResult = await client.query<{
            operation_type: string;
            item_id: string | null;
            payload: Record<string, unknown>;
            applied_revision: string | number;
          }>(
            `SELECT operation_type, item_id, payload, applied_revision
             FROM moodboard_operations
             WHERE board_id = $1 AND applied_revision > $2
             ORDER BY applied_revision`,
            [moodboardId, op.baseRevision]
          );
          await client.query('ROLLBACK');
          return {
            outcome: 'conflict',
            currentRevision: boardRevision,
            operationsSinceBase: sinceResult.rows.map((r) => ({
              operationType: r.operation_type,
              itemId: r.item_id,
              payload: r.payload,
              appliedRevision: Number(r.applied_revision),
            })),
          };
        }

        // 5. Apply the operation.
        const payload = op.payload as Record<string, any>;
        if (op.type === 'item.add') {
          // Same trust boundary as POST /items — payload media fields are
          // never trusted; the source key (mediaFinalizationId / lookId /
          // listingId) is re-verified and resolved inside this transaction.
          const resolved = await resolveItemSource(client, actorUserId, {
            listingId: typeof payload.listingId === 'string' ? payload.listingId : undefined,
            lookId: typeof payload.lookId === 'string' ? payload.lookId : undefined,
            mediaUrl: typeof payload.mediaUrl === 'string' ? payload.mediaUrl : '',
            mediaFinalizationId:
              typeof payload.mediaFinalizationId === 'string' ? payload.mediaFinalizationId : undefined,
            mediaAssetId:
              typeof payload.mediaAssetId === 'string' ? payload.mediaAssetId : undefined,
            mediaType: payload.mediaType === 'video' ? 'video' : 'image',
            title: typeof payload.title === 'string' ? payload.title : '',
            priceGbp:
              Number.isFinite(Number(payload.priceGbp)) && Number(payload.priceGbp) >= 0
                ? Number(payload.priceGbp)
                : 0,
            aspectRatio: Number.isFinite(Number(payload.aspectRatio))
              ? Number(payload.aspectRatio)
              : undefined,
          });
          if (!resolved.ok) {
            await client.query('ROLLBACK');
            reply.code(resolved.status);
            return {
              ok: false,
              error: resolved.error,
              ...(resolved.code ? { code: resolved.code } : {}),
            };
          }

          const sortOrderResult = await client.query<{ max_sort: string | number | null }>(
            `SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`,
            [moodboardId]
          );
          const sortOrder = Number(sortOrderResult.rows[0].max_sort) + 1;
          const newItemId = (payload.itemId as string) ?? randomUUID();
          await client.query(
            `INSERT INTO moodboard_items
              (id, moodboard_id, listing_id, source_type, source_look_id,
               media_url, poster_url, media_type, media_asset_id,
               title, price_gbp, caption, aspect_ratio,
               position_x, position_y, rotation, scale, sort_order, created_at, revision)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
            [
              newItemId,
              moodboardId,
              resolved.listingId,
              resolved.sourceType,
              resolved.sourceLookId,
              resolved.mediaUrl,
              resolved.posterUrl,
              resolved.mediaType,
              resolved.mediaAssetId,
              resolved.title,
              resolved.priceGbp,
              typeof payload.caption === 'string' ? payload.caption : '',
              resolved.aspectRatio,
              Number(payload.positionX ?? 0.5),
              Number(payload.positionY ?? 0.5),
              Number(payload.rotation ?? 0),
              Number(payload.scale ?? 1.0),
              sortOrder,
              now,
              boardRevision + 1,
            ]
          );

          // A board cover must be a renderable image — use the poster frame
          // for video items. Ported verbatim from POST /items: when the board
          // has no cover yet, the first item lands it. Routing editor adds
          // through this op endpoint must not silently drop that behaviour —
          // the board's cover is what the profile rail, share sheet and
          // discovery tiles render.
          const coverCandidate =
            resolved.mediaType === 'video'
              ? resolved.posterUrl
              : resolved.mediaUrl;
          if (coverCandidate) {
            await client.query(
              `UPDATE moodboards SET cover_image_url = $1, updated_at = NOW()
               WHERE id = $2 AND (cover_image_url = '' OR cover_image_url IS NULL)`,
              [coverCandidate, moodboardId],
            );
          }
        } else if (op.type === 'item.transform') {
          await client.query(
            `UPDATE moodboard_items
               SET position_x = $1, position_y = $2, rotation = $3, scale = $4, revision = revision + 1
             WHERE id = $5 AND moodboard_id = $6 AND deleted_at IS NULL`,
            [
              Number(payload.positionX ?? 0.5),
              Number(payload.positionY ?? 0.5),
              Number(payload.rotation ?? 0),
              Number(payload.scale ?? 1.0),
              op.itemId,
              moodboardId,
            ]
          );
        } else if (op.type === 'item.remove') {
          await client.query(
            `UPDATE moodboard_items SET deleted_at = NOW(), revision = revision + 1 WHERE id = $1 AND moodboard_id = $2`,
            [op.itemId, moodboardId]
          );
        } else if (op.type === 'item.reorder') {
          if (payload.direction === 'front') {
            const maxResult = await client.query<{ max_sort: string | number | null }>(
              `SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`,
              [moodboardId]
            );
            const newSort = Number(maxResult.rows[0].max_sort) + 1;
            await client.query(
              `UPDATE moodboard_items SET sort_order = $1, revision = revision + 1 WHERE id = $2 AND moodboard_id = $3 AND deleted_at IS NULL`,
              [newSort, op.itemId, moodboardId]
            );
          } else {
            const minResult = await client.query<{ min_sort: string | number | null }>(
              `SELECT COALESCE(MIN(sort_order), 0) AS min_sort FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`,
              [moodboardId]
            );
            const newSort = Number(minResult.rows[0].min_sort) - 1;
            await client.query(
              `UPDATE moodboard_items SET sort_order = $1, revision = revision + 1 WHERE id = $2 AND moodboard_id = $3 AND deleted_at IS NULL`,
              [newSort, op.itemId, moodboardId]
            );
          }
        } else if (op.type === 'board.update') {
          const updates: string[] = [];
          const values: unknown[] = [];
          const allowed = new Set(['title', 'description', 'theme', 'visibility']);
          const keys = Object.keys(payload);
          if (!keys.length || keys.some(key => !allowed.has(key))) {
            await client.query('ROLLBACK'); reply.code(400);
            return { ok: false, error: 'Invalid board update' };
          }
          if (Object.prototype.hasOwnProperty.call(payload, 'title')) {
            if (typeof payload.title !== 'string' || !payload.title.trim() || payload.title.length > 120) {
              await client.query('ROLLBACK'); reply.code(400); return { ok:false,error:'Invalid title' };
            }
            values.push(payload.title.trim()); updates.push(`title = $${values.length}`);
          }
          if (Object.prototype.hasOwnProperty.call(payload, 'description')) {
            if (payload.description !== null && (typeof payload.description !== 'string' || payload.description.length > 2000)) {
              await client.query('ROLLBACK'); reply.code(400); return { ok:false,error:'Invalid description' };
            }
            values.push(payload.description); updates.push(`description = $${values.length}`);
          }
          if (Object.prototype.hasOwnProperty.call(payload, 'theme')) {
            if (typeof payload.theme !== 'string' || !payload.theme.trim() || payload.theme.length > 80) {
              await client.query('ROLLBACK'); reply.code(400); return { ok:false,error:'Invalid theme' };
            }
            values.push(payload.theme); updates.push(`theme = $${values.length}`);
          }
          if (Object.prototype.hasOwnProperty.call(payload, 'visibility')) {
            if (payload.visibility !== 'public' && payload.visibility !== 'private') {
              await client.query('ROLLBACK'); reply.code(400); return { ok:false,error:'Invalid visibility' };
            }
            values.push(payload.visibility); updates.push(`visibility = $${values.length}`);
          }
          values.push(moodboardId);
          await client.query(`UPDATE moodboards SET ${updates.join(', ')} WHERE id = $${values.length}`, values);
        } else if (op.type === 'board.theme') {
          await client.query(
            `UPDATE moodboards SET theme = $1 WHERE id = $2`,
            [String(payload.theme), moodboardId]
          );
        } else if (op.type === 'board.rename') {
          await client.query(
            `UPDATE moodboards SET title = $1 WHERE id = $2`,
            [String(payload.title), moodboardId]
          );
        } else if (op.type === 'board.visibility') {
          const visibility = String(payload.visibility);
          if (visibility !== 'public' && visibility !== 'private') {
            await client.query('ROLLBACK');
            reply.code(400);
            return { ok: false, error: 'Invalid visibility' };
          }
          await client.query(
            `UPDATE moodboards SET visibility = $1 WHERE id = $2`,
            [visibility, moodboardId]
          );
        }

        // 6. Bump board revision.
        const revisionResult = await client.query<{ revision: string | number }>(
          `UPDATE moodboards SET revision = revision + 1, updated_at = NOW(), updated_by = $1 WHERE id = $2 RETURNING revision`,
          [actorUserId, moodboardId]
        );
        const newRevision = Number(revisionResult.rows[0].revision);

        // 7. Stamp the operation with the canonical applied revision.
        await client.query(
          `UPDATE moodboard_operations SET applied_revision = $1 WHERE id = $2`,
          [newRevision, operationId]
        );

        await client.query('COMMIT');
        void publishRealtimeEvent({
          topic: moodboardTopic(moodboardId),
          type: 'moodboard.operation.applied',
          payload: {
            boardId: moodboardId,
            revision: newRevision,
            operationType: op.type,
            operationId: op.clientOperationId,
            actorId: actorUserId,
          },
        }).catch(() => undefined);
        return {
          outcome: 'applied',
          operationId,
          revision: newRevision,
          canonicalPatch: op.payload,
        };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    }
  );

  // ── GET /moodboards/:moodboardId/comments — list comments ──
  // Any active member (owner/editor/commenter/viewer) or a viewer of a public
  // board can list comments. Private boards require active membership.
  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/comments',
    async (request, reply) => {
      const { moodboardId } = request.params;
      const viewerUserId = request.authUser?.userId ?? null;

      const boardResult = await db.query<{
        visibility: string;
        creator_id: string;
        deleted_at: string | null;
        creator_private: boolean | null;
        viewer_follows_creator: boolean;
      }>(
        `SELECT m.visibility, m.creator_id, m.deleted_at,
                u.private_profile AS creator_private,
                EXISTS (
                  SELECT 1 FROM user_follows uf
                  WHERE uf.follower_id = $2 AND uf.following_id = m.creator_id
                ) AS viewer_follows_creator
         FROM moodboards m
         LEFT JOIN users u ON u.id = m.creator_id
         WHERE m.id = $1`,
        [moodboardId, viewerUserId]
      );
      if (!boardResult.rowCount || boardResult.rows[0].deleted_at) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }
      const board = boardResult.rows[0];

      let isMember = false;
      if (viewerUserId) {
        const memberResult = await db.query<{ role: string }>(
          `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [moodboardId, viewerUserId]
        );
        isMember = (memberResult.rowCount ?? 0) > 0;
      }

      // Comments are board content: the same access predicate as the detail
      // read gates them — a private board stays member-only and a
      // private-profile creator's board hides its comments from non-
      // followers.
      if (
        !canViewerAccessBoard(
          {
            creator_id: board.creator_id,
            visibility: board.visibility,
            creator_private: board.creator_private,
            viewer_follows_creator: board.viewer_follows_creator,
            viewer_role: isMember ? 'member' : null,
          },
          viewerUserId,
        )
      ) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const result = await db.query<MoodboardCommentRow>(
        `SELECT c.id, c.board_id, c.author_id, c.item_id, c.body, c.resolved, c.resolved_by, c.resolved_at, c.created_at, c.updated_at,
                u.display_name AS author_name, u.avatar AS author_avatar
         FROM moodboard_comments c
         JOIN users u ON u.id = c.author_id
         JOIN moodboards m ON m.id = c.board_id AND m.deleted_at IS NULL
         WHERE c.board_id = $1
         ORDER BY c.resolved ASC, c.created_at DESC`,
        [moodboardId]
      );

      return {
        items: result.rows.map((row) => ({
          id: row.id,
          boardId: row.board_id,
          authorId: row.author_id,
          authorName: row.author_name ?? '',
          authorAvatar: row.author_avatar ?? '',
          itemId: row.item_id,
          body: row.body,
          resolved: row.resolved,
          resolvedBy: row.resolved_by,
          resolvedAt: row.resolved_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        })),
      };
    }
  );

  // ── POST /moodboards/:moodboardId/comments — create comment ──
  // Requires owner/editor/commenter capability. Viewers cannot comment.
  app.post<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/comments',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      await ensureUserExists(actorUserId);
      const { moodboardId } = request.params;

      const parsed = createCommentSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid comment', details: parsed.error.flatten() };
      }

      const data = parsed.data;
      const commentId = randomUUID();

      const client = await db.connect();
      let createdRow: MoodboardCommentRow | null = null;
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor', 'commenter']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor', 'commenter'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        await client.query(
          `INSERT INTO moodboard_comments (id, board_id, author_id, item_id, body) VALUES ($1, $2, $3, $4, $5)`,
          [commentId, moodboardId, actorUserId, data.itemId ?? null, data.body]
        );

        const result = await client.query<MoodboardCommentRow>(
          `SELECT c.id, c.board_id, c.author_id, c.item_id, c.body, c.resolved, c.resolved_by, c.resolved_at, c.created_at, c.updated_at,
                  u.display_name AS author_name, u.avatar AS author_avatar
           FROM moodboard_comments c
           JOIN users u ON u.id = c.author_id
           WHERE c.id = $1`,
          [commentId]
        );
        createdRow = result.rows[0];
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      void publishRealtimeEvent({
        topic: moodboardTopic(moodboardId),
        type: 'moodboard.comment.added',
        payload: {
          boardId: moodboardId,
          commentId,
          authorId: actorUserId,
          itemId: data.itemId ?? null,
        },
      }).catch(() => undefined);

      return {
        id: createdRow!.id,
        boardId: createdRow!.board_id,
        authorId: createdRow!.author_id,
        authorName: createdRow!.author_name ?? '',
        authorAvatar: createdRow!.author_avatar ?? '',
        itemId: createdRow!.item_id,
        body: createdRow!.body,
        resolved: createdRow!.resolved,
        resolvedBy: createdRow!.resolved_by,
        resolvedAt: createdRow!.resolved_at,
        createdAt: createdRow!.created_at,
        updatedAt: createdRow!.updated_at,
      };
    }
  );

  // ── PATCH /moodboards/:moodboardId/comments/:commentId — resolve/unresolve ──
  // Owner/editor can resolve any comment; a commenter can resolve their own.
  app.patch<{ Params: { moodboardId: string; commentId: string } }>(
    '/moodboards/:moodboardId/comments/:commentId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, commentId } = request.params;

      const parsed = resolveCommentSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid resolve payload', details: parsed.error.flatten() };
      }

      const { resolved } = parsed.data;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }

        const commentResult = await client.query<{ author_id: string }>(
          `SELECT author_id FROM moodboard_comments WHERE id = $1 AND board_id = $2`,
          [commentId, moodboardId]
        );
        if (!commentResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Comment not found' };
        }

        const isAuthor = commentResult.rows[0].author_id === actorUserId;
        const canResolve = hasCapability(member, ['owner', 'editor'], request) || isAuthor;
        if (!canResolve) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        if (resolved) {
          await client.query(
            `UPDATE moodboard_comments SET resolved = true, resolved_by = $1, resolved_at = NOW(), updated_at = NOW() WHERE id = $2 AND board_id = $3`,
            [actorUserId, commentId, moodboardId]
          );
        } else {
          await client.query(
            `UPDATE moodboard_comments SET resolved = false, resolved_by = NULL, resolved_at = NULL, updated_at = NOW() WHERE id = $1 AND board_id = $2`,
            [commentId, moodboardId]
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      void publishRealtimeEvent({
        topic: moodboardTopic(moodboardId),
        type: 'moodboard.comment.resolved',
        payload: {
          boardId: moodboardId,
          commentId,
          resolved,
          resolvedBy: actorUserId,
        },
      }).catch(() => undefined);
      return { ok: true };
    }
  );

  // ── DELETE /moodboards/:moodboardId/comments/:commentId — delete comment ──
  // Owner/editor can delete any comment; the author can delete their own.
  app.delete<{ Params: { moodboardId: string; commentId: string } }>(
    '/moodboards/:moodboardId/comments/:commentId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, commentId } = request.params;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }

        const commentResult = await client.query<{ author_id: string }>(
          `SELECT author_id FROM moodboard_comments WHERE id = $1 AND board_id = $2`,
          [commentId, moodboardId]
        );
        if (!commentResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Comment not found' };
        }

        const isAuthor = commentResult.rows[0].author_id === actorUserId;
        const canDelete =
          request.authUser?.role === 'admin' ||
          hasCapability(member, ['owner', 'editor'], request) ||
          isAuthor;
        if (!canDelete) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        await client.query(
          `DELETE FROM moodboard_comments WHERE id = $1 AND board_id = $2`,
          [commentId, moodboardId]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // ── POST /moodboards/:moodboardId/invites — create invite (owner-only) ──
  // Generates a single-use invite token. The plaintext token is returned ONCE
  // here and never again — only the SHA-256 hash is persisted.
  app.post<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/invites',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const parsed = createInviteSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid invite', details: parsed.error.flatten() };
      }

      const { role, recipientUserId } = parsed.data;
      const token = randomUUID();
      const tokenHash = createHash('sha256').update(token).digest('hex');
      const inviteId = randomUUID();

      const client = await db.connect();
      let createdInvite: { id: string; expires_at: string } | null = null;
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const insertResult = await client.query<{ id: string; expires_at: string }>(
          `INSERT INTO moodboard_invites (id, board_id, invited_by, token_hash, role, recipient_user_id, state, created_at, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'pending', NOW(), NOW() + INTERVAL '7 days')
           RETURNING id, expires_at`,
          [inviteId, moodboardId, actorUserId, tokenHash, role, recipientUserId ?? null]
        );
        createdInvite = insertResult.rows[0];
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return {
        id: createdInvite!.id,
        token,
        role,
        state: 'pending',
        expiresAt: createdInvite!.expires_at,
      };
    }
  );

  // ── GET /moodboards/:moodboardId/invites — list invites (owner-only) ──
  // Returns all invites for the board, newest first. token_hash is never
  // returned to the client.
  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/invites',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const client = await db.connect();
      let invites: Array<{
        id: string;
        role: string;
        state: string;
        created_at: string;
        expires_at: string;
        accepted_at: string | null;
        accepted_by: string | null;
        revoked_at: string | null;
        recipient_user_id: string | null;
      }> = [];
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const result = await client.query<{
          id: string;
          role: string;
          state: string;
          created_at: string;
          expires_at: string;
          accepted_at: string | null;
          accepted_by: string | null;
          revoked_at: string | null;
          recipient_user_id: string | null;
        }>(
          `SELECT id, role, state, created_at, expires_at, accepted_at, accepted_by, revoked_at, recipient_user_id
           FROM moodboard_invites
           WHERE board_id = $1
           ORDER BY created_at DESC`,
          [moodboardId]
        );
        invites = result.rows;
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return {
        items: invites.map((r) => ({
          id: r.id,
          role: r.role,
          state: r.state,
          createdAt: r.created_at,
          expiresAt: r.expires_at,
          acceptedAt: r.accepted_at,
          acceptedBy: r.accepted_by,
          revokedAt: r.revoked_at,
          recipientUserId: r.recipient_user_id,
        })),
      };
    }
  );

  // ── POST /moodboards/:moodboardId/invites/:inviteId/revoke — revoke invite (owner-only) ──
  app.post<{ Params: { moodboardId: string; inviteId: string } }>(
    '/moodboards/:moodboardId/invites/:inviteId/revoke',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, inviteId } = request.params;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const result = await client.query(
          `UPDATE moodboard_invites SET state = 'revoked', revoked_at = NOW()
           WHERE id = $1 AND board_id = $2 AND state = 'pending'`,
          [inviteId, moodboardId]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Invite not found or already used' };
        }

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // ── POST /moodboards/invites/accept — accept invite (auth required) ──
  // No boardId in the URL — the invite token resolves to the board. Adds the
  // authenticated user as an active member and marks the invite accepted.
  app.post(
    '/moodboards/invites/accept',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);

      const parsed = acceptInviteSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid invite token', details: parsed.error.flatten() };
      }

      const { token } = parsed.data;
      const tokenHash = createHash('sha256').update(token).digest('hex');

      const inviteResult = await db.query<{
        id: string;
        board_id: string;
        role: string;
        state: string;
        expires_at: string;
      }>(
        `SELECT id, board_id, role, state, expires_at
         FROM moodboard_invites
         WHERE token_hash = $1 AND state = 'pending'`,
        [tokenHash]
      );

      if (!inviteResult.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Invite not found or already used' };
      }

      const invite = inviteResult.rows[0];

      // Check expiry — mark expired invites and reject.
      const expiresAt = new Date(invite.expires_at);
      if (expiresAt.getTime() <= Date.now()) {
        await db.query(
          `UPDATE moodboard_invites SET state = 'expired' WHERE id = $1 AND state = 'pending'`,
          [invite.id]
        );
        reply.code(410);
        return { ok: false, error: 'Invite has expired' };
      }

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        // 1. Upsert membership (reactivate removed members).
        await client.query(
          `INSERT INTO moodboard_members (board_id, user_id, role, state)
           VALUES ($1, $2, $3, 'active')
           ON CONFLICT (board_id, user_id) DO UPDATE
             SET role = EXCLUDED.role, state = 'active', removed_at = NULL`,
          [invite.board_id, actorUserId, invite.role]
        );
        // 2. Mark invite accepted.
        await client.query(
          `UPDATE moodboard_invites SET state = 'accepted', accepted_at = NOW(), accepted_by = $2 WHERE id = $1`,
          [invite.id, actorUserId]
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return { ok: true, boardId: invite.board_id };
    }
  );

  // ── GET /moodboards/:moodboardId/members — list members (any active member) ──
  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/members',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const client = await db.connect();
      let members: Array<{
        user_id: string;
        display_name: string | null;
        avatar: string | null;
        role: string;
        state: string;
        joined_at: string;
      }> = [];
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor', 'commenter', 'viewer']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor', 'commenter', 'viewer'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const result = await client.query<{
          user_id: string;
          display_name: string | null;
          avatar: string | null;
          role: string;
          state: string;
          joined_at: string;
        }>(
          `SELECT mm.user_id, u.display_name, u.avatar, mm.role, mm.state, mm.joined_at
           FROM moodboard_members mm
           JOIN users u ON u.id = mm.user_id
           WHERE mm.board_id = $1
           ORDER BY mm.role = 'owner' DESC, mm.joined_at`,
          [moodboardId]
        );
        members = result.rows;
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return {
        items: members.map((r) => ({
          userId: r.user_id,
          displayName: r.display_name,
          avatar: r.avatar,
          role: r.role,
          state: r.state,
          joinedAt: r.joined_at,
        })),
      };
    }
  );

  // ── PATCH /moodboards/:moodboardId/members/:userId — change member role (owner-only) ──
  app.patch<{ Params: { moodboardId: string; userId: string } }>(
    '/moodboards/:moodboardId/members/:userId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, userId } = request.params;

      const parsed = updateMemberRoleSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid role', details: parsed.error.flatten() };
      }

      const { role } = parsed.data;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        // Cannot change the owner's role.
        const targetResult = await client.query<{ role: string }>(
          `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [moodboardId, userId]
        );
        if (!targetResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Member not found' };
        }
        if (targetResult.rows[0].role === 'owner') {
          await client.query('ROLLBACK');
          reply.code(400);
          return { ok: false, error: 'Cannot change owner role' };
        }

        const result = await client.query(
          `UPDATE moodboard_members SET role = $1
           WHERE board_id = $2 AND user_id = $3 AND role != 'owner' AND state = 'active'`,
          [role, moodboardId, userId]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Member not found' };
        }

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  // ── DELETE /moodboards/:moodboardId/members/:userId — remove member (owner-only) ──
  app.delete<{ Params: { moodboardId: string; userId: string } }>(
    '/moodboards/:moodboardId/members/:userId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, userId } = request.params;

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        // Cannot remove the owner.
        const targetResult = await client.query<{ role: string }>(
          `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [moodboardId, userId]
        );
        if (!targetResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Member not found' };
        }
        if (targetResult.rows[0].role === 'owner') {
          await client.query('ROLLBACK');
          reply.code(400);
          return { ok: false, error: 'Cannot remove owner' };
        }

        const result = await client.query(
          `UPDATE moodboard_members SET state = 'removed', removed_at = NOW()
           WHERE board_id = $1 AND user_id = $2 AND role != 'owner'`,
          [moodboardId, userId]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Member not found' };
        }

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );

  /**
   * Create a version snapshot of the board's current state.
   * Owner/editor capability required. The snapshot captures board metadata
   * and all live items. Revisions are unique per board; re-snapshotting the
   * same revision pins the existing version.
   */
  app.post<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/versions',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const parsed = createVersionSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid version', details: parsed.error.flatten() };
      }

      const label = parsed.data.label;
      const versionId = randomUUID();

      const client = await db.connect();
      let versionRow: {
        id: string;
        board_id: string;
        revision: string | number;
        label: string | null;
        source: string;
        is_pinned: boolean;
        created_by: string | null;
        created_at: string;
      } | null = null;
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner', 'editor']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner', 'editor'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const boardRevision = Number(board.revision);

        const snapshot = await buildMoodboardSnapshot(client, moodboardId);
        if (!snapshot) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }

        const insertResult = await client.query<{
          id: string;
          board_id: string;
          revision: string | number;
          label: string | null;
          source: string;
          is_pinned: boolean;
          created_by: string | null;
          created_at: string;
        }>(
          `INSERT INTO moodboard_versions (id, board_id, revision, snapshot, label, created_by, source) VALUES ($1, $2, $3, $4, $5, $6, 'manual') ON CONFLICT (board_id, revision) DO UPDATE SET label = EXCLUDED.label, is_pinned = true RETURNING *`,
          [versionId, moodboardId, boardRevision, JSON.stringify(snapshot), label ?? null, actorUserId]
        );

        versionRow = insertResult.rows[0];
        await client.query('COMMIT');
        void publishRealtimeEvent({
          topic: moodboardTopic(moodboardId),
          type: 'moodboard.version.created',
          payload: {
            boardId: moodboardId,
            versionId,
            revision: boardRevision,
            source: 'manual',
          },
        }).catch(() => undefined);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      return {
        id: versionRow.id,
        boardId: versionRow.board_id,
        revision: Number(versionRow.revision),
        label: versionRow.label,
        source: versionRow.source,
        isPinned: versionRow.is_pinned,
        createdAt: versionRow.created_at,
        createdBy: versionRow.created_by,
      };
    }
  );

  /**
   * List version snapshots for a board, newest revision first.
   * Any active member or owner can view version history.
   */
  app.get<{ Params: { moodboardId: string } }>(
    '/moodboards/:moodboardId/versions',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId } = request.params;

      const boardResult = await db.query<{ creator_id: string; deleted_at: string | null }>(
        `SELECT creator_id, deleted_at FROM moodboards WHERE id = $1`,
        [moodboardId]
      );
      if (!boardResult.rowCount || boardResult.rows[0].deleted_at) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      const isOwner = boardResult.rows[0].creator_id === actorUserId;
      const isAdmin = request.authUser?.role === 'admin';
      if (!isOwner && !isAdmin) {
        const memberResult = await db.query<{ role: string }>(
          `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [moodboardId, actorUserId]
        );
        if (!memberResult.rowCount) {
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
      }

      const versionsResult = await db.query<{
        id: string;
        board_id: string;
        revision: string | number;
        label: string | null;
        source: string;
        is_pinned: boolean;
        created_by: string | null;
        created_at: string;
        created_by_name: string | null;
      }>(
        `SELECT v.id, v.board_id, v.revision, v.label, v.source, v.is_pinned, v.created_by, v.created_at, u.display_name AS created_by_name FROM moodboard_versions v LEFT JOIN users u ON u.id = v.created_by WHERE v.board_id = $1 ORDER BY v.revision DESC LIMIT 50`,
        [moodboardId]
      );

      return {
        items: versionsResult.rows.map((r) => ({
          id: r.id,
          boardId: r.board_id,
          revision: Number(r.revision),
          label: r.label,
          source: r.source,
          isPinned: r.is_pinned,
          createdAt: r.created_at,
          createdByName: r.created_by_name,
        })),
      };
    }
  );

  /**
   * Restore a board from a version snapshot.
   * Owner-only. Creates a new revision from the snapshot — history is
   * never overwritten.
   *
   * Comment preservation (wave 87): the restore re-inserts snapshot items
   * under their ORIGINAL ids instead of minting fresh ones. `moodboard_comments
   * .item_id` is an unenforced anchor (plain TEXT, no FK), so the old
   * delete-then-reinsert-with-new-ids flow left every anchored comment
   * pointing at a dead row. Items the restore removes (added after the
   * snapshot) keep their comments by re-anchoring them to the board itself —
   * the comment content survives, its anchor becomes the board.
   *
   * Reversibility (wave 87): the pre-restore state is checkpointed as an
   * 'auto' version BEFORE anything is overwritten, so a restore can itself
   * be restored — the promise the confirm copy has always made.
   */
  app.post<{ Params: { moodboardId: string; versionId: string } }>(
    '/moodboards/:moodboardId/versions/:versionId/restore',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, versionId } = request.params;

      const client = await db.connect();
      let restoredBoard: MoodboardRow | null = null;
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const snapshotResult = await client.query<{ snapshot: MoodboardSnapshot }>(
          `SELECT snapshot FROM moodboard_versions WHERE id = $1 AND board_id = $2`,
          [versionId, moodboardId]
        );
        if (!snapshotResult.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Version not found' };
        }

        const snapshot = snapshotResult.rows[0].snapshot;
        const boardRevision = Number(board.revision);
        const now = new Date();

        // 1. Checkpoint the state about to be overwritten — the restore is
        //    reversible, and the history sheet's promise ("a new version is
        //    created from the current state first") becomes true. Skips
        //    silently when a version already stands at this revision (it IS
        //    the current state — every write bumps the revision).
        const preRestoreSnapshot = await buildMoodboardSnapshot(client, moodboardId);
        if (preRestoreSnapshot) {
          await insertMoodboardVersion(client, {
            versionId: randomUUID(),
            boardId: moodboardId,
            revision: boardRevision,
            snapshot: preRestoreSnapshot,
            label: null,
            createdBy: actorUserId,
            source: 'auto',
          });
        }

        // 2. Determine which live items the restore removes: those not named
        //    by the snapshot. They are soft-deleted and their comments
        //    re-anchored to the board (step 4).
        const snapshotItemIds = new Set((snapshot.items ?? []).map((it) => it.id));
        const removedResult = await client.query<{ id: string }>(
          `SELECT id FROM moodboard_items WHERE moodboard_id = $1 AND deleted_at IS NULL`,
          [moodboardId]
        );
        const removedItemIds = removedResult.rows
          .map((r) => r.id)
          .filter((id) => !snapshotItemIds.has(id));

        if (removedItemIds.length > 0) {
          await client.query(
            `UPDATE moodboard_items SET deleted_at = NOW(), revision = revision + 1
             WHERE moodboard_id = $1 AND deleted_at IS NULL AND id = ANY($2::text[])`,
            [moodboardId, removedItemIds]
          );
        }

        // 3. Re-insert the snapshot's items under their ORIGINAL ids. An item
        //    the board still carries (live or soft-deleted since the snapshot)
        //    is updated back to the snapshot's fields; one with no row at all
        //    is inserted. Either way the id — and every comment anchored to
        //    it — survives the restore.
        const items = snapshot.items ?? [];
        for (const item of items) {
          const updated = await client.query(
            `UPDATE moodboard_items SET
               deleted_at = NULL, listing_id = $3, source_type = $4, source_look_id = $5,
               media_url = $6, poster_url = $7, media_type = $8, media_asset_id = $9,
               title = $10, price_gbp = $11, caption = $12, aspect_ratio = $13,
               position_x = $14, position_y = $15, rotation = $16, scale = $17,
               sort_order = $18, revision = $19
             WHERE id = $1 AND moodboard_id = $2`,
            [
              item.id,
              moodboardId,
              item.listingId ?? null,
              item.sourceType ?? (item.listingId ? 'listing' : 'media'),
              item.sourceLookId ?? null,
              item.mediaUrl,
              item.posterUrl ?? '',
              item.mediaType === 'video' ? 'video' : 'image',
              item.mediaAssetId ?? null,
              item.title,
              Number(item.priceGbp),
              item.caption ?? '',
              clampAspectRatio(item.aspectRatio == null ? undefined : Number(item.aspectRatio)),
              Number(item.positionX),
              Number(item.positionY),
              Number(item.rotation),
              Number(item.scale),
              Number(item.sortOrder),
              boardRevision + 1,
            ]
          );
          if ((updated.rowCount ?? 0) > 0) continue;

          await client.query(
            `INSERT INTO moodboard_items
              (id, moodboard_id, listing_id, source_type, source_look_id,
               media_url, poster_url, media_type, media_asset_id,
               title, price_gbp, caption, aspect_ratio,
               position_x, position_y, rotation, scale, sort_order, created_at, revision)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20)`,
            [
              item.id,
              moodboardId,
              item.listingId ?? null,
              item.sourceType ?? (item.listingId ? 'listing' : 'media'),
              item.sourceLookId ?? null,
              item.mediaUrl,
              item.posterUrl ?? '',
              item.mediaType === 'video' ? 'video' : 'image',
              item.mediaAssetId ?? null,
              item.title,
              Number(item.priceGbp),
              item.caption ?? '',
              clampAspectRatio(item.aspectRatio == null ? undefined : Number(item.aspectRatio)),
              Number(item.positionX),
              Number(item.positionY),
              Number(item.rotation),
              Number(item.scale),
              Number(item.sortOrder),
              now,
              boardRevision + 1,
            ]
          );
        }

        // 4. Comments anchored to items the restore removed become board-level
        //    comments — the content survives, the dead anchor does not.
        if (removedItemIds.length > 0) {
          await client.query(
            `UPDATE moodboard_comments SET item_id = NULL, updated_at = NOW()
             WHERE board_id = $1 AND item_id = ANY($2::text[])`,
            [moodboardId, removedItemIds]
          );
        }

        const updateResult = await client.query<{ revision: string | number }>(
          `UPDATE moodboards SET title = $1, description = $2, theme = $3, visibility = $4, revision = revision + 1, updated_at = NOW(), updated_by = $5 WHERE id = $6 RETURNING revision`,
          [snapshot.title, snapshot.description, snapshot.theme, snapshot.visibility, actorUserId, moodboardId]
        );
        const newRevision = Number(updateResult.rows[0].revision);

        // 5. Checkpoint the restored state itself so the history reads
        //    truthfully at the new revision.
        await insertMoodboardVersion(client, {
          versionId: randomUUID(),
          boardId: moodboardId,
          revision: newRevision,
          snapshot,
          label: null,
          createdBy: actorUserId,
          source: 'restore',
        });

        const result = await client.query<MoodboardRow>(
          `SELECT ${MOODBOARD_SELECT_COLUMNS}
           FROM moodboards m
           LEFT JOIN users u ON u.id = m.creator_id
           WHERE m.id = $1`,
          [moodboardId]
        );
        restoredBoard = result.rows[0];
        await client.query('COMMIT');
        void publishRealtimeEvent({
          topic: moodboardTopic(moodboardId),
          type: 'moodboard.version.restored',
          payload: {
            boardId: moodboardId,
            versionId,
            newRevision,
          },
        }).catch(() => undefined);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }

      const itemsResult = await db.query<MoodboardItemRow>(
        `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
         FROM moodboard_items
         WHERE moodboard_id = $1 AND deleted_at IS NULL
         ORDER BY sort_order`,
        [moodboardId]
      );

      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, actorUserId);
      return mapMoodboard(restoredBoard!, itemsResult.rows.map((row) => mapItem(row, lookSources)));
    }
  );

  /**
   * Pin or unpin a version snapshot.
   * Owner-only.
   */
  app.patch<{ Params: { moodboardId: string; versionId: string } }>(
    '/moodboards/:moodboardId/versions/:versionId',
    async (request, reply) => {
      const actorUserId = resolveAuthenticatedUserId(request);
      const { moodboardId, versionId } = request.params;

      const parsed = pinVersionSchema.safeParse(request.body);
      if (!parsed.success) {
        reply.code(400);
        return { ok: false, error: 'Invalid pin state', details: parsed.error.flatten() };
      }

      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { board, member } = await requireBoardCapability(client, moodboardId, actorUserId, ['owner']);
        if (!board) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Moodboard not found' };
        }
        if (!hasCapability(member, ['owner'], request)) {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: insufficient capability' };
        }

        const result = await client.query(
          `UPDATE moodboard_versions SET is_pinned = $1 WHERE id = $2 AND board_id = $3`,
          [parsed.data.isPinned, versionId, moodboardId]
        );

        if (!result.rowCount) {
          await client.query('ROLLBACK');
          reply.code(404);
          return { ok: false, error: 'Version not found' };
        }

        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return { ok: true };
    }
  );
}
