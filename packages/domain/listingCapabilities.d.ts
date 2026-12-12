/**
 * `packages/domain/listingCapabilities.js` in TypeScript. One definition of whether a listing can be
 * bought or offered, shared by the native app, the browser client and the API's own rules.
 */

import type { ListingHoldCarrier } from './listingHold';
import type { ResolvedListingStatus } from './listingStatus';

/** Why a listing is not buyable. The complete set; every value is a claim this app can state truly. */
export type ListingCapabilityReason =
  | 'sold'
  | 'on_hold'
  | 'paused'
  | 'draft'
  | 'removed'
  | 'scheduled'
  | 'under_review'
  | 'status_unknown'
  | 'missing_price'
  | 'missing_seller';

/**
 * The row a capability is read from: the listing's own facts, in whichever spelling the payload that
 * produced the row uses. Fields are `unknown` deliberately — this resolver decides from values it is
 * not permitted to assume the shape of, and a client must be able to hand it the row it already has.
 */
export interface ListingCapabilityCarrier extends ListingHoldCarrier {
  isSold?: unknown;
  price?: unknown;
  sellerId?: unknown;
  seller?: unknown;
  acceptsOffers?: unknown;
  openToOffers?: unknown;
  accepts_offers?: unknown;
}

export const LISTING_CAPABILITY_REASONS: readonly ListingCapabilityReason[];
export function isListingCapabilityReason(value: unknown): value is ListingCapabilityReason;

/** A price a purchase can use. Numeric strings count; a stored zero does not. */
export function isBuyableListingPrice(value: unknown): boolean;

/** The status a row is claiming, with the sold-without-a-status fallback resolved. */
export function resolvedListingStatusOf(row: unknown): ResolvedListingStatus;
export function isSoldListing(row: unknown): boolean;

/** Whether the seller closed this listing to offers. Only an explicit `false` is a decision. */
export function isSellerOfferOptOut(row: unknown): boolean;

/** Why this listing cannot be bought, or null when the listing itself is buyable. */
export function resolveListingCapabilityReason(
  row: ListingCapabilityCarrier | null | undefined,
): ListingCapabilityReason | null;
export function isListingBuyable(row: ListingCapabilityCarrier | null | undefined): boolean;

/** Buyable, and not closed to offers by its seller. */
export function isOfferableListing(row: ListingCapabilityCarrier | null | undefined): boolean;

/**
 * Why the listing detail gate answered 403. These strings are the API's own `code` values, so they
 * are part of the contract: the gate answers with one, and a client reads it. `LISTING_NOT_PUBLIC` is
 * the fail-closed answer for a row this vocabulary cannot name.
 */
export const LISTING_VISIBILITY_REASONS: Readonly<{
  onHold: 'LISTING_ON_HOLD';
  inAuction: 'LISTING_IN_AUCTION';
  draft: 'LISTING_IS_DRAFT';
  scheduled: 'LISTING_SCHEDULED';
  underReview: 'LISTING_UNDER_REVIEW';
  pausedBySeller: 'LISTING_PAUSED';
  removed: 'LISTING_REMOVED';
  notPublic: 'LISTING_NOT_PUBLIC';
}>;
export type ListingVisibilityReason =
  | 'LISTING_ON_HOLD'
  | 'LISTING_IN_AUCTION'
  | 'LISTING_IS_DRAFT'
  | 'LISTING_SCHEDULED'
  | 'LISTING_UNDER_REVIEW'
  | 'LISTING_PAUSED'
  | 'LISTING_REMOVED'
  | 'LISTING_NOT_PUBLIC';

export const LISTING_VISIBILITY_REASON_VALUES: readonly ListingVisibilityReason[];
export function isListingVisibilityReason(value: unknown): value is ListingVisibilityReason;

/**
 * The reason to answer a 403 with, for a listing the viewer may not see. This does not decide whether
 * the listing is private — that gate also weighs the viewer's identity and role. It names the reason a
 * private listing is private.
 */
export function resolveListingVisibilityReason(
  row: ListingCapabilityCarrier | null | undefined,
): ListingVisibilityReason;

export type { ListingHoldSource };
