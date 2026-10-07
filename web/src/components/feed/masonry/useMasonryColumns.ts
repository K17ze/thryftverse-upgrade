'use client';

import { useSyncExternalStore } from 'react';

/**
 * Responsive column count — width-anchored (Pinterest Gestalt grammar):
 * density scales by adding/removing columns so a tile stays ≈250px on
 * any viewport, never by stretching tiles. `round` keeps the rendered
 * width inside ~[210, 292]px across the count swing — close enough to
 * the 236–260px target band that tiles read constant at every size.
 * `min 2` holds the commerce 2-up on phones.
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

export function columnsForWidth(width: number): number {
  return Math.max(2, Math.round(width / TILE_COLUMN_TARGET_PX));
}

const subscribeToResize = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

export function useMasonryColumns(reservedPx = 0): number {
  return useSyncExternalStore(
    subscribeToResize,
    () =>
      columnsForWidth(
        Math.max(0, Math.min(window.innerWidth, SHELL_MAX_PX) - reservedPx),
      ),
    () => 4, // server snapshot — SSR markup, corrected before first paint
  );
}
