/**
 * `packages/domain/listingStatus.js` in TypeScript. One vocabulary for the listing lifecycle,
 * shared by the native app, the browser client and the API's own rules.
 */

/** What `listings.status` can hold, plus the client-side 'unknown' sentinel. */
export type PersistedListingStatus =
  | 'draft'
  | 'active'
  | 'paused'
  | 'sold'
  | 'deleted'
  | 'risk_pending'
  | 'scheduled';

export type ResolvedListingStatus = PersistedListingStatus | 'unknown';

/** The rows a buyer may be served: the persisted statuses that are not private to an owner. */
export type PublicListingStatus = 'active' | 'sold';

/** The tone a status earns. Same vocabulary the order surfaces use. */
export type ListingStatusTone = 'active' | 'pending' | 'warning' | 'muted';

/** The lifecycle affordances a seller may be offered for one listing. */
export interface ListingOwnerActions {
  canActivate: boolean;
  canPause: boolean;
  canResume: boolean;
  canMarkSold: boolean;
  canDelete: boolean;
  canSchedule: boolean;
  canUnschedule: boolean;
}

export const PERSISTED_LISTING_STATUSES: ReadonlySet<string>;
export const LISTING_STATUS_ALIASES: ReadonlyMap<string, string>;
export const NON_PUBLIC_LISTING_STATUSES: ReadonlySet<string>;
/** Complement of NON_PUBLIC_LISTING_STATUSES, ordered as a SQL predicate emits it. */
export const PUBLIC_LISTING_STATUSES: readonly PublicListingStatus[];
/** The persisted spelling of "on sale to a buyer right now". */
export const LIVE_LISTING_STATUS: 'active';
export const TERMINAL_LISTING_STATUSES: ReadonlySet<string>;
export const OWNER_HELD_LISTING_STATUSES: ReadonlySet<string>;
export const LISTING_STATUS_TRANSITIONS: Readonly<Record<string, readonly string[]>>;
export const AUCTION_CAPABLE_LISTING_STATUSES: ReadonlySet<string>;
export const AUCTION_PICKER_INELIGIBLE_STATUSES: ReadonlySet<string>;
export const RELISTABLE_LISTING_STATUSES: ReadonlySet<string>;

export function normaliseListingStatus(status: unknown): string;
export function resolveListingStatus(status: unknown): ResolvedListingStatus;
export function isPersistedListingStatus(status: unknown): boolean;
export function isTerminalStatus(status: unknown): boolean;
export function isOwnerHeldStatus(status: unknown): boolean;
export function isNonPublicStatus(status: unknown): boolean;
/** May this row be served to a buyer at all? Not the same claim as being buyable. */
export function isPubliclyViewableListingStatus(status: unknown): boolean;
export function isScheduledStatus(status: unknown): boolean;
export function isLiveListingStatus(status: unknown): boolean;
export function isPurchasableStatus(status: unknown): boolean;
export function canListingTransition(fromStatus: unknown, toStatus: unknown): boolean;
export function resolveListingOwnerActions(status: unknown): ListingOwnerActions;
/** Whether the relist command may be offered for this status. Relist is a command
 *  that clones the listing, not a transition out of a terminal status. */
export function canRelistListing(status: unknown): boolean;
export function isSoldBucketStatus(status: unknown): boolean;
export function isAuctionPickerEligibleStatus(status: unknown): boolean;
/** Key path inside the `listing` namespace: `listing:status.<status>.label`. */
export function listingStatusLabelKey(status: unknown): string;
export function listingStatusExplanationKey(status: unknown): string | null;
export function getListingStatusTone(status: unknown): ListingStatusTone;
