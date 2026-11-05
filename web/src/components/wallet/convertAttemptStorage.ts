export interface UnresolvedConvertAttempt {
  key: string;
  direction: 'ize_to_gbp';
  amount: number;
  currency: string;
  status: 'unresolved';
}

export function convertAttemptStorageKey(ownerId: string): string {
  return `convert-attempt:v1:${ownerId}`;
}

export function saveUnresolvedConvertAttempt(storage: Pick<Storage, 'setItem'>, ownerId: string, attempt: UnresolvedConvertAttempt): void {
  storage.setItem(convertAttemptStorageKey(ownerId), JSON.stringify(attempt));
}

export function loadUnresolvedConvertAttempt(storage: Pick<Storage, 'getItem'>, ownerId: string): UnresolvedConvertAttempt | null {
  try {
    const raw = storage.getItem(convertAttemptStorageKey(ownerId));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<UnresolvedConvertAttempt>;
    if (saved.status !== 'unresolved' || typeof saved.key !== 'string' || saved.direction !== 'ize_to_gbp' || typeof saved.amount !== 'number' || typeof saved.currency !== 'string') return null;
    return { key: saved.key, direction: saved.direction, amount: saved.amount, currency: saved.currency, status: 'unresolved' };
  } catch {
    return null;
  }
}

export function clearUnresolvedConvertAttempt(storage: Pick<Storage, 'removeItem'>, ownerId: string): void {
  storage.removeItem(convertAttemptStorageKey(ownerId));
}
