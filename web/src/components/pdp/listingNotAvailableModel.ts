/**
 * Which words a non-viewable listing gets, on the web product page.
 *
 * The backend answers a listing a reader cannot be shown with **403 and a reason
 * code** resolved by `packages/domain/listingCapabilities.js` — the same
 * resolver the mobile product page reads, the same one the backend's own list
 * and rail queries use. A client that switches on that code has to name each
 * state, so this module is the switch: reason id → the catalogue keys that hold
 * that state's words, in the same shape `ItemDetailScreen.tsx` resolves them.
 *
 * Three rules this file exists to keep:
 *
 * - **A reason is not a missing item.** "This item doesn't exist" is wrong for a
 *   listing held by another checkout, and wrong for a listing that has not gone
 *   on sale yet. The item is there; this reader cannot be shown it.
 * - **Naming a cause the app cannot see is a lie.** Where the vocabulary names
 *   the cause (`reserved`, `inAuction`, `scheduled`, `risk_pending`) it is used.
 *   Where the state is only "this page is not carrying it", the state resolves
 *   through the product page's own dock copy — the strings
 *   `ItemDetailScreen.tsx` renders for the same verdict — rather than a sentence
 *   invented here. An unknown reason gets `unavailableGeneric*`, which is the
 *   vocabulary's own answer for "availability could not be classified".
 * - **Copy is not authored here.** Every string is a key into the catalogue the
 *   mobile app owns (`web/scripts/sync-locales.mjs` ports exactly these paths),
 *   so the same state reads the same way on both clients, and a bulk
 *   translation pass reaches both at once.
 */

import { ApiRequestError } from '@/lib/api/http';
import {
  LISTING_VISIBILITY_REASONS,
  isListingVisibilityReason,
  type ListingVisibilityReason,
} from '../../../../packages/domain/listingCapabilities';

export type ListingNotAvailableCopy = { titleKey: string; bodyKey: string };

/** The state's own words, for a caller with nothing more than the reason. */
export const UNCLASSIFIED_NOT_AVAILABLE: ListingNotAvailableCopy = {
  titleKey: 'listing.detail.dock.unavailableGeneric',
  bodyKey: 'listing.detail.dock.unavailableGenericBody',
};

const COPY_BY_REASON: Record<ListingVisibilityReason, ListingNotAvailableCopy> = {
  [LISTING_VISIBILITY_REASONS.onHold]: {
    titleKey: 'listing.status.reserved.label',
    bodyKey: 'listing.status.reserved.explanation',
  },
  [LISTING_VISIBILITY_REASONS.inAuction]: {
    // An item being sold is not an item that is gone, and the one thing a buyer
    // could act on is that an auction is running. Naming it is the point.
    titleKey: 'listing.status.inAuction.label',
    bodyKey: 'listing.status.inAuction.explanation',
  },
  [LISTING_VISIBILITY_REASONS.draft]: {
    // The product page's own words, not the management flow's: a reader who
    // followed a link to an unpublished listing is not the person who can
    // publish it.
    titleKey: 'listing.detail.dock.unavailableDraft',
    bodyKey: 'listing.detail.dock.unavailableDraftBody',
  },
  [LISTING_VISIBILITY_REASONS.scheduled]: {
    titleKey: 'listing.status.scheduled.label',
    bodyKey: 'listing.status.scheduled.explanation',
  },
  [LISTING_VISIBILITY_REASONS.underReview]: {
    titleKey: 'listing.status.risk_pending.label',
    bodyKey: 'listing.status.risk_pending.explanation',
  },
  [LISTING_VISIBILITY_REASONS.pausedBySeller]: {
    titleKey: 'listing.detail.dock.unavailablePaused',
    bodyKey: 'listing.detail.dock.unavailablePausedBody',
  },
  [LISTING_VISIBILITY_REASONS.removed]: {
    titleKey: 'listing.status.deleted.label',
    bodyKey: 'listing.detail.dock.unavailableGenericBody',
  },
  [LISTING_VISIBILITY_REASONS.notPublic]: UNCLASSIFIED_NOT_AVAILABLE,
};

/**
 * The reason code from a 403 payload, as the vocabulary knows it. `null` means
 * the payload carried nothing this app can read — which is an answer ("the item
 * is not available, and the cause is not known"), not a licence to guess one.
 */
export function listingVisibilityReasonFromPayload(
  details: unknown,
): ListingVisibilityReason | null {
  const code = (details as { code?: unknown } | null | undefined)?.code;
  return isListingVisibilityReason(code) ? code : null;
}

/** Copy keys for a reason, falling back to the unclassified state. */
export function listingNotAvailableCopy(
  reason: ListingVisibilityReason | null,
): ListingNotAvailableCopy {
  if (reason && COPY_BY_REASON[reason]) return COPY_BY_REASON[reason];
  return UNCLASSIFIED_NOT_AVAILABLE;
}

/** A listing the app can prove is gone from the market: the not-found boundary
 *  owns that one, and it is the only reason the page may answer 404 for. */
export function listingIsRemoved(reason: ListingVisibilityReason | null): boolean {
  return reason === LISTING_VISIBILITY_REASONS.removed;
}

export type ListingLoadVerdict =
  | {
      kind: 'notViewable';
      reason: ListingVisibilityReason | null;
      /** The lot's live auction id when the 403 payload names one — the
       *  server's own lookup of the run holding this listing. Absent stays
       *  absent; a client never invents a target. */
      auctionId?: string | null;
    }
  | { kind: 'loadFailed' };

/** The auction id the in-auction 403 carries, when it carries one. */
export function listingAuctionIdFromPayload(details: unknown): string | null {
  const id = (details as { auctionId?: unknown } | null | undefined)?.auctionId;
  return typeof id === 'string' && id.length > 0 ? id : null;
}

/**
 * Sort a failed client-side read into the two things it can be.
 *
 * A 403 is the item refusing this reader, and it may name why. Anything else —
 * a timeout, a 5xx, no network — is the app failing to ask, and only a retry
 * can resolve that. Presenting the first as the second offers a button that
 * cannot work and hides a fact the reader could act on; presenting the second
 * as the first tells a reader their item is gone when the app simply could not
 * reach the market.
 */
export function classifyListingLoadError(error: unknown): ListingLoadVerdict {
  if (error instanceof ApiRequestError && error.status === 403) {
    // The auction id rides only when the payload names one. A verdict that
    // always carried the key would tell every 403 about an auction the market
    // never mentioned — and the visibility-boundary contract deep-equals the
    // verdict, so an invented empty key is a contract change, not a default.
    const auctionId = listingAuctionIdFromPayload(error.details);
    return {
      kind: 'notViewable',
      reason: listingVisibilityReasonFromPayload(error.details),
      ...(auctionId ? { auctionId } : {}),
    };
  }
  return { kind: 'loadFailed' };
}
