'use strict';

/**
 * Reserve posture on a lot a reader is looking at.
 *
 * A reserve has two truths and the app must not run them together.
 *
 *  - The **outcome** is a lifecycle. `reserve_not_met` is what a lot that closed under its floor is
 *    called, and `auctionStatus.js` already owns that state, its terminal reason and its word.
 *  - The **posture** is a live fact about a lot that is still running: the standing price has not
 *    reached the seller's floor. The backend answers it as `reserveStatus` on every buyer projection
 *    (`routes/auctionBidTerms.ts` `resolveAuctionReserveStatus`, consumed by the board at
 *    `index.ts:40238`, the detail at `index.ts:43262` and `GET /auctions/:id/bid-terms`), and it keeps
 *    the amount itself private to the seller.
 *
 * This module decides neither of those, and it does not re-derive a posture: a surface is handed the
 * answer. What it answers is the one question a row cannot answer for itself — whether the posture
 * belongs on this row at all — because the same fact is worth saying in one position on the board and
 * is noise or a lie in three others.
 *
 * `not_set` states nothing: `resolveAuctionReserveStatus` returns it rather than `met` precisely so no
 * client may gate anything on a floor the seller never set. `met` states nothing on a ledger row
 * either: the absence of a floor problem is the default reading of a bid, and a chip next to "Leading"
 * would read as a qualification of the reader's own standing, which it is not. The full sentence for a
 * met floor already exists where a reader is reading the lot's terms (`auction.rules.reserveMet`).
 *
 * `not_met` is the one posture worth saying, and this module answers for a **ledger row** — a list of lots
 * the reader is scanning, not the panel where they are about to place a bid. On such a row the posture is
 * worth its line only while the lot is taking bids. On an unopened lot every floor is unmet by definition,
 * so the line would sit on every scheduled row and train the reader to ignore it where it is news; on a lot
 * that has closed, the row's own standing and the terminal reason already name the outcome, and repeating it
 * as a present condition describes a settled lot as still running. A surface where the reader is being asked
 * to act — a bid panel with a pre-bid box open — is a different question and answers for itself: there, that
 * a floor exists and has not been reached is information about the bid being offered, not a caption on a list.
 *
 * It reuses the entry `AUCTION_STATUS_LABEL_KEYS.reserve_not_met` already resolves. That is
 * deliberate: "the standing price is below the floor" is one claim, and an app that spells it two ways
 * on two rows of the same board invites a reader to think they are two different things. What differs
 * is what follows the claim — a closed lot's reserve failure carries a seller action, a running lot's
 * carries none — and that is a difference between the surfaces, not between the words.
 */

const { AUCTION_STATUS_LABEL_KEYS, isAuctionBiddingOpen } = require('./auctionStatus.js');

/** The postures the wire spells, named here so a client never compares against its own strings. */
const AUCTION_RESERVE_POSTURES = Object.freeze({
  notSet: 'not_set',
  met: 'met',
  notMet: 'not_met',
});

/** Which posture a row may state, and under which catalogue entry. `not_set` and `met` are absent
 *  because a row states neither; the table is not a list of postures, it is a list of claims. */
const AUCTION_RESERVE_POSTURE_LABEL_KEYS = Object.freeze({
  [AUCTION_RESERVE_POSTURES.notMet]: AUCTION_STATUS_LABEL_KEYS.reserve_not_met,
});

/**
 * Whether a ledger row states the lot's reserve posture.
 *
 * Returns the catalogue entry to use, or `null` to state nothing. A posture the app cannot read — a
 * value from a deployment this client predates, a null from a projection that stopped selecting the
 * column — states nothing, like every other money fact in this app that cannot be evidenced.
 */
function resolveReservePosturePresentation({ reserveStatus, lifecycle }) {
  if (reserveStatus !== AUCTION_RESERVE_POSTURES.notMet) return null;
  // Not `lifecycle !== 'upcoming'`: the states worth excluding are everything that is not currently
  // taking bids, and that answer belongs to the authority that reads the bid gate.
  if (!isAuctionBiddingOpen(lifecycle)) return null;
  return Object.freeze({ labelKey: AUCTION_RESERVE_POSTURE_LABEL_KEYS[AUCTION_RESERVE_POSTURES.notMet] });
}

module.exports = {
  name: 'auctionReservePosture',
  AUCTION_RESERVE_POSTURES,
  AUCTION_RESERVE_POSTURE_LABEL_KEYS,
  resolveReservePosturePresentation,
};
