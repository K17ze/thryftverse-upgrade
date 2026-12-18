import React from 'react';
import { BottomSheetPicker } from '../BottomSheetPicker';
import { buildScheduleOptions } from '../sell/SellPublishMetaSection';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface ScheduleListingSheetProps {
  visible: boolean;
  /** The row's current go-live instant (ISO-8601) — preselects the matching
   *  option so the sheet opens on what is already promised. */
  scheduledAt?: string | null;
  /** Called with the picked instant (ISO-8601). Never '' — see below. */
  onConfirm: (scheduledAtIso: string) => void;
  onDismiss: () => void;
}

/**
 * The go-live picker for a listing that already exists — the same schedule
 * grammar the Sell composer's schedule row uses (buildScheduleOptions owns
 * the option list and the 21-day cap), mounted as its own sheet so the
 * manage and inventory surfaces can move a queued row's slot without
 * unschedule-then-recreate.
 *
 * "Immediately" is deliberately absent: POST /listings/:id/schedule
 * requires a future instant (validateScheduledAt), and putting a queued
 * row live now is not an owner action — the activation sweep owns it. The
 * picker offers future slots only, so every pick is a schedule the API
 * accepts.
 */
export function ScheduleListingSheet({
  visible,
  scheduledAt,
  onConfirm,
  onDismiss,
}: ScheduleListingSheetProps) {
  const { t: tSell } = useAppTranslation('sell');
  const { t: tl } = useAppTranslation('listing');

  // Built only while open — the option list is clock-relative ("Tonight"
  // exists only before 8 pm), so a closed sheet does no work and a freshly
  // opened one is always current.
  const options = visible
    ? buildScheduleOptions({
        immediately: tSell('progress.schedule.immediately'),
        tonight: tSell('progress.schedule.tonight'),
        tomorrow: tSell('progress.schedule.tomorrow'),
      }).filter((option) => option.iso !== '')
    : [];

  // Preselect by INSTANT, not by formatted label: the friendly names
  // ("Tomorrow, 10 am") and the row's stored ISO describe the same slot in
  // two spellings, and only the instant identifies it. A slot outside the
  // offered presets (an odd time, a distant day) preselects nothing —
  // honest, rather than highlighting a label that is not the current slot.
  const selectedValue = scheduledAt
    ? options.find((option) => option.iso === scheduledAt)?.label
    : undefined;

  return (
    <BottomSheetPicker
      visible={visible}
      onClose={onDismiss}
      title={tl('manage.reschedule')}
      options={options.map((option) => option.label)}
      selectedValue={selectedValue}
      searchable
      onSelect={(picked) => {
        const match = options.find((option) => option.label === picked);
        if (match) onConfirm(match.iso);
      }}
    />
  );
}