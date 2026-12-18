import crypto from 'node:crypto';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { claimAnalyticsWindow, viewerDedupeKey } from '../lib/analyticsDedupe.js';
// A moodboard-type poster exposes its board's data — the board read policy
// (the shared private-profile gate + the board's own visibility +
// membership) must hold here too, or the poster is a side door around a
// private profile. The board's ITEMS ride the same re-resolve seam every
// /moodboards read runs (the moodboard routes' item-read mapping, imported
// — not copied): a look source that has since been deleted or downgraded
// below the viewer's tier degrades honestly instead of leaking its
// add-time snapshot.
import { canViewPrivateSocialContent } from '../lib/socialPrivacyGate.js';
import {
  MOODBOARD_ITEM_SELECT_COLUMNS,
  mapItem as mapMoodboardItem,
  resolveLookSourcesFor,
  type MoodboardItemRow,
} from './moodboards.js';

type PosterRouteDependencies = {
  app: FastifyInstance;
  db: Pool;
  resolveAuthenticatedUserId: (request: FastifyRequest) => string;
};

const posterIdParamsSchema = z.object({ posterId: z.string().min(2).max(120) });

const tagParamsSchema = z.object({
  posterId: z.string().min(2).max(120),
  tagId: z.string().min(2).max(120),
});

const createPosterBodySchema = z.object({
  id: z.string().min(2).max(120),
  mediaUrl: z.string().url().min(3).optional(),
  mediaFinalizationId: z.string().trim().max(120).optional(),
  caption: z.string().max(2200).default(''),
  textOverlay: z.record(z.unknown()).optional(),
  backgroundColor: z.string().max(30).optional(),
  layout: z.string().max(30).default('single'),
  status: z.enum(['draft', 'published', 'archived']).default('published'),
  expiryHours: z.number().int().min(1).max(720).default(24),
  contentType: z.enum(['media', 'moodboard']).default('media'),
  moodboardId: z.string().min(2).max(120).optional(),
});

const listPostersQuerySchema = z.object({
  creatorId: z.string().optional(),
  status: z.enum(['draft', 'published', 'archived']).optional(),
  limit: z.coerce.number().int().min(1).max(120).default(40),
});

const createTagBodySchema = z.object({
  id: z.string().min(2).max(120).optional(),
  listingId: z.string().max(120).optional(),
  label: z.string().max(200).default(''),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
});

type PosterRow = {
  id: string;
  creator_id: string;
  media_url: string;
  caption: string;
  text_overlay: string | null;
  background_color: string | null;
  layout: string;
  status: string;
  expiry_hours: number;
  created_at: string;
  content_type: string;
  moodboard_id: string | null;
  media_type: string | null;
  poster_url: string | null;
  download_media_url: string | null;
};

const mapPosterRow = (row: PosterRow) => ({
  id: row.id,
  creatorId: row.creator_id,
  mediaUrl: row.media_url,
  mediaType: row.media_type,
  posterUrl: row.poster_url,
  downloadUrl: row.download_media_url,
  caption: row.caption,
  textOverlay: row.text_overlay
    ? (typeof row.text_overlay === 'string' ? JSON.parse(row.text_overlay) : row.text_overlay)
    : null,
  backgroundColor: row.background_color,
  layout: row.layout,
  status: row.status,
  expiryHours: row.expiry_hours,
  createdAt: row.created_at,
  contentType: row.content_type,
  moodboardId: row.moodboard_id,
});

const POSTER_SELECT_COLUMNS = `
  id, creator_id, media_url, caption, text_overlay, background_color, layout, status, expiry_hours, created_at, content_type, moodboard_id, media_type, poster_url, download_media_url
`;

/**
 * Register poster routes on the Fastify instance:
 *   POST   /posters                              — create/upsert a poster
 *   GET    /posters                              — list posters
 *   GET    /posters/:posterId                    — poster detail
 *   DELETE /posters/:posterId                    — delete a poster (owner/admin)
 *   POST   /posters/:posterId/tags               — add a product tag
 *   GET    /posters/:posterId/tags               — list product tags
 *   DELETE /posters/:posterId/tags/:tagId        — remove a product tag (owner/admin)
 *   POST   /posters/:posterId/tags/:tagId/click  — record a product tag click (public)
 */
export const registerPosterRoutes = ({ app, db, resolveAuthenticatedUserId }: PosterRouteDependencies): void => {
  app.post('/posters', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const payload = createPosterBodySchema.parse(request.body);

    let mediaUrl = payload.mediaUrl;
    let moodboardId: string | null = null;
    let posterUrl: string | null = null;
    let downloadMediaUrl: string | null = null;
    let mediaType: string | null = null;

    if (payload.contentType === 'moodboard') {
      if (!payload.moodboardId) {
        reply.code(400);
        return { ok: false, error: 'moodboardId required for moodboard content' };
      }

      const boardResult = await db.query<{
        id: string;
        creator_id: string;
        deleted_at: string | null;
      }>(
        `SELECT id, creator_id, deleted_at FROM moodboards WHERE id = $1`,
        [payload.moodboardId]
      );
      const board = boardResult.rows[0];
      if (!board || board.deleted_at) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      if (board.creator_id !== actorUserId) {
        const membershipResult = await db.query(
          `SELECT 1 FROM moodboard_members WHERE board_id = $1 AND user_id = $2 AND state = 'active'`,
          [payload.moodboardId, actorUserId]
        );
        if (!membershipResult.rowCount) {
          reply.code(403);
          return { ok: false, error: 'Forbidden' };
        }
      }

      moodboardId = payload.moodboardId;
      mediaUrl = '';
    } else {
      if (payload.mediaFinalizationId) {
        const finalization = await db.query<{
          owner_id: string;
          status: string;
          public_url: string;
          content_type: string;
          canonical_url: string | null;
          asset_poster_url: string | null;
        }>(
          `SELECT f.owner_id, f.status, f.public_url, f.content_type,
                  asset.canonical_url,
                  asset.metadata->>'posterUrl' AS asset_poster_url
           FROM upload_finalizations f
           LEFT JOIN media_assets asset ON asset.id = f.media_asset_id
           WHERE f.id = $1
           LIMIT 1`,
          [payload.mediaFinalizationId]
        );
        const receipt = finalization.rows[0];
        if (
          !receipt
          || receipt.owner_id !== actorUserId
          || receipt.status !== 'finalized'
        ) {
          reply.code(422);
          return {
            ok: false,
            error: 'Media finalization receipt could not be verified',
            code: 'MEDIA_RECEIPT_MISMATCH',
          };
        }
        // Prefer the canonical (processed) URL — for video this is the HLS
        // master playlist; the progressive upload stays as downloadMediaUrl.
        mediaUrl = receipt.canonical_url ?? receipt.public_url;
        mediaType = receipt.content_type.startsWith('video/') ? 'video' : 'image';
        if (mediaType === 'video') {
          posterUrl = receipt.asset_poster_url;
          downloadMediaUrl = receipt.public_url;
        }
      } else {
        // Media posters must be backed by an upload receipt this actor owns.
        // A bare client-supplied URL has no provenance (any host, any
        // content, no moderation scan), so it is refused rather than stored.
        reply.code(422);
        return {
          ok: false,
          error: 'mediaFinalizationId is required for media posters',
          code: 'MEDIA_RECEIPT_REQUIRED',
        };
      }

      if (!mediaUrl) {
        reply.code(422);
        return { ok: false, error: 'Media finalization receipt has no URL', code: 'MEDIA_RECEIPT_MISMATCH' };
      }
    }

    const upsert = await db.query(
      `
        INSERT INTO posters (id, creator_id, media_url, caption, text_overlay, background_color, layout, status, expiry_hours, content_type, moodboard_id, media_type, poster_url, download_media_url)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        ON CONFLICT (id) DO UPDATE
        SET media_url = EXCLUDED.media_url,
            caption = EXCLUDED.caption,
            text_overlay = EXCLUDED.text_overlay,
            background_color = EXCLUDED.background_color,
            layout = EXCLUDED.layout,
            status = EXCLUDED.status,
            expiry_hours = EXCLUDED.expiry_hours,
            content_type = EXCLUDED.content_type,
            moodboard_id = EXCLUDED.moodboard_id,
            media_type = EXCLUDED.media_type,
            poster_url = EXCLUDED.poster_url,
            download_media_url = EXCLUDED.download_media_url
        -- A client-chosen id must never let one creator overwrite another's poster.
        WHERE posters.creator_id = EXCLUDED.creator_id
      `,
      [
        payload.id,
        actorUserId,
        mediaUrl,
        payload.caption,
        payload.textOverlay ? JSON.stringify(payload.textOverlay) : null,
        payload.backgroundColor ?? null,
        payload.layout,
        payload.status,
        payload.expiryHours,
        payload.contentType,
        moodboardId,
        mediaType,
        posterUrl,
        downloadMediaUrl,
      ]
    );

    if (!upsert.rowCount) {
      reply.code(409);
      return { ok: false, error: 'Poster id is already in use', code: 'POSTER_ID_CONFLICT' };
    }

    if (moodboardId) {
      await db.query(
        `UPDATE moodboards SET published_poster_id = $1 WHERE id = $2`,
        [payload.id, moodboardId]
      );
    }

    reply.code(201);
    return { ok: true, posterId: payload.id };
  });

  app.get('/posters', async (request) => {
    const params = listPostersQuerySchema.parse(request.query ?? {});

    const conditions: string[] = ['1 = 1'];
    const args: unknown[] = [];

    if (params.creatorId) {
      conditions.push(`creator_id = $${args.length + 1}`);
      args.push(params.creatorId);
    }

    /* Drafts and archives are the creator's private working state. Only the
       owner (or an admin) may filter them out — everyone else, including a
       caller who omits creatorId, only ever sees published frames. */
    const viewerId = request.authUser?.userId ?? null;
    const isAdmin = request.authUser?.role === 'admin';
    const canSeeNonPublished = isAdmin || (params.creatorId !== undefined && params.creatorId === viewerId);
    const status = canSeeNonPublished ? params.status ?? 'published' : 'published';
    conditions.push(`status = $${args.length + 1}`);
    args.push(status);

    const result = await db.query<PosterRow>(
      `
        SELECT ${POSTER_SELECT_COLUMNS}
        FROM posters
        WHERE ${conditions.join(' AND ')}
        ORDER BY created_at DESC
        LIMIT $${args.length + 1}
      `,
      [...args, params.limit]
    );

    return {
      items: result.rows.map(mapPosterRow),
    };
  });

  app.get('/posters/:posterId', async (request, reply) => {
    const { posterId } = posterIdParamsSchema.parse(request.params);

    const result = await db.query<PosterRow>(
      `
        SELECT ${POSTER_SELECT_COLUMNS}
        FROM posters
        WHERE id = $1
        LIMIT 1
      `,
      [posterId]
    );

    if (!result.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Poster not found' };
    }

    const poster = result.rows[0];
    const viewerId = request.authUser?.userId ?? null;
    if (
      poster.status !== 'published' &&
      poster.creator_id !== viewerId &&
      request.authUser?.role !== 'admin'
    ) {
      reply.code(404);
      return { ok: false, error: 'Poster not found' };
    }

    return {
      ok: true,
      poster: mapPosterRow(poster),
    };
  });

  // GET /posters/:posterId/moodboard — full moodboard data for a moodboard-type poster
  app.get<{ Params: { posterId: string } }>(
    '/posters/:posterId/moodboard',
    async (request, reply) => {
      const { posterId } = posterIdParamsSchema.parse(request.params);

      const posterResult = await db.query<{ content_type: string; moodboard_id: string | null }>(
        `SELECT content_type, moodboard_id FROM posters WHERE id = $1 LIMIT 1`,
        [posterId]
      );
      if (!posterResult.rowCount) {
        reply.code(404);
        return { ok: false, error: 'Poster not found' };
      }
      const poster = posterResult.rows[0];
      if (poster.content_type !== 'moodboard' || !poster.moodboard_id) {
        reply.code(400);
        return { ok: false, error: 'Poster is not moodboard content' };
      }

      // Fetch the moodboard with the access inputs the read policy needs:
      // the board's own visibility, the creator's private-profile flag and
      // the viewer's follow edge + membership.
      const viewerUserId = request.authUser?.userId ?? null;
      const boardResult = await db.query<{
        id: string; creator_id: string; title: string; description: string;
        theme: string; visibility: string; cover_image_url: string; revision: number;
        deleted_at: string | null;
        creator_private: boolean | null;
        viewer_follows_creator: boolean;
        viewer_role: string | null;
      }>(
        `SELECT m.id, m.creator_id, m.title, m.description, m.theme, m.visibility,
                m.cover_image_url, m.revision, m.deleted_at,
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
         WHERE m.id = $1 LIMIT 1`,
        [poster.moodboard_id, viewerUserId]
      );
      if (!boardResult.rowCount || boardResult.rows[0].deleted_at) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }
      const board = boardResult.rows[0];

      // The board access policy, same legs as every other board read: owner,
      // active member, else the private-profile gate (a private profile hides
      // its boards from non-followers) and the board's own public tier.
      // Gated content answers the honest 404 the moodboard detail returns.
      const isOwner = Boolean(viewerUserId) && board.creator_id === viewerUserId;
      const gatePasses = canViewPrivateSocialContent({
        isSelf: false,
        privateProfile: board.creator_private !== false,
        isFollowing: board.viewer_follows_creator,
      });
      const accessible =
        isOwner ||
        Boolean(board.viewer_role) ||
        (board.visibility === 'public' && gatePasses);
      if (!accessible) {
        reply.code(404);
        return { ok: false, error: 'Moodboard not found' };
      }

      // The board's items — the FULL item-read seam, not a raw snapshot:
      // look sources re-resolve through the one visibility policy
      // (resolveLookSourcesFor + mapMoodboardItem, exported by the moodboard
      // routes), so a look that has since been deleted or downgraded below
      // this viewer's tier degrades honestly — empty media +
      // sourceUnavailable — instead of leaking its add-time media URL.
      const itemsResult = await db.query<MoodboardItemRow>(
        `SELECT ${MOODBOARD_ITEM_SELECT_COLUMNS}
         FROM moodboard_items
         WHERE moodboard_id = $1 AND deleted_at IS NULL
         ORDER BY sort_order ASC`,
        [board.id]
      );
      const lookSources = await resolveLookSourcesFor(db, itemsResult.rows, viewerUserId);

      return {
        ok: true,
        moodboard: {
          id: board.id,
          creatorId: board.creator_id,
          title: board.title,
          description: board.description,
          theme: board.theme,
          visibility: board.visibility,
          coverImage: board.cover_image_url,
          revision: board.revision,
          items: itemsResult.rows.map((row) => {
            const item = mapMoodboardItem(row, lookSources);
            return {
              id: item.id,
              listingId: row.listing_id,
              // This wire's single media field, carrying the live media
              // decision: the image URL for images, the playable URL for
              // videos; EMPTY when the look source is gone or invisible to
              // this viewer (sourceUnavailable) — never the snapshot URL.
              mediaUrl: item.videoUri || item.imageUri,
              title: item.title,
              priceGbp: item.price,
              positionX: item.position.x,
              positionY: item.position.y,
              rotation: item.position.rotation,
              scale: item.position.scale,
              sortOrder: row.sort_order,
              sourceUnavailable: item.sourceUnavailable,
            };
          }),
        },
      };
    }
  );

  app.delete('/posters/:posterId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { posterId } = posterIdParamsSchema.parse(request.params);

    const ownerResult = await db.query<{ creator_id: string }>(
      `SELECT creator_id FROM posters WHERE id = $1 LIMIT 1`,
      [posterId]
    );

    const owner = ownerResult.rows[0];
    if (!owner) {
      reply.code(404);
      return { ok: false, error: 'Poster not found' };
    }

    if (owner.creator_id !== actorUserId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden' };
    }

    await db.query(`DELETE FROM posters WHERE id = $1`, [posterId]);
    return { ok: true };
  });

  // ── Poster product tags (shoppable pins) ────────────────────────────────

  // POST /posters/:posterId/tags — add a product tag to a poster
  app.post('/posters/:posterId/tags', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { posterId } = posterIdParamsSchema.parse(request.params);
    const payload = createTagBodySchema.parse(request.body);

    const ownerResult = await db.query<{ creator_id: string }>(
      `SELECT creator_id FROM posters WHERE id = $1 LIMIT 1`,
      [posterId]
    );
    if (!ownerResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Poster not found' };
    }
    if (ownerResult.rows[0].creator_id !== actorUserId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden' };
    }

    const tagId = payload.id ?? `${posterId}_tag_${crypto.randomUUID()}`;
    await db.query(
      `INSERT INTO poster_tags (id, poster_id, listing_id, label, x, y)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (id) DO UPDATE
       SET poster_id = EXCLUDED.poster_id,
           listing_id = EXCLUDED.listing_id,
           label = EXCLUDED.label,
           x = EXCLUDED.x,
           y = EXCLUDED.y`,
      [tagId, posterId, payload.listingId ?? null, payload.label, payload.x, payload.y]
    );

    reply.code(201);
    return { ok: true, tagId };
  });

  // GET /posters/:posterId/tags — list product tags for a poster
  app.get('/posters/:posterId/tags', async (request) => {
    const { posterId } = posterIdParamsSchema.parse(request.params);

    const result = await db.query<{
      id: string;
      poster_id: string;
      listing_id: string | null;
      label: string;
      x: string;
      y: string;
      click_count: number;
      last_clicked_at: string | null;
      created_at: string;
    }>(
      `SELECT id, poster_id, listing_id, label, x, y, click_count, last_clicked_at, created_at
       FROM poster_tags
       WHERE poster_id = $1
       ORDER BY created_at ASC`,
      [posterId]
    );

    return {
      items: result.rows.map((row) => ({
        id: row.id,
        posterId: row.poster_id,
        listingId: row.listing_id,
        label: row.label,
        x: Number(row.x),
        y: Number(row.y),
        clickCount: row.click_count,
        lastClickedAt: row.last_clicked_at,
        createdAt: row.created_at,
      })),
    };
  });

  // DELETE /posters/:posterId/tags/:tagId — remove a product tag
  app.delete('/posters/:posterId/tags/:tagId', async (request, reply) => {
    const actorUserId = resolveAuthenticatedUserId(request);
    const { posterId, tagId } = tagParamsSchema.parse(request.params);

    const ownerResult = await db.query<{ creator_id: string }>(
      `SELECT creator_id FROM posters WHERE id = $1 LIMIT 1`,
      [posterId]
    );
    if (!ownerResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Poster not found' };
    }
    if (ownerResult.rows[0].creator_id !== actorUserId && request.authUser?.role !== 'admin') {
      reply.code(403);
      return { ok: false, error: 'Forbidden' };
    }

    await db.query(`DELETE FROM poster_tags WHERE id = $1 AND poster_id = $2`, [tagId, posterId]);
    return { ok: true };
  });

  // POST /posters/:posterId/tags/:tagId/click — record a product tag click (public)
  //
  // click_count is a creator demand signal, so the counter is only
  // incremented for a genuinely counted event. Contract (documented,
  // honest — `recorded` tells the caller whether THIS call incremented):
  //   { ok: true, recorded: true }                    — counted this call
  //   { ok: true, recorded: false, reason: 'deduped' } — same viewer inside
  //       the 24h window (lib/analyticsDedupe.ts); counter untouched
  //   { ok: true, recorded: false, reason: 'self_click' } — the poster's own
  //       creator clicking their tag is not buyer demand
  // Viewer identity: authed → user id; anonymous → hashed IP bucket (the
  // only honest bound without a viewer identity). See analyticsDedupe.ts.
  app.post('/posters/:posterId/tags/:tagId/click', async (request, reply) => {
    const { posterId, tagId } = tagParamsSchema.parse(request.params);
    const actorUserId = (request as { authUser?: { userId?: string } }).authUser?.userId;

    // Resolve the tag AND its poster's creator in one read: existence for
    // the 404, creator for the self-click skip.
    const tagResult = await db.query<{ creator_id: string }>(
      `SELECT p.creator_id
       FROM poster_tags t
       JOIN posters p ON p.id = t.poster_id
       WHERE t.id = $1 AND t.poster_id = $2
       LIMIT 1`,
      [tagId, posterId]
    );
    if (!tagResult.rowCount) {
      reply.code(404);
      return { ok: false, error: 'Tag not found' };
    }

    // A creator tapping their own tag is not demand — skip, same rule the
    // listing view endpoint applies to self-views.
    if (actorUserId && tagResult.rows[0].creator_id === actorUserId) {
      return { ok: true, recorded: false, reason: 'self_click' };
    }

    const viewerKey = viewerDedupeKey(
      actorUserId,
      request.ip,
      request.headers['x-forwarded-for'],
    );
    const counted = await claimAnalyticsWindow(db, {
      viewerKey,
      subjectType: 'poster_tag_click',
      subjectId: tagId,
    });

    if (!counted) {
      // Deduped is not a failure — the endpoint succeeded; the counter
      // simply did not move. Reported honestly instead of a blanket true.
      return { ok: true, recorded: false, reason: 'deduped' };
    }

    await db.query(
      `UPDATE poster_tags
       SET click_count = click_count + 1,
           last_clicked_at = NOW()
       WHERE id = $1 AND poster_id = $2`,
      [tagId, posterId]
    );

    return { ok: true, recorded: true };
  });
};
