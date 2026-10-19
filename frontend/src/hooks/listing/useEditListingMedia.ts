import { useState, useCallback, useEffect, useRef } from 'react';
import * as ImagePicker from 'expo-image-picker';
import { MediaUploadQueue, type UploadQueueState } from '../../services/mediaUploadQueue';
import {
  getListingMediaSpec,
  pickerMediaKindFilter,
  resolveListingMediaSpec,
  specValidationOptions,
  type ListingMediaSpec,
} from '../../services/listingMediaSpec';
import {
  convertPickerAsset,
  convertCaptureUri,
  validateMediaAssets,
  type ListingMediaDraftItem,
  type MediaEditResult,
  type MediaUploadAsset,
} from '../../utils/mediaUploadAsset';
import { hydrateEditListingMedia } from '../../components/listing/editListingViewModels';
import type { ListingApiItem } from '../../services/listingsApi';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';

/** Project the spec's accepted kinds onto the expo picker's media filter. */
function pickerMediaTypes(spec: ListingMediaSpec) {
  const filter = pickerMediaKindFilter(spec);
  return filter === 'images'
    ? ImagePicker.MediaTypeOptions.Images
    : filter === 'videos'
      ? ImagePicker.MediaTypeOptions.Videos
      : ImagePicker.MediaTypeOptions.All;
}

/** Project a draft item onto the shape validateMediaAssets diff-checks. */
function toExistingAsset(m: ListingMediaDraftItem) {
  return {
    id: m.id,
    uri: m.uri,
    fileName: m.fileName ?? 'existing',
    mimeType: m.mimeType ?? 'image/jpeg',
    kind: m.kind,
    fileSize: m.fileSize,
    width: m.width,
    height: m.height,
    durationMs: m.durationMs };
}

/**
 * Owns the edit-listing media domain: the stable-ID draft items, the remote
 * attachment manifests (removed ids + order) needed by P0-09 patch semantics,
 * the MediaUploadQueue subscription, the flagship camera sheet, and every
 * picker/reorder/remove/retry/transform handler. Extracted verbatim from
 * EditListingScreen — the queue snapshot dies with the screen and is reset on
 * unmount so a later edit of the same listing starts clean.
 */
export function useEditListingMedia(
  itemId: string,
  setErrorMsg: (msg: string) => void,
) {
  const { t } = useAppTranslation('listing');
  const [mediaItems, setMediaItems] = useState<ListingMediaDraftItem[]>([]);
  // P0-09: Track remote media mutations so removals, reorders and cover
  // changes are detected and persisted. The API needs explicit
  // `attachmentOrder` and `removedAttachmentIds` manifests — without these
  // the patch is a no-op for remote media.
  const [removedRemoteIds, setRemovedRemoteIds] = useState<string[]>([]);
  const [remoteMediaOrder, setRemoteMediaOrder] = useState<string[]>([]);
  const [initialRemoteOrder, setInitialRemoteOrder] = useState<string[]>([]);
  const [cameraSheetVisible, setCameraSheetVisible] = useState(false);

  // Server-driven media spec (docs 121 §C.2 / D14): accepted formats and
  // caps come from GET /uploads/policy once per session, and that route now
  // answers — the caps a seller sees are stated by the API. The pinned fallback
  // (which mirrors the server's own defaults) is what an offline or failed read
  // degrades to, so no fetch failure can strand the media strip.
  const [mediaSpec, setMediaSpec] = useState<ListingMediaSpec>(resolveListingMediaSpec);
  useEffect(() => {
    let alive = true;
    void getListingMediaSpec().then((spec) => {
      if (alive) setMediaSpec(spec);
    });
    return () => { alive = false; };
  }, []);

  /* ── upload queue ── */
  const uploadQueueRef = useRef(new MediaUploadQueue());
  const [queueState, setQueueState] = useState<UploadQueueState>(uploadQueueRef.current.getState());
  useEffect(() => {
    const unsub = uploadQueueRef.current.subscribe((s) => setQueueState(s));
    return () => {
      unsub();
      // The snapshot dies with the screen — reset so a later edit of the
      // same listing starts from a clean queue.
      uploadQueueRef.current.reset();
    };
  }, []);

  /* ── hydration ── */
  const hydrate = useCallback((l: ListingApiItem) => {
    const { items, remoteIds } = hydrateEditListingMedia(l, itemId);
    setMediaItems(items);
    setRemoteMediaOrder(remoteIds);
    setInitialRemoteOrder(remoteIds);
    setRemovedRemoteIds([]);
  }, [itemId]);

  /* ── media handling ── */
  const appendPhotoAsset = useCallback((asset: MediaUploadAsset) => {
    setMediaItems((prev) => {
      if (prev.some((m) => m.uri === asset.uri)) return prev;
      const draftItem: ListingMediaDraftItem = {
        id: asset.id,
        uri: asset.uri,
        kind: asset.kind,
        source: 'local',
        fileName: asset.fileName,
        mimeType: asset.mimeType,
        fileSize: asset.fileSize,
        width: asset.width,
        height: asset.height,
        durationMs: asset.durationMs,
        status: 'draft' };
      return [...prev, draftItem].slice(0, mediaSpec.maxCount);
    });
  }, [mediaSpec.maxCount]);

  const handlePickFromLibrary = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(t('listing:edit.allowGallery'));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: pickerMediaTypes(mediaSpec),
        allowsMultipleSelection: true,
        allowsEditing: false,
        selectionLimit: Math.max(1, mediaSpec.maxCount - mediaItems.length),
        quality: 0.9 });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const assets = result.assets.map(convertPickerAsset);
        const existing = mediaItems.map(toExistingAsset);
        const validation = validateMediaAssets(assets, existing, specValidationOptions(mediaSpec));

        if (validation.errors.length > 0) {
          const skipped = validation.errors.map((e) => e.message).join('. ');
          if (skipped) setErrorMsg(skipped);
        }

        for (const asset of validation.assets) {
          appendPhotoAsset(asset);
        }
        if (validation.assets.length > 0) {
          haptics.success();
        }
      }
    } catch {
      setErrorMsg(t('listing:edit.couldNotOpenLibrary'));
    }
  }, [appendPhotoAsset, mediaItems, mediaSpec, setErrorMsg, t]);

  const handlePickFromCamera = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(t('listing:edit.allowCamera'));
        return;
      }
      setCameraSheetVisible(true);
    } catch {
      setErrorMsg(t('listing:edit.couldNotOpenCamera'));
    }
  }, [setErrorMsg, t]);

  const handleCameraCapture = useCallback((uris: string[]) => {
    if (uris.length === 0) return;
    const assets = uris.map(convertCaptureUri);
    const existing = mediaItems.map(toExistingAsset);
    const validation = validateMediaAssets(assets, existing, specValidationOptions(mediaSpec));
    if (validation.errors.length > 0) {
      setErrorMsg(validation.errors.map((e) => e.message).join('. '));
    }
    for (const a of validation.assets) {
      appendPhotoAsset(a);
    }
    if (validation.assets.length > 0) {
      haptics.success();
    }
    setCameraSheetVisible(false);
  }, [appendPhotoAsset, mediaItems, mediaSpec, setErrorMsg]);

  const handleRemoveItem = useCallback((id: string) => {
    const item = mediaItems.find((m) => m.id === id);
    if (!item) return;
    haptics.tap();
    if (item.source === 'remote') {
      const remoteId = item.mediaId ?? item.id;
      setRemovedRemoteIds((prev) => prev.includes(remoteId) ? prev : [...prev, remoteId]);
      setRemoteMediaOrder((prev) => prev.filter((rid) => rid !== remoteId));
    } else {
      uploadQueueRef.current.removeItem(id);
    }
    setMediaItems((prev) => prev.filter((m) => m.id !== id));
  }, [mediaItems]);

  const handleRetryItem = useCallback((id: string) => {
    const queue = uploadQueueRef.current;
    const ok = queue.retryItem(id);
    if (ok) {
      setMediaItems((prev) =>
        prev.map((m) =>
          m.id === id ? { ...m, status: 'pending', error: undefined } : m
        )
      );
      haptics.tap();
    } else {
      haptics.warning();
    }
  }, []);

  const handleReorder = useCallback((newOrderedIds: string[]) => {
    const itemMap = new Map(mediaItems.map((m) => [m.id, m]));
    const next = newOrderedIds.map((id) => itemMap.get(id)).filter(Boolean) as ListingMediaDraftItem[];
    setMediaItems(next);
    setRemoteMediaOrder(next.filter((m) => m.source === 'remote').map((m) => m.mediaId ?? m.id));
    haptics.tap();
  }, [mediaItems]);

  const canRemoveItem = useCallback((id: string) => {
    const item = mediaItems.find((m) => m.id === id);
    return !!item;
  }, [mediaItems]);

  // Transform item (crop/rotate/flip): the crop sheet hands back a typed
  // MediaEditResult — output uri, measured output dims and output-space
  // focal — stored verbatim on the item as `editResult` (the CroppingInfo
  // analog, docs 121 §C.2). A same-URI result is a focal-only update; only
  // a real URI replacement clears publicUrl and re-queues the item.
  const handleTransformItem = useCallback((id: string, edit: MediaEditResult) => {
    setMediaItems((prev) =>
      prev.map((m) => {
        if (m.id !== id) return m;
        const uriChanged = edit.uri !== m.uri;
        return {
          ...m,
          ...(uriChanged ? { uri: edit.uri, publicUrl: undefined, status: 'draft' as const } : {}),
          ...(edit.focalPoint ? { focalPoint: edit.focalPoint } : {}),
          ...(edit.width !== undefined ? { width: edit.width } : {}),
          ...(edit.height !== undefined ? { height: edit.height } : {}),
          editResult: edit };
      })
    );
  }, []);

  return {
    mediaItems,
    mediaSpec,
    setMediaItems,
    removedRemoteIds,
    remoteMediaOrder,
    initialRemoteOrder,
    uploadQueueRef,
    queueState,
    cameraSheetVisible,
    setCameraSheetVisible,
    hydrate,
    handlePickFromLibrary,
    handlePickFromCamera,
    handleCameraCapture,
    handleRemoveItem,
    handleRetryItem,
    handleReorder,
    canRemoveItem,
    handleTransformItem };
}
