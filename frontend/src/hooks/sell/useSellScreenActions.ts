import { useCallback, useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';

import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import {
  composeDescriptionWithTags,
  getPickerOptionsForMode,
  parseMinOfferPct,
  sanitizeShareCountInput,
} from '../../utils/sellScreenLogic';
import { resolveTaxonomyName, resolveTaxonomyNodeId } from './listingDraftModel';
import { haptics } from '../../utils/haptics';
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
  materializePickedAssets,
  validateMediaAssets,
  type ListingMediaDraftItem,
  type MediaEditResult,
  type MediaUploadAsset,
  type MediaValidationOptions,
} from '../../utils/mediaUploadAsset';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  getListingModeFromLabel,
  getListingModeLabel,
} from '../../constants/listingModes';
import { parseShippingCostMinor } from '../../components/sell/shippingOptionsModel';
import type { AutocompleteSuggestion } from '../../services/searchAutocompleteApi';

import { useListingPublishPipeline } from './useListingPublishPipeline';
import type { SellScreenDataResult } from './useSellScreenData';
import type { SellScreenFormResult } from './useSellScreenForm';

export interface SellScreenActionsParams {
  data: SellScreenDataResult;
  form: SellScreenFormResult;
}

export interface SellScreenActionsResult {
  // Tag handlers
  handleTagSubmit: () => void;
  removeTag: (tag: string) => void;
  handleTagSuggestionPick: (suggestion: AutocompleteSuggestion) => void;

  // Autofill
  handleApplyAutofill: () => void;

  // Photo/media handlers
  handlePickFromLibrary: () => Promise<void>;
  handlePickFromCamera: () => Promise<void>;
  handleCameraCapture: (uris: string[]) => void;
  cameraSheetVisible: boolean;
  setCameraSheetVisible: (visible: boolean) => void;
  removeItem: (itemId: string) => void;
  handleRetryItem: (itemId: string) => void;
  handleReorderIds: (newOrderedIds: string[]) => void;
  /** Typed edit result (uri + output dims + focal) — the CroppingInfo
   *  analog carried on the item as `editResult` (docs 121 §C.2 / D14). */
  handleTransformItem: (itemId: string, edit: MediaEditResult) => void;
  /** The resolved listing media spec (server policy or pinned fallback) —
   *  the picker cap and format contract for this surface. */
  mediaSpec: ListingMediaSpec;

  // Price handlers
  handlePriceChange: (text: string) => void;
  handleShareCountChange: (value: string) => void;

  // Picker handlers
  getPickerOptions: () => string[];
  getPickerSelected: () => string;
  handlePickerSelect: (val: string) => void;

  // Preview
  handlePreview: () => void;

  // Publish pipeline
  isPublishing: boolean;
  /** True while a server-side draft save is in flight. */
  isSavingDraft: boolean;
  publicationStage: ReturnType<typeof useListingPublishPipeline>['publicationStage'];
  handlePublish: () => Promise<void>;
  /** Persist the current draft server-side (status 'draft'). Resolves true
   *  only when the write was committed — callers must not claim a save
   *  otherwise. */
  handleSaveDraft: () => Promise<boolean>;
  publishDisabled: boolean;
}

/**
 * Builds the `existing` media list (as `MediaUploadAsset`) from the current
 * draft items, used as the baseline for duplicate/limit validation in
 * `validateMediaAssets`.
 */
function buildExistingMediaList(
  mediaDraftItems: ListingMediaDraftItem[],
): MediaUploadAsset[] {
  return mediaDraftItems.map((m) => ({
    id: m.id,
    uri: m.uri,
    fileName: m.fileName ?? 'existing',
    mimeType: m.mimeType ?? 'image/jpeg',
    kind: m.kind,
    fileSize: m.fileSize,
    width: m.width,
    height: m.height,
    durationMs: m.durationMs,
  }));
}

/**
 * Runs media validation against the existing list, surfaces any validation
 * errors via `setErrorMsg`, appends the valid assets through `appendFn`, and
 * returns the assets that passed validation. Centralises the validate →
 * report → append flow shared by library picking and camera capture; the
 * returned list is also what selection-time upload enqueueing consumes.
 */
function processValidatedAssets(
  assets: MediaUploadAsset[],
  existing: MediaUploadAsset[],
  options: MediaValidationOptions,
  appendFn: (asset: MediaUploadAsset) => void,
  setErrorMsg: (msg: string) => void,
): MediaUploadAsset[] {
  const validation = validateMediaAssets(assets, existing, options);
  if (validation.errors.length > 0) {
    const skipped = validation.errors.map((e) => e.message).join('. ');
    if (skipped) setErrorMsg(skipped);
  }
  for (const asset of validation.assets) {
    appendFn(asset);
  }
  return validation.assets;
}

/**
 * Owns the action domain for the sell screen: all useCallback handlers for
 * image picking, tag management, autofill, picker selection, price input,
 * preview navigation, and the listing publish pipeline. Receives the data
 * and form results so actions can read current state and dispatch updates
 * without re-declaring any state ownership.
 */
export function useSellScreenActions(params: SellScreenActionsParams): SellScreenActionsResult {
  const { data, form } = params;
  const { t: tListing } = useAppTranslation('listing');
  const {
    values, setters, photos, mediaDraftItems, setMediaDraftItems,
    uploadQueueRef, setErrors, setErrorMsg,
    pickerMode, setPickerMode, autofillSuggestion, setAutofillDismissed,
    setTagSuggestions, setTagSuggestionsVisible,
    navigation, updateSellDraft, currentUser, isOffline, pickerTaxonomy,
    categoryNodes,
  } = data;

  const {
    title, desc, price, originalPrice, minOfferPct, acceptsOffers, tags, sustainabilityTags, materialComposition, weightKg, tagInput, category, subcategory, brand, size, condition,
    shippingMethod, shippingPayer, shippingCostText, dispatchDays, deliveryEstimate, localPickup, returnPolicy, listingMode, coOwnEnabled,
    shareCountInput, sharePriceInput, offeringWindowHours, authPhotos,
    startingBid, reservePrice, auctionDurationHours,
    attributes, scheduledAt,
  } = values;

  const {
    setTitle, setBrand, setCategory, setSubcategory, setTags, setTagInput,
    setPrice, setShareCountInput, setListingMode,
    setAuthPhotos,
  } = setters;

  const { completeness, publishReady } = form;

  // ── Flagship camera sheet state ──
  // Replaces the system camera (ImagePicker.launchCameraAsync) with the
  // in-app CreatorCamera via ListingCameraSheet. The sheet is rendered by
  // SellScreen and controlled by this visibility state.
  const [cameraSheetVisible, setCameraSheetVisible] = useState(false);

  // Server-driven media spec (docs 121 §C.2 / D14): accepted formats and
  // caps come from GET /uploads/policy once per session, and that route now
  // answers — the caps a seller sees are stated by the API. The pinned fallback
  // (which mirrors the server's own defaults) is what an offline or failed read
  // degrades to, so no fetch failure can strand photo picking.
  const [mediaSpec, setMediaSpec] = useState<ListingMediaSpec>(resolveListingMediaSpec);
  useEffect(() => {
    let alive = true;
    void getListingMediaSpec().then((spec) => {
      if (alive) setMediaSpec(spec);
    });
    return () => { alive = false; };
  }, []);

  /* -- autofill -- */
  const handleApplyAutofill = useCallback(() => {
    if (autofillSuggestion.title && !title) setTitle(autofillSuggestion.title);
    if (autofillSuggestion.brand && !brand) setBrand(autofillSuggestion.brand);
    // The suggestion is a taxonomy display NAME (useListingAutofill gates
    // it through the vocabulary); the form stores the id contract.
    if (autofillSuggestion.category && !category) {
      const id = resolveTaxonomyNodeId(
        autofillSuggestion.category,
        categoryNodes.filter((n) => n.parentId === null),
      );
      if (id) setCategory(id);
    }
    setAutofillDismissed(true);
    haptics.tap();
  }, [autofillSuggestion, title, brand, category, setTitle, setBrand, setCategory, setAutofillDismissed, categoryNodes]);

  /* -- tag handling -- */
  const handleTagSubmit = useCallback(() => {
    const raw = tagInput.trim().toLowerCase();
    if (!raw) return;
    const parts = raw.split(/[,\s]+/).filter(Boolean);
    const next = [...new Set([...tags, ...parts])].slice(0, 8);
    setTags(next);
    setTagInput('');
    haptics.tap();
  }, [tagInput, tags, setTags, setTagInput]);

  const removeTag = useCallback((tag: string) => {
    setTags((prev) => prev.filter((x) => x !== tag));
  }, [setTags]);

  const handleTagSuggestionPick = useCallback((suggestion: AutocompleteSuggestion) => {
    const raw = suggestion.query.trim().toLowerCase();
    if (!raw) return;
    const parts = raw.split(/[,\s]+/).filter(Boolean);
    setTags((prev) => [...new Set([...prev, ...parts])].slice(0, 8));
    setTagInput('');
    setTagSuggestions([]);
    setTagSuggestionsVisible(false);
    haptics.tap();
  }, [setTags, setTagInput, setTagSuggestions, setTagSuggestionsVisible]);

  /* -- photo handling -- */
  const appendPhotoAsset = useCallback((asset: MediaUploadAsset) => {
    setMediaDraftItems((prev) => {
      // Safety net: validation in handlePickFromLibrary/handleCameraCapture is
      // the single gatekeeper against the spec's maxCount. If we are already at
      // the limit (e.g. a race between validation and append), drop silently
      // rather than slicing — slicing could evict a different item than the
      // one that exceeded the budget.
      if (prev.length >= mediaSpec.maxCount) return prev;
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
      const next = [...prev, draftItem];
      if (listingMode === 'co_own' && coOwnEnabled && authPhotos.length === 0) {
        setAuthPhotos(next.filter((m) => m.kind === 'image').map((m) => m.uri).slice(0, 2));
      }
      return next;
    });
  }, [listingMode, coOwnEnabled, authPhotos.length, mediaSpec.maxCount, setMediaDraftItems, setAuthPhotos]);

  /**
   * Selection-time upload start. The moment validated assets land in the
   * draft they enter the queue and the bytes upload in the background, so
   * publish consumes already-uploaded assets instead of charging the seller
   * the full upload latency at tap time — and a failure surfaces here as a
   * per-photo failed state (the studio's retry ring) while there is still
   * time to act on it, instead of blocking the whole publication.
   *
   * co_own is the exception: that publish redirects to CreateCoOwn, which
   * builds its listing from the `authPhotos` URIs — this queue's bytes would
   * never be referenced, so uploading them would burn the seller's data plan
   * on objects no listing points at. A later mode switch still works:
   * executePublication enqueues whatever is missing at publish time.
   */
  const enqueueForBackgroundUpload = useCallback((assets: MediaUploadAsset[]) => {
    if (assets.length === 0) return;
    if (listingMode === 'co_own') return;
    const queue = uploadQueueRef.current;
    // Order matters: start() only AFTER addAssets resolves. start() against a
    // queue that has not absorbed the new assets yet snapshots the pending
    // set without them, and nothing restarts the loop on a late append.
    void queue.addAssets(assets).then(() => queue.start());
  }, [listingMode, uploadQueueRef]);

  const handlePickFromLibrary = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(tListing('create.errorGalleryAccess'));
        return;
      }
      // The spec drives what the picker even offers — a policy that accepts
      // only images must not present videos for the validator to reject.
      const kindFilter = pickerMediaKindFilter(mediaSpec);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: kindFilter === 'images'
          ? ImagePicker.MediaTypeOptions.Images
          : kindFilter === 'videos'
            ? ImagePicker.MediaTypeOptions.Videos
            : ImagePicker.MediaTypeOptions.All,
        allowsMultipleSelection: true,
        allowsEditing: false,
        selectionLimit: Math.max(1, mediaSpec.maxCount - mediaDraftItems.length),
        quality: 0.9 });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        // Materialize provider grants (content://) into app-owned cache at
        // pick time — a draft persisted with a raw grant dies with the
        // process on Android. Fail-open: a failed copy keeps the grant.
        const assets = await materializePickedAssets(result.assets.map(convertPickerAsset));
        const existing = buildExistingMediaList(mediaDraftItems);
        const appended = processValidatedAssets(
          assets, existing, specValidationOptions(mediaSpec), appendPhotoAsset, setErrorMsg);
        if (appended.length > 0) {
          haptics.success();
          enqueueForBackgroundUpload(appended);
        }
      }
    } catch (e) {
      setErrorMsg(tListing('create.errorPhotoLibrary'));
    }
  }, [appendPhotoAsset, enqueueForBackgroundUpload, mediaDraftItems, mediaSpec, setErrorMsg, tListing]);

  const handlePickFromCamera = useCallback(async () => {
    // No ImagePicker camera pre-request here: ListingCameraSheet's inner
    // CreatorCamera owns the permission UX (its PermissionState flow asks
    // and explains) — pre-requesting would double-prompt. This mirrors
    // useEditListingMedia.handlePickFromCamera.
    setCameraSheetVisible(true);
  }, []);

  // Process URIs captured from ListingCameraSheet / CreatorCamera.
  const handleCameraCapture = useCallback((uris: string[]) => {
    if (uris.length === 0) return;
    const assets = uris.map(convertCaptureUri);
    const existing = buildExistingMediaList(mediaDraftItems);
    const appended = processValidatedAssets(
      assets, existing, specValidationOptions(mediaSpec), appendPhotoAsset, setErrorMsg);
    if (appended.length > 0) {
      haptics.success();
      enqueueForBackgroundUpload(appended);
    }
    setCameraSheetVisible(false);
  }, [appendPhotoAsset, enqueueForBackgroundUpload, mediaDraftItems, mediaSpec, setErrorMsg]);

  const removeItem = useCallback((itemId: string) => {
    setMediaDraftItems((prev) => {
      const item = prev.find((m) => m.id === itemId);
      if (!item) return prev;
      return prev.filter((m) => m.id !== itemId);
    });
    // Drop the queue record too (mirrors useEditListingMedia.handleRemoveItem):
    // an in-flight upload for a removed photo is aborted instead of finishing
    // into an orphan, and a stale record can never shadow a later pick.
    uploadQueueRef.current.removeItem(itemId);
    haptics.tap();
  }, [setMediaDraftItems, uploadQueueRef]);

  const handleRetryItem = useCallback((itemId: string) => {
    const queue = uploadQueueRef.current;
    const ok = queue.retryItem(itemId);
    if (ok) {
      setMediaDraftItems((prev) =>
        prev.map((m) =>
          m.id === itemId ? { ...m, status: 'pending', error: undefined } : m
        )
      );
      haptics.tap();
    } else {
      // Honest dead end: the retry budget is spent (or the record is gone).
      // A silent warning haptic leaves the seller tapping a ring that does
      // nothing while publish stays blocked — say what the recovery is.
      const isVideo = mediaDraftItems.find((m) => m.id === itemId)?.kind === 'video';
      setErrorMsg(
        `This ${isVideo ? 'video' : 'photo'} can't be re-uploaded. Remove it and pick a fresh copy.`,
      );
      haptics.warning();
    }
  }, [uploadQueueRef, setMediaDraftItems, mediaDraftItems, setErrorMsg]);

  const handleReorderIds = useCallback((newOrderedIds: string[]) => {
    setMediaDraftItems((prev) => {
      const itemMap = new Map(prev.map((m) => [m.id, m]));
      return newOrderedIds.map((id) => itemMap.get(id)).filter(Boolean) as ListingMediaDraftItem[];
    });
    haptics.tap();
  }, [setMediaDraftItems]);

  // ── Transform item (crop/rotate/flip) ──
  // The crop sheet hands back a typed MediaEditResult — output uri,
  // measured output dims and output-space focal — stored verbatim on the
  // item as `editResult` (the CroppingInfo analog, docs 121 §C.2). A
  // same-URI result is a focal-only update: it must keep the item's
  // uploaded state — only a real URI replacement clears publicUrl and
  // re-queues the item (mirrors EditListingScreen).
  const handleTransformItem = useCallback((itemId: string, edit: MediaEditResult) => {
    const current = mediaDraftItems.find((m) => m.id === itemId);
    const uriChanged = !!current && edit.uri !== current.uri;
    setMediaDraftItems((prev) =>
      prev.map((m) => {
        if (m.id !== itemId) return m;
        const changed = edit.uri !== m.uri;
        return {
          ...m,
          ...(changed ? { uri: edit.uri, publicUrl: undefined, status: 'draft' as const } : {}),
          ...(edit.focalPoint ? { focalPoint: edit.focalPoint } : {}),
          ...(edit.width !== undefined ? { width: edit.width } : {}),
          ...(edit.height !== undefined ? { height: edit.height } : {}),
          editResult: edit };
      })
    );
    // A real URI replacement produces NEW bytes under the same item id. The
    // queue's record still describes the pre-crop file — and addAssets skips
    // an id it already holds as uploaded, so without this the publish would
    // attach the stale pre-crop image. Drop the record, then enqueue the
    // new bytes under the same selection-time grammar.
    if (uriChanged && current) {
      uploadQueueRef.current.removeItem(itemId);
      enqueueForBackgroundUpload([{
        id: current.id,
        uri: edit.uri,
        fileName: current.fileName ?? 'edited',
        mimeType: current.mimeType ?? 'image/jpeg',
        kind: current.kind,
        width: edit.width,
        height: edit.height,
      }]);
    }
  }, [mediaDraftItems, enqueueForBackgroundUpload, uploadQueueRef, setMediaDraftItems]);

  /* -- price handlers -- */
  const handlePriceChange = useCallback((text: string) => {
    setPrice(sanitizeDecimalInput(text));
  }, [setPrice]);

  const handleShareCountChange = useCallback((value: string) => {
    setShareCountInput(sanitizeShareCountInput(value));
  }, [setShareCountInput]);

  /* -- publish pipeline (media-upload → create-listing → attach-media) -- */
  const { isPublishing, isSavingDraft, publicationStage, handlePublish, handleSaveDraft } = useListingPublishPipeline({
    listingMode,
    title,
    desc,
    tags,
    sustainabilityTags,
    materialComposition,
    weightKg,
    price,
    originalPrice,
    minOfferPct,
    acceptsOffers,
    category,
    subcategory,
    brand,
    size,
    condition,
    startingBid,
    reservePrice,
    auctionDurationHours,
    shareCountInput,
    sharePriceInput,
    offeringWindowHours,
    authPhotos,
    shippingMethod,
    shippingPayer,
    shippingCostText,
    dispatchDays,
    deliveryEstimate,
    localPickup,
    returnPolicy,
    attributes,
    scheduledAt,
    mediaDraftItems,
    completeness,
    isOffline,
    currentUser,
    navigation,
    uploadQueueRef,
    setMediaDraftItems,
    setErrors,
    setErrorMsg });

  const publishDisabled = isPublishing || !publishReady;

  /* -- picker helpers -- */
  const getPickerOptions = useCallback(() => {
    return getPickerOptionsForMode(pickerMode, pickerTaxonomy);
  }, [pickerMode, pickerTaxonomy]);

  const getPickerSelected = useCallback(() => {
    switch (pickerMode) {
      // Category/subcategory values are taxonomy ids; the picker compares
      // against display names, so resolve id → name for the highlight.
      case 'Category': return resolveTaxonomyName(category, categoryNodes);
      case 'Subcategory': return resolveTaxonomyName(subcategory, categoryNodes);
      case 'Brand': return brand;
      case 'Size': return size;
      case 'Condition': return condition;
      case 'Format': return getListingModeLabel(listingMode);
      default: return '';
    }
  }, [pickerMode, category, subcategory, brand, size, condition, listingMode, categoryNodes]);

  const handlePickerSelect = useCallback((val: string) => {
    // The picker returns a display NAME; the form + draft carry the
    // taxonomy id. resolveTaxonomyNodeId passes the value through when no
    // node matches so nothing the picker could offer is ever dropped.
    if (pickerMode === 'Category') {
      const id = resolveTaxonomyNodeId(val, categoryNodes.filter((n) => n.parentId === null));
      setCategory(id);
      setSubcategory('');
      updateSellDraft({ categoryId: id, subcategoryId: undefined });
    }
    if (pickerMode === 'Subcategory') {
      const id = resolveTaxonomyNodeId(val, categoryNodes.filter((n) => n.parentId !== null));
      setSubcategory(id);
      updateSellDraft({ subcategoryId: id });
    }
    if (pickerMode === 'Brand') { setBrand(val); updateSellDraft({ brand: val }); }
    if (pickerMode === 'Size') { setters.setSize(val); updateSellDraft({ size: val }); }
    if (pickerMode === 'Condition') { setters.setCondition(val); updateSellDraft({ condition: val }); }
    if (pickerMode === 'Format') {
      const newMode = getListingModeFromLabel(val);
      setListingMode(newMode);
      updateSellDraft({ listingMode: newMode });
      haptics.press();
    }
    setPickerMode(null);
    if (pickerMode !== 'Format') {
      haptics.tap();
    }
  }, [pickerMode, updateSellDraft, setCategory, setSubcategory, setBrand, setters, setListingMode, setPickerMode, categoryNodes]);

  /* -- preview handler -- */
  const handlePreview = useCallback(() => {
    haptics.press();
    const parsedFloor = parseMinOfferPct(minOfferPct);
    navigation.navigate('ListingPreview', {
      preview: {
        title: title.trim(),
        price: Number(sanitizeDecimalInput(price)) || undefined,
        originalPrice: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        brand: brand || undefined,
        condition: condition || undefined,
        // The preview params carry display names (F3's contract) — resolve
        // the stored taxonomy ids through the vocabulary.
        category: category ? resolveTaxonomyName(category, categoryNodes) : undefined,
        subcategory: subcategory ? resolveTaxonomyName(subcategory, categoryNodes) : undefined,
        size: size || undefined,
        // Preview what publish actually writes — tags persist as hashtags
        // in the description body (see composeDescriptionWithTags).
        description: composeDescriptionWithTags(desc.trim(), tags) || undefined,
        photos,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
        // Declared postage (migration 424) — the preview states the figure
        // the seller authored; undeclared carries nothing.
        shippingCostMinor: parseShippingCostMinor(shippingCostText) ?? undefined,
        sustainabilityTags: sustainabilityTags.length > 0 ? [...sustainabilityTags] : undefined,
        // The sustainability inputs ride the preview like the chips do — a
        // draft that authored material/weight shows them, never a blank.
        materialComposition: materialComposition.trim() || undefined,
        weightKg: weightKg.trim() ? Number(sanitizeDecimalInput(weightKg)) || undefined : undefined,
        acceptsOffers,
        minOfferPct: parsedFloor.ok && parsedFloor.value !== null ? parsedFloor.value : undefined,
        startingBid: startingBid ? Number(sanitizeDecimalInput(startingBid)) || undefined : undefined,
        reservePrice: reservePrice ? Number(sanitizeDecimalInput(reservePrice)) || undefined : undefined,
        auctionDurationHours,
        listingMode },
      origin: 'sell' });
  }, [title, price, originalPrice, brand, condition, category, subcategory, size, desc, tags, photos, shippingMethod, shippingPayer, listingMode, navigation, categoryNodes, sustainabilityTags, materialComposition, weightKg, acceptsOffers, minOfferPct, startingBid, reservePrice, auctionDurationHours]);

  return {
    handleTagSubmit,
    removeTag,
    handleTagSuggestionPick,
    handleApplyAutofill,
    handlePickFromLibrary,
    handlePickFromCamera,
    handleCameraCapture,
    cameraSheetVisible,
    setCameraSheetVisible,
    removeItem,
    handleRetryItem,
    handleReorderIds,
    handleTransformItem,
    mediaSpec,
    handlePriceChange,
    handleShareCountChange,
    getPickerOptions,
    getPickerSelected,
    handlePickerSelect,
    handlePreview,
    isPublishing,
    isSavingDraft,
    publicationStage,
    handlePublish,
    handleSaveDraft,
    publishDisabled,
  };
}
