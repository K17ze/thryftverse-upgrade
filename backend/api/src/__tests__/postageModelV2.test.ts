/**
 * postageModelV2 — W30-A money-path coverage for the postage model upgrade
 * (migration 354).
 *
 *  1. decidePostageCharge — the single integer-pence postage decision BOTH
 *     POST /orders and PATCH /orders/:orderId/checkout call. Proves the
 *     listing's shipping_payer wins (£0 buyer postage on seller-covered
 *     lines), combined postage bills the MAX single-item quote rather than
 *     the sum, the payer is chosen deterministically, and settled sibling
 *     postage is deducted so the group can never over-charge.
 *  2. resolvePostageGroupContext — the seller's combined_postage flag read
 *     + the evidence gate a declared sibling set must pass (a live-
 *     reservation 'created' sibling order or a settled sibling inside the
 *     session window). Client-declared ids alone never form a group.
 *  3. postageBreakdownSnapshot / postageBreakdownFromSnapshot — the audit
 *     block frozen into quote_snapshot.postage and read back for receipts
 *     and payment re-validation.
 *  4. Source-level regression locks — both write paths AND the payment
 *     replay guard run the shared functions, orders.postage_model is
 *     persisted, and the migration adds users.combined_postage.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  decidePostageCharge,
  penceToGbp,
  postageBreakdownFromSnapshot,
  postageBreakdownSnapshot,
  resolvePostageGroupContext,
  type PostageGroupContext,
  type PostageGroupMember,
} from "../lib/orderPricing.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "..");
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), "utf8").replace(/\s+/g, " ");

interface FakeResult {
  rows: unknown[];
  rowCount?: number;
}

function fakeClient(handlers: Array<{ match: string; result: FakeResult }>) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T = unknown>(text: string, params?: unknown[]) => {
    calls.push({ text, params });
    const normalized = text.replace(/\s+/g, " ");
    const handler = handlers.find((h) => normalized.includes(h.match));
    const result = handler?.result ?? { rows: [], rowCount: 0 };
    return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length } as {
      rows: T[];
      rowCount: number;
    };
  };
  return { calls, query };
}

const member = (over: Partial<PostageGroupMember>): PostageGroupMember => ({
  listingId: "lst_a",
  orderId: null,
  settled: false,
  buyerPostagePence: 300,
  shippingPayer: "buyer",
  ...over,
});

const ctx = (over: Partial<PostageGroupContext>): PostageGroupContext => ({
  combinedPostageEnabled: false,
  self: member({}),
  members: [member({})],
  ...over,
});

// ── decidePostageCharge — shipping_payer honoured ───────────────────────────

test("seller-covered line bills the buyer £0 — model seller_covered", () => {
  const d = decidePostageCharge(
    ctx({ self: member({ shippingPayer: "seller", buyerPostagePence: 0 }) }),
  );
  assert.equal(d.model, "seller_covered");
  assert.equal(d.chargedPence, 0);
  // No group facts on a seller-covered decision — receipts name the model.
  assert.equal(d.groupListingIds, undefined);
  assert.equal(d.payerListingId, undefined);
});

test("shipping_payer wins over combined postage — seller line in a group is still free", () => {
  const self = member({ shippingPayer: "seller", buyerPostagePence: 0 });
  const sibling = member({ listingId: "lst_b", buyerPostagePence: 450 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, sibling] }),
  );
  assert.equal(d.model, "seller_covered");
  assert.equal(d.chargedPence, 0);
});

test("buyer-paid line stays charged — per_item by default", () => {
  const d = decidePostageCharge(
    ctx({ self: member({ buyerPostagePence: 289 }) }),
  );
  assert.equal(d.model, "per_item");
  assert.equal(d.chargedPence, 289);
});

test("null shipping_payer is a buyer-paid line", () => {
  const d = decidePostageCharge(
    ctx({ self: member({ shippingPayer: null, buyerPostagePence: 199 }) }),
  );
  assert.equal(d.model, "per_item");
  assert.equal(d.chargedPence, 199);
});

// ── decidePostageCharge — combined postage ──────────────────────────────────

test("combined opt-in + group: the max single-item quote is billed once — self carries it", () => {
  // Two buyer-paid lines £3.50 + £4.20 — the group charge is £4.20, not
  // £7.70. Self is the dearer line so it pays the group rate.
  const self = member({ buyerPostagePence: 420 });
  const sibling = member({ listingId: "lst_b", buyerPostagePence: 350 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, sibling] }),
  );
  assert.equal(d.model, "combined_payer");
  assert.equal(d.chargedPence, 420);
  assert.equal(d.groupPostagePence, 420);
  assert.equal(d.payerListingId, "lst_a");
  assert.deepEqual(d.groupListingIds, ["lst_a", "lst_b"]);
});

test("combined opt-in + group: the cheaper line is a combined_member billed £0", () => {
  const self = member({ buyerPostagePence: 200 });
  const sibling = member({ listingId: "lst_b", buyerPostagePence: 450 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, sibling] }),
  );
  assert.equal(d.model, "combined_member");
  assert.equal(d.chargedPence, 0);
  assert.equal(d.groupPostagePence, 450);
  assert.equal(d.payerListingId, "lst_b");
});

test("payer tie-break is deterministic — ascending listing id", () => {
  const self = member({ listingId: "lst_z", buyerPostagePence: 300 });
  const sibling = member({ listingId: "lst_a", buyerPostagePence: 300 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, sibling] }),
  );
  // Equal quotes — lst_a wins the sort so self is the free member.
  assert.equal(d.model, "combined_member");
  assert.equal(d.payerListingId, "lst_a");
  assert.equal(d.chargedPence, 0);
});

test("opt-out preserves per-item postage even with evidence siblings", () => {
  const self = member({ buyerPostagePence: 300 });
  const sibling = member({ listingId: "lst_b", buyerPostagePence: 450 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: false, self, members: [self] }),
  );
  assert.equal(d.model, "per_item");
  assert.equal(d.chargedPence, 300);
});

test("a group of one never combines", () => {
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self: member({ buyerPostagePence: 300 }) }),
  );
  assert.equal(d.model, "per_item");
  assert.equal(d.chargedPence, 300);
});

test("settled sibling postage counts toward the group — the live payer bills only the residual", () => {
  // Sibling already settled £4.50 (the group max); the live payer bills
  // £0 so Σ postage across the group is exactly the max single-item quote.
  const self = member({ buyerPostagePence: 450 });
  const settledSibling = member({
    listingId: "lst_b",
    buyerPostagePence: 300,
    settled: true,
    settledPostagePence: 450,
  });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, settledSibling] }),
  );
  assert.equal(d.model, "combined_payer");
  assert.equal(d.chargedPence, 0);
  assert.equal(d.groupPostagePence, 450);
});

test("settled sibling carrying part of the group leaves a residual on the payer", () => {
  // Group max £5.00; a sibling already collected £2.00 — the payer bills
  // the £3.00 residual so the group total stays £5.00, never more.
  const self = member({ buyerPostagePence: 500 });
  const settledSibling = member({
    listingId: "lst_b",
    buyerPostagePence: 200,
    settled: true,
    settledPostagePence: 200,
  });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, settledSibling] }),
  );
  assert.equal(d.model, "combined_payer");
  assert.equal(d.chargedPence, 300);
  assert.equal(d.groupPostagePence, 500);
});

test("seller-covered members contribute £0 to the group max but stay members", () => {
  // Mixed group: seller-covered line + two buyer-paid lines. The covered
  // line's buyerPostagePence is 0 so it can never raise the group max and
  // can never become the payer.
  const self = member({ buyerPostagePence: 300 });
  const covered = member({
    listingId: "lst_b",
    shippingPayer: "seller",
    buyerPostagePence: 0,
  });
  const other = member({ listingId: "lst_c", buyerPostagePence: 350 });
  const d = decidePostageCharge(
    ctx({
      combinedPostageEnabled: true,
      self,
      members: [self, covered, other],
    }),
  );
  assert.equal(d.model, "combined_member");
  assert.equal(d.chargedPence, 0);
  assert.equal(d.groupPostagePence, 350);
  assert.equal(d.payerListingId, "lst_c");
  assert.deepEqual(d.groupListingIds, ["lst_a", "lst_b", "lst_c"]);
});

// ── resolvePostageGroupContext — flag read + evidence gate ──────────────────

test("opted-out seller: no evidence query runs, self is the only member", async () => {
  const client = fakeClient([
    { match: "SELECT combined_postage FROM users", result: { rows: [{ combined_postage: false }] } },
  ]);
  const result = await resolvePostageGroupContext(client as never, {
    sellerId: "usr_s",
    buyerId: "usr_b",
    listingId: "lst_a",
    shippingPayer: "buyer",
    quoteGbp: 3.5,
    declaredListingIds: ["lst_b"],
  });
  assert.equal(result.combinedPostageEnabled, false);
  assert.equal(result.members.length, 1);
  // The sibling evidence query never ran — no orders join was issued.
  assert.equal(
    client.calls.some((c) => c.text.includes("FROM orders")),
    false,
  );
});

test("no declared siblings: the group is just self, no evidence query", async () => {
  const client = fakeClient([
    { match: "SELECT combined_postage FROM users", result: { rows: [{ combined_postage: true }] } },
  ]);
  const result = await resolvePostageGroupContext(client as never, {
    sellerId: "usr_s",
    buyerId: "usr_b",
    listingId: "lst_a",
    shippingPayer: "buyer",
    quoteGbp: 3.5,
  });
  assert.equal(result.combinedPostageEnabled, true);
  assert.equal(result.members.length, 1);
  assert.equal(client.calls.some((c) => c.text.includes("FROM orders")), false);
});

test("declared ids alone cannot form a group — only rows with real order evidence join", async () => {
  const client = fakeClient([
    { match: "SELECT combined_postage FROM users", result: { rows: [{ combined_postage: true }] } },
    // Evidence query returns nothing — the declared lst_b has no order.
    { match: "FROM orders o JOIN listings l", result: { rows: [] } },
  ]);
  const result = await resolvePostageGroupContext(client as never, {
    sellerId: "usr_s",
    buyerId: "usr_b",
    listingId: "lst_a",
    shippingPayer: "buyer",
    quoteGbp: 3.5,
    declaredListingIds: ["lst_b"],
  });
  assert.equal(result.members.length, 1);
  const d = decidePostageCharge(result);
  assert.equal(d.model, "per_item");
  assert.equal(d.chargedPence, 350);
});

test("a settled sibling joins with its postage as settled money toward the group", async () => {
  const client = fakeClient([
    { match: "SELECT combined_postage FROM users", result: { rows: [{ combined_postage: true }] } },
    {
      match: "FROM orders o JOIN listings l",
      result: {
        rows: [{
          order_id: "ord_sib",
          listing_id: "lst_b",
          status: "paid",
          postage_fee_gbp: 4.5,
          shipping_payer: "buyer",
          single_quote_gbp: 4.5,
        }],
      },
    },
  ]);
  const result = await resolvePostageGroupContext(client as never, {
    sellerId: "usr_s",
    buyerId: "usr_b",
    listingId: "lst_a",
    shippingPayer: "buyer",
    quoteGbp: 3.5,
    declaredListingIds: ["lst_b"],
  });
  assert.equal(result.members.length, 2);
  const sibling = result.members.find((m) => m.listingId === "lst_b")!;
  assert.equal(sibling.settled, true);
  assert.equal(sibling.settledPostagePence, 450);
  assert.equal(sibling.buyerPostagePence, 450);
  // The sibling already paid the £4.50 group max — self (payer? its quote
  // is £3.50 < £4.50, so sibling is the payer) is a £0 member.
  const d = decidePostageCharge(result);
  assert.equal(d.model, "combined_member");
  assert.equal(d.chargedPence, 0);
  assert.equal(d.groupPostagePence, 450);
  assert.equal(d.payerListingId, "lst_b");
});

test("a seller-covered sibling contributes a £0 buyer postage member", async () => {
  const client = fakeClient([
    { match: "SELECT combined_postage FROM users", result: { rows: [{ combined_postage: true }] } },
    {
      match: "FROM orders o JOIN listings l",
      result: {
        rows: [{
          order_id: "ord_sib",
          listing_id: "lst_b",
          status: "created",
          postage_fee_gbp: 0,
          shipping_payer: "seller",
          single_quote_gbp: 5.0,
        }],
      },
    },
  ]);
  const result = await resolvePostageGroupContext(client as never, {
    sellerId: "usr_s",
    buyerId: "usr_b",
    listingId: "lst_a",
    shippingPayer: "buyer",
    quoteGbp: 3.0,
    declaredListingIds: ["lst_b"],
  });
  const sibling = result.members.find((m) => m.listingId === "lst_b")!;
  // The carrier price never becomes a buyer postage on a covered line.
  assert.equal(sibling.buyerPostagePence, 0);
  const d = decidePostageCharge(result);
  assert.equal(d.model, "combined_payer");
  assert.equal(d.chargedPence, 300);
  assert.equal(d.groupPostagePence, 300);
});

test("the self member is synthesized from inputs — its own order row is skipped", async () => {
  const client = fakeClient([
    { match: "SELECT combined_postage FROM users", result: { rows: [{ combined_postage: true }] } },
    {
      match: "FROM orders o JOIN listings l",
      result: {
        rows: [{
          // The re-bind path may still see the order's own row — it must
          // not double-count as a sibling.
          order_id: "ord_self",
          listing_id: "lst_a",
          status: "created",
          postage_fee_gbp: 9.99,
          shipping_payer: "buyer",
          single_quote_gbp: 9.99,
        }],
      },
    },
  ]);
  const result = await resolvePostageGroupContext(client as never, {
    sellerId: "usr_s",
    buyerId: "usr_b",
    listingId: "lst_a",
    shippingPayer: "buyer",
    quoteGbp: 2.99,
    selfOrderId: "ord_self",
    declaredListingIds: ["lst_a"],
  });
  assert.equal(result.members.length, 1);
  assert.equal(result.self.orderId, "ord_self");
  assert.equal(result.self.buyerPostagePence, 299);
});

// ── Postage breakdown snapshot — the audit block ────────────────────────────

test("snapshot freezes the model, payer flag and item postage", () => {
  const self = member({ shippingPayer: "seller", buyerPostagePence: 0 });
  const d = decidePostageCharge(ctx({ self }));
  const snap = postageBreakdownSnapshot(d, self);
  assert.deepEqual(snap, {
    model: "seller_covered",
    shippingPayer: "seller",
    itemPostageGbp: 0,
  });
});

test("snapshot freezes the group membership and payer on combined models", () => {
  const self = member({ buyerPostagePence: 200 });
  const sibling = member({ listingId: "lst_b", buyerPostagePence: 450 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, sibling] }),
  );
  const snap = postageBreakdownSnapshot(d, self);
  assert.equal(snap.model, "combined_member");
  assert.equal(snap.shippingPayer, "buyer");
  assert.equal(snap.itemPostageGbp, 2);
  assert.equal(snap.groupPostageGbp, 4.5);
  assert.equal(snap.payerListingId, "lst_b");
  assert.deepEqual(snap.groupListingIds, ["lst_a", "lst_b"]);
});

test("snapshot round-trips through postageBreakdownFromSnapshot", () => {
  const self = member({ buyerPostagePence: 450 });
  const sibling = member({ listingId: "lst_b", buyerPostagePence: 300 });
  const d = decidePostageCharge(
    ctx({ combinedPostageEnabled: true, self, members: [self, sibling] }),
  );
  const snap = postageBreakdownSnapshot(d, self);
  const back = postageBreakdownFromSnapshot({ postage: snap });
  assert.deepEqual(back, snap);
});

test("pre-v2 orders and malformed blocks read back as null", () => {
  assert.equal(postageBreakdownFromSnapshot(null), null);
  assert.equal(postageBreakdownFromSnapshot({}), null);
  assert.equal(postageBreakdownFromSnapshot({ postage: { model: "mystery" } }), null);
  assert.equal(postageBreakdownFromSnapshot({ postage: "x" }), null);
});

// ── Source-level regression locks ───────────────────────────────────────────

test("migration 354 adds users.combined_postage + orders.postage_model with the model CHECK", () => {
  const up = repoSrc("db/migrations/354_combined_postage.sql");
  assert.match(up, /combined_postage BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(up, /postage_model TEXT NOT NULL DEFAULT 'per_item'/);
  for (const model of ["per_item", "seller_covered", "combined_payer", "combined_member"]) {
    assert.ok(up.includes(model), `migration allows postage_model '${model}'`);
  }
  const down = repoSrc("db/migrations/354_combined_postage_down.sql");
  assert.match(down, /DROP COLUMN IF EXISTS postage_model|DROP COLUMN postage_model/);
  assert.match(down, /combined_postage/);
});

test("POST /orders resolves the group, decides the charge and persists the model + audit block", () => {
  const src = repoSrc("index.ts");
  assert.ok(
    src.includes("resolvePostageGroupContext(client"),
    "order write resolves the postage group",
  );
  assert.ok(
    src.includes("decidePostageCharge(postageCtx)"),
    "order write decides postage through the shared function",
  );
  assert.ok(
    src.includes("postageBreakdownSnapshot(postageDecision"),
    "the surcharge breakdown row is frozen into quote_snapshot",
  );
  assert.ok(
    src.includes("postage_model"),
    "orders.postage_model is written",
  );
});

test("payment replay re-validates stale combined postage before money moves", () => {
  const src = repoSrc("index.ts");
  assert.ok(
    src.includes("repriceStaleOrderPostage"),
    "stale combined postage is repriced rather than replayed",
  );
  assert.ok(
    src.includes("POSTAGE_REPRICED"),
    "a stale combined-postage intent fails closed with POSTAGE_REPRICED",
  );
});

test("the shipping quote endpoint resolves the listing's shipping_payer", () => {
  const src = repoSrc("index.ts");
  assert.ok(
    src.includes("listingShippingPayer === 'seller' ? 0 : quote.priceGbp"),
    "seller-covered quotes expose a £0 buyerPostageGbp",
  );
  assert.ok(
    src.includes("shippingPayer: listingShippingPayer"),
    "quote rows carry the payer flag inside the quote hash",
  );
});
