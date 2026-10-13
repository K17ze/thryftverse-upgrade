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
 *
 * Tablists (role="tablist") run the other APG mode — automatic
 * activation, where an arrow press selects AND focuses — through
 * onTablistKeyDown below, which ui/Tabs, HomeControlBar's mode pair
 * and NotificationsFilterRail all share.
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

/** Automatic-activation tablist keymap (WAI-APG tabs pattern): arrows
 *  move selection AND focus — ArrowRight/Down forward, ArrowLeft/Up
 *  back — Home/End jump to the edges, wrapping. Direction-aware in
 *  RTL for horizontal tablists; 'vertical' maps Left/Right to Up/Down
 *  (APG lets either axis drive a single-orientation list). onSelect
 *  receives the key of the tab that just took focus. */
export function onTablistKeyDown<T extends string>(
  e: KeyboardEvent<HTMLElement>,
  tabs: readonly { key: T }[],
  active: T,
  onSelect: (key: T) => void,
  orientation: 'horizontal' | 'vertical' = 'horizontal',
): void {
  if (tabs.length === 0) return;
  const current = tabs.findIndex((t) => t.key === active);
  const rtl =
    orientation === 'horizontal' &&
    getComputedStyle(e.currentTarget).direction === 'rtl';
  const forward = rtl ? 'ArrowLeft' : 'ArrowRight';
  const backward = rtl ? 'ArrowRight' : 'ArrowLeft';
  let next = -1;
  if (e.key === forward || e.key === 'ArrowDown') {
    next = (current + 1) % tabs.length;
  } else if (e.key === backward || e.key === 'ArrowUp') {
    // current is -1 when a non-tab selection owns the view — back
    // should land on the last tab, not skip to length-2.
    next = current <= 0 ? tabs.length - 1 : current - 1;
  } else if (e.key === 'Home') {
    next = 0;
  } else if (e.key === 'End') {
    next = tabs.length - 1;
  } else {
    return;
  }
  e.preventDefault();
  const tab = tabs[next];
  if (!tab) return;
  onSelect(tab.key);
  e.currentTarget
    .querySelectorAll<HTMLElement>('[role="tab"]')
    [next]?.focus();
}
