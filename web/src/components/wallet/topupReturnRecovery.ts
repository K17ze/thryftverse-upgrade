export interface PendingTopupReturn { ownerId: string; intentId: string }

export function topupReturnStorageKey(ownerId: string): string {
  return `wallet-topup-return:v1:${ownerId}`;
}

export function savePendingTopupReturn(storage: Pick<Storage, 'setItem'>, ownerId: string, intentId: string): void {
  storage.setItem(topupReturnStorageKey(ownerId), JSON.stringify({ ownerId, intentId } satisfies PendingTopupReturn));
}

export function loadPendingTopupReturn(storage: Pick<Storage, 'getItem'>, ownerId: string): PendingTopupReturn | null {
  try {
    const raw = storage.getItem(topupReturnStorageKey(ownerId));
    if (!raw) return null;
    const record = JSON.parse(raw) as Partial<PendingTopupReturn>;
    return record.ownerId === ownerId && typeof record.intentId === 'string' && record.intentId.length > 0
      ? { ownerId, intentId: record.intentId }
      : null;
  } catch { return null; }
}

export function clearPendingTopupReturn(storage: Pick<Storage, 'getItem' | 'removeItem'>, ownerId: string, intentId: string): void {
  if (loadPendingTopupReturn(storage, ownerId)?.intentId === intentId) storage.removeItem(topupReturnStorageKey(ownerId));
}

export function walletTopupReturnUrl(origin: string, intentId: string): string {
  const url = new URL('/wallet', origin);
  url.searchParams.set('topup_return', intentId);
  return url.toString();
}
