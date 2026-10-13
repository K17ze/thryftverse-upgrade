'use client';

/**
 * /seller-hub/bulk — multi-item bulk listing (mobile BulkListingScreen
 * parity). A flat draft grid: each row owns its validation state, publish
 * runs item-by-item with per-row progress — a partial batch is a truthful
 * outcome, never silently rolled back. The draft batch and the publish
 * run live in useBulkPublishWorkflow; this file orchestrates the sheet
 * and clear-confirm UI state around it.
 */

import { useState } from 'react';
import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { BulkDraftGrid } from '@/components/seller/bulk/BulkDraftGrid';
import { BulkDraftSheet } from '@/components/seller/bulk/BulkDraftSheet';
import {
  newBulkDraft,
  type BulkDraftItem,
} from '@/components/seller/bulk/bulkListingModel';
import { useBulkPublishWorkflow } from '@/components/seller/bulk/useBulkPublishWorkflow';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Sheet } from '@/components/ui/Sheet';
import { useFulfilmentCounts } from '@/lib/hooks/seller-queries';
import { DATA_MODE } from '@/lib/api/client';

export default function BulkListPage() {
  const counts = useFulfilmentCounts();
  const w = useBulkPublishWorkflow();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<BulkDraftItem | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const openAdd = () => {
    // The temp row is minted on open — a stable identity the sheet can
    // hold across re-renders instead of a fresh object per render.
    setEditing(newBulkDraft());
    setSheetOpen(true);
  };

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-screen-title text-text-primary">Bulk list</h1>
        {w.items.length ? (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={w.publishing}
            className="pressable inline-flex h-11 items-center rounded-md px-3 text-caption font-medium text-danger-text hover:bg-danger-subtle disabled:opacity-50"
          >
            Clear all
          </button>
        ) : null}
      </div>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      {w.items.length === 0 ? (
        <EmptyState
          icon="layers"
          title="Batch your items"
          subtitle="Add pieces one by one, check them all, publish in a single run."
          actionLabel="Add first item"
          onAction={openAdd}
        />
      ) : (
        <>
          {/* Run bar — counts are the grid's truth; publish only touches
              rows whose validation earned 'ready'. */}
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="tnum text-meta text-text-secondary">
              {w.items.length} item{w.items.length === 1 ? '' : 's'} · {w.readyCount} ready
              {w.publishedCount ? ` · ${w.publishedCount} published` : ''}
            </p>
            <span className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={openAdd} disabled={w.publishing}>
                Add item
              </Button>
              <Button
                variant="quiet"
                size="sm"
                onClick={w.validateAll}
                disabled={w.publishing || !w.items.some((i) => i.status !== 'published')}
              >
                Check all
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => void w.publishAll()}
                disabled={w.publishing || !w.items.some((i) => i.status !== 'published' && i.status !== 'publishing')}
                aria-busy={w.publishing}
              >
                {w.publishing ? 'Publishing…' : 'Publish all ready'}
              </Button>
            </span>
          </div>

          {/* Per-run progress — real items completed, not a spinner. */}
          {w.progress ? (
            <div className="mt-3" role="status" aria-live="polite">
              <p className="tnum text-meta text-text-muted">
                {w.progress.done === w.progress.total
                  ? `Done — ${w.progress.total} processed`
                  : `Publishing ${w.progress.done + 1 > w.progress.total ? w.progress.total : w.progress.done + 1} of ${w.progress.total}…`}
              </p>
              <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-surface-alt">
                <div
                  className="h-full rounded-full bg-brand transition-[width]"
                  style={{ width: `${(w.progress.done / Math.max(1, w.progress.total)) * 100}%` }}
                />
              </div>
            </div>
          ) : null}

          <div className="mt-3">
            <BulkDraftGrid
              items={w.items}
              publishing={w.publishing}
              onEdit={(item) => {
                setEditing(item);
                setSheetOpen(true);
              }}
              onRemove={w.removeDraft}
            />
          </div>

          <p className="mt-3 text-meta text-text-muted">
            {DATA_MODE === 'live'
              ? 'Each item publishes through the same endpoint as the single-item flow.'
              : 'Demo mode — published items land on your shelf on this device.'}
          </p>
        </>
      )}

      <BulkDraftSheet
        open={sheetOpen}
        draft={editing}
        onSave={w.saveDraft}
        onClose={() => setSheetOpen(false)}
      />

      <Sheet
        open={confirmClear}
        onClose={() => setConfirmClear(false)}
        title="Clear all items?"
        maxWidth={400}
      >
        <div className="px-5 py-5">
          <p className="text-body text-text-secondary">
            {w.items.filter((i) => i.status !== 'published').length} unpublished item
            {w.items.filter((i) => i.status !== 'published').length === 1 ? '' : 's'} will be
            discarded. Published listings stay on your shelf.
          </p>
          <div className="mt-6 flex justify-end gap-2">
            <Button variant="quiet" size="md" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="md"
              onClick={() => {
                w.clearUnpublished();
                setConfirmClear(false);
              }}
            >
              Clear items
            </Button>
          </div>
        </div>
      </Sheet>
      {w.wall}
    </div>
  );
}
