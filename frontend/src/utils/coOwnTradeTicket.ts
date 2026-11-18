/** Includes the backend alias carried through routes and receipts. */
export type CoOwnTradeOrderMode = 'protected_instant' | 'protected_market' | 'limit';

/** Null means the displayed maximum is unknown, not a confirmed zero. */
export function getCoOwnMaxOrderDisplayValue(maxUnits: number, sellBalanceKnown: boolean): number | null {
  return sellBalanceKnown ? maxUnits : null;
}

/**
 * A limit buy can rest beyond displayed ask depth. Protected-instant buys are
 * capped by current executable asks. Both remain bounded by the server's
 * per-order policy; spendable funds are checked authoritatively at review.
 */
export function getCoOwnBuyOrderCap(
  orderMode: CoOwnTradeOrderMode,
  maxOrderUnits: number,
  executableAskUnits: number,
): number {
  if (!Number.isSafeInteger(maxOrderUnits) || maxOrderUnits < 0) return 0;
  if (orderMode === 'limit') return maxOrderUnits;
  if (!Number.isSafeInteger(executableAskUnits) || executableAskUnits < 0) return 0;
  return Math.min(maxOrderUnits, executableAskUnits);
}

/** Only protected-instant orders need an opposite quote to execute now. */
export function shouldUseThinMarketConcierge(input: {
  side: 'buy' | 'sell';
  orderMode: CoOwnTradeOrderMode;
  isPrimaryOffering: boolean;
  bidLevelCount: number;
  askLevelCount: number;
}): boolean {
  if (input.isPrimaryOffering || input.orderMode === 'limit') return false;
  const oppositeLevelCount = input.side === 'buy' ? input.askLevelCount : input.bidLevelCount;
  return oppositeLevelCount === 0;
}
