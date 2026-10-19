/**
 * Feed hide state helpers — pure functions over the resident feed data so
 * the hide/undo mechanics are testable without rendering.
 *
 * Hide removes the item from the feed's *data* (the array the FlashList is
 * driven by), not its pixels. Because the underlying serve data is left
 * untouched, deleting the id from the set restores the tile at exactly its
 * previous position — that is the Undo contract.
 */

/** Return a new item list with every hidden id removed. */
export function applyHiddenFilter<T extends { id: string }>(
  items: T[],
  hiddenIds: ReadonlySet<string>,
): T[] {
  if (hiddenIds.size === 0) return items;
  return items.filter((item) => !hiddenIds.has(item.id));
}

/** Immutable add — a new Set so React sees a state change. */
export function addHiddenId(hiddenIds: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(hiddenIds);
  next.add(id);
  return next;
}

/** Immutable remove — restoring the item to its prior feed position. */
export function removeHiddenId(hiddenIds: ReadonlySet<string>, id: string): Set<string> {
  if (!hiddenIds.has(id)) return new Set(hiddenIds);
  const next = new Set(hiddenIds);
  next.delete(id);
  return next;
}
