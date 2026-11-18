export interface CoOwnPreviewRestingRow {
  remaining_units: number;
  unit_price_gbp: string | number;
}

export interface CoOwnPreviewFillEstimate {
  filledUnits: number;
  remainingUnits: number;
  grossNotional: number;
  avgFillPrice: number;
  worstPrice: number;
  slippageBeyondDepth: boolean;
}

/** Computes the preview from the already side-ordered book rows and available primary units. */
export function estimateCoOwnFills(input: {
  side: 'buy' | 'sell';
  units: number;
  restingRows: readonly CoOwnPreviewRestingRow[];
  primaryUnits: number;
  primaryPriceGbp: number;
}): CoOwnPreviewFillEstimate | null {
  let remainingUnits = input.units;
  let filledUnits = 0;
  let grossNotional = 0;
  let worstPrice: number | null = null;

  const addFill = (units: number, priceGbp: number) => {
    if (units <= 0) return;
    if (!Number.isFinite(priceGbp) || priceGbp <= 0) return false;
    grossNotional = Math.round((grossNotional + units * priceGbp) * 10_000) / 10_000;
    if (!Number.isFinite(grossNotional)) return false;
    worstPrice = worstPrice === null
      ? priceGbp
      : input.side === 'buy'
        ? Math.max(worstPrice, priceGbp)
        : Math.min(worstPrice, priceGbp);
    filledUnits += units;
    remainingUnits -= units;
    return true;
  };

  for (const row of input.restingRows) {
    if (remainingUnits <= 0) break;
    const fillUnits = Math.min(remainingUnits, row.remaining_units);
    if (fillUnits <= 0) continue;
    if (!addFill(fillUnits, Number(row.unit_price_gbp))) return null;
  }

  if (input.side === 'buy' && remainingUnits > 0 && input.primaryUnits > 0) {
    if (!addFill(Math.min(remainingUnits, input.primaryUnits), input.primaryPriceGbp)) return null;
  }

  const avgFillPrice = filledUnits > 0 ? Math.round((grossNotional / filledUnits) * 10_000) / 10_000 : 0;
  if (!Number.isFinite(avgFillPrice)) return null;

  return {
    filledUnits,
    remainingUnits,
    grossNotional,
    avgFillPrice,
    // Zero is an explicit no-fill value retained by the preview contract.
    worstPrice: worstPrice ?? 0,
    slippageBeyondDepth: remainingUnits > 0,
  };
}

export function isValidCoOwnReferencePrice(priceGbp: number): boolean {
  return Number.isFinite(priceGbp) && priceGbp > 0;
}
