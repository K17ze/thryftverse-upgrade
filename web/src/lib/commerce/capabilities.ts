/**
 * Listing purchase-capability resolution — the browser client's half of a decision defined in
 * packages/domain/listingCapabilities.js, which the native product page and the API's own detail gate
 * read the same way. This is the single place purchase/offer affordances are decided here: the PDP
 * BuyPanel, the PdpBuyDock and direct-checkout guards all consume it so a listing can never expose a
 * purchase control the backend would reject (409 SELLER_AWAY, sold, paused, suspended seller, 409
 * OFFERS_DISABLED, …).
 *
 * What lives here is only what a browser client can know and the resolver must not guess: who is
 * asking, and the seller's live availability. What lives in the shared module is what the listing
 * itself claims — sale state, whether a pause is the seller's or someone else's hold, whether a price
 * and a seller are present, whether the seller takes offers.
 *
 * Truth rules:
 *  - Availability is resolved from the listing vocabulary, not from a status word matched here. A
 *    spelling the schema does not declare is not a state to branch on; it is an unreadable claim, and
 *    it answers 'status_unknown'.
 *  - A hold is claimed from its provenance. `status='paused'` with `pause_source='checkout_reservation'`
 *    is another buyer's checkout, not the seller's choice, and the two say different things to the
 *    person looking at them.
 *  - Seller state is a hard gate: holidayMode and a suspended reach suppress purchase AND offer
 *    affordances (messaging stays available — a buyer can still ask a question about an away seller's
 *    item).
 *  - Missing seller or missing price is never buyable — the order cannot be trusted without both.
 */
import type { Listing } from '@/lib/contracts/domain';
import type { TParams } from '@/lib/i18n/locales';
import { formatDate } from '@/lib/utils/format';
import {
  isSellerOfferOptOut,
  isSoldListing,
  resolveListingCapabilityReason,
  type ListingCapabilityReason,
} from '../../../../packages/domain/listingCapabilities';
import {
  listingHoldOf,
  listingHoldExplanationKey,
  listingHoldLabelKey,
  type ListingHoldSource,
} from '../../../../packages/domain/listingHold';

/**
 * Seller availability from a fresher source than the listing payload —
 * the GET /sellers/:id trust summary (services/sellers.ts). The listing
 * detail payload's seller block doesn't always project holidayMode /
 * reachState, so the PDP feeds this summary in when it has one. Its
 * fields win over `listing.seller` because the endpoint resolves
 * effective-away server-side (a lapsed return date can't read as
 * still-away). Null/undefined — query loading or failed — falls back to
 * the listing's own seller fields; a failed read never blocks purchase
 * (the backend's 409 remains the enforcer, same as mobile).
 */
export interface SellerAvailability {
  holidayMode?: boolean | null;
  reachState?: 'normal' | 'limited' | 'suspended' | null;
  /** Seller-published return instant — used by `listingStateCopyKeys` for the
   *  dated body line, never for the gate itself. */
  holidayModeUntil?: string | null;
  /** Seller-authored away note — rendered verbatim as the state subtitle
   *  when no return date was published (native parity). */
  awayMessage?: string | null;
}

/**
 * Why a listing cannot be purchased right now, if it can't. This is not a vocabulary authored here:
 * it is `packages/domain/listingCapabilities.js`, the same set the native product page and the API's
 * own detail gate resolve to. Two clients each naming one state in their own words is how the same
 * listing ends up described two different ways — and how a branch written against a word the schema
 * does not store ends up unreachable.
 */
export type ListingUnavailableReason = ListingCapabilityReason;

export interface ListingCapabilities {
  /** Viewer may buy/checkout with this listing. */
  canBuy: boolean;
  /** Viewer may place an offer (offer sheet, bid-adjacent affordances). */
  canOffer: boolean;
  /** Viewer may message the seller — stays true when the seller is away. */
  canMessage: boolean;
  /** The listing belongs to the viewer. */
  isOwner: boolean;
  /** The listing has sold (own dedicated state upstream). */
  isSold: boolean;
  /**
   * The listing is purchasable on listing terms alone — before viewer
   * identity and seller availability are considered. Exposed separately so
   * callers can gate ?item= checkout guards identically.
   */
  isAvailable: boolean;
  /** Seller holiday mode — purchase and offer calls will 409. */
  sellerAway: boolean;
  /** Seller account restricted — purchase and offer calls will fail. */
  sellerSuspended: boolean;
  /**
   * Which of migration 305's provenances is holding a paused listing, whenever the row carries one —
   * including `seller`, which is the pause that is not a hold. Only `checkout_reservation` may be
   * called "Reserved". An auction lot and a co-owned unit are held too, and neither is a reservation
   * someone else is paying for; "paused by the seller" is false for both. Without the provenance a
   * page has to pick one sentence and will pick the wrong one half the time.
   */
  holdSource: ListingHoldSource | null;
  /** Non-null whenever isAvailable is false. */
  unavailableReason: ListingCapabilityReason | null;
}

export function listingCapabilities(
  listing: Pick<
    Listing,
    'sellerId' | 'seller' | 'isSold' | 'price' | 'status' | 'holdSource' | 'openToOffers'
  >,
  viewerId?: string | null,
  sellerAvailability?: SellerAvailability | null,
): ListingCapabilities {
  // Everything the listing itself claims — its sale state, whether a pause is the seller's own or
  // someone else's hold, whether a usable price and a seller are present, whether the seller takes
  // offers — is decided by the shared resolver, so this page cannot read a listing differently from
  // the native app or from the routes that will answer the buy. What stays here is only what a browser
  // client can know and a resolver must not guess: who is asking, and the seller's live availability.
  const isSold = isSoldListing(listing);
  const isOwner =
    !!viewerId && (listing.sellerId === viewerId || listing.seller?.id === viewerId);
  const unavailableReason = resolveListingCapabilityReason(listing);
  const hold = listingHoldOf(listing);

  const sellerAway =
    (sellerAvailability?.holidayMode ?? listing.seller?.holidayMode) === true;
  const sellerSuspended =
    (sellerAvailability?.reachState ?? listing.seller?.reachState) === 'suspended';
  const isAvailable = unavailableReason == null;
  const purchasable = isAvailable && !isOwner && !sellerAway && !sellerSuspended;

  return {
    canBuy: purchasable,
    // `listings.accepts_offers` (migration 378) is a seller decision the offer routes enforce with
    // 409 OFFERS_DISABLED. Rendering "Make an offer" over an explicit `false` is a control whose only
    // possible outcome is that error. A payload that never projected the column is not a decision.
    canOffer: purchasable && !isSellerOfferOptOut(listing),
    canMessage: !isOwner && (!!listing.sellerId || !!listing.seller),
    isOwner,
    isSold,
    isAvailable,
    sellerAway,
    sellerSuspended,
    holdSource: hold?.source ?? null,
    unavailableReason,
  };
}

/**
 * Which catalogue entry states this listing's availability.
 *
 * The decision stays in this file because it is a truth question: whether a
 * hold is the seller's pause or another buyer's checkout, whether the seller
 * published a return date, whether the state earns a body line at all. The
 * words are not authored here. They resolve through the same
 * `listing.detail.dock.*` / `listing.status.*` entries the native product page,
 * the inventory row and the closet tile read, in the reader's language — so the
 * buy panel, the buy dock and the bundle builder cannot describe the same
 * paused listing three different ways.
 */
export interface ListingStateCopyKeys {
  labelKey: string;
  /** Omitted where no body line is warranted. `sold` states a terminal fact; a
   *  second line repeating it is the same word twice, not more information. */
  bodyKey?: string;
  /** Seller-authored text is data, not UI copy: an away note is shown in the
   *  seller's own words rather than replaced by the default line. */
  bodyText?: string;
  bodyParams?: TParams;
}

/** The viewer's own block is a client-side truth, but its words are shared. */
export const LISTING_BLOCKED_STATE_KEYS: ListingStateCopyKeys = {
  labelKey: 'listing.detail.dock.blocked',
  bodyKey: 'listing.detail.blockedSeller',
};

/**
 * Qualify a key from a shared listing resolver into this client's message tree.
 *
 * `packages/domain/listingHold.js` and `packages/domain/listingStatus.js` answer
 * in the listing namespace — `status.reserved.label`, `status.draft.label` —
 * because every native caller hands their result to a listing-namespaced
 * translator (CommerceAction passes them to `namespaceT('listing')`). This client
 * resolves from the catalogue root, so the namespace is added here. Adding it to
 * the shared module instead would double it for every caller that already supplies
 * one.
 */
export function listingNamespacedKey(key: string): string;
export function listingNamespacedKey(key: string | null): string | null;
export function listingNamespacedKey(key: string | null): string | null {
  return key ? `listing.${key}` : null;
}

/**
 * Factual state statement for an unpurchasable listing. `sellerState` rows win
 * over listing reasons when both apply — a suspended seller beats a paused
 * listing in messaging order — matching the native dock's check order.
 */
export function listingStateCopyKeys(
  caps: ListingCapabilities,
  seller?: SellerAvailability | null,
): ListingStateCopyKeys | null {
  if (caps.isOwner) return null;

  if (caps.sellerSuspended) {
    return {
      labelKey: 'listing.detail.dock.unavailableGeneric',
      bodyKey: 'listing.detail.dock.sellerRestricted',
    };
  }

  if (caps.sellerAway) {
    // Native grammar: a published return date wins, then the seller's own away
    // note, then the factual default — never a fabricated estimate.
    const until = seller?.holidayModeUntil;
    const backOn =
      until && Number.isFinite(Date.parse(until)) ? formatDate(until) : null;
    const note = seller?.awayMessage?.trim() || null;
    if (backOn) {
      return {
        labelKey: 'common.awayMode.dockBadge',
        bodyKey: 'common.awayMode.dockPausedWithDate',
        bodyParams: { date: backOn },
      };
    }
    return {
      labelKey: 'common.awayMode.dockBadge',
      bodyKey: note ? undefined : 'common.awayMode.dockPausedNoDate',
      bodyText: note ?? undefined,
    };
  }

  if (caps.isSold) {
    return { labelKey: 'listing.detail.dock.sold' };
  }

  // No reason is not a state. The native dock only reaches this vocabulary from
  // inside its not-available branch; both callers here ask about every listing
  // they render, so a listing with nothing wrong with it must get no statement
  // rather than a generic "Unavailable" invented underneath it.
  if (!caps.unavailableReason) return null;

  // A hold is named by its provenance or not at all. Only a checkout hold has a
  // word of its own ("Reserved"); an auction lot or a co-owned asset says
  // "Paused" and stops there, because the alternative body would claim the
  // seller did it and for those rows the seller did not.
  if (caps.unavailableReason === 'on_hold') {
    return {
      labelKey:
        listingNamespacedKey(listingHoldLabelKey(caps.holdSource))
        ?? 'listing.status.paused.label',
      bodyKey:
        listingNamespacedKey(listingHoldExplanationKey(caps.holdSource))
        ?? 'listing.detail.dock.unavailableGenericBody',
    };
  }

  // A queued listing, a moderated listing and a listing another buyer's checkout
  // is holding are named by the listing vocabulary itself — the same words the
  // inventory row shows. "Scheduled" says when it will be buyable; the generic
  // answer would say nothing.
  // A sold listing is named by the same word the native dock and the sold route
  // use, and it carries no body line either way — reached here when the sold
  // route did not claim the page first.
  if (caps.unavailableReason === 'sold') {
    return { labelKey: 'listing.detail.dock.sold' };
  }

  const heldOrQueuedKey =
    caps.unavailableReason === 'scheduled'
      ? 'listing.status.scheduled'
      : caps.unavailableReason === 'under_review'
        ? 'listing.status.risk_pending'
        : null;
  if (heldOrQueuedKey) {
    return {
      labelKey: `${heldOrQueuedKey}.label`,
      bodyKey: `${heldOrQueuedKey}.explanation`,
    };
  }

  const reasonKey = (() => {
    switch (caps.unavailableReason) {
      case 'paused':
        return 'unavailablePaused';
      case 'draft':
        return 'unavailableDraft';
      case 'missing_price':
        return 'unavailableMissingPrice';
      case 'missing_seller':
        return 'unavailableMissingSeller';
      case 'status_unknown':
        return 'unavailableUnknown';
      default:
        return 'unavailableGeneric';
    }
  })();

  return {
    labelKey: `listing.detail.dock.${reasonKey}`,
    bodyKey: `listing.detail.dock.${reasonKey}Body`,
  };
}

/**
 * Which statement this viewer is given.
 *
 * A blocked viewer still sees the listing's own reason when the row carries one:
 * "Reserved" or "Under review" is more useful than "Blocked", and both are true.
 * The block is named when the viewer's own decision is the only thing true about
 * this item. The order matches the native dock — listing state, then the
 * relationship, then the seller's availability — and lives here instead of being
 * restated in every surface that renders one.
 */
export function listingStateKeysForViewer(
  caps: ListingCapabilities,
  seller?: SellerAvailability | null,
  viewerBlocked = false,
): ListingStateCopyKeys | null {
  if (viewerBlocked && !caps.unavailableReason && !caps.sellerSuspended) {
    return LISTING_BLOCKED_STATE_KEYS;
  }
  return listingStateCopyKeys(caps, seller);
}

/**
 * Render a state statement in the reader's language. Kept separate from the
 * resolver so the capability decision stays testable without a message tree,
 * and so every surface renders the same entry the same way.
 *
 * The resolved entry carries the key it came from. A surface that needs to
 * distinguish one state from another — an icon, a colour, a different control —
 * compares that key. Branching on the rendered words instead would make the UI
 * change behaviour with the reader's language.
 */
export function resolveListingStateCopy(
  t: (key: string, params?: TParams) => string,
  keys: ListingStateCopyKeys | null,
): { key: string; label: string; subtitle?: string } | null {
  if (!keys) return null;
  return {
    key: keys.labelKey,
    label: t(keys.labelKey),
    subtitle:
      keys.bodyText ?? (keys.bodyKey ? t(keys.bodyKey, keys.bodyParams) : undefined),
  };
}
