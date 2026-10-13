import type { DiscoveryFeedUnit } from '@/lib/contracts/domain';
import { packMasonryCells, type PackingCell } from '@/components/feed/masonry/packing';

/** Choose contiguous breaks with a short lookahead. Packing follows the
 * same row-major dense rectangles as the desktop wall; feed rank never
 * changes. Earlier committed cuts survive append-only pagination. */
export function planDiscoveryFeedCuts(
  units: DiscoveryFeedUnit[],
  targets: readonly number[],
  columns: number,
  rowsFor: (unit: DiscoveryFeedUnit, span: number) => number,
  committed: readonly number[] = [],
  dense = columns >= 4,
): number[] {
  if (!dense || columns < 2) return [...targets];
  const cuts: number[] = [];
  let start = 0;
  for (const [index, target] of targets.entries()) {
    if (committed[index] != null) {
      cuts.push(committed[index]);
      start = committed[index];
      continue;
    }
    const proposed = Math.max(start + columns, Math.ceil(target / columns) * columns);
    // A section already eligible at its original cadence keeps at least
    // one following object. Fill optimisation must not remove its capability
    // merely because a short serve cannot fill another complete floor.
    const laterSections = targets.slice(index + 1).filter(after => units.length > after).length;
    const lastBreak = units.length - 1 - laterSections;
    const eligibleTail = units.length > target && start < lastBreak;
    const preferred = eligibleTail ? Math.min(proposed, lastBreak) : proposed;
    const limit = Math.min(eligibleTail ? lastBreak : units.length, preferred + columns);
    // Independent full-width modules have different geometry from media.
    // Keep the normal cadence around them; no guessed strip height may
    // influence the masonry-fill score.
    if (units.slice(start, limit).some(unit => unit.type === 'recommendation_break' || (unit.span ?? 1) >= columns)) {
      cuts.push(preferred);
      start = preferred;
      continue;
    }
    const cells: PackingCell[] = [];
    let best = preferred;
    let bestCost = Infinity;
    for (let i = start; i < limit; i++) {
      const unit = units[i];
      const span = unit.type === 'recommendation_break' ? columns : Math.max(1, Math.min(unit.span ?? 1, columns));
      const rows = Math.max(1, Math.ceil(rowsFor(unit, span)));
      cells.push({ span, rows, breakBefore: span === columns });
      const end = i + 1;
      if (end < preferred) continue;
      const packed = packMasonryCells(cells, columns);
      const waste = 1 - packed.area / (packed.rows * columns);
      const cost = waste + ((end - preferred) / columns) * 0.04;
      if (cost < bestCost) { best = end; bestCost = cost; }
    }
    cuts.push(best);
    start = best;
  }
  return cuts;
}
