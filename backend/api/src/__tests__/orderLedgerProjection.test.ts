/**
 * orderLedgerProjection — regression coverage for the order money-movement
 * projection (GET /orders/:orderId/ledger), the surface the order-detail
 * "Money movement" section reads:
 *
 *  1. The route is participant-gated before any ledger row is read — a
 *     missing order answers 404 and a non-party 403, and neither path
 *     queries ledger_entries (the gate reads orders' two party columns
 *     only).
 *  2. Absent ledger tables answer `items: []` — an honest empty projection,
 *     never a fabricated zero the client could render as a settled total.
 *  3. The projection admits the order's refund legs. Refunds post with
 *     source_type 'refund' keyed by the order (buyer_refund plus the fee and
 *     seller-payable reversals — postCommerceOrderRefundLedgerReversal); a
 *     filter over only order_payment/order_delivery would leave the surface
 *     structurally unable to answer "where is my refund", the exact question
 *     the section exists for.
 *  4. The projection serializes direction, the major-unit amount and both
 *     account sides — the fields a money-movement row reads.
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

/** The GET /orders/:orderId/ledger handler body (up to the order detail route). */
const ledgerSection = index.slice(
  index.indexOf("app.get('/orders/:orderId/ledger'"),
  index.indexOf("app.get('/orders/:orderId',"),
);
assert.ok(ledgerSection.length > 0, "GET /orders/:orderId/ledger section must be locatable");

/** postCommerceOrderRefundLedgerReversal — the writer of the order's refund legs. */
const refundReversalSection = index.slice(
  index.indexOf("async function postCommerceOrderRefundLedgerReversal"),
  index.indexOf("async function hasCommerceOrderSellerEscrowReleased"),
);
assert.ok(
  refundReversalSection.length > 0,
  "postCommerceOrderRefundLedgerReversal section must be locatable",
);

// ── Participant gate ─────────────────────────────────────────────────────────

test("GET /orders/:orderId/ledger is participant-gated before any ledger row is read", () => {
  // The gate reads the order's two party columns — never ledger_entries —
  // and answers before the projection query runs.
  assert.ok(
    ledgerSection.includes("SELECT buyer_id, seller_id FROM orders WHERE id = $1"),
    "the gate must resolve the order's parties from the orders table",
  );
  const notFound = ledgerSection.indexOf("Order not found");
  const forbidden = ledgerSection.indexOf("Forbidden: order ledger access denied");
  const ledgerQuery = ledgerSection.indexOf("FROM ledger_entries");
  assert.ok(notFound > -1 && forbidden > -1 && ledgerQuery > -1, "gate and query must all be present");
  assert.ok(
    notFound < ledgerQuery && forbidden < ledgerQuery,
    "the 404 and 403 verdicts must precede the ledger query — a non-party never reaches ledger_entries",
  );
  assert.ok(
    ledgerSection.includes("actor?.role === 'admin'")
      && ledgerSection.includes("orderParties.rows[0].buyer_id")
      && ledgerSection.includes("orderParties.rows[0].seller_id"),
    "the gate admits admin, buyer and seller only",
  );
});

// ── Honest empty projection ──────────────────────────────────────────────────

test("absent ledger tables answer an honest empty projection, never a fabricated zero", () => {
  assert.ok(
    ledgerSection.includes("if (!(await ledgerTablesAvailable(db)))"),
    "the projection must check ledger-table availability first",
  );
  assert.ok(
    ledgerSection.includes("return { ok: true, items: [], }"),
    "the unavailable-tables verdict is `items: []` — the client reads it as 'nothing recorded', never as £0.00",
  );
});

// ── Refund legs are in the projection ────────────────────────────────────────

test("the projection admits the order's refund legs, keyed by the order", () => {
  assert.ok(
    ledgerSection.includes("WHERE le.source_type IN ('order_payment', 'order_delivery', 'refund') AND le.source_id = $1"),
    "the WHERE must admit refund legs — a payment/release-only filter cannot answer 'where is my refund'",
  );
  // The refund writer keys its legs by the order, so the admission above is
  // meaningful: those rows exist and are reachable through source_id.
  assert.ok(
    refundReversalSection.includes("sourceType: 'refund'")
      && refundReversalSection.includes("sourceId: orderId"),
    "postCommerceOrderRefundLedgerReversal must post refund legs keyed by the order id",
  );
  for (const lineType of [
    "lineType: 'buyer_refund'",
    "lineType: 'platform_commission_reversal'",
    "lineType: 'postage_fee_reversal'",
    "lineType: 'seller_payable_recovery'",
  ]) {
    assert.ok(
      refundReversalSection.includes(lineType),
      `the refund reversal must post its ${lineType} legs`,
    );
  }
});

// ── Serialized contract ──────────────────────────────────────────────────────

test("the projection serializes the fields a money-movement row reads", () => {
  assert.ok(ledgerSection.includes("direction: row.direction"), "direction must be serialized");
  assert.ok(
    ledgerSection.includes("amountGbp: Number(row.amount_gbp)"),
    "the amount must be serialized in major units (numeric, not the NUMERIC string)",
  );
  assert.ok(ledgerSection.includes("lineType: row.line_type"), "lineType must be serialized");
  assert.ok(ledgerSection.includes("createdAt: row.created_at"), "createdAt must be serialized");
  assert.ok(
    ledgerSection.includes("ownerType: row.owner_type")
      && ledgerSection.includes("ownerId: row.owner_id")
      && ledgerSection.includes("code: row.account_code"),
    "the entry side's account must be serialized",
  );
  assert.ok(
    ledgerSection.includes("counterparty_account_code")
      && ledgerSection.includes("counterparty_owner_id"),
    "the counterparty side must be serialized",
  );
});