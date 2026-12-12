'use strict';

/**
 * What a withdrawn bid row may say, what a bid ledger may claim about itself, and which bid row is the
 * standing one.
 *
 * Two facts the transaction surface used to improvise.
 *
 * First, who withdrew the bid. The `retracted_reason` column is written by two different routes with
 * two different actors: the bidder's own route stores one of `BID_RETRACTION_REASONS` because the
 * bidder named it, and the seller's bid-cancel route stores `SELLER_BID_CANCEL_REASON`, which the
 * bidder never chose and cannot be asked for. The surface mapped the three bidder reasons and fell
 * back to the invented phrase `bid withdrawn` for everything else — so a bid the *seller* removed read
 * to its owner as an unexplained retraction of their own, and any reason the backend grows later
 * landed in the same invented phrase. The row contract types the value `string | null` precisely
 * because it is not one enum; the reading of it has to be fail-closed for the same reason.
 *
 * Second, what "the bids" counts. The app has two numbers that are both called bids, and they are not
 * the same axis:
 *
 *   • `auctions.bid_count` is the count of *standing* bids. The retract route recomputes it over the
 *     rows that survive a withdrawal (`index.ts:41660`, written at `:41674`) and the bid route
 *     increments it by the rows it writes (`:41141`), so it always equals the rows with
 *     `retracted_at IS NULL`. A retraction that clears a bidder's whole participation can return it to
 *     zero while the history still holds every row.
 *   • `GET /auctions/:auctionId/bids` is the *history*: the same rows, struck ones included, ordered
 *     newest-first and bounded at `AUCTION_BID_LEDGER_ROW_BOUND` (`index.ts:40666-40675`). The detail
 *     serve's `bidActivity` is the same history truncated to 20 (`index.ts:43304-43313`).
 *
 * A count of standing bids cannot measure a list of history rows. Feeding `bid_count` to a completeness
 * check over ledger rows reports "the whole ledger" for a read that stopped at the server's bound — a
 * lot with 250 rows and 30 standing ones reads as complete. So this module measures a ledger against
 * the read itself: a read that came back with fewer rows than it asked for has been given everything
 * the server holds, and only a read that hit the number it asked for may say "the most recent N".
 *
 * Third, which row is the standing one. The engine's own rule is visible in the retract route, which
 * names the next leader with `WHERE retracted_at IS NULL ORDER BY amount_gbp DESC, id DESC LIMIT 1`
 * (`index.ts:41605-41609`), and in the detail serve, which calls a bidder leading exactly when their
 * highest bid reaches the auction's stated `current_bid_gbp` (`index.ts:43289`). A client that instead
 * takes the first non-retracted row of a recency window is answering a different question, and it keeps
 * answering it when its window is stale or truncated. `resolveStandingBid` states the engine's rule and
 * refuses to name a leader a read cannot back with the auction's own standing price.
 */

/** The retracted_reason value the seller's bid-cancel route stores; never client-supplied. */
const SELLER_BID_CANCEL_REASON = 'seller_cancelled';

/** The server's own bound on one bid-ledger read (`GET /auctions/:auctionId/bids` → `limit.max(…)`).
 *  A request for this many rows is the full first page on any lot whose ledger fits; a lot with a
 *  longer history continues through the page's `nextCursor`. The gate in the test file reads the
 *  route's declared maximum so a client cannot keep calling a partial read complete after the server
 *  moves the bound. */
const AUCTION_BID_LEDGER_ROW_BOUND = 200;

/** Who the evidence says acted on a bid row. `seller` is only ever claimed from the value the
 *  seller's route writes; an unrecognised value claims no actor rather than defaulting to the bidder. */
const BID_RETRACTION_ACTORS = Object.freeze({
  bidder: 'bidder',
  seller: 'seller',
  unknown: 'unknown',
});

const BID_RETRACTION_ACTOR_LABEL_KEYS = Object.freeze({
  bidder: 'bidHistory.retracted',
  seller: 'bidHistory.removedBySeller',
  unknown: 'bidHistory.withdrawn',
});

/** The bidder's own reasons, read back in the past tense of a record. Distinct from
 *  `retract.reason.*`, which is the first-person wording of the choice being made in the retract
 *  sheet — the same fact spoken at the moment of acting and spoken afterwards about an event. */
const BID_RETRACTION_REASON_KEYS = Object.freeze({
  wrong_amount: 'bidHistory.reasons.wrongAmount',
  description_changed: 'bidHistory.reasons.descriptionChanged',
  seller_unreachable: 'bidHistory.reasons.sellerUnreachable',
});

/**
 * The reading a withdrawn row is entitled to give.
 *
 * The actor is derived from the value the two routes can write, not from a guess: a reason the
 * bidder's route could have stored belongs to the bidder, `seller_cancelled` belongs to the seller and
 * carries no separate reason because the actor is the whole explanation, and anything else is a
 * withdrawal the app cannot attribute — which it says plainly rather than dressing up as a retraction.
 */
function resolveBidRetractionRecord(reason) {
  if (reason === SELLER_BID_CANCEL_REASON) {
    return Object.freeze({
      actor: BID_RETRACTION_ACTORS.seller,
      labelKey: BID_RETRACTION_ACTOR_LABEL_KEYS.seller,
      reasonKey: null,
    });
  }
  if (typeof reason === 'string' && Object.prototype.hasOwnProperty.call(BID_RETRACTION_REASON_KEYS, reason)) {
    return Object.freeze({
      actor: BID_RETRACTION_ACTORS.bidder,
      labelKey: BID_RETRACTION_ACTOR_LABEL_KEYS.bidder,
      reasonKey: BID_RETRACTION_REASON_KEYS[reason],
    });
  }
  return Object.freeze({
    actor: BID_RETRACTION_ACTORS.unknown,
    labelKey: BID_RETRACTION_ACTOR_LABEL_KEYS.unknown,
    reasonKey: null,
  });
}

/**
 * Whether a bid row belongs to the reader.
 *
 * The detail read projects `isViewer`; the standalone ledger read does not, which is why the row
 * contract types it as optional. A surface that only reads the flag loses the reader's own rows on the
 * ledger read, and a surface that only compares ids discards the server's own declaration. The
 * precedence is the one both clients already state: the declared answer wins where it exists, and the
 * bare identity comparison is the fallback where the projection omits it. Without an identity at all —
 * a guest — no row may claim the reader.
 */
function isBidRowOwnedBy(row, viewerId) {
  if (row && row.isViewer === true) return true;
  if (typeof viewerId !== 'string' || viewerId.length === 0) return false;
  return Boolean(row) && row.bidderId === viewerId;
}

const BID_LEDGER_COVERAGE_STATES = Object.freeze({
  /** The read came back with fewer rows than it asked for, so the server gave it everything the lot
   *  has. This is proven by the read itself, not by comparing rows to a count on another axis. */
  complete: 'complete',
  /** The read returned exactly as many rows as it asked for. There may be more; only this state may
   *  say "the most recent N". */
  bounded: 'bounded',
  /** No read has landed — the rows on screen are a seed, and a seed may not claim anything about the
   *  length of the ledger behind it. */
  unknown: 'unknown',
});

/**
 * What a bid-ledger read is entitled to claim about its own completeness.
 *
 * Two ways to answer this, and they are not equally good.
 *
 * `hasMore` is the route's own answer. It fetches one row beyond the page it returns, so it knows
 * whether an older row exists: the party that read the table is the only party that can say what is
 * left in it. Where that answer is present it is the answer used.
 *
 * `requested` / `returned` is the fallback for a reading that was not given one. The route applies
 * `ORDER BY … LIMIT n` over every row of the lot, so a response shorter than `n` is the whole history.
 * That inference is sound about a single page — and only about a single page: once a reader has walked
 * several pages there is no `requested` that means anything, which is why the stated answer exists.
 *
 * The lot's `bid_count` is not an input to either path: it counts standing bids while these rows
 * include withdrawn ones, so feeding it to a completeness check reports "the whole ledger" for a read
 * that stopped at the server's bound.
 *
 * `bounded` and `unknown` are deliberately different answers. The first is a fact about how far this
 * reading reaches; the second is the state of a surface that is painting a seed while it waits. A seed
 * that borrowed the bounded wording would describe a limit the read never reached.
 */
function resolveBidLedgerCoverage({ requested, returned, hasMore } = {}) {
  const got = Number.isFinite(returned) ? Math.max(0, Math.trunc(returned)) : null;

  if (typeof hasMore === 'boolean') {
    return Object.freeze({
      state: hasMore ? BID_LEDGER_COVERAGE_STATES.bounded : BID_LEDGER_COVERAGE_STATES.complete,
      shown: got ?? 0,
    });
  }

  const asked = Number.isFinite(requested) ? Math.max(0, Math.trunc(requested)) : null;
  if (asked === null || got === null || asked === 0) {
    return Object.freeze({ state: BID_LEDGER_COVERAGE_STATES.unknown, shown: got ?? 0 });
  }
  if (got >= asked) {
    return Object.freeze({ state: BID_LEDGER_COVERAGE_STATES.bounded, shown: got });
  }
  return Object.freeze({ state: BID_LEDGER_COVERAGE_STATES.complete, shown: got });
}

const STANDING_BID_STATES = Object.freeze({
  /** A row in this read is the standing bid: it is un-withdrawn, it is the highest one, and it carries
   *  the price the auction itself states. */
  named: 'named',
  /** The lot states no standing bid. Its history may still hold rows. */
  noneStanding: 'noneStanding',
  /** These rows cannot back a standing-bid claim: the price the lot states belongs to no row here, or
   *  the lot's own facts did not arrive. Naming any of these rows as the leader would be a guess. */
  unbackable: 'unbackable',
});

/** Two money values from two `NUMERIC` columns agree when they are the same to the cent. */
function isSameBidAmount(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
  return Math.abs(a - b) < 0.005;
}

function isStandingBidRow(row) {
  return Boolean(row) && row.retractedAt == null;
}

/**
 * The engine's ordering: the highest un-withdrawn row, ties broken by id.
 *
 * This is the whole of how the retract route finds the bid that takes a lot's place once a leader is
 * gone (`index.ts:41605-41609`). It is exported separately from `resolveStandingBid` because a surface
 * holding the ledger read itself — the bid-history sheet — can state which row tops *its* ledger without
 * being handed the auction's count and price, and a reader comparing the record section with the sheet
 * must be shown the same row by both.
 */
function topStandingBidRow(rows) {
  let top = null;
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!isStandingBidRow(row)) continue;
    if (!top) {
      top = row;
      continue;
    }
    const amount = Number(row.amountGbp);
    const topAmount = Number(top.amountGbp);
    if (amount > topAmount || (isSameBidAmount(amount, topAmount) && Number(row.id) > Number(top.id))) {
      top = row;
    }
  }
  return top ?? null;
}

/**
 * Which bid row, if any, is the standing one.
 *
 * `liveCount` is the auction's own `bid_count`, and it is the standing axis: the number of rows the
 * engine says are currently in the book. `standingPriceGbp` is the auction's own `current_bid_gbp`.
 *
 * A row is named only when the lot's own price points at it — the row is the one
 * `topStandingBidRow` selects, and its amount is the price the auction states. A stated count of zero
 * answers "no standing bid" even when history rows are on screen. Anything else is `unbackable`: a
 * surface handed that state states no leader, because what it is holding is a window, not the book.
 */
function resolveStandingBid({ rows, liveCount, standingPriceGbp } = {}) {
  // A count that is negative or not a number is not the lot stating anything, so it cannot answer
  // "no standing bid" either. Only a stated zero does that.
  const stated = Number.isFinite(liveCount) && liveCount >= 0 ? Math.trunc(liveCount) : null;
  if (stated === 0) {
    return Object.freeze({ state: STANDING_BID_STATES.noneStanding, row: null });
  }

  const top = topStandingBidRow(rows);
  if (top && isSameBidAmount(Number(top.amountGbp), Number(standingPriceGbp))) {
    return Object.freeze({ state: STANDING_BID_STATES.named, row: top });
  }
  return Object.freeze({ state: STANDING_BID_STATES.unbackable, row: null });
}

module.exports = Object.freeze({
  AUCTION_BID_LEDGER_ROW_BOUND,
  BID_LEDGER_COVERAGE_STATES,
  BID_RETRACTION_ACTORS,
  SELLER_BID_CANCEL_REASON,
  STANDING_BID_STATES,
  isBidRowOwnedBy,
  resolveBidLedgerCoverage,
  resolveBidRetractionRecord,
  resolveStandingBid,
  topStandingBidRow,
});
