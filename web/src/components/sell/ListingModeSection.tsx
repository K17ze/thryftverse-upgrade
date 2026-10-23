'use client';

/**
 * ListingModeSection — the compose-time selling-format selector.
 * Web port of the mobile ListingModeSelector (frontend/src/components/
 * listing/ListingModeSelector.tsx): progressive disclosure, not three
 * equal tabs — a compact "Selling format" row expands to the three
 * formats, each carrying the native copy verbatim.
 *
 * Web keeps the auction and Co-Own fields in their own create flows, so
 * this selector doesn't collect them: the draft carries the mode and
 * publish hands off — the item lists first, then routes onward to
 * /auctions/create or /co-own/create (the native publish → CreateAuction /
 * CreateCoOwn shape). Rendered only while composing — editing an existing
 * listing never changes its format.
 */

import { useState } from 'react';
import { RadioMark } from '@/components/ui/CheckMark';
import { Icon } from '@/components/ui/Icon';
import {
  LISTING_MODES,
  listingModeOption,
  type SellDraft,
} from './constants';

interface ListingModeSectionProps {
  draft: SellDraft;
  update: (patch: Partial<SellDraft>) => void;
}

export function ListingModeSection({ draft, update }: ListingModeSectionProps) {
  const [open, setOpen] = useState(false);
  const active = listingModeOption(draft.listingMode);

  return (
    <div className="pb-8">
      {/* Compact disclosure row — labeled value with a Change affordance,
          the same grammar the mobile row uses. */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="sell-format-options"
        aria-label={`Selling format: ${active.label}. Tap to change.`}
        className="pressable flex w-full items-center justify-between gap-4 py-2 text-left"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <Icon name={active.icon} size={18} className="shrink-0 text-text-secondary" />
          <span className="min-w-0">
            <span className="block text-meta uppercase tracking-wide text-text-muted">
              Selling format
            </span>
            <span className="block text-body font-semibold text-text-primary">
              {active.label}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-caption font-medium text-text-secondary">
          {open ? 'Close' : 'Change'}
          <Icon
            name={open ? 'chevronUp' : 'forward'}
            size={14}
            className="text-text-muted"
          />
        </span>
      </button>

      {/* Mode description + the onward-flow note — the honest order of
          operations: the listing must exist before an auction or Co-Own
          can be built on it. */}
      <p className="mt-1 text-caption text-text-muted">
        {active.description}
        {draft.listingMode !== 'sell_now'
          ? ` Publish lists the item first, then continues to ${active.label} setup.`
          : ''}
      </p>

      {open ? (
        <div
          id="sell-format-options"
          role="radiogroup"
          aria-label="Selling format"
          className="mt-3 grid gap-2"
        >
          {LISTING_MODES.map((mode) => {
            const selected = draft.listingMode === mode.key;
            return (
              <button
                key={mode.key}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => {
                  update({ listingMode: mode.key });
                  setOpen(false);
                }}
                className={`pressable flex items-start justify-between gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${
                  selected
                    ? 'border-text-primary bg-surface-alt'
                    : 'border-border hover:border-text-muted'
                }`}
              >
                <span className="flex items-start gap-3">
                  <Icon
                    name={mode.icon}
                    size={20}
                    className={`mt-0.5 shrink-0 ${selected ? 'text-text-primary' : 'text-text-muted'}`}
                  />
                  <span>
                    <span className="block text-body font-medium text-text-primary">
                      {mode.label}
                    </span>
                    <span className="mt-0.5 block text-caption text-text-muted">
                      {mode.description}
                    </span>
                  </span>
                </span>
                <RadioMark checked={selected} className="mt-0.5" />
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
