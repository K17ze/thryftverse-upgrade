'use strict';
/**
 * Listing lifecycle status vocabulary — one definition for every client.
 *
 * The authority for this vocabulary is not the clients. It is:
 *  - `listings.status`, whose CHECK constraint admits exactly the seven values in
 *    PERSISTED_LISTING_STATUSES (backend/api/src/db/migrations/395_listing_commerce_fields.sql:87,
 *    built up through 031 and 157). `listingStatus.test.cjs` reads that constraint and asserts
 *    the two lists against each other, so a status cannot appear in the schema without the
 *    clients knowing it, and cannot stay in a client that the schema has retired.
 *  - `LISTING_STATUS_TRANSITIONS` in backend/api/src/lib/listingCommandService.ts, which the
 *    owner-facing command path and the owner-facing PATCH both validate against. The app copied
 *    that table by hand in hooks/inventory/types.ts; the copy is gone and the row affordances
 *    now read canListingTransition.
 *  - Two owner actions that are not commands and are not in the transition table:
 *    POST /listings/:id/schedule (draft → scheduled) and POST /listings/:id/unschedule
 *    (scheduled → draft), routes/listingLifecycle.ts. They are modelled here as owner actions,
 *    because a seller needs to know which of them a given listing accepts.
 *
 * What this file replaces in the native app: six private spellings of the same six words —
 * components/listing/editListingViewModels.ts, screens/ManageListingScreen.tsx,
 * components/inventory/InventoryRow.tsx, screens/ListingSuccessScreen.tsx,
 * hooks/inventory/types.ts, components/auction/create/auctionDraft.ts — each with its own key
 * path and its own idea of what a held listing is called. Four of those key paths exist only in
 * en.json, so twelve of the thirteen languages this app ships were shown English status words on
 * the seller's own surfaces.
 *
 * The defect that made the vocabulary worth owning. The app's Sell flow can schedule a listing
 * (screens/SellScreen.tsx → scheduledAt → backend/api/src/index.ts lands `status='scheduled'`).
 * No client type admitted 'scheduled': the API-boundary normaliser in services/listingMapper.ts
 * folded it to 'unknown', the inventory row had no badge for it, the row affordances fell through
 * to a default that offered Delete (a transition the command table does not permit), and the
 * auction picker offered it — while the lot engine rejects it outright
 * (routes/liveLotEngine.ts: a lot needs a listing that is active or already paused by a prior lot
 * in the same session). 'risk_pending', a status the schema admits and the API deliberately
 * returns "truthfully so a seller sees 'risk_pending'", was folded to 'unknown' on the same
 * boundary. A held or scheduled listing therefore read differently depending on which request
 * produced the row.
 */

/**
 * What `listings.status` can hold. Asserted against the migration's CHECK constraint by
 * listingStatus.test.cjs.
 */
const PERSISTED_LISTING_STATUSES = new Set([
  'draft', 'active', 'paused', 'sold', 'deleted', 'risk_pending', 'scheduled',
]);

/**
 * Spellings that are accepted on input and produced by nothing. `removed` names the same fact the
 * schema spells `deleted`; no migration admits it and no write produces it. `reserved` names a sale
 * awaiting payment — the platform spells that `sold`, and the app already files those rows under
 * Sold (the rule lives here now, in one place). Kept so an older cached row does not lose its
 * meaning, never as a status a surface may branch on.
 */
const LISTING_STATUS_ALIASES = new Map([
  ['removed', 'deleted'],
  ['reserved', 'sold'],
]);

/**
 * Not servable to a buyer. `sold` is deliberately NOT here: a sold listing stays publicly viewable,
 * it is simply not buyable. `scheduled` IS here: a listing its seller has queued has not been
 * published to the market, and every buyer-facing query (browse, search, feeds, the related rails)
 * already keeps it out. This is the rule, and the API reads it from here — the detail gate used to
 * hand-copy this list and omitted `scheduled`, which let a queued listing answer a direct link.
 */
const NON_PUBLIC_LISTING_STATUSES = new Set([
  'draft', 'paused', 'deleted', 'risk_pending', 'scheduled',
]);

/** The rows a buyer may be served: the exact complement of the list above, ordered as a SQL
 *  predicate emits it. Derived rather than written out, so a status added to either side of the
 *  decision cannot survive here as a fourth private spelling. */
const PUBLIC_LISTING_STATUSES = Object.freeze(
  [...PERSISTED_LISTING_STATUSES].filter((status) => !NON_PUBLIC_LISTING_STATUSES.has(status)),
);

/** The one status that means "on sale to a buyer right now", in its persisted spelling. Surfaces
 *  ask it through isLiveListingStatus; a query that must name the column value asks it through
 *  this. One fact, one literal. */
const LIVE_LISTING_STATUS = 'active';

/** No owner action and no system action can move a listing out of these. */
const TERMINAL_LISTING_STATUSES = new Set(['sold', 'deleted']);

/**
 * A hold the owner cannot lift. Transitions are blocked in every direction, delete included —
 * the risk review releases it, not the seller (listingCommandService.ts:41-56).
 */
const OWNER_HELD_LISTING_STATUSES = new Set(['risk_pending']);

/**
 * Owner-permitted lifecycle transitions, kept equal to the API's table
 * (listingCommandService.ts:49-56) by listingStatus.test.cjs. `scheduled` is present with an
 * empty list rather than absent: the command service refuses every command on a queued listing,
 * and an absent key and an empty list must not mean different things to a client.
 */
const LISTING_STATUS_TRANSITIONS = Object.freeze({
  active: Object.freeze(['paused', 'deleted', 'sold']),
  paused: Object.freeze(['active', 'deleted', 'sold']),
  draft: Object.freeze(['active', 'deleted']),
  scheduled: Object.freeze([]),
  risk_pending: Object.freeze([]),
  sold: Object.freeze([]),
  deleted: Object.freeze([]),
});

/**
 * Statuses the lot engine will accept for an auction (liveLotEngine.ts:1129-1145): active, or
 * already paused by a prior lot in the same session. Anything else is a 409.
 */
const AUCTION_CAPABLE_LISTING_STATUSES = new Set(['active', 'paused']);

/**
 * Statuses the seller must not be offered in the auction picker. Stricter than the lot engine on
 * purpose: the engine tolerates a paused row that its own earlier lot paused, but a picker that
 * lists a hidden listing invites a seller to auction something buyers cannot see.
 */
const AUCTION_PICKER_INELIGIBLE_STATUSES = new Set([
  'draft', 'paused', 'sold', 'deleted', 'risk_pending', 'scheduled',
  // Vocabularies adjacent to this one that some list payloads still carry.
  'completed', 'ended',
]);

function normaliseListingStatus(status) {
  return String(status ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
    .replace(/_+/g, '_');
}

/**
 * The canonical status for anything a client was handed: aliases resolved, casing and separators
 * folded, and anything the schema cannot hold returned as 'unknown'. 'unknown' is a client-side
 * sentinel, not a listing state — it is never sent to the API.
 */
function resolveListingStatus(status) {
  const key = normaliseListingStatus(status);
  if (PERSISTED_LISTING_STATUSES.has(key)) return key;
  const alias = LISTING_STATUS_ALIASES.get(key);
  if (alias) return alias;
  return 'unknown';
}

function isPersistedListingStatus(status) {
  return PERSISTED_LISTING_STATUSES.has(normaliseListingStatus(status));
}

function isTerminalStatus(status) {
  return TERMINAL_LISTING_STATUSES.has(resolveListingStatus(status));
}

function isOwnerHeldStatus(status) {
  return OWNER_HELD_LISTING_STATUSES.has(resolveListingStatus(status));
}

function isNonPublicStatus(status) {
  return NON_PUBLIC_LISTING_STATUSES.has(resolveListingStatus(status));
}

/**
 * The gate a buyer-facing read applies before it answers: may this row be served at all. Distinct
 * from isPurchasableStatus on purpose — a served row is not a buyable row. Unknown statuses are
 * not servable, so a row whose meaning this vocabulary cannot read stays private rather than
 * appearing in a catalogue under a guessed label.
 */
function isPubliclyViewableListingStatus(status) {
  const resolved = resolveListingStatus(status);
  return resolved !== 'unknown' && PUBLIC_LISTING_STATUSES.includes(resolved);
}

function isScheduledStatus(status) {
  return resolveListingStatus(status) === 'scheduled';
}

/** On sale to a buyer right now. */
function isLiveListingStatus(status) {
  return resolveListingStatus(status) === LIVE_LISTING_STATUS;
}

/** Buyable. A sold listing is viewable; a live listing is buyable. They are not the same claim. */
function isPurchasableStatus(status) {
  return isLiveListingStatus(status);
}

/** Mirrors `canListingTransition` in the API. Same table, same answer. */
function canListingTransition(fromStatus, toStatus) {
  const from = resolveListingStatus(fromStatus);
  const to = resolveListingStatus(toStatus);
  return (LISTING_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * Which lifecycle affordances a seller may be offered for a listing. A row never offers an action
 * the API would answer with a 409, and a status this file does not recognise offers nothing —
 * an unidentified listing is not a licence to guess (fail-closed).
 *
 * `schedule` and `unschedule` are not transitions in the command table; they are the two dedicated
 * owner routes in routes/listingLifecycle.ts, and they are the only owner action a queued listing
 * accepts.
 */
function resolveListingOwnerActions(status) {
  const resolved = resolveListingStatus(status);
  const allowed = LISTING_STATUS_TRANSITIONS[resolved] ?? [];
  const can = (to) => allowed.includes(to);
  return {
    canActivate: resolved === 'draft' && can('active'),
    canPause: can('paused'),
    canResume: resolved === 'paused' && can('active'),
    canMarkSold: can('sold'),
    canDelete: can('deleted'),
    canSchedule: resolved === 'draft',
    canUnschedule: resolved === 'scheduled',
  };
}

/**
 * Statuses the relist command accepts (routes/listingLifecycle.ts:
 * `RELISTABLE_STATUSES`). Not derived from the transition table, because relist is
 * not a transition: `sold` and `deleted` are terminal for every status command, and
 * relist answers them by cloning the listing into a new one. `sold` is the canonical
 * unsold/ended relist; `paused` is the seller-hidden equivalent, for an owner who
 * wants a fresh row rather than a resume. There is no `ended` status to match — the
 * enum has none, because a fixed-price listing never expires and an auction ends the
 * auction, not the listing.
 */
const RELISTABLE_LISTING_STATUSES = new Set(['sold', 'paused']);

/** Whether this listing may be offered the relist command. Same fail-closed rule as
 *  every other capability here: an unrecognised status is not a licence to guess. */
function canRelistListing(status) {
  return RELISTABLE_LISTING_STATUSES.has(resolveListingStatus(status));
}

/**
 * The Sold bucket: a completed sale, and a sale awaiting payment — which this vocabulary resolves
 * to `sold` (see LISTING_STATUS_ALIASES). It was a two-spelling rule copied in two files
 * (hooks/inventory/types.ts and hooks/inventory/useInventoryData.ts); it is one status test now.
 */
function isSoldBucketStatus(status) {
  return resolveListingStatus(status) === 'sold';
}

/**
 * Whether the auction picker may offer this listing. An absent or unrecognised status is not
 * evidence of ineligibility — some summary payloads carry no status at all, and hiding those rows
 * would empty the picker — so the rule is "refuse what is known to be ineligible" and the lot
 * engine stays authoritative at write time. Aliases resolve first: a row claiming `reserved` is
 * describing a completed sale, and a completed sale cannot be auctioned. The finished-row
 * spellings ('completed', 'ended') are refused on their own claim too: they are not statuses this
 * schema carries, but a payload using one is describing a lifecycle that is over.
 */
function isAuctionPickerEligibleStatus(status) {
  if (status === undefined || status === null) return true;
  const key = normaliseListingStatus(status);
  if (key === '') return true;
  if (AUCTION_PICKER_INELIGIBLE_STATUSES.has(key)) return false;
  const resolved = resolveListingStatus(key);
  if (resolved === 'unknown') return true;
  return !AUCTION_PICKER_INELIGIBLE_STATUSES.has(resolved);
}

/**
 * The one key path a status label lives at, inside the `listing` namespace:
 * `listing:status.<status>.label`, and `listing:status.unknown.label` for a value the schema
 * cannot hold. Same shape the order vocabulary uses (utils/orderDetailLogic.ts).
 */
function listingStatusLabelKey(status) {
  const resolved = resolveListingStatus(status);
  return `status.${resolved}.label`;
}

/** The explanation for the two states that need one — a hold, and a queue. */
function listingStatusExplanationKey(status) {
  const resolved = resolveListingStatus(status);
  if (resolved !== 'risk_pending' && resolved !== 'scheduled') return null;
  return `status.${resolved}.explanation`;
}

/**
 * The semantic tone a status earns. Names come from the same tone vocabulary the order surfaces
 * use (packages/domain/orderStatus.d.ts); each surface maps a tone to its own palette. Colour
 * follows the meaning, it is not the meaning (§13 — do not use colour alone).
 */
function getListingStatusTone(status) {
  const resolved = resolveListingStatus(status);
  switch (resolved) {
    case 'active': return 'active';
    case 'draft': return 'pending';
    case 'scheduled': return 'pending';
    case 'risk_pending': return 'warning';
    case 'paused': return 'warning';
    case 'sold': return 'muted';
    case 'deleted': return 'muted';
    default: return 'muted';
  }
}

module.exports = {
  PERSISTED_LISTING_STATUSES,
  LISTING_STATUS_ALIASES,
  NON_PUBLIC_LISTING_STATUSES,
  PUBLIC_LISTING_STATUSES,
  LIVE_LISTING_STATUS,
  TERMINAL_LISTING_STATUSES,
  OWNER_HELD_LISTING_STATUSES,
  LISTING_STATUS_TRANSITIONS,
  AUCTION_CAPABLE_LISTING_STATUSES,
  AUCTION_PICKER_INELIGIBLE_STATUSES,
  RELISTABLE_LISTING_STATUSES,
  normaliseListingStatus,
  resolveListingStatus,
  isPersistedListingStatus,
  isTerminalStatus,
  isOwnerHeldStatus,
  isNonPublicStatus,
  isPubliclyViewableListingStatus,
  isScheduledStatus,
  isLiveListingStatus,
  isPurchasableStatus,
  canListingTransition,
  resolveListingOwnerActions,
  canRelistListing,
  isSoldBucketStatus,
  isAuctionPickerEligibleStatus,
  listingStatusLabelKey,
  listingStatusExplanationKey,
  getListingStatusTone,
};
