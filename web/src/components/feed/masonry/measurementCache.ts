/**
 * MeasurementStore — the masonry's measured-height cache, lifted out of
 * React (Gestalt Masonry's MeasurementStore: an injectable store keyed by
 * item identity that exists "specifically so a grid does not re-measure
 * after navigating away and back").
 *
 * Design:
 * - Keyed by unit identity — `DiscoveryFeedUnit.id`, the same stable id the
 *   feed contract guarantees per unit — composed with the column count.
 *   A unit's measured height is a property of the unit at a column count,
 *   not of a band instance.
 * - The column count lives in the key, so a container width crossing a
 *   breakpoint (2/3/4/5/6 columns) starts reading an empty namespace —
 *   the cache is invalid, and only that, invalidates it. Nothing resets
 *   on unmount, on scroll, or on route change: navigating to a PDP and
 *   back remounts bands against warm heights, and unchanged units keep
 *   their exact row spans without a single re-measure.
 * - Module-level rather than context-provided: home renders one
 *   MasonryGrid per chunk, and no provider may sit above them; one module
 *   store is shared by every grid on the page and survives client-side
 *   route changes. Cross-surface column counts (home at 6 columns vs a
 *   look page's fixed 3-column rail) coexist instead of evicting each
 *   other.
 * - Heights measured at the same column count but a different container
 *   width (a narrow rail sharing a column count with a full-width grid)
 *   may drift by a few rows; the cell observer re-measures on mount and
 *   the span self-corrects — the store only ever seeds the first layout.
 *
 * Server safety: nothing writes on the server (observers never run
 * there), so SSR reads an empty store on every request.
 */

const MAX_ENTRIES = 4096;

/** `${columns}:${unitId}` → measured content height in px. */
const heights = new Map<string, number>();

const keyFor = (id: string, columns: number): string => `${columns}:${id}`;

/** Measured height for a unit at the given column count, or undefined
 *  when the unit is unmeasured at that column count. */
export function readMeasuredHeight(id: string, columns: number): number | undefined {
  return heights.get(keyFor(id, columns));
}

export function writeMeasuredHeight(id: string, height: number, columns: number): void {
  const key = keyFor(id, columns);
  if (!heights.has(key) && heights.size >= MAX_ENTRIES) {
    // Soft bound for long sessions: drop the oldest quarter (Map preserves
    // insertion order) rather than grow without limit. Dropped units are
    // re-measured by their observer on the next mount — a cache miss, not
    // a layout bug.
    const drop = heights.size - (MAX_ENTRIES - (MAX_ENTRIES >> 2));
    let dropped = 0;
    for (const stale of heights.keys()) {
      heights.delete(stale);
      dropped += 1;
      if (dropped >= drop) break;
    }
  }
  heights.set(key, height);
}
