import { useCallback, useEffect, useState } from 'react';
import * as ImagePicker from 'expo-image-picker';

import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import {
  composeDescriptionWithTags,
  getPickerOptionsForMode,
  sanitizeShareCountInput,
} from '../../utils/sellScreenLogic';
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
  validateMediaAssets,
  type ListingMediaDraftItem,
  type MediaEditResult,
  type MediaUploadAsset,
  type MediaValidationOptions,
} from '../../utils/mediaUploadAsset';
import { t } from '../../i18n';
import {
  getListingModeFromLabel,
  getListingModeLabel,
} from '../../components/listing/ListingModeSelector';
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
 * returns the count of appended assets. Centralises the validate → report →
 * append flow shared by library picking and camera capture.
 */
function processValidatedAssets(
  assets: MediaUploadAsset[],
  existing: MediaUploadAsset[],
  options: MediaValidationOptions,
  appendFn: (asset: MediaUploadAsset) => void,
  setErrorMsg: (msg: string) => void,
): number {
  const validation = validateMediaAssets(assets, existing, options);
  if (validation.errors.length > 0) {
    const skipped = validation.errors.map((e) => e.message).join('. ');
    if (skipped) setErrorMsg(skipped);
  }
  for (const asset of validation.assets) {
    appendFn(asset);
  }
  return validation.assets.length;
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
  const {
    values, setters, photos, mediaDraftItems, setMediaDraftItems, setPhotos,
    uploadQueueRef, setErrors, setErrorMsg,
    pickerMode, setPickerMode, autofillSuggestion, setAutofillDismissed,
    setTagSuggestions, setTagSuggestionsVisible,
    navigation, updateSellDraft, currentUser, isOffline, pickerTaxonomy,
  } = data;

  const {
    title, desc, price, originalPrice, minOfferPct, acceptsOffers, tags, tagInput, category, subcategory, brand, size, condition,
    shippingMethod, shippingPayer, listingMode, coOwnEnabled,
    shareCountInput, sharePriceInput, offeringWindowHours, authPhotos,
    startingBid,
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
    if (autofillSuggestion.category && !category) setCategory(autofillSuggestion.category);
    setAutofillDismissed(true);
    haptics.tap();
  }, [autofillSuggestion, title, brand, category, setTitle, setBrand, setCategory, setAutofillDismissed]);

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
      // Keep photos in sync for backward compat
      setPhotos(next.map((m) => m.uri));
      if (listingMode === 'co_own' && coOwnEnabled && authPhotos.length === 0) {
        setAuthPhotos(next.filter((m) => m.kind === 'image').map((m) => m.uri).slice(0, 2));
      }
      return next;
    });
  }, [listingMode, coOwnEnabled, authPhotos.length, mediaSpec.maxCount, setMediaDraftItems, setPhotos, setAuthPhotos]);

  const handlePickFromLibrary = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(t('listing.create.errorGalleryAccess'));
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
        const assets = result.assets.map(convertPickerAsset);
        const existing = buildExistingMediaList(mediaDraftItems);
        const appended = processValidatedAssets(
          assets, existing, specValidationOptions(mediaSpec), appendPhotoAsset, setErrorMsg);
        if (appended > 0) {
          haptics.success();
        }
      }
    } catch (e) {
      setErrorMsg(t('listing.create.errorPhotoLibrary'));
    }
  }, [appendPhotoAsset, mediaDraftItems, mediaSpec, setErrorMsg]);

  const handlePickFromCamera = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(t('listing.create.errorCameraAccess'));
        return;
      }
      // Open the flagship CreatorCamera sheet instead of the system camera.
      setCameraSheetVisible(true);
    } catch (e) {
      setErrorMsg(t('listing.create.errorCamera'));
    }
  }, [setErrorMsg]);

  // Process URIs captured from ListingCameraSheet / CreatorCamera.
  const handleCameraCapture = useCallback((uris: string[]) => {
    if (uris.length === 0) return;
    const assets = uris.map(convertCaptureUri);
    const existing = buildExistingMediaList(mediaDraftItems);
    const appended = processValidatedAssets(
      assets, existing, specValidationOptions(mediaSpec), appendPhotoAsset, setErrorMsg);
    if (appended > 0) {
      haptics.success();
    }
    setCameraSheetVisible(false);
  }, [appendPhotoAsset, mediaDraftItems, mediaSpec, setErrorMsg]);

  const removeItem = useCallback((itemId: string) => {
    setMediaDraftItems((prev) => {
      const item = prev.find((m) => m.id === itemId);
      if (!item) return prev;
      const removedUri = item.publicUrl || item.uri;
      setPhotos((ps) => ps.filter((u) => u !== removedUri));
      return prev.filter((m) => m.id !== itemId);
    });
    haptics.tap();
  }, [setMediaDraftItems, setPhotos]);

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
      haptics.warning();
    }
  }, [uploadQueueRef, setMediaDraftItems]);

  const handleReorderIds = useCallback((newOrderedIds: string[]) => {
    setMediaDraftItems((prev) => {
      const itemMap = new Map(prev.map((m) => [m.id, m]));
      const reordered = newOrderedIds.map((id) => itemMap.get(id)).filter(Boolean) as ListingMediaDraftItem[];
      setPhotos(reordered.map((m) => m.publicUrl || m.uri));
      return reordered;
    });
    haptics.tap();
  }, [setMediaDraftItems, setPhotos]);

  // ── Transform item (crop/rotate/flip) ──
  // The crop sheet hands back a typed MediaEditResult — output uri,
  // measured output dims and output-space focal — stored verbatim on the
  // item as `editResult` (the CroppingInfo analog, docs 121 §C.2). A
  // same-URI result is a focal-only update: it must keep the item's
  // uploaded state — only a real URI replacement clears publicUrl and
  // re-queues the item (mirrors EditListingScreen).
  const handleTransformItem = useCallback((itemId: string, edit: MediaEditResult) => {
    setMediaDraftItems((prev) => {
      const next = prev.map((m) => {
        if (m.id !== itemId) return m;
        const uriChanged = edit.uri !== m.uri;
        return {
          ...m,
          ...(uriChanged ? { uri: edit.uri, publicUrl: undefined, status: 'draft' as const } : {}),
          ...(edit.focalPoint ? { focalPoint: edit.focalPoint } : {}),
          ...(edit.width !== undefined ? { width: edit.width } : {}),
          ...(edit.height !== undefined ? { height: edit.height } : {}),
          editResult: edit };
      });
      setPhotos(next.map((m) => m.publicUrl || m.uri));
      return next;
    });
  }, [setMediaDraftItems, setPhotos]);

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
    shareCountInput,
    sharePriceInput,
    offeringWindowHours,
    authPhotos,
    shippingMethod,
    shippingPayer,
    photos,
    mediaDraftItems,
    completeness,
    isOffline,
    currentUser,
    navigation,
    uploadQueueRef,
    setMediaDraftItems,
    setPhotos,
    setErrors,
    setErrorMsg });

  const publishDisabled = isPublishing || !publishReady;

  /* -- picker helpers -- */
  const getPickerOptions = useCallback(() => {
    return getPickerOptionsForMode(pickerMode, pickerTaxonomy);
  }, [pickerMode, pickerTaxonomy]);

  const getPickerSelected = useCallback(() => {
    switch (pickerMode) {
      case 'Category': return category;
      case 'Subcategory': return subcategory;
      case 'Brand': return brand;
      case 'Size': return size;
      case 'Condition': return condition;
      case 'Format': return getListingModeLabel(listingMode);
      default: return '';
    }
  }, [pickerMode, category, subcategory, brand, size, condition, listingMode]);

  const handlePickerSelect = useCallback((val: string) => {
    if (pickerMode === 'Category') { setCategory(val); setSubcategory(''); updateSellDraft({ categoryId: val, subcategoryId: undefined }); }
    if (pickerMode === 'Subcategory') { setSubcategory(val); updateSellDraft({ subcategoryId: val }); }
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
  }, [pickerMode, updateSellDraft, setCategory, setSubcategory, setBrand, setters, setListingMode, setPickerMode]);

  /* -- preview handler -- */
  const handlePreview = useCallback(() => {
    haptics.press();
    navigation.navigate('ListingPreview', {
      preview: {
        title: title.trim(),
        price: Number(sanitizeDecimalInput(price)) || undefined,
        originalPrice: originalPrice ? Number(sanitizeDecimalInput(originalPrice)) : undefined,
        brand: brand || undefined,
        condition: condition || undefined,
        category: category || undefined,
        size: size || undefined,
        // Preview what publish actually writes — tags persist as hashtags
        // in the description body (see composeDescriptionWithTags).
        description: composeDescriptionWithTags(desc.trim(), tags) || undefined,
        photos,
        shippingMethod: shippingMethod || undefined,
        shippingPayer: shippingPayer || undefined,
        listingMode },
      origin: 'sell' });
  }, [title, price, originalPrice, brand, condition, category, size, desc, tags, photos, shippingMethod, shippingPayer, listingMode, navigation]);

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
