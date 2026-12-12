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

/**
 * The single answer the buyout surface needs before it submits, re-attempts or
 * explains anything.
 *
 * An unresolved buyout may only be replayed when the replay is the *identical*
 * request: the server answers an identical key with identical terms by returning
 * the response it already stored, and answers that key with different terms by
 * refusing it with `IDEMPOTENCY_KEY_REUSED` and the words "already used with
 * different buyout terms" (backend/api/src/routes/coOwn.ts:6117-6126). So "it
 * is safe to try again" is a statement about the offer the buyer actually made,
 * never about whatever is currently typed in the form.
 *
 * `checkedKey` is the key whose lookup came back with nothing to show. A lookup
 * that has not completed is not a check: it must not be reported as a safe
 * replay, and it must not be reported as a missing offer.
 */
export type BuyoutSubmitGate =
  /** Nothing is unresolved. The form may submit; the attempt gets a new key. */
  | { state: 'free' }
  /** An attempt is unresolved and its result has not been read back. The buyer
   *  may run the check again, not make a second attempt. */
  | { state: 'awaiting_check' }
  /** The check read nothing back for that key, so the identical offer may be
   *  replayed under it and the server replays instead of duplicating. */
  | { state: 'replay_same_offer' }
  /** The form now holds different terms than the unresolved offer; submitting
   *  them would reuse that key for a request the buyer never made. */
  | { state: 'changed_offer' };

export function buyoutSubmitGate(input: {
  /** The durable pending attempt, if one exists. */
  pending: { idempotencyKey: string; intent: string } | null;
  /** The key whose lookup returned nothing. */
  checkedKey: string | null;
  /** The terms the buyer is being asked to confirm now. */
  intent: string;
}): BuyoutSubmitGate {
  const pending = input.pending;
  if (!pending) return { state: 'free' };
  if (input.checkedKey !== pending.idempotencyKey) return { state: 'awaiting_check' };
  return pending.intent === input.intent
    ? { state: 'replay_same_offer' }
    : { state: 'changed_offer' };
}
