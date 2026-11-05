/** Verified account identity for private local storage. Tokens are managed
 * separately; legacy persisted data must never infer ownership from them. */
export interface AccountScope {
  readonly ownerId: string | null;
  readonly generation: number;
}

let scope: AccountScope = { ownerId: null, generation: 0 };
const listeners = new Set<(scope: AccountScope) => void>();

export function getAccountScope(): AccountScope {
  return scope;
}

/** Called synchronously by the store before login/logout starts any work. */
export function setAccountScope(ownerId: string | null): void {
  scope = { ownerId, generation: scope.generation + 1 };
  for (const listener of listeners) listener(scope);
}

export function subscribeAccountScope(listener: (scope: AccountScope) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function isAccountScopeCurrent(candidate: AccountScope): boolean {
  return candidate.generation === scope.generation && candidate.ownerId === scope.ownerId;
}
