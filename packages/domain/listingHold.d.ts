/**
 * `packages/domain/listingHold.js` in TypeScript. Why a listing that is not available is not
 * available — the provenance `listings.pause_source` carries and `listings.status` cannot.
 */

/** What `listings.pause_source` can hold. */
export type ListingHoldSource = 'seller' | 'checkout_reservation' | 'auction' | 'coown_asset';

/** A provenance value the column cannot hold. Never renderable as a hold. */
export type UnknownListingHoldSource = 'unknown';

/** One hold, with the provenance that created it. */
export interface ListingHold {
  source: ListingHoldSource;
}

/**
 * The row a hold may be read from: the status plus whichever spelling of the provenance that row
 * carries — `pause_source` as the column names it, `pauseSource` as a camelCasing projection names
 * it, or `holdSource` as this module's own output names it on a mapped client row.
 */
export interface ListingHoldCarrier {
  status?: unknown;
  holdSource?: unknown;
  pauseSource?: unknown;
  pause_source?: unknown;
}

export const LISTING_HOLD_SOURCES: readonly ListingHoldSource[];

/** Plain-language meaning of each provenance, for surfaces that have to explain an unavailability. */
export const LISTING_HOLD_MEANING: Readonly<Record<ListingHoldSource, string>>;

export const UNKNOWN_HOLD_SOURCE: UnknownListingHoldSource;

/** Absent or NULL is `null` (the row does not say why); an unrecognised value is `'unknown'`. */
export function resolveListingHoldSource(value: unknown): ListingHoldSource | UnknownListingHoldSource | null;

/** A hold only when the row is paused and its provenance is known; otherwise null. */
export function listingHoldOf(row: ListingHoldCarrier | null | undefined): ListingHold | null;

/** The only hold a buyer's surface may call "Reserved". */
export function isCheckoutHeldListing(row: ListingHoldCarrier | null | undefined): boolean;

/** Paused, with no provenance this vocabulary can name. Render as unavailable, never as a guess. */
export function isUnexplainedListingPause(row: ListingHoldCarrier | null | undefined): boolean;

/** The tone a hold earns, in the same vocabulary packages/domain/listingStatus.js defines. */
export function getListingHoldTone(
  source: unknown,
): import('./listingStatus').ListingStatusTone;

/**
 * The `status.<x>.label` key a hold's word lives at inside the `listing` namespace, or null when the
 * pause is labelled by its status instead. A checkout hold and an auction hold have words of their own
 * because the row states both; a seller pause, a co-own hold and an unexplained pause do not.
 */
export function listingHoldLabelKey(source: unknown): string | null;

/**
 * The `status.<x>.explanation` key that says why a hold exists, or null when this vocabulary has no
 * sentence for that provenance. Null is not permission to borrow another state's sentence.
 */
export function listingHoldExplanationKey(source: unknown): string | null;

/**
 * The `reason` a listing command puts on its per-item receipt when it refuses to return a held listing
 * to `active`, and the `code` the single-row PATCH puts on the same refusal. Different vocabularies by
 * design: one keys a receipt, the other keys an HTTP error body.
 */
export const LISTING_HOLD_REFUSED_REASON: 'listing_on_checkout_hold';
export const LISTING_HOLD_REFUSED_CODE: 'LISTING_ON_HOLD';

/** A receipt refused because a buyer's checkout is open on that listing. Not a failure. */
export function isListingHoldRefusal(reason: unknown): boolean;

/** An API error code that is this refusal and nothing else. */
export function isListingHoldRefusalCode(code: unknown): boolean;
