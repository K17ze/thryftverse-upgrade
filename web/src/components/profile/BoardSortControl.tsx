'use client';

/**
 * BoardSortControl — sort trigger + option sheet for board grids
 * (Custom / Newest / A–Z). Same grammar as ClosetSortControl, scoped to
 * the Pinterest board-order set. The choice persists via boardPrefs.
 */

import { useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Chip } from '@/components/ui/Chip';
import { Icon } from '@/components/ui/Icon';
import { BOARD_SORT_OPTIONS, useBoardPrefs } from './boardPrefs';

export function BoardSortControl() {
  const [open, setOpen] = useState(false);
  const value = useBoardPrefs((s) => s.sort);
  const setSort = useBoardPrefs((s) => s.setSort);
  const current =
    BOARD_SORT_OPTIONS.find((o) => o.value === value) ?? BOARD_SORT_OPTIONS[0];

  return (
    <>
      {/* Same thin-outline chip grammar as the rail it sits beside
          (Vinted "Sort by ⌄" parity — the chevron carries the dropdown
          meaning). */}
      <Chip
        icon="sort"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Sort boards, currently ${current.label}`}
      >
        {current.label}
        <Icon name="chevronDown" size={14} className="text-text-muted" />
      </Chip>

      <Sheet open={open} onClose={() => setOpen(false)} title="Sort boards" maxWidth={400}>
        <ul className="py-2">
          {BOARD_SORT_OPTIONS.map((o) => {
            const active = o.value === value;
            return (
              <li key={o.value}>
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setSort(o.value);
                    setOpen(false);
                  }}
                  className="pressable flex h-12 w-full items-center justify-between px-5 text-left hover:bg-surface-alt"
                >
                  <span
                    className={`text-body-emphasis ${
                      active
                        ? 'font-semibold text-text-primary'
                        : 'text-text-secondary'
                    }`}
                  >
                    {o.label}
                  </span>
                  {active ? (
                    <Icon name="check" size={18} className="text-brand" />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </Sheet>
    </>
  );
}
