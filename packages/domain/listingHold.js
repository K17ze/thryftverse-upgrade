'use strict';
/**
 * Listing hold vocabulary — *why* a listing that is not available is not available.
 *
 * `listings.status` answers what a listing is. It cannot answer why. A listing that another buyer
 * has taken into checkout, a listing a seller has unpublished, a listing a live auction is running
 * on, and a listing held by a co-own asset are all one row: `status = 'paused'`. Migration
 * 305_listing_pause_provenance.sql added the column that separates them:
 *
 *   ALTER TABLE listings ADD COLUMN IF NOT EXISTS pause_source TEXT
 *     CHECK (pause_source IN ('seller', 'checkout_reservation', 'auction', 'coown_asset'));
 *
 * The column exists because the automatic restores need it: a reservation expiry must not undo a
 * pause the seller made themselves (305:18, "automatic restores require pause_source =
 * '<their own source>'"), and 305:188 restores a listing only when `pause_source =
 * 'checkout_reservation'`. Migration 382 widened the *reservation table's* own source column
 * ('direct' / 'offer' / 'auction' / 'live_lot') and says plainly that "no read path filters on
 * it" — that vocabulary belongs to `listing_checkout_reservations`, not to a listing row.
 *
 * What this file replaces. Nothing. `pause_source` has never been read by a client: the only
 * mention of it in the native app is a comment (components/livestream/livestreamUtils.ts:175).
 * Every surface that shows an unavailable listing shows the same word for all four reasons.
 * Meanwhile `components/saved/savedItemSignals.ts` branches on `status === 'reserved'` — a
 * spelling no migration admits to `listings.status` (see listingStatus.js, whose alias table maps
 * `reserved` to `sold` on input) — so the branch the saved grid wrote for this exact case can
 * never fire, and a item held by another buyer's checkout is labelled as if its seller had
 * unpublished it.
 *
 * The rule this file enforces: a hold is claimed from the provenance, never from the status.
 * `status = 'paused'` with no provenance is a paused listing, and an unknown provenance is not a
 * hold either — a surface may not guess which of four very different situations it is looking at.
 */

const { resolveListingStatus } = require('./listingStatus.js');

/**
 * What `listings.pause_source` can hold. Asserted against the migration's CHECK constraint by
 * listingHold.test.cjs.
 */
const LISTING_HOLD_SOURCES = Object.freeze([
  'seller', 'checkout_reservation', 'auction', 'coown_asset',
]);

/**
 * What each hold means, for the surfaces that have to say it.
 *
 * `checkout_reservation` is the only one a buyer should read as "reserved": a bound checkout is
 * holding this item, and 305 restores it to 'active' when no active reservation remains, so the
 * unavailability has a stated end. `seller` is the seller's own choice and only the seller can
 * undo it. `auction` is the auction lifecycle's doing — the auction surfaces, not a saved tile,
 * are where that state is meaningful. `coown_asset` means the unit belongs to a co-own asset
 * market (routes/coOwn.ts:2871).
 */
const LISTING_HOLD_MEANING = Object.freeze({
  seller: 'A seller hid this listing from sale.',
  checkout_reservation: 'A checkout is holding this listing until it completes or expires.',
  auction: 'An auction lifecycle is holding this listing.',
  coown_asset: 'A co-own asset market holds this listing.',
});

/** A provenance value the column cannot hold — a corrupted or future row, not a hold to name. */
const UNKNOWN_HOLD_SOURCE = 'unknown';

/**
 * Read a provenance value. Absent or NULL means there is no provenance claim, which is different
 * from an unrecognised one: `null` answers "this row does not say why", `unknown` answers "this
 * row says something this vocabulary has never heard of". A surface must handle both, and neither
 * may be shown as a hold.
 */
function resolveListingHoldSource(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return UNKNOWN_HOLD_SOURCE;
  const normalised = value.trim().toLowerCase();
  if (normalised === '') return null;
  return LISTING_HOLD_SOURCES.includes(normalised) ? normalised : UNKNOWN_HOLD_SOURCE;
}

/**
 * A row's hold, or null when the row does not carry one.
 *
 * Deliberately refuses a hold on any row that is not `paused`, whatever its provenance column
 * says. Every write that creates a hold sets status and provenance together
 * (index.ts:35466 for a checkout, routes/auctions.ts and index.ts:40512 for an auction,
 * routes/coOwn.ts:2871 for a co-own asset) and every restore clears the provenance
 * (`status = 'active', pause_source = NULL`), so a provenance left on a row that is not paused is
 * a row this vocabulary cannot trust — not a hold to put in front of a user.
 */
function listingHoldOf(row) {
  if (!row || typeof row !== 'object') return null;
  if (resolveListingStatus(row.status) !== 'paused') return null;
  // `holdSource` is the spelling this function's own output takes on a mapped client row, accepted
  // so the API boundary and the surface that renders it go through one resolver instead of the
  // surface comparing a spelling it typed out by hand.
  const source = resolveListingHoldSource(row.holdSource ?? row.pauseSource ?? row.pause_source);
  if (source === null || source === UNKNOWN_HOLD_SOURCE) return null;
  return { source };
}

/** Whether a row is held by a checkout — the only hold a buyer's surface calls "Reserved". */
function isCheckoutHeldListing(row) {
  return listingHoldOf(row)?.source === 'checkout_reservation';
}

/** Whether a row is unavailable and this app has no idea why. Rendered as "unavailable", never as
 *  a guessed reason. */
function isUnexplainedListingPause(row) {
  if (!row || typeof row !== 'object') return false;
  if (resolveListingStatus(row.status) !== 'paused') return false;
  return listingHoldOf(row) === null;
}

/**
 * The tone a hold earns, in the same tone vocabulary `listingStatus.js` defines and the order
 * surfaces already use. Colour follows the meaning; it is not the meaning.
 *
 * A checkout hold is a transaction in progress — it is neither a warning to the seller nor a
 * finished thing, so it takes the same tone a queued listing takes. A seller's own pause is the
 * one hold that is the seller's problem to fix. An auction hold is the lifecycle working as
 * intended. A co-own asset hold is not actionable at all from a listing surface.
 */
function getListingHoldTone(source) {
  switch (resolveListingHoldSource(source)) {
    case 'checkout_reservation': return 'pending';
    case 'seller': return 'warning';
    case 'auction': return 'pending';
    case 'coown_asset': return 'muted';
    default: return 'warning';
  }
}

/**
 * The one key path a hold's word lives at, in the same `status.<x>.label` shape the listing status
 * vocabulary uses (packages/domain/listingStatus.js): a hold is a reason a listing is unavailable,
 * so a surface names it in the same badge it uses for every other unavailability, and one listing
 * cannot read differently in two places.
 *
 * A checkout hold and an auction hold have words of their own, because the row states both: a bound
 * checkout, or `pause_source = 'auction'` written when the auction is created (index.ts:40569) and
 * lifted by the settlement sweep (routes/auctions.ts:773). Naming the auction hold is not a
 * decoration: the API's own detail gate already answers LISTING_IN_AUCTION for it, and while this
 * vocabulary had no word for it, every surface that read that code fell back to "Paused" — which
 * tells a seller their item is hidden when they listed it for auction, and tells a buyer an auction
 * lot is a seller's mistake.
 *
 * A co-owned unit and a pause with no provenance are still labelled by the status. A co-own hold's
 * reason belongs to the co-own market, which a listing row cannot describe, and an unexplained pause
 * is only ever "not on sale" — saying more than that would be inventing a cause.
 */
function listingHoldLabelKey(source) {
  const resolved = resolveListingHoldSource(source);
  if (resolved === 'checkout_reservation') return 'status.reserved.label';
  if (resolved === 'auction') return 'status.inAuction.label';
  return null;
}

/**
 * The `status.<x>.explanation` key that says why a hold exists, or null when this vocabulary has no
 * sentence for it. Null is not an invitation to borrow another state's sentence: "the seller paused
 * this listing" is false for a row an auction or a co-owned asset is holding, and a surface with no
 * explanation for a provenance must fall back to saying only that the item is not available.
 */
function listingHoldExplanationKey(source) {
  const resolved = resolveListingHoldSource(source);
  if (resolved === 'checkout_reservation') return 'status.reserved.explanation';
  if (resolved === 'auction') return 'status.inAuction.explanation';
  return null;
}

/**
 * A held listing is refused, not failed — and the refusal needs one vocabulary, not six.
 *
 * `LISTING_HOLD_REFUSED_REASON` is what a listing command reports on its per-item receipt when it
 * will not return a held listing to `active` (backend/api/src/lib/listingCommandService.ts; the batch
 * route persists that reason per item and returns it to the client). `LISTING_HOLD_REFUSED_CODE` is
 * what the single-row PATCH reports for the same refusal (backend/api/src/index.ts). They are
 * different vocabularies on purpose — one keys a receipt, the other keys an HTTP error body — and a
 * surface that counts a refusal as a failure is telling the seller their item broke when in fact a
 * buyer is mid-checkout on it.
 */
const LISTING_HOLD_REFUSED_REASON = 'listing_on_checkout_hold';
const LISTING_HOLD_REFUSED_CODE = 'LISTING_ON_HOLD';

/** Whether a command receipt was refused specifically because a buyer's checkout is open on it. */
function isListingHoldRefusal(reason) {
  return reason === LISTING_HOLD_REFUSED_REASON;
}

/** Whether an API error code is this refusal and nothing else. */
function isListingHoldRefusalCode(code) {
  return code === LISTING_HOLD_REFUSED_CODE;
}

module.exports = {
  LISTING_HOLD_SOURCES,
  LISTING_HOLD_MEANING,
  UNKNOWN_HOLD_SOURCE,
  LISTING_HOLD_REFUSED_REASON,
  LISTING_HOLD_REFUSED_CODE,
  resolveListingHoldSource,
  listingHoldOf,
  isCheckoutHeldListing,
  isUnexplainedListingPause,
  getListingHoldTone,
  listingHoldLabelKey,
  listingHoldExplanationKey,
  isListingHoldRefusal,
  isListingHoldRefusalCode,
};
