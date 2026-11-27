import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../platform/server/queryKeys';
import { useToast } from '../../context/ToastContext';
import { useBackendData } from '../../context/BackendDataContext';
import { ApiRequestError, isRecord } from '../../lib/apiClient';
import { getAccountScope, isAccountScopeCurrent, subscribeAccountScope, type AccountScope } from '../../lib/accountScope';
import { appStorage, useMMKVString } from '../../storage/mmkv';
import {
  consumeListingRevision, decodePendingRevision, listingRevisionKey, runListingRevision,
  type ListingRevisionInput, type ListingRevisionResult,
} from '../../services/listingRevision';
import type { MediaUploadQueue } from '../../services/mediaUploadQueue';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { haptics } from '../../utils/haptics';
import {
  buildEditAttachmentManifest,
  type EditListingFieldValues,
  type EditListingSaveStage,
} from '../../components/listing/editListingViewModels';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface UseEditListingSaveParams {
  itemId: string;
  isOwner: boolean;
  /**
   * `updatedAt` read when the listing was loaded — sent as
   * `expectedUpdatedAt` so the backend can reject the write (409) when the
   * listing was edited elsewhere in the meantime.
   */
  expectedUpdatedAt: string | null;
  values: EditListingFieldValues;
  mediaItems: ListingMediaDraftItem[];
  removedRemoteIds: string[];
  initialRemoteOrder: string[];
  uploadQueueRef: React.MutableRefObject<MediaUploadQueue>;
  setMediaItems: React.Dispatch<React.SetStateAction<ListingMediaDraftItem[]>>;
  setErrorMsg: (msg: string) => void;
  validate: () => string;
}

/** Upload files first, then submit the complete listing revision and recover its receipt. */
export function useEditListingSave({
  itemId,
  isOwner,
  expectedUpdatedAt,
  values,
  mediaItems,
  removedRemoteIds,
  initialRemoteOrder,
  uploadQueueRef,
  setMediaItems,
  setErrorMsg,
  validate,
}: UseEditListingSaveParams) {
  const { t } = useAppTranslation('listing');
  const { show: showToast } = useToast();
  const queryClient = useQueryClient();
  const { refreshListings } = useBackendData();
  const scope = useSyncExternalStore(subscribeAccountScope, getAccountScope, getAccountScope);
  const key = scope.ownerId ? listingRevisionKey(scope.ownerId, itemId) : '';
  const [stored] = useMMKVString(appStorage, key);
  const pending = scope.ownerId ? decodePendingRevision(stored, scope.ownerId, itemId) : null;

  const [isSaving, setIsSaving] = useState(false);
  const [saveStage, setSaveStage] = useState<EditListingSaveStage>('idle');
  const [missingRevision, setMissingRevision] = useState<string | null>(null);
  const [unreachableRevision, setUnreachableRevision] = useState<string | null>(null);
  const attempt = useRef<symbol | null>(null);
  const mounted = useRef(false);
  const currentListing = useRef(itemId);
  currentListing.current = itemId;
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    attempt.current = null;
    setIsSaving(false);
    setSaveStage('idle');
  }, [itemId, scope.generation]);
  const canRetry = pending != null && pending.request.revisionId === missingRevision;
  const isCurrent = (activeScope: AccountScope) =>
    mounted.current && currentListing.current === itemId && isAccountScopeCurrent(activeScope);

  const { title, description, price, originalPrice, minOfferPct, acceptsOffers, category, subcategory, brand, size, condition, sustainabilityTags, materialComposition, weightKg, shippingMethod, shippingPayer } = values;

  function reportFailure(message: string) {
    setSaveStage('failed_recoverable');
    setErrorMsg(message);
    showToast(message, 'error');
  }

  function presentRevision(result: ListingRevisionResult, activeScope: AccountScope) {
    if (!isCurrent(activeScope)) return;
    if (result.status === 'confirmed') {
      uploadQueueRef.current.reset();
      setSaveStage('completed');
      consumeListingRevision(activeScope, itemId, result.receipt.revisionId);
      haptics.success();
      const held = result.receipt.status === 'risk_pending';
      showToast(held ? t('listing:edit.revisionHeld', { defaultValue: 'Changes saved. This listing is under review.' })
        : result.publishing ? t('sell:draft.published') : t('listing:edit.updated'), held ? 'info' : 'success');
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (activeScope.ownerId) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(activeScope.ownerId) });
      }
    } else if (result.status === 'rejected') {
      const details = result.error instanceof ApiRequestError && isRecord(result.error.details) ? result.error.details : null;
      let message = t('listing:edit.updateFailed');
      if (details?.code === 'LISTING_STALE' || details?.code === 'MEDIA_MANIFEST_MISMATCH') {
        message = t('listing:edit.revisionConflict', { defaultValue: 'This listing changed while you were editing. Reload it before saving again.' });
      } else if (details?.code === 'MEDIA_NOT_PUBLISHED') {
        message = t('listing:edit.revisionProcessing', { defaultValue: 'A photo or video is still processing. Try saving again in a moment.' });
      } else if (details?.status === 'not_sent') {
        message = t('listing:edit.updateOffline', { defaultValue: 'Reconnect to save your changes.' });
      }
      reportFailure(message);
    } else if (result.status === 'storage_error') {
      reportFailure(t('listing:edit.revisionStorageError', { defaultValue: 'Save recovery is unavailable on this device.' }));
    }
  }

  const handleSave = async (options?: { targetStatus?: 'active' }) => {
    if (attempt.current || pending || saveStage === 'completed') return;
    const error = validate();
    if (error) {
      setErrorMsg(error);
      setSaveStage('failed_recoverable');
      haptics.error();
      return;
    }
    if (!isOwner || !scope.ownerId) {
      setErrorMsg(t('listing:edit.noPermission'));
      setSaveStage('failed_recoverable');
      return;
    }
    if (!expectedUpdatedAt) {
      reportFailure(t('listing:edit.revisionReload', { defaultValue: 'Reload this listing to save the current version.' }));
      return;
    }
    setErrorMsg('');
    const operation = Symbol();
    attempt.current = operation;
    setIsSaving(true);

    try {
      const newLocalItems = mediaItems.filter((m) => m.source === 'local');
      let queueItems: ReturnType<MediaUploadQueue['getItems']> = [];

      // 1. Upload new local media via queue (if any)
      if (newLocalItems.length > 0) {
        setSaveStage('uploading_media');
        const queue = uploadQueueRef.current;
        const assets = newLocalItems.map((m) => ({
          id: m.id,
          uri: m.uri,
          fileName: m.fileName ?? m.uri.split('/').pop() ?? 'photo.jpg',
          mimeType: m.mimeType ?? 'image/jpeg',
          kind: m.kind,
          fileSize: m.fileSize,
          width: m.width,
          height: m.height,
          durationMs: m.durationMs }));
        await queue.addAssets(assets);
        if (!isCurrent(scope)) return;
        await queue.run();
        if (!isCurrent(scope)) return;
        queueItems = queue.getItems();
        setMediaItems((prev) =>
          prev.map((m) => {
            const qi = queueItems.find((q) => q.id === m.id);
            if (!qi) return m;
            return {
              ...m,
              status: qi.state === 'uploaded' ? 'uploaded' : qi.state === 'failed' ? 'failed' : m.status,
              publicUrl: qi.publicUrl || m.publicUrl,
              error: qi.error || m.error };
          })
        );

        const failedItems = queueItems.filter((q) => q.state === 'failed');
        if (failedItems.length > 0) {
          setSaveStage('failed_recoverable');
          setErrorMsg(t('listing:edit.mediaFailedRetry'));
          haptics.error();
          return;
        }
      }

      // The upload queue prepares files; only the revision request exposes them.
      if (!isCurrent(scope)) return;
      const { attachmentOrder, coverMediaId, uploadedItems } =
        buildEditAttachmentManifest(mediaItems, queueItems, removedRemoteIds, itemId);
      const currentUploadIds = new Set(newLocalItems.map((item) => item.id));
      const uploads = uploadedItems.filter((item) => currentUploadIds.has(item.id));
      if (uploads.length !== currentUploadIds.size) {
        throw new Error(t('listing:edit.mediaFailedRetry'));
      }
      const attachments = uploads.map((item) => {
        const id = `${itemId}_media_${item.id}`;
        const draft = newLocalItems.find((entry) => entry.id === item.id);
        return {
          id,
          imageUrl: item.publicUrl!,
          finalizationId: item.finalizationId!,
          sortOrder: attachmentOrder.indexOf(id),
          mediaWidth: item.mediaWidth ?? item.asset.width,
          mediaHeight: item.mediaHeight ?? item.asset.height,
          mediaType: item.asset.kind === 'video' ? 'video' as const : 'image' as const,
          posterUrl: draft?.posterUrl ?? null,
          blurhash: item.blurhash ?? draft?.blurhash ?? null,
          focalX: draft?.focalPoint?.x ?? null,
          focalY: draft?.focalPoint?.y ?? null,
        };
      });
      const mediaChanged = attachments.length > 0 || removedRemoteIds.length > 0
        || attachmentOrder.length !== initialRemoteOrder.length
        || attachmentOrder.some((id, index) => id !== initialRemoteOrder[index]);
      const legacyCoverId = mediaItems.find((item) => item.source === 'remote' && !item.mediaId)?.id;
      const removed = removedRemoteIds.filter((id) => id !== `remote_${itemId}_0`);

      setSaveStage('updating_listing');
      const changes: ListingRevisionInput['changes'] = {
        title: title.trim(),
        description: description.trim(),
        priceGbp: Number(sanitizeDecimalInput(price)),
        // Same semantics as the create path: the picker's display name,
        // not a lowercased key — multiword categories like 'Kids & Baby'
        // round-trip intact.
        category: category || undefined,
        // Same convention as create — the second-level taxonomy display
        // name. The PATCH schema accepts min(1) or omitted, so '' is not a
        // legal clear value; the row is cleared only by picking a new type
        // (category change resets it before save).
        subcategory: subcategory || undefined,
        brand: brand || undefined,
        size: size || undefined,
        condition: condition || undefined,
        // Seller-declared sustainability inputs — create publishes them and
        // the PATCH schema accepts them (sustainability_tags as an array:
        // [] clears; material_composition/weight_kg are optional, not
        // nullable — an empty field is omitted rather than sent as '').
        sustainabilityTags: [...sustainabilityTags],
        materialComposition: materialComposition.trim() || undefined,
        weightKg: (() => {
          const trimmedWeight = weightKg.trim();
          if (trimmedWeight === '') return undefined;
          const w = Number(sanitizeDecimalInput(trimmedWeight));
          return Number.isFinite(w) && w > 0 ? w : undefined;
        })(),
        originalPriceGbp: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        // '' clears the floor (PATCH null semantics); a set value is already
        // validated as an integer 0–100 by validateEditListingFields.
        minOfferPct: minOfferPct.trim() === '' ? null : Number(minOfferPct),
        acceptsOffers,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
        ...(mediaChanged ? {
          attachmentOrder,
          removedAttachmentIds: removed.length > 0 ? removed : undefined,
          coverMediaId: coverMediaId ?? null,
        } : {}),
        status: options?.targetStatus,
        expectedUpdatedAt,
      };
      const result = await runListingRevision(scope, itemId, {
        kind: 'submit',
        input: { changes, attachments, legacyCoverId: mediaChanged ? legacyCoverId : undefined },
      });
      presentRevision(result, scope);
    } catch {
      if (isCurrent(scope)) {
        reportFailure(t('listing:edit.mediaFailedRetry'));
      }
    } finally {
      if (attempt.current === operation) {
        attempt.current = null;
        if (mounted.current) setIsSaving(false);
      }
    }
  };

  const handleRecovery = async (kind: 'check' | 'retry') => {
    if (!pending || attempt.current || (kind === 'retry' && !canRetry)) return;
    const operation = Symbol();
    attempt.current = operation;
    setIsSaving(true);
    setSaveStage(kind === 'check' ? 'checking_revision' : 'updating_listing');
    setMissingRevision(null);
    setUnreachableRevision(null);
    setErrorMsg('');
    try {
      const result = await runListingRevision(scope, itemId, { kind, revisionId: pending.request.revisionId });
      if (!isCurrent(scope)) return;
      if (result.status === 'missing') setMissingRevision(pending.request.revisionId);
      if (result.status === 'unconfirmed' || result.status === 'storage_error') {
        setUnreachableRevision(pending.request.revisionId);
      }
      presentRevision(result, scope);
    } finally {
      if (attempt.current === operation) {
        attempt.current = null;
        if (mounted.current) setIsSaving(false);
      }
    }
  };

  return {
    isSaving,
    saveStage: (pending && saveStage !== 'completed' && !isSaving ? 'unconfirmed' : saveStage) as EditListingSaveStage,
    pendingRevision: pending != null,
    canRetryRevision: canRetry,
    checkFailed: pending != null && pending.request.revisionId === unreachableRevision,
    checkSave: () => handleRecovery('check'),
    retrySameSave: () => handleRecovery('retry'),
    handleSave,
  };
}
