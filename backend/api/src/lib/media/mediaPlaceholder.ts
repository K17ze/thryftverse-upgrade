/**
 * Media placeholder projection — the shared seam between media storage rows
 * (`media_assets`, legacy `listing_images`) and API responses for non-listing
 * content (looks, poster frames, moodboard covers).
 *
 * `listingMediaProjection` owns the listing_images → media contract; this
 * module owns the smaller question every other content type asks:
 *
 *   "for the cover media this row points at, what placeholder and focal
 *    point may the client truthfully render while the image loads?"
 *
 * Two resolution paths exist:
 *
 *   - By asset id — `media_assets.blurhash` / `focal_x` / `focal_y` /
 *     `metadata->>'lqip'`, reachable via the `media_asset_id` foreign keys
 *     that looks, poster frames and moodboard items already persist at
 *     publish time.
 *   - By URL — for covers stored as a bare URL (moodboard cover_image_url)
 *     the same `canonical_url` / `original_object_url` / posterUrl match the
 *     listing projection uses to reach pre-binding assets, with a
 *     `listing_images` fallback for covers sourced from a listing image.
 *
 * Both are intentionally fail-closed: a row with no resolvable asset emits
 * null fields and the client renders the designed no-placeholder state.
 *
 * Decodability matters: pre-fix builds persisted a truncated SHA-256 hex
 * digest in blurhash columns — a placeholder no BlurHash decoder can render.
 * `toDecodableBlurhash` filters those at the seam so clients never receive
 * an undecodable value; a missing blurhash is honest, a hex digest
 * masquerading as one is not.
 */

/**
 * Pre-fix builds persisted a truncated SHA-256 hex digest in the blurhash
 * column — a placeholder that no BlurHash decoder can render. Filter those
 * out at the seam so clients never receive an undecodable value; a missing
 * blurhash is honest, a hex digest masquerading as one is not.
 */
const LEGACY_HEX_PLACEHOLDER = /^[0-9a-f]{32}$/;

export function toDecodableBlurhash(value: string | null | undefined): string | null {
  if (!value) return null;
  return LEGACY_HEX_PLACEHOLDER.test(value) ? null : value;
}

/** Clamp helper — focal coordinates are stored as NUMERIC in [0, 1].
 *  Absent values (NULL / '' / non-numeric) must stay absent: Number(null)
 *  is 0, which would fabricate a top-left focal point from no data. */
export function toUnitInterval(value: unknown): number | null {
  const n = typeof value === 'number'
    ? value
    : typeof value === 'string' && value.trim() !== ''
      ? Number(value)
      : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : null;
}

/**
 * Canonical placeholder payload emitted to clients. `null` fields mean
 * "not processed / not resolvable" — never a fabricated stand-in.
 */
export interface MediaPlaceholder {
  /** Decodable BlurHash placeholder; null when not yet processed. */
  blurhash: string | null;
  /** 20px blurred-JPEG data URI placeholder; null when not yet processed. */
  lqip: string | null;
  /** Authored focal point in unit-interval coordinates, when stored. */
  focalPoint: { x: number; y: number } | null;
}

/** Raw shape produced by the JSONB subqueries below (and by row columns). */
export interface MediaPlaceholderSource {
  blurhash?: string | null;
  lqip?: string | null;
  focalX?: unknown;
  focalY?: unknown;
}

export const EMPTY_MEDIA_PLACEHOLDER: MediaPlaceholder = {
  blurhash: null,
  lqip: null,
  focalPoint: null,
};

export function projectMediaPlaceholder(
  source: MediaPlaceholderSource | null | undefined,
): MediaPlaceholder {
  if (!source) return EMPTY_MEDIA_PLACEHOLDER;
  const focalX = toUnitInterval(source.focalX);
  const focalY = toUnitInterval(source.focalY);
  return {
    blurhash: toDecodableBlurhash(source.blurhash),
    lqip: source.lqip ?? null,
    focalPoint: focalX !== null && focalY !== null ? { x: focalX, y: focalY } : null,
  };
}

// ── SQL fragments ──────────────────────────────────────────────────────
// Each fragment is a scalar subquery returning one JSONB object shaped like
// MediaPlaceholderSource ({ blurhash, lqip, focalX, focalY }) or NULL. They
// live here so every content type projects the identical field names and
// every consumer maps through projectMediaPlaceholder.

/**
 * Placeholder JSONB resolved through a correlated media_asset_id expression
 * (e.g. `l.media_asset_id`). NULL when the id is unset or dangling.
 */
export function mediaAssetPlaceholderByIdSql(assetIdExpr: string): string {
  return `(
    SELECT jsonb_build_object(
      'blurhash', ma.blurhash,
      'lqip', ma.metadata ->> 'lqip',
      'focalX', ma.focal_x,
      'focalY', ma.focal_y
    )
    FROM media_assets ma
    WHERE ma.id = ${assetIdExpr}
  )`;
}

/**
 * Placeholder JSONB resolved by matching the cover URL against the asset's
 * delivery URLs — canonical (processed), original object (pre-processing
 * upload) and the generated video poster. Mirrors the by_url fallback in
 * listingMediaProjection for covers stored as a bare URL.
 */
export function mediaAssetPlaceholderByUrlSql(urlExpr: string): string {
  return `(
    SELECT jsonb_build_object(
      'blurhash', ma.blurhash,
      'lqip', ma.metadata ->> 'lqip',
      'focalX', ma.focal_x,
      'focalY', ma.focal_y
    )
    FROM media_assets ma
    WHERE ma.canonical_url = ${urlExpr}
       OR ma.original_object_url = ${urlExpr}
       OR ma.metadata ->> 'posterUrl' = ${urlExpr}
    LIMIT 1
  )`;
}

/**
 * Placeholder JSONB resolved from a legacy `listing_images` row whose
 * delivery URL matches the given expression — the fallback for covers and
 * items sourced from a listing image that predates the asset pipeline.
 */
export function listingImagePlaceholderByUrlSql(urlExpr: string): string {
  // to_jsonb projection like listingMediaProjection's LISTING_MEDIA_SELECT:
  // the blurhash/focal columns (migrations 055/066/088) may be absent on
  // older schemas — key lookups project NULL instead of erroring.
  return `(
    SELECT jsonb_build_object(
      'blurhash', NULLIF(to_jsonb(li) ->> 'blurhash', ''),
      'focalX', NULLIF(to_jsonb(li) ->> 'focal_x', ''),
      'focalY', NULLIF(to_jsonb(li) ->> 'focal_y', '')
    )
    FROM listing_images li
    WHERE li.image_url = ${urlExpr}
    ORDER BY li.sort_order
    LIMIT 1
  )`;
}
