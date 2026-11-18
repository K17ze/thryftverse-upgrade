import type { MarketCoOwnHolding } from '../services/marketApi';
import { fetchCoOwnAssetById, fetchCoOwnHoldings } from '../services/marketApi';
import type { MarketCoOwnAsset } from '../services/marketApi';

export interface CoOwnSellAvailabilitySnapshot {
  ownedUnits: number | null;
  sellableUnits: number | null;
}

/** Asset details remain usable if the optional account holdings lookup fails. */
export async function loadCoOwnTradeInitialData(
  assetId: string,
  userId: string | null | undefined,
): Promise<{ asset: MarketCoOwnAsset; holdings: CoOwnSellAvailabilitySnapshot | null }> {
  const holdingsRequest = userId
    ? loadCoOwnSellAvailability(userId, assetId).catch(() => null)
    : Promise.resolve(null);
  const [asset, holdings] = await Promise.all([fetchCoOwnAssetById(assetId), holdingsRequest]);
  return { asset, holdings };
}

/** Fetch an account's authoritative sell balance for one instrument. */
export async function loadCoOwnSellAvailability(
  userId: string,
  assetId: string,
): Promise<CoOwnSellAvailabilitySnapshot> {
  const holdings = await fetchCoOwnHoldings(userId);
  const holding = holdings.find((item) => item.assetId === assetId);
  return {
    ownedUnits: getCoOwnOwnedUnits(holding),
    sellableUnits: getCoOwnSellableUnits(holding),
  };
}

/** Validate ownership independently; missing reservation data does not alter ownership. */
export function getCoOwnOwnedUnits(holding: MarketCoOwnHolding | undefined): number | null {
  if (!holding) return 0;
  const { unitsOwned } = holding;
  if (typeof unitsOwned !== 'number' || !Number.isSafeInteger(unitsOwned) || unitsOwned < 0) return null;
  return unitsOwned;
}

/** Return the currently unreserved sell balance; malformed data fails closed. */
export function getCoOwnSellableUnits(holding: MarketCoOwnHolding | undefined): number | null {
  if (!holding) return 0;
  const { unitsOwned, reservedUnits } = holding;
  if (
    typeof unitsOwned !== 'number' || !Number.isSafeInteger(unitsOwned) || unitsOwned < 0
    || typeof reservedUnits !== 'number' || !Number.isSafeInteger(reservedUnits) || reservedUnits < 0
  ) return null;
  return Math.max(0, unitsOwned - reservedUnits);
}

/** Caps a sell ticket by unreserved units and current book liquidity. */
export function getCoOwnSellOrderCap(
  sellableUnits: number | null,
  executableUnits: number,
  allowRestingLimit: boolean,
): number {
  if (sellableUnits === null || !Number.isFinite(executableUnits) || executableUnits < 0) return 0;
  if (allowRestingLimit) return sellableUnits;
  return Math.min(sellableUnits, executableUnits);
}
