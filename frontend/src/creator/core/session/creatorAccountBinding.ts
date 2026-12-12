import type { AccountScope } from '../../../lib/accountScope';

export interface CreatorAccountBinding {
  ownerId: string | null;
  invalidated: boolean;
}

/** A guest editor may claim the first signed-in owner. Once owned, a session
 * cannot cross sign-out or account changes, even if the original owner returns. */
export function advanceCreatorAccountBinding(
  binding: CreatorAccountBinding,
  nextScope: AccountScope,
): CreatorAccountBinding {
  if (binding.invalidated) return binding;
  if (binding.ownerId === null) {
    return nextScope.ownerId === null
      ? binding
      : { ownerId: nextScope.ownerId, invalidated: false };
  }
  return nextScope.ownerId === binding.ownerId
    ? binding
    : { ...binding, invalidated: true };
}

export function canPublishForCreatorBinding(
  binding: CreatorAccountBinding,
  currentScope: AccountScope,
): boolean {
  return !binding.invalidated
    && binding.ownerId !== null
    && currentScope.ownerId === binding.ownerId;
}
