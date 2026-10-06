'use client';

/**
 * BulkActionBar — the selection command surface for the listing table.
 * Renders only once a selection exists: the select-all checkbox now
 * lives in the table's first column header (canonical grammar), so this
 * bar carries just the count and the eligible-scoped commands. The old
 * aria-hidden visual column header is gone — the table renders a real
 * thead.
 */

interface BulkActionBarProps {
  selectedCount: number;
  bulkPending: boolean;
  onBulkEdit?: () => void;
  onBulkPause?: () => void;
  onBulkResume?: () => void;
  onBulkDelete?: () => void;
  /** Offer-to-likers is per-listing — the bar surfaces it only when the
   *  selection holds exactly one eligible row. */
  onOfferToLikers?: () => void;
  eligibleEditCount: number;
  eligiblePauseCount: number;
  eligibleResumeCount: number;
  eligibleDeleteCount: number;
  eligibleOfferCount: number;
}

export function BulkActionBar({
  selectedCount,
  bulkPending,
  onBulkEdit,
  onBulkPause,
  onBulkResume,
  onBulkDelete,
  onOfferToLikers,
  eligibleEditCount,
  eligiblePauseCount,
  eligibleResumeCount,
  eligibleDeleteCount,
  eligibleOfferCount,
}: BulkActionBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-2">
      <span className="tnum text-caption font-medium text-text-primary">
        {selectedCount} selected
      </span>
      <span className="flex items-center gap-0.5" role="group" aria-label="Bulk actions">
        {onBulkEdit && eligibleEditCount > 0 ? (
          <button
            type="button"
            disabled={bulkPending}
            onClick={onBulkEdit}
            className="pressable relative inline-flex h-8 items-center rounded-md px-2.5 text-caption font-medium text-text-primary after:absolute after:-inset-y-1.5 after:content-[''] hover:bg-surface-alt disabled:opacity-50"
          >
            Edit {eligibleEditCount}
          </button>
        ) : null}
        {eligiblePauseCount > 0 && onBulkPause ? (
          <button
            type="button"
            disabled={bulkPending}
            onClick={onBulkPause}
            className="pressable relative inline-flex h-8 items-center rounded-md px-2.5 text-caption font-medium text-text-primary after:absolute after:-inset-y-1.5 after:content-[''] hover:bg-surface-alt disabled:opacity-50"
          >
            Pause {eligiblePauseCount}
          </button>
        ) : null}
        {eligibleResumeCount > 0 && onBulkResume ? (
          <button
            type="button"
            disabled={bulkPending}
            onClick={onBulkResume}
            className="pressable relative inline-flex h-8 items-center rounded-md px-2.5 text-caption font-medium text-text-primary after:absolute after:-inset-y-1.5 after:content-[''] hover:bg-surface-alt disabled:opacity-50"
          >
            Resume {eligibleResumeCount}
          </button>
        ) : null}
        {eligibleOfferCount === 1 && onOfferToLikers ? (
          <button
            type="button"
            disabled={bulkPending}
            onClick={onOfferToLikers}
            className="pressable relative inline-flex h-8 items-center rounded-md px-2.5 text-caption font-medium text-text-primary after:absolute after:-inset-y-1.5 after:content-[''] hover:bg-surface-alt disabled:opacity-50"
          >
            Send offer to likers
          </button>
        ) : null}
        {eligibleDeleteCount > 0 && onBulkDelete ? (
          <button
            type="button"
            disabled={bulkPending}
            onClick={onBulkDelete}
            className="pressable relative inline-flex h-8 items-center rounded-md px-2.5 text-caption font-medium text-danger-text after:absolute after:-inset-y-1.5 after:content-[''] hover:bg-danger-subtle disabled:opacity-50"
          >
            Delete {eligibleDeleteCount}
          </button>
        ) : null}
      </span>
    </div>
  );
}
