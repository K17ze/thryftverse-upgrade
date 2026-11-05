/** Stable React key for state that must never cross an account transition. */
export function creatorFlowOwnerGeneration(ownerId: string | null | undefined, isGuest: boolean): string {
  return ownerId ? `owner:${ownerId}` : isGuest ? "guest" : "unresolved";
}
