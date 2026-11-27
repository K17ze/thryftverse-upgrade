/** Account and intent scoped persistence for uncertain buyout creates. */
export interface BuyoutPendingOperation {
  version: 1;
  ownerId: string;
  assetId: string;
  intent: string;
  idempotencyKey: string;
}

export function buyoutPendingStorageKey(ownerId: string, assetId: string): string {
  return `buyout-pending:v1:${encodeURIComponent(ownerId)}:${encodeURIComponent(assetId)}`;
}

export function buyoutIntent(priceGbp: number, targetUnits: number | undefined): string {
  return `${priceGbp}:${targetUnits ?? 'all-available'}`;
}

export function readBuyoutPendingOperation(
  raw: string | undefined,
  ownerId: string,
  assetId: string,
  intent?: string,
): BuyoutPendingOperation | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== 'object') return null;
    const candidate = value as Partial<BuyoutPendingOperation>;
    if (typeof candidate.intent !== 'string') return null;
    const [price, units, extra] = candidate.intent.split(':');
    const parsedPrice = Number(price);
    const parsedUnits = Number(units);
    if (extra !== undefined || !Number.isFinite(parsedPrice) || parsedPrice <= 0
      || (units !== 'all-available' && (!Number.isSafeInteger(parsedUnits) || parsedUnits <= 0))) return null;
    if (candidate.version !== 1 || candidate.ownerId !== ownerId || candidate.assetId !== assetId
      || (intent !== undefined && candidate.intent !== intent) || typeof candidate.idempotencyKey !== 'string'
      || candidate.idempotencyKey.length < 8) return null;
    return candidate as BuyoutPendingOperation;
  } catch {
    return null;
  }
}

export function serializeBuyoutPendingOperation(operation: BuyoutPendingOperation): string {
  return JSON.stringify(operation);
}
