'use client';

/**
 * ListingScheduleSheet — the go-live picker for a listing that already
 * exists (web port of native ScheduleListingSheet, commit fc5124ae4).
 * The same schedule grammar the option module owns
 * (lib/utils/listingSchedule), mounted as its own sheet so the manage
 * and inventory surfaces can move a queued row's slot without
 * unschedule-then-recreate.
 *
 * "Immediately" is deliberately absent: POST /listings/:id/schedule
 * requires a future instant, and putting a queued row live now is not an
 * owner action — the activation sweep owns it. Every option offered is
 * a schedule the API accepts.
 *
 * Preselect matches by INSTANT, not by formatted label: the friendly
 * names ("Tomorrow") and the row's stored ISO describe the same slot in
 * two spellings, and only the instant identifies it. A slot outside the
 * offered presets (an odd time, a distant day) preselects nothing —
 * honest, rather than highlighting a label that is not the current slot.
 */

import { useEffect, useMemo, useState } from 'react';
import { Sheet } from '@/components/ui/Sheet';
import { useLocale } from '@/lib/i18n';
import { buildScheduleOptions } from '@/lib/utils/listingSchedule';

interface ListingScheduleSheetProps {
  open: boolean;
  /** The row's current go-live instant (ISO-8601) — preselects the
   *  matching option so the sheet opens on what is already promised. */
  scheduledAt?: string | null;
  /** Called with the picked instant (ISO-8601). Never ''. */
  onConfirm: (scheduledAtIso: string) => void;
  onClose: () => void;
  /** The schedule POST is in flight — options lock, nothing double-fires. */
  pending?: boolean;
}

export function ListingScheduleSheet({
  open,
  scheduledAt,
  onConfirm,
  onClose,
  pending = false,
}: ListingScheduleSheetProps) {
  const { t } = useLocale();
  // Built only while open — the option list is clock-relative ("Tonight"
  // exists only before 8 pm), so a closed sheet does no work and a
  // freshly opened one is always current.
  const options = useMemo(
    () =>
      open
        ? buildScheduleOptions({
            tonight: t('listing.manage.schedule.tonight'),
            tomorrow: t('listing.manage.schedule.tomorrow'),
          })
        : [],
    // The label strings are stable catalogue lookups; `open` is the only
    // trigger that should rebuild the clock-relative list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open],
  );

  const [selectedIso, setSelectedIso] = useState<string | null>(null);
  useEffect(() => {
    if (!open) {
      setSelectedIso(null);
      return;
    }
    setSelectedIso(
      scheduledAt && options.some((option) => option.iso === scheduledAt)
        ? scheduledAt
        : null,
    );
  }, [open, scheduledAt, options]);

  return (
    <Sheet open={open} onClose={onClose} title={t('listing.manage.reschedule')} maxWidth={480}>
      <div className="px-5 pb-6 pt-1">
        <p className="text-body text-text-secondary">
          Pick when this listing goes live. You can move the slot again
          before then.
        </p>
        <ul className="mt-4 divide-y divide-border-subtle border-y border-border-subtle">
          {options.map((option) => {
            const selected = option.iso === selectedIso;
            return (
              <li key={option.iso}>
                <button
                  type="button"
                  disabled={pending}
                  aria-pressed={selected}
                  onClick={() => onConfirm(option.iso)}
                  className={`pressable flex w-full items-center justify-between gap-3 py-3.5 text-left text-body disabled:opacity-50 ${
                    selected ? 'text-text-primary' : 'text-text-secondary'
                  }`}
                >
                  <span className="tnum">{option.label}</span>
                  {selected ? (
                    <span className="text-meta text-text-muted">Current slot</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        {pending ? (
          <p className="mt-3 text-meta text-text-muted" role="status">
            Scheduling…
          </p>
        ) : null}
      </div>
    </Sheet>
  );
}