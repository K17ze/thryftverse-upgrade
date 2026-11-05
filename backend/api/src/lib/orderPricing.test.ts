/**
 * orderPricing — VAT-included disclosure coverage.
 *
 * The marketplace charges VAT-inclusive GBP prices. These tests lock the
 * disclosure arithmetic (integer pence, component + net = gross to the
 * penny) and prove the additive disclosure never changes a charge.
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  UK_VAT_STANDARD_RATE,
  computeCheckoutOrderPricing,
  computeIncludedVat,
  vatDisclosureSnapshot,
} from "./orderPricing.js";

const PENCE = (gbp: number) => Math.round(gbp * 100);

// ─── computeIncludedVat — integer-pence VAT decomposition ───────────────────

test("VAT component is gross − gross/(1+rate), in integer pence", () => {
  assert.equal(UK_VAT_STANDARD_RATE, 0.2);

  const hundred = computeIncludedVat(100);
  assert.equal(hundred.taxIncluded, true);
  assert.equal(hundred.vatRate, 0.2);
  assert.equal(hundred.grossPence, 10_000);
  assert.equal(hundred.vatPence, 1_667); // 10000 − 8333.333… → 1666.67 → 1667
  assert.equal(hundred.netPence, 8_333);
  assert.equal(hundred.grossGbp, 100);
  assert.equal(hundred.taxIncludedGbp, 16.67);
  assert.equal(hundred.netOfVatGbp, 83.33);

  // The half-penny case: 999p − 832.5p = 166.5p → half-up 167p.
  const nineNinetyNine = computeIncludedVat(9.99);
  assert.equal(nineNinetyNine.grossPence, 999);
  assert.equal(nineNinetyNine.vatPence, 167);
  assert.equal(nineNinetyNine.netPence, 832);
  assert.equal(nineNinetyNine.taxIncludedGbp, 1.67);
  assert.equal(nineNinetyNine.netOfVatGbp, 8.32);
});

test("zero and sub-penny baskets disclose zero VAT without inventing a charge", () => {
  for (const gross of [0, -0, -10, Number.NaN, Number.POSITIVE_INFINITY]) {
    const vat = computeIncludedVat(gross);
    assert.equal(vat.taxIncluded, true, `gross=${gross}`);
    assert.equal(vat.grossPence, 0, `gross=${gross}`);
    assert.equal(vat.vatPence, 0, `gross=${gross}`);
    assert.equal(vat.netPence, 0, `gross=${gross}`);
    assert.equal(vat.taxIncludedGbp, 0, `gross=${gross}`);
    assert.equal(vat.netOfVatGbp, 0, `gross=${gross}`);
  }

  // 1p gross: the VAT fraction is 0.1667p — rounds to 0, net stays the penny.
  const penny = computeIncludedVat(0.01);
  assert.equal(penny.vatPence, 0);
  assert.equal(penny.netPence, 1);
});

test("component + net always reconciles to gross exactly across baskets", () => {
  const baskets = [
    0, 0.01, 0.99, 1, 4.99, 9.99, 12.34, 27.49, 42, 100, 108.49, 999.99,
  ];
  for (const gross of baskets) {
    const vat = computeIncludedVat(gross);
    assert.equal(
      vat.vatPence + vat.netPence,
      vat.grossPence,
      `gross=${gross}`,
    );
    assert.equal(
      vat.grossPence,
      PENCE(gross),
      `gross=${gross} must not be repriced`,
    );
    assert.equal(
      PENCE(vat.taxIncludedGbp) + PENCE(vat.netOfVatGbp),
      vat.grossPence,
      `gross=${gross} GBP ledger`,
    );
  }
});

test("a named rate can be supplied; zero-rated and invalid inputs stay honest", () => {
  const fivePct = computeIncludedVat(105, 0.05);
  assert.equal(fivePct.vatRate, 0.05);
  assert.equal(fivePct.vatPence, 500);
  assert.equal(fivePct.netPence, 10_000);

  const zeroRated = computeIncludedVat(42, 0);
  assert.equal(zeroRated.vatPence, 0);
  assert.equal(zeroRated.netPence, 4_200);

  const invalid = computeIncludedVat(42, -1);
  assert.equal(invalid.vatRate, UK_VAT_STANDARD_RATE);
  assert.equal(invalid.vatPence, 700);
});

// ─── Quote carries the disclosure additively, never a new charge ────────────

test("checkout quote prices the same totals and carries VAT disclosure", () => {
  // Qualified bundle: £40 item − 10% = £36 net, £2.50 fee, £3.50 postage.
  // Total is unchanged at £42.00; VAT-inclusive component = £7.00.
  const quote = computeCheckoutOrderPricing({
    listSubtotalGbp: 40,
    postageFeeGbp: 3.5,
    bundleDiscountPct: 10,
    bundleItemCount: 2,
  });

  assert.equal(quote.subtotalGbp, 36);
  assert.equal(quote.platformChargeGbp, 2.5);
  assert.equal(quote.postageFeeGbp, 3.5);
  assert.equal(quote.totalGbp, 42);
  assert.equal(quote.taxIncluded, true);
  assert.equal(quote.vatRate, 0.2);
  assert.equal(quote.taxIncludedGbp, 7);
  assert.equal(quote.netOfVatGbp, 35);

  // The disclosure reconciles to the total without changing it, and the
  // total still equals the line sum the buyer is charged.
  assert.equal(PENCE(quote.taxIncludedGbp) + PENCE(quote.netOfVatGbp), PENCE(quote.totalGbp));
  assert.equal(
    quote.subtotalGbp + quote.platformChargeGbp + quote.postageFeeGbp,
    quote.totalGbp,
  );
});

test("quantity basket keeps its charge while disclosing the embedded VAT", () => {
  // 3 × £12.34 = £37.02, fee £2.55, postage £4.99 → £44.56 unchanged.
  const quote = computeCheckoutOrderPricing({
    listSubtotalGbp: 12.34,
    quantity: 3,
    postageFeeGbp: 4.99,
  });
  assert.equal(quote.listSubtotalGbp, 37.02);
  assert.equal(quote.postageFeeGbp, 4.99);
  assert.equal(quote.totalGbp, 44.56);
  assert.equal(quote.taxIncludedGbp, 7.43);
  assert.equal(quote.netOfVatGbp, 37.13);
  assert.equal(PENCE(quote.taxIncludedGbp) + PENCE(quote.netOfVatGbp), PENCE(quote.totalGbp));
});

test("a zero basket has no charge and no invented VAT", () => {
  const quote = computeCheckoutOrderPricing({
    listSubtotalGbp: 0,
    postageFeeGbp: 0,
  });
  assert.equal(quote.totalGbp, 0);
  assert.equal(quote.taxIncluded, true);
  assert.equal(quote.taxIncludedGbp, 0);
  assert.equal(quote.netOfVatGbp, 0);
});

test("vatDisclosureSnapshot is additive fields only — it cannot restate a total", () => {
  const snapshot = vatDisclosureSnapshot(42);
  assert.deepEqual(snapshot, {
    taxIncluded: true,
    vatRate: 0.2,
    taxIncludedGbp: 7,
    netOfVatGbp: 35,
  });
  assert.equal("totalGbp" in snapshot, false);
  assert.equal("subtotalGbp" in snapshot, false);
});
