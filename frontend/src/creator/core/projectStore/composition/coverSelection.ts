/**
 * coverSelection — the document's chosen cover page and the rules that keep
 * it truthful.
 *
 * `metadata.coverPageIndex` names the page that represents the composition
 * wherever a single frame must stand in for the whole: the draft-library
 * tile, the home story rail, the publish review's cover strip. An index is
 * only truthful while every page mutation maintains it — a cover that
 * silently points at a different page after a delete/reorder/split is the
 * cross-surface desync this module exists to prevent (AGENTS.md §37.6).
 *
 * Two families of rules live here:
 *
 *  1. **Remap rules** — pure index arithmetic applied at every page
 *     mutation site (usePageOps, timelineDocOps). Deleting the cover page
 *     clears the choice (the honest default is the first page — never a
 *     stale index onto unrelated content); insertions and reorders shift
 *     the index so it keeps naming the page the user chose.
 *
 *  2. **Read-side resolution** — `resolveCoverPage` clamps a stale or
 *     out-of-range index (legacy documents, documents edited by an older
 *     build) into bounds and falls back to the first page. Readers never
 *     crash on a bad index and never render a page the user did not pick.
 */

import type { CreatorDocument } from './document';
import type { CreatorPage } from './pages';

// ── Remap rules ──────────────────────────────────────────────────────

/**
 * A page at `removedIndex` is gone.
 *
 * - The cover itself was removed → the choice is cleared (`undefined`).
 *   Falling back to "first page" happens at read time; clearing here keeps
 *   the stored intent honest — the user picked a page that no longer exists.
 * - A page after the removal shifts left by one.
 */
export function remapCoverForRemoval(
  cover: number | undefined,
  removedIndex: number,
): number | undefined {
  if (cover === undefined) return undefined;
  if (cover === removedIndex) return undefined;
  return cover > removedIndex ? cover - 1 : cover;
}

/**
 * A new page is inserted AT `atIndex` (the array index the new page now
 * occupies); every page that was at or after it shifts right by one.
 *
 * The cover shifts with its page. An unset cover stays unset — adding a
 * page never invents a cover choice.
 */
export function remapCoverForInsertion(
  cover: number | undefined,
  atIndex: number,
): number | undefined {
  if (cover === undefined) return undefined;
  return cover >= atIndex ? cover + 1 : cover;
}

/**
 * The page at `fromIndex` moves to `toIndex` (splice semantics: remove at
 * `from`, re-insert at `to`).
 *
 * - The cover IS the moved page → it now sits at `toIndex`.
 * - Moving right (`from < to`): pages in `(from, to]` shift left.
 * - Moving left (`from > to`): pages in `[to, from)` shift right.
 * - Anything else keeps its index.
 */
export function remapCoverForReorder(
  cover: number | undefined,
  fromIndex: number,
  toIndex: number,
): number | undefined {
  if (cover === undefined) return undefined;
  if (cover === fromIndex) return toIndex;
  if (fromIndex < toIndex && cover > fromIndex && cover <= toIndex) return cover - 1;
  if (fromIndex > toIndex && cover >= toIndex && cover < fromIndex) return cover + 1;
  return cover;
}

// ── Read-side resolution ─────────────────────────────────────────────

/**
 * The honest cover page index for a document: the stored choice clamped
 * into the page range, defaulting to the first page when unset or stale.
 *
 * A stale index (a document saved by a build that did not maintain it, or
 * one whose pages shrank outside these ops) resolves to the last valid
 * page rather than crashing or rendering nothing — the same clamp the
 * publish review's cover strip applies.
 */
export function resolveCoverPageIndex(document: CreatorDocument): number {
  const stored = document.metadata.coverPageIndex;
  const lastIndex = Math.max(0, document.pages.length - 1);
  if (stored === undefined || !Number.isInteger(stored) || stored < 0) return 0;
  return Math.min(stored, lastIndex);
}

/**
 * The page that represents the document — the cover when chosen, the
 * first page otherwise, `null` only for a page-less document.
 */
export function resolveCoverPage(document: CreatorDocument): CreatorPage | null {
  if (document.pages.length === 0) return null;
  return document.pages[resolveCoverPageIndex(document)] ?? document.pages[0] ?? null;
}