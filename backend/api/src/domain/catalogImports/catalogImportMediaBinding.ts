/**
 * Catalogue Import — Publication-Time Media Binding
 *
 * Binds the media the import saga already ingested to the draft listing the
 * publication saga creates, so a published import is not a text-only listing
 * the seller must re-attach everything for.
 *
 * Binding grammar (reused verbatim from the canonical upload pipeline —
 * `lib/media/attachListingMedia.ts` and the clone path in `lib/listingClone.ts`):
 *   - one `listing_images` row per media (deterministic `limg_<media row id>`),
 *   - one `media_bindings` row per PUBLISHED asset, upserted on
 *     (media_asset_id, target_type='listing', target_ref_id, role),
 *   - the finalization re-scoped to `scope='listing_media'` +
 *     `scope_ref_id=<listing id>`,
 *   - the first bound image (sort_order 0) becomes `listings.image_url` —
 *     the cover convention the composer's coverMediaId flow uses.
 *
 * Fail-closed eligibility — a media row binds ONLY when it is genuinely ready:
 *   1. `catalog_import_media.fetch_status = 'verified'` — the saga's own
 *      receipt that bytes were fetched, checksummed and uploaded
 *      (catalogImportMediaHandler);
 *   2. the linked `upload_finalizations` row exists and is `'finalized'`;
 *   3. the finalization is owned by the listing's seller;
 *   4. the linked `media_assets` row exists and its lifecycle status is not
 *      terminal/condemned (deleted/revoked/rejected/processing_failed/
 *      quarantined — the same filter listingClone applies);
 *   5. the sniffed content type is image/* or video/*;
 *   6. when the production publication gate is on, the asset must be
 *      `'published'` with a `canonical_url` — identical to the gate
 *      attachListingMedia enforces. Unpublished media is skipped, never
 *      bound to a raw pre-moderation URL.
 *
 * Anything that fails a rule is skipped: the listing publishes text-only
 * (or with the subset that qualified) and the receipt reports the skip. No
 * broken image reference is ever written.
 *
 * Provenance (auditable chain, no extra columns needed — the ids are
 * deterministic, minted by catalogImportMediaHandler):
 *   listing_images.id `limg_<cam id>` → media_bindings.media_asset_id
 *   `masset_<cam id>` → media_assets → upload_finalizations `ufin_<cam id>`
 *   → catalog_import_media.import_item_id (the source row).
 *
 * Replay safety: the deterministic listing_images id plus ON CONFLICT
 * upserts mean re-running the binding for the same listing converges on the
 * same rows instead of duplicating them.
 */

import crypto from 'node:crypto';
import type { PoolClient } from 'pg';
import { logger } from '../../lib/logger.js';

export interface ImportMediaBindingSummary {
  /** Rows bound to listing_images (and media_bindings when published). */
  boundCount: number;
  /** Verified-or-not rows deliberately skipped — honest text-only residue. */
  skippedCount: number;
  /** Cover URL written to listings.image_url, or null when nothing bound. */
  coverImageUrl: string | null;
}

interface MediaCandidateRow {
  media_id: string;
  position: number;
  fetch_status: string;
  import_width: number | null;
  import_height: number | null;
  sniffed_mime_type: string | null;
  finalization_id: string | null;
  finalization_status: string | null;
  public_url: string | null;
  finalization_owner_id: string | null;
  content_type: string | null;
  asset_id: string | null;
  asset_status: string | null;
  canonical_url: string | null;
  media_kind: string | null;
  asset_width: number | null;
  asset_height: number | null;
  blurhash: string | null;
  focal_x: string | number | null;
  focal_y: string | number | null;
  poster_url: string | null;
}

/** Asset lifecycle verdicts that must never be resurrected onto a listing. */
const CONDEMNED_ASSET_STATUSES = new Set([
  'deleted',
  'revoked',
  'rejected',
  'processing_failed',
  'quarantined',
]);

function mediaTypeFor(contentType: string | null): 'image' | 'video' | null {
  if (!contentType) return null;
  if (contentType.startsWith('image/')) return 'image';
  if (contentType.startsWith('video/')) return 'video';
  return null;
}

/**
 * Bind an import item's ingested media to a freshly created draft listing.
 * Must run inside the caller's transaction, after the listing INSERT
 * (listing_images.listing_id has an FK to listings).
 *
 * @param publicationGateEnabled — pass `config.mediaPublicationGateEnabled`;
 *   when true only processed+published assets bind, via their canonical URL
 *   (the same gate the client attach path enforces).
 */
export async function bindImportedMediaToDraft(
  client: PoolClient,
  listingId: string,
  itemUserId: string,
  importItemId: string,
  publicationGateEnabled: boolean,
): Promise<ImportMediaBindingSummary> {
  const candidates = await client.query<MediaCandidateRow>(
    `SELECT m.id AS media_id,
            m.position,
            m.fetch_status,
            m.width  AS import_width,
            m.height AS import_height,
            m.sniffed_mime_type,
            f.id                AS finalization_id,
            f.status            AS finalization_status,
            f.public_url,
            f.owner_id          AS finalization_owner_id,
            COALESCE(f.content_type, m.sniffed_mime_type) AS content_type,
            a.id                AS asset_id,
            a.status            AS asset_status,
            a.canonical_url,
            a.media_kind,
            a.width  AS asset_width,
            a.height AS asset_height,
            a.blurhash,
            a.focal_x,
            a.focal_y,
            a.metadata->>'posterUrl' AS poster_url
     FROM catalog_import_media m
     LEFT JOIN upload_finalizations f ON f.id = m.finalization_id
     LEFT JOIN media_assets a ON a.id = m.media_asset_id
     WHERE m.import_item_id = $1
     ORDER BY m.position ASC, m.id ASC`,
    [importItemId],
  );

  let boundCount = 0;
  let skippedCount = 0;
  let coverImageUrl: string | null = null;

  for (const row of candidates.rows) {
    const mediaType = mediaTypeFor(row.content_type);
    const eligible =
      row.fetch_status === 'verified'
      && row.finalization_status === 'finalized'
      && row.finalization_owner_id === itemUserId
      && row.asset_id !== null
      && (row.asset_status === null || !CONDEMNED_ASSET_STATUSES.has(row.asset_status))
      && row.asset_status !== null // no authoritative asset row — not ready
      && mediaType !== null
      && row.public_url !== null
      && (
        !publicationGateEnabled
        || (row.asset_status === 'published' && row.canonical_url !== null)
      );

    if (!eligible) {
      skippedCount += 1;
      logger.info(
        { importItemId, mediaId: row.media_id, fetchStatus: row.fetch_status, assetStatus: row.asset_status },
        'catalogImport.mediaBinding.skipped',
      );
      continue;
    }

    // Canonical delivery URL — identical resolution to attachListingMedia:
    // gated environments serve the processed canonical URL, dev/test the
    // verified public URL.
    const imageUrl = publicationGateEnabled
      ? (row.canonical_url as string)
      : (row.public_url as string);

    const attached = await client.query<{ id: string }>(
      `INSERT INTO listing_images (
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
       RETURNING id`,
      [
        // Deterministic id — provenance link back to the import media row
        // and replay safety.
        `limg_${row.media_id}`,
        listingId,
        imageUrl,
        boundCount,
        row.asset_width ?? row.import_width ?? null,
        row.asset_height ?? row.import_height ?? null,
        mediaType,
        row.poster_url,
        row.blurhash,
        row.focal_x == null ? null : Number(row.focal_x),
        row.focal_y == null ? null : Number(row.focal_y),
      ],
    );
    if (!attached.rowCount) {
      // Deterministic id collision across listings is impossible by
      // construction; a rowCount of 0 would mean the row belongs to another
      // listing. Fail closed — skip rather than re-point someone's media.
      skippedCount += 1;
      logger.warn(
        { importItemId, mediaId: row.media_id, listingId },
        'catalogImport.mediaBinding.idCollisionSkipped',
      );
      continue;
    }

    // media_bindings only for published assets — the same rule
    // attachListingMedia enforces. The projection joins bindings to resolve
    // the derivative ladder; a pre-publication asset has no ladder yet.
    if (row.asset_id && row.asset_status === 'published') {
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
          row.asset_id,
          itemUserId,
          listingId,
          mediaType,
          boundCount,
        ],
      );
    }

    // Re-scope the finalization to the listing — the attach-pipeline grammar
    // for media whose delivery target is now this listing. The import-side
    // provenance stays intact via catalog_import_media.finalization_id.
    if (row.finalization_id) {
      await client.query(
        `UPDATE upload_finalizations
         SET scope = 'listing_media',
             scope_ref_id = $2,
             updated_at = NOW()
         WHERE id = $1`,
        [row.finalization_id, listingId],
      );
    }

    if (boundCount === 0) {
      coverImageUrl = imageUrl;
    }
    boundCount += 1;
  }

  // Cover convention: the first bound image (sort_order 0) becomes
  // listings.image_url — the same column the composer's cover flow writes.
  if (coverImageUrl) {
    await client.query(
      `UPDATE listings
       SET image_url = $2, updated_at = NOW()
       WHERE id = $1 AND image_url IS NULL`,
      [listingId, coverImageUrl],
    );
  }

  return { boundCount, skippedCount, coverImageUrl };
}