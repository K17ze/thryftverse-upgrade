/**
 * MeasurementStore — the masonry's measured-height cache, lifted out of
 * React (Gestalt Masonry's MeasurementStore: an injectable store keyed by
 * item identity that exists "specifically so a grid does not re-measure
 * after navigating away and back").
 *
 * Design:
 * - Keyed by stable unit identity and measured content width, rounded to
 *   the nearest CSS pixel. Two grids with the same column count can have
 *   different tile widths; their text wrapping and media heights differ.
 *   A width change starts an empty namespace rather than seeding a stale
 *   span. Route returns at the same geometry retain warm measurements.
 * - Module-level rather than context-provided: home renders one
 *   MasonryGrid per chunk, and no provider may sit above them; one module
 *   store is shared by every grid on the page and survives client-side
 *   route changes. Different-width rails and full-width grids coexist
 *   instead of reusing each other's heights.
 *
 * Server safety: nothing writes on the server (observers never run
 * there), so SSR reads an empty store on every request.
 */

const MAX_ENTRIES = 4096;

/** `${roundedWidth}:${unitId}` → measured content height in px. */
const heights = new Map<string, number>();

const keyFor = (id: string, width: number): string => `${Math.round(width)}:${id}`;

/** Measured height at this content width, or undefined before measurement. */
export function readMeasuredHeight(id: string, width: number): number | undefined {
  return heights.get(keyFor(id, width));
}

export function writeMeasuredHeight(id: string, height: number, width: number): void {
  const key = keyFor(id, width);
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
