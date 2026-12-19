import crypto, { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { config } from '../config.js';
import { validateCompositionDocument } from '../lib/compositionValidation.js';
import { buildMoodboardSnapshot, insertMoodboardVersion } from '../lib/moodboardSnapshot.js';
import {
  mediaAssetPlaceholderByIdSql,
  projectMediaPlaceholder,
  type MediaPlaceholderSource,
} from '../lib/media/mediaPlaceholder.js';

type PosterStoryRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

/**
 * The story's cover — the frame that represents it wherever a single frame
 * stands in for the whole (home rail artwork, archive tile, share preview).
 *
 * Resolved from the stored composition document's `metadata.coverPageIndex`
 * — the creator's choice in the publish review, which until now propagated
 * nowhere: every consumer led with `frames[0]` regardless of the chosen
 * cover. Frame identity is the page id (the publication projection inserts
 * one `posters` row per page keyed by the page id), so the cover is matched
 * by page id first, with the stored index as the positional fallback for
 * documents whose frame rows predate that identity guarantee.
 *
 * Fail-closed: an unparseable document, a missing page, or an out-of-range
 * index all resolve to the lead frame — never a fabricated cover, never a
 * crash on a story list.
 */
export function resolveStoryCover(
  compositionDocument: unknown,
  frames: Array<{ id: string; mediaUrl: string; posterUrl: string | null }>,
): { coverFrameId: string | null; coverUrl: string | null } {
  const lead = frames[0] ?? null;
  if (!lead) return { coverFrameId: null, coverUrl: null };

  const fallback = (): { coverFrameId: string; coverUrl: string | null } => ({
    coverFrameId: lead.id,
    coverUrl: lead.posterUrl ?? (lead.mediaUrl || null),
  });

  if (!compositionDocument || typeof compositionDocument !== 'object') return fallback();
  const metadata = (compositionDocument as { metadata?: unknown }).metadata;
  if (!metadata || typeof metadata !== 'object') return fallback();
  const coverPageIndex = (metadata as { coverPageIndex?: unknown }).coverPageIndex;
  if (
    typeof coverPageIndex !== 'number'
    || !Number.isInteger(coverPageIndex)
    || coverPageIndex < 0
  ) {
    return fallback();
  }

  // Prefer identity: the page at the stored index names the frame whose id
  // is that page's id. Positional fallback covers legacy frame rows whose
  // ids do not match the document's page ids.
  const pages = (compositionDocument as { pages?: unknown }).pages;
  if (Array.isArray(pages)) {
    const page = pages[coverPageIndex];
    const pageId = page && typeof page === 'object'
      ? (page as { id?: unknown }).id
      : undefined;
    if (typeof pageId === 'string') {
      const match = frames.find((frame) => frame.id === pageId);
      if (match) {
        return {
          coverFrameId: match.id,
          coverUrl: match.posterUrl ?? (match.mediaUrl || null),
        };
      }
    }
  }
  const positional = frames[coverPageIndex];
  if (positional) {
    return {
      coverFrameId: positional.id,
      coverUrl: positional.posterUrl ?? (positional.mediaUrl || null),
    };
  }
  return fallback();
}

/**
 * Register poster stories / frames / stickers / highlights routes
 * (extracted verbatim from index.ts — registration order preserved by the
 * call site in index.ts):
 *   POST   /poster-stories/moodboard
 *   POST   /poster-stories
 *   GET    /poster-stories
 *   GET    /poster-stories/:storyId
 *   POST   /poster-frames/:frameId/view
 *   POST   /poster-frames/:frameId/reaction
 *   DELETE /poster-frames/:frameId/reaction
 *   POST   /poster-frames/:frameId/replies
 *   GET    /poster-stories/:storyId/replies
 *   POST   /poster-stickers/:stickerId/vote
 *   POST   /poster-stickers/:stickerId/poll-vote
 *   POST   /poster-stickers/:stickerId/quiz-vote
 *   POST   /poster-stickers/:stickerId/answer
 *   GET    /poster-stories/:storyId/activity
 *   GET    /poster-stories/archive
 *   POST   /poster-stories/:storyId/archive
 *   DELETE /poster-stories/:storyId
 *   DELETE /poster-frames/:frameId
 *   GET    /users/:userId/poster-highlights
 *   GET    /poster-highlights/:highlightId
 *   POST   /poster-highlights
 *   PATCH  /poster-highlights/:highlightId
 *   DELETE /poster-highlights/:highlightId
 *   POST   /poster-highlights/:highlightId/frames
 *   DELETE /poster-highlights/:highlightId/frames/:frameId
 */
export function registerPosterStoryRoutes({
  app,
  db,
  resolveAuthenticatedUserId,
}: PosterStoryRouteDependencies): void {
type PosterStoryAccessRow = {
  id: string;
  creator_id: string;
  audience: 'public' | 'private';
  status: 'active' | 'archived' | 'deleted';
  expires_at: string;
};

function canViewerAccessPosterStory(
  story: PosterStoryAccessRow,
  viewerUserId: string | null,
  options?: { includeExpiredForOwner?: boolean }
): boolean {
  if (story.status === 'deleted') return false;

  if (viewerUserId && story.creator_id === viewerUserId) {
    if (options?.includeExpiredForOwner) return true;
    return true;
  }

  if (story.status !== 'active') return false;
  if (story.audience !== 'public') return false;

  const now = Date.now();
  const expiresAtMs = new Date(story.expires_at).getTime();
  if (expiresAtMs <= now) return false;

  return true;
}

async function getAccessiblePosterStory(
  storyId: string,
  viewerUserId: string | null,
  options?: { includeExpiredForOwner?: boolean }
): Promise<PosterStoryAccessRow | null> {
  const result = await db.query<PosterStoryAccessRow>(
    `SELECT id, creator_id, audience, status, expires_at FROM poster_stories WHERE id = $1 LIMIT 1`,
    [storyId]
  );
  if (!result.rowCount) return null;
  const story = result.rows[0];
  if (!canViewerAccessPosterStory(story, viewerUserId, options)) return null;
  return story;
}

async function getAccessiblePosterFrame(
  frameId: string,
  viewerUserId: string | null
): Promise<{ frame: Record<string, unknown>; story: PosterStoryAccessRow } | null> {
  const frameResult = await db.query<{
    id: string;
    story_id: string | null;
    creator_id: string;
    media_url: string;
    caption: string;
    poster_caption: string;
    media_type: string;
    sort_order: number;
    duration_ms: number;
    background_color: string | null;
    text_overlay: string | null;
    poster_url: string | null;
    download_media_url: string | null;
  }>(
    `SELECT id, story_id, creator_id, media_url, caption, poster_caption, media_type, sort_order, duration_ms, background_color, text_overlay,
            poster_url, download_media_url
     FROM posters WHERE id = $1 LIMIT 1`,
    [frameId]
  );
  if (!frameResult.rowCount) return null;
  const frame = frameResult.rows[0];
  if (!frame.story_id) return null;

  const story = await getAccessiblePosterStory(frame.story_id, viewerUserId);
  if (!story) return null;

  return { frame: frame as unknown as Record<string, unknown>, story };
}

async function enrichPosterFrames(
  storyId: string,
  viewerUserId: string | null
) {
  const framesResult = await db.query<{
    id: string;
    media_url: string;
    caption: string;
    poster_caption: string;
    media_type: string;
    sort_order: number;
    duration_ms: number;
    background_color: string | null;
    text_overlay: string | null;
    poster_url: string | null;
    download_media_url: string | null;
    frame_media: MediaPlaceholderSource | null;
  }>(
    `SELECT id, media_url, caption, poster_caption, media_type, sort_order, duration_ms, background_color, text_overlay,
            poster_url, download_media_url,
            ${mediaAssetPlaceholderByIdSql('posters.media_asset_id')} AS frame_media
     FROM posters WHERE story_id = $1 ORDER BY sort_order ASC`,
    [storyId]
  );

  const frameIds = framesResult.rows.map((r) => r.id);

  const stickersResult = frameIds.length
    ? await db.query<{
        id: string;
        frame_id: string;
        type: string;
        x: string;
        y: string;
        scale: string;
        rotation: string;
        payload: string;
        sort_order: number;
      }>(
        `SELECT id, frame_id, type, x, y, scale, rotation, payload, sort_order
         FROM poster_stickers WHERE frame_id = ANY($1) ORDER BY sort_order ASC`,
        [frameIds]
      )
    : { rows: [] };

  const stickersByFrame = new Map<string, Array<Record<string, unknown>>>();
  for (const s of stickersResult.rows) {
    const arr = stickersByFrame.get(s.frame_id) ?? [];
    arr.push({
      id: s.id,
      type: s.type,
      x: Number(s.x),
      y: Number(s.y),
      scale: Number(s.scale),
      rotation: Number(s.rotation),
      payload: typeof s.payload === 'string' ? JSON.parse(s.payload) : s.payload,
      sortOrder: s.sort_order,
    });
    stickersByFrame.set(s.frame_id, arr);
  }

  const viewsResult = frameIds.length
    ? await db.query<{ frame_id: string; count: string }>(
        `SELECT frame_id, COUNT(*)::text AS count FROM poster_views WHERE frame_id = ANY($1) GROUP BY frame_id`,
        [frameIds]
      )
    : { rows: [] };
  const viewCountMap = new Map<string, number>();
  for (const v of viewsResult.rows) {
    viewCountMap.set(v.frame_id, Number(v.count));
  }

  const reactionsResult = frameIds.length
    ? await db.query<{ frame_id: string; reaction: string; count: string }>(
        `SELECT frame_id, reaction, COUNT(*)::text AS count FROM poster_reactions WHERE frame_id = ANY($1) GROUP BY frame_id, reaction`,
        [frameIds]
      )
    : { rows: [] };
  const reactionCountMap = new Map<string, Record<string, number>>();
  for (const r of reactionsResult.rows) {
    const m = reactionCountMap.get(r.frame_id) ?? {};
    m[r.reaction] = Number(r.count);
    reactionCountMap.set(r.frame_id, m);
  }

  const viewerReactionMap = new Map<string, string | null>();
  if (viewerUserId && frameIds.length) {
    const viewerReactions = await db.query<{ frame_id: string; reaction: string }>(
      `SELECT frame_id, reaction FROM poster_reactions WHERE frame_id = ANY($1) AND user_id = $2`,
      [frameIds, viewerUserId]
    );
    for (const r of viewerReactions.rows) {
      viewerReactionMap.set(r.frame_id, r.reaction);
    }
  }

  const viewerViewedSet = new Set<string>();
  if (viewerUserId && frameIds.length) {
    const viewerViews = await db.query<{ frame_id: string }>(
      `SELECT frame_id FROM poster_views WHERE frame_id = ANY($1) AND viewer_id = $2`,
      [frameIds, viewerUserId]
    );
    for (const v of viewerViews.rows) {
      viewerViewedSet.add(v.frame_id);
    }
  }

  return framesResult.rows.map((row) => ({
    id: row.id,
    mediaUrl: row.media_url,
    posterUrl: row.poster_url,
    downloadUrl: row.download_media_url,
    // LQIP contract for story covers — decodable blurhash / LQIP data URI /
    // authored focal point from the bound media asset; null when the frame
    // predates the asset pipeline or is a text frame.
    ...projectMediaPlaceholder(row.frame_media),
    caption: row.poster_caption || row.caption,
    mediaType: row.media_type,
    sortOrder: row.sort_order,
    durationMs: row.duration_ms,
    backgroundColor: row.background_color,
    textOverlay: row.text_overlay
      ? (typeof row.text_overlay === 'string' ? JSON.parse(row.text_overlay) : row.text_overlay)
      : null,
    stickers: stickersByFrame.get(row.id) ?? [],
    viewCount: viewCountMap.get(row.id) ?? 0,
    reactions: reactionCountMap.get(row.id) ?? {},
    viewerReaction: viewerReactionMap.get(row.id) ?? null,
    seenByViewer: viewerViewedSet.has(row.id),
  }));
}

async function enrichPosterStory(
  storyRow: PosterStoryAccessRow & { allow_replies: boolean; allow_reactions: boolean; created_at: string; creator_username: string | null; creator_avatar: string | null; composition_document: unknown | null },
  viewerUserId: string | null
): Promise<Record<string, unknown>> {
  const frames = await enrichPosterFrames(storyRow.id, viewerUserId);
  const viewedFrameCount = frames.filter((f) => f.seenByViewer).length;
  const isCreator = viewerUserId === storyRow.creator_id;

  let uniqueViewerCount: number | undefined;
  if (isCreator) {
    const totalViews = await db.query<{ count: string }>(
      `SELECT COUNT(DISTINCT viewer_id)::text AS count FROM poster_views pv
       JOIN posters p ON p.id = pv.frame_id
       WHERE p.story_id = $1`,
      [storyRow.id]
    );
    uniqueViewerCount = Number(totalViews.rows[0]?.count ?? 0);
  }

  // The creator's chosen cover — resolved from the stored document so
  // every consumer (home rail, archive, share preview) leads with the
  // same frame instead of silently defaulting to the first one.
  const cover = resolveStoryCover(storyRow.composition_document, frames);

  return {
    id: storyRow.id,
    creatorId: storyRow.creator_id,
    creator: {
      id: storyRow.creator_id,
      username: storyRow.creator_username,
      avatar: storyRow.creator_avatar,
    },
    audience: storyRow.audience,
    allowReplies: storyRow.allow_replies,
    allowReactions: storyRow.allow_reactions,
    status: storyRow.status,
    expiresAt: storyRow.expires_at,
    createdAt: storyRow.created_at,
    compositionDocument: storyRow.composition_document ?? undefined,
    contentType: (storyRow as Record<string, unknown>).content_type ?? 'media',
    moodboardId: (storyRow as Record<string, unknown>).moodboard_id ?? null,
    coverFrameId: cover.coverFrameId,
    coverUrl: cover.coverUrl,
    frames,
    seenByViewer: viewedFrameCount > 0,
    viewedFrameCount,
    totalFrameCount: frames.length,
    uniqueViewerCount,
  };
}

// â”€â”€ Poster Stories API â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// POST /poster-stories/moodboard â€” publish a moodboard as a poster story
//
// Idempotent creation (wave 87). A retry that lands after the original
// commit â€” dropped response, relaunch, offline replay â€” carries the same
// `publishKey` and derives the SAME story/poster ids, so the insert skips
// and the original story replays instead of minting a duplicate poster.
// The key is the client's intent identity: one publish intent, one key,
// reused across its retries; a new intent mints a new key.
//
// Private boards are refused (fail-closed). The story would be publicly
// distributed while its frame renders the LIVE board, and the board's own
// read gate 404s the content for every non-member â€” a public story whose
// body is an error frame for everyone but the owner. The board's content
// never leaks (the detail read gates it), but the public shell is a broken
// artifact, so the publish is rejected with an actionable reason.
app.post('/poster-stories/moodboard', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const bodySchema = z.object({
    moodboardId: z.string().min(2).max(120),
    caption: z.string().max(2200).default(''),
    expiresInHours: z.number().int().min(1).max(168).default(24),
    // Client-minted publish-intent key. Optional for backward compatibility
    // with shipped clients; the current client always sends one.
    publishKey: z.string().trim().min(8).max(160).optional(),
  });
  const payload = bodySchema.parse(request.body);

  // Validate the moodboard exists, is not deleted, and the actor has access
  const boardResult = await db.query<{ id: string; creator_id: string; deleted_at: string | null; visibility: string; published_poster_id: string | null }>(
    `SELECT id, creator_id, deleted_at, visibility, published_poster_id FROM moodboards WHERE id = $1 LIMIT 1`,
    [payload.moodboardId]
  );
  if (!boardResult.rowCount || boardResult.rows[0].deleted_at) {
    reply.code(404);
    return { ok: false, error: 'Moodboard not found' };
  }
  const board = boardResult.rows[0];

  // Private boards cannot back a public story (see the route note above).
  if (board.visibility === 'private') {
    reply.code(422);
    return {
      ok: false,
      code: 'BOARD_PRIVATE',
      error: 'This board is private â€” only you and your collaborators can open it. Make the board public to publish it as a story.',
    };
  }

  // Check membership: creator or active member can publish
  const isCreator = board.creator_id === actorUserId;
  let isMember = isCreator;
  if (!isCreator) {
    const memberResult = await db.query<{ role: string }>(
      `SELECT role FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
      [payload.moodboardId, actorUserId]
    );
    isMember = (memberResult.rowCount ?? 0) > 0;
  }
  if (!isMember) {
    reply.code(403);
    return { ok: false, error: 'Forbidden: not a member of this moodboard' };
  }

  // Deterministic ids from the publish key make the create replayable: the
  // same key always derives the same ids, so ON CONFLICT resolves a retry
  // to the original row instead of a duplicate story. Without a key the
  // legacy timestamp ids stand (shipped clients keep working; they keep
  // their duplicate-on-retry exposure â€” honest, not hidden).
  const keySuffix = payload.publishKey
    ? crypto.createHash('sha256').update(payload.publishKey).digest('hex').slice(0, 24)
    : null;
  const storyId = keySuffix
    ? `ps_mb_${payload.moodboardId}_${keySuffix}`
    : `ps_mb_${payload.moodboardId}_${Date.now()}`;
  const posterId = keySuffix
    ? `poster_mb_${payload.moodboardId}_${keySuffix}`
    : `poster_mb_${payload.moodboardId}_${Date.now()}`;
  const expiresAt = new Date(Date.now() + payload.expiresInHours * 3600_000).toISOString();

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Replay path: the story row for this key already exists. Verify it is
    // the actor's and return the original result â€” never a second story.
    if (keySuffix) {
      const existing = await client.query<{ creator_id: string }>(
        `SELECT creator_id FROM poster_stories WHERE id = $1 LIMIT 1`,
        [storyId]
      );
      if (existing.rowCount) {
        if (existing.rows[0].creator_id !== actorUserId && request.authUser?.role !== 'admin') {
          await client.query('ROLLBACK');
          reply.code(403);
          return { ok: false, error: 'Forbidden: this publish key belongs to another creator' };
        }
        await client.query('COMMIT');
        return { ok: true, storyId, idempotentReplay: true };
      }
    }

    // First-publish checkpoint (wave 87): the state that goes live is
    // preserved as an 'auto' version so the board can be restored to what
    // was published. Skips silently when a version already stands at this
    // revision or the snapshot cannot be read â€” a checkpoint never fails a
    // publish.
    if (!board.published_poster_id) {
      const snapshot = await buildMoodboardSnapshot(client, payload.moodboardId);
      if (snapshot) {
        const boardRevisionResult = await client.query<{ revision: string | number }>(
          `SELECT revision FROM moodboards WHERE id = $1 LIMIT 1`,
          [payload.moodboardId]
        );
        await insertMoodboardVersion(client, {
          versionId: randomUUID(),
          boardId: payload.moodboardId,
          revision: Number(boardRevisionResult.rows[0]?.revision ?? 0),
          snapshot,
          label: null,
          createdBy: actorUserId,
          source: 'auto',
        });
      }
    }

    // Create the story with moodboard content type. ON CONFLICT keeps a
    // concurrent same-key insert from minting a second story: the loser's
    // transaction finds the winner's row on replay above.
    const storyInsert = await client.query(
      `INSERT INTO poster_stories (id, creator_id, audience, allow_replies, allow_reactions, status, expires_at, content_type, moodboard_id)
       VALUES ($1, $2, 'public', true, true, 'active', $3, 'moodboard', $4)
       ON CONFLICT (id) DO NOTHING`,
      [storyId, actorUserId, expiresAt, payload.moodboardId]
    );
    if (!storyInsert.rowCount) {
      // A concurrent same-key publish won the row between our replay check
      // and our insert. Resolve to that row rather than failing or duplicating.
      const winner = await client.query<{ creator_id: string }>(
        `SELECT creator_id FROM poster_stories WHERE id = $1 LIMIT 1`,
        [storyId]
      );
      if (winner.rowCount && winner.rows[0].creator_id === actorUserId) {
        await client.query('COMMIT');
        return { ok: true, storyId, idempotentReplay: true };
      }
      await client.query('ROLLBACK');
      reply.code(409);
      return { ok: false, code: 'PUBLISH_KEY_TAKEN', error: 'This publish key is already in use' };
    }

    // Create a single frame that references the moodboard
    await client.query(
      `INSERT INTO posters (id, creator_id, story_id, media_url, caption, media_type, layout, status, expiry_hours, content_type, moodboard_id)
       VALUES ($1, $2, $3, '', $4, 'text', 'single', 'published', $5, 'moodboard', $6)
       ON CONFLICT (id) DO NOTHING`,
      [posterId, actorUserId, storyId, payload.caption, payload.expiresInHours, payload.moodboardId]
    );

    // Link the moodboard to the published poster
    await client.query(
      `UPDATE moodboards SET published_poster_id = $1 WHERE id = $2`,
      [posterId, payload.moodboardId]
    );

    await client.query('COMMIT');
    reply.code(201);
    return { ok: true, storyId };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
});

// POST /poster-stories â€” create story with frames and stickers in one transaction
app.post('/poster-stories', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);

  const stickerPayloadSchema = z.object({
    text: z.string().max(500).optional(),
    // The client textStyle contract (PosterTextStyle) has 13 presets; the
    // wire enum must accept all of them — published drafts in the wild
    // already carry the full set.
    textStyle: z.enum([
      'headline', 'editorial', 'clean', 'compact', 'handwritten', 'bubble',
      'deco', 'poster', 'squeeze', 'signature', 'minimal', 'label', 'outline',
    ]).optional(),
    textColor: z.string().max(30).optional(),
    backgroundColor: z.string().max(30).optional(),
    alignment: z.enum(['left', 'center', 'right']).optional(),
    userId: z.string().min(2).max(120).optional(),
    username: z.string().max(120).optional(),
    listingId: z.string().min(2).max(120).optional(),
    snapshotTitle: z.string().max(200).optional(),
    snapshotImageUrl: z.string().url().optional(),
    snapshotPriceGbp: z.number().optional(),
    lookId: z.string().min(2).max(120).optional(),
    snapshotCaption: z.string().max(2200).optional(),
    question: z.string().max(200).optional(),
    // Poll is exactly 2 options; style_vote/quiz accept 2-4 (client
    // VoteLayerPayloadSchema / QuizLayerPayloadSchema both allow 2-4).
    options: z.array(z.object({ id: z.string().min(1).max(60), label: z.string().min(1).max(80) })).min(2).max(4).optional(),
    correctOptionId: z.string().min(1).max(60).optional(),
    // Question-box stickers carry `prompt` client-side; `question` is the
    // wire/display field. Both are accepted so either spelling round-trips.
    prompt: z.string().max(200).optional(),
    placeholder: z.string().max(80).optional(),
    // Countdown: `targetDate` is the wire field; `endDateTime` is the
    // client payload field — accept both (serializers normalise to
    // targetDate, drafts in the wild may carry endDateTime).
    label: z.string().max(60).optional(),
    targetDate: z.string().max(40).optional(),
    endDateTime: z.string().max(40).optional(),
    endLabel: z.string().max(60).optional(),
    color: z.string().max(30).optional(),
    // Emoji slider.
    emoji: z.string().max(16).optional(),
    sliderColor: z.string().max(30).optional(),
    // Link chip — the CTA text is `ctaText` in the client payload.
    url: z.string().url().optional(),
    ctaText: z.string().max(40).optional(),
    // Location chip.
    placeName: z.string().max(80).optional(),
    placeId: z.string().max(120).optional(),
    countryCode: z.string().max(3).optional(),
    // Hashtag chip.
    tag: z.string().max(100).optional(),
    // Music card — previewUrl/artworkUrl carry the uploaded track/art.
    trackId: z.string().max(120).optional(),
    trackName: z.string().max(120).optional(),
    artistName: z.string().max(120).optional(),
    artworkUrl: z.string().optional(),
    previewUrl: z.string().optional(),
    // Sticker expiry/countdown windows carried by interactive payloads.
    timerMs: z.number().min(0).optional(),
  });

  const stickerSchema = z.object({
    id: z.string().min(2).max(120),
    type: z.enum(['text', 'mention', 'listing', 'look', 'style_vote', 'poll', 'quiz', 'question', 'countdown', 'emojiSlider', 'link', 'location', 'hashtag', 'music']),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    scale: z.number().min(0.4).max(3).default(1),
    rotation: z.number().default(0),
    payload: stickerPayloadSchema,
    sortOrder: z.number().int().default(0),
  });

  const frameSchema = z.object({
    id: z.string().min(2).max(120),
    mediaType: z.enum(['image', 'video', 'text']),
    mediaUrl: z.string().url().optional(),
    mediaFinalizationId: z.string().min(2).max(160).optional(),
    mediaAssetId: z.string().min(2).max(160).optional(),
    backgroundColor: z.string().max(30).optional(),
    caption: z.string().max(2200).default(''),
    durationMs: z.number().int().min(1000).max(30000).default(5000),
    sortOrder: z.number().int().default(0),
    stickers: z.array(stickerSchema).default([]),
  });

  const bodySchema = z.object({
    id: z.string().min(2).max(120),
    audience: z.enum(['public', 'private']).default('public'),
    allowReplies: z.boolean().default(true),
    allowReactions: z.boolean().default(true),
    expiresInHours: z.number().int().min(1).max(168).default(24),
    frames: z.array(frameSchema).min(1).max(10),
    compositionDocument: z.unknown().optional(),
  });

  const payload = bodySchema.parse(request.body);
  const payloadHash = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('hex');

  // Validate frame IDs unique
  const frameIds = payload.frames.map((f) => f.id);
  if (new Set(frameIds).size !== frameIds.length) {
    reply.code(409);
    return { ok: false, error: 'Duplicate frame IDs' };
  }

  // Validate media requirements
  for (const frame of payload.frames) {
    if (frame.mediaType === 'image' || frame.mediaType === 'video') {
      if (!frame.mediaUrl) {
        reply.code(400);
        return { ok: false, error: `Frame ${frame.id}: ${frame.mediaType} requires mediaUrl` };
      }
      if (!frame.mediaFinalizationId) {
        reply.code(422);
        return {
          ok: false,
          error: `Frame ${frame.id}: verified upload finalization is required`,
          code: 'MEDIA_FINALIZATION_REQUIRED',
        };
      }
    }
    // Validate sticker payloads per type
    for (const sticker of frame.stickers) {
      if (sticker.type === 'text' && !sticker.payload.text) {
        reply.code(400);
        return { ok: false, error: `Text sticker requires text payload` };
      }
      if (sticker.type === 'mention' && (!sticker.payload.userId || !sticker.payload.username)) {
        reply.code(400);
        return { ok: false, error: `Mention sticker requires userId and username` };
      }
      if (sticker.type === 'listing' && !sticker.payload.listingId) {
        reply.code(400);
        return { ok: false, error: `Listing sticker requires listingId` };
      }
      if (sticker.type === 'look' && (!sticker.payload.lookId || !sticker.payload.snapshotImageUrl)) {
        reply.code(400);
        return { ok: false, error: `Look sticker requires lookId and snapshotImageUrl` };
      }
      if (sticker.type === 'style_vote' && (!sticker.payload.question || !sticker.payload.options)) {
        reply.code(400);
        return { ok: false, error: `Style vote sticker requires question and two options` };
      }
      if (sticker.type === 'poll' && (!sticker.payload.question || !sticker.payload.options || sticker.payload.options.length !== 2)) {
        reply.code(400);
        return { ok: false, error: `Poll sticker requires question and exactly two options` };
      }
      if (sticker.type === 'quiz' && (!sticker.payload.question || !sticker.payload.options || !sticker.payload.correctOptionId)) {
        reply.code(400);
        return { ok: false, error: `Quiz sticker requires question, options and correctOptionId` };
      }
      if (sticker.type === 'question' && !sticker.payload.question && !sticker.payload.prompt) {
        reply.code(400);
        return { ok: false, error: `Question sticker requires a question or prompt` };
      }
      if (sticker.type === 'countdown' && !sticker.payload.targetDate && !sticker.payload.endDateTime) {
        reply.code(400);
        return { ok: false, error: `Countdown sticker requires targetDate` };
      }
      if (sticker.type === 'emojiSlider' && !sticker.payload.question) {
        reply.code(400);
        return { ok: false, error: `Emoji slider sticker requires a question` };
      }
      if (sticker.type === 'link' && !sticker.payload.url) {
        reply.code(400);
        return { ok: false, error: `Link sticker requires a url` };
      }
      if (sticker.type === 'location' && !sticker.payload.placeName) {
        reply.code(400);
        return { ok: false, error: `Location sticker requires a placeName` };
      }
      if (sticker.type === 'hashtag' && !sticker.payload.tag) {
        reply.code(400);
        return { ok: false, error: `Hashtag sticker requires a tag` };
      }
      if (sticker.type === 'music' && !sticker.payload.trackName) {
        reply.code(400);
        return { ok: false, error: `Music sticker requires a trackName` };
      }
    }
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [payload.id]);

    // The document ID is the publication idempotency key. Lock and compare
    // the accepted payload so a lost 201 response can be retried safely,
    // while a reused key with different content fails closed.
    const existing = await client.query<{
      creator_id: string;
      publication_payload_hash: string | null;
    }>(
      `SELECT creator_id, publication_payload_hash
       FROM poster_stories
       WHERE id = $1
       LIMIT 1
       FOR UPDATE`,
      [payload.id],
    );
    if (existing.rowCount) {
      const row = existing.rows[0];
      if (
        row.creator_id === actorUserId
        && row.publication_payload_hash === payloadHash
      ) {
        await client.query('COMMIT');
        reply.code(200);
        return { ok: true, storyId: payload.id, replayed: true };
      }
      await client.query('ROLLBACK');
      reply.code(409);
      return {
        ok: false,
        error: row.creator_id === actorUserId
          ? 'Publication key was already used with different content'
          : 'Story ID belongs to another creator',
        code: 'IDEMPOTENCY_CONFLICT',
      };
    }

    const verifiedMediaByFrame = new Map<string, {
      finalizationId: string;
      mediaAssetId: string | null;
      resolvedUrl: string;
      posterUrl: string | null;
      progressiveUrl: string;
    }>();
    for (const frame of payload.frames) {
      if (frame.mediaType === 'text') continue;

      const verified = await client.query<{
        id: string;
        owner_id: string;
        public_url: string;
        content_type: string;
        status: string;
        scope_ref_id: string | null;
        media_asset_id: string | null;
        media_asset_status: string | null;
        canonical_url: string | null;
        media_asset_poster_url: string | null;
      }>(
        `SELECT finalization.id, finalization.owner_id,
                finalization.public_url, finalization.content_type,
                finalization.status, finalization.scope_ref_id,
                finalization.media_asset_id,
                asset.status AS media_asset_status,
                asset.canonical_url,
                asset.metadata->>'posterUrl' AS media_asset_poster_url
         FROM upload_finalizations finalization
         LEFT JOIN media_assets asset
           ON asset.id = finalization.media_asset_id
         WHERE finalization.id = $1
         LIMIT 1
         FOR UPDATE OF finalization`,
        [frame.mediaFinalizationId],
      );
      const receipt = verified.rows[0];
      const expectedContentPrefix = frame.mediaType === 'video' ? 'video/' : 'image/';
      const suppliedUrlMatches = receipt
        && (receipt.public_url === frame.mediaUrl || receipt.canonical_url === frame.mediaUrl);
      const suppliedAssetMatches = !frame.mediaAssetId
        || receipt?.media_asset_id === frame.mediaAssetId;
      const scopeMatches = !receipt?.scope_ref_id || receipt.scope_ref_id === payload.id;
      if (
        !receipt
        || receipt.owner_id !== actorUserId
        || receipt.status !== 'finalized'
        || !receipt.content_type.startsWith(expectedContentPrefix)
        || !suppliedUrlMatches
        || !suppliedAssetMatches
        || !scopeMatches
      ) {
        await client.query('ROLLBACK');
        reply.code(422);
        return {
          ok: false,
          error: `Frame ${frame.id} does not match its verified upload`,
          code: 'MEDIA_RECEIPT_MISMATCH',
        };
      }
      if (
        config.mediaPublicationGateEnabled
        && (receipt.media_asset_status !== 'published' || !receipt.canonical_url)
      ) {
        await client.query('ROLLBACK');
        reply.code(409);
        return {
          ok: false,
          error: `Frame ${frame.id} is still processing or under review`,
          code: 'MEDIA_NOT_PUBLISHED',
          mediaStatus: receipt.media_asset_status ?? 'missing',
        };
      }
      verifiedMediaByFrame.set(frame.id, {
        finalizationId: receipt.id,
        mediaAssetId: receipt.media_asset_status === 'published'
          ? receipt.media_asset_id
          : null,
        resolvedUrl: config.mediaPublicationGateEnabled
          ? receipt.canonical_url!
          : (receipt.canonical_url ?? receipt.public_url),
        posterUrl: receipt.media_asset_poster_url ?? null,
        progressiveUrl: receipt.public_url,
      });
    }

    // Validate the composition document envelope (version, type, id)
    // before persisting. The body is stored as opaque JSONB for WYSIWYG
    // rendering, but the envelope must match the publication context.
    const compositionValidation = validateCompositionDocument(
      payload.compositionDocument,
      { type: 'poster', id: payload.id },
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

    const expiresAt = new Date(Date.now() + payload.expiresInHours * 60 * 60 * 1000);

    await client.query(
      `INSERT INTO poster_stories (
         id, creator_id, audience, allow_replies, allow_reactions,
         status, expires_at, composition_document, publication_payload_hash
       )
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $7::jsonb, $8)`,
      [
        payload.id,
        actorUserId,
        payload.audience,
        payload.allowReplies,
        payload.allowReactions,
        expiresAt,
        payload.compositionDocument ? JSON.stringify(payload.compositionDocument) : null,
        payloadHash,
      ]
    );

    for (const frame of payload.frames) {
      const verifiedMedia = verifiedMediaByFrame.get(frame.id);
      await client.query(
        `INSERT INTO posters (
           id, creator_id, media_url, caption, poster_caption,
           background_color, layout, status, expiry_hours, story_id,
           media_type, sort_order, duration_ms, upload_finalization_id,
           media_asset_id, poster_url, download_media_url
         )
         VALUES (
           $1, $2, $3, $4, $4, $5, 'single', 'published', $6, $7,
           $8, $9, $10, $11, $12, $13, $14
         )`,
        [
          frame.id,
          actorUserId,
          verifiedMedia?.resolvedUrl ?? '',
          frame.caption,
          frame.backgroundColor ?? null,
          payload.expiresInHours,
          payload.id,
          frame.mediaType,
          frame.sortOrder,
          frame.durationMs,
          verifiedMedia?.finalizationId ?? null,
          verifiedMedia?.mediaAssetId ?? null,
          frame.mediaType === 'video' ? verifiedMedia?.posterUrl ?? null : null,
          frame.mediaType === 'video' ? verifiedMedia?.progressiveUrl ?? null : null,
        ]
      );

      if (verifiedMedia) {
        await client.query(
          `UPDATE upload_finalizations
           SET scope = 'poster', scope_ref_id = $2, updated_at = NOW()
           WHERE id = $1`,
          [verifiedMedia.finalizationId, payload.id],
        );
        if (verifiedMedia.mediaAssetId) {
          await client.query(
            `INSERT INTO media_bindings (
               id, media_asset_id, owner_id, target_type,
               target_ref_id, role, sort_order
             )
             VALUES ($1, $2, $3, 'creator_document', $4, $5, $6)
             ON CONFLICT (media_asset_id, target_type, target_ref_id, role)
             DO UPDATE SET removed_at = NULL, sort_order = EXCLUDED.sort_order`,
            [
              `mbind_${crypto.randomUUID()}`,
              verifiedMedia.mediaAssetId,
              actorUserId,
              payload.id,
              `frame:${frame.sortOrder}`,
              frame.sortOrder,
            ],
          );
        }
      }

      for (const sticker of frame.stickers) {
        await client.query(
          `INSERT INTO poster_stickers (id, frame_id, type, x, y, scale, rotation, payload, sort_order)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [
            sticker.id,
            frame.id,
            sticker.type,
            sticker.x,
            sticker.y,
            sticker.scale,
            sticker.rotation,
            JSON.stringify(sticker.payload),
            sticker.sortOrder,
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
  return { ok: true, storyId: payload.id };
});

// GET /poster-stories â€” active story feed
app.get('/poster-stories', async (request) => {
  const querySchema = z.object({
    creatorId: z.string().optional(),
    active: z.coerce.boolean().default(true),
    limit: z.coerce.number().int().min(1).max(120).default(40),
  });
  const params = querySchema.parse(request.query ?? {});
  const viewerUserId = request.authUser?.userId ?? null;

  const conditions: string[] = [`ps.status = 'active'`];
  const args: unknown[] = [];

  if (params.creatorId) {
    conditions.push(`ps.creator_id = $${args.length + 1}`);
    args.push(params.creatorId);
  }

  // Non-creator viewers only see public, non-expired
  if (!params.creatorId || params.creatorId !== viewerUserId) {
    conditions.push(`ps.audience = 'public'`);
    conditions.push(`ps.expires_at > NOW()`);
  }

  const result = await db.query<{
    id: string;
    creator_id: string;
    audience: string;
    allow_replies: boolean;
    allow_reactions: boolean;
    status: string;
    expires_at: string;
    created_at: string;
    creator_username: string | null;
    creator_avatar: string | null;
    composition_document: unknown | null;
    content_type: string;
    moodboard_id: string | null;
  }>(
    `SELECT ps.id, ps.creator_id, ps.audience, ps.allow_replies, ps.allow_reactions, ps.status, ps.expires_at, ps.created_at,
       ps.composition_document, ps.content_type, ps.moodboard_id,
       u.username AS creator_username, u.avatar AS creator_avatar
     FROM poster_stories ps
     LEFT JOIN users u ON u.id = ps.creator_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY ps.created_at DESC
     LIMIT $${args.length + 1}`,
    [...args, params.limit]
  );

  const stories: Array<Record<string, unknown>> = [];
  for (const row of result.rows) {
    const storyRow: PosterStoryAccessRow = {
      id: row.id,
      creator_id: row.creator_id,
      audience: row.audience as 'public' | 'private',
      status: row.status as 'active' | 'archived' | 'deleted',
      expires_at: row.expires_at,
    };
    if (!canViewerAccessPosterStory(storyRow, viewerUserId)) continue;
    const enriched = await enrichPosterStory(
      { ...row, allow_replies: row.allow_replies, allow_reactions: row.allow_reactions } as PosterStoryAccessRow & { allow_replies: boolean; allow_reactions: boolean; created_at: string; creator_username: string | null; creator_avatar: string | null; composition_document: unknown | null },
      viewerUserId
    );
    stories.push(enriched);
  }

  // Sort: unseen first, then newest
  stories.sort((a, b) => {
    const aSeen = a.seenByViewer as boolean;
    const bSeen = b.seenByViewer as boolean;
    if (aSeen !== bSeen) return aSeen ? 1 : -1;
    return new Date(b.createdAt as string).getTime() - new Date(a.createdAt as string).getTime();
  });

  return { items: stories };
});

// GET /poster-stories/:storyId â€” story detail
app.get('/poster-stories/:storyId', async (request, reply) => {
  const paramsSchema = z.object({ storyId: z.string().min(2).max(120) });
  const { storyId } = paramsSchema.parse(request.params);
  const viewerUserId = request.authUser?.userId ?? null;

  const story = await getAccessiblePosterStory(storyId, viewerUserId);
  if (!story) {
    reply.code(404);
    return { ok: false, error: 'Story not found' };
  }

  const row = await db.query<{
    id: string;
    creator_id: string;
    audience: string;
    allow_replies: boolean;
    allow_reactions: boolean;
    status: string;
    expires_at: string;
    created_at: string;
    creator_username: string | null;
    creator_avatar: string | null;
    composition_document: unknown | null;
    content_type: string;
    moodboard_id: string | null;
  }>(
    `SELECT ps.id, ps.creator_id, ps.audience, ps.allow_replies, ps.allow_reactions, ps.status, ps.expires_at, ps.created_at,
       ps.composition_document, ps.content_type, ps.moodboard_id,
       u.username AS creator_username, u.avatar AS creator_avatar
     FROM poster_stories ps
     LEFT JOIN users u ON u.id = ps.creator_id
     WHERE ps.id = $1 LIMIT 1`,
    [storyId]
  );

  if (!row.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Story not found' };
  }

  const enriched = await enrichPosterStory(
    row.rows[0] as PosterStoryAccessRow & { allow_replies: boolean; allow_reactions: boolean; created_at: string; creator_username: string | null; creator_avatar: string | null; composition_document: unknown | null },
    viewerUserId
  );
  return enriched;
});

// POST /poster-frames/:frameId/view â€” record view
app.post('/poster-frames/:frameId/view', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ frameId: z.string().min(2).max(120) });
  const { frameId } = paramsSchema.parse(request.params);

  const accessible = await getAccessiblePosterFrame(frameId, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  // Don't count creator self-view
  if (accessible.story.creator_id === actorUserId) {
    return { ok: true };
  }

  await db.query(
    `INSERT INTO poster_views (frame_id, viewer_id, viewed_at)
     VALUES ($1, $2, NOW())
     ON CONFLICT (frame_id, viewer_id) DO UPDATE SET viewed_at = NOW()`,
    [frameId, actorUserId]
  );

  const countResult = await db.query<{ count: string }>(
    `SELECT COUNT(DISTINCT viewer_id)::text AS count FROM poster_views WHERE frame_id = $1`,
    [frameId]
  );

  const isCreator = accessible.story.creator_id === actorUserId;
  return {
    ok: true,
    uniqueViewerCount: isCreator ? Number(countResult.rows[0]?.count ?? 0) : undefined,
  };
});

// POST /poster-frames/:frameId/reaction â€” react
app.post('/poster-frames/:frameId/reaction', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ frameId: z.string().min(2).max(120) });
  const { frameId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({
    reaction: z.enum(['love', 'fire', 'style', 'want', 'wow', 'laugh']),
  });
  const { reaction } = bodySchema.parse(request.body);

  const accessible = await getAccessiblePosterFrame(frameId, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  // Check story allows reactions
  if (!accessible.story.audience) {
    reply.code(400);
    return { ok: false, error: 'Reactions not available' };
  }

  const storyRow = await db.query<{ allow_reactions: boolean }>(
    `SELECT allow_reactions FROM poster_stories WHERE id = $1 LIMIT 1`,
    [accessible.story.id]
  );
  if (!storyRow.rows[0]?.allow_reactions) {
    reply.code(400);
    return { ok: false, error: 'Reactions are disabled for this story' };
  }

  // Creator reacting to own story
  if (accessible.story.creator_id === actorUserId) {
    reply.code(400);
    return { ok: false, error: 'Cannot react to your own story' };
  }

  await db.query(
    `INSERT INTO poster_reactions (frame_id, user_id, reaction)
     VALUES ($1, $2, $3)
     ON CONFLICT (frame_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction, updated_at = NOW()`,
    [frameId, actorUserId, reaction]
  );

  const countsResult = await db.query<{ reaction: string; count: string }>(
    `SELECT reaction, COUNT(*)::text AS count FROM poster_reactions WHERE frame_id = $1 GROUP BY reaction`,
    [frameId]
  );
  const reactionCounts: Record<string, number> = {};
  for (const r of countsResult.rows) {
    reactionCounts[r.reaction] = Number(r.count);
  }

  return { ok: true, reactionCounts, viewerReaction: reaction };
});

// DELETE /poster-frames/:frameId/reaction â€” remove reaction
app.delete('/poster-frames/:frameId/reaction', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ frameId: z.string().min(2).max(120) });
  const { frameId } = paramsSchema.parse(request.params);

  const accessible = await getAccessiblePosterFrame(frameId, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  await db.query(
    `DELETE FROM poster_reactions WHERE frame_id = $1 AND user_id = $2`,
    [frameId, actorUserId]
  );

  return { ok: true };
});

// POST /poster-frames/:frameId/replies â€” private reply
app.post('/poster-frames/:frameId/replies', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ frameId: z.string().min(2).max(120) });
  const { frameId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({
    id: z.string().min(2).max(120),
    body: z.string().trim().min(1).max(1000),
  });
  const payload = bodySchema.parse(request.body);

  const accessible = await getAccessiblePosterFrame(frameId, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  const storyRow = await db.query<{ allow_replies: boolean; creator_id: string }>(
    `SELECT allow_replies, creator_id FROM poster_stories WHERE id = $1 LIMIT 1`,
    [accessible.story.id]
  );
  if (!storyRow.rows[0]?.allow_replies) {
    reply.code(400);
    return { ok: false, error: 'Replies are disabled for this story' };
  }

  const creatorId = storyRow.rows[0].creator_id;
  if (creatorId === actorUserId) {
    reply.code(400);
    return { ok: false, error: 'Cannot reply to your own story' };
  }

  await db.query(
    `INSERT INTO poster_replies (id, frame_id, story_id, author_id, creator_id, body)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [payload.id, frameId, accessible.story.id, actorUserId, creatorId, payload.body]
  );

  reply.code(201);
  return { ok: true, replyId: payload.id };
});

// GET /poster-stories/:storyId/replies â€” creator sees all replies
app.get('/poster-stories/:storyId/replies', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ storyId: z.string().min(2).max(120) });
  const { storyId } = paramsSchema.parse(request.params);

  const story = await getAccessiblePosterStory(storyId, actorUserId, { includeExpiredForOwner: true });
  if (!story) {
    reply.code(404);
    return { ok: false, error: 'Story not found' };
  }

  if (story.creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  const result = await db.query<{
    id: string;
    frame_id: string;
    author_id: string;
    body: string;
    created_at: string;
    author_username: string | null;
    author_avatar: string | null;
  }>(
    `SELECT pr.id, pr.frame_id, pr.author_id, pr.body, pr.created_at,
       u.username AS author_username, u.avatar AS author_avatar
     FROM poster_replies pr
     LEFT JOIN users u ON u.id = pr.author_id
     WHERE pr.story_id = $1
     ORDER BY pr.created_at DESC`,
    [storyId]
  );

  return {
    items: result.rows.map((r) => ({
      id: r.id,
      frameId: r.frame_id,
      authorId: r.author_id,
      authorUsername: r.author_username,
      authorAvatar: r.author_avatar,
      body: r.body,
      createdAt: r.created_at,
    })),
  };
});

// POST /poster-stickers/:stickerId/vote â€” style vote
app.post('/poster-stickers/:stickerId/vote', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ stickerId: z.string().min(2).max(120) });
  const { stickerId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({ optionId: z.string().min(1).max(60) });
  const { optionId } = bodySchema.parse(request.body);

  const stickerResult = await db.query<{
    id: string;
    frame_id: string;
    type: string;
    payload: string;
  }>(
    `SELECT id, frame_id, type, payload FROM poster_stickers WHERE id = $1 LIMIT 1`,
    [stickerId]
  );
  if (!stickerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Sticker not found' };
  }
  const sticker = stickerResult.rows[0];
  if (sticker.type !== 'style_vote') {
    reply.code(400);
    return { ok: false, error: 'Sticker is not a style vote' };
  }

  const accessible = await getAccessiblePosterFrame(sticker.frame_id, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  const payload = typeof sticker.payload === 'string' ? JSON.parse(sticker.payload) : sticker.payload;
  const options = payload?.options as Array<{ id: string; label: string }> | undefined;
  if (!options || !options.some((o) => o.id === optionId)) {
    reply.code(400);
    return { ok: false, error: 'Invalid option' };
  }

  await db.query(
    `INSERT INTO poster_style_votes (sticker_id, user_id, option_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (sticker_id, user_id) DO UPDATE SET option_id = EXCLUDED.option_id`,
    [stickerId, actorUserId, optionId]
  );

  const votesResult = await db.query<{ option_id: string; count: string }>(
    `SELECT option_id, COUNT(*)::text AS count FROM poster_style_votes WHERE sticker_id = $1 GROUP BY option_id`,
    [stickerId]
  );
  const voteCounts = new Map<string, number>();
  let totalVotes = 0;
  for (const v of votesResult.rows) {
    voteCounts.set(v.option_id, Number(v.count));
    totalVotes += Number(v.count);
  }

  const optionResults = (options ?? []).map((o) => ({
    id: o.id,
    label: o.label,
    voteCount: voteCounts.get(o.id) ?? 0,
    percentage: totalVotes > 0 ? Math.round(((voteCounts.get(o.id) ?? 0) / totalVotes) * 100) : 0,
  }));

  return {
    selectedOptionId: optionId,
    options: optionResults,
    totalVotes,
  };
});

// POST /poster-stickers/:stickerId/poll-vote â€” poll option vote
app.post('/poster-stickers/:stickerId/poll-vote', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ stickerId: z.string().min(2).max(120) });
  const { stickerId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({ optionId: z.string().min(1).max(60) });
  const { optionId } = bodySchema.parse(request.body);

  const stickerResult = await db.query<{
    id: string;
    frame_id: string;
    type: string;
    payload: string;
  }>(
    `SELECT id, frame_id, type, payload FROM poster_stickers WHERE id = $1 LIMIT 1`,
    [stickerId]
  );
  if (!stickerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Sticker not found' };
  }
  const sticker = stickerResult.rows[0];
  if (sticker.type !== 'poll') {
    reply.code(400);
    return { ok: false, error: 'Sticker is not a poll' };
  }

  const accessible = await getAccessiblePosterFrame(sticker.frame_id, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  const payload = typeof sticker.payload === 'string' ? JSON.parse(sticker.payload) : sticker.payload;
  const options = payload?.options as Array<{ id: string; label: string }> | undefined;
  if (!options || !options.some((o) => o.id === optionId)) {
    reply.code(400);
    return { ok: false, error: 'Invalid option' };
  }

  // Votes for every option-bearing sticker type share poster_style_votes —
  // it keys on (sticker_id, user_id), so the type check lives at the route.
  await db.query(
    `INSERT INTO poster_style_votes (sticker_id, user_id, option_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (sticker_id, user_id) DO UPDATE SET option_id = EXCLUDED.option_id`,
    [stickerId, actorUserId, optionId]
  );

  const votesResult = await db.query<{ option_id: string; count: string }>(
    `SELECT option_id, COUNT(*)::text AS count FROM poster_style_votes WHERE sticker_id = $1 GROUP BY option_id`,
    [stickerId]
  );
  const voteCounts = new Map<string, number>();
  let totalVotes = 0;
  for (const v of votesResult.rows) {
    voteCounts.set(v.option_id, Number(v.count));
    totalVotes += Number(v.count);
  }

  const optionResults = (options ?? []).map((o) => ({
    id: o.id,
    label: o.label,
    voteCount: voteCounts.get(o.id) ?? 0,
    percentage: totalVotes > 0 ? Math.round(((voteCounts.get(o.id) ?? 0) / totalVotes) * 100) : 0,
  }));

  return {
    selectedOptionId: optionId,
    options: optionResults,
    totalVotes,
  };
});

// POST /poster-stickers/:stickerId/quiz-vote â€” quiz answer vote + reveal
app.post('/poster-stickers/:stickerId/quiz-vote', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ stickerId: z.string().min(2).max(120) });
  const { stickerId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({ optionId: z.string().min(1).max(60) });
  const { optionId } = bodySchema.parse(request.body);

  const stickerResult = await db.query<{
    id: string;
    frame_id: string;
    type: string;
    payload: string;
  }>(
    `SELECT id, frame_id, type, payload FROM poster_stickers WHERE id = $1 LIMIT 1`,
    [stickerId]
  );
  if (!stickerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Sticker not found' };
  }
  const sticker = stickerResult.rows[0];
  if (sticker.type !== 'quiz') {
    reply.code(400);
    return { ok: false, error: 'Sticker is not a quiz' };
  }

  const accessible = await getAccessiblePosterFrame(sticker.frame_id, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  const payload = typeof sticker.payload === 'string' ? JSON.parse(sticker.payload) : sticker.payload;
  const options = payload?.options as Array<{ id: string; label: string }> | undefined;
  if (!options || !options.some((o) => o.id === optionId)) {
    reply.code(400);
    return { ok: false, error: 'Invalid option' };
  }
  const correctOptionId = typeof payload?.correctOptionId === 'string' ? payload.correctOptionId : null;
  if (!correctOptionId) {
    reply.code(400);
    return { ok: false, error: 'Quiz sticker has no correct option' };
  }

  await db.query(
    `INSERT INTO poster_style_votes (sticker_id, user_id, option_id)
     VALUES ($1, $2, $3)
     ON CONFLICT (sticker_id, user_id) DO UPDATE SET option_id = EXCLUDED.option_id`,
    [stickerId, actorUserId, optionId]
  );

  const votesResult = await db.query<{ option_id: string; count: string }>(
    `SELECT option_id, COUNT(*)::text AS count FROM poster_style_votes WHERE sticker_id = $1 GROUP BY option_id`,
    [stickerId]
  );
  const voteCounts = new Map<string, number>();
  let totalVotes = 0;
  for (const v of votesResult.rows) {
    voteCounts.set(v.option_id, Number(v.count));
    totalVotes += Number(v.count);
  }

  const optionResults = (options ?? []).map((o) => ({
    id: o.id,
    label: o.label,
    voteCount: voteCounts.get(o.id) ?? 0,
    percentage: totalVotes > 0 ? Math.round(((voteCounts.get(o.id) ?? 0) / totalVotes) * 100) : 0,
  }));

  // The reveal is only emitted here — a viewer who never voted never learns
  // correctOptionId from this contract.
  return {
    selectedOptionId: optionId,
    options: optionResults,
    totalVotes,
    isCorrect: optionId === correctOptionId,
    correctOptionId,
  };
});

// POST /poster-stickers/:stickerId/answer â€” question-sticker answer
app.post('/poster-stickers/:stickerId/answer', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ stickerId: z.string().min(2).max(120) });
  const { stickerId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({ answer: z.string().trim().min(1).max(1000) });
  const { answer } = bodySchema.parse(request.body);

  const stickerResult = await db.query<{
    id: string;
    frame_id: string;
    type: string;
  }>(
    `SELECT id, frame_id, type FROM poster_stickers WHERE id = $1 LIMIT 1`,
    [stickerId]
  );
  if (!stickerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Sticker not found' };
  }
  const sticker = stickerResult.rows[0];
  if (sticker.type !== 'question') {
    reply.code(400);
    return { ok: false, error: 'Sticker is not a question' };
  }

  const accessible = await getAccessiblePosterFrame(sticker.frame_id, actorUserId);
  if (!accessible) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }

  // Answers land in poster_replies like frame replies, minus the
  // allow_replies gate — answering is the question sticker's purpose.
  const answerId = `ans_${crypto.randomUUID()}`;
  await db.query(
    `INSERT INTO poster_replies (id, frame_id, story_id, author_id, creator_id, body)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [answerId, sticker.frame_id, accessible.story.id, actorUserId, accessible.story.creator_id, answer]
  );

  return { ok: true };
});

// GET /poster-stories/:storyId/activity â€” creator activity
app.get('/poster-stories/:storyId/activity', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ storyId: z.string().min(2).max(120) });
  const { storyId } = paramsSchema.parse(request.params);

  const story = await getAccessiblePosterStory(storyId, actorUserId, { includeExpiredForOwner: true });
  if (!story) {
    reply.code(404);
    return { ok: false, error: 'Story not found' };
  }

  if (story.creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  const viewersResult = await db.query<{
    viewer_id: string;
    username: string | null;
    avatar: string | null;
    frame_count: string;
    latest_viewed: string;
  }>(
    `SELECT pv.viewer_id, u.username, u.avatar,
       COUNT(DISTINCT pv.frame_id)::text AS frame_count,
       MAX(pv.viewed_at)::text AS latest_viewed
     FROM poster_views pv
     JOIN posters p ON p.id = pv.frame_id
     LEFT JOIN users u ON u.id = pv.viewer_id
     WHERE p.story_id = $1
     GROUP BY pv.viewer_id, u.username, u.avatar
     ORDER BY latest_viewed DESC`,
    [storyId]
  );

  const reactionsResult = await db.query<{
    user_id: string;
    username: string | null;
    avatar: string | null;
    frame_id: string;
    reaction: string;
    created_at: string;
  }>(
    `SELECT pr.user_id, u.username, u.avatar, pr.frame_id, pr.reaction, pr.created_at
     FROM poster_reactions pr
     JOIN posters p ON p.id = pr.frame_id
     LEFT JOIN users u ON u.id = pr.user_id
     WHERE p.story_id = $1
     ORDER BY pr.created_at DESC`,
    [storyId]
  );

  const repliesResult = await db.query<{
    id: string;
    author_id: string;
    author_username: string | null;
    author_avatar: string | null;
    frame_id: string;
    body: string;
    created_at: string;
  }>(
    `SELECT pr.id, pr.author_id, u.username AS author_username, u.avatar AS author_avatar,
       pr.frame_id, pr.body, pr.created_at
     FROM poster_replies pr
     LEFT JOIN users u ON u.id = pr.author_id
     WHERE pr.story_id = $1
     ORDER BY pr.created_at DESC`,
    [storyId]
  );

  const styleVotesResult = await db.query<{
    sticker_id: string;
    user_id: string;
    username: string | null;
    option_id: string;
    created_at: string;
  }>(
    `SELECT psv.sticker_id, psv.user_id, u.username, psv.option_id, psv.created_at
     FROM poster_style_votes psv
     JOIN poster_stickers ps ON ps.id = psv.sticker_id
     JOIN posters p ON p.id = ps.frame_id
     LEFT JOIN users u ON u.id = psv.user_id
     WHERE p.story_id = $1
     ORDER BY psv.created_at DESC`,
    [storyId]
  );

  return {
    storyId,
    viewers: viewersResult.rows.map((r) => ({
      userId: r.viewer_id,
      username: r.username,
      avatar: r.avatar,
      viewedFrameCount: Number(r.frame_count),
      latestViewedAt: r.latest_viewed,
    })),
    reactions: reactionsResult.rows.map((r) => ({
      userId: r.user_id,
      username: r.username,
      avatar: r.avatar,
      frameId: r.frame_id,
      reaction: r.reaction,
      createdAt: r.created_at,
    })),
    replies: repliesResult.rows.map((r) => ({
      id: r.id,
      authorId: r.author_id,
      authorUsername: r.author_username,
      authorAvatar: r.author_avatar,
      frameId: r.frame_id,
      body: r.body,
      createdAt: r.created_at,
    })),
    styleVotes: styleVotesResult.rows.map((r) => ({
      stickerId: r.sticker_id,
      userId: r.user_id,
      username: r.username,
      optionId: r.option_id,
      createdAt: r.created_at,
    })),
  };
});

// GET /poster-stories/archive â€” owner archive
app.get('/poster-stories/archive', async (request) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const querySchema = z.object({
    includeActive: z.coerce.boolean().default(false),
  });
  const { includeActive } = querySchema.parse(request.query ?? {});

  const conditions = [`ps.creator_id = $1`];
  if (!includeActive) {
    conditions.push(`(ps.status = 'archived' OR ps.expires_at <= NOW())`);
  }

  const result = await db.query<{
    id: string;
    creator_id: string;
    audience: string;
    allow_replies: boolean;
    allow_reactions: boolean;
    status: string;
    expires_at: string;
    created_at: string;
    creator_username: string | null;
    creator_avatar: string | null;
    composition_document: unknown | null;
  }>(
    `SELECT ps.id, ps.creator_id, ps.audience, ps.allow_replies, ps.allow_reactions, ps.status, ps.expires_at, ps.created_at,
       ps.composition_document,
       u.username AS creator_username, u.avatar AS creator_avatar
     FROM poster_stories ps
     LEFT JOIN users u ON u.id = ps.creator_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY ps.created_at DESC`,
    [actorUserId]
  );

  const stories: Array<Record<string, unknown>> = [];
  for (const row of result.rows) {
    const enriched = await enrichPosterStory(
      row as PosterStoryAccessRow & { allow_replies: boolean; allow_reactions: boolean; created_at: string; creator_username: string | null; creator_avatar: string | null; composition_document: unknown | null },
      actorUserId
    );
    stories.push(enriched);
  }

  return { items: stories };
});

// POST /poster-stories/:storyId/archive â€” manual archive
app.post('/poster-stories/:storyId/archive', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ storyId: z.string().min(2).max(120) });
  const { storyId } = paramsSchema.parse(request.params);

  const ownerResult = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM poster_stories WHERE id = $1 LIMIT 1`,
    [storyId]
  );
  if (!ownerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Story not found' };
  }
  if (ownerResult.rows[0].creator_id !== actorUserId && request.authUser?.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  await db.query(
    `UPDATE poster_stories SET status = 'archived', archived_at = NOW() WHERE id = $1`,
    [storyId]
  );

  return { ok: true };
});

// DELETE /poster-stories/:storyId â€” delete story
app.delete('/poster-stories/:storyId', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ storyId: z.string().min(2).max(120) });
  const { storyId } = paramsSchema.parse(request.params);

  const ownerResult = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM poster_stories WHERE id = $1 LIMIT 1`,
    [storyId]
  );
  if (!ownerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Story not found' };
  }
  if (ownerResult.rows[0].creator_id !== actorUserId && request.authUser?.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  // Clear the board link BEFORE the cascade removes the poster rows —
  // `moodboards.published_poster_id` would otherwise point at a deleted
  // poster forever (wave 87: the column is only truthful while the poster
  // it names exists).
  await db.query(
    `UPDATE moodboards SET published_poster_id = NULL
     WHERE published_poster_id IN (SELECT id FROM posters WHERE story_id = $1)`,
    [storyId]
  );

  await db.query(`DELETE FROM poster_stories WHERE id = $1`, [storyId]);
  return { ok: true };
});

// DELETE /poster-frames/:frameId â€” delete single frame
app.delete('/poster-frames/:frameId', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ frameId: z.string().min(2).max(120) });
  const { frameId } = paramsSchema.parse(request.params);

  const frameResult = await db.query<{ creator_id: string; story_id: string | null }>(
    `SELECT creator_id, story_id FROM posters WHERE id = $1 LIMIT 1`,
    [frameId]
  );
  if (!frameResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Frame not found' };
  }
  const frame = frameResult.rows[0];
  if (frame.creator_id !== actorUserId && request.authUser?.role !== 'admin') {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  const storyId = frame.story_id;
  // A moodboard story's single frame IS its published poster — clear the
  // board link before the row goes so published_poster_id never points at a
  // deleted poster (wave 87).
  await db.query(
    `UPDATE moodboards SET published_poster_id = NULL WHERE published_poster_id = $1`,
    [frameId]
  );
  await db.query(`DELETE FROM posters WHERE id = $1`, [frameId]);

  // Check if any frames remain
  if (storyId) {
    const remaining = await db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM posters WHERE story_id = $1`,
      [storyId]
    );
    if (Number(remaining.rows[0]?.count ?? 0) === 0) {
      await db.query(`DELETE FROM poster_stories WHERE id = $1`, [storyId]);
    } else {
      // Reorder remaining frames
      const remainingFrames = await db.query<{ id: string }>(
        `SELECT id FROM posters WHERE story_id = $1 ORDER BY sort_order ASC`,
        [storyId]
      );
      for (let i = 0; i < remainingFrames.rows.length; i++) {
        await db.query(`UPDATE posters SET sort_order = $1 WHERE id = $2`, [i, remainingFrames.rows[i].id]);
      }
    }
  }

  return { ok: true };
});

// â”€â”€ Poster Highlights API â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// GET /users/:userId/poster-highlights â€” public
app.get('/users/:userId/poster-highlights', async (request) => {
  const paramsSchema = z.object({ userId: z.string().min(2).max(120) });
  const { userId } = paramsSchema.parse(request.params);

  const result = await db.query<{
    id: string;
    title: string;
    cover_frame_id: string | null;
    sort_order: number;
    created_at: string;
  }>(
    `SELECT id, title, cover_frame_id, sort_order, created_at
     FROM poster_highlights WHERE creator_id = $1
     ORDER BY sort_order ASC`,
    [userId]
  );

  const highlights: Array<Record<string, unknown>> = [];
  for (const h of result.rows) {
    const itemsResult = await db.query<{
      frame_id: string;
      sort_order: number;
      media_url: string;
      media_type: string;
      poster_caption: string;
      caption: string;
      background_color: string | null;
      preview_url: string | null;
      download_url: string | null;
    }>(
      `SELECT phi.frame_id, phi.sort_order, p.media_url, p.media_type, p.poster_caption, p.caption, p.background_color,
              COALESCE(p.poster_url, p.media_url) AS preview_url,
              p.download_media_url AS download_url
       FROM poster_highlight_items phi
       JOIN posters p ON p.id = phi.frame_id
       WHERE phi.highlight_id = $1
       ORDER BY phi.sort_order ASC`,
      [h.id]
    );

    let coverUrl: string | null = null;
    if (h.cover_frame_id) {
      const coverResult = await db.query<{ preview_url: string | null }>(
        `SELECT COALESCE(poster_url, media_url) AS preview_url FROM posters WHERE id = $1 LIMIT 1`,
        [h.cover_frame_id]
      );
      coverUrl = coverResult.rows[0]?.preview_url ?? null;
    }

    highlights.push({
      id: h.id,
      title: h.title,
      coverFrameId: h.cover_frame_id,
      coverUrl,
      sortOrder: h.sort_order,
      createdAt: h.created_at,
      frames: itemsResult.rows.map((r) => ({
        frameId: r.frame_id,
        sortOrder: r.sort_order,
        mediaUrl: r.media_url,
        previewUrl: r.preview_url,
        downloadUrl: r.download_url,
        mediaType: r.media_type,
        caption: r.poster_caption || r.caption,
        backgroundColor: r.background_color,
      })),
    });
  }

  return { items: highlights };
});

// GET /poster-highlights/:highlightId — public. Single-highlight read so a
// viewer deep-link resolves without knowing the owner (both clients
// previously fanned out through the owner's list). Same payload shape as a
// list row, plus creatorId for ownership checks.
app.get('/poster-highlights/:highlightId', async (request, reply) => {
  const paramsSchema = z.object({ highlightId: z.string().min(2).max(120) });
  const { highlightId } = paramsSchema.parse(request.params);

  const h = (
    await db.query<{
      id: string;
      creator_id: string;
      title: string;
      cover_frame_id: string | null;
      sort_order: number;
      created_at: string;
    }>(
      `SELECT id, creator_id, title, cover_frame_id, sort_order, created_at
       FROM poster_highlights WHERE id = $1 LIMIT 1`,
      [highlightId]
    )
  ).rows[0];
  if (!h) {
    reply.code(404);
    return { ok: false, error: 'highlight_not_found' };
  }

  const itemsResult = await db.query<{
    frame_id: string;
    sort_order: number;
    media_url: string;
    media_type: string;
    poster_caption: string;
    caption: string;
    background_color: string | null;
    preview_url: string | null;
    download_url: string | null;
  }>(
    `SELECT phi.frame_id, phi.sort_order, p.media_url, p.media_type, p.poster_caption, p.caption, p.background_color,
            COALESCE(p.poster_url, p.media_url) AS preview_url,
            p.download_media_url AS download_url
     FROM poster_highlight_items phi
     JOIN posters p ON p.id = phi.frame_id
     WHERE phi.highlight_id = $1
     ORDER BY phi.sort_order ASC`,
    [h.id]
  );

  let coverUrl: string | null = null;
  if (h.cover_frame_id) {
    const coverResult = await db.query<{ preview_url: string | null }>(
      `SELECT COALESCE(poster_url, media_url) AS preview_url FROM posters WHERE id = $1 LIMIT 1`,
      [h.cover_frame_id]
    );
    coverUrl = coverResult.rows[0]?.preview_url ?? null;
  }

  return {
    id: h.id,
    creatorId: h.creator_id,
    title: h.title,
    coverFrameId: h.cover_frame_id,
    coverUrl,
    sortOrder: h.sort_order,
    createdAt: h.created_at,
    frames: itemsResult.rows.map((r) => ({
      frameId: r.frame_id,
      sortOrder: r.sort_order,
      mediaUrl: r.media_url,
      previewUrl: r.preview_url,
      downloadUrl: r.download_url,
      mediaType: r.media_type,
      caption: r.poster_caption || r.caption,
      backgroundColor: r.background_color,
    })),
  };
});

// POST /poster-highlights â€” create highlight
app.post('/poster-highlights', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const bodySchema = z.object({
    id: z.string().min(2).max(120),
    title: z.string().trim().min(1).max(40),
    coverFrameId: z.string().min(2).max(120).optional(),
    frameIds: z.array(z.string().min(2).max(120)).min(1),
  });
  const payload = bodySchema.parse(request.body);

  // Verify all frames belong to the creator
  for (const fid of payload.frameIds) {
    const ownerResult = await db.query<{ creator_id: string }>(
      `SELECT creator_id FROM posters WHERE id = $1 LIMIT 1`,
      [fid]
    );
    if (!ownerResult.rowCount || ownerResult.rows[0].creator_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: `Frame ${fid} not owned by creator` };
    }
  }

  if (payload.coverFrameId) {
    const coverOwner = await db.query<{ creator_id: string }>(
      `SELECT creator_id FROM posters WHERE id = $1 LIMIT 1`,
      [payload.coverFrameId]
    );
    if (!coverOwner.rowCount || coverOwner.rows[0].creator_id !== actorUserId) {
      reply.code(403);
      return { ok: false, error: 'Cover frame not owned by creator' };
    }
  }

  await db.query(
    `INSERT INTO poster_highlights (id, creator_id, title, cover_frame_id, sort_order)
     VALUES ($1, $2, $3, $4, 0)`,
    [payload.id, actorUserId, payload.title, payload.coverFrameId ?? null]
  );

  for (let i = 0; i < payload.frameIds.length; i++) {
    await db.query(
      `INSERT INTO poster_highlight_items (highlight_id, frame_id, sort_order)
       VALUES ($1, $2, $3)`,
      [payload.id, payload.frameIds[i], i]
    );
  }

  reply.code(201);
  return { ok: true, highlightId: payload.id };
});

// PATCH /poster-highlights/:highlightId â€” update
app.patch('/poster-highlights/:highlightId', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ highlightId: z.string().min(2).max(120) });
  const { highlightId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({
    title: z.string().trim().min(1).max(40).optional(),
    coverFrameId: z.string().min(2).max(120).optional(),
  });
  const payload = bodySchema.parse(request.body);

  const ownerResult = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM poster_highlights WHERE id = $1 LIMIT 1`,
    [highlightId]
  );
  if (!ownerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Highlight not found' };
  }
  if (ownerResult.rows[0].creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  const updates: string[] = [];
  const values: unknown[] = [];
  let idx = 1;
  if (payload.title !== undefined) {
    updates.push(`title = $${idx++}`);
    values.push(payload.title);
  }
  if (payload.coverFrameId !== undefined) {
    updates.push(`cover_frame_id = $${idx++}`);
    values.push(payload.coverFrameId);
  }
  if (updates.length) {
    values.push(highlightId);
    await db.query(`UPDATE poster_highlights SET ${updates.join(', ')} WHERE id = $${idx}`, values);
  }

  return { ok: true };
});

// DELETE /poster-highlights/:highlightId â€” delete
app.delete('/poster-highlights/:highlightId', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ highlightId: z.string().min(2).max(120) });
  const { highlightId } = paramsSchema.parse(request.params);

  const ownerResult = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM poster_highlights WHERE id = $1 LIMIT 1`,
    [highlightId]
  );
  if (!ownerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Highlight not found' };
  }
  if (ownerResult.rows[0].creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  await db.query(`DELETE FROM poster_highlights WHERE id = $1`, [highlightId]);
  return { ok: true };
});

// POST /poster-highlights/:highlightId/frames â€” add frame
app.post('/poster-highlights/:highlightId/frames', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({ highlightId: z.string().min(2).max(120) });
  const { highlightId } = paramsSchema.parse(request.params);
  const bodySchema = z.object({
    frameId: z.string().min(2).max(120),
  });
  const { frameId } = bodySchema.parse(request.body);

  const ownerResult = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM poster_highlights WHERE id = $1 LIMIT 1`,
    [highlightId]
  );
  if (!ownerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Highlight not found' };
  }
  if (ownerResult.rows[0].creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  const frameOwner = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM posters WHERE id = $1 LIMIT 1`,
    [frameId]
  );
  if (!frameOwner.rowCount || frameOwner.rows[0].creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Frame not owned by creator' };
  }

  const maxOrder = await db.query<{ max_order: number | null }>(
    `SELECT MAX(sort_order) AS max_order FROM poster_highlight_items WHERE highlight_id = $1`,
    [highlightId]
  );
  const nextOrder = (maxOrder.rows[0]?.max_order ?? -1) + 1;

  await db.query(
    `INSERT INTO poster_highlight_items (highlight_id, frame_id, sort_order)
     VALUES ($1, $2, $3)
     ON CONFLICT (highlight_id, frame_id) DO NOTHING`,
    [highlightId, frameId, nextOrder]
  );

  return { ok: true };
});

// DELETE /poster-highlights/:highlightId/frames/:frameId â€” remove frame
app.delete('/poster-highlights/:highlightId/frames/:frameId', async (request, reply) => {
  const actorUserId = resolveAuthenticatedUserId(request);
  const paramsSchema = z.object({
    highlightId: z.string().min(2).max(120),
    frameId: z.string().min(2).max(120),
  });
  const { highlightId, frameId } = paramsSchema.parse(request.params);

  const ownerResult = await db.query<{ creator_id: string }>(
    `SELECT creator_id FROM poster_highlights WHERE id = $1 LIMIT 1`,
    [highlightId]
  );
  if (!ownerResult.rowCount) {
    reply.code(404);
    return { ok: false, error: 'Highlight not found' };
  }
  if (ownerResult.rows[0].creator_id !== actorUserId) {
    reply.code(403);
    return { ok: false, error: 'Forbidden' };
  }

  await db.query(
    `DELETE FROM poster_highlight_items WHERE highlight_id = $1 AND frame_id = $2`,
    [highlightId, frameId]
  );

  return { ok: true };
});
}
