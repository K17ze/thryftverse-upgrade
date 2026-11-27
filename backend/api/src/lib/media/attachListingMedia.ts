import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';

export const listingAttachmentSchema = z.object({
  id: z.string().min(2),
  imageUrl: z.string().url(),
  sortOrder: z.number().int().min(0).default(0),
  mediaWidth: z.number().int().positive().optional(),
  mediaHeight: z.number().int().positive().optional(),
  mediaType: z.enum(['image', 'video']).default('image'),
  finalizationId: z.string().min(2).max(120),
  posterUrl: z.string().url().nullable().optional(),
  blurhash: z.string().min(1).max(200).nullable().optional(),
  focalX: z.number().min(0).max(1).nullable().optional(),
  focalY: z.number().min(0).max(1).nullable().optional(),
});

type ListingAttachment = z.infer<typeof listingAttachmentSchema>;

interface AttachmentFailure {
  status: number;
  error: string;
  code?: string;
  mediaStatus?: string;
}

/** Apply an attachment inside the caller's transaction after locking and authorizing the listing. */
export async function attachListingMedia(
  client: PoolClient,
  listingId: string,
  actorUserId: string,
  payload: ListingAttachment,
  publicationGateEnabled: boolean,
): Promise<AttachmentFailure | null> {
  const finalization = await client.query<{
    public_url: string;
    content_type: string;
    status: string;
    owner_id: string;
    media_asset_id: string | null;
    media_asset_status: string | null;
    canonical_url: string | null;
    asset_blurhash: string | null;
    asset_width: number | null;
    asset_height: number | null;
    asset_focal_x: string | number | null;
    asset_focal_y: string | number | null;
    asset_poster_url: string | null;
  }>(
    `SELECT finalization.public_url, finalization.content_type,
            finalization.status, finalization.owner_id,
            finalization.media_asset_id,
            asset.status AS media_asset_status,
            asset.canonical_url,
            asset.blurhash AS asset_blurhash,
            asset.width AS asset_width,
            asset.height AS asset_height,
            asset.focal_x AS asset_focal_x,
            asset.focal_y AS asset_focal_y,
            asset.metadata->>'posterUrl' AS asset_poster_url
     FROM upload_finalizations finalization
     LEFT JOIN media_assets asset
       ON asset.id = finalization.media_asset_id
     WHERE finalization.id = $1
     LIMIT 1
     FOR UPDATE OF finalization`,
    [payload.finalizationId],
  );
  if (!finalization.rowCount) {
    return { status: 422, error: 'Verified upload finalization not found' };
  }
  const verifiedUpload = finalization.rows[0];
  const mediaPrefix = payload.mediaType === 'video' ? 'video/' : 'image/';
  if (
    verifiedUpload.owner_id !== actorUserId
    || verifiedUpload.status !== 'finalized'
    || (
      verifiedUpload.public_url !== payload.imageUrl
      && verifiedUpload.canonical_url !== payload.imageUrl
    )
    || !verifiedUpload.content_type.startsWith(mediaPrefix)
  ) {
    return { status: 422, error: 'Listing media does not match the verified upload' };
  }
  if (
    publicationGateEnabled
    && (
      verifiedUpload.media_asset_status !== 'published'
      || !verifiedUpload.canonical_url
    )
  ) {
    return {
      status: 409,
      error: 'Listing media is still being processed or moderated',
      code: 'MEDIA_NOT_PUBLISHED',
      mediaStatus: verifiedUpload.media_asset_status ?? 'missing',
    };
  }
  const resolvedMediaUrl = publicationGateEnabled
    ? verifiedUpload.canonical_url
    : verifiedUpload.public_url;

  const attached = await client.query<{ id: string }>(
    `
      INSERT INTO listing_images (
        id, listing_id, image_url, sort_order, media_width, media_height,
        media_type, poster_url, blurhash, focal_x, focal_y
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      ON CONFLICT (id) DO UPDATE
      SET image_url = EXCLUDED.image_url,
          sort_order = EXCLUDED.sort_order,
          media_width = EXCLUDED.media_width,
          media_height = EXCLUDED.media_height,
          media_type = EXCLUDED.media_type,
          poster_url = EXCLUDED.poster_url,
          blurhash = EXCLUDED.blurhash,
          focal_x = EXCLUDED.focal_x,
          focal_y = EXCLUDED.focal_y
      WHERE listing_images.listing_id = EXCLUDED.listing_id
      RETURNING id
    `,
    [
      payload.id,
      listingId,
      resolvedMediaUrl,
      payload.sortOrder,
      // Prefer processor-measured dimensions (post-EXIF-orientation) over
      // the client-declared values — the client reports the file's raw
      // dims, which flip portrait↔landscape when orientation is baked in.
      verifiedUpload.asset_width ?? payload.mediaWidth ?? null,
      verifiedUpload.asset_height ?? payload.mediaHeight ?? null,
      payload.mediaType,
      // Prefer the client-supplied poster (e.g. a cover frame the client
      // rendered) but fall back to the pipeline-generated poster still —
      // without it a video listing's `uri` is an m3u8 playlist no image
      // context can render.
      payload.posterUrl ?? verifiedUpload.asset_poster_url ?? null,
      // Backfill the blurhash the media pipeline computed — the client
      // never holds it because processing finishes after upload.
      payload.blurhash ?? verifiedUpload.asset_blurhash ?? null,
      payload.focalX ?? (verifiedUpload.asset_focal_x == null ? null : Number(verifiedUpload.asset_focal_x)),
      payload.focalY ?? (verifiedUpload.asset_focal_y == null ? null : Number(verifiedUpload.asset_focal_y)),
    ],
  );
  if (!attached.rowCount) {
    return { status: 409, error: 'Media attachment ID belongs to another listing' };
  }

  await client.query(
    `UPDATE upload_finalizations
     SET scope = 'listing_media',
         scope_ref_id = $2,
         updated_at = NOW()
     WHERE id = $1`,
    [payload.finalizationId, listingId],
  );
  if (
    verifiedUpload.media_asset_id
    && verifiedUpload.media_asset_status === 'published'
  ) {
    await client.query(
      `INSERT INTO media_bindings (
         id, media_asset_id, owner_id, target_type,
         target_ref_id, role, sort_order
       )
       VALUES ($1, $2, $3, 'listing', $4, $5, $6)
       ON CONFLICT (media_asset_id, target_type, target_ref_id, role)
       DO UPDATE SET removed_at = NULL, sort_order = EXCLUDED.sort_order`,
      [
        `mbind_${crypto.randomUUID()}`,
        verifiedUpload.media_asset_id,
        actorUserId,
        listingId,
        payload.mediaType,
        payload.sortOrder,
      ],
    );
  }
  return null;
}
