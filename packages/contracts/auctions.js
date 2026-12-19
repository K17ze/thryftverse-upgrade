'use strict';

// Runtime validators for the auction wire contracts declared in
// auctions.d.ts. Dependency-free CommonJS — runnable under plain Node for
// backend API tests and any client that parses at the fetch boundary.
//
// Validators check the fields the serializers own and pass unknown keys
// through (newer optional fields may exist on the wire before the parser
// learns them — see packages/contracts/README.md "Parser boundary note").
// GBP amounts are major-unit decimal numbers; times are ISO-8601 strings;
// null is a stated absence.

// Closed backend vocabularies. These were hand-copied mirrors of the unions the
// serializers compute (backend/api/src/lib/auctionClock.ts and friends), and a copied
// vocabulary is exactly what drifted: the native app's own copy of
// AUCTION_TERMINAL_REASONS carried three members the resolver never produces. They are
// now the ones packages/domain/auctionStatus.js owns, which auctionStatus.test.cjs
// asserts member-for-member against resolveCanonicalLifecycle. A drifted value fails
// loudly here instead of passing through silently, and cannot be written here at all.
const {
  CANONICAL_AUCTION_STATUSES: AUCTION_LIFECYCLES,
  AUCTION_TERMINAL_REASONS,
} = require('../domain/auctionStatus.js');

const AUCTION_VIEWER_STATES = new Set([
  'not_participating',
  'watching',
  'leading',
  'outbid',
  'won',
  'lost',
  'seller',
]);

const AUCTION_RESERVE_STATUSES = new Set(['not_set', 'met', 'not_met']);
const AUCTION_BID_STATES = new Set(['active', 'leading', 'outbid', 'won', 'lost']);
const AUCTION_BID_RETRACTION_REASONS = new Set([
  'wrong_amount',
  'description_changed',
  'seller_unreachable',
]);
const AUCTION_PAYMENT_STATUSES = new Set(['pending', 'paid', 'failed', 'unpaid']);
const AUCTION_MEDIA_KINDS = new Set(['image', 'video']);
const AUCTION_HOME_ATTENTION_REASONS = new Set([
  'won_action',
  'outbid',
  'leading_ending',
  'leading',
  'watching_ending',
]);
const AUCTION_VIEWER_ROLES = new Set(['anonymous', 'seller', 'bidder', 'spectator']);
const AUCTION_RETRACTION_VIEWER_REASONS = new Set([
  'allowed',
  'window_closed',
  'auction_not_live',
  'no_live_bids',
]);

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`);
  }
  return value;
}

function requiredText(value, key, label) {
  if (typeof value[key] !== 'string' || !value[key].trim()) {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

/** `string | null` — the key must be present; null is a stated absence. */
function nullableText(value, key, label) {
  const v = value[key];
  if (v !== null && typeof v !== 'string') {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

function requiredNumber(value, key, label, { positive = false, nonNegative = false, integer = false } = {}) {
  const number = value[key];
  if (
    typeof number !== 'number' ||
    !Number.isFinite(number) ||
    (positive && number <= 0) ||
    (nonNegative && number < 0) ||
    (integer && !Number.isSafeInteger(number))
  ) {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

/** `number | null` — the key must be present; null is a stated absence. */
function nullableNumber(value, key, label, opts = {}) {
  if (value[key] === null) return;
  requiredNumber(value, key, label, opts);
}

function requiredBoolean(value, key, label) {
  if (typeof value[key] !== 'boolean') {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

function optionalBoolean(value, key, label) {
  if (value[key] === undefined) return;
  requiredBoolean(value, key, label);
}

function optionalNumber(value, key, label, opts = {}) {
  if (value[key] === undefined || value[key] === null) return;
  requiredNumber(value, key, label, opts);
}

function optionalText(value, key, label) {
  if (value[key] === undefined || value[key] === null) return;
  if (typeof value[key] !== 'string') {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

function memberOf(value, key, set, label) {
  if (!set.has(value[key])) {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
}

function nullableMemberOf(value, key, set, label) {
  if (value[key] === null) return;
  memberOf(value, key, set, label);
}

function assertOkEnvelope(response, label) {
  if (response.ok !== true) {
    throw new TypeError(`Invalid ${label} ok`);
  }
}

// ── Entity asserts ─────────────────────────────────────────────────────

function assertAuctionSeller(value, label = 'auction seller') {
  const seller = record(value, label);
  requiredText(seller, 'id', label);
  requiredText(seller, 'username', label);
  nullableText(seller, 'displayName', label);
  nullableText(seller, 'avatarUrl', label);
  return seller;
}

function assertAuctionAntiSniping(value, label = 'auction antiSniping') {
  const policy = record(value, label);
  requiredBoolean(policy, 'enabled', label);
  nullableNumber(policy, 'windowSeconds', label, { nonNegative: true, integer: true });
  nullableNumber(policy, 'extensionSeconds', label, { nonNegative: true, integer: true });
  nullableNumber(policy, 'maxExtensions', label, { nonNegative: true, integer: true });
  return policy;
}

function assertAuctionViewerPreBid(value, label = 'auction viewerPreBid') {
  const preBid = record(value, label);
  requiredNumber(preBid, 'id', label, { positive: true, integer: true });
  requiredNumber(preBid, 'amountGbp', label, { positive: true });
  nullableNumber(preBid, 'maxBidGbp', label, { positive: true });
  requiredText(preBid, 'createdAt', label);
  return preBid;
}

function assertAuctionMediaDerivative(value, label = 'auction media derivative') {
  const derivative = record(value, label);
  requiredText(derivative, 'variant', label);
  requiredText(derivative, 'url', label);
  nullableNumber(derivative, 'width', label, { positive: true, integer: true });
  nullableNumber(derivative, 'height', label, { positive: true, integer: true });
  requiredText(derivative, 'format', label);
  requiredText(derivative, 'contentType', label);
  return derivative;
}

function assertAuctionMediaItem(value, label = 'auction media item') {
  const item = record(value, label);
  requiredText(item, 'id', label);
  requiredText(item, 'type', label);
  requiredText(item, 'url', label);
  nullableNumber(item, 'width', label, { positive: true, integer: true });
  nullableNumber(item, 'height', label, { positive: true, integer: true });
  nullableText(item, 'blurhash', label);
  nullableNumber(item, 'focalX', label);
  nullableNumber(item, 'focalY', label);
  nullableText(item, 'posterUrl', label);
  nullableText(item, 'posterVerifiedAt', label);
  requiredNumber(item, 'order', label, { nonNegative: true, integer: true });
  nullableText(item, 'lqip', label);
  if (!Array.isArray(item.derivatives)) {
    throw new TypeError(`Invalid ${label} derivatives`);
  }
  item.derivatives.forEach((d) => assertAuctionMediaDerivative(d, `${label} derivative`));
  return item;
}

/**
 * Cover-media derivative projection (AuctionCoverMediaContract) — the
 * card placeholder grammar every auction list read carries. Validated
 * when present; tolerated absent at the boundary like `hasWinner`, so a
 * payload predating the field does not hard-fail the read. Null is the
 * stated absence: no media row demonstrably owns the row's imageUrl.
 */
function nullableCoverMedia(value, key, label) {
  const cover = value[key];
  if (cover === undefined || cover === null) return;
  const entry = record(cover, `${label} ${key}`);
  memberOf(entry, 'kind', AUCTION_MEDIA_KINDS, `${label} ${key}`);
  nullableText(entry, 'blurhash', `${label} ${key}`);
  nullableText(entry, 'lqip', `${label} ${key}`);
  if (entry.focalPoint !== null) {
    const focal = record(entry.focalPoint, `${label} ${key} focalPoint`);
    requiredNumber(focal, 'x', `${label} ${key} focalPoint`);
    requiredNumber(focal, 'y', `${label} ${key} focalPoint`);
  }
  if (!Array.isArray(entry.derivatives)) {
    throw new TypeError(`Invalid ${label} ${key} derivatives`);
  }
  entry.derivatives.forEach((d) => assertAuctionMediaDerivative(d, `${label} ${key} derivative`));
}

/** The universal auction row — every field the board list, home rails,
 *  watchlist and detail serializers all emit. */
function assertAuctionCard(value, label = 'auction') {
  const auction = record(value, label);
  for (const key of [
    'id', 'listingId', 'title', 'startsAt', 'endsAt', 'createdAt',
  ]) {
    requiredText(auction, key, label);
  }
  assertAuctionSeller(auction.seller, `${label} seller`);
  nullableText(auction, 'imageUrl', label);
  nullableText(auction, 'brand', label);
  nullableText(auction, 'category', label);
  nullableText(auction, 'conditionLabel', label);
  requiredNumber(auction, 'startingBidGbp', label, { nonNegative: true });
  requiredNumber(auction, 'currentBidGbp', label, { nonNegative: true });
  requiredNumber(auction, 'minimumNextBidGbp', label, { nonNegative: true });
  nullableNumber(auction, 'buyNowPriceGbp', label, { nonNegative: true });
  nullableNumber(auction, 'reservePriceGbp', label, { nonNegative: true });
  requiredNumber(auction, 'bidCount', label, { nonNegative: true, integer: true });
  memberOf(auction, 'lifecycle', AUCTION_LIFECYCLES, label);
  nullableMemberOf(auction, 'terminalReason', AUCTION_TERMINAL_REASONS, label);
  memberOf(auction, 'viewerState', AUCTION_VIEWER_STATES, label);
  requiredBoolean(auction, 'isWatched', label);
  // Identity-privacy pair: hasWinner is the public fact, winnerBidderId
  // the entitled identity (raw for the winner/seller, null otherwise).
  // Validated when present — a pre-flag payload must not hard-fail the
  // read at the parser boundary (see the boundary note above).
  optionalBoolean(auction, 'hasWinner', label);
  nullableText(auction, 'winnerBidderId', label);
  return auction;
}

/** GET /auctions row — card plus reserve posture, counts, raw status
 *  and settlement timestamps. reserveStatus/reserveMet are required
 *  here (the list always emits them). */
function assertAuctionListItem(value, label = 'auction list item') {
  const auction = assertAuctionCard(value, label);
  memberOf(auction, 'reserveStatus', AUCTION_RESERVE_STATUSES, label);
  requiredBoolean(auction, 'reserveMet', label);
  requiredNumber(auction, 'preBidCount', label, { nonNegative: true, integer: true });
  requiredNumber(auction, 'watcherCount', label, { nonNegative: true, integer: true });
  requiredText(auction, 'status', label);
  nullableText(auction, 'cancelledAt', label);
  nullableText(auction, 'settledAt', label);
  nullableCoverMedia(auction, 'coverMedia', label);
  return auction;
}

/** GET /auctions/home mapRow — card plus counts/status/timestamps; the
 *  home projection does not select reserveStatus/reserveMet. */
function assertAuctionHomeItem(value, label = 'auction home item') {
  const auction = assertAuctionCard(value, label);
  requiredNumber(auction, 'preBidCount', label, { nonNegative: true, integer: true });
  requiredNumber(auction, 'watcherCount', label, { nonNegative: true, integer: true });
  requiredText(auction, 'status', label);
  nullableText(auction, 'cancelledAt', label);
  nullableText(auction, 'settledAt', label);
  nullableCoverMedia(auction, 'coverMedia', label);
  return auction;
}

/** GET /auctions/watchlist row — card plus watch metadata; isWatched is
 *  the literal true and no status/counts are projected. */
function assertAuctionWatchlistItem(value, label = 'auction watchlist item') {
  const auction = assertAuctionCard(value, label);
  if (auction.isWatched !== true) {
    throw new TypeError(`Invalid ${label} isWatched`);
  }
  requiredText(auction, 'watchedAt', label);
  nullableCoverMedia(auction, 'coverMedia', label);
  return auction;
}

/** GET /auctions/:auctionId `auction` — the full detail projection. */
function assertAuctionDetail(value, label = 'auction detail') {
  const auction = assertAuctionListItem(value, label);
  if (!Array.isArray(auction.mediaItems)) {
    throw new TypeError(`Invalid ${label} mediaItems`);
  }
  auction.mediaItems.forEach((item, i) => assertAuctionMediaItem(item, `${label} mediaItems[${i}]`));
  nullableText(auction, 'mediaFrozenAt', label);
  nullableText(auction, 'description', label);
  nullableNumber(auction, 'listingPriceGbp', label, { nonNegative: true });
  requiredNumber(auction, 'minIncrementGbp', label, { nonNegative: true });
  requiredBoolean(auction, 'buyNowWithdrawn', label);
  if (auction.viewerPreBid !== null) {
    assertAuctionViewerPreBid(auction.viewerPreBid, `${label} viewerPreBid`);
  }
  nullableText(auction, 'paymentDeadlineAt', label);
  nullableText(auction, 'secondChanceOfferedTo', label);
  // Recipient-ness flag — validated when present, tolerated absent at
  // the boundary like hasWinner.
  optionalBoolean(auction, 'viewerIsSecondChanceRecipient', label);
  nullableText(auction, 'paidAt', label);
  nullableNumber(auction, 'viewerHighestBid', label, { nonNegative: true });
  nullableNumber(auction, 'viewerMaxBidGbp', label, { nonNegative: true });
  if (auction.auctionSequence !== null) {
    requiredNumber(auction, 'auctionSequence', label, { nonNegative: true, integer: true });
  }
  requiredNumber(auction, 'extensionCount', label, { nonNegative: true, integer: true });
  assertAuctionAntiSniping(auction.antiSniping, `${label} antiSniping`);
  // fulfilment is emitted literally null today; tolerate absence so a
  // future payload object does not hard-fail the whole read.
  if (auction.fulfilment !== undefined && auction.fulfilment !== null) {
    throw new TypeError(`Invalid ${label} fulfilment`);
  }
  requiredBoolean(auction, 'buyerProtection', label);
  return auction;
}

/** Bid-ledger row — detail bidActivity (isViewer present, auctionId
 *  absent) and GET /:id/bids items (auctionId present, isViewer absent)
 *  share this assertion; both optionalities are wire reality. */
function assertAuctionBidActivity(value, label = 'auction bid activity') {
  const bid = record(value, label);
  requiredNumber(bid, 'id', label, { positive: true, integer: true });
  optionalText(bid, 'auctionId', label);
  requiredText(bid, 'bidderId', label);
  requiredText(bid, 'bidderUsername', label);
  requiredNumber(bid, 'amountGbp', label, { positive: true });
  requiredText(bid, 'createdAt', label);
  requiredBoolean(bid, 'isAuto', label);
  optionalBoolean(bid, 'isViewer', label);
  nullableText(bid, 'retractedAt', label);
  nullableText(bid, 'retractedReason', label);
  return bid;
}

/** GET /users/me/auction-bids row — own bid plus the nested auction
 *  card (slimmer than the board row; no seller block, no watch fields).
 *  `startsAt` is required because the lifecycle the row reports was
 *  computed from it: a client handed only the close cannot tell an open
 *  lot from one that has not started. */
function assertAuctionMyBid(value, label = 'auction my bid') {
  const bid = record(value, label);
  requiredNumber(bid, 'id', label, { positive: true, integer: true });
  requiredText(bid, 'auctionId', label);
  requiredNumber(bid, 'amountGbp', label, { positive: true });
  requiredText(bid, 'createdAt', label);
  memberOf(bid, 'bidState', AUCTION_BID_STATES, label);
  const auction = record(bid.auction, `${label} auction`);
  for (const key of ['id', 'title', 'sellerId', 'sellerUsername', 'listingId', 'startsAt', 'endsAt']) {
    requiredText(auction, key, `${label} auction`);
  }
  nullableText(auction, 'imageUrl', `${label} auction`);
  requiredNumber(auction, 'currentBidGbp', `${label} auction`, { nonNegative: true });
  requiredNumber(auction, 'bidCount', `${label} auction`, { nonNegative: true, integer: true });
  // Required because the producing route derives it from the row it already joined. A bidder's board
  // without it reports a standing whose consequence is unknown.
  memberOf(auction, 'reserveStatus', AUCTION_RESERVE_STATUSES, `${label} auction`);
  requiredBoolean(auction, 'reserveMet', `${label} auction`);
  memberOf(auction, 'lifecycle', AUCTION_LIFECYCLES, `${label} auction`);
  nullableMemberOf(auction, 'terminalReason', AUCTION_TERMINAL_REASONS, `${label} auction`);
  optionalBoolean(auction, 'hasWinner', `${label} auction`);
  nullableText(auction, 'winnerBidderId', `${label} auction`);
  requiredText(auction, 'status', `${label} auction`);
  nullableText(auction, 'paidAt', `${label} auction`);
  nullableCoverMedia(auction, 'coverMedia', `${label} auction`);
  return bid;
}

function assertAuctionPreBid(value, label = 'auction preBid') {
  const preBid = record(value, label);
  requiredNumber(preBid, 'id', label, { positive: true, integer: true });
  requiredText(preBid, 'auctionId', label);
  requiredText(preBid, 'bidderId', label);
  requiredNumber(preBid, 'amountGbp', label, { positive: true });
  nullableNumber(preBid, 'maxBidGbp', label, { positive: true });
  requiredText(preBid, 'createdAt', label);
  return preBid;
}

function assertAuctionAmlAlert(value, label = 'auction aml alert') {
  const alert = record(value, label);
  requiredText(alert, 'alertId', label);
  requiredText(alert, 'status', label);
  return alert;
}

function assertNullableAmlAlert(value, label) {
  if (value === null) return;
  assertAuctionAmlAlert(value, label);
}

// ── Bid terms ──────────────────────────────────────────────────────────

function assertAuctionBidTerms(value, label = 'auction bid terms') {
  const terms = record(value, label);
  assertOkEnvelope(terms, label);
  const auction = record(terms.auction, `${label} auction`);
  requiredText(auction, 'id', `${label} auction`);
  memberOf(auction, 'lifecycle', AUCTION_LIFECYCLES, `${label} auction`);
  requiredText(auction, 'status', `${label} auction`);
  requiredText(auction, 'startsAt', `${label} auction`);
  requiredText(auction, 'endsAt', `${label} auction`);
  requiredNumber(auction, 'currentBidGbp', `${label} auction`, { nonNegative: true });
  requiredNumber(auction, 'minIncrementGbp', `${label} auction`, { nonNegative: true });
  requiredNumber(auction, 'minimumNextBidGbp', `${label} auction`, { nonNegative: true });
  requiredNumber(auction, 'bidCount', `${label} auction`, { nonNegative: true, integer: true });

  const reserve = record(terms.reserve, `${label} reserve`);
  nullableNumber(reserve, 'priceGbp', `${label} reserve`, { nonNegative: true });
  requiredBoolean(reserve, 'met', `${label} reserve`);
  memberOf(reserve, 'status', AUCTION_RESERVE_STATUSES, `${label} reserve`);

  const antiSniping = record(terms.antiSniping, `${label} antiSniping`);
  requiredBoolean(antiSniping, 'enabled', `${label} antiSniping`);
  nullableNumber(antiSniping, 'windowSeconds', `${label} antiSniping`, { nonNegative: true, integer: true });
  nullableNumber(antiSniping, 'extensionSeconds', `${label} antiSniping`, { nonNegative: true, integer: true });
  nullableNumber(antiSniping, 'maxExtensions', `${label} antiSniping`, { nonNegative: true, integer: true });
  requiredNumber(antiSniping, 'extensionsUsed', `${label} antiSniping`, { nonNegative: true, integer: true });

  const retraction = record(terms.retraction, `${label} retraction`);
  requiredNumber(retraction, 'closeWindowHours', `${label} retraction`, { positive: true });
  requiredNumber(retraction, 'recentBidMinutes', `${label} retraction`, { positive: true });
  if (!Array.isArray(retraction.allowedReasons)) {
    throw new TypeError(`Invalid ${label} retraction allowedReasons`);
  }
  retraction.allowedReasons.forEach((reason) => {
    if (!AUCTION_BID_RETRACTION_REASONS.has(reason)) {
      throw new TypeError(`Invalid ${label} retraction allowedReasons member`);
    }
  });
  if (retraction.viewer !== null) {
    const viewer = record(retraction.viewer, `${label} retraction viewer`);
    requiredBoolean(viewer, 'participant', `${label} retraction viewer`);
    requiredBoolean(viewer, 'canRetract', `${label} retraction viewer`);
    memberOf(viewer, 'reason', AUCTION_RETRACTION_VIEWER_REASONS, `${label} retraction viewer`);
    nullableText(viewer, 'participationStartedAt', `${label} retraction viewer`);
    requiredNumber(viewer, 'liveBidCount', `${label} retraction viewer`, { nonNegative: true, integer: true });
  }

  memberOf(terms, 'viewerRole', AUCTION_VIEWER_ROLES, label);
  return terms;
}

function parseAuctionBidTermsResponse(value) {
  return assertAuctionBidTerms(value);
}

// ── Read envelopes ─────────────────────────────────────────────────────

function parseAuctionListPageResponse(value) {
  const response = record(value, 'auction list page response');
  assertOkEnvelope(response, 'auction list page response');
  if (!Array.isArray(response.items)) {
    throw new TypeError('Invalid auction list page response items');
  }
  response.items.forEach((item) => assertAuctionListItem(item, 'auction list item'));
  if (response.nextCursor !== null && typeof response.nextCursor !== 'string') {
    throw new TypeError('Invalid auction list page response nextCursor');
  }
  requiredText(response, 'serverNow', 'auction list page response');
  return { ...response, nextCursor: response.nextCursor ?? null };
}

function parseAuctionWatchlistPageResponse(value) {
  const response = record(value, 'auction watchlist page response');
  assertOkEnvelope(response, 'auction watchlist page response');
  if (!Array.isArray(response.items)) {
    throw new TypeError('Invalid auction watchlist page response items');
  }
  response.items.forEach((item) => assertAuctionWatchlistItem(item, 'auction watchlist item'));
  if (response.nextCursor !== null && typeof response.nextCursor !== 'string') {
    throw new TypeError('Invalid auction watchlist page response nextCursor');
  }
  return { ...response, nextCursor: response.nextCursor ?? null };
}

function parseAuctionDetailResponse(value) {
  const response = record(value, 'auction detail response');
  assertOkEnvelope(response, 'auction detail response');
  assertAuctionDetail(response.auction, 'auction detail');
  if (!Array.isArray(response.bidActivity)) {
    throw new TypeError('Invalid auction detail response bidActivity');
  }
  response.bidActivity.forEach((bid) => assertAuctionBidActivity(bid, 'auction bid activity'));
  requiredText(response, 'serverNow', 'auction detail response');
  return response;
}

function parseAuctionBidPageResponse(value) {
  const response = record(value, 'auction bid page response');
  assertOkEnvelope(response, 'auction bid page response');
  if (!Array.isArray(response.items)) {
    throw new TypeError('Invalid auction bid page response items');
  }
  response.items.forEach((bid) => assertAuctionBidActivity(bid, 'auction bid activity'));
  // Nullability is explicit: an exhausted ledger says so with a null, and a
  // reader is not left to infer "no more" from a key the producer omitted.
  nullableText(response, 'nextCursor', 'auction bid page response');
  requiredBoolean(response, 'hasMore', 'auction bid page response');
  return { ...response, nextCursor: response.nextCursor ?? null };
}

function parseAuctionMyBidsPageResponse(value) {
  const response = record(value, 'auction my-bids page response');
  assertOkEnvelope(response, 'auction my-bids page response');
  if (!Array.isArray(response.items)) {
    throw new TypeError('Invalid auction my-bids page response items');
  }
  response.items.forEach((bid) => assertAuctionMyBid(bid, 'auction my bid'));
  if (response.nextCursor !== null && typeof response.nextCursor !== 'string') {
    throw new TypeError('Invalid auction my-bids page response nextCursor');
  }
  return { ...response, nextCursor: response.nextCursor ?? null };
}

function parseAuctionPreBidStateResponse(value) {
  const response = record(value, 'auction pre-bid state response');
  assertOkEnvelope(response, 'auction pre-bid state response');
  requiredNumber(response, 'preBidCount', 'auction pre-bid state response', { nonNegative: true, integer: true });
  if (response.viewerPreBid !== null) {
    assertAuctionViewerPreBid(response.viewerPreBid, 'auction pre-bid state response viewerPreBid');
  }
  requiredText(response, 'serverNow', 'auction pre-bid state response');
  return response;
}

function assertAuctionHomeItemArray(value, key, label) {
  if (!Array.isArray(value)) {
    throw new TypeError(`Invalid ${label} ${key}`);
  }
  value.forEach((item) => assertAuctionHomeItem(item, `${label} ${key} item`));
}

function parseAuctionHomeResponse(value) {
  const response = record(value, 'auction home response');
  assertOkEnvelope(response, 'auction home response');
  requiredText(response, 'serverNow', 'auction home response');

  const attention = record(response.attention, 'auction home response attention');
  if (attention.item !== null) {
    assertAuctionHomeItem(attention.item, 'auction home response attention item');
  }
  if (attention.reason !== null) {
    if (!AUCTION_HOME_ATTENTION_REASONS.has(attention.reason)) {
      throw new TypeError('Invalid auction home response attention reason');
    }
  }

  const activity = record(response.activity, 'auction home response activity');
  for (const key of [
    'activeCount', 'needsAttentionCount', 'leadingCount',
    'outbidCount', 'watchingCount', 'unresolvedWonCount',
  ]) {
    requiredNumber(activity, key, 'auction home response activity', { nonNegative: true, integer: true });
  }

  for (const key of ['closingSoon', 'live', 'upcoming', 'recentlyClosed', 'sellerAuctions', 'watchlist']) {
    assertAuctionHomeItemArray(response[key], key, 'auction home response');
  }

  if (!Array.isArray(response.categoryWorlds)) {
    throw new TypeError('Invalid auction home response categoryWorlds');
  }
  response.categoryWorlds.forEach((world, i) => {
    const label = `auction home response categoryWorlds[${i}]`;
    const entry = record(world, label);
    requiredText(entry, 'categoryKey', label);
    requiredText(entry, 'displayName', label);
    nullableText(entry, 'representativeImageUrl', label);
    nullableCoverMedia(entry, 'representativeCoverMedia', label);
    optionalNumber(entry, 'availableCount', label, { nonNegative: true, integer: true });
  });

  if (response.sellerSummary !== undefined) {
    const summary = record(response.sellerSummary, 'auction home response sellerSummary');
    for (const key of ['liveCount', 'scheduledCount', 'completedCount']) {
      requiredNumber(summary, key, 'auction home response sellerSummary', { nonNegative: true, integer: true });
    }
  }
  return response;
}

function parseAuctionFacetsResponse(value) {
  const response = record(value, 'auction facets response');
  assertOkEnvelope(response, 'auction facets response');
  const facets = record(response.facets, 'auction facets response facets');
  if (!Array.isArray(facets.categories)) {
    throw new TypeError('Invalid auction facets response categories');
  }
  facets.categories.forEach((category, i) => {
    const label = `auction facets response categories[${i}]`;
    const entry = record(category, label);
    requiredText(entry, 'id', label);
    requiredText(entry, 'label', label);
    requiredNumber(entry, 'count', label, { nonNegative: true, integer: true });
  });
  const price = record(facets.price, 'auction facets response price');
  requiredNumber(price, 'min', 'auction facets response price', { nonNegative: true });
  requiredNumber(price, 'max', 'auction facets response price', { nonNegative: true });
  const statusCounts = record(facets.statusCounts, 'auction facets response statusCounts');
  for (const key of ['live', 'upcoming', 'results', 'watching']) {
    requiredNumber(statusCounts, key, 'auction facets response statusCounts', { nonNegative: true, integer: true });
  }
  requiredText(response, 'serverNow', 'auction facets response');
  return response;
}

function parseAuctionOnezeRatesResponse(value) {
  const response = record(value, 'auction 1ze rates response');
  assertOkEnvelope(response, 'auction 1ze rates response');
  requiredText(response, 'anchorCurrency', 'auction 1ze rates response');
  requiredNumber(response, 'anchorValue', 'auction 1ze rates response', { positive: true });
  const rates = record(response.rates, 'auction 1ze rates response rates');
  for (const [currency, entry] of Object.entries(rates)) {
    const label = `auction 1ze rates response rates.${currency}`;
    const rate = record(entry, label);
    requiredNumber(rate, 'rate', label, { positive: true });
    requiredText(rate, 'source', label);
    requiredText(rate, 'updatedAt', label);
    requiredBoolean(rate, 'settlementSupported', label);
  }
  requiredText(response, 'source', 'auction 1ze rates response');
  requiredText(response, 'updatedAt', 'auction 1ze rates response');
  return response;
}

// ── Mutation echoes ────────────────────────────────────────────────────

function parseAuctionCreateResponse(value) {
  const response = record(value, 'auction create response');
  assertOkEnvelope(response, 'auction create response');
  requiredBoolean(response, 'idempotent', 'auction create response');
  const auction = record(response.auction, 'auction create response auction');
  for (const key of ['id', 'listingId', 'sellerId', 'startsAt', 'endsAt']) {
    requiredText(auction, key, 'auction create response auction');
  }
  requiredNumber(auction, 'startingBidGbp', 'auction create response auction', { nonNegative: true });
  requiredNumber(auction, 'currentBidGbp', 'auction create response auction', { nonNegative: true });
  nullableNumber(auction, 'buyNowPriceGbp', 'auction create response auction', { nonNegative: true });
  requiredNumber(auction, 'bidCount', 'auction create response auction', { nonNegative: true, integer: true });
  requiredText(auction, 'status', 'auction create response auction');
  return response;
}

function parseAuctionBidPlacedResponse(value) {
  const response = record(value, 'auction bid placed response');
  assertOkEnvelope(response, 'auction bid placed response');
  const bid = record(response.bid, 'auction bid placed response bid');
  requiredNumber(bid, 'id', 'auction bid placed response bid', { positive: true, integer: true });
  requiredText(bid, 'auctionId', 'auction bid placed response bid');
  requiredText(bid, 'bidderId', 'auction bid placed response bid');
  requiredNumber(bid, 'amountGbp', 'auction bid placed response bid', { positive: true });
  requiredBoolean(bid, 'isProxy', 'auction bid placed response bid');
  nullableNumber(bid, 'maxBidGbp', 'auction bid placed response bid', { positive: true });
  requiredText(bid, 'createdAt', 'auction bid placed response bid');

  const auction = record(response.auction, 'auction bid placed response auction');
  requiredText(auction, 'id', 'auction bid placed response auction');
  requiredNumber(auction, 'currentBidGbp', 'auction bid placed response auction', { nonNegative: true });
  requiredNumber(auction, 'bidCount', 'auction bid placed response auction', { nonNegative: true, integer: true });
  if (auction.isBuyNow !== false) {
    throw new TypeError('Invalid auction bid placed response auction isBuyNow');
  }
  requiredText(auction, 'endsAt', 'auction bid placed response auction');
  requiredBoolean(auction, 'extended', 'auction bid placed response auction');
  nullableNumber(auction, 'extendedBySeconds', 'auction bid placed response auction', { nonNegative: true, integer: true });
  requiredNumber(auction, 'extensionCount', 'auction bid placed response auction', { nonNegative: true, integer: true });
  assertNullableAmlAlert(response.aml, 'auction bid placed response aml');
  return response;
}

function parseAuctionPreBidPlacedResponse(value) {
  const response = record(value, 'auction pre-bid placed response');
  assertOkEnvelope(response, 'auction pre-bid placed response');
  assertAuctionPreBid(response.preBid, 'auction pre-bid placed response preBid');
  const auction = record(response.auction, 'auction pre-bid placed response auction');
  requiredText(auction, 'id', 'auction pre-bid placed response auction');
  requiredText(auction, 'startsAt', 'auction pre-bid placed response auction');
  requiredText(auction, 'endsAt', 'auction pre-bid placed response auction');
  requiredNumber(response, 'preBidCount', 'auction pre-bid placed response', { nonNegative: true, integer: true });
  requiredBoolean(response, 'replaced', 'auction pre-bid placed response');
  assertNullableAmlAlert(response.aml, 'auction pre-bid placed response aml');
  return response;
}

function parseAuctionBuyNowResponse(value) {
  const response = record(value, 'auction buy-now response');
  assertOkEnvelope(response, 'auction buy-now response');
  if (response.isBuyNow !== true) {
    throw new TypeError('Invalid auction buy-now response isBuyNow');
  }
  requiredText(response, 'orderId', 'auction buy-now response');
  const bid = record(response.bid, 'auction buy-now response bid');
  requiredNumber(bid, 'id', 'auction buy-now response bid', { positive: true, integer: true });
  requiredText(bid, 'auctionId', 'auction buy-now response bid');
  requiredText(bid, 'bidderId', 'auction buy-now response bid');
  requiredNumber(bid, 'amountGbp', 'auction buy-now response bid', { positive: true });
  requiredText(bid, 'createdAt', 'auction buy-now response bid');
  const auction = record(response.auction, 'auction buy-now response auction');
  requiredText(auction, 'id', 'auction buy-now response auction');
  requiredNumber(auction, 'currentBidGbp', 'auction buy-now response auction', { nonNegative: true });
  requiredNumber(auction, 'bidCount', 'auction buy-now response auction', { nonNegative: true, integer: true });
  if (auction.isBuyNow !== true) {
    throw new TypeError('Invalid auction buy-now response auction isBuyNow');
  }
  requiredText(auction, 'status', 'auction buy-now response auction');
  requiredText(auction, 'winnerBidderId', 'auction buy-now response auction');
  assertNullableAmlAlert(response.aml, 'auction buy-now response aml');
  return response;
}

function parseAuctionRetractBidResponse(value) {
  const response = record(value, 'auction retract bid response');
  assertOkEnvelope(response, 'auction retract bid response');
  const auction = record(response.auction, 'auction retract bid response auction');
  requiredText(auction, 'id', 'auction retract bid response auction');
  requiredNumber(auction, 'currentBidGbp', 'auction retract bid response auction', { nonNegative: true });
  requiredNumber(auction, 'bidCount', 'auction retract bid response auction', { nonNegative: true, integer: true });
  requiredNumber(auction, 'minimumNextBidGbp', 'auction retract bid response auction', { nonNegative: true });
  return response;
}

function parseAuctionCancelPreBidResponse(value) {
  const response = record(value, 'auction cancel pre-bid response');
  assertOkEnvelope(response, 'auction cancel pre-bid response');
  requiredNumber(response, 'preBidId', 'auction cancel pre-bid response', { positive: true, integer: true });
  requiredNumber(response, 'preBidCount', 'auction cancel pre-bid response', { nonNegative: true, integer: true });
  return response;
}

function parseAuctionWatchResponse(value) {
  const response = record(value, 'auction watch response');
  assertOkEnvelope(response, 'auction watch response');
  requiredBoolean(response, 'isWatched', 'auction watch response');
  return response;
}

function parseAuctionAwaitingPaymentResponse(value) {
  const response = record(value, 'auction awaiting-payment response');
  assertOkEnvelope(response, 'auction awaiting-payment response');
  const auction = record(response.auction, 'auction awaiting-payment response auction');
  requiredText(auction, 'id', 'auction awaiting-payment response auction');
  if (auction.status !== 'awaiting_payment') {
    throw new TypeError('Invalid auction awaiting-payment response auction status');
  }
  requiredText(auction, 'paymentDeadlineAt', 'auction awaiting-payment response auction');
  optionalText(auction, 'winnerBidderId', 'auction awaiting-payment response auction');
  optionalNumber(auction, 'winningBidGbp', 'auction awaiting-payment response auction', { nonNegative: true });
  return response;
}

function parseAuctionSecondChanceDeclineResponse(value) {
  const response = record(value, 'auction second-chance decline response');
  assertOkEnvelope(response, 'auction second-chance decline response');
  requiredText(response, 'auctionId', 'auction second-chance decline response');
  requiredBoolean(response, 'relisted', 'auction second-chance decline response');
  nullableText(response, 'secondChanceOfferedTo', 'auction second-chance decline response');
  nullableText(response, 'paymentDeadlineAt', 'auction second-chance decline response');
  return response;
}

function parseAuctionCancelResponse(value) {
  const response = record(value, 'auction cancel response');
  assertOkEnvelope(response, 'auction cancel response');
  requiredText(response, 'auctionId', 'auction cancel response');
  requiredText(response, 'cancelledAt', 'auction cancel response');
  return response;
}

function parseAuctionBidLookupResponse(value) {
  const response = record(value, 'auction bid lookup response');
  if (response.ok === false && response.status === 'safe_to_retry') {
    // Legacy wire (pre-"absence is never proof"): tolerated for version
    // skew, never emitted by the repaired backend.
    return response;
  }
  assertOkEnvelope(response, 'auction bid lookup response');
  // An invisible bid is 'processing', not a safe-retry claim: the bid row
  // commits behind the auction FOR UPDATE lock a concurrent writer can
  // hold past the client's timeout, so absence is not proof.
  if (response.status === 'processing') {
    return response;
  }
  if (response.status !== 'acknowledged') {
    throw new TypeError('Invalid auction bid lookup response status');
  }
  const bid = record(response.bid, 'auction bid lookup response bid');
  requiredNumber(bid, 'id', 'auction bid lookup response bid', { positive: true, integer: true });
  requiredText(bid, 'auctionId', 'auction bid lookup response bid');
  requiredNumber(bid, 'amountGbp', 'auction bid lookup response bid', { positive: true });
  requiredBoolean(bid, 'isProxy', 'auction bid lookup response bid');
  nullableNumber(bid, 'maxBidGbp', 'auction bid lookup response bid', { positive: true });
  nullableText(bid, 'retractedAt', 'auction bid lookup response bid');
  nullableText(bid, 'retractedReason', 'auction bid lookup response bid');
  requiredText(bid, 'createdAt', 'auction bid lookup response bid');
  const auction = record(response.auction, 'auction bid lookup response auction');
  requiredText(auction, 'endsAt', 'auction bid lookup response auction');
  requiredNumber(auction, 'extensionCount', 'auction bid lookup response auction', { nonNegative: true, integer: true });
  requiredBoolean(auction, 'extended', 'auction bid lookup response auction');
  return response;
}

/** A seller's launch reconciliation. An invisible lot is 'processing', never
 *  a safe-retry claim: the keyed lot row commits atomically with the listing
 *  pause, behind the listing FOR UPDATE lock a concurrent writer can hold
 *  past the client's timeout — a still-committing launch is invisible AND can
 *  still land. (The legacy `safe_to_retry` envelope is tolerated for version
 *  skew; the repaired backend never emits it.) */
function parseAuctionLaunchLookupResponse(value) {
  const response = record(value, 'auction launch lookup response');
  if (response.ok === false && response.status === 'safe_to_retry') {
    // Legacy wire (pre-"absence is never proof"): tolerated for version
    // skew, never emitted by the repaired backend.
    return response;
  }
  assertOkEnvelope(response, 'auction launch lookup response');
  // An invisible launch is 'processing', not a safe-retry claim: the keyed
  // row commits behind the listing FOR UPDATE lock a concurrent writer can
  // hold past the client's timeout, so absence is not proof.
  if (response.status === 'processing') {
    return response;
  }
  if (response.status !== 'acknowledged') {
    throw new TypeError('Invalid auction launch lookup response status');
  }
  const auction = record(response.auction, 'auction launch lookup response auction');
  requiredText(auction, 'id', 'auction launch lookup response auction');
  requiredText(auction, 'listingId', 'auction launch lookup response auction');
  requiredText(auction, 'startsAt', 'auction launch lookup response auction');
  requiredText(auction, 'endsAt', 'auction launch lookup response auction');
  requiredText(auction, 'status', 'auction launch lookup response auction');
  requiredText(auction, 'createdAt', 'auction launch lookup response auction');
  return response;
}

/** A buyer's Buy Now reconciliation. `orderId`/`amountGbp` are nullable
 *  because a ledger row predating order provisioning still proves the
 *  purchase committed. An invisible claim is `processing`, never a
 *  safe-retry claim: the claim row is written inside the transaction that
 *  creates the order, ahead of the auction FOR UPDATE lock — a still-
 *  running purchase is invisible AND can still commit. (The legacy
 *  `safe_to_retry` envelope is tolerated for version skew; the repaired
 *  backend never emits it.) */
function parseAuctionBuyNowLookupResponse(value) {
  const response = record(value, 'auction buy-now lookup response');
  if (response.ok === false && response.status === 'safe_to_retry') {
    return response;
  }
  assertOkEnvelope(response, 'auction buy-now lookup response');
  if (response.status === 'processing') {
    return response;
  }
  if (response.status !== 'acknowledged') {
    throw new TypeError('Invalid auction buy-now lookup response status');
  }
  const purchase = record(response.purchase, 'auction buy-now lookup response purchase');
  requiredText(purchase, 'auctionId', 'auction buy-now lookup response purchase');
  nullableText(purchase, 'orderId', 'auction buy-now lookup response purchase');
  nullableText(purchase, 'orderStatus', 'auction buy-now lookup response purchase');
  nullableNumber(purchase, 'amountGbp', 'auction buy-now lookup response purchase', { nonNegative: true });
  requiredText(purchase, 'committedAt', 'auction buy-now lookup response purchase');
  const auction = record(response.auction, 'auction buy-now lookup response auction');
  requiredNumber(auction, 'currentBidGbp', 'auction buy-now lookup response auction', { nonNegative: true });
  requiredNumber(auction, 'bidCount', 'auction buy-now lookup response auction', { nonNegative: true, integer: true });
  requiredText(auction, 'endsAt', 'auction buy-now lookup response auction');
  nullableText(auction, 'settledAt', 'auction buy-now lookup response auction');
  nullableText(auction, 'winnerBidderId', 'auction buy-now lookup response auction');
  return response;
}

function assertAuctionPaymentIntent(value, label = 'auction payment intent') {
  const intent = record(value, label);
  requiredText(intent, 'id', label);
  requiredText(intent, 'status', label);
  optionalText(intent, 'gatewayId', label);
  optionalText(intent, 'clientSecret', label);
  optionalText(intent, 'nextActionUrl', label);
  optionalText(intent, 'providerStatus', label);
  optionalText(intent, 'failureCode', label);
  optionalText(intent, 'failureMessage', label);
  return intent;
}

/** Shared winner-pay envelope — POST /payment and GET
 *  /payment-status emit the same shape. */
function parseAuctionPaymentResponse(value) {
  const response = record(value, 'auction payment response');
  assertOkEnvelope(response, 'auction payment response');
  memberOf(response, 'paymentStatus', AUCTION_PAYMENT_STATUSES, 'auction payment response');
  optionalText(response, 'orderId', 'auction payment response');
  if (response.settlementState !== undefined && response.settlementState !== 'requires_reconciliation') {
    throw new TypeError('Invalid auction payment response settlementState');
  }
  optionalText(response, 'settlementReason', 'auction payment response');
  // `intent` is absent on the already-paid replay path — absent, null
  // and handle are all wire-valid.
  if (response.intent !== undefined && response.intent !== null) {
    assertAuctionPaymentIntent(response.intent, 'auction payment response intent');
  }
  if (response.auction !== undefined) {
    const auction = record(response.auction, 'auction payment response auction');
    requiredText(auction, 'id', 'auction payment response auction');
    requiredText(auction, 'status', 'auction payment response auction');
    if (auction.settledAt !== undefined) nullableText(auction, 'settledAt', 'auction payment response auction');
    if (auction.paidAt !== undefined) nullableText(auction, 'paidAt', 'auction payment response auction');
  }
  return response;
}

function parseAuctionErrorResponse(value) {
  const response = record(value, 'auction error response');
  if (response.ok !== false) {
    throw new TypeError('Invalid auction error response ok');
  }
  requiredText(response, 'error', 'auction error response');
  optionalText(response, 'code', 'auction error response');
  return response;
}

// ── Entity read parsers ────────────────────────────────────────────────

function parseAuctionCardRead(value) {
  return assertAuctionCard(value);
}

function parseAuctionListItemRead(value) {
  return assertAuctionListItem(value);
}

function parseAuctionHomeItemRead(value) {
  return assertAuctionHomeItem(value);
}

function parseAuctionWatchlistItemRead(value) {
  return assertAuctionWatchlistItem(value);
}

function parseAuctionDetailRead(value) {
  return assertAuctionDetail(value);
}

function parseAuctionBidActivityRead(value) {
  return assertAuctionBidActivity(value);
}

function parseAuctionMyBidRead(value) {
  return assertAuctionMyBid(value);
}

exports.parseAuctionCardRead = parseAuctionCardRead;
exports.parseAuctionListItemRead = parseAuctionListItemRead;
exports.parseAuctionHomeItemRead = parseAuctionHomeItemRead;
exports.parseAuctionWatchlistItemRead = parseAuctionWatchlistItemRead;
exports.parseAuctionDetailRead = parseAuctionDetailRead;
exports.parseAuctionBidActivityRead = parseAuctionBidActivityRead;
exports.parseAuctionMyBidRead = parseAuctionMyBidRead;
exports.parseAuctionBidTermsResponse = parseAuctionBidTermsResponse;
exports.parseAuctionListPageResponse = parseAuctionListPageResponse;
exports.parseAuctionWatchlistPageResponse = parseAuctionWatchlistPageResponse;
exports.parseAuctionDetailResponse = parseAuctionDetailResponse;
exports.parseAuctionBidPageResponse = parseAuctionBidPageResponse;
exports.parseAuctionMyBidsPageResponse = parseAuctionMyBidsPageResponse;
exports.parseAuctionPreBidStateResponse = parseAuctionPreBidStateResponse;
exports.parseAuctionHomeResponse = parseAuctionHomeResponse;
exports.parseAuctionFacetsResponse = parseAuctionFacetsResponse;
exports.parseAuctionOnezeRatesResponse = parseAuctionOnezeRatesResponse;
exports.parseAuctionCreateResponse = parseAuctionCreateResponse;
exports.parseAuctionBidPlacedResponse = parseAuctionBidPlacedResponse;
exports.parseAuctionPreBidPlacedResponse = parseAuctionPreBidPlacedResponse;
exports.parseAuctionBuyNowResponse = parseAuctionBuyNowResponse;
exports.parseAuctionRetractBidResponse = parseAuctionRetractBidResponse;
exports.parseAuctionCancelPreBidResponse = parseAuctionCancelPreBidResponse;
exports.parseAuctionWatchResponse = parseAuctionWatchResponse;
exports.parseAuctionAwaitingPaymentResponse = parseAuctionAwaitingPaymentResponse;
exports.parseAuctionSecondChanceDeclineResponse = parseAuctionSecondChanceDeclineResponse;
exports.parseAuctionCancelResponse = parseAuctionCancelResponse;
exports.parseAuctionBidLookupResponse = parseAuctionBidLookupResponse;
exports.parseAuctionLaunchLookupResponse = parseAuctionLaunchLookupResponse;
exports.parseAuctionBuyNowLookupResponse = parseAuctionBuyNowLookupResponse;
exports.parseAuctionPaymentResponse = parseAuctionPaymentResponse;
exports.parseAuctionErrorResponse = parseAuctionErrorResponse;
