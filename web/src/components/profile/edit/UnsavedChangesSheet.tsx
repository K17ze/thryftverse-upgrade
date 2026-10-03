'use client';

/**
 * UnsavedChangesSheet — the mobile ConfirmationSheet port for the
 * dirty-navigation guard: one honest confirm before edits are thrown
 * away. 'Discard' is the separated destructive action.
 */

import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';

interface UnsavedChangesSheetProps {
  open: boolean;
  onStay: () => void;
  onDiscard: () => void;
}

export function UnsavedChangesSheet({ open, onStay, onDiscard }: UnsavedChangesSheetProps) {
  return (
    <Sheet open={open} onClose={onStay} title="Unsaved changes" maxWidth={440}>
      <div className="px-5 pb-6 pt-4">
        <p className="text-body text-text-secondary">Discard your changes and go back?</p>
        <div className="mt-5 flex gap-2 sm:flex-row-reverse">
          <Button variant="danger" className="flex-1 sm:flex-none" onClick={onDiscard}>
            Discard
          </Button>
          <Button variant="secondary" className="flex-1 sm:flex-none" onClick={onStay}>
            Keep editing
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
