/**
 * Web social-content service — looks, posters, moodboards, galleria.
 * Mirrors frontend/src/services/{looksApi,postersApi,moodboardApi,galleriaApi}.ts.
 */

import { fetchJson, ApiRequestError } from '../http';
import {executeMoodboardOperation,rememberMoodboardRevision,resumeMoodboardOperation} from './moodboardOperations';
import type { Look, Moodboard, Poster } from '@/lib/contracts/domain';
import type { PosterArchiveStory } from '@/lib/data/fixtures-posters';

/** First finite number across camel/snake wire spellings — null when the
 *  payload omits the fact (never a placeholder). */
const numOrNull = (...vs: unknown[]): number | null => {
  for (const v of vs) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
};

// ── Looks ─────────────────────────────────────────────────────────────────────

interface LookListResponse {
  ok?: boolean;
  items?: Look[];
  looks?: Look[];
  nextCursor?: string | null;
}

/** Look rows carry a creator summary + comment/tag counts the base Look
 *  contract doesn't model — the backend enriches both list and detail. */
export type LookWithCounts = Look & {
  commentCount?: number;
  creator?: { id: string; username: string | null; avatar: string | null; verified: boolean } | null;
  mediaUrls?: string[];
  /** Canonical public composition from the look row; may be absent for
   *  legacy looks and is never reconstructed from a URL alone. */
  compositionDocument?: unknown;
};

function mapLookRow(row: Record<string, unknown>): LookWithCounts {
  const creator = row.creator as Record<string, unknown> | null | undefined;
  const tags = Array.isArray(row.tags) ? (row.tags as Array<Record<string, unknown>>) : [];
  const itemIds = Array.isArray(row.itemIds)
    ? row.itemIds.map(String)
    : tags
        .map((t) => t.listingId ?? t.listing_id)
        .filter((v): v is string => typeof v === 'string' && v.length > 0);
  return {
    id: String(row.id),
    creatorId: String(row.creatorId ?? row.creator_id ?? creator?.id ?? ''),
    creator: creator
      ? {
          id: String(creator.id ?? ''),
          username: typeof creator.username === 'string' ? creator.username : null,
          avatar: typeof creator.avatar === 'string' ? creator.avatar : null,
          verified: creator.verified === true,
        }
      : null,
    coverImageUri: String(
      row.coverImageUri ?? row.coverImageUrl ?? row.coverUri ?? row.mediaUrl ?? row.posterUrl ?? '',
    ),
    mediaAssetId: typeof row.mediaAssetId === 'string' ? row.mediaAssetId : typeof row.media_asset_id === 'string' ? row.media_asset_id : null,
    coverAspectRatio:
      typeof row.coverAspectRatio === 'number' ? row.coverAspectRatio : null,
    // Natural cover dims — the CLS/art-direction contract; null until the
    // backend measures the file, never a guess.
    coverWidth: numOrNull(row.coverWidth, row.cover_width, row.mediaWidth, row.media_width),
    coverHeight: numOrNull(row.coverHeight, row.cover_height, row.mediaHeight, row.media_height),
    title: typeof row.title === 'string' ? row.title : null,
    itemIds,
    likeCount: typeof row.likeCount === 'number' ? row.likeCount : null,
    likedByViewer: typeof row.likedByViewer === 'boolean' ? row.likedByViewer : null,
    savedByViewer: typeof row.savedByViewer === 'boolean' ? row.savedByViewer : null,
    commentCount:
      typeof row.commentCount === 'number'
        ? row.commentCount
        : typeof row.comment_count === 'number'
          ? row.comment_count
          : undefined,
    mediaUrls: Array.isArray(row.mediaUrls) ? row.mediaUrls.map(String) : undefined,
    compositionDocument: row.compositionDocument ?? row.composition_document,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : undefined,
  };
}

/** One page of the looks read — the route's own paging shape. `nextCursor`
 *  is the lane's continuation key (save time on the saved lane, publish
 *  time on the newest-first lanes, the opaque rank key on foryou); null
 *  ends the walk. */
export interface LookPage {
  items: LookWithCounts[];
  nextCursor: string | null;
}

/** GET /looks — the filter-composition read. Lanes:
 *  - `saved: true` — the caller's own look saves, newest save first. The
 *    lane REPLACES sort/status server-side (a saved look from an
 *    unfollowed creator must not vanish under a follow filter; a saved
 *    draft is not content), composes with `creatorId`, and runs the
 *    route family's fail-closed visibility gate — a look downgraded after
 *    saving stops rendering though the save row survives. An anonymous
 *    caller has no saves and is answered with an empty page.
 *  - `sort: 'recent'` — newest-first, the order a person's own catalogue
 *    (profile, pickers) asks for; `'foryou'` is the discovery rank.
 *  - `status` — the wire's own vocabulary (draft | published | archived);
 *    omitted means published-only. */
export async function fetchLooksPage(
  options?: {
    creatorId?: string;
    sort?: 'foryou' | 'following' | 'recent';
    status?: 'draft' | 'published' | 'archived';
    saved?: boolean;
    cursor?: string;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<LookPage> {
  const usp = new URLSearchParams();
  if (options?.creatorId) usp.set('creatorId', options.creatorId);
  if (options?.sort) usp.set('sort', options.sort);
  if (options?.status) usp.set('status', options.status);
  if (options?.saved) usp.set('saved', 'true');
  if (options?.cursor) usp.set('cursor', options.cursor);
  if (options?.limit) usp.set('limit', String(options.limit));
  const qs = usp.toString() ? `?${usp.toString()}` : '';
  const payload = await fetchJson<LookListResponse & { items?: Array<Record<string, unknown>> }>(
    `/looks${qs}`,
    undefined,
    { signal },
  );
  const rows = (payload.items ?? payload.looks ?? []) as unknown as Array<Record<string, unknown>>;
  return {
    items: rows.map(mapLookRow),
    nextCursor: typeof payload.nextCursor === 'string' ? payload.nextCursor : null,
  };
}

export async function fetchLooks(
  options?: {
    creatorId?: string;
    sort?: 'foryou' | 'following' | 'recent';
    status?: 'draft' | 'published' | 'archived';
    saved?: boolean;
    cursor?: string;
    limit?: number;
  },
  signal?: AbortSignal,
): Promise<LookWithCounts[]> {
  return (await fetchLooksPage(options, signal)).items;
}

export async function fetchLook(id: string, signal?: AbortSignal): Promise<LookWithCounts | null> {
  const payload = await fetchJson<{ ok: boolean; look?: Record<string, unknown> }>(
    `/looks/${encodeURIComponent(id)}`,
    undefined,
    { signal },
  );
  return payload.ok && payload.look ? mapLookRow(payload.look) : null;
}

export async function setLookLiked(lookId: string, liked: boolean): Promise<void> {
  await fetchJson(`/looks/${encodeURIComponent(lookId)}/like`, {
    method: liked ? 'POST' : 'DELETE',
  });
}

/** POST/DELETE /looks/:id/save — the look-scoped save edge. Saving a look
 *  must never post to /users/me/saved (that list is listings). */
export async function setLookSaved(lookId: string, saved: boolean): Promise<void> {
  await fetchJson(`/looks/${encodeURIComponent(lookId)}/save`, {
    method: saved ? 'POST' : 'DELETE',
  });
}

// ── Look comments (looksApi.ts comment block) ─────────────────────────

export interface LookComment {
  id: string;
  lookId: string;
  authorId: string;
  parentId: string | null;
  author: {
    id: string;
    username: string | null;
    avatar: string | null;
    verified: boolean;
  };
  /** Empty for tombstones — deleted comments keep their thread, not their body. */
  body: string;
  deleted: boolean;
  likeCount: number;
  likedByViewer: boolean;
  replyCount: number;
  createdAt: string;
}

interface LookCommentRow {
  id: string;
  look_id?: string;
  lookId?: string;
  author_id?: string;
  authorId?: string;
  parent_id?: string | null;
  parentId?: string | null;
  author?: { id?: string; username?: string | null; avatar?: string | null; verified?: boolean };
  body?: string;
  deleted?: boolean;
  deleted_at?: string | null;
  like_count?: string | number;
  likeCount?: number;
  liked_by_viewer?: boolean;
  likedByViewer?: boolean;
  reply_count?: string | number;
  replyCount?: number;
  created_at?: string;
  createdAt?: string;
}

function mapLookComment(row: LookCommentRow): LookComment {
  const authorId = String(row.authorId ?? row.author_id ?? row.author?.id ?? '');
  return {
    id: String(row.id),
    lookId: String(row.lookId ?? row.look_id ?? ''),
    authorId,
    parentId: (row.parentId ?? row.parent_id ?? null) as string | null,
    author: {
      id: authorId,
      username: row.author?.username ?? null,
      avatar: row.author?.avatar ?? null,
      verified: row.author?.verified === true,
    },
    body: typeof row.body === 'string' ? row.body : '',
    deleted: row.deleted === true || row.deleted_at != null,
    likeCount: Number(row.likeCount ?? row.like_count ?? 0),
    likedByViewer: row.likedByViewer ?? row.liked_by_viewer ?? false,
    replyCount: Number(row.replyCount ?? row.reply_count ?? 0),
    createdAt: String(row.createdAt ?? row.created_at ?? ''),
  };
}

export async function fetchLookComments(
  lookId: string,
  signal?: AbortSignal,
): Promise<LookComment[]> {
  const res = await fetchJson<{ items?: LookCommentRow[] }>(
    `/looks/${encodeURIComponent(lookId)}/comments`,
    undefined,
    { signal },
  );
  return (res.items ?? []).map(mapLookComment);
}

export async function createLookComment(
  lookId: string,
  body: string,
  parentId?: string,
): Promise<LookComment> {
  const res = await fetchJson<{ ok: boolean; comment: LookCommentRow }>(
    `/looks/${encodeURIComponent(lookId)}/comments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id:
          typeof crypto !== 'undefined' && crypto.randomUUID
            ? `lc_${crypto.randomUUID()}`
            : `lc_${Date.now().toString(36)}`,
        body,
        parentId,
      }),
    },
  );
  return mapLookComment(res.comment);
}

export async function deleteLookComment(lookId: string, commentId: string): Promise<void> {
  await fetchJson(
    `/looks/${encodeURIComponent(lookId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' },
  );
}

export async function setLookCommentLiked(
  lookId: string,
  commentId: string,
  liked: boolean,
): Promise<{ likeCount: number; likedByViewer: boolean }> {
  return fetchJson<{ likeCount: number; likedByViewer: boolean }>(
    `/looks/${encodeURIComponent(lookId)}/comments/${encodeURIComponent(commentId)}/like`,
    { method: liked ? 'POST' : 'DELETE' },
  );
}

// ── Posters ───────────────────────────────────────────────────────────────────

function mapPosterRow(row: Record<string, unknown>): Poster {
  return {
    id: String(row.id),
    authorId: String(row.authorId ?? row.author_id ?? ''),
    coverUri: String(row.coverUri ?? row.coverImageUrl ?? ''),
    aspectRatio: typeof row.aspectRatio === 'number' ? row.aspectRatio : null,
    coverWidth: numOrNull(row.coverWidth, row.cover_width, row.mediaWidth, row.media_width),
    coverHeight: numOrNull(row.coverHeight, row.cover_height, row.mediaHeight, row.media_height),
    caption: typeof row.caption === 'string' ? row.caption : null,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : undefined,
  };
}

export async function fetchPosters(signal?: AbortSignal): Promise<Poster[]> {
  const payload = await fetchJson<{ items?: Array<Record<string, unknown>>; posters?: Array<Record<string, unknown>> }>(
    '/posters',
    undefined,
    { signal },
  );
  return (payload.items ?? payload.posters ?? []).map(mapPosterRow);
}

// ── Poster highlights (postersApi.ts highlight block) ─────────────────
// Public per-member story collections — the profile rail reads these.

export interface ApiPosterHighlight {
  id: string;
  title: string;
  /** Resolved cover image (coverFrameId's poster preview, else first frame). */
  coverUri: string;
  frames: {
    frameId: string;
    /** Still-image URL — the JPEG preview for video frames. */
    mediaUrl: string;
    /** Playable source for video frames (raw media_url — may be m3u8). */
    playbackUrl?: string;
    mediaType?: string;
    downloadUrl?: string | null;
    backgroundColor?: string | null;
    caption?: string;
  }[];
}

function mapPosterHighlightRow(row: Record<string, unknown>): ApiPosterHighlight {
  const frames = Array.isArray(row.frames)
    ? (row.frames as Array<Record<string, unknown>>).map((f) => ({
        frameId: String(f.frameId ?? f.frame_id ?? f.id ?? ''),
        // Still-image contexts (archive tile, viewer stage) need the JPEG
        // preview — a video frame's mediaUrl is an m3u8 playlist.
        mediaUrl: String(f.previewUrl ?? f.preview_url ?? f.mediaUrl ?? f.media_url ?? ''),
        playbackUrl:
          typeof f.mediaUrl === 'string' && f.mediaUrl
            ? f.mediaUrl
            : typeof f.media_url === 'string'
              ? f.media_url
              : undefined,
        mediaType: typeof f.mediaType === 'string' ? f.mediaType : typeof f.media_type === 'string' ? f.media_type : undefined,
        downloadUrl:
          typeof f.downloadUrl === 'string' && f.downloadUrl
            ? f.downloadUrl
            : typeof f.download_url === 'string' && f.download_url
              ? f.download_url
              : null,
        backgroundColor:
          typeof f.backgroundColor === 'string' ? f.backgroundColor : typeof f.background_color === 'string' ? f.background_color : null,
        caption: typeof f.caption === 'string' && f.caption ? f.caption : undefined,
      }))
    : [];
  const cover =
    (typeof row.coverUrl === 'string' && row.coverUrl) ||
    (typeof row.coverUri === 'string' && row.coverUri) ||
    frames[0]?.mediaUrl ||
    '';
  return { id: String(row.id), title: String(row.title ?? ''), coverUri: cover, frames };
}

export async function fetchPosterHighlights(
  userId: string,
  signal?: AbortSignal,
): Promise<ApiPosterHighlight[]> {
  const res = await fetchJson<{ items?: Array<Record<string, unknown>> }>(
    `/users/${encodeURIComponent(userId)}/poster-highlights`,
    undefined,
    { signal },
  );
  return (res.items ?? []).map(mapPosterHighlightRow);
}

/** GET /poster-highlights/:id — public single-highlight read so a deep
 *  link resolves without knowing the owner. Returns null on 404 (gone)
 *  so callers can separate absence from transport failure. */
export async function fetchPosterHighlightById(
  highlightId: string,
  signal?: AbortSignal,
): Promise<(ApiPosterHighlight & { creatorId: string }) | null> {
  try {
    const row = await fetchJson<Record<string, unknown>>(
      `/poster-highlights/${encodeURIComponent(highlightId)}`,
      undefined,
      { signal },
    );
    return {
      ...mapPosterHighlightRow(row),
      creatorId: String(row.creatorId ?? row.creator_id ?? ''),
    };
  } catch {
    return null;
  }
}

// ── Moodboards ────────────────────────────────────────────────────────────────

function mapMoodboardRow(row: Record<string, unknown>): Moodboard {
  const items = Array.isArray(row.items) ? (row.items as Array<Record<string, unknown>>) : [];
  return {
    id: String(row.id),
    ownerId: String(row.ownerId ?? row.owner_id ?? row.creatorId ?? row.creator_id ?? ''),
    title: String(row.title ?? ''),
    description: typeof row.description === 'string' ? row.description : null,
    coverUri: String(row.coverUri ?? row.coverImage ?? row.coverImageUrl ?? ''),
    curator: typeof row.curator === 'string' ? row.curator : null,
    curatorAvatar: typeof row.curatorAvatar === 'string' ? row.curatorAvatar : null,
    isPublic: typeof row.isPublic === 'boolean' ? row.isPublic : undefined,
    /** Real item thumbnails — rails collage these rather than a single cover. */
    thumbs: items
      .map((i) => String(i.imageUri ?? i.image_uri ?? ''))
      .filter(Boolean)
      .slice(0, 4),
    aspectRatio: typeof row.aspectRatio === 'number' ? row.aspectRatio : null,
    coverWidth: numOrNull(row.coverWidth, row.cover_width, row.mediaWidth, row.media_width),
    coverHeight: numOrNull(row.coverHeight, row.cover_height, row.mediaHeight, row.media_height),
    itemCount:
      typeof row.itemCount === 'number' ? row.itemCount : items.length || null,
    createdAt: typeof row.createdAt === 'string' ? row.createdAt : undefined,
    updatedAt: typeof row.updatedAt === 'string' ? row.updatedAt : undefined,
  };
}

/** Offset params both list endpoints accept. The route fetches limit+1
 *  and slices, so the response's `hasMore`/`nextOffset` are truthful
 *  without a COUNT — `nextOffset` is the next page's `offset`. */
export interface MoodboardListParams {
  limit?: number;
  offset?: number;
  /** Search the complete library before pagination. */
  q?: string;
  /** Public profile scope — the backend still applies public visibility. */
  creatorId?: string;
}

export interface MoodboardsPage {
  items: Moodboard[];
  hasMore: boolean;
  nextOffset: number | null;
}

interface MoodboardListPayload {
  items?: Array<Record<string, unknown>>;
  moodboards?: Array<Record<string, unknown>>;
  hasMore?: boolean;
  nextOffset?: number | null;
}

async function fetchMoodboardList(
  path: string,
  params?: MoodboardListParams,
  signal?: AbortSignal,
): Promise<MoodboardsPage> {
  const usp = new URLSearchParams();
  const q = params?.q?.trim().toLowerCase();
  if (q) usp.set('q', q);
  if (params?.limit != null) usp.set('limit', String(params.limit));
  if (params?.offset != null && params.offset > 0) {
    usp.set('offset', String(params.offset));
  }
  if (params?.creatorId) usp.set('creatorId', params.creatorId);
  const qs = usp.toString() ? `?${usp.toString()}` : '';
  const payload = await fetchJson<MoodboardListPayload>(
    `${path}${qs}`,
    undefined,
    { signal },
  );
  const items = (payload.items ?? payload.moodboards ?? []).map(mapMoodboardRow);
  // A serve that predates the pagination fields falls back to the same
  // rule the listings offset path applies: a full page implies another.
  const hasMore =
    payload.hasMore ??
    (params?.limit != null && items.length >= params.limit);
  const nextOffset =
    typeof payload.nextOffset === 'number'
      ? payload.nextOffset
      : hasMore
        ? (params?.offset ?? 0) + items.length
        : null;
  return { items, hasMore, nextOffset };
}

/** GET /moodboards — public discovery boards (visibility='public'). */
export function fetchMoodboards(
  params?: MoodboardListParams,
  signal?: AbortSignal,
): Promise<MoodboardsPage> {
  return fetchMoodboardList('/moodboards', params, signal);
}

/** GET /me/moodboards — the caller's own boards (owned + collaborated). */
export function fetchMyMoodboards(
  params?: MoodboardListParams,
  signal?: AbortSignal,
): Promise<MoodboardsPage> {
  return fetchMoodboardList('/me/moodboards', params, signal);
}

/** GET /moodboards/:id/related — public boards sharing real listing
 *  overlap or the same curator, ranked server-side. Same page contract
 *  as the list endpoints. */
export function fetchRelatedMoodboards(
  moodboardId: string,
  params?: MoodboardListParams,
  signal?: AbortSignal,
): Promise<MoodboardsPage> {
  return fetchMoodboardList(
    `/moodboards/${encodeURIComponent(moodboardId)}/related`,
    params,
    signal,
  );
}

// ── Moodboard detail (GET /moodboards/:id) ────────────────────────────────────

export interface MoodboardItemApi {
  id: string;
  listingId: string;
  sourceType: string;
  sourceLookId?: string | null;
  mediaType: string;
  imageUri: string;
  videoUri: string;
  mediaAssetId?: string | null;
  title: string | null;
  caption: string;
  price: number;
  aspectRatio: number;
  /** Saved canvas placement (x/y normalised 0–1, item centre). Optional
   *  only for defensive mapping — the backend always emits it; items
   *  without a saved position scatter deterministically client-side. */
  position?: { x: number; y: number; scale: number; rotation: number };
  revision?: number;
  addedAt: string;
}

export interface MoodboardDetailApi {
  revision: number;
  id: string;
  title: string;
  description: string | null;
  curator: string | null;
  curatorAvatar: string;
  creatorId: string;
  viewerRole: string | null;
  items: MoodboardItemApi[];
  coverImage: string | null;
  isPublic: boolean;
  theme: string | null;
  createdAt: string;
  updatedAt: string;
}

export async function fetchMoodboard(
  id: string,
  signal?: AbortSignal,
): Promise<MoodboardDetailApi | null> {
  try {
    try {
      await resumeMoodboardOperation(id);
    } catch (resumeError) {
      // A now read-only collaborator must still be able to open the board.
      // Keep the immutable local attempt so the owner/editor can reconcile it
      // if access is restored, but do not let a 403 block the subsequent GET.
      if (!(resumeError instanceof ApiRequestError && resumeError.status === 403)) throw resumeError;
    }
    const board = await fetchJson<MoodboardDetailApi>(
      `/moodboards/${encodeURIComponent(id)}`,
      undefined,
      { signal },
    );
    rememberMoodboardRevision(id,board.revision);
    return board;
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 404) return null;
    throw e;
  }
}

// ── Moodboard writes (owner/editor) ──────────────────────────────────────────
// The detail surface's edits — rename, membership, canvas placement — have
// real endpoints; the overlay store is the optimistic mirror that reverts
// on failure (lib/hooks/moodboard-queries.ts), never the persistence layer
// in live mode.

/** PATCH /moodboards/:moodboardId — rename (and other meta fields). */
export async function updateMoodboardMeta(
  moodboardId: string,
  patch: {
    title?: string;
    description?: string;
    theme?: string;
    visibility?: 'public' | 'private';
  },
): Promise<void> {
  if (!Object.keys(patch).length) return;
  await executeMoodboardOperation(moodboardId,'board.update',patch as Record<string,unknown>);
}

/** The item-add input, discriminated by source. The server DERIVES the
 *  row's sourceType/sourceLookId from which id the payload carries —
 *  `lookId` files a look (anyone's visible look: the route re-runs the
 *  look family's one visibility policy and answers 422 LOOK_SOURCE_INVALID
 *  for unpublished or invisible sources), `listingId` files a listing.
 *  Mirrors the native moodboardApi addItemToMoodboard's variants. */
export type MoodboardAddItemInput =
  | { source: 'listing'; listingId: string }
  | { source: 'look'; lookId: string };

/** POST /moodboards/:moodboardId/items — file a source onto the board. */
export async function addMoodboardItem(
  moodboardId: string,
  input: MoodboardAddItemInput,
): Promise<void> {
  await executeMoodboardOperation(
    moodboardId,
    'item.add',
    input.source === 'look' ? { lookId: input.lookId } : { listingId: input.listingId },
  );
}

/** DELETE /moodboards/:moodboardId/items/:itemId — itemId is the board-item
 *  row id from GET /moodboards/:id (not the listing id). */
export async function removeMoodboardItem(
  moodboardId: string,
  itemId: string,
): Promise<void> {
  await executeMoodboardOperation(moodboardId,'item.remove',{},itemId);
}

/** Restore the existing soft-deleted row, retaining its source and placement. */
export function restoreMoodboardItem(
  moodboardId: string,
  itemId: string,
): Promise<MoodboardItemApi> {
  return fetchJson<MoodboardItemApi>(
    `/moodboards/${encodeURIComponent(moodboardId)}/items/${encodeURIComponent(itemId)}/restore`,
    { method: 'POST' },
    { maxRetries: 0 },
  );
}

/** PATCH /moodboards/:moodboardId/items/:itemId — canvas placement
 *  (positionX/positionY in 0..1, rotation, scale). */
export async function setMoodboardItemPosition(
  moodboardId: string,
  itemId: string,
  position: { positionX: number; positionY: number; rotation?: number; scale?: number },
): Promise<void> {
  await executeMoodboardOperation(moodboardId,'item.transform',position,itemId);
}

/** PATCH /moodboards/:moodboardId/items/:itemId/reorder — canvas layer
 *  move. `itemId` is the board-item row id from GET /moodboards/:id. */
export async function reorderMoodboardItem(
  moodboardId: string,
  itemId: string,
  direction: 'front' | 'back',
): Promise<void> {
  await executeMoodboardOperation(moodboardId,'item.reorder',{direction},itemId);
}

// ── Poster stories (poster detail) ───────────────────────────────────────────

// ── Poster stickers (interactive frame layers) ─────────────────────────
// Mirrors postersApi.ts PosterSticker — the create schema today writes
// text/mention/listing/look/style_vote rows, while poll/quiz/question
// exist in the wire vocabulary (the mobile viewer renders all four
// interactive types) so the read contract keeps the full union.

export type PosterStickerType =
  | 'text'
  | 'mention'
  | 'listing'
  | 'look'
  | 'style_vote'
  | 'poll'
  | 'quiz'
  | 'question'
  | 'countdown'
  | 'emojiSlider';

export interface PosterStickerPayloadApi {
  text?: string;
  textStyle?: string;
  textColor?: string;
  backgroundColor?: string;
  alignment?: 'left' | 'center' | 'right';
  userId?: string;
  username?: string;
  listingId?: string;
  snapshotTitle?: string;
  snapshotImageUrl?: string;
  snapshotPriceGbp?: number;
  lookId?: string;
  snapshotCaption?: string;
  question?: string;
  options?: Array<{ id: string; label: string }>;
  correctOptionId?: string;
  targetDate?: string;
  endLabel?: string;
  emoji?: string;
}

export interface PosterStickerApi {
  id: string;
  type: PosterStickerType;
  /** Normalized frame coordinates (0–1). */
  x: number;
  y: number;
  scale?: number;
  rotation?: number;
  payload: PosterStickerPayloadApi;
  sortOrder?: number;
}

export type PosterReactionType =
  | 'love'
  | 'fire'
  | 'style'
  | 'want'
  | 'wow'
  | 'laugh';

/** Wire shape of GET /poster-stories/:storyId (enriched server projection). */
export interface PosterStoryApi {
  id: string;
  creatorId: string;
  creator: { id: string; username: string | null; avatar: string | null };
  audience: string;
  allowReplies: boolean;
  allowReactions: boolean;
  status: string;
  expiresAt: string;
  createdAt: string;
  contentType: string;
  moodboardId: string | null;
  /** The authored WYSIWYG composition document (CreatorDocument JSON)
   *  the publish pipeline stored on the story — when it validates, the
   *  viewer renders authored pages instead of raw frame media, matching
   *  native PosterViewerScreen. Unknown so the wire stays honest; the
   *  viewer validates through safeValidateDocument before use. */
  compositionDocument?: unknown;
  frames: Array<{
    id: string;
    mediaUrl: string;
    /** Server-issued identity of the published frame media, used for provenance lookup. */
    mediaAssetId?: string | null;
    posterUrl?: string | null;
    /** Progressive MP4 for save/share — mediaUrl may be an m3u8 playlist
     *  for processed video, which downloads as playlist text. */
    downloadUrl?: string | null;
    caption?: string | null;
    mediaType: string;
    sortOrder: number;
    /** Authored per-frame display duration (1000–30000). */
    durationMs?: number;
    backgroundColor?: string | null;
    stickers?: PosterStickerApi[];
    /** Aggregate reaction counts keyed by reaction type. */
    reactions?: Record<string, number>;
    /** The viewer's own reaction on this frame, when set. */
    viewerReaction?: string | null;
    viewCount: number;
    seenByViewer: boolean;
  }>;
  seenByViewer: boolean;
  viewedFrameCount: number;
  totalFrameCount: number;
  /** Creator-only — undefined for other viewers. */
  uniqueViewerCount?: number;
}

/** GET /poster-stories — the active story feed (unseen-first, then newest,
 *  server-ordered). Same enriched item shape as the detail read. The
 *  options mirror native fetchPosterStories({active, limit, creatorId});
 *  an AbortSignal in the options slot keeps the legacy call working. */
export async function fetchPosterStories(
  options?:
    | { creatorId?: string; active?: boolean; limit?: number }
    | AbortSignal,
  signal?: AbortSignal,
): Promise<PosterStoryApi[]> {
  const opts = options instanceof AbortSignal ? undefined : options;
  const sig = options instanceof AbortSignal ? options : signal;
  const usp = new URLSearchParams();
  if (opts?.creatorId) usp.set('creatorId', opts.creatorId);
  if (opts?.active !== undefined) usp.set('active', String(opts.active));
  if (opts?.limit !== undefined) usp.set('limit', String(opts.limit));
  const qs = usp.toString();
  const payload = await fetchJson<{ items?: PosterStoryApi[] } | PosterStoryApi[]>(
    `/poster-stories${qs ? `?${qs}` : ''}`,
    undefined,
    { signal: sig },
  );
  return Array.isArray(payload) ? payload : (payload.items ?? []);
}

export async function fetchPosterStory(
  storyId: string,
  signal?: AbortSignal,
): Promise<PosterStoryApi | null> {
  try {
    return await fetchJson<PosterStoryApi>(
      `/poster-stories/${encodeURIComponent(storyId)}`,
      undefined,
      { signal },
    );
  } catch (e) {
    if (e instanceof ApiRequestError && e.status === 404) return null;
    throw e;
  }
}

// ── Poster story writes + owner surfaces ─────────────────────────────────
// Mirrors the remaining postersApi.ts block — views, replies, archive,
// activity. All caller-gated on DATA_MODE === 'live' and a session; the
// routes resolve the actor from auth and 401 for guests.

/** POST /poster-frames/:frameId/view — record a frame view (drives
 *  seen-state and the creator's viewer list). Fire-and-forget from the
 *  viewer; the backend dedupes on (frame_id, viewer_id) and ignores
 *  creator self-views. */
export async function recordPosterFrameView(frameId: string): Promise<void> {
  await fetchJson(`/poster-frames/${encodeURIComponent(frameId)}/view`, {
    method: 'POST',
  });
}

/** POST /poster-frames/:frameId/replies — private reply on a frame; lands
 *  on the creator's story activity surface. `id` is client-generated so a
 *  retried submit can't double-post. */
export async function createPosterReply(
  frameId: string,
  input: { id: string; body: string },
): Promise<{ replyId: string }> {
  const res = await fetchJson<{ ok?: boolean; replyId?: string }>(
    `/poster-frames/${encodeURIComponent(frameId)}/replies`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return { replyId: String(res.replyId ?? input.id) };
}

// ── Poster frame reactions (postersApi.ts reaction block) ────────────
// POST/DELETE /poster-frames/:frameId/reaction — one reaction per viewer;
// the set call returns fresh aggregates so the tray stays honest.

export async function setPosterFrameReaction(
  frameId: string,
  reaction: PosterReactionType,
): Promise<{ reactionCounts: Record<string, number>; viewerReaction: string }> {
  const res = await fetchJson<{
    ok?: boolean;
    reactionCounts?: Record<string, number>;
    viewerReaction?: string;
  }>(`/poster-frames/${encodeURIComponent(frameId)}/reaction`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reaction }),
  });
  return {
    reactionCounts: res.reactionCounts ?? {},
    viewerReaction: res.viewerReaction ?? reaction,
  };
}

export async function removePosterFrameReaction(frameId: string): Promise<void> {
  await fetchJson(`/poster-frames/${encodeURIComponent(frameId)}/reaction`, {
    method: 'DELETE',
  });
}

// ── Poster sticker votes (postersApi.ts sticker vote block) ──────────
// POST /poster-stickers/:stickerId/{vote,poll-vote,quiz-vote,answer} —
// each returns the server's aggregate so option fills show real
// percentages, never client-side estimates.

export interface PosterVoteResult {
  selectedOptionId: string;
  options: Array<{
    id: string;
    label: string;
    voteCount: number;
    percentage: number;
  }>;
  totalVotes: number;
}

export interface PosterQuizVoteResult extends PosterVoteResult {
  isCorrect: boolean;
  correctOptionId: string;
}

/** POST /poster-stickers/:stickerId/vote — style vote. */
export async function votePosterStyle(
  stickerId: string,
  optionId: string,
): Promise<PosterVoteResult> {
  return fetchJson<PosterVoteResult>(
    `/poster-stickers/${encodeURIComponent(stickerId)}/vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    },
  );
}

/** POST /poster-stickers/:stickerId/poll-vote — poll vote. */
export async function votePosterPoll(
  stickerId: string,
  optionId: string,
): Promise<PosterVoteResult> {
  return fetchJson<PosterVoteResult>(
    `/poster-stickers/${encodeURIComponent(stickerId)}/poll-vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    },
  );
}

/** POST /poster-stickers/:stickerId/quiz-vote — quiz answer; the response
 *  reveals the correct option + the aggregate split. */
export async function votePosterQuiz(
  stickerId: string,
  optionId: string,
): Promise<PosterQuizVoteResult> {
  return fetchJson<PosterQuizVoteResult>(
    `/poster-stickers/${encodeURIComponent(stickerId)}/quiz-vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ optionId }),
    },
  );
}

/** POST /poster-stickers/:stickerId/answer — free-text answer to a
 *  question sticker; lands in the creator's replies. */
export async function answerPosterQuestion(
  stickerId: string,
  answer: string,
): Promise<void> {
  await fetchJson(`/poster-stickers/${encodeURIComponent(stickerId)}/answer`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ answer }),
  });
}

// ── Poster product tags (routes/posters.ts tag block) ────────────────
// poster_tags rows key on posters.id — the FRAME id in the story model,
// not the story id — so the viewer lists tags per frame and records
// clicks against the same id.

export interface PosterTagApi {
  id: string;
  listingId: string;
  label: string;
  x: number;
  y: number;
}

/** GET /posters/:posterId/tags — product tags for a frame. */
export async function fetchPosterTags(
  posterId: string,
  signal?: AbortSignal,
): Promise<PosterTagApi[]> {
  const res = await fetchJson<{
    items?: Array<Record<string, unknown>>;
    tags?: Array<Record<string, unknown>>;
  }>(`/posters/${encodeURIComponent(posterId)}/tags`, undefined, { signal });
  return (res.items ?? res.tags ?? []).map((t) => ({
    id: String(t.id ?? ''),
    listingId: String(t.listingId ?? t.listing_id ?? ''),
    label: String(t.label ?? ''),
    x: typeof t.x === 'number' ? t.x : Number(t.x ?? 0),
    y: typeof t.y === 'number' ? t.y : Number(t.y ?? 0),
  }));
}

/** POST /posters/:posterId/tags/:tagId/click — public telemetry, no auth.
 *  Fire-and-forget from the viewer; failure is invisible to the member. */
export async function recordPosterTagClick(
  posterId: string,
  tagId: string,
): Promise<void> {
  await fetchJson(
    `/posters/${encodeURIComponent(posterId)}/tags/${encodeURIComponent(tagId)}/click`,
    { method: 'POST' },
  );
}

// ── UGC report (routes/ugcReports.ts) ────────────────────────────────
// One polymorphic endpoint covers content surfaces with no dedicated
// report route. For poster stories the resolvable subject is the frame
// (subjectType 'poster' queries the posters table), so callers pass the
// active frame id — the story id never resolves a posters row.

export async function reportUgcContent(
  subjectType: 'poster' | 'look' | 'look_comment' | 'moodboard_comment' | 'listing_qa',
  subjectId: string,
  input: { reason: string; details?: string; idempotencyKey?: string },
): Promise<{ reportId: string; duplicated: boolean }> {
  const res = await fetchJson<{ ok?: boolean; reportId?: string; duplicated?: boolean }>(
    '/ugc/reports',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subjectType,
        subjectId,
        reason: input.reason,
        ...(input.details ? { details: input.details } : {}),
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      }),
    },
  );
  return { reportId: String(res.reportId ?? ''), duplicated: res.duplicated === true };
}

/** POST /poster-stories/:storyId/archive — owner moves a live story into
 *  the archive (or admin). */
export async function archivePosterStory(storyId: string): Promise<void> {
  await fetchJson(`/poster-stories/${encodeURIComponent(storyId)}/archive`, {
    method: 'POST',
  });
}

/** DELETE /poster-stories/:storyId — owner (or admin) permanent delete. */
export async function deletePosterStory(storyId: string): Promise<void> {
  await fetchJson(`/poster-stories/${encodeURIComponent(storyId)}`, {
    method: 'DELETE',
  });
}

/** GET /poster-stories/archive — the caller's own story history, newest
 *  first. `includeActive` mirrors the archive surface's "all" scope:
 *  active stories alongside expired/archived ones (the default archive
 *  read is expired/archived only). */
export async function fetchPosterStoryArchive(
  options?: { includeActive?: boolean },
  signal?: AbortSignal,
): Promise<PosterStoryApi[]> {
  const usp = new URLSearchParams();
  if (options?.includeActive !== undefined) {
    usp.set('includeActive', String(options.includeActive));
  }
  const qs = usp.toString();
  const payload = await fetchJson<{ items?: PosterStoryApi[] }>(
    `/poster-stories/archive${qs ? `?${qs}` : ''}`,
    undefined,
    { signal },
  );
  return payload.items ?? [];
}

// ── Poster story activity (owner insights) ──────────────────────────────
// GET /poster-stories/:storyId/activity — creator-only; the wire rows map
// 1:1 onto the fixture PosterStoryActivity contract.

export interface PosterStoryActivityApi {
  storyId: string;
  viewers: Array<{
    userId: string;
    username: string | null;
    avatar: string | null;
    viewedFrameCount: number;
    latestViewedAt: string;
  }>;
  reactions: Array<{
    userId: string;
    username: string | null;
    avatar: string | null;
    frameId: string;
    reaction: string;
    createdAt: string;
  }>;
  replies: Array<{
    id: string;
    authorId: string;
    authorUsername: string | null;
    authorAvatar: string | null;
    frameId: string;
    body: string;
    createdAt: string;
  }>;
  styleVotes: Array<{
    stickerId: string;
    userId: string;
    username: string | null;
    optionId: string;
    createdAt: string;
  }>;
}

export async function fetchPosterStoryActivity(
  storyId: string,
  signal?: AbortSignal,
): Promise<PosterStoryActivityApi> {
  return fetchJson<PosterStoryActivityApi>(
    `/poster-stories/${encodeURIComponent(storyId)}/activity`,
    undefined,
    { signal },
  );
}

/** Style-vote sticker definition recovered from an enriched story's
 *  frames — the activity endpoint returns raw vote rows (stickerId +
 *  optionId), so the votes breakdown resolves labels from the stickers
 *  embedded on the story itself. */
export interface PosterStyleStickerApi {
  id: string;
  label: string;
  options: { id: string; label: string }[];
}

export function posterStoryStyleStickers(
  story: PosterStoryApi,
): PosterStyleStickerApi[] {
  const out: PosterStyleStickerApi[] = [];
  for (const frame of story.frames) {
    const stickers =
      (frame as { stickers?: Array<Record<string, unknown>> }).stickers ?? [];
    for (const s of stickers) {
      if (s.type !== 'style_vote') continue;
      const payload = (s.payload ?? {}) as Record<string, unknown>;
      const options = Array.isArray(payload.options)
        ? (payload.options as Array<Record<string, unknown>>)
            .map((o) => ({
              id: String(o.id ?? ''),
              label: String(o.label ?? ''),
            }))
            .filter((o) => o.id.length > 0)
        : [];
      out.push({
        id: String(s.id ?? ''),
        label:
          typeof payload.question === 'string' && payload.question
            ? payload.question
            : 'Style vote',
        options,
      });
    }
  }
  return out;
}

/** Archive-shaped projection of a wire story — the shared shape the
 *  archive grid, the viewer's owner tier and the activity surface consume.
 *  An expired story still carrying status 'active' reads as archived,
 *  matching the archive endpoint's own membership rule. */
export function mapPosterStoryToArchive(
  story: PosterStoryApi,
): PosterArchiveStory {
  const live =
    story.status === 'active' &&
    new Date(story.expiresAt).getTime() > Date.now();
  return {
    id: story.id,
    creatorId: story.creatorId,
    status: live ? 'active' : 'archived',
    frames: story.frames.map((f) => ({
      id: f.id,
      mediaAssetId: f.mediaAssetId,
      mediaUrl: f.posterUrl || f.mediaUrl,
      caption: f.caption ?? undefined,
      mediaType: f.mediaType,
      playbackUrl: f.mediaUrl,
      downloadUrl: f.downloadUrl ?? null,
      durationMs: f.durationMs,
      backgroundColor: f.backgroundColor ?? null,
      stickers: f.stickers,
      viewerReaction: f.viewerReaction ?? null,
    })),
    createdAt: story.createdAt,
    expiresAt: story.expiresAt,
    viewCount: story.uniqueViewerCount ?? 0,
    compositionDocument: story.compositionDocument,
  };
}

/** POST /poster-highlights — create a highlight from owned story frames.
 *  `id` is client-generated (backend schema requires it). */
export async function createPosterHighlight(input: {
  id: string;
  title: string;
  coverFrameId?: string;
  frameIds: string[];
}): Promise<{ highlightId: string }> {
  const res = await fetchJson<{ ok?: boolean; highlightId?: string }>(
    '/poster-highlights',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return { highlightId: String(res.highlightId ?? input.id) };
}

/** POST /moodboards — visibility is a contract field (public | private). */
export async function createMoodboard(input: {
  title: string;
  visibility: 'public' | 'private';
  /** Canvas theme id — backend schema accepts it at create; defaults
   *  server-side to 'theme-linen' when omitted. */
  theme?: string;
  creationKey?: string;
}): Promise<{ id: string }> {
  const res = await fetchJson<{ ok?: boolean; moodboard?: { id?: string }; id?: string }>(
    '/moodboards',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: input.title,
        visibility: input.visibility,
        ...(input.theme ? { theme: input.theme } : {}),
        ...(input.creationKey ? { creationKey: input.creationKey } : {}),
      }),
    },
  );
  return { id: String(res.moodboard?.id ?? res.id ?? '') };
}

/** PATCH /moodboards/:id — title, visibility and theme are writable post-create. */
export async function updateMoodboard(
  moodboardId: string,
  patch: { title?: string; visibility?: 'public' | 'private'; theme?: string },
): Promise<void> {
  await updateMoodboardMeta(moodboardId,patch);
}

// ── Moodboard comments (backend /moodboards/:id/comments CRUD) ───────────
// Comments anchor to a canvas item (itemId) or the board itself. Resolve
// and delete require owner/editor capability server-side; the sheet's
// affordances gate the same way client-side.

export interface BoardComment {
  id: string;
  boardId: string;
  authorId: string;
  authorName: string;
  authorAvatar: string;
  itemId: string | null;
  body: string;
  resolved: boolean;
  createdAt: string;
}

interface BoardCommentRow {
  id: string | number;
  boardId?: string;
  authorId?: string;
  authorName?: string | null;
  authorAvatar?: string | null;
  itemId?: string | null;
  body?: string;
  resolved?: boolean;
  createdAt?: string;
}

function mapBoardComment(row: BoardCommentRow, boardId: string): BoardComment {
  return {
    id: String(row.id),
    boardId: row.boardId ?? boardId,
    authorId: String(row.authorId ?? ''),
    authorName: row.authorName ?? '',
    authorAvatar: row.authorAvatar ?? '',
    itemId: row.itemId ?? null,
    body: row.body ?? '',
    resolved: row.resolved === true,
    createdAt: String(row.createdAt ?? ''),
  };
}

export async function fetchBoardComments(
  moodboardId: string,
  signal?: AbortSignal,
): Promise<BoardComment[]> {
  const res = await fetchJson<{ items?: BoardCommentRow[] }>(
    `/moodboards/${encodeURIComponent(moodboardId)}/comments`,
    undefined,
    { signal },
  );
  return (res.items ?? []).map((row) => mapBoardComment(row, moodboardId));
}

export async function createBoardComment(
  moodboardId: string,
  input: { body: string; itemId?: string | null },
): Promise<BoardComment | null> {
  const res = await fetchJson<BoardCommentRow | { ok?: boolean; comment?: BoardCommentRow }>(
    `/moodboards/${encodeURIComponent(moodboardId)}/comments`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: input.body, ...(input.itemId ? { itemId: input.itemId } : {}) }),
    },
    { maxRetries: 0 },
  );
  const row = 'comment' in res && res.comment ? res.comment : (res as BoardCommentRow);
  return row?.id ? mapBoardComment(row, moodboardId) : null;
}

export async function setBoardCommentResolved(
  moodboardId: string,
  commentId: string,
  resolved: boolean,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/comments/${encodeURIComponent(commentId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ resolved }),
    },
  );
}

export async function deleteBoardComment(
  moodboardId: string,
  commentId: string,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' },
  );
}

// ── Moodboard collaborators (members + invites) ─────────────────────────
// Roles mirror the mobile contract: owner / editor / commenter / viewer.
// Role changes and removals are owner capabilities server-side; invites
// return their link token exactly once (only a hash is stored).

export type BoardRole = 'owner' | 'editor' | 'commenter' | 'viewer';

export interface BoardMember {
  userId: string;
  displayName: string | null;
  avatar: string | null;
  role: BoardRole;
  state: string;
  joinedAt: string;
}

export interface BoardInvite {
  id: string;
  role: BoardRole;
  state: string;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedBy: string | null;
  revokedAt: string | null;
  recipientUserId: string | null;
}

export async function fetchBoardMembers(
  moodboardId: string,
  signal?: AbortSignal,
): Promise<BoardMember[]> {
  const res = await fetchJson<{
    items?: Array<{
      userId: string;
      displayName: string | null;
      avatar: string | null;
      role: string;
      state: string;
      joinedAt: string;
    }>;
  }>(`/moodboards/${encodeURIComponent(moodboardId)}/members`, undefined, { signal });
  return (res.items ?? []).map((m) => ({
    userId: m.userId,
    displayName: m.displayName ?? null,
    avatar: m.avatar ?? null,
    role: (m.role as BoardRole) ?? 'viewer',
    state: m.state,
    joinedAt: m.joinedAt,
  }));
}

export async function setBoardMemberRole(
  moodboardId: string,
  userId: string,
  role: Exclude<BoardRole, 'owner'>,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/members/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    },
  );
}

export async function removeBoardMember(
  moodboardId: string,
  userId: string,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchBoardInvites(
  moodboardId: string,
  signal?: AbortSignal,
): Promise<BoardInvite[]> {
  const res = await fetchJson<{ items?: BoardInvite[] }>(
    `/moodboards/${encodeURIComponent(moodboardId)}/invites`,
    undefined,
    { signal },
  );
  return res.items ?? [];
}

/** POST /moodboards/:id/invites — the plaintext token comes back once;
 *  the backend stores only its hash, so the link is unrecoverable later. */
export async function createBoardInvite(
  moodboardId: string,
  role: Exclude<BoardRole, 'owner'>,
): Promise<{ id: string; token: string } | null> {
  const res = await fetchJson<{ id?: string; token?: string }>(
    `/moodboards/${encodeURIComponent(moodboardId)}/invites`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    },
  );
  return res.id && res.token ? { id: res.id, token: res.token } : null;
}

export async function revokeBoardInvite(
  moodboardId: string,
  inviteId: string,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/invites/${encodeURIComponent(inviteId)}/revoke`,
    { method: 'POST' },
  );
}

/** POST /moodboards/invites/accept — the invite link's landing call. The
 *  plaintext token resolves to the board server-side; the caller joins as
 *  the invite's role. Errors propagate with status: 410 expired, 404
 *  invalid/already-used, 401 guests. */
export async function acceptMoodboardInvite(token: string): Promise<{ boardId: string }> {
  const res = await fetchJson<{ ok: boolean; boardId: string }>(
    '/moodboards/invites/accept',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    },
  );
  return { boardId: res.boardId };
}

// ── Moodboard versions (revision history) ────────────────────────────────
// The list wire carries metadata only (revision, label, source, pinned,
// author) — snapshot content stays server-side, so restore goes through
// the dedicated endpoint and the board refetches with restored items.

export interface BoardVersion {
  id: string;
  boardId: string;
  revision: number;
  label: string | null;
  source: string;
  isPinned: boolean;
  createdAt: string;
  createdByName: string | null;
}

export async function fetchBoardVersions(
  moodboardId: string,
  signal?: AbortSignal,
): Promise<BoardVersion[]> {
  const res = await fetchJson<{ items?: BoardVersion[] }>(
    `/moodboards/${encodeURIComponent(moodboardId)}/versions`,
    undefined,
    { signal },
  );
  return res.items ?? [];
}

/** POST /moodboards/:id/versions — the server snapshots the board's
 *  current state; the client sends only the optional label. */
export async function createBoardVersion(
  moodboardId: string,
  label?: string,
): Promise<void> {
  await fetchJson(`/moodboards/${encodeURIComponent(moodboardId)}/versions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(label ? { label } : {}),
  });
}

export async function setBoardVersionPinned(
  moodboardId: string,
  versionId: string,
  isPinned: boolean,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/versions/${encodeURIComponent(versionId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPinned }),
    },
  );
}

/** POST /moodboards/:id/versions/:versionId/restore — owner-only; history
 *  is never overwritten (the restore itself becomes a new revision). */
export async function restoreBoardVersion(
  moodboardId: string,
  versionId: string,
): Promise<void> {
  await fetchJson(
    `/moodboards/${encodeURIComponent(moodboardId)}/versions/${encodeURIComponent(versionId)}/restore`,
    { method: 'POST' },
  );
}

// ── Storefront featured items (storefrontApi.ts) ──────────────────────
// The pinned "shop window" rail on a seller's profile. The contract lives
// in services/storefront.ts — these delegate so existing rail callers keep
// their import surface.

import {
  fetchPublicStorefront,
  setFeaturedListings as setStorefrontFeaturedListings,
  type StorefrontFeaturedListing,
} from './storefront';

export type { StorefrontFeaturedListing };

/** GET /storefronts/:sellerId — published storefront; featured list may be empty. */
export async function fetchStorefrontFeatured(
  sellerId: string,
  signal?: AbortSignal,
): Promise<StorefrontFeaturedListing[]> {
  const res = await fetchPublicStorefront(sellerId, signal);
  return res.featuredListings;
}

/** PUT /storefronts/me/featured-listings — owner pin order, max 8 (backend caps). */
export async function setFeaturedListings(listingIds: string[]): Promise<void> {
  await setStorefrontFeaturedListings(listingIds);
}
