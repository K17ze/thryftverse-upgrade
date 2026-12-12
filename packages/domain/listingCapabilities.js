'use strict';
/**
 * Listing capability resolution — one definition of whether a listing can be bought or offered,
 * and when it cannot, why. Shared by every client that renders a product page.
 *
 * `listings.status` says what a listing is. `listings.pause_source` (migration
 * 305_listing_pause_provenance.sql) says why a paused listing is paused. `listings.accepts_offers`
 * (migration 378, NOT NULL DEFAULT true) says whether the seller takes offers on it at all. Whether
 * a surface may put a Buy or an Offer control in front of a buyer is a decision over all three, and
 * it is the same decision on every client. It was not.
 *
 * What this file replaces, and the drift that made it worth owning:
 *
 *  - The browser client resolved the decision in its own file (web/src/lib/commerce/capabilities.ts)
 *    against four hand-written tables — `PURCHASABLE_STATUSES` ('active', 'live', 'listed',
 *    'available'), `PAUSED_STATUSES` ('paused', 'inactive', 'on hold', 'on_hold'),
 *    `DRAFT_STATUSES`, `REMOVED_STATUSES` ('removed', 'deleted', 'archived', 'ended', 'rejected') —
 *    ten spellings for four facts, and its contract's own status union
 *    (web/src/lib/contracts/domain.ts:97) admits `reserved`, `removed` and `unknown`, which
 *    `listings.status` cannot hold. `listingStatus.js` was written to retire exactly this, and this
 *    surface had not read it.
 *  - `status === 'reserved'` is a branch that can never fire, and where a reservation does appear
 *    it is a `paused` row whose `pause_source` is 'checkout_reservation'. The browser client receives
 *    `holdSource` from the very payload that feeds the native product page (index.ts:18933,
 *    index.ts:21190) and ignores it, so an item another buyer is mid-checkout on reads, in the
 *    browser, as "Paused by the seller" — a statement about the seller that is false.
 *  - `scheduled` was filed under `DRAFT_STATUSES` ("This listing isn't available to buy") and
 *    `risk_pending` fell through to "Purchase availability couldn't be verified". Both are states this
 *    vocabulary has words for, and both have different answers: a queued listing becomes buyable on a
 *    date its seller set; a moderated listing is held by a review the seller cannot lift.
 *  - A `price_gbp` of 0 was treated differently by each client. The column allows it
 *    (`NUMERIC(12, 2) NOT NULL CHECK (price_gbp >= 0)`, 001_init.sql:12), so the app has to decide
 *    what it means, and the backend has already decided: the offer route answers 409 when a listing
 *    has no positive price (routes/listingOffers.ts:105), the seller hub counts `price_gbp <= 0` as
 *    an incomplete listing (routes/sellerHub.ts:619), the co-own and promotion paths treat it as
 *    absent. So `missing_price` means *this listing has no price a purchase can use*, including a
 *    stored zero — and the native product page, which only tested for null, was offering Buy Now on a
 *    listing every server-side path calls unpriced.
 *  - The offer opt-out was honoured in one place on the browser client and not another.
 *    `listings.accepts_offers` reaches the wire as `openToOffers` (index.ts:18968), and the browser
 *    client's own helper says "The wire carries no per-listing accepts-offers flag" — a comment its
 *    own mapper contradicts (web/src/lib/api/mappers.ts:398). Meanwhile the offer route answers 409
 *    OFFERS_DISABLED on that flag (routes/listingOffers.ts:519), so a page that renders "Make an
 *    offer" without reading it is showing a control that can only produce an error.
 *
 * What this file deliberately does NOT return: display strings. It returns the semantic reason, and
 * each client maps it to its own copy — the native app through its `listing.status.*` and
 * `commerce.detail.dock.*` catalogues, the browser client through its state-copy table. It also does
 * not decide the two gates that are not the listing's own facts: whether the seller is away or
 * restricted, and whether the person asking owns the item. Only a client knows who is asking, and the
 * API enforces the seller gates with a 409.
 */

const { resolveListingStatus, LIVE_LISTING_STATUS } = require('./listingStatus.js');
const { listingHoldOf } = require('./listingHold.js');

/**
 * Why a listing is not buyable, in one closed vocabulary. Every value here is a fact this app can
 * state truthfully; 'status_unknown' is the fail-closed answer for a row this vocabulary cannot read,
 * never a default a surface reaches for because it ran out of branches.
 */
const LISTING_CAPABILITY_REASONS = Object.freeze([
  'sold',
  'on_hold',
  'paused',
  'draft',
  'removed',
  'scheduled',
  'under_review',
  'status_unknown',
  'missing_price',
  'missing_seller',
]);

function isListingCapabilityReason(value) {
  return typeof value === 'string' && LISTING_CAPABILITY_REASONS.includes(value);
}

/**
 * A price a purchase can use. Numeric strings are accepted because Postgres returns NUMERIC as text
 * and the API projects `price_gbp::text` deliberately; a zero is not a usable price, because no
 * server-side path treats it as one (see the header).
 */
function isBuyableListingPrice(value) {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof amount === 'number' && Number.isFinite(amount) && amount > 0;
}

/**
 * The status a row is claiming, with the one fallback both clients needed and each wrote by hand: a
 * payload that carries no status but does say the item sold is claiming a sale.
 */
function resolvedListingStatusOf(row) {
  if (!row || typeof row !== 'object') return 'unknown';
  return resolveListingStatus(row.status ?? (row.isSold === true ? 'sold' : undefined));
}

/** Whether this row is claiming a completed sale. Derived from the status, never from a flag. */
function isSoldListing(row) {
  return resolvedListingStatusOf(row) === 'sold';
}

/**
 * Whether the seller has closed this listing to offers. Only an explicit false is a decision; absent
 * or null means the payload did not project the column, and the column's own default is open — a
 * surface must not close an offer path the seller never closed. Both wire spellings are read
 * (`openToOffers` from the PDP and search payloads, `acceptsOffers` from the native contract) so no
 * client has to know which request produced its row.
 */
function isSellerOfferOptOut(row) {
  if (!row || typeof row !== 'object') return false;
  // Every spelling the wire uses is read, and an explicit false in any of them is a decision the
  // seller made. The three spellings project one column, so a row carrying two that disagree is a
  // composing bug — and hiding an offer the seller would have taken is a smaller error than offering
  // one the offer route answers 409 OFFERS_DISABLED on.
  return [row.acceptsOffers, row.openToOffers, row.accepts_offers].includes(false);
}

/**
 * Why this listing cannot be bought, or null when the listing itself is buyable.
 *
 * The order is the rule, not an implementation detail. Sale state is read first because it is the
 * only claim that must win everywhere: a sold listing is still publicly viewable, it is simply not
 * buyable. A pause is read *through its provenance* before it is read as a pause, because
 * `status = 'paused'` is one word for four different situations (a seller's own choice, another
 * buyer's checkout, a live auction, a co-own asset) and only one of them is the seller's to undo.
 * Price and seller are read last: they only matter once the listing is otherwise on sale, and a
 * listing whose payload carried neither is not a listing a purchase can be trusted with.
 */
function resolveListingCapabilityReason(row) {
  const status = resolvedListingStatusOf(row);
  if (status === 'sold') return 'sold';
  if (status === 'paused') {
    // A hold is a pause someone other than the seller caused. The API's own detail gate makes the
    // same split (index.ts:18761-18766): 'checkout_reservation' answers LISTING_ON_HOLD, 'auction'
    // answers LISTING_IN_AUCTION, and LISTING_PAUSED is reserved for a provenance of 'seller' or no
    // provenance at all. Reading a seller pause as a hold instead loses the one sentence the app is
    // entitled to give it — "paused by the seller" — and keeps a sentence it is not entitled to give
    // an auction lot or a co-owned unit.
    const hold = listingHoldOf(row);
    return hold && hold.source !== 'seller' ? 'on_hold' : 'paused';
  }
  if (status === 'draft') return 'draft';
  if (status === 'deleted') return 'removed';
  if (status === 'scheduled') return 'scheduled';
  if (status === 'risk_pending') return 'under_review';
  if (status !== LIVE_LISTING_STATUS) return 'status_unknown';
  if (!isBuyableListingPrice(row?.price)) return 'missing_price';
  if (!row?.sellerId && !row?.seller) return 'missing_seller';
  return null;
}

/** Whether this listing is buyable on its own facts. Seller state and viewer identity are separate. */
function isListingBuyable(row) {
  return resolveListingCapabilityReason(row) === null;
}

/**
 * Whether this listing can take an offer right now: buyable, and not closed to offers by its seller.
 *
 * Both halves matter. A facet count or a filter that counts a sold, paused, queued or moderated
 * listing as open to offers is advertising an offer the offer route would refuse; an offer control on
 * a listing whose seller opted out is a control that can only answer 409 OFFERS_DISABLED.
 */
function isOfferableListing(row) {
  if (resolveListingCapabilityReason(row) !== null) return false;
  return !isSellerOfferOptOut(row);
}

/**
 * Why this listing is not on the shelf for the person asking.
 *
 * A capability reason answers "can this be bought or offered". A visibility reason answers a different
 * question — "why did this listing refuse to open for me" — and the two are not interchangeable: a
 * lot held by a live auction and a lot held by another buyer's checkout are both unbuyable for the
 * same reason, and only one of them is something the buyer can wait out.
 *
 * These are the answer codes the listing detail gate returns (`{ ok: false, code }` with a 403), so
 * they are part of the API contract and are named here once instead of being spelled out again in the
 * gate that produces them and in each client that reads them. `LISTING_NOT_PUBLIC` is the fail-closed
 * answer for a row this vocabulary cannot name — including a co-owned unit held by `coown_asset`,
 * whose hold is real but whose reason belongs to a different domain the listing row cannot describe.
 */
const LISTING_VISIBILITY_REASONS = Object.freeze({
  onHold: 'LISTING_ON_HOLD',
  inAuction: 'LISTING_IN_AUCTION',
  draft: 'LISTING_IS_DRAFT',
  scheduled: 'LISTING_SCHEDULED',
  underReview: 'LISTING_UNDER_REVIEW',
  pausedBySeller: 'LISTING_PAUSED',
  removed: 'LISTING_REMOVED',
  notPublic: 'LISTING_NOT_PUBLIC',
});

const LISTING_VISIBILITY_REASON_VALUES = Object.freeze(
  Object.values(LISTING_VISIBILITY_REASONS),
);

function isListingVisibilityReason(value) {
  return typeof value === 'string' && LISTING_VISIBILITY_REASON_VALUES.includes(value);
}

/**
 * The reason to answer a 403 with, for a listing the viewer may not see.
 *
 * Provenance is read before status, and that order is the whole point: `status = 'paused'` is one
 * word for four situations, and the two holds a buyer can actually wait out are named from
 * `listings.pause_source` rather than guessed from the status. A seller pause keeps the sentence a
 * seller pause deserves. A pause with no provenance — and one whose provenance this vocabulary does
 * not recognise, which is not a hold at all — keeps the answer the API has always given, because the
 * column permits a pause with no stated cause and the row attributes it to its seller. A co-own hold
 * is a real hold whose reason belongs to a market the listing row cannot describe, so it takes the
 * fail-closed answer.
 *
 * This function does not decide whether the listing *is* private — that is the caller's gate, and it
 * also weighs the viewer's identity and role. It names the reason a private listing is private.
 */
function resolveListingVisibilityReason(row) {
  const hold = listingHoldOf(row);
  const source = hold ? hold.source : null;
  if (source === 'checkout_reservation') return LISTING_VISIBILITY_REASONS.onHold;
  if (source === 'auction') return LISTING_VISIBILITY_REASONS.inAuction;

  const status = resolvedListingStatusOf(row);
  if (status === 'draft') return LISTING_VISIBILITY_REASONS.draft;
  if (status === 'scheduled') return LISTING_VISIBILITY_REASONS.scheduled;
  if (status === 'risk_pending') return LISTING_VISIBILITY_REASONS.underReview;
  if (status === 'paused' && (source === null || source === 'seller')) {
    return LISTING_VISIBILITY_REASONS.pausedBySeller;
  }
  if (status === 'deleted') return LISTING_VISIBILITY_REASONS.removed;
  return LISTING_VISIBILITY_REASONS.notPublic;
}

module.exports = {
  LISTING_CAPABILITY_REASONS,
  isListingCapabilityReason,
  isBuyableListingPrice,
  resolvedListingStatusOf,
  isSoldListing,
  isSellerOfferOptOut,
  resolveListingCapabilityReason,
  isListingBuyable,
  isOfferableListing,
  LISTING_VISIBILITY_REASONS,
  LISTING_VISIBILITY_REASON_VALUES,
  isListingVisibilityReason,
  resolveListingVisibilityReason,
};
