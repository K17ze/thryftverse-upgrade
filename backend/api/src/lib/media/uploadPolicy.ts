/**
 * uploadPolicy.ts — the server's own statement of what a listing upload accepts.
 *
 * The app has been reading this contract for a while: `services/listingMediaSpec.ts`
 * on the client asks `GET /uploads/policy?scope=listing` and, because no route
 * answered it, every call has resolved to a spec pinned in the app bundle with
 * `source: 'fallback'`. That is the honest shape of a media policy before there
 * is a server: the limits a seller sees are whatever the installed build
 * happened to ship with, and changing them requires a client release.
 *
 * Depop does not work that way. Its sell-flow picker is driven by
 * `api.backend.config.ImageSpec` and `data_source/product/MediaFormatDto` —
 * accepted formats and per-kind caps arrive as data, so a media-policy change
 * ships from the API. This module is the same mechanism, built from what this
 * server already enforces rather than from numbers written down twice:
 *
 *   - formats come from `config.s3AllowedContentTypes`, filtered to image and
 *     video. Audio and document types are real upload kinds (voice messages,
 *     evidence PDFs) but they are not listing media, and a listing picker that
 *     was offered them would accept files the listing contract then rejects.
 *   - byte caps come from `maxUploadBytesForContentType`, the same function
 *     `assertUploadPolicy` uses at presign and at multipart completion. The
 *     advertised number and the enforced number cannot drift, because there is
 *     only one of each. `__tests__/uploadPolicyContract.test.ts` proves it by
 *     asking the real policy whether it accepts its own stated maximum, and
 *     rejects one byte more.
 *   - the product caps below are the only values here that are policy rather
 *     than derivation, so they are named as such and kept in one place.
 */
import { config } from '../../config.js';
import { maxUploadBytesForContentType } from '../s3.js';

export const LISTING_UPLOAD_SCOPES = ['listing'] as const;

export type ListingUploadScope = (typeof LISTING_UPLOAD_SCOPES)[number];

export interface MediaFormatPolicy {
  mimeType: string;
  kind: 'image' | 'video';
}

/**
 * The response body's `policy` object. Every field is one the client parser
 * already reads; unknown fields are ignored on that side, so a scope can gain a
 * cap without a client release.
 */
export interface ListingMediaPolicy {
  scope: ListingUploadScope;
  formats: MediaFormatPolicy[];
  /** Media items a single listing may carry. */
  maxCount: number;
  /**
   * The recommended minimum photo count for a listing — the number the
   * composer's "Min N photos recommended" guidance states. Advisory like
   * the coaching floor: nothing rejects a thinner set, the seller simply
   * has not reached the count the guidance recommends. Stated here so the
   * number the seller reads is the number the API states, not a constant
   * smuggled into client copy (wave 92 item 4 — the guidance set is
   * server-stated per facet).
   */
  recommendedPhotoCount: number;
  maxImageSizeBytes: number;
  maxVideoSizeBytes: number;
  maxVideoDurationMs: number;
  /** Below this, a photo is not usable as a listing image at grid size. */
  minImageWidth: number;
  minImageHeight: number;
  /**
   * The SOFT photo-quality coaching floor — advisory only, never a rejection.
   * Above it sits the product-detail surface: the cover renders at screen
   * width, and the derivative ladder (`lib/media/sharpPipeline.ts`) never
   * upscales, so a photo whose short side is under this value can only be
   * shown upscaled — buyers see the object but not its detail. The composer
   * states this number back to the seller as a quiet per-photo note when a
   * real measured short side crosses it; uploads below it are still accepted
   * (the hard floor above is the only gate the server enforces).
   */
  coachingMinImageShortSide: number;
}

/**
 * Product caps, not transport limits. They repeat the numbers the app has been
 * enforcing client-side since the spec module was written — 10 items, 60 seconds,
 * 200 px — because shipping this route is meant to move the authority, not to
 * change what a seller can do. The ceiling the client clamps a server-issued
 * `maxCount` to (40) is the listing attachment manifest's own limit; anything
 * above it would produce a draft the ordering contract cannot persist.
 */
export const LISTING_PRODUCT_CAPS = {
  maxCount: 10,
  // The recommended photo count the composer's guidance states. It repeats
  // the number the client copy has recommended since the sell flow shipped
  // ("Min 3 photos recommended") — shipping it here moves the authority for
  // that number to the policy, the same move the caps above made. Advisory:
  // a two-photo listing publishes; the guidance simply has not been reached.
  recommendedPhotoCount: 3,
  maxVideoDurationMs: 60 * 1000,
  minImageWidth: 200,
  minImageHeight: 200,
  // The coaching floor, not a cap: 600 px short side is the point where a
  // photo cannot fill a phone-width cover (≈390–430 pt at 2–3× DPR) without
  // upscaling. Above the 200 px usability floor, below every derivative the
  // detail surface ever serves at full width. Product policy, named here like
  // the caps above — and advisory: crossing it coaxes, it never rejects.
  coachingMinImageShortSide: 600,
} as const;

/**
 * Listing-acceptable formats, derived from the upload allowlist. Order is
 * stable so a client that renders the accepted list in order does not shuffle
 * on every deploy.
 */
export function listingMediaFormats(): MediaFormatPolicy[] {
  return config.s3AllowedContentTypes
    .filter((mimeType) => mimeType.startsWith('image/') || mimeType.startsWith('video/'))
    .map((mimeType): MediaFormatPolicy => ({
      mimeType,
      kind: mimeType.startsWith('video/') ? 'video' : 'image',
    }))
    .sort((a, b) => (a.kind === b.kind ? a.mimeType.localeCompare(b.mimeType) : a.kind < b.kind ? -1 : 1));
}

/**
 * The policy for a scope, or null when no scope has a stated policy. The name
 * is matched case-insensitively and around whitespace, because the function -
 * not its caller - is the one that knows which scopes have a policy. An unknown
 * scope is refused rather than silently served the listing caps: a caller
 * asking about avatars or poster exports deserves a "not stated here yet"
 * answer instead of numbers invented for it.
 */
export function listingMediaPolicy(scope: string): ListingMediaPolicy | null {
  const normalised = typeof scope === 'string' ? scope.trim().toLowerCase() : '';
  if (!(LISTING_UPLOAD_SCOPES as readonly string[]).includes(normalised)) return null;

  return {
    scope: 'listing',
    formats: listingMediaFormats(),
    maxCount: LISTING_PRODUCT_CAPS.maxCount,
    recommendedPhotoCount: LISTING_PRODUCT_CAPS.recommendedPhotoCount,
    maxImageSizeBytes: maxUploadBytesForContentType('image/jpeg'),
    maxVideoSizeBytes: maxUploadBytesForContentType('video/mp4'),
    maxVideoDurationMs: LISTING_PRODUCT_CAPS.maxVideoDurationMs,
    minImageWidth: LISTING_PRODUCT_CAPS.minImageWidth,
    minImageHeight: LISTING_PRODUCT_CAPS.minImageHeight,
    coachingMinImageShortSide: LISTING_PRODUCT_CAPS.coachingMinImageShortSide,
  };
}
