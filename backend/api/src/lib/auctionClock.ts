/**
 * One clock for an auction deadline.
 *
 * `ends_at` lives in PostgreSQL, and every query that decides whether a lot is
 * live is evaluated by the database: the home rails filter with
 * `a.starts_at <= NOW() AND a.ends_at > NOW()` (index.ts:39250), the board
 * builds the same predicate for its live/scheduled/ended tabs (index.ts:39749),
 * the sweep closes lots with `ends_at <= NOW()` (index.ts:41338), and the live
 * lot engine computes due-ness in SQL (`(closes_at <= NOW()) AS due_now`,
 * routes/liveLotEngine.ts:650).
 *
 * The decisions made *next to* those queries were made against a different
 * clock. The lifecycle gate every write path runs before it accepts money
 * (`resolveCanonicalLifecycle`), the anti-sniping window a last-second bid is
 * judged against (index.ts:40794 before this module), the retraction window
 * (index.ts:41191), and the `serverNow` stamp the app synchronises its
 * countdown to (hooks/useServerClock.ts:123, hooks/useAuctionHomeData.ts:50,
 * hooks/useAuctionDetail.ts:340) all read this Node process's clock. Two clocks
 * decide one deadline, and a user can see both halves of the disagreement on
 * one screen: a lot the rails listed as live, refused with "This auction has
 * ended" by the gate; a bid the auction's own clock put inside the five-minute
 * extension window that was never extended.
 *
 * PostgreSQL resolves `now()` / `CURRENT_TIMESTAMP` to `transaction_timestamp()`
 * — the start time of the current transaction — so every `NOW()` inside one
 * transaction is the same instant: the one its row lock and its liveness
 * predicates see. Verified against the current documentation, not memory:
 * https://www.postgresql.org/docs/current/functions-datetime.html ("read the
 * value … as transaction_timestamp() … the start time of the current
 * transaction"). Reading the clock through the caller's own runner therefore
 * cannot race the write it guards.
 *
 * The precedent for reading the clock this way already exists in this
 * repository: lib/searchSync.ts:1283 stamps the reindex watermark from
 * `SELECT NOW()::text` and routes/health.ts:45 reports the database clock. This
 * module makes the same discipline available to the paths that bind money and
 * time to a deadline, and drops the `?? new Date()` escape those two call sites
 * keep: a watermark can survive an approximate clock, a bidding gate cannot.
 * When the database clock cannot be read, this throws.
 */

export interface ClockQueryRunner {
  query<T = any>(text: string, values?: any[]): Promise<{ rows: T[] }>;
}

/**
 * The database's own instant, asked of the runner the caller is already using —
 * the pool for a read path, the transaction client for a write path.
 *
 * A write path gets an exact answer: inside a transaction `NOW()` is that
 * transaction's single instant, so the clock read here is the same value its
 * row lock, its liveness predicates and its `updated_at = NOW()` write use.
 *
 * A read path gets a near answer, and that is the honest ceiling: a route like
 * GET /auctions/home runs its rails as separate statements, and in autocommit
 * each statement opens its own transaction with its own `NOW()`. Asking for the
 * clock alongside the batch (which the home rails do) puts it in the same
 * millisecond band the rails themselves span, which is the same inherent
 * snapshot skew a live feed already has. What a read path must not do — and what
 * it did do until this module — is classify the rows a `NOW()`-filtered query
 * just returned against a clock disciplined by a different host. The defect that
 * mattered was never milliseconds between statements; it was seconds or minutes
 * between the app server's clock and Postgres's.
 *
 * Returns a `Date` so a caller can use it both as the comparison instant and as
 * the `serverNow` stamp it echoes to the app. `timestamptz` arrives as a `Date`
 * through node-postgres and as a `string` through a cast or a test double; both
 * are accepted, and neither is accepted blindly.
 */
export async function readDatabaseNow(runner: ClockQueryRunner): Promise<Date> {
  const result = await runner.query<{ now: string | Date }>(
    'SELECT NOW()::timestamptz AS now',
  );
  const value = result.rows[0]?.now;
  const parsed = value === undefined || value === null ? NaN : new Date(value).getTime();
  if (!Number.isFinite(parsed)) {
    throw new Error(
      'AUCTION_CLOCK_UNAVAILABLE — the database clock could not be read, and an auction deadline is not a value this service may invent.',
    );
  }
  return new Date(parsed);
}

// ── Canonical auction lifecycle ──────────────────────────────────────────────
// Precedence: cancelled_at > settled_at > persisted post-end status > winner
// terminal (Buy Now) > scheduled end > scheduled start > live.
//
// The post-end members exist because the DB keeps the auction's real outcome in
// `auctions.status` after the clock says the lot is over: 'awaiting_payment'
// (winner must pay), 'reserve_not_met' (seller may accept the highest bid),
// 'payment_expired' and 'second_chance_offered' (a real second-chance offer is
// open). Collapsing all of those into a bare 'ended' is what made the whole
// post-auction half of the department unreachable in the app: the dock, the
// winner-pay route and the second-chance actions are all gated on these values,
// and no payload could ever emit one.

export type CanonicalLifecycle =
  | 'cancelled'
  | 'settled'
  | 'ended'
  | 'live'
  | 'upcoming'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered';

export type TerminalReason =
  | 'cancelled'
  | 'settled'
  | 'buy_now'
  | 'scheduled_end'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered'
  | null;

/** Persisted auction outcomes that outrank the date-based answer. */
const POST_END_STATUSES = [
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
] as const;

type PostEndStatus = (typeof POST_END_STATUSES)[number];

function asPostEndStatus(status: string | null | undefined): PostEndStatus | null {
  if (typeof status !== 'string') return null;
  const normalised = status.trim().toLowerCase();
  return (POST_END_STATUSES as readonly string[]).includes(normalised)
    ? (normalised as PostEndStatus)
    : null;
}

export interface CanonicalLifecycleInput {
  cancelledAt: string | null;
  settledAt: string | null;
  winnerBidderId: string | null;
  startsAt: string | Date;
  endsAt: string | Date;
  /** The persisted `auctions.status`, when the caller has it. Optional so the
   *  pre-auction validation paths (create, prebid fold) can keep asking the pure
   *  clock question without inventing a status. When present, a post-end outcome
   *  wins over the date answer — the row already knows how it ended, and 'ended'
   *  alone strands the winner-pay, accept-highest-bid and second-chance flows. */
  status?: string | null;
  /** Required. The caller must say which clock it is deciding under, and for an
   *  auction that clock is the database's (`readDatabaseNow`). An optional clock
   *  here is how the process clock got used by accident: every call site left
   *  it out and got `new Date()`. */
  now: Date;
}

export interface CanonicalLifecycleResult {
  lifecycle: CanonicalLifecycle;
  terminalReason: TerminalReason;
}

/**
 * True for every lifecycle in which bidding is over — the three terminal states
 * plus the four post-end outcomes the row can persist. Callers that mean "this
 * lot can no longer be bid on" should ask this, not compare against 'ended': a
 * winner whose lot is awaiting payment is still a winner, and a reserve-not-met
 * lot is still over.
 */
export function isPostAuctionLifecycle(lifecycle: CanonicalLifecycle): boolean {
  return (
    lifecycle === 'ended'
    || lifecycle === 'settled'
    || lifecycle === 'cancelled'
    || lifecycle === 'awaiting_payment'
    || lifecycle === 'reserve_not_met'
    || lifecycle === 'payment_expired'
    || lifecycle === 'second_chance_offered'
  );
}

export function resolveCanonicalLifecycle(
  input: CanonicalLifecycleInput,
): CanonicalLifecycleResult {
  // 1. Cancelled — highest precedence, overrides everything
  if (input.cancelledAt) {
    return { lifecycle: 'cancelled', terminalReason: 'cancelled' };
  }

  // 2. Settled — explicit settlement overrides date-based status
  if (input.settledAt) {
    return { lifecycle: 'settled', terminalReason: 'settled' };
  }

  // 3. A persisted post-end outcome. The clock can only say "the deadline
  //    passed"; the row knows whether the winner owes money, whether the reserve
  //    was missed, or whether a second-chance offer is open. Those four states
  //    are the entire post-auction surface, so they outrank the date branches —
  //    but never cancellation or settlement, which are final.
  const postEnd = asPostEndStatus(input.status);
  if (postEnd) {
    return { lifecycle: postEnd, terminalReason: postEnd };
  }

  // 4. Winner set (Buy Now terminal) — auction is ended regardless of dates
  if (input.winnerBidderId) {
    return { lifecycle: 'ended', terminalReason: 'buy_now' };
  }

  // The remaining lifecycle branches depend on all three instants. Invalid
  // timestamps previously made each comparison false and fell through to
  // 'live', which could admit bids on a corrupt schedule. Creation validates
  // endsAt > startsAt; defend the same invariant here for persisted rows.
  const now = input.now.getTime();
  const startsAt = new Date(input.startsAt).getTime();
  const endsAt = new Date(input.endsAt).getTime();
  if (
    !Number.isFinite(now)
    || !Number.isFinite(startsAt)
    || !Number.isFinite(endsAt)
    || endsAt <= startsAt
  ) {
    throw new Error(
      'AUCTION_SCHEDULE_INVALID — lifecycle requires a valid clock and ends_at later than starts_at.',
    );
  }

  // 5. Scheduled end time passed
  if (endsAt <= now) {
    return { lifecycle: 'ended', terminalReason: 'scheduled_end' };
  }

  // 6. Not yet started
  if (startsAt > now) {
    return { lifecycle: 'upcoming', terminalReason: null };
  }

  // 7. Live
  return { lifecycle: 'live', terminalReason: null };
}

// ── Anti-sniping (extended bidding) ──────────────────────────────────────────
// A committed bid landing inside the configured window pushes the close out by
// the configured step, bounded by max_extensions per lot. Platform defaults and
// the per-auction override columns live in config.ts:635-667 and the
// `auctions.anti_sniping_*` columns; the seller can opt out or retune per lot
// without a redeploy. The convention is the one the reference marketplaces run:
// the deadline is the server's, and a bid in the final window extends it rather
// than winning against a clock the bidder's own device controls.

export interface AntiSnipeInput {
  enabled: boolean | null;
  windowSeconds: number | null;
  extensionSeconds: number | null;
  maxExtensions: number | null;
  extensionCount: number | null;
  /** The row's current `ends_at`, exactly as the database holds it. */
  endsAt: string | Date;
  /** The same instant the lifecycle gate above was decided under. The window
   *  check and the liveness check must not come from different clocks: with a
   *  five-minute window, seconds of host-versus-database skew decide which bids
   *  extend the close. */
  now: Date;
}

export interface AntiSnipeDecision {
  applies: boolean;
  /** The new `ends_at` to write, or null when the close is not moved. */
  newEndsAt: string | null;
  /** What this bid actually bought the room, for the wire echo. A capped or
   *  out-of-window bid is null so a client can never mistake a plain bid for an
   *  extension. */
  extendedBySeconds: number | null;
  /** The counter to persist, so the cap bound is never recomputed from the wire. */
  extensionCount: number;
}

export function resolveAntiSnipeExtension(input: AntiSnipeInput): AntiSnipeDecision {
  const none: AntiSnipeDecision = {
    applies: false,
    newEndsAt: null,
    extendedBySeconds: null,
    extensionCount: Number(input.extensionCount ?? 0),
  };

  const windowSeconds = Number(input.windowSeconds ?? 0);
  const extensionSeconds = Number(input.extensionSeconds ?? 0);
  const maxExtensions = Number(input.maxExtensions ?? 0);
  const extensionCount = Number(input.extensionCount ?? 0);
  if (!input.enabled || windowSeconds <= 0 || extensionSeconds <= 0) return none;

  const endsAtMs = new Date(input.endsAt).getTime();
  if (!Number.isFinite(endsAtMs)) return none;

  const msRemaining = endsAtMs - input.now.getTime();

  // Strictly in-window. A bid that has already slipped past `ends_at` under the
  // database clock must not extend a close the database already considers past,
  // and a bid outside the window must not move it either.
  if (msRemaining <= 0 || msRemaining > windowSeconds * 1000) return none;
  if (extensionCount >= maxExtensions) return none;

  // The new deadline is arithmetic on the row's own stored instant plus the
  // configured step — never on a wall clock — so the value written stays the
  // database's own instant pushed forward.
  const newEndsAt = new Date(endsAtMs + extensionSeconds * 1000).toISOString();
  return {
    applies: true,
    newEndsAt,
    extendedBySeconds: extensionSeconds,
    extensionCount: extensionCount + 1,
  };
}

// The retraction window is not here on purpose: lib/auctionProxyBidding.ts:211
// already owns it (`evaluateBidRetractionWindow`, tested by
// __tests__/auctionBidRetraction.test.ts). What this module changes about it is
// the clock parameter — `now` is required there too, so the POST that enforces
// the window and GET /auctions/:id/bid-terms that predicts it answer from the
// same instant the row's `ends_at` is measured against.

