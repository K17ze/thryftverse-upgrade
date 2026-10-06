/**
 * rovingTabindex — the one-tab-stop group grammar (WAI-APG composite
 * widget): a chip/pill row exposes a single tabbable item and Arrow /
 * Home / End keys walk the rest, wrapping at the edges. Activation stays
 * on each element's own native semantics (Enter/Space click) — filter
 * chips commit on press, not on traversal, so traversal never re-filters
 * a feed mid-arrow.
 *
 * Usage: onKeyDown={onRovingKeyDown} on the group container, mark each
 * item [data-roving-item] with tabIndex={rovingTabIndex(i, focusIndex)}
 * where focusIndex is the selected item's index (or 0 when none is).
 * The Tabs primitive keeps its own handler — it needs automatic
 * activation (arrows select), which this helper deliberately doesn't.
 */

import type { KeyboardEvent } from 'react';

/** Marks a focusable item inside a roving group. */
export const ROVING_ITEM_ATTR = 'data-roving-item';

/** tabIndex for position `index` in a group whose single tabbable item
 *  is `focusIndex`. */
export function rovingTabIndex(index: number, focusIndex: number): 0 | -1 {
  return index === focusIndex ? 0 : -1;
}

/** Group-level keydown: Arrow keys move focus to the adjacent roving
 *  item (direction-aware in RTL), Home/End jump to the edges, wrapping.
 *  Non-roving keys pass through untouched. */
export function onRovingKeyDown(e: KeyboardEvent<HTMLElement>): void {
  const items = Array.from(
    e.currentTarget.querySelectorAll<HTMLElement>(`[${ROVING_ITEM_ATTR}]`),
  );
  if (items.length === 0) return;
  const rtl = getComputedStyle(e.currentTarget).direction === 'rtl';
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const backward = rtl ? 'ArrowRight' : 'ArrowLeft';

  const current = items.indexOf(document.activeElement as HTMLElement);
  let next = -1;
  // Horizontal groups only move on Left/Right — ArrowUp/ArrowDown fall
  // through to page scroll (APG horizontal-composite grammar).
  if (e.key === forward) {
    next = (current + 1) % items.length;
  } else if (e.key === backward) {
    // current is -1 when focus sits outside the row — step back to the
    // last item rather than skipping to length-2.
    next = current <= 0 ? items.length - 1 : current - 1;
  } else if (e.key === 'Home') {
    next = 0;
  } else if (e.key === 'End') {
    next = items.length - 1;
  } else {
    return;
  }
  e.preventDefault();
  items[next]?.focus();
}
