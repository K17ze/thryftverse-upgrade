import { useSyncExternalStore } from 'react';
import {
  columnsForWidth,
  SHELL_MAX_PX,
} from '@/components/feed/masonry/useMasonryColumns';

/**
 * useResultColumns — the results/discovery grid's column count, derived
 * from the same width-anchored model as useMasonryColumns (~250px tiles
 * that densify by adding columns instead of stretching past ~280px).
 *
 * Every consumer of this hook renders beside a persistent left rail at
 * lg+ — RefinedResults' refinement rail (248–272px + gap) and the visual
 * search query column (280–320px + gap) — inside the shared 1440px
 * shell. The count therefore resolves against the results column's real
 * width, not the window: `min(viewport, shell) − rail` below the lg
 * crossing the rail doesn't exist and the feed owns the full row.
 *
 * useSyncExternalStore corrects the server guess synchronously during
 * hydration commit, so the grid lands on the right column count without
 * the post-paint reflow a useState+useEffect pair produces.
 */

/** lg+ rail + gap reserve, shared across the results surfaces this hook
 *  serves (RefinementRail 248/272 + 32px gap; visual-search query column
 *  280/320 + 32px gap — 300px is the honest middle of that band). */
const RESULTS_RAIL_RESERVE_PX = 300;
const RESULTS_RAIL_MIN_WIDTH_PX = 1024;

function resultColumnsForWidth(width: number): number {
  const content =
    Math.min(width, SHELL_MAX_PX) -
    (width >= RESULTS_RAIL_MIN_WIDTH_PX ? RESULTS_RAIL_RESERVE_PX : 0);
  return columnsForWidth(Math.max(0, content));
}

const subscribe = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

export function useResultColumns(): number {
  return useSyncExternalStore(
    subscribe,
    () => resultColumnsForWidth(window.innerWidth),
    () => 4, // server snapshot — SSR markup, corrected before first paint
  );
}
