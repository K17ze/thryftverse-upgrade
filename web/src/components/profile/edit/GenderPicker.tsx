'use client';

/**
 * GenderPicker — the mobile BottomSheetPicker port: a field-grammar row
 * that opens a Sheet listing the fixed options. 'Custom' selection is
 * handled by the parent (it reveals a free-text field).
 */

import { useState } from 'react';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { INPUT_CLASS } from '@/components/sell/SellField';

export const GENDER_OPTIONS = [
  'Prefer not to say',
  'Female',
  'Male',
  'Non-binary',
  'Custom',
] as const;

interface GenderPickerProps {
  id: string;
  /** Display text for the closed control (option label or custom text). */
  displayValue: string;
  /** Which option row reads as selected — 'Custom' for free-text values. */
  selectedOption: string;
  disabled?: boolean;
  onSelect: (option: (typeof GENDER_OPTIONS)[number]) => void;
}

export function GenderPicker({
  id,
  displayValue,
  selectedOption,
  disabled,
  onSelect,
}: GenderPickerProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="mb-1.5 flex items-baseline justify-between">
        <label htmlFor={id} className="text-caption font-medium text-text-secondary">
          Gender
        </label>
      </div>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`${INPUT_CLASS} flex items-center justify-between gap-3 text-left disabled:opacity-50`}
      >
        <span className="truncate">{displayValue}</span>
        <Icon name="chevronDown" size={16} className="shrink-0 text-text-muted" />
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Gender" maxWidth={480}>
        <div className="px-2 pb-6 pt-1">
          {GENDER_OPTIONS.map((option) => {
            const selected = option === selectedOption;
            return (
              <button
                key={option}
                type="button"
                onClick={() => {
                  onSelect(option);
                  setOpen(false);
                }}
                className={`pressable flex min-h-12 w-full items-center justify-between rounded-md px-3 text-left text-body ${
                  selected
                    ? 'font-semibold text-text-primary'
                    : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {option}
                {selected ? (
                  <Icon name="check" size={18} className="shrink-0 text-brand" />
                ) : null}
              </button>
            );
          })}
        </div>
      </Sheet>
    </>
  );
}
