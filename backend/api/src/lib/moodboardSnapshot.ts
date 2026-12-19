import type { Pool, PoolClient } from 'pg';

/**
 * Moodboard version snapshots — the single source of truth for the shape a
 * `moodboard_versions` row carries and for reading a board's current state
 * into that shape.
 *
 * Three call sites build a snapshot, and they must all produce the SAME
 * document or a restore would silently drop a field one path captured and
 * another did not:
 *   - the manual version route (POST /moodboards/:id/versions),
 *   - the restore route's pre-restore checkpoint (wave 87),
 *   - the publish route's first-publish checkpoint (wave 87).
 *
 * A snapshot is a full content copy, not an op-log position: the op log
 * (`moodboard_operations`) already records every edit; a version is a named
 * checkpoint of the board's rendered state at one revision.
 */

export type MoodboardSnapshotItem = {
  id: string;
  listingId: string | null;
  // Added by migration 318; optional so snapshots taken before the column
  // set existed still restore cleanly.
  sourceType?: string | null;
  sourceLookId?: string | null;
  mediaAssetId?: string | null;
  mediaType?: string | null;
  mediaUrl: string;
  posterUrl?: string | null;
  title: string;
  priceGbp: string | number;
  caption?: string | null;
  aspectRatio?: string | number | null;
  positionX: string | number;
  positionY: string | number;
  rotation: string | number;
  scale: string | number;
  sortOrder: number;
};

export type MoodboardSnapshot = {
  title: string;
  description: string;
  theme: string;
  visibility: string;
  items: MoodboardSnapshotItem[] | null;
};

const SNAPSHOT_SELECT_SQL = `
  SELECT jsonb_build_object(
    'title', m.title,
    'description', m.description,
    'theme', m.theme,
    'visibility', m.visibility,
    'items', (
      SELECT jsonb_agg(jsonb_build_object(
        'id', mi.id,
        'listingId', mi.listing_id,
        'sourceType', mi.source_type,
        'sourceLookId', mi.source_look_id,
        'mediaAssetId', mi.media_asset_id,
        'mediaType', mi.media_type,
        'mediaUrl', mi.media_url,
        'posterUrl', mi.poster_url,
        'title', mi.title,
        'priceGbp', mi.price_gbp,
        'caption', mi.caption,
        'aspectRatio', mi.aspect_ratio,
        'positionX', mi.position_x,
        'positionY', mi.position_y,
        'rotation', mi.rotation,
        'scale', mi.scale,
        'sortOrder', mi.sort_order
      ) ORDER BY mi.sort_order)
      FROM moodboard_items mi
      WHERE mi.moodboard_id = m.id AND mi.deleted_at IS NULL
    )
  ) AS snapshot
  FROM moodboards m
  WHERE m.id = $1`;

/**
 * Read the board's current live state as a version snapshot. Returns null
 * when the board does not exist (the caller decides whether that is a 404
 * or a skipped checkpoint — an auto-checkpoint never fails a publish).
 */
export async function buildMoodboardSnapshot(
  db: Pool | PoolClient,
  moodboardId: string,
): Promise<MoodboardSnapshot | null> {
  const result = await db.query<{ snapshot: MoodboardSnapshot }>(
    SNAPSHOT_SELECT_SQL,
    [moodboardId],
  );
  return result.rows[0]?.snapshot ?? null;
}

/**
 * Insert an automatic version checkpoint. (board_id, revision) is unique and
 * a version already standing at the current revision IS the current state
 * (every board write bumps the revision), so the checkpoint is already
 * preserved and the insert skips rather than duplicating or relabelling it.
 * The manual version route keeps its own INSERT — it needs RETURNING * and
 * the relabel-and-pin conflict grammar, which an auto-checkpoint never wants.
 *
 * Returns true when a row was written, false when the checkpoint already
 * existed (both are success for the caller — the state is preserved either
 * way).
 */
export async function insertMoodboardVersion(
  db: Pool | PoolClient,
  input: {
    versionId: string;
    boardId: string;
    revision: number;
    snapshot: MoodboardSnapshot;
    label?: string | null;
    createdBy: string | null;
    source: 'auto' | 'restore';
  },
): Promise<boolean> {
  const result = await db.query(
    `INSERT INTO moodboard_versions (id, board_id, revision, snapshot, label, created_by, source)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (board_id, revision) DO NOTHING`,
    [
      input.versionId,
      input.boardId,
      input.revision,
      JSON.stringify(input.snapshot),
      input.label ?? null,
      input.createdBy,
      input.source,
    ],
  );
  return (result.rowCount ?? 0) > 0;
}