'use strict';
/**
 * Auction lifecycle vocabulary — one definition for every client.
 *
 * The authority for this vocabulary is `resolveCanonicalLifecycle` in
 * backend/api/src/lib/auctionClock.ts, which every write path that accepts money
 * runs through (routes/auctionBidTerms.ts:136, and index.ts at the bid, retract,
 * cancel, settlement and second-chance routes), and whose result the API then
 * serialises as `lifecycle` / `terminalReason` on the payloads every client reads
 * (index.ts:39643, index.ts:40294). `auctionStatus.test.cjs` reads that module and
 * asserts the two vocabularies and the precedence against each other, so a state
 * cannot appear in the resolver without the clients knowing it, and cannot stay in
 * a client that the resolver has retired.
 *
 * The vocabulary is also the event vocabulary. `useAuctionHomeData.ts:140` subscribes
 * to `auction.awaiting_payment`, `auction.reserve_not_met`, `auction.payment_expired`,
 * `auction.second_chance_offered`, `auction.cancelled`, `auction.settled` to decide
 * when the home rails must re-read, and those names are the lifecycle states, not a
 * second list.
 *
 * What this file replaces in the native app: a second resolver.
 * `hooks/useServerClock.ts` re-derived the lifecycle locally from the same payload
 * the API had already resolved, and did it with a `switch` that had drifted from the
 * authority — `lifecycle` cast straight into a union (`as AuctionEffectiveState`) with
 * only `'upcoming'` and `'live'` excluded, so any spelling the authority normalises
 * away (`' Live '`, an uppercase variant, a state the day the resolver grows) reached
 * the card as a state no `switch` in the department handles, typed as though it were
 * valid. Its terminal-reason union carried `second_chance`, `seller_accepted_below_reserve`
 * and `seller_cancelled`: the first is the authority's `second_chance_offered` under a
 * different spelling, and the other two are not terminal reasons at all — they are a
 * bid-retraction reason (auctionProxyBidding.ts:262) and an event type
 * (routes/auctions.ts:2127). A third resolver, `resolveAuctionVisual` in
 * components/notifications/AuctionNotificationRow.tsx, and a fourth,
 * `resolveAuctionPresentationState` in utils/auctionDetailLogic.ts, each hold their own
 * reading of the same states.
 *
 * The two input kinds are not the same question, and that distinction is the reason
 * this module takes both.
 *  - `status` is a *persisted* value, the `auctions.status` column. The authority
 *    admits only the four post-end outcomes from it (POST_END_STATUSES): the column
 *    can hold `'live'` or `'ended'` while being stale, and the authority would rather
 *    re-derive those from the clock than believe them.
 *  - `declaredStatus` is the API's own *resolved* answer, already produced by the
 *    authority and normalised by it. A client has no clock authority over the row and
 *    must trust it; re-deriving it locally is exactly how a lot the rails listed as
 *    live came to be refused with "This auction has ended" by the gate.
 * A client passes `declaredStatus`; the backend passes `status`. The precedence is the
 * authority's, with one documented addition, and nothing outside this file decides
 * what an auction's state is called.
 *
 * `unknown` is the fail-closed answer, not a state. It means the payload said nothing
 * this vocabulary recognises and the instants cannot say either. Every consumer in the
 * department already has a `default` branch (utils/sellerAuctionState.ts:15,
 * utils/auctionHomeLogic.ts:179), so an unrecognised value reaches the UI as no state
 * word and no countdown rather than as a word that happens to be close.
 */

/**
 * What a lot's state can be called. Asserted member-for-member against the
 * `CanonicalLifecycle` union in lib/auctionClock.ts.
 */
const CANONICAL_AUCTION_STATUSES = new Set([
  'cancelled',
  'settled',
  'ended',
  'live',
  'upcoming',
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
]);

/**
 * Outcomes a row can persist about *how* it ended, which outrank the clock. The
 * clock can only say the deadline passed; only the row knows the winner owes money,
 * the reserve was missed, or a second-chance offer is open. Mirrors POST_END_STATUSES.
 */
const AUCTION_PERSISTED_OUTCOME_STATUSES = new Set([
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
]);

/**
 * Why an auction is over. Asserted against the `TerminalReason` union in
 * lib/auctionClock.ts. Every member names a lifecycle; the pairing is the
 * authority's, not the client's.
 */
const AUCTION_TERMINAL_REASONS = new Set([
  'cancelled',
  'settled',
  'buy_now',
  'scheduled_end',
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
]);

/**
 * Spellings the native app carried that name a state the authority already spells
 * another way. Accepted on input, produced by nothing, and mapped here so a cached
 * payload keeps its meaning instead of losing its state.
 */
const AUCTION_STATUS_ALIASES = new Map([
  ['second_chance', 'second_chance_offered'],
]);

/**
 * Which reasons the authority pairs with which states. This is read off the branches of
 * `resolveCanonicalLifecycle`: `cancelledAt` pairs `'cancelled'`, `settledAt` pairs
 * `'settled'`, a persisted outcome pairs *itself*, a winner pairs `'buy_now'`, and a
 * passed deadline pairs `'scheduled_end'`. `'ended'` takes two reasons because the reason
 * is the only thing that distinguishes a buy-now from a scheduled end — so it must come
 * from the row, and when the row's reason names some other state it is not a reason for
 * this one. `'live'` and `'upcoming'` take none: an auction that is not over has no
 * terminal reason, and a payload that carried one was the bug where a live lot was
 * described as having had a second chance.
 */
const AUCTION_STATUS_TERMINAL_REASONS = Object.freeze({
  upcoming: Object.freeze([]),
  live: Object.freeze([]),
  ended: Object.freeze(['buy_now', 'scheduled_end']),
  awaiting_payment: Object.freeze(['awaiting_payment']),
  reserve_not_met: Object.freeze(['reserve_not_met']),
  payment_expired: Object.freeze(['payment_expired']),
  second_chance_offered: Object.freeze(['second_chance_offered']),
  settled: Object.freeze(['settled']),
  cancelled: Object.freeze(['cancelled']),
});

/**
 * The states that expire — the only ones a clock can assert, and therefore the only
 * ones a client may not simply repeat. A lot that was live a minute ago is not live
 * now, and the app must flip it at the deadline rather than wait for the next read; the
 * countdown is what makes that honest. Every other state is monotonic: an ended,
 * cancelled, settled or awaiting-payment auction never becomes live again, so what the
 * API resolved for it stands, and a client that re-derived it from a device clock would
 * be re-opening an auction the money has already closed.
 */
const AUCTION_EXPIRING_STATUSES = new Set(['live', 'upcoming']);

/**
 * The order the vocabulary is enumerated in, for tests that assert a mapping covers
 * every state rather than the ones someone happened to think about.
 */
const AUCTION_STATUS_ORDER = Object.freeze([
  'upcoming',
  'live',
  'ended',
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
  'settled',
  'cancelled',
]);

/**
 * Catalogue-qualified names, keyed by state. This module names entries; it does not author
 * words, and it does not invent a parallel vocabulary either: every path below is an entry
 * the app already ships and already resolves for the auction detail screen
 * (`namespaceT('commerce')`, then `auction.` + this path). A client that minted its own
 * `status.*` block would end up calling the same lot two different things on the two screens
 * that show it — which is exactly what the rails were doing in English.
 *
 * `unknown` is deliberately absent: there is no state word for "the payload contradicted
 * itself", and a surface that shows a state word for it is lying. `presentation.count.ended`
 * rather than a `state.*` entry for `'ended'` is the existing entry's own location, not a
 * choice made here.
 */
const AUCTION_STATUS_LABEL_KEYS = Object.freeze({
  upcoming: 'presentation.state.scheduled',
  live: 'presentation.state.live',
  ended: 'presentation.count.ended',
  awaiting_payment: 'presentation.state.awaitingPayment',
  reserve_not_met: 'presentation.state.reserveNotMet',
  payment_expired: 'presentation.state.paymentExpired',
  second_chance_offered: 'presentation.state.secondChance',
  settled: 'presentation.state.settled',
  cancelled: 'presentation.state.cancelled',
});

/**
 * Relative-deadline copy entries, same qualification contract. They are keyed by what they
 * say, not by which duration band to pick: how much time earns which frame is a surface's
 * decision (a card and a ticking countdown bar legitimately show different precisions), and
 * an app that baked "2h 14m left" into a formatter could not put the duration anywhere else
 * in the sentence for another language. `deadlineUnavailable` is the honest line for a
 * schedule whose instants cannot answer, which is what the API replies to with
 * `AUCTION_SCHEDULE_INVALID`.
 */
/**
 * Per-viewer standing, keyed by the wire vocabulary (`AuctionViewerState`). `not_participating`
 * is deliberately absent: a viewer who is not in the auction has no standing to name, and the
 * rails render nothing rather than "not participating". The words are the ones the detail
 * screen already uses for these states, so a lot cannot be called "outbid" by its card and
 * something else by the screen it opens.
 */
const AUCTION_VIEWER_LABEL_KEYS = Object.freeze({
  outbid: 'presentation.state.outbid',
  leading: 'presentation.state.leading',
  won: 'presentation.state.won',
  lost: 'presentation.state.lost',
  watching: 'presentation.state.watching',
  seller: 'presentation.state.yourAuction',
});

const AUCTION_TIME_LABEL_KEYS = Object.freeze({
  startsIn: 'dock.countdown.startsIn',
  endsIn: 'dock.countdown.endsIn',
  daysLeft: 'presentation.count.daysLeft',
  hoursMinutesLeft: 'presentation.count.hoursMinutesLeft',
  minutesLeft: 'presentation.count.minutesLeft',
  deadlineUnavailable: 'presentation.count.deadlineUnavailable',
});

/**
 * Which price an auction is showing. Not a label and not a colour: an answer about the lot.
 *
 * Both auction clients used to decide this themselves from the lifecycle, and their lists of
 * "states that are over" were different — the home card asked only about
 * cancelled/settled/ended while the detail screen asked about all seven. A lot closed for
 * failing its reserve was therefore labelled "Current bid" by its card and "Final bid" by the
 * screen you opened it from, on a money surface. One authority answers it once, from the same
 * post-auction classification the API and every state word already use.
 */
const AUCTION_PRICE_STANDINGS = Object.freeze(['starting', 'current', 'final', 'no_bids']);

const AUCTION_PRICE_LABEL_KEYS = Object.freeze({
  starting: 'presentation.price.starting',
  current: 'presentation.price.current',
  final: 'presentation.price.final',
  no_bids: 'presentation.price.noBids',
});

/**
 * What a closed lot is as a commercial fact, for a surface whose whole subject is the outcome.
 *
 * AUCTION_STATUS_LABEL_KEYS names the phase a lot is in, which is what a running surface needs
 * beside a countdown. A results ledger is asking a different question — did this sell — and its
 * answer is a different claim: a settled lot is a completed sale, a lot awaiting payment is a
 * sale that has not been paid for, a lot that missed its reserve never sold at all. The results
 * row spelled all of these as one word, "Sold", which reported a reserve failure and an unpaid
 * sale as completed sales.
 *
 * Every entry here is an entry the shipped catalogue already has.
 */
const AUCTION_SALE_OUTCOME_LABEL_KEYS = Object.freeze({
  settled: 'presentation.misc.sold',
  awaiting_payment: 'presentation.misc.soldAwaiting',
  cancelled: 'presentation.state.cancelled',
  reserve_not_met: 'presentation.state.reserveNotMet',
  payment_expired: 'presentation.state.paymentExpired',
  second_chance_offered: 'presentation.state.secondChance',
});

/**
 * An ended lot with bids in it is a sale whose settlement has not been confirmed yet; the same
 * state without bids is not a sale at all. The caller decides which by the bid count it has,
 * and this is the entry for the sale case.
 */
const AUCTION_SALE_PENDING_LABEL_KEY = 'presentation.misc.soldPending';

/**
 * A lot with no bids is not described by a state word in a results ledger: the absence of bids
 * is the outcome, and it is also the value the row declines to print. Same entry the price
 * vocabulary uses.
 */
const AUCTION_NO_BID_OUTCOME_LABEL_KEY = 'presentation.price.noBids';

/**
 * What a closed lot actually is, before any surface decides what to call it.
 *
 * The status vocabulary says which phase a lot is in. A surface whose subject is the outcome — a
 * results ledger, a seller's own ledger with a Sold count — is asking a different question, and
 * until now each of them answered it privately: the results row defaulted everything to "Sold",
 * the seller's buckets had a hand-written list of statuses with a catch-all. Both drift the same
 * way when the canonical status set grows: the new status falls into whatever the fallback says,
 * and nothing notices.
 *
 * `completed` and `in_flight` are the two halves of a sale: it happened, and it has not finished
 * settling. A settled lot and a Buy-Now completion are the first; a won lot whose payment is
 * outstanding, and an ended lot with bids in it whose settlement is unconfirmed, are the second.
 * `not_completed` is a lot that reached the end of its run without a sale — no bids, a reserve it
 * did not reach, a payment window that closed. `void` is a lot that never had a run at all, so no
 * bid count or standing in it means anything.
 *
 * A lot whose lifecycle cannot be resolved has no fact, and `null` is the honest answer: an
 * unresolvable schedule is not evidence of a sale in progress.
 */
const AUCTION_SALE_FACTS = Object.freeze(['completed', 'in_flight', 'not_completed', 'void']);

/**
 * The reading of each canonical closed status, except for the one status whose answer depends on
 * whether anything was bid at all.
 */
const AUCTION_SALE_FACT_BY_STATUS = Object.freeze({
  settled: 'completed',
  awaiting_payment: 'in_flight',
  ended: 'in_flight',
  second_chance_offered: 'in_flight',
  reserve_not_met: 'not_completed',
  payment_expired: 'not_completed',
  cancelled: 'void',
});

/**
 * The word a price is introduced by, on the surfaces where the qualifier sits beside the
 * amount rather than above it. Only two standings need one: a running lot's number speaks for
 * itself beside its countdown, and a lot with no bids has no amount to qualify.
 *
 * Both auction cards used to author this between themselves, differently — the shared value
 * lockup wrote "Starts at " and "Final ", the seller's own row wrote "Starts ", "Final " and
 * "Current ", on a row that already prints the state word under its title. Two spellings of
 * the same claim, on two surfaces of the same lot.
 */
const AUCTION_PRICE_PREFIX_KEYS = Object.freeze({
  starting: 'presentation.price.prefix.starting',
  final: 'presentation.price.prefix.final',
});

/**
 * An auction state as a client may hold it: a canonical state, or `unknown` when the
 * payload and the instants together say nothing.
 */
const AUCTION_STATUSES = Object.freeze([...AUCTION_STATUS_ORDER, 'unknown']);

/**
 * `trim().toLowerCase()`, the same normalisation `asPostEndStatus` applies, over the
 * whole vocabulary rather than four members of it.
 */
function normaliseAuctionStatus(value) {
  if (typeof value !== 'string') return 'unknown';
  const candidate = value.trim().toLowerCase();
  if (CANONICAL_AUCTION_STATUSES.has(candidate)) return candidate;
  const alias = AUCTION_STATUS_ALIASES.get(candidate);
  return alias ?? 'unknown';
}

/**
 * A terminal reason the authority would actually have produced. A reason paired with a
 * state it never pairs with is noise from an older payload, and reading it as truth is
 * how a live lot got described as having had a second chance.
 */
function normaliseAuctionTerminalReason(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const candidate = value.trim().toLowerCase();
  if (candidate === '') return null;
  const alias = AUCTION_STATUS_ALIASES.get(candidate);
  const resolved = alias ?? candidate;
  return AUCTION_TERMINAL_REASONS.has(resolved) ? resolved : null;
}

/**
 * The reason a state can honestly carry. A reason the authority would not have paired
 * with this state is dropped rather than kept: for a state the authority pairs with a
 * single reason it re-derives it, and for `'ended'`, where the reason is the whole
 * difference between a buy-now and a scheduled end, it answers null instead of guessing.
 */
function resolveAuctionTerminalReason(status, reason) {
  const allowed = AUCTION_STATUS_TERMINAL_REASONS[normaliseAuctionStatus(status)] || [];
  const candidate = normaliseAuctionTerminalReason(reason);
  if (candidate !== null && allowed.indexOf(candidate) !== -1) return candidate;
  return allowed.length === 1 ? allowed[0] : null;
}

/**
 * True for every state in which bidding is over — the three terminal states plus the
 * four outcomes a row can persist. Mirrors `isPostAuctionLifecycle`. Ask this, never
 * `status === 'ended'`: a winner whose lot is awaiting payment is still a winner, and
 * a reserve-not-met lot is still over.
 */
function isAuctionPostAuctionStatus(status) {
  const normalised = normaliseAuctionStatus(status);
  return normalised === 'ended'
    || normalised === 'settled'
    || normalised === 'cancelled'
    || AUCTION_PERSISTED_OUTCOME_STATUSES.has(normalised);
}

/**
 * The four outcomes a row can hold open after bidding ends. Surfaces need them as a group — the
 * dock's post-end branch, the seller's tabs — and each one used to keep its own copy of the list,
 * which is how a state the API adds later would arrive as a lot the client still offered a bid on.
 */
function isAuctionPostEndStatus(status) {
  return AUCTION_PERSISTED_OUTCOME_STATUSES.has(normaliseAuctionStatus(status));
}

/**
 * Bidding is over and nothing is still in flight: the lot ran out, was called off, or has settled.
 * Derived from the two answers above instead of written out as a third list, so "closed" and "closed
 * with a sale in progress" cannot drift apart when the API adds an outcome.
 */
function isAuctionTerminalStatus(status) {
  const normalised = normaliseAuctionStatus(status);
  return isAuctionPostAuctionStatus(normalised) && !isAuctionPostEndStatus(normalised);
}

/**
 * Bidding is open. `evaluateBidGate` admits a bid for `'live'` and nothing else, and
 * the API says so with 409 `AUCTION_NOT_LIVE`; a client that offered a bid box for
 * any other state was offering a request the server would refuse.
 */
function isAuctionBiddingOpen(status) {
  return normaliseAuctionStatus(status) === 'live';
}

/**
 * Pre-bids are accepted before the lot opens — `resolvePreBidGate` returns `accepted`
 * only for `'upcoming'`, `not_open` for `'live'`, and `no_longer_available` once the
 * auction is past its deadline. A pre-bid that "didn't place" was a pre-bid offered on
 * the wrong side of the opening.
 */
function isAuctionPreBidOpen(status) {
  return normaliseAuctionStatus(status) === 'upcoming';
}

/**
 * The activity vocabulary a lot shows, and what its tally counts.
 *
 * The two gates above already answer which commitments a lot accepts. The surface that reports those
 * commitments re-derived the same thing from two booleans handed down by its parent, and wrote its own
 * words for the answer — "Live bids", "Pre-bids", "Bid activity" in JSX, and a pre-bid tally built as
 * ``${n} ${n === 1 ? 'pre-bid' : 'pre-bids'}``. That is English grammar applied to thirteen languages,
 * on the one line of the detail screen that states how many people have committed to this lot.
 *
 * The frame is one decision, and it follows the gates: an upcoming lot counts the commitments it has
 * accepted before it opened; a live lot counts the book; a lot that has closed counts the same book,
 * under the name that makes no claim about it still being open.
 *
 * `emptyKey` is set only where a zero count is a statement the row makes about itself. A scheduled lot
 * with no pre-bids says so, because its whole subject is commitments that have not happened yet, and a
 * blank there reads as a broken cell. A running or closed lot states "0 bids": the record exists, and
 * an empty space in it is not a claim of absence.
 */
const AUCTION_ACTIVITY_FRAMES = Object.freeze({
  preBids: Object.freeze({
    kind: 'preBids',
    labelKey: 'activity.preBids',
    tallyKey: 'activity.preBidsCount',
    emptyKey: 'activity.noPreBidsYet',
  }),
  liveBids: Object.freeze({
    kind: 'liveBids',
    labelKey: 'activity.liveBids',
    tallyKey: 'activity.bids',
    emptyKey: null,
  }),
  bidActivity: Object.freeze({
    kind: 'bidActivity',
    labelKey: 'activity.bidActivity',
    tallyKey: 'activity.bids',
    emptyKey: null,
  }),
});

function resolveAuctionActivityFrame(status) {
  if (isAuctionPreBidOpen(status)) return AUCTION_ACTIVITY_FRAMES.preBids;
  if (isAuctionBiddingOpen(status)) return AUCTION_ACTIVITY_FRAMES.liveBids;
  return AUCTION_ACTIVITY_FRAMES.bidActivity;
}

/**
 * Whether the instants can carry a countdown at all. The authority throws
 * `AUCTION_SCHEDULE_INVALID` for the same three conditions; a client cannot throw at
 * a render boundary, so it asks first. `endsAt <= startsAt` is included because a
 * zero-length window would otherwise render a progress bar at 0 over a deadline of 0.
 */
function isAuctionScheduleValid(input) {
  const startsAtMs = toInstantMs(input && input.startsAt);
  const endsAtMs = toInstantMs(input && input.endsAt);
  const nowMs = Number.isFinite(input && input.nowMs) ? input.nowMs : NaN;
  return Number.isFinite(startsAtMs)
    && Number.isFinite(endsAtMs)
    && Number.isFinite(nowMs)
    && endsAtMs > startsAtMs;
}

function toInstantMs(value) {
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value !== 'string' || value.trim() === '') return NaN;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : NaN;
}

/**
 * How little time is left, as a named band rather than a number each surface re-thresholds.
 *
 * The home rails, the detail countdown bar, the detail countdown line and the payment-window banner
 * all answer one question — is this clock close enough to change how it is shown — and each answered
 * it on its own: one module named the two thresholds privately, two others re-typed `60 * 60 * 1000`
 * inline, and the banner looked for `m left` and no `h` in the *formatted copy*, which is a decision
 * about English rather than about a deadline. In any other language its urgency treatment silently
 * stopped firing, and a lot shown as ending soon on a rail could still read ordinary on its own
 * detail page because the two compared with different operators.
 *
 * A band names a reason, not a colour. Each surface maps it to its own treatment and is not obliged
 * to distinguish every band — the countdown bar washes the same danger for both, because that is the
 * treatment its design has. What they may not do is disagree about which band a clock is in.
 *
 * Applies to any auction deadline: a lot's close, a lot's open, a payment window. `msRemaining` at or
 * below zero answers `none` — a clock that ran out is not urgent, it is over, and every surface says
 * so with its own terminal word. A value that is not a number answers the same.
 */
const AUCTION_URGENCY_BANDS = Object.freeze(['none', 'endingSoon', 'finalMinutes']);
const AUCTION_URGENCY_FINAL_MINUTES_MS = 5 * 60 * 1000;
const AUCTION_URGENCY_ENDING_SOON_MS = 60 * 60 * 1000;

function resolveAuctionUrgencyBand(msRemaining) {
  if (!Number.isFinite(msRemaining) || msRemaining <= 0) return 'none';
  if (msRemaining <= AUCTION_URGENCY_FINAL_MINUTES_MS) return 'finalMinutes';
  if (msRemaining <= AUCTION_URGENCY_ENDING_SOON_MS) return 'endingSoon';
  return 'none';
}

/**
 * The state a lot is in.
 *
 * Precedence is `resolveCanonicalLifecycle`'s, in its order, for its reasons:
 *  1. `cancelledAt` — final, overrides everything.
 *  2. `settledAt` — final, overrides the clock.
 *  3. An outcome that names how the auction ended — from `declaredStatus` when the API
 *     has already resolved it, from `status` when the caller is reading the row. These
 *     are the four the authority admits from a column, and they outrank the clock
 *     because the clock can only say the deadline passed.
 *  4. `winnerBidderId` — ended, for a buy-now. Ahead of a declared *phase* on purpose:
 *     a lot that has a winner is over even if a stale payload still calls it live, and a
 *     client that offered a bid there spent the user's money on a 409.
 *  5. `declaredStatus`, when it names a state that cannot expire. Added for clients: the
 *     API resolved it under the database clock, and re-deriving it under a device clock
 *     is the two-clocks defect the authority module exists to remove. A state that
 *     *can* expire is deliberately not repeated — the caller's own clock answers it.
 *  6. the deadline passed — ended, for the schedule.
 *  7. not yet started — upcoming.
 *  8. otherwise — live.
 *
 * Returns `unknown` when the instants cannot be trusted and nothing persisted or
 * declared says otherwise, which is the same condition the authority answers by
 * throwing. The reason is never the caller's: it is the one this table pairs with the
 * state, normalised from whatever the payload carried.
 */
function resolveAuctionStatus(input) {
  const source = input || {};

  if (isPresent(source.cancelledAt)) {
    return { status: 'cancelled', terminalReason: 'cancelled' };
  }

  if (isPresent(source.settledAt)) {
    return { status: 'settled', terminalReason: 'settled' };
  }

  const declared = normaliseAuctionStatus(source.declaredStatus);
  if (AUCTION_PERSISTED_OUTCOME_STATUSES.has(declared)) {
    return { status: declared, terminalReason: resolveAuctionTerminalReason(declared, source.terminalReason) };
  }

  const persisted = normaliseAuctionStatus(source.status);
  if (AUCTION_PERSISTED_OUTCOME_STATUSES.has(persisted)) {
    return { status: persisted, terminalReason: resolveAuctionTerminalReason(persisted, null) };
  }

  // A winner ends an auction whatever the clock or a declared phase says, and it is
  // deliberately ahead of `declaredStatus`: offering a bid box on a lot that already
  // has a winner is the case where trusting a phase over the money costs the user a
  // request the API answers 409 AUCTION_NOT_LIVE. `hasWinner` is the masked-payload
  // equivalent: a third party is served the fact without the identity, and the fact
  // still ends the lot.
  if (isPresent(source.winnerBidderId) || source.hasWinner === true) {
    return { status: 'ended', terminalReason: 'buy_now' };
  }

  // A reason that says the lot was bought says the lot is over. A card projection can
  // carry the reason without carrying the winner's id, and a client that read only the
  // id would offer a bid on a lot somebody had already bought.
  if (normaliseAuctionTerminalReason(source.terminalReason) === 'buy_now') {
    return { status: 'ended', terminalReason: 'buy_now' };
  }

  // A declared state that only a clock can assert is answered again from the clock the
  // caller is deciding under; a monotonic one is believed. This is the whole reason the
  // native resolver used to exclude exactly `'live'` and `'upcoming'` from its
  // passthrough, without ever saying what the exclusion meant.
  if (declared !== 'unknown' && !AUCTION_EXPIRING_STATUSES.has(declared)) {
    return { status: declared, terminalReason: resolveAuctionTerminalReason(declared, source.terminalReason) };
  }

  const startsAtMs = toInstantMs(source.startsAt);
  const endsAtMs = toInstantMs(source.endsAt);
  const nowMs = Number.isFinite(source.nowMs) ? source.nowMs : NaN;

  if (!Number.isFinite(startsAtMs) || !Number.isFinite(endsAtMs) || !Number.isFinite(nowMs) || endsAtMs <= startsAtMs) {
    return { status: 'unknown', terminalReason: null };
  }

  if (endsAtMs <= nowMs) {
    return { status: 'ended', terminalReason: 'scheduled_end' };
  }

  if (startsAtMs > nowMs) {
    return { status: 'upcoming', terminalReason: null };
  }

  return { status: 'live', terminalReason: null };
}

function isPresent(value) {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return value.trim() !== '';
  return true;
}

/**
 * The catalogue entry that names this state, or null for `unknown`. Returned without
 * a namespace prefix: the namespace belongs to the client showing it, exactly as it
 * does for `listingStatusLabelKey`.
 */
function auctionStatusLabelKey(status) {
  const normalised = normaliseAuctionStatus(status);
  if (normalised === 'unknown') return null;
  return AUCTION_STATUS_LABEL_KEYS[normalised] ?? null;
}

/**
 * Which price the lot is showing, from the state the caller has already resolved.
 *
 * A lot that is over shows what it last reached: the final bid, or the fact that no bid was
 * ever made. An opening lot shows the ask it opens at. A running lot shows the current bid,
 * or the ask it is running from while nobody has bid yet.
 *
 * `effectiveState` is deliberately the caller's resolved state rather than a payload field:
 * the same two-clocks reason the client re-answers `live` and `upcoming` applies here, and a
 * card must label the same number its countdown is counting down to. An `unknown` schedule is
 * not evidence that a price became final, so it keeps the running reading.
 *
 * A scheduled lot with pre-bids stays `starting`: a pre-bid is an intention to bid when the
 * lot opens, not a price the lot is currently at.
 */
function resolveAuctionPriceStanding(input) {
  const bidCount = typeof input.bidCount === 'number' && Number.isFinite(input.bidCount) && input.bidCount > 0;
  if (isAuctionPostAuctionStatus(input.effectiveState)) return bidCount ? 'final' : 'no_bids';
  if (normaliseAuctionStatus(input.effectiveState) === 'upcoming') return 'starting';
  return bidCount ? 'current' : 'starting';
}

/**
 * What a closed lot actually is.
 *
 * `status` is the caller's resolved lifecycle for the same reason the price standing takes one:
 * a client clock may re-answer `live` and `upcoming`, and no clock can turn a running lot into a
 * sale. `winnerBidderId` and `terminalReason` are read because a completion is recorded in them:
 * a Buy-Now purchase is a sale the API marks with a winner and a buy-now reason, and reading the
 * bid count alone would file it as a lot nobody bid on. A bid count decides only the one status
 * whose answer genuinely depends on it — an ended lot with nothing in it did not sell.
 */
function resolveAuctionSaleFact(input) {
  const status = normaliseAuctionStatus(input.effectiveState);
  if (!isAuctionPostAuctionStatus(status)) return null;
  if (status === 'cancelled') return 'void';
  if (resolveAuctionTerminalReason(status, input.terminalReason) === 'buy_now') return 'completed';
  // `hasWinner` is the masked-payload equivalent of a present winner id: a
  // third-party viewer is served the fact, not the identity, and the fact
  // still completes the sale reading.
  if (status === 'ended' && (isPresent(input.winnerBidderId) || input.hasWinner === true)) return 'completed';

  const fact = AUCTION_SALE_FACT_BY_STATUS[status];
  if (typeof fact !== 'string') return null;
  if (fact !== 'in_flight') return fact;

  const bidCount = typeof input.bidCount === 'number' && Number.isFinite(input.bidCount) && input.bidCount > 0;
  return bidCount || isPresent(input.winnerBidderId) || input.hasWinner === true ? 'in_flight' : 'not_completed';
}

/**
 * Is a second-chance offer open, and to whom.
 *
 * The lifecycle cannot answer this, and both readings that tried to are wrong. An offer is not a
 * status of its own in the authority's storage: the sweep makes one by setting `status =
 * 'payment_expired'` together with `second_chance_offered_to`, `winner_bidder_id` and a second
 * `payment_deadline_at` (auctionSweepHandler.ts:151-164), and its expiry pass is the same row with
 * that deadline in the past (:797-799). Nothing in the backend writes the status
 * `'second_chance_offered'` that the vocabulary admits, so a client testing for it never sees an
 * offer, and a client that instead infers the recipient from where the viewer stands — outbid, lost
 * — offers the win to everyone who lost, including on a lot no offer has been made on yet, and puts
 * an accept control on a screen whose own route refuses the tap (`routes/auctions.ts:1798`,
 * `:1973`: anyone the row does not name is refused).
 *
 * So the question is answered from the evidence the authority actually keeps: the row names a
 * recipient, or it does not. An unreadable deadline keeps the recipient the row named — whether a
 * bid was offered is one fact and when it must be taken by is another, answered by the deadline
 * copy as "Deadline unavailable". The status guard is fail-closed: a settled or cancelled lot that
 * still carries an old recipient column is not an open offer.
 */
const AUCTION_SECOND_CHANCE_STATES = Object.freeze(['none', 'offeredToViewer', 'offeredToOther', 'lapsed']);

function resolveAuctionSecondChance(input) {
  const source = input || {};
  const status = normaliseAuctionStatus(source.status);
  if (status !== 'payment_expired' && status !== 'second_chance_offered') return 'none';

  const offeredTo = typeof source.secondChanceOfferedTo === 'string' && source.secondChanceOfferedTo.trim() !== ''
    ? source.secondChanceOfferedTo.trim()
    : null;
  if (offeredTo === null) return 'none';

  const deadlineMs = toInstantMs(source.paymentDeadlineAt);
  const nowMs = Number.isFinite(source.nowMs) ? source.nowMs : NaN;
  if (Number.isFinite(deadlineMs) && Number.isFinite(nowMs) && deadlineMs <= nowMs) return 'lapsed';

  const viewerId = typeof source.viewerId === 'string' && source.viewerId.trim() !== ''
    ? source.viewerId.trim()
    : null;
  return viewerId !== null && viewerId === offeredTo ? 'offeredToViewer' : 'offeredToOther';
}

/**
 * The catalogue entry that names this standing, or null for a standing the vocabulary does
 * not have. Qualified by the client, as every other entry here.
 */
function auctionPriceLabelKey(standing) {
  if (typeof standing !== 'string') return null;
  const key = AUCTION_PRICE_LABEL_KEYS[standing.trim().toLowerCase()];
  return typeof key === 'string' ? key : null;
}

/**
 * The entry that introduces a price with a qualifier beside it, or null where the amount needs
 * no qualifier — a running lot beside its countdown, and a lot with no bids at all.
 */
function auctionPricePrefixKey(standing) {
  if (typeof standing !== 'string') return null;
  const key = AUCTION_PRICE_PREFIX_KEYS[standing.trim().toLowerCase()];
  return typeof key === 'string' ? key : null;
}

module.exports = {
  AUCTION_STATUSES,
  AUCTION_STATUS_ORDER,
  CANONICAL_AUCTION_STATUSES,
  AUCTION_PERSISTED_OUTCOME_STATUSES,
  AUCTION_EXPIRING_STATUSES,
  AUCTION_TERMINAL_REASONS,
  AUCTION_STATUS_TERMINAL_REASONS,
  AUCTION_STATUS_LABEL_KEYS,
  AUCTION_VIEWER_LABEL_KEYS,
  AUCTION_TIME_LABEL_KEYS,
  AUCTION_PRICE_STANDINGS,
  AUCTION_PRICE_LABEL_KEYS,
  AUCTION_PRICE_PREFIX_KEYS,
  AUCTION_SALE_OUTCOME_LABEL_KEYS,
  AUCTION_SALE_PENDING_LABEL_KEY,
  AUCTION_NO_BID_OUTCOME_LABEL_KEY,
  AUCTION_SALE_FACTS,
  AUCTION_SALE_FACT_BY_STATUS,
  AUCTION_ACTIVITY_FRAMES,
  resolveAuctionActivityFrame,
  normaliseAuctionStatus,
  normaliseAuctionTerminalReason,
  resolveAuctionTerminalReason,
  resolveAuctionStatus,
  resolveAuctionSaleFact,
  isAuctionPostAuctionStatus,
  isAuctionPostEndStatus,
  isAuctionTerminalStatus,
  isAuctionBiddingOpen,
  isAuctionPreBidOpen,
  isAuctionScheduleValid,
  AUCTION_URGENCY_BANDS,
  AUCTION_URGENCY_FINAL_MINUTES_MS,
  AUCTION_URGENCY_ENDING_SOON_MS,
  resolveAuctionUrgencyBand,
  AUCTION_SECOND_CHANCE_STATES,
  resolveAuctionSecondChance,
  auctionStatusLabelKey,
  resolveAuctionPriceStanding,
  auctionPriceLabelKey,
  auctionPricePrefixKey,
};
