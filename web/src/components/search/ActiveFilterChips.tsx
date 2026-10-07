'use client';

/**
 * ActiveFilterChips — the applied-filters overview: a horizontally
 * scrollable row of removable chips, one per user-applied constraint,
 * in fixed facet-group order (see useResultsChips — group position
 * never reshuffles when a neighbour is removed). Behavioural contract:
 *
 * - Each chip removes exactly one constraint; the write goes through
 *   the URL-owned filter set, so the facet control that set it unticks
 *   in the same render.
 * - Reset rule (eBay): "Clear all" renders only when two or more
 *   filters are active. A single constraint is removed by its own chip
 *   — a bulk action beside it is noise, not a shortcut.
 * - "Clear all" is a separate control pinned at the row's end — a
 *   sibling of the chip list, never an item in its reading order.
 * - Keyboard removal keeps focus in the surface: the removed chip's
 *   slot hands focus to the chip that slid into it; the last chip (or
 *   Clear all) hands it to the host's fallback via onChipsEmptied.
 * - The row collapses on a grid-rows transition instead of unmounting,
 *   so the results below ease up rather than jump when it empties.
 */

import { useLayoutEffect, useRef } from 'react';
import { OutlineChip } from './OutlineChip';

export interface ResultsChip {
  key: string;
  label: string;
  /** Colour chips carry the vocabulary swatch. */
  swatch?: string;
  /** Facet-group context appended to the label inside the chip-text node
   *  the remove button's aria-describedby reads — screen readers hear
   *  e.g. "M — size filter" while the visible chip stays terse. */
  context?: string;
  onRemove: () => void;
}

interface ActiveFilterChipsProps {
  chips: ResultsChip[];
  onClearAll: () => void;
  /** Focus landing when the last chip unmounts — the host points this at
   *  a stable nearby region (the results toolbar). */
  onChipsEmptied?: () => void;
}

export function ActiveFilterChips({
  chips,
  onClearAll,
  onChipsEmptied,
}: ActiveFilterChipsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  // Index of the control that asked for removal — after the URL write
  // lands and the chips re-derive, the layout effect hands focus to
  // whatever slid into that slot, so a keyboard user never drops to
  // <body> mid-refinement.
  const pendingFocus = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (pendingFocus.current === null) return;
    const index = pendingFocus.current;
    pendingFocus.current = null;
    const buttons = listRef.current?.querySelectorAll('button');
    if (buttons && buttons.length > 0) {
      buttons[Math.min(index, buttons.length - 1)].focus();
    } else {
      onChipsEmptied?.();
    }
  }, [chips, onChipsEmptied]);

  const open = chips.length > 0;

  return (
    <div
      className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
        open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
      }`}
    >
      <div className="min-h-0 overflow-hidden">
        {open ? (
          <div className="-mt-0.5 flex items-center gap-1.5 px-4 pb-2.5 sm:px-6">
            <div
              ref={listRef}
              role="list"
              aria-label="Active filters"
              className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto"
            >
              {chips.map((chip, i) => (
                <div key={chip.key} role="listitem" className="shrink-0">
                  {/* OutlineChip removable-token mode: its label node is
                      what the remove button's aria-describedby reads, so
                      the swatch stays aria-hidden and the facet context
                      rides inside the same described node as sr-only —
                      AT still hears which filter group a bare value like
                      "Good" belongs to. The index records which control
                      asked for removal so the layout effect hands focus
                      to whatever slid into that slot. */}
                  <OutlineChip
                    onRemove={() => {
                      pendingFocus.current = i;
                      chip.onRemove();
                    }}
                  >
                    {chip.swatch ? (
                      <span
                        aria-hidden
                        className="mr-1 inline-block h-3 w-3 rounded-full border border-border align-middle"
                        style={{ backgroundColor: chip.swatch }}
                      />
                    ) : null}
                    {chip.label}
                    {chip.context ? (
                      <span className="sr-only"> — {chip.context}</span>
                    ) : null}
                  </OutlineChip>
                </div>
              ))}
            </div>
            {/* Outside the list's reading order — a distinct bulk action,
                not another removable constraint. Stays pinned while the
                chips scroll on narrow viewports. Exists only when two or
                more filters are active (eBay reset rule — a lone chip
                removes itself). */}
            {chips.length > 1 ? (
              <button
                type="button"
                onClick={() => {
                  pendingFocus.current = chips.length;
                  onClearAll();
                }}
                className="pressable h-8 shrink-0 px-1 text-caption font-semibold text-text-secondary hover:text-text-primary"
              >
                Clear all
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
