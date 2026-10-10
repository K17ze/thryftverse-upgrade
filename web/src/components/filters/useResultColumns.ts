import { useSyncExternalStore } from 'react';
import {
  columnsForWidth,
  RESULTS_TILE_TARGET_PX,
  SHELL_MAX_PX,
} from '@/components/feed/masonry/useMasonryColumns';

/**
 * useResultColumns — the scoped commerce grid's column count: /browse,
 * /search and visual search. It shares the width-anchored model with
 * useMasonryColumns but not its target, because it is not the same
 * surface. This grid is the thing a shopper scans to decide, and the
 * measured contract for that surface is 4 tiles per row at 1440 on a
 * 16–24px gutter inside a ~1200px content column, 2-up at 390 (see
 * uiux-parity §2.6/§3). At the shared 250 target this grid rendered 5-up
 * at 214px at 1440 — denser than every benchmark measured here and
 * narrow enough to force the tile's own caption to truncate (wave B1
 * measured 5 text rows in a 214px tile).
 *
 * The reserve is unchanged and still honest: every consumer of this hook
 * renders beside a persistent left rail at lg+ — RefinedResults'
 * refinement rail (248–272px + gap) and the visual search query column
 * (280–320px + gap) — inside the shared 1440px shell. The count resolves
 * against the results column's real width, not the window; below the lg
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
  return columnsForWidth(Math.max(0, content), RESULTS_TILE_TARGET_PX);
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
