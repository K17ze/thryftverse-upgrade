import { useState, useCallback } from 'react';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../platform/server/queryKeys';
import { useToast } from '../../context/ToastContext';
import { useBackendData } from '../../context/BackendDataContext';
import { patchListingOnApi, createListingImageOnApi } from '../../services/listingsApi';
import { ApiRequestError } from '../../lib/apiClient';
import type { MediaUploadQueue } from '../../services/mediaUploadQueue';
import type { ListingMediaDraftItem } from '../../utils/mediaUploadAsset';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { haptics } from '../../utils/haptics';
import { useStore } from '../../store/useStore';
import {
  buildEditAttachmentManifest,
  type EditListingFieldValues,
  type EditListingSaveStage,
} from '../../components/listing/editListingViewModels';
import { t as legacyT } from '../../i18n';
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
  uploadQueueRef: React.MutableRefObject<MediaUploadQueue>;
  setMediaItems: React.Dispatch<React.SetStateAction<ListingMediaDraftItem[]>>;
  setErrorMsg: (msg: string) => void;
  validate: () => string;
}

/**
 * Owns the edit-listing save pipeline: validate → upload new local media via
 * the queue → attach uploads with deterministic ids → build the attachment
 * manifest → patch listing metadata → invalidate caches → navigate back.
 * Manages `isSaving`/`saveStage` so the footer can render the staged
 * progress. Extracted verbatim from EditListingScreen's handleSave.
 */
export function useEditListingSave({
  itemId,
  isOwner,
  expectedUpdatedAt,
  values,
  mediaItems,
  removedRemoteIds,
  uploadQueueRef,
  setMediaItems,
  setErrorMsg,
  validate,
}: UseEditListingSaveParams) {
  const { t } = useAppTranslation('listing');
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { show: showToast } = useToast();
  const queryClient = useQueryClient();
  const { refreshListings } = useBackendData();
  const currentUser = useStore((s) => s.currentUser);

  const [isSaving, setIsSaving] = useState(false);
  const [saveStage, setSaveStage] = useState<EditListingSaveStage>('idle');

  const { title, description, price, originalPrice, minOfferPct, acceptsOffers, category, subcategory, brand, size, condition, sustainabilityTags, materialComposition, weightKg, shippingMethod, shippingPayer } = values;

  /**
   * The full save pipeline — validate → upload media → attach → PATCH.
   * `options.targetStatus` rides the same patch: a server draft publishes
   * through this path by sending `status: 'active'`; activation
   * completeness stays server-side, so a failed activation lands in the
   * normal catch → errorMsg branch rather than a client pre-check.
   */
  const handleSave = useCallback(async (options?: { targetStatus?: 'active' }) => {
    const error = validate();
    if (error) {
      setErrorMsg(error);
      setSaveStage('failed_recoverable');
      haptics.error();
      return;
    }
    if (!isOwner) {
      setErrorMsg(t('listing:edit.noPermission'));
      setSaveStage('failed_recoverable');
      return;
    }
    setErrorMsg('');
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
        await queue.run();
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

      // 2. Build the attachment manifest from the current mediaItems
      //    order. Remote items map to their backend mediaId; newly
      //    uploaded local items map to the deterministic attachment id
      //    used below. This is what tells the backend the final order,
      //    removals and cover — and it is the authoritative source for
      //    each new attachment's sortOrder (a reordered local item can
      //    sit anywhere in the list, not just after the remotes).
      const { attachmentOrder, coverMediaId, coverItem, coverUri, coverFinalizationId, uploadedItems } =
        buildEditAttachmentManifest(mediaItems, queueItems, removedRemoteIds, itemId);

      // 3. Attach uploaded images with deterministic IDs at their
      //    manifest position.
      for (const qi of uploadedItems) {
        const attachmentId = `${itemId}_media_${qi.id}`;
        const draftItem = mediaItems.find((m) => m.id === qi.id);
        await createListingImageOnApi({
          id: attachmentId,
          listingId: itemId,
          imageUrl: qi.publicUrl!,
          sortOrder: Math.max(0, attachmentOrder.indexOf(attachmentId)),
          // Processor-measured geometry wins over the raw asset dims —
          // EXIF orientation is baked in server-side and can flip
          // portrait↔landscape relative to what the picker reported.
          mediaWidth: qi.mediaWidth ?? qi.asset.width,
          mediaHeight: qi.mediaHeight ?? qi.asset.height,
          mediaType: qi.asset.kind === 'video' ? 'video' : 'image',
          finalizationId: qi.finalizationId!,
          posterUrl: draftItem?.posterUrl ?? null,
          blurhash: qi.blurhash ?? draftItem?.blurhash ?? null,
          focalX: draftItem?.focalPoint?.x ?? null,
          focalY: draftItem?.focalPoint?.y ?? null,
        });
      }

      // 4. Patch listing metadata (text fields + attachment manifest + cover)
      setSaveStage('updating_listing');
      if (coverItem && !coverUri) {
        throw new Error(t('listing:edit.mediaFailedRetry'));
      }
      const patched = await patchListingOnApi(itemId, {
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
        imageUrl: coverUri,
        coverFinalizationId,
        attachmentOrder,
        removedAttachmentIds: removedRemoteIds.length > 0 ? removedRemoteIds : undefined,
        coverMediaId: coverMediaId ?? null,
        // draft→publish: the only difference from a field save is the
        // requested lifecycle target; the server decides the landing
        // status (a held activation lands 'risk_pending', never 'active').
        status: options?.targetStatus,
        expectedUpdatedAt: expectedUpdatedAt ?? undefined });

      const publishing = options?.targetStatus === 'active';
      // The committed landing status is the truth for a publish — surface
      // it rather than claiming "published" for a risk-held row.
      const landedStatus = publishing ? patched.status ?? 'active' : undefined;

      // Results are synced into state and attachments are created — drop
      // the queue snapshot so nothing leaks into a future save.
      uploadQueueRef.current.reset();

      setSaveStage('completed');
      haptics.success();
      if (publishing) {
        showToast(
          landedStatus === 'active' ? t('sell:draft.published') : legacyT('manage.stateChanged'),
          landedStatus === 'active' ? 'success' : 'info',
        );
      } else {
        showToast(t('listing:edit.updated'), 'success');
      }
      // Refresh feed + invalidate cached detail so the edit propagates
      // immediately when the user returns to the feed or profile.
      void refreshListings();
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
      if (currentUser?.id) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.user.listingsAll(currentUser.id) });
      }
      navigation.goBack();
    } catch (e) {
      // 409 — the listing's `updatedAt` moved on since this form was loaded:
      // another device/session edited it. Surface an honest conflict state
      // instead of a generic failure so the user reloads rather than
      // overwriting someone else's changes on retry.
      const isConflict = e instanceof ApiRequestError && e.status === 409;
      const message = isConflict ? legacyT('listing.edit.editedElsewhere') : t('listing:edit.updateFailed');
      setSaveStage('failed_recoverable');
      setErrorMsg(message);
      showToast(message, 'error');
    } finally {
      setIsSaving(false);
    }
  }, [validate, isOwner, itemId, expectedUpdatedAt, title, description, price, brand, size, condition, category, subcategory, sustainabilityTags, materialComposition, weightKg, originalPrice, minOfferPct, acceptsOffers, shippingMethod, shippingPayer, mediaItems, removedRemoteIds, setErrorMsg, setMediaItems, uploadQueueRef, showToast, navigation, queryClient, refreshListings, currentUser?.id, t]);

  return { isSaving, saveStage, handleSave };
}
