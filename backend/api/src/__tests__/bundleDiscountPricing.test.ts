/**
 * bundleDiscountPricing — W26-B money-path coverage for the seller-authored
 * bundle discount (migration 346).
 *
 *  1. computeCheckoutOrderPricing — the single integer-pence pricing
 *     function BOTH POST /orders and PATCH /orders/:orderId/checkout call.
 *     Proves quote ≡ order-write for every discount shape: qualified
 *     bundle, single-item exclusion, missing/zero pct, bound clamping, and
 *     penny rounding.
 *  2. resolveBundleDiscountContext — the seller-setting read + the
 *     evidence gate a declared bundleListingIds set must pass. Evidence
 *     is a REAL ORDER only (review-B H1): a 'created' sibling order
 *     holding a live reservation (expires_at > NOW()), or the buyer's
 *     settled sibling order paid inside the session window (anchored on
 *     paid_at). A commerce_shipping_quotes row is intent — free and
 *     renewable — and can never subsidise a discount. Client-declared
 *     ids alone can never manufacture a discount.
 *  3. Source-level regression locks — both write paths AND the payment
 *     re-validation go through the shared functions, the discount
 *     persists on the order row, and the settings surface enforces the
 *     same 0–50 bound as the CHECK.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  BUNDLE_DISCOUNT_MAX_PCT,
  BUNDLE_DISCOUNT_MIN_ITEMS,
  calculatePlatformChargeGbp,
  clampBundleDiscountPct,
  computeCheckoutOrderPricing,
  platformChargePence,
  resolveBundleDiscountContext,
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

const GBP = (n: number) => Math.round(n * 100) / 100;

// ── computeCheckoutOrderPricing ─────────────────────────────────────────────

test("qualified bundle — pct off the item subtotal, fee on the net", () => {
  // £40.00 listing, seller pct 10, 2+ same-seller items, £3.50 postage.
  // discount = round(4000 * 10 / 100) = 400p → net £36.00
  // fee = max(3600*0.05 + 70, 3600*0.02) = max(250, 72) = 250p → £2.50
  // total = 3600 + 250 + 350 = 4200p → £42.00
  const p = computeCheckoutOrderPricing({
    listSubtotalGbp: 40,
    postageFeeGbp: 3.5,
    bundleDiscountPct: 10,
    bundleItemCount: 2,
  });
  assert.equal(p.bundleDiscountGbp, 4);
  assert.equal(p.bundleDiscountPct, 10);
  assert.equal(p.listSubtotalGbp, 40);
  assert.equal(p.subtotalGbp, 36);
  assert.equal(p.platformChargeGbp, 2.5);
  assert.equal(p.postageFeeGbp, 3.5);
  assert.equal(p.totalGbp, 42);
  // Ledger identity — net + fee + postage must equal the total exactly.
  assert.equal(
    GBP(p.subtotalGbp + p.platformChargeGbp + p.postageFeeGbp),
    p.totalGbp,
  );
});

test("quote ≡ order-write — the same inputs through the same function are identical", () => {
  const input = {
    listSubtotalGbp: 27.49,
    postageFeeGbp: 2.99,
    bundleDiscountPct: 15,
    bundleItemCount: 3,
  };
  const quote = computeCheckoutOrderPricing(input);
  const orderWrite = computeCheckoutOrderPricing(input);
  assert.deepEqual(orderWrite, quote);
  // Idempotent in the strict sense: pure function, no double-apply — the
  // discount is computed from the GROSS input, never re-read off a row.
  const replay = computeCheckoutOrderPricing(input);
  assert.equal(replay.bundleDiscountGbp, quote.bundleDiscountGbp);
  assert.equal(replay.totalGbp, quote.totalGbp);
});

test("penny rounding is half-up on integer pence", () => {
  // £10.05 @ 15% → 1005p × 15 / 100 = 150.75p → 151p → £1.51
  const p = computeCheckoutOrderPricing({
    listSubtotalGbp: 10.05,
    postageFeeGbp: 0,
    bundleDiscountPct: 15,
    bundleItemCount: 2,
  });
  assert.equal(p.bundleDiscountGbp, 1.51);
  assert.equal(p.subtotalGbp, 8.54);
  // fee = max(854*0.05 + 70, 854*0.02) = max(112.7, 17.08) = 113p → £1.13
  assert.equal(p.platformChargeGbp, 1.13);
  assert.equal(p.totalGbp, 9.67);
});

test("single item never receives the discount", () => {
  for (const count of [1, undefined, null, 0] as const) {
    const p = computeCheckoutOrderPricing({
      listSubtotalGbp: 40,
      postageFeeGbp: 3.5,
      bundleDiscountPct: 20,
      bundleItemCount: count,
    });
    assert.equal(p.bundleDiscountGbp, 0, `itemCount=${count}`);
    assert.equal(p.bundleDiscountPct, 0);
    assert.equal(p.subtotalGbp, 40);
  }
});

test("missing or zero pct means no discount", () => {
  for (const pct of [undefined, null, 0] as const) {
    const p = computeCheckoutOrderPricing({
      listSubtotalGbp: 40,
      postageFeeGbp: 3.5,
      bundleDiscountPct: pct,
      bundleItemCount: 5,
    });
    assert.equal(p.bundleDiscountGbp, 0, `pct=${pct}`);
    assert.equal(p.subtotalGbp, 40);
    assert.equal(p.bundleDiscountPct, 0);
  }
});

test("pct bounds — out-of-range values clamp to 0..50, never exceed the CHECK", () => {
  const over = computeCheckoutOrderPricing({
    listSubtotalGbp: 40,
    postageFeeGbp: 0,
    bundleDiscountPct: 99,
    bundleItemCount: 2,
  });
  // 99 clamps to 50 → discount = round(4000 * 50 / 100) = 2000p → £20.00
  assert.equal(over.bundleDiscountPct, 50);
  assert.equal(over.bundleDiscountGbp, 20);
  assert.equal(over.subtotalGbp, 20);

  const negative = computeCheckoutOrderPricing({
    listSubtotalGbp: 40,
    postageFeeGbp: 0,
    bundleDiscountPct: -10,
    bundleItemCount: 2,
  });
  assert.equal(negative.bundleDiscountGbp, 0);
  assert.equal(negative.bundleDiscountPct, 0);
});

test("Buyer Protection fee is charged on the DISCOUNTED subtotal", () => {
  // £100 @ 10% → net £90 → fee = max(90*0.05+0.70, 90*0.02) = £5.20.
  // The undiscounted fee would be £5.70 — the buyer never pays protection
  // on money they didn't spend.
  const p = computeCheckoutOrderPricing({
    listSubtotalGbp: 100,
    postageFeeGbp: 0,
    bundleDiscountPct: 10,
    bundleItemCount: 2,
  });
  assert.equal(p.subtotalGbp, 90);
  assert.equal(p.platformChargeGbp, 5.2);
});

test("platform charge parity — the lib formula matches the legacy fee curve", () => {
  // Regression anchor: fee = max(5% + £0.70, 2%), integer pence.
  assert.equal(calculatePlatformChargeGbp(40), 2.7); // max(2.70, 0.80)
  assert.equal(calculatePlatformChargeGbp(100), 5.7); // max(5.70, 2.00)
  assert.equal(calculatePlatformChargeGbp(0), 0);
  assert.equal(calculatePlatformChargeGbp(-5), 0);
});

test("platform charge — exact half-up across a full range sweep", () => {
  // W26-B (review-B M3): the displayed fee must equal the charged fee.
  // platformChargePence is verified against an EXACT-RATIONAL half-up
  // reference computed in integer arithmetic — independent of the
  // float path the legacy formula used, which under-shot by 1p wherever
  // the true fee landed on a half penny (subtotal pence ≡ 10 mod 20).
  const referencePence = (pence: number) =>
    pence <= 0
      ? 0
      : Math.max(
          // (5% + £0.70) in pence = (5p + 7000)/100 — half-up on the
          // exact rational, never a binary float.
          Math.floor((pence * 5 + 7000 + 50) / 100),
          Math.floor((pence * 2 + 50) / 100),
        );
  // The half-penny boundary cases the legacy float math got wrong.
  assert.equal(platformChargePence(130), 77); // £1.30 → £0.77 (was £0.76)
  assert.equal(platformChargePence(410), 91); // £4.10 → £0.91
  assert.equal(platformChargePence(610), 101); // £6.10 → £1.01
  assert.equal(platformChargePence(1030), 122); // £10.30 → £1.22
  for (let pence = 0; pence <= 2_000_000; pence += 1) {
    assert.equal(
      platformChargePence(pence),
      referencePence(pence),
      `subtotal pence=${pence}`,
    );
  }
  assert.equal(calculatePlatformChargeGbp(1.3), 0.77);
});

test("clampBundleDiscountPct normalises every invalid input to a legal rate", () => {
  assert.equal(clampBundleDiscountPct(10), 10);
  assert.equal(clampBundleDiscountPct(0), 0);
  assert.equal(clampBundleDiscountPct(null), 0);
  assert.equal(clampBundleDiscountPct(undefined), 0);
  assert.equal(clampBundleDiscountPct(51), BUNDLE_DISCOUNT_MAX_PCT);
  assert.equal(clampBundleDiscountPct(200), 50);
  assert.equal(clampBundleDiscountPct(-1), 0);
  assert.equal(clampBundleDiscountPct(12.7), 13); // defensive — zod owns int at the API edge
  assert.equal(clampBundleDiscountPct(Number.NaN), 0);
  assert.ok(BUNDLE_DISCOUNT_MIN_ITEMS >= 2);
});

// ── resolveBundleDiscountContext ────────────────────────────────────────────

test("seller flag off — no discount and the evidence query never runs", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: false, bundle_discount_pct: 20 }],
        rowCount: 1,
      },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    declaredListingIds: ["lst_b", "lst_c"],
  });
  assert.equal(ctx.pct, 0);
  assert.equal(ctx.itemCount, 1);
  assert.equal(ctx.enabled, false);
  assert.equal(ctx.configuredPct, 20); // setting preserved for diagnostics
  assert.deepEqual(ctx.qualifyingListingIds, ["lst_a"]);
  assert.equal(db.calls.length, 1, "evidence query must be skipped");
});

test("pct unset or zero — no discount even when the switch is on", async () => {
  for (const pct of [null, 0]) {
    const db = fakeClient([
      {
        match: "FROM users WHERE id = $1",
        result: {
          rows: [{ postage_bundle_discount: true, bundle_discount_pct: pct }],
          rowCount: 1,
        },
      },
    ]);
    const ctx = await resolveBundleDiscountContext(db as never, {
      sellerId: "sel_1",
      buyerId: "buy_1",
      listingId: "lst_a",
      declaredListingIds: ["lst_b"],
    });
    assert.equal(ctx.pct, 0, `pct=${pct}`);
    assert.equal(ctx.itemCount, 1);
    assert.equal(db.calls.length, 1);
  }
});

test("fewer than the minimum declared items — discount cannot price", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: true, bundle_discount_pct: 15 }],
        rowCount: 1,
      },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    declaredListingIds: [], // the client declared nothing else
  });
  assert.equal(ctx.pct, 0);
  assert.equal(ctx.itemCount, 1);
  assert.equal(db.calls.length, 1, "no evidence query below the minimum");
});

test("evidenced sibling — the discount resolves to the seller's pct", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: true, bundle_discount_pct: 15 }],
        rowCount: 1,
      },
    },
    {
      match: "FROM listings l WHERE l.id = ANY($1::text[])",
      // The server validated both declared ids — lst_b carries a real
      // sibling order (created+live reservation, or settled in-window).
      result: { rows: [{ id: "lst_a" }, { id: "lst_b" }], rowCount: 2 },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    addressId: 42,
    declaredListingIds: ["lst_b"],
  });
  assert.equal(ctx.pct, 15);
  assert.equal(ctx.itemCount, 2);
  assert.ok(ctx.qualifyingListingIds.includes("lst_a"));
  assert.ok(ctx.qualifyingListingIds.includes("lst_b"));

  // The evidence gate carries the two real-order channels only — a
  // 'created' sibling order with a live reservation, and a settled
  // sibling order inside the session window anchored on paid_at.
  const evidenceSql = db.calls[1].text.replace(/\s+/g, " ");
  assert.ok(evidenceSql.includes("listing_checkout_reservations"));
  assert.ok(evidenceSql.includes("FROM orders o"));
  assert.ok(evidenceSql.includes("l.seller_id = $2"));
  // Deterministic ordering — the validated set is hashed into the
  // checkout.completed dedup key, so it must not vary per query.
  assert.ok(evidenceSql.includes("ORDER BY l.id"));
});

test("a shipping quote alone is never evidence — intent cannot subsidise a discount", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: true, bundle_discount_pct: 50 }],
        rowCount: 1,
      },
    },
    {
      match: "FROM listings l WHERE l.id = ANY($1::text[])",
      // The buyer minted a free quote for lst_b but never created an
      // order for it — the evidence query returns only the purchased
      // listing, so the discount cannot price.
      result: { rows: [{ id: "lst_a" }], rowCount: 1 },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    addressId: 42,
    declaredListingIds: ["lst_b"],
  });
  assert.equal(ctx.pct, 0);
  assert.equal(ctx.itemCount, 1);

  // Structural lock: the evidence query must not consult the quotes
  // table at all — quoting is free and renewable forever.
  const evidenceSql = db.calls[1].text.replace(/\s+/g, " ");
  assert.ok(
    !evidenceSql.includes("commerce_shipping_quotes"),
    "a shipping quote is intent, never purchase evidence",
  );
});

test("reservation evidence requires a live reservation on a 'created' sibling order", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: true, bundle_discount_pct: 15 }],
        rowCount: 1,
      },
    },
    {
      match: "FROM listings l WHERE l.id = ANY($1::text[])",
      // lst_b's reservation expired (unswept) — the expires_at predicate
      // excludes it, so only the purchased listing qualifies.
      result: { rows: [{ id: "lst_a" }], rowCount: 1 },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    declaredListingIds: ["lst_b"],
  });
  assert.equal(ctx.pct, 0);
  assert.equal(ctx.itemCount, 1);

  const evidenceSql = db.calls[1].text.replace(/\s+/g, " ");
  // The same predicate the POST /orders conflict check uses — an
  // expired-but-unswept row must not count.
  assert.ok(evidenceSql.includes("r.status = 'active'"));
  assert.ok(evidenceSql.includes("r.expires_at > NOW()"));
  // The reservation alone would be intent — it must join a real order.
  assert.ok(evidenceSql.includes("ro.status = 'created'"));
  assert.ok(evidenceSql.includes("ro.buyer_id = $4"));
});

test("settled sibling window anchors paid_at, not created_at", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: true, bundle_discount_pct: 15 }],
        rowCount: 1,
      },
    },
    {
      match: "FROM listings l WHERE l.id = ANY($1::text[])",
      result: { rows: [{ id: "lst_a" }, { id: "lst_b" }], rowCount: 2 },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    declaredListingIds: ["lst_b"],
  });
  assert.equal(ctx.pct, 15);

  const evidenceSql = db.calls[1].text.replace(/\s+/g, " ");
  // The purchase instant anchors the window — a sibling paid near the
  // end of its reservation must keep proving the bundle (review-B L10).
  assert.ok(evidenceSql.includes("COALESCE(o.paid_at, o.created_at)"));
  assert.ok(evidenceSql.includes("o.status IN ('paid', 'shipped', 'delivered', 'completed')"));
});

test("declared-but-unevidenced sibling — the discount does not price", async () => {
  const db = fakeClient([
    {
      match: "FROM users WHERE id = $1",
      result: {
        rows: [{ postage_bundle_discount: true, bundle_discount_pct: 15 }],
        rowCount: 1,
      },
    },
    {
      match: "FROM listings l WHERE l.id = ANY($1::text[])",
      // The client declared lst_b but the DB found no checkout evidence —
      // only the purchased listing itself qualifies.
      result: { rows: [{ id: "lst_a" }], rowCount: 1 },
    },
  ]);
  const ctx = await resolveBundleDiscountContext(db as never, {
    sellerId: "sel_1",
    buyerId: "buy_1",
    listingId: "lst_a",
    declaredListingIds: ["lst_b", "lst_c", "lst_d"],
  });
  assert.equal(ctx.pct, 0);
  assert.equal(ctx.itemCount, 1);
});

// ── Source-level regression locks ───────────────────────────────────────────

test("both write paths price through the shared lib/orderPricing functions", () => {
  const indexSrc = repoSrc("index.ts");
  // The route file imports the shared functions once.
  assert.ok(indexSrc.includes("computeCheckoutOrderPricing"));
  assert.ok(indexSrc.includes("resolveBundleDiscountContext"));
  // POST /orders, PATCH /orders/:orderId/checkout AND the payment-time
  // re-validation helper all invoke them — three resolver call sites,
  // three pricing call sites (charge == quote == write, review-B H2).
  assert.ok(
    indexSrc.match(/await resolveBundleDiscountContext\(client/g)?.length === 3,
    "resolver must run in POST /orders, PATCH checkout, and payment re-validation",
  );
  assert.ok(
    indexSrc.match(/computeCheckoutOrderPricing\(\{/g)?.length === 3,
    "pricing fn must run in POST /orders, PATCH checkout, and payment re-validation",
  );
  // The charge path re-validates: POST /payments/intents and the replay
  // verifier both re-resolve bundle evidence before money moves.
  assert.ok(indexSrc.includes("repriceStaleBundleOrderDiscount(client, orderRow.id)"));
  assert.ok(indexSrc.includes("await repriceStaleBundleOrderDiscount(db, orderId)"));
  // The write persists the discount — INSERT + UPDATE both bind the columns.
  assert.ok(indexSrc.includes("bundle_discount_gbp, bundle_discount_pct"));
  assert.ok(indexSrc.includes("bundle_discount_gbp = $14"));
  // The declared bundle set is deduped+sorted into the idempotency hash —
  // a replay with a different set is a payload mismatch, and a replay
  // with duplicate ids hashes identically (review-B L7).
  assert.ok(
    indexSrc.includes("bundleListingIds: [...new Set(payload.bundleListingIds ?? [])].sort()"),
  );
  // The fee display surface uses the same shared function the charge
  // path runs — GET /listings/:id can never understate the fee (M3).
  assert.ok(
    indexSrc.includes("const buyerProtectionFee = calculateCommercePlatformChargeGbp(itemPrice)"),
  );
  // One quote version constant — no per-route literal drift.
  assert.ok(indexSrc.includes("COMMERCE_CHECKOUT_QUOTE_VERSION"));
  assert.ok(!indexSrc.includes("commerce-gbp-2026-07-28.1"));
});

test("web fee display mirrors the integer-pence charge formula", () => {
  // W26-B (review-B M3): protectionFeeFor — the web fallback fee — must
  // compute in integer pence like platformChargePence, not the legacy
  // float formula that under-shoots by 1p on half-penny subtotals.
  const repoRoot = path.resolve(srcRoot, "..", "..", "..");
  const webFeeSrc = readFileSync(
    path.join(repoRoot, "web", "src", "lib", "data", "fixtures-commerce.ts"),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.ok(
    webFeeSrc.includes("Math.round(listing.price * 100)"),
    "fee must convert to integer pence at the boundary",
  );
  assert.ok(webFeeSrc.includes("pence * 0.05 + 70"));
  assert.ok(webFeeSrc.includes("pence * 0.02"));
  // The legacy major-unit float formula must be gone.
  assert.ok(!webFeeSrc.includes("listing.price * 0.05 + 0.7"));
});

test("settings surface enforces the same 0–50 bound as the CHECK constraint", () => {
  const usersSrc = repoSrc(path.join("routes", "users.ts"));
  assert.ok(usersSrc.includes("bundleDiscountPct: z.number().int().min(0).max(50).optional()"));
  const migration = readFileSync(
    path.join(srcRoot, "db", "migrations", "346_bundle_discount_pct.sql"),
    "utf8",
  ).replace(/\s+/g, " ");
  assert.ok(migration.includes("CHECK (bundle_discount_pct >= 0 AND bundle_discount_pct <= 50)"));
  assert.ok(migration.includes("CHECK (bundle_discount_gbp >= 0)"));
  assert.ok(migration.includes("ADD COLUMN IF NOT EXISTS bundle_discount_pct"));
});
