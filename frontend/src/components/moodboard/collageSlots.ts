/**
 * Board-cover collage slot geometry.
 *
 * A moodboard cover is the board's dominant object — the first thing a
 * person scans on the "Your moodboards" rail and the Discover masonry.
 * A 2x2 grid stamped with empty cells for boards that hold only two or
 * three items reads as missing content, not as a composed cover. The
 * composition here follows the reference apps' own board-cover grammar
 * (Pinterest 14.43.0, evidence via rea 6.3.0 / JADX 0.7.1, DEX string
 * pool of com.pinterest: `OneBoardGridExpandedView`,
 * `MiniBoardGridExpandedView`, `board_cover_image`,
 * `board.has_custom_cover` — the board cover is a purpose-built
 * rendered object, not a generic grid):
 *
 *   1 item  → full bleed
 *   2 items → two full-width halves stacked (top/bottom split)
 *   3 items → one full-height left tile + two stacked right tiles (L)
 *   4 items → 2x2 quadrants
 *
 * Every arrangement tiles the cover rect exactly: the union of the slots
 * is the full box minus uniform `gap` seams, with no overlap and no
 * hole. The seams are what make the collage read as deliberate grid
 * lines over the surfaceAlt behind them (Pinterest's own board covers
 * use a 2dp seam — `board_section_inter_item_margin`).
 */

export interface CollageSlot {
  /** Index of the moodboard item occupying this slot. */
  index: number;
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Slot rectangles (in pixels, relative to the cover box) for a board with
 * `count` items shown in a `width` × `height` cover with `gap`-wide seams.
 * `count` is clamped to the supported range 1–4; `count <= 0` returns [].
 *
 * The math is exact: for a box W×H and seam g,
 *   2 items: each tile is W × (H-g)/2
 *   3 items: left tile W1=(W-g)/2 × H; right tiles W1 × (H-g)/2
 *   4 items: each tile (W-g)/2 × (H-g)/2
 * so seams are uniform and the outer edge always lands on the box edge.
 */
export function collageSlots(count: number, width: number, height: number, gap: number): CollageSlot[] {
  const n = Math.min(Math.max(Math.floor(count), 0), 4);
  if (n === 0 || width <= 0 || height <= 0) return [];

  if (n === 1) {
    return [{ index: 0, left: 0, top: 0, width, height }];
  }

  const halfW = (width - gap) / 2;
  const halfH = (height - gap) / 2;

  if (n === 2) {
    return [
      { index: 0, left: 0, top: 0, width, height: halfH },
      { index: 1, left: 0, top: halfH + gap, width, height: halfH },
    ];
  }

  if (n === 3) {
    return [
      { index: 0, left: 0, top: 0, width: halfW, height },
      { index: 1, left: halfW + gap, top: 0, width: halfW, height: halfH },
      { index: 2, left: halfW + gap, top: halfH + gap, width: halfW, height: halfH },
    ];
  }

  return [
    { index: 0, left: 0, top: 0, width: halfW, height: halfH },
    { index: 1, left: halfW + gap, top: 0, width: halfW, height: halfH },
    { index: 2, left: 0, top: halfH + gap, width: halfW, height: halfH },
    { index: 3, left: halfW + gap, top: halfH + gap, width: halfW, height: halfH },
  ];
}