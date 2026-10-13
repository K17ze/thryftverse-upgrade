export interface PackingCell {
  span: number;
  rows: number;
  /** Authored separators begin below all preceding content. */
  breakBefore?: boolean;
}

type Interval = { start: number; end: number };
function afterRow(intervals: readonly Interval[], row: number) {
  let low = 0;
  let high = intervals.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (intervals[middle].end <= row) low = middle + 1;
    else high = middle;
  }
  return low;
}

function occupy(intervals: Interval[], start: number, end: number) {
  // Adjacent occupied tracks form one interval. This keeps long columns
  // compact rather than searching every historical tile for every fit.
  let index = afterRow(intervals, start);
  if (index > 0 && intervals[index - 1].end === start) index--;
  let next = index;
  while (next < intervals.length && intervals[next].start <= end) {
    start = Math.min(start, intervals[next].start);
    end = Math.max(end, intervals[next].end);
    next++;
  }
  intervals.splice(index, next - index, { start, end });
}

/** Dense row-major packing with restrained wide-item placement. A feature
 * may start slightly lower when that prevents a large vacant neighbour.
 * Single-column objects still fill the first available space in rank order. */
export function packMasonryCells(cells: readonly PackingCell[], columns: number) {
  const occupied: Interval[][] = Array.from({ length: columns }, () => []);
  const bottoms = Array.from({ length: columns }, () => 0);
  const singleRows: number[] = [];
  const placements: { row: number; column: number; span: number; rows: number }[] = [];
  let area = 0;
  let barrier = 0;
  for (const cell of cells) {
    const span = Math.max(1, Math.min(cell.span, columns));
    const rows = Math.max(1, Math.ceil(cell.rows));
    if (cell.breakBefore) barrier = Math.max(...bottoms);
    let bestRow = 0;
    let bestColumn = 0;
    let bestCost = Infinity;
    const candidates: { row: number; column: number; cost: number }[] = [];
    for (let column = 0; column <= columns - span; column++) {
      let row = barrier;
      while (true) {
        let next = row;
        for (let x = column; x < column + span; x++) {
          const interval = occupied[x][afterRow(occupied[x], row)];
          if (interval && interval.start < row + rows) next = Math.max(next, interval.end);
        }
        if (next === row) break;
        row = next;
      }
      let padding = 0;
      for (let x = column; x < column + span; x++) {
        const below = Math.max(barrier, occupied[x][afterRow(occupied[x], row) - 1]?.end ?? 0);
        padding += row - below;
      }
      const cost = row + (span > 1 ? padding / span : 0);
      candidates.push({ row, column, cost });
    }
    const earliest = Math.min(...candidates.map(candidate => candidate.row));
    const allowance = (singleRows[Math.floor(singleRows.length / 2)] ?? rows / span) / 2;
    for (const candidate of candidates) {
      if (candidate.row > earliest + allowance) continue;
      if (candidate.cost < bestCost) { bestCost = candidate.cost; bestRow = candidate.row; bestColumn = candidate.column; }
    }
    for (let column = bestColumn; column < bestColumn + span; column++) {
      occupy(occupied[column], bestRow, bestRow + rows);
      bottoms[column] = Math.max(bottoms[column], bestRow + rows);
    }
    if (span === 1) {
      let low = 0;
      let high = singleRows.length;
      while (low < high) {
        const middle = (low + high) >>> 1;
        if (singleRows[middle] < rows) low = middle + 1;
        else high = middle;
      }
      singleRows.splice(low, 0, rows);
    }
    area += span * rows;
    placements.push({ row: bestRow, column: bestColumn, span, rows });
    if (cell.breakBefore) barrier = Math.max(...bottoms);
  }
  return { placements, rows: Math.max(...bottoms), area };
}
