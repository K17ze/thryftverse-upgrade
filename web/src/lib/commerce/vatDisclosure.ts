/**
 * VAT-inclusive price disclosure (UK market).
 *
 * Web port of mobile components/checkout/vatDisclosure.ts — the same
 * integer-pence decomposition backend api/src/lib/orderPricing.ts freezes
 * into the quote snapshot (computeIncludedVat / vatDisclosureSnapshot),
 * so the checkout ledger, the full-breakdown sheet and any receipt all
 * state the same tax component.
 *
 * Every GBP amount checkout charges is VAT-inclusive. This module only
 * decomposes the tax already inside a gross figure for display — it never
 * feeds back into a total, a subtotal or any charge.
 *
 * Integer-pence arithmetic mirrors backend orderPricing.computeIncludedVat:
 * the VAT fraction `gross − gross/(1+rate)` is rounded once, then net is
 * the remainder so component + net = gross to the penny.
 */

/** UK standard VAT rate (20%). A UK-market constant, not a pricing input. */
export const UK_VAT_STANDARD_RATE = 0.2;

export interface IncludedVatGbp {
  /** Always true — the gross amount already contains this VAT. */
  taxIncluded: true;
  vatRate: number;
  grossPence: number;
  /** VAT component in integer pence: gross − gross/(1+rate). */
  vatPence: number;
  /** Net-of-VAT remainder in integer pence: grossPence − vatPence. */
  netPence: number;
  grossGbp: number;
  taxIncludedGbp: number;
  netOfVatGbp: number;
}

function normaliseVatRate(rate: number): number {
  return Number.isFinite(rate) && rate >= 0 ? rate : UK_VAT_STANDARD_RATE;
}

/**
 * Disclose the VAT embedded in a VAT-inclusive GBP amount, in integer
 * pence. Pure and display-only — it can never change the amount charged.
 */
export function computeIncludedVat(
  grossGbp: number,
  rate: number = UK_VAT_STANDARD_RATE,
): IncludedVatGbp {
  const vatRate = normaliseVatRate(rate);
  const grossPence = Number.isFinite(grossGbp)
    ? Math.max(0, Math.round(grossGbp * 100))
    : 0;
  // VAT fraction for an inclusive price. Round the component once, then
  // make net the remainder so component + net = gross to the penny.
  const vatPence =
    grossPence <= 0 ? 0 : Math.round(grossPence - grossPence / (1 + vatRate));
  const netPence = grossPence - vatPence;
  return {
    taxIncluded: true,
    vatRate,
    grossPence,
    vatPence,
    netPence,
    grossGbp: grossPence / 100,
    taxIncludedGbp: vatPence / 100,
    netOfVatGbp: netPence / 100,
  };
}
