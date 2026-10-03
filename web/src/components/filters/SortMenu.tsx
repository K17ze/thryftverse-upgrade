'use client';

/**
 * SortMenu — compact trigger + option sheet. One sort grammar across
 * search, category and browse surfaces.
 */

import { useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { Icon } from '@/components/ui/Icon';
import { SORT_OPTIONS, type SortKey } from './filterTypes';

interface SortMenuProps {
  value: SortKey;
  onChange: (key: SortKey) => void;
}

export function SortMenu({ value, onChange }: SortMenuProps) {
  const [open, setOpen] = useState(false);
  const current = SORT_OPTIONS.find((o) => o.value === value) ?? SORT_OPTIONS[0];

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`Sort results, currently ${current.label}`}
        className="pressable inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-surface-alt px-3.5 text-caption font-semibold text-text-primary hover:bg-surface-raised"
      >
        <Icon name="sort" size={16} />
        {current.label}
        <Icon name="chevronDown" size={14} className="text-text-muted" />
      </button>

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Sort by"
        maxWidth={400}
      >
        {/* Single-select option list — listbox/option semantics (one
            checked choice), matching SortDropdown's desktop pattern. */}
        <ul role="listbox" aria-label="Sort results" className="py-2">
          {SORT_OPTIONS.map((o) => {
            const active = o.value === value;
            return (
              <li key={o.value} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(o.value);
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
