import { fetchJson } from '../lib/apiClient';
import type { MediaValidationOptions } from '../utils/mediaUploadAsset';

/**
 * Listing media spec — Thryftverse's `ImageSpec`/`MediaFormatDto` contract
 * (docs 121 §C.2 / D14).
 *
 * Depop drives its sell-flow picker from server config: accepted formats and
 * per-kind caps arrive as data (`api.backend.config.ImageSpec` +
 * `data_source/product/MediaFormatDto`), so a media-policy change ships
 * without a client release. Our upload policy already lives server-side
 * (`assertUploadPolicy` in backend lib/s3.ts — allowed content types +
 * per-kind max bytes; presign echoes `maxSizeBytes` back). This module gives
 * the picker the same contract shape: a typed spec fetched once per session,
 * with a fallback pinned to the server's defaults.
 *
 * Contract note: `GET /uploads/policy?scope=listing` now answers from the API
 * (`backend/api/src/routes/uploads.ts` → `lib/media/uploadPolicy.ts`), so a
 * real session resolves with `source: 'server'` and the caps below are only
 * what an offline or failed read falls back to. The server states the same
 * numbers this fallback carries — `__tests__/serverUploadPolicyContract.test.ts`
 * holds the two together. An unanswered read still reports `source: 'fallback'`,
 * never a fabricated 'server' claim.
 */

export type ListingMediaKind = 'image' | 'video';

/** One accepted media format — the `MediaFormatDto` analog. */
export interface ListingMediaFormat {
  mimeType: string;
  kind: ListingMediaKind;
}

/**
 * The `ImageSpec` analog: accepted formats plus the numeric caps the picker
 * and validator enforce before any bytes leave the device.
 */
export interface ListingMediaSpec {
  /** 'server' only when the policy endpoint returned a parseable contract. */
  source: 'server' | 'fallback';
  /** Product cap on attached media items per listing. */
  maxCount: number;
  /**
   * The recommended minimum photo count — advisory guidance the composer
   * states while the draft is below it; nothing rejects a thinner set.
   * Mirrors `LISTING_PRODUCT_CAPS.recommendedPhotoCount` server-side;
   * unknown field on an older server → the pinned value below.
   */
  recommendedPhotoCount: number;
  /** Accepted formats; picker media-type filter and validation derive from
   *  this list, never from a hardcoded set. */
  formats: readonly ListingMediaFormat[];
  maxImageSizeBytes: number;
  maxVideoSizeBytes: number;
  maxVideoDurationMs: number;
  minImageWidth: number;
  minImageHeight: number;
  /**
   * The SOFT photo-quality coaching floor (short side, px) — advisory copy the
   * composer states back about a photo's real measured dimensions; uploads are
   * never rejected at it. Mirrors `LISTING_PRODUCT_CAPS.coachingMinImageShortSide`
   * server-side; unknown field on an older server → the pinned value below.
   */
  coachingMinImageShortSide: number;
}

// ── Fallback — pinned to the server's default policy ────────────────────
// Mirrors backend/api/src/config.ts defaults: s3AllowedContentTypes image +
// video entries (note: server accepts 'image/jpeg', NOT the 'image/jpg'
// alias the old client-side set allowed — presign would reject it anyway),
// s3MaxImageUploadBytes 20 MB, s3MaxVideoUploadBytes 100 MB. maxCount (10),
// duration (60 s) and minimum dimensions (200 px) are product caps — the
// server's patch contract allows up to 40 attachment ids, so the server may
// legitimately raise maxCount via the spec once the endpoint ships.
export const LISTING_MEDIA_SPEC_FALLBACK: ListingMediaSpec = {
  source: 'fallback',
  maxCount: 10,
  // Mirrors LISTING_PRODUCT_CAPS.recommendedPhotoCount — the number the
  // composer's "Min N photos recommended" copy has stated since the sell
  // flow shipped; the policy endpoint now owns the authority for it.
  recommendedPhotoCount: 3,
  formats: [
    { mimeType: 'image/jpeg', kind: 'image' },
    { mimeType: 'image/png', kind: 'image' },
    { mimeType: 'image/webp', kind: 'image' },
    { mimeType: 'image/gif', kind: 'image' },
    { mimeType: 'image/heic', kind: 'image' },
    { mimeType: 'image/heif', kind: 'image' },
    { mimeType: 'video/mp4', kind: 'video' },
    { mimeType: 'video/quicktime', kind: 'video' },
    { mimeType: 'video/x-m4v', kind: 'video' },
  ],
  maxImageSizeBytes: 20 * 1024 * 1024,
  maxVideoSizeBytes: 100 * 1024 * 1024,
  maxVideoDurationMs: 60 * 1000,
  minImageWidth: 200,
  minImageHeight: 200,
  // Mirrors LISTING_PRODUCT_CAPS.coachingMinImageShortSide — pinned with the
  // same "repeats the server's own defaults" rule as every other field above.
  coachingMinImageShortSide: 600,
};

// The server's attachment-order manifest accepts at most 40 media ids —
// a server-issued maxCount above it would produce unpersistable drafts.
const SERVER_MAX_COUNT_CEILING = 40;

// ── Response parsing ───────────────────────────────────────────────────

interface ListingMediaSpecDto {
  maxCount?: number;
  recommendedPhotoCount?: number;
  formats?: ReadonlyArray<string | { mimeType?: string; kind?: string }>;
  maxImageSizeBytes?: number;
  maxVideoSizeBytes?: number;
  maxVideoDurationMs?: number;
  minImageWidth?: number;
  minImageHeight?: number;
  coachingMinImageShortSide?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object';
}

function finitePositiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : null;
}

function parseFormat(entry: unknown): ListingMediaFormat | null {
  if (typeof entry === 'string') {
    const mimeType = entry.trim().toLowerCase();
    if (!mimeType.includes('/')) return null;
    return {
      mimeType,
      kind: mimeType.startsWith('video/') ? 'video' : 'image',
    };
  }
  if (isRecord(entry) && typeof entry.mimeType === 'string') {
    const mimeType = entry.mimeType.trim().toLowerCase();
    if (!mimeType.includes('/')) return null;
    const kind: ListingMediaKind =
      entry.kind === 'video'
        ? 'video'
        : entry.kind === 'image'
          ? 'image'
          : mimeType.startsWith('video/')
            ? 'video'
            : 'image';
    return { mimeType, kind };
  }
  return null;
}

/**
 * Parse a policy payload into a spec. Returns null on a malformed contract —
 * an empty or garbage policy must degrade to the pinned fallback, not to a
 * spec that rejects every file. Unknown fields are ignored so the server can
 * extend the contract without a client release.
 */
export function parseListingMediaSpec(payload: unknown): ListingMediaSpec | null {
  if (!isRecord(payload)) return null;
  const dto = (isRecord(payload.policy) ? payload.policy
    : isRecord(payload.spec) ? payload.spec
    : payload) as ListingMediaSpecDto;

  const rawFormats = Array.isArray(dto.formats) ? dto.formats : [];
  const formats = rawFormats
    .map(parseFormat)
    .filter((format): format is ListingMediaFormat => format !== null);
  if (formats.length === 0) return null;

  const rawCount = finitePositiveInt(dto.maxCount);
  const maxCount = rawCount === null
    ? LISTING_MEDIA_SPEC_FALLBACK.maxCount
    : Math.min(rawCount, SERVER_MAX_COUNT_CEILING);

  return {
    source: 'server',
    maxCount,
    // A recommendation is guidance, not a gate: an absent or malformed
    // value degrades to the pinned recommendation, and a stated value is
    // clamped under maxCount so the guidance can never coach past the cap
    // the same policy states.
    recommendedPhotoCount: (() => {
      const stated = finitePositiveInt(dto.recommendedPhotoCount);
      if (stated === null) return LISTING_MEDIA_SPEC_FALLBACK.recommendedPhotoCount;
      return Math.min(stated, maxCount);
    })(),
    formats,
    maxImageSizeBytes:
      finitePositiveInt(dto.maxImageSizeBytes) ?? LISTING_MEDIA_SPEC_FALLBACK.maxImageSizeBytes,
    maxVideoSizeBytes:
      finitePositiveInt(dto.maxVideoSizeBytes) ?? LISTING_MEDIA_SPEC_FALLBACK.maxVideoSizeBytes,
    maxVideoDurationMs:
      finitePositiveInt(dto.maxVideoDurationMs) ?? LISTING_MEDIA_SPEC_FALLBACK.maxVideoDurationMs,
    minImageWidth:
      finitePositiveInt(dto.minImageWidth) ?? LISTING_MEDIA_SPEC_FALLBACK.minImageWidth,
    minImageHeight:
      finitePositiveInt(dto.minImageHeight) ?? LISTING_MEDIA_SPEC_FALLBACK.minImageHeight,
    coachingMinImageShortSide:
      finitePositiveInt(dto.coachingMinImageShortSide) ?? LISTING_MEDIA_SPEC_FALLBACK.coachingMinImageShortSide,
  };
}

// ── Fetch + cache ──────────────────────────────────────────────────────

const SPEC_ENDPOINT = '/uploads/policy?scope=listing';
/** A fetched spec stays fresh for a session-length window. */
const SPEC_TTL_MS = 10 * 60 * 1000;
/** Failed fetches back off briefly so every screen mount doesn't retry. */
const SPEC_FAILURE_RETRY_MS = 60 * 1000;

let cache: { spec: ListingMediaSpec; expiresAt: number } | null = null;
let inFlight: Promise<ListingMediaSpec> | null = null;

/**
 * The session spec. Fetches `GET /uploads/policy?scope=listing` once per
 * TTL window with in-flight dedupe; any transport or contract failure
 * resolves to the pinned fallback — pickers must never hang on the spec.
 */
export function getListingMediaSpec(signal?: AbortSignal): Promise<ListingMediaSpec> {
  if (cache && cache.expiresAt > Date.now()) {
    return Promise.resolve(cache.spec);
  }
  if (inFlight) return inFlight;

  inFlight = fetchJson<unknown>(SPEC_ENDPOINT, {
    method: 'GET',
    signal,
  }, { maxRetries: 1, timeoutMs: 8_000 })
    .then((payload) => {
      const spec = parseListingMediaSpec(payload) ?? LISTING_MEDIA_SPEC_FALLBACK;
      cache = {
        spec,
        expiresAt:
          Date.now() + (spec.source === 'server' ? SPEC_TTL_MS : SPEC_FAILURE_RETRY_MS),
      };
      return spec;
    })
    .catch(() => {
      cache = { spec: LISTING_MEDIA_SPEC_FALLBACK, expiresAt: Date.now() + SPEC_FAILURE_RETRY_MS };
      return LISTING_MEDIA_SPEC_FALLBACK;
    })
    .finally(() => {
      inFlight = null;
    });

  return inFlight;
}

/** Last resolved spec, synchronously — the fallback until a fetch lands. */
export function resolveListingMediaSpec(): ListingMediaSpec {
  return cache?.spec ?? LISTING_MEDIA_SPEC_FALLBACK;
}

/** Test-only: reset the module cache so specs don't leak between cases. */
export function __resetListingMediaSpecCache(): void {
  cache = null;
  inFlight = null;
}

// ── Projections ────────────────────────────────────────────────────────

/** The accepted MIME set the validator enforces — spec-driven, with the
 *  built-in set only reachable when callers skip the spec entirely. */
export function acceptedListingMimeTypes(spec: ListingMediaSpec): ReadonlySet<string> {
  return new Set(spec.formats.map((format) => format.mimeType));
}

/** Map the spec onto the picker's media-type filter: a policy that accepts
 *  only images must not offer videos for the user to have rejected. */
export function pickerMediaKindFilter(spec: ListingMediaSpec): 'images' | 'videos' | 'all' {
  const kinds = new Set(spec.formats.map((format) => format.kind));
  if (kinds.size === 1) return kinds.has('image') ? 'images' : 'videos';
  return 'all';
}

/** Project the spec onto the shared media validator's option shape. */
export function specValidationOptions(spec: ListingMediaSpec): MediaValidationOptions {
  return {
    maxTotalCount: spec.maxCount,
    maxImageSizeBytes: spec.maxImageSizeBytes,
    maxVideoSizeBytes: spec.maxVideoSizeBytes,
    maxVideoDurationMs: spec.maxVideoDurationMs,
    minImageWidth: spec.minImageWidth,
    minImageHeight: spec.minImageHeight,
    acceptedTypes: acceptedListingMimeTypes(spec),
  };
}
