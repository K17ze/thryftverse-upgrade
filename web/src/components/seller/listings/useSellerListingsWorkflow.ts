'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import { useLocale } from '@/lib/i18n';
import { useMyListings } from '@/lib/hooks/queries';
import {
  useFulfilmentCounts,
  useListingBatchCommand,
  useListingBatchEdit,
  type BulkActionResult,
} from '@/lib/hooks/seller-queries';
import {
  useImportDraftActions,
  useImportDrafts,
} from '@/components/catalogimport/useImportDrafts';
import {
  clearSellDraft,
  loadSellDraft,
} from '@/lib/hooks/sell/useSellDraftPersistence';
import {
  buildManagedRows,
  bulkReasonCopy,
  bumpCooldownRemaining,
  sortManagedRows,
  type ListingFilterBucket,
  type ListingSortKey,
  type ListingStatusFilter,
  type ManagedListingRow,
} from '@/components/seller/listingManagementModel';
import type { SellerHubListingEditPatch } from '@/lib/api/services/sellerHub';
import { DATA_MODE } from '@/lib/api/client';
import {
  deleteListing,
  patchListing,
  relistListing,
  scheduleListing,
  unscheduleListing,
} from '@/lib/api/services/listings';
import { ApiRequestError } from '@/lib/api/http';
import { useHydrated, useStore } from '@/lib/store/useStore';
import { MY_DRAFT_LISTINGS, MY_LISTINGS } from '@/lib/data/fixtures';
import { bumpListing, setListingStatus } from '@/lib/data/fixtures-commerce';
import { removeSellerDraft } from '@/lib/data/fixtures-seller';
import type { Listing } from '@/lib/contracts/domain';
import { receiptSummary } from './SellerListingsPrimitives';

const LIVE = DATA_MODE === 'live';

export function useSellerListingsWorkflow() {
  const router = useRouter();
  const qc = useQueryClient();
  const { show } = useToast();
  // The success line for a lifecycle command is the platform's own sentence for
  // that command, in the reader's language — not copy written per surface.
  const { t } = useLocale();
  const hydrated = useHydrated();
  const counts = useFulfilmentCounts();
  const batch = useListingBatchCommand();
  const batchEdit = useListingBatchEdit();

  const bumps = useStore((s) => s.listingBumps);
  const recordListingBump = useStore((s) => s.recordListingBump);

  const { data, isLoading, isError, refetch } = useMyListings();
  const importDrafts = useImportDrafts();
  const { removeDraft: removeImportDraft } = useImportDraftActions();
  const [filter, setFilter] = useState<ListingStatusFilter>('all');
  const [sort, setSort] = useState<ListingSortKey>('newest');
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
  const [statsRow, setStatsRow] = useState<ManagedListingRow | null>(null);
  const [editRows, setEditRows] = useState<ManagedListingRow[] | null>(null);
  const [editResult, setEditResult] = useState<BulkActionResult | null>(null);

  const rows = useMemo(
    () =>
      buildManagedRows(
        data ?? [],
        LIVE ? [] : MY_DRAFT_LISTINGS,
        hydrated && !LIVE ? bumps : {},
        importDrafts.data ?? [],
      ),
    [data, hydrated, bumps, importDrafts.data],
  );

  useEffect(() => {
    const live = new Set(rows.map((r) => r.listing.id));
    setSelectedIds((prev) => {
      const next = new Set([...prev].filter((id) => live.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [rows]);

  /**
   * Per-chip counts. Only the states a seller can filter to are tallied. A
   * queued or under-review row has no chip — it is reachable under All, and the
   * "N of M" line reports it through the total, which is the truthful place for
   * a row that is not a working bucket.
   */
  const statusCounts = useMemo(() => {
    const c: Record<ListingFilterBucket, number> = {
      active: 0,
      paused: 0,
      sold: 0,
      draft: 0,
    };
    for (const r of rows) {
      if (r.status in c) c[r.status as ListingFilterBucket] += 1;
    }
    return c;
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = rows.filter((r) => {
      if (filter !== 'all' && r.status !== filter) return false;
      if (!q) return true;
      const haystack = [r.listing.title, r.listing.brand, r.listing.category]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
    return sortManagedRows(filtered, sort);
  }, [rows, filter, sort, query]);

  const invalidate = () => {
    if (!LIVE) {
      qc.setQueryData<Listing[]>(['my-listings'], [...MY_LISTINGS]);
    }
    void qc.invalidateQueries({ queryKey: ['my-listings'] });
    void qc.invalidateQueries({ queryKey: ['seller'] });
  };

  const handleBump = (row: ManagedListingRow) => {
    if (bumpCooldownRemaining(bumps[row.listing.id], Date.now()) > 0) return;
    if (!bumpListing(row.listing.id)) return;
    recordListingBump(row.listing.id);
    invalidate();
    show('Bumped — back near the top of feeds', 'success');
  };

  const handleMarkSold = (row: ManagedListingRow) => {
    if (LIVE) {
      void patchListing(row.listing.id, { status: 'sold' })
        .then(() => {
          invalidate();
          show(`“${row.listing.title}” marked as sold`, 'success');
        })
        .catch(() => show("Couldn't mark it as sold — try again", 'error'));
      return;
    }
    if (!setListingStatus(row.listing.id, 'sold')) return;
    invalidate();
    show(`“${row.listing.title}” marked as sold`, 'success');
  };

  /**
   * The relist command. It is not a status change on this row: the API clones the
   * listing into a NEW one and the category checks plus the publish-risk gate
   * choose that clone's status. So the shelf does not claim the sold item came back
   * — it reports that a listing was relisted and re-reads the shelf, where the new
   * row appears whatever its landing status was.
   *
   * The fixture store holds no clone to create, so the affordance is not offered
   * there rather than simulated as a status flip; `Sell similar`, which the row
   * always offers, is the app's real local creation path from any listing.
   */
  const handleRelist = (row: ManagedListingRow) => {
    void relistListing(row.listing.id)
      .then(() => {
        invalidate();
        show(t('listing.manage.relist.success'), 'success');
      })
      .catch((e: unknown) => {
        if (e instanceof ApiRequestError && e.status === 409) {
          show(t('listing.manage.relist.notEligible'), 'error');
          return;
        }
        show(t('listing.manage.relist.failed'), 'error');
      });
  };

  /**
   * Take a queued listing out of its schedule. `unschedule` is the only owner
   * action a scheduled row accepts (backend/api/src/routes/listingLifecycle.ts),
   * and it lands as a draft — the same landing the native inventory reports, with
   * the same shared outcome line. The success copy is the platform's sentence for
   * this command, not a sentence invented here.
   */
  const handleUnschedule = (row: ManagedListingRow) => {
    if (LIVE) {
      void unscheduleListing(row.listing.id)
        .then(() => {
          invalidate();
          show(t('listing.status.scheduled.outcome'), 'success');
        })
        .catch(() => show(t('stateCopy.variants.inventory.errorRecovery'), 'error'));
      return;
    }
    // The fixture contract is the API's contract: scheduled becomes a draft.
    if (!setListingStatus(row.listing.id, 'draft')) return;
    invalidate();
    show(t('listing.status.scheduled.outcome'), 'success');
  };

  /**
   * Move a queued row's go-live — POST /schedule is an upsert (a
   * 'scheduled' row moves its slot), so the seller is never forced
   * through unschedule-then-recreate. The committed instant is the
   * server's answer; the shelf re-read reconciles the row against it.
   * Fixtures hold no queue to operate on — the honest note, the same
   * posture the manage surface's queue commands take.
   */
  const handleReschedule = (row: ManagedListingRow, scheduledAtIso: string) => {
    if (!LIVE) {
      show('Not available in the sample data.', 'info');
      return;
    }
    void scheduleListing(row.listing.id, scheduledAtIso)
      .then((res) => {
        invalidate();
        if (res.activationReady === false && (res.missingRequired?.length ?? 0) > 0) {
          show(`Scheduled — still missing: ${res.missingRequired!.join(', ')}`, 'info');
        } else {
          show(t('listing.manage.rescheduled'), 'success');
        }
      })
      .catch(() => show(t('stateCopy.variants.inventory.errorRecovery'), 'error'));
  };

  const retireDraft = (row: ManagedListingRow) => {
    if (row.imported) {
      removeImportDraft(row.listing.id);
    } else if (!LIVE) {
      removeSellerDraft(row.listing.id);
      invalidate();
    }
    if (loadSellDraft()?.draftId === row.listing.id) clearSellDraft();
  };

  const handleDeleteDraft = (row: ManagedListingRow) => {
    const title = row.listing.title || 'Untitled draft';
    if (LIVE && !row.imported) {
      if (loadSellDraft()?.draftId === row.listing.id) clearSellDraft();
      void deleteListing(row.listing.id)
        .then(() => {
          invalidate();
          show(`Draft “${title}” deleted`, 'success');
        })
        .catch(() => show("Couldn't delete that draft — try again", 'error'));
      return;
    }
    retireDraft(row);
    show(`Draft “${title}” deleted`, 'success');
  };

  const toggleSelected = (row: ManagedListingRow) =>
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(row.listing.id)) next.delete(row.listing.id);
      else next.add(row.listing.id);
      return next;
    });

  const toggleSelectAll = () =>
    setSelectedIds((prev) =>
      visible.every((r) => prev.has(r.listing.id))
        ? new Set([...prev].filter((id) => !visible.some((r) => r.listing.id === id)))
        : new Set([...prev, ...visible.map((r) => r.listing.id)]),
    );

  const keepRejected = (result: BulkActionResult) =>
    setSelectedIds((prev) => {
      const applied = new Set(
        result.results.filter((r) => r.state === 'applied').map((r) => r.listingId),
      );
      return new Set([...prev].filter((id) => !applied.has(id)));
    });

  const runBulk = (command: 'pause' | 'resume', target: ManagedListingRow[]) => {
    if (!target.length) return;
    const ids = target.map((r) => r.listing.id);
    batch.mutate(
      { command, listingIds: ids },
      {
        onSuccess: (result) => {
          keepRejected(result);
          const verb = command === 'pause' ? 'Paused' : 'Resumed';
          const summary = receiptSummary(verb, result);
          show(summary, result.state === 'complete' ? 'success' : 'info');
        },
        onError: () =>
          show(
            `Couldn't ${command} ${ids.length === 1 ? 'that listing' : 'those listings'} — try again`,
            'error',
          ),
      },
    );
  };

  const handleResume = (row: ManagedListingRow) => runBulk('resume', [row]);

  const handleBulkEdit = (items: { listingId: string; patch: SellerHubListingEditPatch }[]) => {
    batchEdit.mutate(
      { items },
      {
        onSuccess: (result) => {
          setEditResult(result);
          keepRejected(result);
        },
        onError: () =>
          show("Couldn't apply those edits — try again", 'error'),
      },
    );
  };

  const handleBulkDelete = (target: ManagedListingRow[]) => {
    const remote = target.filter((r) => !r.imported && (LIVE || r.status !== 'draft'));
    const localCount = target.length - remote.length;
    for (const row of target) {
      if (row.imported) removeImportDraft(row.listing.id);
      else if (!LIVE && row.status === 'draft') removeSellerDraft(row.listing.id);
      if (loadSellDraft()?.draftId === row.listing.id) clearSellDraft();
    }
    if (localCount) invalidate();
    if (!remote.length) {
      setSelectedIds(new Set());
      show(`Deleted ${localCount} draft${localCount === 1 ? '' : 's'}`, 'success');
      return;
    }
    batch.mutate(
      { command: 'delete', listingIds: remote.map((r) => r.listing.id) },
      {
        onSuccess: (result) => {
          keepRejected(result);
          const deleted =
            result.results.filter((r) => r.state === 'applied').length + localCount;
          const skipped = result.results.filter((r) => r.state !== 'applied');
          const summary = skipped.length
            ? `Deleted ${deleted} · ${skipped.length} skipped (${[
                ...new Set(skipped.map((r) => bulkReasonCopy(r.reason))),
              ].join(', ')})`
            : `Deleted ${deleted}`;
          show(summary, skipped.length ? 'info' : 'success');
        },
        onError: () => show("Couldn't delete those listings — try again", 'error'),
      },
    );
  };

  return {
    router,
    counts,
    isLoading: isLoading || importDrafts.isLoading,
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
    bulkPending: batch.isPending || batchEdit.isPending,
    runBulk,
    handleBulkDelete,
    handleBulkEdit,
    handleBump: LIVE ? undefined : handleBump,
    handleMarkSold,
    handleDeleteDraft,
    handleRelist: LIVE ? handleRelist : undefined,
    handleResume,
    handleUnschedule,
    // Unconditional like its sibling queue verb — the fixture branch
    // states the honest note rather than simulating a queue the fixture
    // store doesn't hold.
    handleReschedule,
    statsRow,
    setStatsRow,
    editRows,
    setEditRows,
    editResult,
    setEditResult,
    bumps: hydrated && !LIVE ? bumps : {},
    liveMode: LIVE,
  };
}
