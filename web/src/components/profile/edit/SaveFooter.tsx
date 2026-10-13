'use client';

/**
 * SaveFooter — the /profile/edit commit row: Save is the only accent
 * and greys until there's something to save (mobile header-save
 * parity), Cancel runs the caller's guarded exit, and the quiet meta
 * line says where the write lands.
 */

import { Button } from '@/components/ui/Button';

interface SaveFooterProps {
  /** Nothing to save, a save running, or an upload in flight. */
  disabled: boolean;
  /** In-flight save — the label reads 'Saving…'. */
  saving: boolean;
  /** Live writes reach the account; fixture writes stay on-device. */
  isLive: boolean;
  onSave: () => void;
  onCancel: () => void;
}

export function SaveFooter({
  disabled,
  saving,
  isLive,
  onSave,
  onCancel,
}: SaveFooterProps) {
  return (
    <div>
      <div className="flex gap-2 sm:flex-row-reverse sm:justify-end">
        <Button
          variant="primary"
          className="flex-1 sm:flex-none sm:px-8"
          disabled={disabled}
          onClick={onSave}
        >
          {saving ? 'Saving…' : 'Save'}
        </Button>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <p className="mt-3 text-meta text-text-muted sm:text-right">
        {isLive
          ? 'Changes save to your account and update your profile everywhere.'
          : 'Changes save to this device and update your profile everywhere in this build.'}
      </p>
    </div>
  );
}
