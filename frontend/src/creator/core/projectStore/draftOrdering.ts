/**
 * Last-opened draft ordering — the Snap Spotlight drafts page surfaces
 * drafts by recency of interaction, not just last write. A draft the
 * user opened yesterday outranks one they edited last week but never
 * reopened.
 *
 * Recency = max(updatedAt, lastOpenedAt). `lastOpenedAt` is optional
 * (stamped on resume; older index entries never had it) so ordering is
 * backward compatible — an entry without it simply ranks by `updatedAt`,
 * exactly as before.
 *
 * Pure functions over structural `{ updatedAt, lastOpenedAt? }` so the
 * comparator is usable by both `CreatorDraftService.listDrafts` and any
 * list-layer re-sorting without a dependency on the service module.
 */

interface DraftRecencyFields {
  updatedAt: string;
  lastOpenedAt?: string;
}

function parseMs(iso: string | undefined): number {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : 0;
}

/** The recency timestamp a draft sorts by: last touch of any kind. */
export function draftRecencyMs(meta: DraftRecencyFields): number {
  return Math.max(parseMs(meta.updatedAt), parseMs(meta.lastOpenedAt));
}

/** Newest-first comparator; ties break on `updatedAt` desc. */
export function compareDraftsByRecency(
  a: DraftRecencyFields,
  b: DraftRecencyFields,
): number {
  const delta = draftRecencyMs(b) - draftRecencyMs(a);
  if (delta !== 0) return delta;
  return parseMs(b.updatedAt) - parseMs(a.updatedAt);
}

/** Non-mutating sort, newest first. */
export function sortDraftsByRecency<T extends DraftRecencyFields>(items: T[]): T[] {
  return [...items].sort(compareDraftsByRecency);
}
