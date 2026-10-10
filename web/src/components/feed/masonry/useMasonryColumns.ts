'use client';

import { useSyncExternalStore } from 'react';

/**
 * Responsive column count — width-anchored (Pinterest Gestalt grammar):
 * density scales by adding/removing columns so a tile stays at its
 * surface's target on any viewport, never by stretching tiles. `round`
 * keeps the rendered width inside ~[210, 292]px across the count swing —
 * close enough to the 236–260px band the curated surfaces target. Scoped
 * commerce grids use RESULTS_TILE_TARGET_PX instead (see below); the two
 * surfaces were the same number until the design-language register
 * measured them against the benchmarks. `min 2` holds the commerce 2-up
 * on phones.
 *
 * The count used to snap at the Tailwind breakpoints (2/3/4/5/6 at
 * 768/1024/1280/1536) and freeze at 6 — the width model reproduces
 * those counts at the same widths (they were already ~250px-anchored
 * inside the 1440 shell) and keeps tracking past 1536 instead of
 * widening tiles. The hook still measures the *window*, not the grid —
 * the count must resolve before mount for SSR/hydration parity — so it
 * clamps at the app shell (--container-shell 1440px) every masonry
 * surface shares, and railed surfaces pass `reservedPx` for their
 * sidebar. A narrower container still drifts under target by its own
 * padding — the honest bound of a pre-mount count.
 */
export const TILE_COLUMN_TARGET_PX = 250;
export const SHELL_MAX_PX = 1440;

/** The width a tile is never allowed to stretch past, whatever target a
 *  surface asks for. `round` can land as high as ~1.17× the target
 *  (a ratio of n+0.49 renders at (n+0.49)/n × target), which stays
 *  inside the documented ~[210, 292]px band at 250 and does not at
 *  288 — so the ceiling is stated as a rule instead of being a
 *  side-effect of one number. Adding a column is always allowed;
 *  stretching a tile past this width is not. */
export const MAX_TILE_PX = 292;

/**
 * The second target the design-language register asks for (D11): a
 * discovery/curated rail and a scoped commerce result grid are not the
 * same surface and never had different numbers — both read 250.
 *
 * 288 is not a taste value. The measured contract for a commerce grid is
 * 4 tiles per row inside a ~1200px content column on a 16px gutter
 * (uiux-parity harvest §2.6/§3: Vinted renders 4-up at 235.25px tiles in
 * a 941px row; eBay's page grid caps at 1584px with 16px gutters), so
 * (1200 − 3×16) ÷ 4 = 288px. The same target keeps the ladder honest at
 * the other widths the results surfaces actually run at: 390 → 2-up at
 * 187px (the measured benchmark mobile band is 167–189px), 1024 → 3-up
 * at 235px, 1440 → 4-up at 269px after the gap. The curated side stays
 * 250: 6-up is what Depop and Etsy reserve for curated rails, and a
 * related-items wall is a curated rail.
 */
export const RESULTS_TILE_TARGET_PX = 288;

export function columnsForWidth(
  width: number,
  targetPx: number = TILE_COLUMN_TARGET_PX,
): number {
  /* Whichever asks for more columns wins: the surface's target, or the
     rule that no tile renders wider than MAX_TILE_PX. */
  return Math.max(2, Math.round(width / targetPx), Math.ceil(width / MAX_TILE_PX));
}

const subscribeToResize = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

export function useMasonryColumns(
  reservedPx = 0,
  targetPx: number = TILE_COLUMN_TARGET_PX,
): number {
  return useSyncExternalStore(
    subscribeToResize,
    () =>
      columnsForWidth(
        Math.max(0, Math.min(window.innerWidth, SHELL_MAX_PX) - reservedPx),
        targetPx,
      ),
    () => 4, // server snapshot — SSR markup, corrected before first paint
  );
}
