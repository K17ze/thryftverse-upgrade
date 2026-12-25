'use client';

/**
 * /seller-hub/listings — the seller's inventory management orchestrator.
 *
 * Factored into domain components (<400 LOC standard):
 *  - ListingManagementTable
 *  - ListingManagementToolbar
 *  - InventorySummaryStrip
 *  - InventorySearchField
 *  - SellerSectionNav
 *  - ListingStatsSheet
 *  - BulkEditSheet
 *  - useSellerListingsWorkflow
 */

import Link from 'next/link';
import { useState } from 'react';
import { SellerSectionNav } from '@/components/seller/SellerSectionNav';
import { ListingManagementTable } from '@/components/seller/ListingManagementTable';
import { ListingManagementToolbar } from '@/components/seller/ListingManagementToolbar';
import { ListingStatsSheet } from '@/components/seller/ListingStatsSheet';
import { BulkEditSheet } from '@/components/seller/BulkEditSheet';
import { BumpListingSheet } from '@/components/seller/BumpListingSheet';
import { OfferSettingsSheet } from '@/components/seller/OfferSettingsSheet';
import { ListingScheduleSheet } from '@/components/seller/ListingScheduleSheet';
import { InventorySearchField } from '@/components/seller/InventorySearchField';
import { InventorySummaryStrip } from '@/components/seller/InventorySummaryStrip';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import {
  ListingsSkeleton,
  EMPTY_COPY,
} from '@/components/seller/listings/SellerListingsPrimitives';
import { useSellerListingsWorkflow } from '@/components/seller/listings/useSellerListingsWorkflow';
import type { ManagedListingRow } from '@/components/seller/listingManagementModel';

export default function SellerListingsPage() {
  const workflow = useSellerListingsWorkflow();

  const {
    router,
    counts,
    isLoading,
    isError,
    refetch,
    rows,
    visible,
    filter,
    setFilter,
    sort,
    setSort,
    query,
    setQuery,
    statusCounts,
    selectedIds,
    toggleSelected,
    toggleSelectAll,
    bulkPending,
    runBulk,
    handleBulkDelete,
    handleBulkEdit,
    handleBump,
    handleMarkSold,
    handleDeleteDraft,
    handleRelist,
    handleResume,
    handleUnschedule,
    handleReschedule,
    statsRow,
    setStatsRow,
    editRows,
    setEditRows,
    editResult,
    setEditResult,
    bumps,
    liveMode,
  } = workflow;

  // The queued row whose go-live slot is being moved — the picker opens
  // on that row's own scheduledAt and the confirm posts the upsert.
  const [rescheduleRow, setRescheduleRow] = useState<ManagedListingRow | null>(null);
  // The row whose bump sheet is open (live mode) — the real charged bump,
  // the fixture mode keeps its per-device demo bump on the row button.
  const [bumpRow, setBumpRow] = useState<ManagedListingRow | null>(null);
  // The row whose offer-settings sheet is open (live mode only — the fixture
  // overlay has no offer-rule persistence, so the verb is absent there).
  const [offerSettingsRow, setOfferSettingsRow] = useState<ManagedListingRow | null>(null);

  return (
    <div className="mx-auto w-full max-w-page px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:max-w-shell">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-screen-title text-text-primary">Listings</h1>
        <div className="flex items-center gap-1">
          <Link
            href="/seller-hub/bulk"
            className="pressable inline-flex h-11 items-center rounded-md px-3 text-caption font-medium text-text-secondary hover:bg-surface-alt hover:text-text-primary"
          >
            Bulk list
          </Link>
          <Link
            href="/seller-hub/promotions"
            className="pressable inline-flex h-11 items-center rounded-md px-3 text-caption font-medium text-text-secondary hover:bg-surface-alt hover:text-text-primary"
          >
            Promoted
          </Link>
          <Link
            href="/seller-hub/coupons"
            className="pressable inline-flex h-11 items-center rounded-md px-3 text-caption font-medium text-text-secondary hover:bg-surface-alt hover:text-text-primary"
          >
            Coupons
          </Link>
        </div>
      </div>
      <SellerSectionNav toPost={counts.toPost} posted={counts.posted} />

      <StateGate
        domain="inventory"
        isLoading={isLoading}
        isError={isError}
        isEmpty={rows.length === 0}
        skeleton={
          <div className="mt-6">
            <ListingsSkeleton />
          </div>
        }
        onRetry={() => void refetch()}
        copy={{
          error: "Couldn't load your listings",
          errorRecovery: "We couldn't reach your closet data. Try again in a moment.",
          empty:
            'Nothing listed yet — photograph a piece, set a price, and your first listing takes minutes.',
        }}
        emptyAction={{ label: 'List an item', onClick: () => router.push('/sell') }}
      >
        <>
          <div className="mt-6">
            <InventorySummaryStrip rows={rows} />
          </div>

          <ListingManagementToolbar
            filter={filter}
            onFilter={setFilter}
            sort={sort}
            onSort={setSort}
            counts={statusCounts}
            visibleCount={visible.length}
            totalCount={rows.length}
          />

          <div className="mt-3">
            <InventorySearchField value={query} onChange={setQuery} />
          </div>

          <div className="mt-4">
            {visible.length === 0 ? (
              query.trim() ? (
                <EmptyState
                  compact
                  icon="search"
                  title={`No matches for “${query.trim()}”`}
                  subtitle="Search covers titles, brands and categories."
                  actionLabel="Clear search"
                  onAction={() => setQuery('')}
                />
              ) : filter !== 'all' ? (
                <EmptyState
                  compact
                  icon="filter"
                  title={EMPTY_COPY[filter].title}
                  subtitle={EMPTY_COPY[filter].subtitle}
                  actionLabel="Show all"
                  onAction={() => setFilter('all')}
                />
              ) : null
            ) : (
              <ListingManagementTable
                rows={visible}
                bumps={bumps}
                selectedIds={selectedIds}
                onToggleSelected={toggleSelected}
                onToggleSelectAll={toggleSelectAll}
                bulkPending={bulkPending}
                onBulkCommand={runBulk}
                onBulkDelete={handleBulkDelete}
                onBulkEdit={(target) => {
                  setEditResult(null);
                  setEditRows(target);
                }}
                onBump={liveMode ? (r) => setBumpRow(r) : handleBump}
                onOfferSettings={liveMode ? (r) => setOfferSettingsRow(r) : undefined}
                onMarkSold={handleMarkSold}
                onDeleteDraft={handleDeleteDraft}
                onRelist={handleRelist}
                onResume={handleResume}
                onUnschedule={handleUnschedule}
                onReschedule={(r) => setRescheduleRow(r)}
                onViewStats={setStatsRow}
              />
            )}
          </div>

          <p className="mt-3 text-meta text-text-muted">
            {liveMode
              ? 'Changes apply everywhere you’re signed in — this is the same inventory the app manages.'
              : 'Bump resurfaces a listing — one per item every 24 hours. Demo mode: bumps, pauses and deletes apply on this device only.'}
          </p>
        </>
      </StateGate>

      <ListingStatsSheet row={statsRow} onClose={() => setStatsRow(null)} />
      {/* Live-mode bump entry from the shelf row — the real charged bump
          (server fee table, wallet charge, server-stamped state). The row's
          Bumped chip refreshes from the wire on settle. */}
      <BumpListingSheet
        open={bumpRow != null}
        listing={bumpRow?.listing ?? null}
        onClose={() => setBumpRow(null)}
        onCreated={() => void refetch()}
      />
      {/* Per-listing offer rules (live mode) — the offers opt-out (migration
          378) and minimum floor (migration 362), both server-enforced. The
          save re-reads the shelf so the row never shows stale rules. */}
      <OfferSettingsSheet
        open={offerSettingsRow != null}
        listing={offerSettingsRow?.listing ?? null}
        onClose={() => setOfferSettingsRow(null)}
        onSaved={() => void refetch()}
      />
      <BulkEditSheet
        open={editRows != null}
        rows={editRows ?? []}
        pending={bulkPending}
        result={editResult}
        onApply={handleBulkEdit}
        onClose={() => {
          setEditRows(null);
          setEditResult(null);
        }}
      />
      {/* Go-live picker for a queued row — the confirm posts the upsert
          and the shelf re-read reflects the new slot on the row. */}
      <ListingScheduleSheet
        open={rescheduleRow != null}
        scheduledAt={rescheduleRow?.listing.scheduledAt ?? null}
        onConfirm={(iso) => {
          if (rescheduleRow) {
            handleReschedule(rescheduleRow, iso);
            setRescheduleRow(null);
          }
        }}
        onClose={() => setRescheduleRow(null)}
      />
    </div>
  );
}
