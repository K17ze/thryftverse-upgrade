import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import type { NativeStackScreenProps, RootStackParamList } from '../../navigation/types';
import { patchListingOnApi, deleteListingOnApi, relistListingOnApi, duplicateListingOnApi, scheduleListingOnApi, type ListingApiItem } from '../../services/listingsApi';
import {
  submitSellerHubBatchCommand,
  type SellerHubBatchItem,
  type SellerHubBatchResponse,
} from '../../services/sellerHubApi';
import { ApiRequestError, parseApiError } from '../../lib/apiClient';
import { createStableId } from '../../utils/createStableId';
import { useToast } from '../../context/ToastContext';
import { namespaceT } from '../../i18n/i18n';
import { useHaptic } from '../useHaptic';
import { useStore } from '../../store/useStore';
import { seedSellDraftFromListing } from '../../utils/sellDraftSeed';
import { listingToDraftResult } from '../sell/listingToDraft';
import {
  isListingHoldRefusal,
  isListingHoldRefusalCode,
} from '../../../../packages/domain/listingHold';
import type { InventoryConfirmSheetState } from './types';

type InventoryNavigation = NativeStackScreenProps<RootStackParamList, 'InventoryManagement'>['navigation'];

/**
 * Deterministic content hash for batch idempotency keys. Pause/resume/
 * delete key on the sorted selection alone — those commands converge to an
 * idempotent end-state, so replaying the stored receipt for a deliberate
 * re-submit is safe. `edit` is different: it composes the hash with a
 * per-submit nonce (see handleBulkEdit) so two intentional submissions of
 * the same patch are two durable jobs, while transport-level retries of
 * one submission still dedupe.
 */
function hashBatchItems(items: SellerHubBatchItem[]): string {
  const serialized = JSON.stringify(items);
  let hash = 5381;
  for (let i = 0; i < serialized.length; i += 1) {
    hash = ((hash << 5) + hash + serialized.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

interface UseInventoryActionsParams {
  navigation: InventoryNavigation;
  listings: ListingApiItem[];
  setListings: Dispatch<SetStateAction<ListingApiItem[]>>;
  selectedIds: Set<string>;
  exitSelectionMode: () => void;
  load: (silent?: boolean) => Promise<void>;
}

/**
 * Owns the inventory row/bulk action handlers (edit, pause/resume, relist,
 * delete, bulk pause/resume/delete) plus the pending-action tracking and the
 * confirmation-sheet state those handlers open.
 */
export function useInventoryActions({
  navigation,
  listings,
  setListings,
  selectedIds,
  exitSelectionMode,
  load,
}: UseInventoryActionsParams) {
  const { show } = useToast();
  const haptic = useHaptic();
  const updateSellDraft = useStore((s) => s.updateSellDraft);
  const clearSellDraft = useStore((s) => s.clearSellDraft);

  // Action-in-flight tracking (per-row optimistic status updates)
  const [pendingActionIds, setPendingActionIds] = useState<Set<string>>(new Set());

  const [confirmSheet, setConfirmSheet] = useState<InventoryConfirmSheetState>(
    () => ({ visible: false, title: '', message: '', confirmLabel: namespaceT('common')('buttons.confirm'), cancelLabel: namespaceT('common')('buttons.cancel'), onConfirm: () => {}, variant: 'default' as const }));

  // Bulk edit sheet state — the screen renders <BulkEditSheet> off these.
  const [bulkEditVisible, setBulkEditVisible] = useState(false);
  const [bulkEditSubmitting, setBulkEditSubmitting] = useState(false);

  // Row overflow sheet (eBay grammar: Edit / Pause|Resume / Sell similar /
  // Promote / End listing) — one sheet instance, targeting the tapped row.
  const [rowActionsTarget, setRowActionsTarget] = useState<ListingApiItem | null>(null);

  const openRowActions = useCallback((item: ListingApiItem) => {
    haptic.light();
    setRowActionsTarget(item);
  }, [haptic]);

  const closeRowActions = useCallback(() => setRowActionsTarget(null), []);

  // ── Row actions ──
  const handleEdit = useCallback((item: ListingApiItem) => {
    haptic.light();
    navigation.navigate('EditListing', { itemId: item.id });
  }, [navigation, haptic]);

  /**
   * eBay `seller_hub_lists_action_sell_similar` — the server clones the
   * listing into a NEW draft (content + attributes + listing_images +
   * media_bindings re-pointed at the same assets — the photos travel with
   * no re-upload) and the row lands on EditListing with that draft,
   * identical to the manage surface's verb. 404 → the endpoint isn't
   * deployed on this backend: fall back to the local seed (fields only —
   * remote photos can't re-attach without a verified finalization), the
   * pre-duplicate behaviour.
   */
  const handleSellSimilar = useCallback(async (item: ListingApiItem) => {
    haptic.medium();
    try {
      const res = await duplicateListingOnApi(item.id);
      void load(true);
      if ((res.status ?? 'draft') === 'draft') {
        navigation.navigate('EditListing', { itemId: res.listingId });
      } else {
        navigation.navigate('ManageListing', { itemId: res.listingId });
      }
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) {
        seedSellDraftFromListing(item);
        navigation.navigate('Sell');
        return;
      }
      show(namespaceT('listing')('manage.sellSimilarFailed'), 'error');
    }
  }, [navigation, haptic, show, load]);

  /**
   * eBay `RELIST_ITEM` — server clone of a sold/ended listing into a new
   * listing id. The clone lands on EditListing when it comes back a draft
   * (the draft→publish footer activates it), ManageListing otherwise.
   * 404 → the endpoint isn't deployed on this backend: fall back to the
   * local sell-similar seed (the pre-BE2 behaviour). 409 → source is not
   * in a relistable state.
   */
  const handleRelist = useCallback(async (item: ListingApiItem) => {
    haptic.medium();
    const sellT = namespaceT('sell');
    try {
      const res = await relistListingOnApi(item.id);
      show(sellT('relist.success'), 'success');
      void load(true);
      if ((res.status ?? 'draft') === 'draft') {
        navigation.navigate('EditListing', { itemId: res.listingId });
      } else {
        navigation.navigate('ManageListing', { itemId: res.listingId });
      }
    } catch (e) {
      if (e instanceof ApiRequestError && e.status === 404) {
        seedSellDraftFromListing(item);
        navigation.navigate('Sell');
        return;
      }
      if (e instanceof ApiRequestError && e.status === 409) {
        show(sellT('relist.notEligible'), 'error');
        return;
      }
      show(sellT('relist.failed'), 'error');
    }
  }, [navigation, haptic, show, load]);

  /**
   * Server-draft resume — eBay drafts-bucket grammar. Maps the listing
   * row onto a resumable sell draft (real serverListingId/serverPublication
   * linkage + honest media via restoreSellDraftMedia), then opens the
   * Sell composer so Publish PATCHes the same row to 'active'.
   */
  const handleResumeDraft = useCallback((item: ListingApiItem) => {
    haptic.light();
    const result = listingToDraftResult(item);
    clearSellDraft();
    updateSellDraft(result.draft);
    if (result.droppedRemote > 0) {
      // Some media could not be honestly restored — say so rather than
      // letting the seller publish a listing with fewer photos than the
      // server draft holds.
      show(namespaceT('sell')('draft.mediaDropped'), 'info');
    }
    navigation.navigate('Sell');
  }, [navigation, haptic, clearSellDraft, updateSellDraft, show]);

  /**
   * Move a queued row's go-live — POST /listings/:id/schedule is an upsert
   * (a 'scheduled' row moves its slot), so the seller is never forced
   * through unschedule-then-recreate. The committed instant is the server's
   * answer; the reload reconciles the row against it.
   */
  const handleReschedule = useCallback(async (item: ListingApiItem, scheduledAtIso: string) => {
    if (pendingActionIds.has(item.id)) return;
    haptic.medium();
    setPendingActionIds((prev) => new Set(prev).add(item.id));
    // Optimistic slot move — the row's own badge stays 'scheduled'; only
    // the rendered go-live time changes until the reload confirms it.
    setListings((prev) =>
      prev.map((l) => (l.id === item.id ? { ...l, scheduledAt: scheduledAtIso } : l))
    );
    try {
      const res = await scheduleListingOnApi(item.id, scheduledAtIso);
      const landed = res.scheduledAt ?? scheduledAtIso;
      setListings((prev) =>
        prev.map((l) => (l.id === item.id ? { ...l, scheduledAt: landed } : l))
      );
      show(namespaceT('listing')('manage.rescheduled'), 'success');
      void load(true);
    } catch (err) {
      // Re-fetch to restore the committed slot on failure.
      void load(true);
      const parsed = parseApiError(err);
      show(parsed.message, 'error');
    } finally {
      setPendingActionIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }, [pendingActionIds, setListings, haptic, show, load]);

  const handleTogglePause = useCallback(async (item: ListingApiItem) => {
    if (pendingActionIds.has(item.id)) return;
    const isPaused = item.status === 'paused';
    const nextStatus = isPaused ? 'active' : 'paused';
    haptic.medium();
    setPendingActionIds((prev) => new Set(prev).add(item.id));
    // Optimistic update
    setListings((prev) =>
      prev.map((l) => (l.id === item.id ? { ...l, status: nextStatus } : l))
    );
    try {
      const res = await patchListingOnApi(item.id, { status: nextStatus as 'active' | 'paused' });
      // The committed landing status is the truth — a resume held by
      // risk/moderation lands 'risk_pending', not 'active'. Reconcile the
      // optimistic row to the server answer rather than the request.
      const landed = res.status ?? nextStatus;
      if (landed !== nextStatus) {
        setListings((prev) =>
          prev.map((l) => (l.id === item.id ? { ...l, status: landed } : l))
        );
      }
      show(
        landed === nextStatus
          ? (isPaused ? namespaceT('inventory')('outcome.rowResumed') : namespaceT('inventory')('outcome.rowPaused'))
          : namespaceT('listing')('manage.stateChanged'),
        landed === nextStatus ? 'success' : 'info',
      );
    } catch (err) {
      // Revert on failure
      setListings((prev) =>
        prev.map((l) => (l.id === item.id ? { ...l, status: item.status } : l))
      );
      const parsed = parseApiError(err);
      // A hold can open between loading this shelf and acting on a row. The API refused to put the
      // item under two checkouts, and the listing vocabulary already says what that means in the
      // seller's language — "update failed" would leave them guessing what they just broke.
      if (isListingHoldRefusalCode(parsed.code)) {
        show(namespaceT('listing')('status.reserved.explanation'), 'info');
        void load(true);
        return;
      }
      show(parsed.message, 'error');
    } finally {
      setPendingActionIds((prev) => {
        const next = new Set(prev);
        next.delete(item.id);
        return next;
      });
    }
  }, [pendingActionIds, setListings, haptic, show]);

  const handleDelete = useCallback((item: ListingApiItem) => {
    // Light tap for opening the confirm sheet — the 'delete' pattern is
    // reserved for the confirmed delete below.
    haptic.light();
    setConfirmSheet({
      visible: true,
      title: namespaceT('inventory')('confirm.deleteTitle'),
      message: namespaceT('inventory')('confirm.deleteMessage', { title: item.title }),
      confirmLabel: namespaceT('common')('buttons.delete'),
      cancelLabel: namespaceT('common')('buttons.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        if (pendingActionIds.has(item.id)) return;
        setPendingActionIds((prev) => new Set(prev).add(item.id));
        setListings((prev) => prev.filter((l) => l.id !== item.id));
        try {
          await deleteListingOnApi(item.id);
          // 'delete' compound pattern — confirmed destructive commit.
          haptic.patterns.delete();
          show(namespaceT('inventory')('outcome.rowDeleted'), 'success');
        } catch (err) {
          // Re-fetch to restore on failure
          void load(true);
          const parsed = parseApiError(err);
          show(parsed.message, 'error');
        } finally {
          setPendingActionIds((prev) => {
            const next = new Set(prev);
            next.delete(item.id);
            return next;
          });
        }
      } });
  }, [pendingActionIds, setListings, haptic, show, load]);

  const handleBulkPause = useCallback(async (resume: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    const command = resume ? 'resume' : 'pause';
    const nextStatus = resume ? 'active' : 'paused';
    haptic.medium();
    setPendingActionIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    const originalStatuses = new Map(ids.map((id) => [id, listings.find((l) => l.id === id)?.status ?? 'active']));
    // Optimistic update — apply to all selected
    setListings((prev) =>
      prev.map((l) => (selectedIds.has(l.id) ? { ...l, status: nextStatus } : l))
    );
    try {
      const idempotencyKey = `bulk-${command}-${ids.slice().sort().join('-')}`;
      const response = await submitSellerHubBatchCommand(
        command,
        ids.map((id) => ({ listingId: id })),
        idempotencyKey,
      );
      // Apply per-item receipts truthfully.
      // Per Report 17 P0: partial failure is a firstclass result.
      // The UI never restores a committed row because a sibling failed.
      const applied: string[] = [];
      const rejected: string[] = [];
      const unknown: string[] = [];
      const held: string[] = [];
      for (const result of response.results) {
        if (result.state === 'applied') applied.push(result.listingId);
        else if (result.state === 'rejected') {
          rejected.push(result.listingId);
          // A refused resume is not a failed command. The server names the ones it refused because a
          // buyer's checkout is open on that listing (lib/listingCommandService.ts); that is a state
          // this seller is waiting on, not a mistake to retry, and it must not be counted as failure.
          if (isListingHoldRefusal(result.reason)) held.push(result.listingId);
        } else unknown.push(result.listingId);
      }
      const refused = rejected.filter((id) => !held.includes(id));
      // Revert only rejected and unknown items to their original status
      if (rejected.length > 0 || unknown.length > 0) {
        setListings((prev) =>
          prev.map((l) => {
            if (rejected.includes(l.id) || unknown.includes(l.id)) {
              const orig = originalStatuses.get(l.id);
              return orig ? { ...l, status: orig } : l;
            }
            return l;
          })
        );
        // Re-fetch to reconcile unknown items with server truth
        if (unknown.length > 0) {
          void load(true);
        }
      }
      // Build truthful toast message
      if (response.state === 'complete') {
        show(resume
          ? namespaceT('inventory')('outcome.allResumed', { count: ids.length })
          : namespaceT('inventory')('outcome.allPaused', { count: ids.length }), 'success');
        exitSelectionMode();
      } else {
        const parts: string[] = [];
        if (applied.length > 0) parts.push(resume
          ? namespaceT('inventory')('outcome.resumed', { applied: applied.length })
          : namespaceT('inventory')('outcome.paused', { applied: applied.length }));
        if (refused.length > 0) parts.push(namespaceT('inventory')('outcome.failed', { rejected: refused.length }));
        if (held.length > 0) parts.push(namespaceT('inventory')('outcome.held', { held: held.length }));
        if (unknown.length > 0) parts.push(namespaceT('inventory')('outcome.checking', { unknown: unknown.length }));
        // A batch where every refusal was a hold is not an error: nothing went wrong, one item was
        // simply spoken for. The line still has to be seen, so it is shown rather than suppressed.
        show(parts.join(' · '), applied.length > 0
          ? 'success'
          : held.length > 0 && refused.length === 0 && unknown.length === 0
            ? 'info'
            : 'error');
        if (applied.length === ids.length) exitSelectionMode();
      }
    } catch (err) {
      // Network/transport error — revert all to original since we can't
      // confirm any item was committed
      setListings((prev) =>
        prev.map((l) => {
          if (selectedIds.has(l.id)) {
            const orig = originalStatuses.get(l.id);
            return orig ? { ...l, status: orig } : l;
          }
          return l;
        })
      );
      const parsed = parseApiError(err);
      show(parsed.message, 'error');
    } finally {
      setPendingActionIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  }, [selectedIds, listings, setListings, haptic, show, exitSelectionMode, load]);

  const handleBulkDelete = useCallback(() => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    // Light tap for opening the confirm sheet — the 'delete' pattern is
    // reserved for the confirmed bulk delete below.
    haptic.light();
    setConfirmSheet({
      visible: true,
      title: namespaceT('inventory')('confirm.bulkDeleteTitle', { count: ids.length }),
      message: namespaceT('listing')('manage.deleteMessage'),
      confirmLabel: namespaceT('common')('buttons.delete'),
      cancelLabel: namespaceT('common')('buttons.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        setPendingActionIds((prev) => {
          const next = new Set(prev);
          ids.forEach((id) => next.add(id));
          return next;
        });
        const snapshot = [...listings];
        // Optimistic: remove all selected from the list
        setListings((prev) => prev.filter((l) => !selectedIds.has(l.id)));
        try {
          const idempotencyKey = `bulk-delete-${ids.slice().sort().join('-')}`;
          const response = await submitSellerHubBatchCommand(
            'delete',
            ids.map((id) => ({ listingId: id })),
            idempotencyKey,
          );
          // Apply per-item receipts truthfully
          const applied: string[] = [];
          const rejected: string[] = [];
          const unknown: string[] = [];
          for (const result of response.results) {
            if (result.state === 'applied') applied.push(result.listingId);
            else if (result.state === 'rejected') rejected.push(result.listingId);
            else unknown.push(result.listingId);
          }
          // Restore rejected items to the list
          if (rejected.length > 0 || unknown.length > 0) {
            const itemsToRestore = snapshot.filter(
              (l) => rejected.includes(l.id) || unknown.includes(l.id),
            );
            setListings((prev) => [...prev, ...itemsToRestore]);
            // Re-fetch to reconcile unknown items
            if (unknown.length > 0) {
              void load(true);
            }
          }
          if (response.state === 'complete') {
            // 'delete' compound pattern — all items confirmed deleted.
            haptic.patterns.delete();
            show(namespaceT('inventory')('outcome.allDeleted', { count: ids.length }), 'success');
            exitSelectionMode();
          } else {
            const parts: string[] = [];
            if (applied.length > 0) parts.push(namespaceT('inventory')('outcome.deleted', { applied: applied.length }));
            if (rejected.length > 0) parts.push(namespaceT('inventory')('outcome.failed', { rejected: rejected.length }));
            if (unknown.length > 0) parts.push(namespaceT('inventory')('outcome.checking', { unknown: unknown.length }));
            show(parts.join(' · '), applied.length > 0 ? 'success' : 'error');
            if (applied.length === ids.length) exitSelectionMode();
          }
        } catch (err) {
          // Network/transport error — restore all items
          setListings(snapshot);
          const parsed = parseApiError(err);
          show(parsed.message, 'error');
        } finally {
          setPendingActionIds((prev) => {
            const next = new Set(prev);
            ids.forEach((id) => next.delete(id));
            return next;
          });
        }
      } });
  }, [selectedIds, listings, setListings, haptic, show, exitSelectionMode, load]);

  const openBulkEdit = useCallback(() => {
    if (selectedIds.size === 0) return;
    haptic.light();
    setBulkEditVisible(true);
  }, [selectedIds, haptic]);

  const closeBulkEdit = useCallback(() => {
    setBulkEditVisible(false);
  }, []);

  /**
   * Submit a batch 'edit' command. Each item carries its own validated
   * patch (the BulkEditSheet computes per-item prices for percent
   * adjustments). Applies patches optimistically, then reconciles against
   * the per-item receipts — rejected/conflict items are reverted to their
   * snapshot, matching the pause/delete convention.
   *
   * Returns the batch response so the sheet can render per-item failure
   * detail, or null on a transport error (toast already shown).
   */
  const handleBulkEdit = useCallback(async (
    items: SellerHubBatchItem[],
  ): Promise<SellerHubBatchResponse | null> => {
    const ids = items.map((i) => i.listingId);
    if (ids.length === 0) return null;
    haptic.medium();
    setBulkEditSubmitting(true);
    setPendingActionIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    const patchById = new Map(items.map((i) => [i.listingId, i.patch ?? {}]));
    // Snapshot the rows being patched so failed items restore truthfully.
    const snapshot = new Map(
      listings.filter((l) => patchById.has(l.id)).map((l) => [l.id, { ...l }]),
    );
    // Optimistic: apply each item's patch locally.
    setListings((prev) =>
      prev.map((l) => {
        const patch = patchById.get(l.id);
        return patch ? { ...l, ...patch } : l;
      })
    );
    try {
      // hash + per-submit nonce: the hash keeps the key descriptive and the
      // nonce makes each deliberate Apply a NEW durable job. Without it, an
      // identical items+patch resubmission replays the stored receipt
      // server-side (no re-apply) while the optimistic update above already
      // showed the values — a silently diverged UI. fetchJson retries reuse
      // this same key, so transport retries still dedupe.
      const idempotencyKey = `bulk-edit-${hashBatchItems(items)}-${createStableId('submit')}`;
      const response = await submitSellerHubBatchCommand('edit', items, idempotencyKey);
      const applied: string[] = [];
      const rejected: string[] = [];
      const unknown: string[] = [];
      for (const result of response.results) {
        if (result.state === 'applied') applied.push(result.listingId);
        else if (result.state === 'rejected') rejected.push(result.listingId);
        else unknown.push(result.listingId);
      }
      // Revert only rejected and unknown items — a committed sibling is
      // never rolled back because another item failed.
      if (rejected.length > 0 || unknown.length > 0) {
        setListings((prev) =>
          prev.map((l) => {
            if (rejected.includes(l.id) || unknown.includes(l.id)) {
              return snapshot.get(l.id) ?? l;
            }
            return l;
          })
        );
        if (unknown.length > 0) {
          void load(true);
        }
      }
      if (response.state === 'complete') {
        show(namespaceT('inventory')('outcome.allUpdated', { count: ids.length }), 'success');
        // The sheet owns dismissal — a complete batch can still carry
        // client-side skips it needs to report in the result view.
        exitSelectionMode();
      } else {
        const parts: string[] = [];
        if (applied.length > 0) parts.push(namespaceT('inventory')('outcome.updated', { applied: applied.length }));
        if (rejected.length > 0) parts.push(namespaceT('inventory')('outcome.failed', { rejected: rejected.length }));
        if (unknown.length > 0) parts.push(namespaceT('inventory')('outcome.checking', { unknown: unknown.length }));
        show(parts.join(' · '), applied.length > 0 ? 'success' : 'error');
        if (applied.length === ids.length) {
          exitSelectionMode();
        }
      }
      return response;
    } catch (err) {
      // Transport error — no item can be confirmed, restore everything.
      setListings((prev) => prev.map((l) => snapshot.get(l.id) ?? l));
      const parsed = parseApiError(err);
      show(parsed.message, 'error');
      return null;
    } finally {
      setBulkEditSubmitting(false);
      setPendingActionIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }
  }, [listings, setListings, haptic, show, exitSelectionMode, load]);

  const dismissConfirmSheet = useCallback(() => {
    setConfirmSheet((s) => ({ ...s, visible: false }));
  }, []);

  return {
    pendingActionIds,
    confirmSheet,
    dismissConfirmSheet,
    bulkEditVisible,
    bulkEditSubmitting,
    openBulkEdit,
    closeBulkEdit,
    handleBulkEdit,
    rowActionsTarget,
    openRowActions,
    closeRowActions,
    handleEdit,
    handleSellSimilar,
    handleRelist,
    handleResumeDraft,
    handleReschedule,
    handleTogglePause,
    handleDelete,
    handleBulkPause,
    handleBulkDelete,
  };
}
