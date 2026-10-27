/**
 * orderCheckoutReadContract — regression coverage for the order-read
 * checkout contract:
 *
 *  1. GET /orders/:orderId serializes the checkout hold — checkoutExpiresAt
 *     (reservation TTL preferred over orders.checkout_expires_at, the same
 *     precedence the payment-intent paths apply) plus the reservation's
 *     identity and status, so a bound checkout can render the deadline and
 *     tell an active hold from a released one.
 *  2. The read path reconciles a lapsed-but-active hold through the same
 *     guarded cancel the mutations run (cancelOrderOnReservationExpiry —
 *     never a bare status UPDATE), so stale holds stop lingering until the
 *     next mutating call.
 *  3. Checkout idempotency-payload mismatches return the bound orderId so
 *     the client can cancel or resume the order holding the reservation
 *     instead of dead-ending on a bare 409.
 *  4. serializeCheckoutOrder surfaces checkoutExpiresAt so POST /orders
 *     replay/resume responses carry the same deadline field GET returns.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "..");
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), "utf8").replace(/\s+/g, " ");

const index = repoSrc("index.ts");

/** The GET /orders/:orderId handler body (up to the orders list route). */
const getOrderSection = index.slice(
  index.indexOf("app.get('/orders/:orderId',"),
  index.indexOf("app.get('/users/:userId/orders'"),
);
assert.ok(getOrderSection.length > 0, "GET /orders/:orderId section must be locatable");

/** POST /orders handler body (up to the checkout PATCH). */
const postOrdersSection = index.slice(
  index.indexOf("app.post('/orders',"),
  index.indexOf("app.patch('/orders/:orderId/checkout'"),
);
assert.ok(postOrdersSection.length > 0, "POST /orders section must be locatable");

/** GET /users/:userId/orders handler body (up to the buyer-protection route). */
const listOrdersSection = index.slice(
  index.indexOf("app.get('/users/:userId/orders'"),
  index.indexOf("app.get('/orders/:orderId/protection'"),
);
assert.ok(listOrdersSection.length > 0, "GET /users/:userId/orders section must be locatable");

// ── GET /orders/:orderId — checkout-hold serialization ─────────────────────

test("GET /orders/:orderId projects the checkout hold on the order row", () => {
  assert.ok(
    getOrderSection.includes("o.checkout_expires_at::text"),
    "the detail query must select orders.checkout_expires_at",
  );
  assert.ok(
    getOrderSection.includes("LEFT JOIN listing_checkout_reservations reservation")
      && getOrderSection.includes("reservation.order_id = o.id"),
    "the detail query must join the order's checkout reservation",
  );
  for (const column of [
    "reservation.id AS reservation_id",
    "reservation.status AS reservation_status",
    "reservation.expires_at::text AS reservation_expires_at",
  ]) {
    assert.ok(
      getOrderSection.includes(column),
      `the detail query must project ${column}`,
    );
  }
});

test("GET /orders/:orderId serializes the reservation contract", () => {
  assert.ok(
    getOrderSection.includes(
      "row.reservation_expires_at ?? row.checkout_expires_at",
    ),
    "checkoutExpiresAt must prefer the reservation TTL over the order column",
  );
  assert.ok(
    getOrderSection.includes("new Date(checkoutExpiresAt).toISOString()"),
    "the hold deadline must ship ISO-8601 — raw Postgres ::text parses " +
      "as NaN on Hermes",
  );
  assert.ok(
    getOrderSection.includes("reservationId: row.reservation_id"),
    "the payload must carry reservationId",
  );
  assert.ok(
    getOrderSection.includes("reservationStatus: row.reservation_status"),
    "the payload must carry reservationStatus",
  );
  assert.ok(
    getOrderSection.includes("reservationExpired: row.reservation_expired"),
    "the payload must carry the server's answer about the hold deadline — a " +
      "surface must not re-derive it from the device clock",
  );
});

// ── GET /orders/:orderId — read-time reconcile ─────────────────────────────

test("GET /orders/:orderId reconciles a lapsed hold through the shared guarded cancel", () => {
  assert.ok(
    getOrderSection.includes("cancelOrderOnReservationExpiry(client, orderId)"),
    "the read path must cancel through the shared in-flight guard — " +
      "a bare UPDATE orphans a late provider capture",
  );
  // The reconcile is gated on the order still being 'created' and the
  // effective hold (reservation TTL preferred) having lapsed or the
  // reservation already being non-active.
  assert.ok(
    getOrderSection.includes("row.status === 'created'"),
    "only a live 'created' order is reconciled",
  );
  assert.ok(
    getOrderSection.includes("AS reservation_expired"),
    "the detail query must project the database's own answer about the hold " +
      "(checkoutHoldLapsedSql) — the same clock the new-checkout reconcile and " +
      "the reservation sweep decide under",
  );
  assert.ok(
    getOrderSection.includes("&& row.reservation_expired"),
    "a lapsed hold or a non-active reservation binding a 'created' order is reconciled",
  );
  assert.ok(
    !getOrderSection.includes("Date.parse(checkoutExpiry) <= Date.now()"),
    "the read path must not decide the hold from this process's clock — that is " +
      "what let it and the SQL-side reclaim disagree about the same order",
  );
  // A provider-owned in-flight intent still shields the order.
  assert.ok(
    getOrderSection.includes("cancelOutcome === 'blocked_in_flight'"),
    "an in-flight payment must still shield the order on the read path",
  );
  // Drifted reservations bound to terminal orders are cancelled directly —
  // the same branch POST /orders' lazy reclaim runs.
  assert.ok(
    getOrderSection.includes("failure_reason = COALESCE(failure_reason, 'reservation_expired')"),
    "the drifted-reservation branch must cancel the reservation row",
  );
});

test("read-time reconcile keeps the mutation side-effect contract", () => {
  // Timeline evidence, deduped per order — the same event the sweep and the
  // payment-intent path write.
  assert.ok(
    getOrderSection.includes("'reservation.expired'")
      && getOrderSection.includes("`reservation.expired:${orderId}`"),
    "a reconciled hold must write the deduped reservation.expired event",
  );
  // In-thread commerce card — idempotent per (orderId, stateType).
  assert.ok(
    getOrderSection.includes("stateType: 'order_cancelled'"),
    "a reconciled order must emit the order_cancelled commerce card",
  );
  // Saved-search reactivation scan post-commit.
  assert.ok(
    getOrderSection.includes("evaluateSavedSearchAlertsForListing"),
    "a reactivated listing must re-run the saved-search alert scan",
  );
  // The serialized payload is refreshed after the reconcile so the
  // response reflects the cancel, not the pre-transaction snapshot.
  assert.ok(
    getOrderSection.includes("row.status = refreshedRow.status")
      && getOrderSection.includes("row.reservation_status = refreshedRow.reservation_status")
      && getOrderSection.includes("row.reservation_expired = refreshedRow.reservation_expired"),
    "the response must re-read the fields the reconcile can move",
  );
});

// ── Idempotency-mismatch order reference ────────────────────────────────────

test("POST /orders payload mismatch returns the bound orderId", () => {
  const mismatchIdx = postOrdersSection.indexOf("code: 'IDEMPOTENCY_PAYLOAD_MISMATCH'");
  assert.ok(mismatchIdx > -1, "POST /orders must emit IDEMPOTENCY_PAYLOAD_MISMATCH");
  const window = postOrdersSection.slice(mismatchIdx, mismatchIdx + 400);
  assert.ok(
    window.includes("orderId: replay.rows[0].id"),
    "the checkout mismatch 409 must hand back the order holding the reservation",
  );
});

test("payment-intent payload mismatch returns the bound orderId", () => {
  const mismatchIdx = index.indexOf(
    "error: 'Idempotency key was already used with a different payment payload'",
  );
  assert.ok(mismatchIdx > -1, "POST /payments/intents must emit the payment mismatch");
  const window = index.slice(mismatchIdx, mismatchIdx + 500);
  assert.ok(
    window.includes("orderId: existing.rows[0].order_id"),
    "the payment mismatch 409 must hand back the intent's bound order",
  );
});

test("POST /orders measures the hold it writes by the clock that enforces it", () => {
  assert.ok(
    !postOrdersSection.includes("new Date(Date.now() +"),
    "the checkout hold's deadline must not be stamped from the Node process clock",
  );
  assert.ok(
    postOrdersSection.includes("readDatabaseNow(client)"),
    "the hold's deadline must come from the database clock, inside the transaction that writes it",
  );
  assert.ok(
    postOrdersSection.includes("config.checkoutReservationTtlSeconds"),
    "the hold's TTL must be the configured policy value, not a literal inside the handler",
  );
  const writeIdx = postOrdersSection.indexOf("INSERT INTO listing_checkout_reservations");
  assert.ok(writeIdx > -1, "POST /orders must take the listing reservation");
  const writeWindow = postOrdersSection.slice(writeIdx, writeIdx + 700);
  assert.ok(
    writeWindow.includes(
      "RETURNING (expires_at IS NOT NULL AND expires_at <= NOW())::boolean AS expired",
    ),
    "the reservation write must read back the database's own answer about the hold it just wrote",
  );
  assert.ok(
    postOrdersSection.includes("expired: reservationExpired"),
    "the create-order payload must carry that answer so the checkout surface does not decide from the handset clock",
  );
});

// ── Checkout order serializer ───────────────────────────────────────────────

test("serializeCheckoutOrder surfaces the checkout hold deadline", () => {
  const serializer = index.slice(
    index.indexOf("function serializeCheckoutOrder"),
    index.indexOf("app.post('/orders'"),
  );
  assert.ok(serializer.length > 0, "serializeCheckoutOrder must be locatable");
  assert.ok(
    serializer.includes("checkoutExpiresAt:")
      && serializer.includes("new Date(row.checkout_expires_at).toISOString()"),
    "the checkout serializer must emit checkoutExpiresAt as ISO-8601",
  );
  assert.ok(
    index.includes("checkout_expires_at::text"),
    "CHECKOUT_ORDER_COLUMNS must select checkout_expires_at so the " +
      "replay, resume and INSERT...RETURNING paths all carry the field",
  );
});

// ── GET /users/:userId/orders — list-level checkout hold ────────────────────
// The orders list previously dropped the reservation projection entirely, so
// a "pay by" countdown was impossible without a per-row detail fetch. The
// list must carry the same contract fields the detail endpoint ships.

test("GET /users/:userId/orders projects the checkout hold on list rows", () => {
  assert.ok(
    listOrdersSection.includes("o.checkout_expires_at::text"),
    "the list query must select orders.checkout_expires_at",
  );
  assert.ok(
    listOrdersSection.includes("LEFT JOIN listing_checkout_reservations reservation")
      && listOrdersSection.includes("reservation.order_id = o.id"),
    "the list query must join the order's checkout reservation",
  );
  for (const column of [
    "reservation.id AS reservation_id",
    "reservation.status AS reservation_status",
    "reservation.expires_at::text AS reservation_expires_at",
  ]) {
    assert.ok(
      listOrdersSection.includes(column),
      `the list query must project ${column}`,
    );
  }
});

test("GET /users/:userId/orders serializes the reservation contract", () => {
  assert.ok(
    listOrdersSection.includes("row.reservation_expires_at ?? row.checkout_expires_at"),
    "list checkoutExpiresAt must prefer the reservation TTL like the detail read",
  );
  assert.ok(
    listOrdersSection.includes("new Date(listCheckoutExpiry).toISOString()"),
    "the list hold deadline must ship ISO-8601 — raw Postgres ::text parses " +
      "as NaN on Hermes",
  );
  assert.ok(
    listOrdersSection.includes("checkoutExpiresAt,"),
    "list rows must emit checkoutExpiresAt",
  );
  assert.ok(
    listOrdersSection.includes("reservationId: row.reservation_id"),
    "list rows must emit reservationId",
  );
  assert.ok(
    listOrdersSection.includes("reservationStatus: row.reservation_status"),
    "list rows must emit reservationStatus",
  );
});

// ── Reservation status vocabulary ───────────────────────────────────────────
test("serialized reservationStatus matches the table's status vocabulary", () => {
  const migration067 = repoSrc("db/migrations/067_backend_workflow_closure.sql");
  for (const status of ["active", "converted", "expired", "cancelled"]) {
    assert.ok(
      migration067.includes(`'${status}'`),
      `listing_checkout_reservations.status must allow '${status}'`,
    );
  }
});

// ── GET /orders/:orderId — escrow money facts ────────────────────────────────
//
// The buyer's order detail is the other surface that answers "what is happening
// to my money". Before this contract the read stated the scheduled release and
// the release itself but no judgement, so EscrowBanner and InspectionBanner each
// compared the stated instant against the phone's clock and picked a sentence
// from the order status — one device was told "auto-releases in 2 days", another
// was shown nothing, and neither answer was the answer the release sweep acts on.
// The read now projects the shared definition (src/lib/escrowRelease.ts) with the
// row, which is the same definition the seller's balances read and the sweep use.

test("GET /orders/:orderId projects the escrow state with the order row", () => {
  assert.ok(
    getOrderSection.includes("${escrowReleaseStateSql({ orderAlias: 'o' })} AS escrow_state"),
    "the detail query must project the shared escrow judgement, not a local reading of it",
  );
  assert.ok(
    getOrderSection.includes(
      "${escrowReleaseWindowClosedSql({ orderAlias: 'o' })} AS release_window_closed",
    ),
    "the detail query must project the release sweep's own window test on its own clock",
  );
  assert.ok(
    getOrderSection.includes("escrow_state: string;") && getOrderSection.includes("release_window_closed: boolean;"),
    "the row type must declare both projections so the response cannot invent them",
  );
  assert.equal(
    (getOrderSection.match(/escrow_release_scheduled_at <= NOW\(\)/g) ?? []).length,
    0,
    "the detail read may not write the window predicate out again — lib/escrowRelease.ts is the definition",
  );
});

test("GET /orders/:orderId surfaces both facts on moneyProjection, unchanged", () => {
  assert.ok(
    getOrderSection.includes("escrowState: row.escrow_state"),
    "the stated rung reaches the client as the stated rung",
  );
  assert.ok(
    getOrderSection.includes("releaseWindowClosed: row.release_window_closed === true"),
    "a server boolean decides, and absence stays absence",
  );
  // The instant fields stay exactly as they were: the new fields add a judgement,
  // they do not replace the deadlines older clients read.
  assert.ok(
    getOrderSection.includes("estimatedReleaseAt: row.escrow_release_scheduled_at")
      && getOrderSection.includes("releasedAt: row.escrow_released_at"),
    "estimatedReleaseAt and releasedAt remain on the contract",
  );

  // The vocabulary the read can emit is the vocabulary the lib generates, and
  // nothing else: no surface may invent a sixth reason.
  const lib = repoSrc("lib/escrowRelease.ts");
  for (const rung of [
    "THEN 'awaiting_delivery'",
    "THEN 'delivery_exception'",
    "THEN 'unknown'",
    "THEN 'release_not_scheduled'",
    "THEN 'protection_window'",
    "ELSE 'release_due'",
  ]) {
    assert.ok(
      lib.includes(rung),
      `the shared judgement must define ${rung} for this read to state it`,
    );
  }
});
