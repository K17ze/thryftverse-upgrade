'use client';

/**
 * ListingManagementTable — the management list for /seller-hub/listings,
 * now a real MIND-pattern table (ui/DataTable): thead/tbody semantics,
 * scope-linked headers, numeric column grammar, a keyboard-scrollable
 * group region when it overflows, and the select-all checkbox in the
 * first column header (canonical selection grammar).
 *
 * Columns: select (multi-select checkbox), item (row header — thumb,
 * title, the meta line that absorbs folded columns on small screens),
 * stats (the per-listing stats-sheet entry), status, price, actions —
 * Bump (24h cooldown, honest countdown), Edit, Pause/Resume, Mark sold /
 * Relist, View. Drafts carry the mobile grammar: a "Needs: …"
 * completeness line, an "Imported" badge for catalog-import rows,
 * Resume and a confirmed Delete. Live rows flag missing discovery
 * fields (brand/size/…) the way mobile does. Destructive/state-changing
 * actions confirm through a Sheet, mirroring the mobile
 * ConfirmationSheet.
 *
 * Multi-select: the header cell's checkbox selects the visible slice;
 * once anything is selected the bulk bar offers Pause / Resume / Delete
 * scoped to what the command can legitimately touch (bulkEligible) —
 * skipped rows are reported, never silently dropped. A single eligible
 * selection also surfaces "Send offer to likers" (eBay offers-to-buyers
 * grammar) through the per-listing OfferToLikersSheet.
 */

import { useEffect, useMemo, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Skeleton } from '@/components/ui/Skeleton';
import {
  bulkDeletable,
  bulkEditable,
  bulkEligible,
  bulkOfferable,
  type ManagedListingRow,
} from './listingManagementModel';
import { BulkActionBar } from './table/BulkActionBar';
import {
  ListingActionsCell,
  ListingItemCell,
  ListingPriceCell,
  ListingSelectCell,
  ListingStatsCell,
  ListingStatusCell,
} from './table/ListingManagementRow';
import { ListingConfirmSheet, type ConfirmTarget } from './table/ListingConfirmSheet';
import { OfferToLikersSheet } from './OfferToLikersSheet';
import { RowCheckbox } from './table/RowCheckbox';

export { RowCheckbox } from './table/RowCheckbox';
export { BulkActionBar } from './table/BulkActionBar';
export { ListingConfirmSheet, type ConfirmTarget } from './table/ListingConfirmSheet';

const TICK_MS = 30_000;

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), TICK_MS);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

export function ListingManagementTable({
  rows,
  bumps,
  selectedIds,
  onToggleSelected,
  onToggleSelectAll,
  bulkPending,
  onBulkCommand,
  onBulkDelete,
  onBulkEdit,
  onBump,
  onOfferSettings,
  onMarkSold,
  onDeleteDraft,
  onRelist,
  onResume,
  onUnschedule,
  onReschedule,
  onViewStats,
  isLoading = false,
}: {
  rows: ManagedListingRow[];
  /** Persisted last-bump timestamps (post-hydration values). */
  bumps: Record<string, string>;
  /** Multi-select state owned by the page. */
  selectedIds: ReadonlySet<string>;
  onToggleSelected: (row: ManagedListingRow) => void;
  /** Toggles selection across the visible slice (`rows`). */
  onToggleSelectAll: () => void;
  bulkPending: boolean;
  /** Pause/resume — the table passes only the eligible subset. */
  onBulkCommand: (command: 'pause' | 'resume', rows: ManagedListingRow[]) => void;
  /** Confirmed delete — the full deletable selection (drafts included;
   *  the page routes them through their own stores). */
  onBulkDelete: (rows: ManagedListingRow[]) => void;
  /** Opens the bulk-edit sheet with the editable subset of the selection. */
  onBulkEdit?: (rows: ManagedListingRow[]) => void;
  /** Absent when the backend has no bump mechanic (live mode). */
  onBump?: (row: ManagedListingRow) => void;
  /** Per-listing offer rules — absent outside live mode (the fixture overlay
   *  has no offer-rule persistence), so no dead affordance. */
  onOfferSettings?: (row: ManagedListingRow) => void;
  onMarkSold: (row: ManagedListingRow) => void;
  onDeleteDraft: (row: ManagedListingRow) => void;
  /** Absent in live mode — 'sold' is terminal; relisting can't run. */
  onRelist?: (row: ManagedListingRow) => void;
  onResume: (row: ManagedListingRow) => void;
  /** The only verb a queued listing accepts — see backend/api/src/routes/listingLifecycle.ts. */
  onUnschedule: (row: ManagedListingRow) => void;
  /** Opens the go-live picker for a queued row (the page hosts the sheet
   *  and the schedule mutation) — absent in fixture mode. */
  onReschedule?: (row: ManagedListingRow) => void;
  onViewStats: (row: ManagedListingRow) => void;
  /** Renders column-geometry skeleton rows and inerts the region —
   *  for surfaces that gate loading inside the table rather than at
   *  the page level. */
  isLoading?: boolean;
}) {
  const now = useNow();
  const [target, setTarget] = useState<ConfirmTarget | null>(null);
  // Per-listing offer sheet — the liker blast has no batch contract, so
  // the bulk bar enables it only when exactly one eligible row is picked.
  const [offerRow, setOfferRow] = useState<ManagedListingRow | null>(null);

  const selectedRows = useMemo(
    () => rows.filter((r) => selectedIds.has(r.listing.id)),
    [rows, selectedIds],
  );
  const allSelected = rows.length > 0 && selectedRows.length === rows.length;
  const someSelected = selectedRows.length > 0;
  const eligible = useMemo(
    () => ({
      pause: selectedRows.filter((r) => bulkEligible(r, 'pause')),
      resume: selectedRows.filter((r) => bulkEligible(r, 'resume')),
      delete: selectedRows.filter(bulkDeletable),
      edit: selectedRows.filter(bulkEditable),
      offer: selectedRows.filter(bulkOfferable),
    }),
    [selectedRows],
  );

  const handleConfirm = () => {
    if (!target) return;
    if (target.kind === 'delete-draft') onDeleteDraft(target.row);
    else if (target.kind === 'bulk-delete') onBulkDelete(target.rows);
    else onMarkSold(target.row);
    setTarget(null);
  };

  const columns: DataTableColumn<ManagedListingRow>[] = [
    {
      id: 'select',
      className: 'w-9',
      // The select-all checkbox lives in the column header — the
      // canonical selection grammar (eBay/Gmail board tables).
      header: (
        <RowCheckbox
          checked={allSelected}
          mixed={someSelected && !allSelected}
          label={allSelected ? 'Clear selection' : 'Select all shown'}
          onToggle={onToggleSelectAll}
        />
      ),
      skeleton: <Skeleton className="h-4.5 w-4.5 rounded-sm" />,
      cell: (row) => (
        <ListingSelectCell
          row={row}
          selected={selectedIds.has(row.listing.id)}
          onToggleSelected={onToggleSelected}
        />
      ),
    },
    {
      id: 'item',
      header: 'Item',
      rowHeader: true,
      // Flexible column: max-w-0 lets the clamped title/meta truncate
      // instead of forcing the table to overflow.
      className: 'max-w-0',
      skeleton: (
        <div className="flex items-center gap-3.5">
          <Skeleton className="h-14 w-14 rounded-md" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-4 w-44" />
            <Skeleton className="mt-1.5 h-3 w-32" />
          </div>
        </div>
      ),
      cell: (row) => <ListingItemCell row={row} />,
    },
    {
      id: 'stats',
      header: 'Stats',
      hideBelow: 'md',
      className: 'w-24',
      skeleton: <Skeleton className="h-4 w-20" />,
      cell: (row) => <ListingStatsCell row={row} onViewStats={onViewStats} />,
    },
    {
      id: 'status',
      header: 'Status',
      hideBelow: 'sm',
      className: 'lg:w-40',
      skeleton: <Skeleton className="h-5 w-16 rounded-full" />,
      cell: (row) => <ListingStatusCell row={row} />,
    },
    {
      id: 'price',
      header: 'Price',
      numeric: true,
      hideBelow: 'lg',
      className: 'w-24',
      skeleton: <Skeleton className="ml-auto h-4 w-14" />,
      cell: (row) => <ListingPriceCell row={row} />,
    },
    {
      id: 'actions',
      headerLabel: 'Actions',
      headerClassName: 'text-right',
      className: 'lg:w-70',
      skeleton: <Skeleton className="ml-auto h-8 w-24" />,
      cell: (row) => (
        <ListingActionsCell
          row={row}
          bumpedAt={bumps[row.listing.id]}
          now={now}
          onBump={onBump}
          onOfferSettings={onOfferSettings}
          onRequestMarkSold={(r) => setTarget({ kind: 'mark-sold', row: r })}
          onRequestDelete={(r) => setTarget({ kind: 'delete-draft', row: r })}
          onRelist={onRelist}
          onResume={onResume}
          onUnschedule={onUnschedule}
          onReschedule={onReschedule}
          onViewStats={onViewStats}
        />
      ),
    },
  ];

  return (
    <>
      {someSelected ? (
        <BulkActionBar
          selectedCount={selectedRows.length}
          bulkPending={bulkPending}
          onBulkEdit={onBulkEdit ? () => onBulkEdit(eligible.edit) : undefined}
          onBulkPause={() => onBulkCommand('pause', eligible.pause)}
          onBulkResume={() => onBulkCommand('resume', eligible.resume)}
          onBulkDelete={() => setTarget({ kind: 'bulk-delete', rows: eligible.delete })}
          onOfferToLikers={
            eligible.offer.length === 1 ? () => setOfferRow(eligible.offer[0]) : undefined
          }
          eligibleEditCount={eligible.edit.length}
          eligiblePauseCount={eligible.pause.length}
          eligibleResumeCount={eligible.resume.length}
          eligibleDeleteCount={eligible.delete.length}
          eligibleOfferCount={eligible.offer.length}
        />
      ) : null}

      <DataTable
        ariaLabel="Listings"
        columns={columns}
        rows={rows}
        rowKey={(row) => row.listing.id}
        rowClassName={(row) => (selectedIds.has(row.listing.id) ? 'bg-surface-alt/60' : undefined)}
        isLoading={isLoading}
        skeletonRowCount={3}
      />

      <ListingConfirmSheet
        target={target}
        onClose={() => setTarget(null)}
        onConfirm={handleConfirm}
        canRelist={Boolean(onRelist)}
      />

      <OfferToLikersSheet
        open={offerRow != null}
        listing={offerRow?.listing ?? null}
        likerCount={offerRow?.likes ?? 0}
        onClose={() => setOfferRow(null)}
      />
    </>
  );
}
