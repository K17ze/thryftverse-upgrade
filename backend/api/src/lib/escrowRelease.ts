/**
 * One definition of "what is this order's escrow doing right now".
 *
 * `orders.escrow_release_scheduled_at` and `orders.escrow_released_at` live in PostgreSQL, and the
 * process that actually moves the money decides them in SQL. The release sweep (index.ts:14374-14384)
 * selects
 *
 *   WHERE escrow_release_scheduled_at IS NOT NULL
 *     AND escrow_released_at IS NULL
 *     AND escrow_release_scheduled_at <= NOW()
 *     AND status = 'delivered'
 *   ORDER BY escrow_release_scheduled_at ASC LIMIT $1 FOR UPDATE SKIP LOCKED
 *
 * and pays the seller by writing the ledger credit (`ledger_entries.line_type = 'seller_payable_release'`,
 * `direction = 'credit'`). A buyer confirming receipt releases early (index.ts:14499); a non-terminal
 * verification record holds the release regardless of the schedule (index.ts:6409-6413); a returned
 * parcel leaves the money to the refund/return-case flow, because "the sweep only pays out on
 * status='delivered'" (migration 313, `src/db/migrations/313_order_carrier_failure_statuses.sql:12-14`).
 *
 * Two surfaces answer a user about that window, and until now each judged it on its own:
 *
 *   - the seller's earnings list (GET /users/:userId/wallet/balances) -- "why is this sale's money not
 *     mine to withdraw yet";
 *   - the buyer's order detail (GET /orders/:orderId) -- `EscrowBanner` for a paid/shipped order and
 *     `InspectionBanner` for a delivered one, both of which decided whether the window was still open
 *     by comparing the stated instant against the phone's clock.
 *
 * Both now project this fragment, so the read that explains the money and the worker that moves it
 * agree by construction rather than by coincidence. The window half of the fragment is the collapsed
 * one-line form of the sweep's own predicate, on the same clock, inside the same statement.
 *
 * Why the judgement belongs inside the statement: PostgreSQL resolves `now()` / `CURRENT_TIMESTAMP` to
 * `transaction_timestamp()` -- the start time of the current transaction -- so every `NOW()` in one
 * statement is the instant that statement's row locks and liveness predicates see (verified against the
 * current documentation rather than memory: https://www.postgresql.org/docs/current/functions-datetime.html,
 * "read the value ... as `transaction_timestamp()` ... the start time of the current transaction").
 * A judgement about "now" written next to the row in JavaScript is a second judgement against a second
 * clock, and it is the weaker one: only the sweep's answer moves money. This is the same discipline
 * `lib/auctionClock.ts` applies to auction deadlines.
 *
 * The vocabulary mirrors the states `orders_status_check` actually admits -- `created, paid, shipped,
 * delivered, completed, cancelled, refunded, refunding, delivery_failed, returned` (that same migration,
 * lines 20-33). A row this read cannot explain yields `unknown` rather than an invented reason, and an
 * unrecognised value reaching a client stays unrecognised: nothing here defaults a hold away.
 *
 * Reference shape (read, not inferred): Depop states its holds on the money objects themselves --
 * `getIsOnHold()` and `getOnHoldReason()` on payout and sale rows, mapped in `com/depop/dz5.java:30-64`
 * (payout first, then sale; a reason produced only when the flag is true; the reason matched against the
 * `z1l` enum's wire values and falling back to `z1l.UNKNOWN` when none matches) -- and formats server
 * dates without arithmetic against the device clock (`com/depop/dz5.java:75-97`). The difference kept
 * deliberately: `dz5.java:38` defaults an unstated flag to `false`, while this API keeps absence absent
 * at the response layer and lets the client fail closed on a generic line.
 */

/** The alias-qualified form of the release sweep's own window test. */
export function escrowReleaseWindowClosedSql(options: { orderAlias?: string } = {}): string {
  const orderAlias = options.orderAlias ?? 'orders';
  return (
    `(${orderAlias}.escrow_release_scheduled_at IS NOT NULL ` +
    `AND ${orderAlias}.escrow_release_scheduled_at <= NOW())::boolean`
  );
}

/**
 * Why this order's escrow has not paid the seller yet, as one closed set of rungs.
 *
 * The order of the rungs is the claim: a delivered order inside its window is `protection_window`,
 * a delivered order past it is `release_due`, and an order this read cannot place is `unknown`.
 * Call sites alias the result (`AS escrow_state`, `AS hold_reason`) and pass the value through
 * unchanged; only the display layer fails an unrecognised value closed.
 */
export function escrowReleaseStateSql(options: { orderAlias?: string } = {}): string {
  const alias = options.orderAlias ?? 'orders';
  return [
    'CASE',
    `  WHEN ${alias}.status IN ('paid', 'shipped') THEN 'awaiting_delivery'`,
    `  WHEN ${alias}.status = 'delivery_failed' THEN 'delivery_exception'`,
    `  WHEN ${alias}.delivered_at IS NULL THEN 'unknown'`,
    `  WHEN ${alias}.escrow_release_scheduled_at IS NULL THEN 'release_not_scheduled'`,
    `  WHEN ${alias}.escrow_release_scheduled_at > NOW() THEN 'protection_window'`,
    `  ELSE 'release_due'`,
    'END',
  ].join('\n');
}
