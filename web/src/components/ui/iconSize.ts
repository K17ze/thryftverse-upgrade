/** Optical size bands — the only intended `size` values (charter §4).
 * UI band (12–24) covers inline glyphs; display band (32–64) is reserved
 * for EmptyState / error / hero / picker moments. */
export const ICON_SIZE_BANDS = [12, 14, 16, 18, 20, 22, 24, 32, 40, 48, 64] as const;
export type IconSizeBand = (typeof ICON_SIZE_BANDS)[number];

/** Snap any pixel size to the nearest band; ties keep the smaller band. */
export function snapIconSize(n: number): IconSizeBand {
  // Derived sizes can become NaN or infinite when upstream dimensions are
  // missing or invalid. Keep those failures at the component's default size
  // instead of silently snapping them to the smallest glyph band.
  if (!Number.isFinite(n)) return 22;

  let best: IconSizeBand = ICON_SIZE_BANDS[0];
  for (const band of ICON_SIZE_BANDS) {
    if (Math.abs(band - n) < Math.abs(best - n)) best = band;
  }
  return best;
}
