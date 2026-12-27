import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  Image,
  ScrollView,
  KeyboardAvoidingView,
  Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import * as ImagePicker from 'expo-image-picker';
import { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Control, LetterSpacing, FontFamily, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { PremiumSkeletonTile } from '../components/flagship/skeleton/PremiumSkeletonTile';
import { useAIListingSuggestion } from '../hooks/useAIListingSuggestion';
import { useAIPreferenceEnabled } from '../hooks/useAIPreferences';
import { useConnectivity } from '../hooks/useConnectivity';
import { useStore } from '../store/useStore';
import { useNotifications } from '../hooks/useNotifications';
import { haptics } from '../utils/haptics';
import { sanitizeDecimalInput } from '../utils/currencyAuthoringFlows';
import {
  evaluateListingCompleteness,
  type ListingFieldValues } from '../contracts/listingCategoryPolicy';
import { MediaUploadQueue } from '../services/mediaUploadQueue';
import { useListingPublishPipeline } from '../hooks/sell/useListingPublishPipeline';
import {
  getListingMediaSpec,
  pickerMediaKindFilter,
  resolveListingMediaSpec,
  specValidationOptions,
  type ListingMediaSpec } from '../services/listingMediaSpec';
import {
  convertCaptureUri,
  convertPickerAsset,
  validateMediaAssets,
  type ListingMediaDraftItem,
  type MediaUploadAsset } from '../utils/mediaUploadAsset';
import { makeStableId } from '../utils/createStableId';
import { consumeEnhancementResult } from '../services/enhancementResultHandoff';
import { SortablePhotoStrip } from '../components/SortablePhotoStrip';
import { ListingCameraSheet } from '../components/listing/ListingCameraSheet';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { EmptyState } from '../components/EmptyState';
import { Video, ResizeMode } from '../components/compat/Video';
import { ListingPreviewCard } from '../components/sell/ListingPreviewCard';
import { SustainabilityTags } from '../components/sell/SustainabilityTags';
import {
  buildAISellDraftPatch,
  draftSeedString,
  draftSeedStringArray,
  mediaItemDisplayUri,
  restoreSellDraftMedia,
  type RestoredListingMediaDraftItem,
  type SellDraftMediaSeed } from '../components/sell/logic/aiListingDraftModel';
import {
  type FieldSuggestion,
  type ListingField } from '../services/aiListingApi';
import { useTaxonomy } from '../context/TaxonomyContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { PriceInput } from '../components/ui/PriceInput';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { ListingMode } from '../constants/listingModes';

type Props = NativeStackScreenProps<RootStackParamList, 'AIPoweredListing'>;

export default function AIPoweredListingScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { isOffline } = useConnectivity();
  const currentUser = useStore((s) => s.currentUser);
  const { showError, showInfo } = useNotifications();
  const { categories, conditions } = useTaxonomy();
  const { t } = useAppTranslation('aiListing');
  const updateSellDraft = useStore((s) => s.updateSellDraft);
  const categoryOptions = useMemo(
    () => categories.filter((n) => n.parentId === null).map((n) => n.name),
    [categories],
  );
  const conditionOptions = useMemo(() => conditions.map((n) => n.name), [conditions]);

  // ── Draft restore (shared sell draft) ──
  // The canonical hook owns the full sell-form field set; this flow owns a
  // subset, so the restore is seeded inline from the shared sell draft.
  // Media items go through restoreSellDraftMedia — an upload claim without
  // a durable finalization record is marked needsReupload instead of being
  // trusted (the old `startsWith('http')` fabrication died at attach).
  const draftSeedRef = useRef<Record<string, unknown> | null>(null);
  if (draftSeedRef.current === null) {
    draftSeedRef.current = useStore.getState().sellDraft as Record<string, unknown>;
  }
  const draftSeed = draftSeedRef.current;

  const [mediaDraftItems, setMediaDraftItems] = useState<RestoredListingMediaDraftItem[]>(() =>
    restoreSellDraftMedia({
      mediaDraftItems: draftSeed.mediaDraftItems as ListingMediaDraftItem[] | undefined,
      photos: draftSeed.photos as string[] | undefined,
      serverPublication: draftSeed.serverPublication as SellDraftMediaSeed['serverPublication'],
    }),
  );
  const [title, setTitle] = useState(() => draftSeedString(draftSeed, 'title'));
  const [description, setDescription] = useState(() => draftSeedString(draftSeed, 'description'));
  const [category, setCategory] = useState(() => draftSeedString(draftSeed, 'categoryId'));
  const [subcategory, setSubcategory] = useState(() => draftSeedString(draftSeed, 'subcategoryId'));
  const [brand, setBrand] = useState(() => draftSeedString(draftSeed, 'brand'));
  const [condition, setCondition] = useState(() => draftSeedString(draftSeed, 'condition'));
  const [size, setSize] = useState(() => draftSeedString(draftSeed, 'size'));
  const [price, setPrice] = useState(() => draftSeedString(draftSeed, 'price'));
  const [tags, setTags] = useState<string[]>(() => draftSeedStringArray(draftSeed, 'tags'));
  const [tagInput, setTagInput] = useState('');
  const [pickerMode, setPickerMode] = useState<'Category' | 'Condition' | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sustainabilityTags, setSustainabilityTags] = useState<string[]>(
    () => draftSeedStringArray(draftSeed, 'sustainabilityTags'),
  );
  const [materialComposition, setMaterialComposition] = useState<string>(
    () => draftSeedString(draftSeed, 'materialComposition'),
  );
  const [weightKg, setWeightKg] = useState<string>(() => draftSeedString(draftSeed, 'weightKg'));

  // Sell-authored fields the AI form does not expose. Read once from the
  // shared draft — defensive optional access while F1's DraftListing type
  // additions are in flight — and carried through publish so a listing
  // authored partly on SellScreen is never silently stripped here.
  const seedListingMode: ListingMode =
    draftSeed.listingMode === 'co_own' || draftSeed.listingMode === 'auction'
      ? draftSeed.listingMode
      : 'sell_now';
  const seedOriginalPrice = draftSeedString(draftSeed, 'originalPrice');
  const seedMinOfferPct = draftSeedString(draftSeed, 'minOfferPct');
  const seedAcceptsOffers =
    typeof draftSeed.acceptsOffers === 'boolean' ? draftSeed.acceptsOffers : true;
  const seedStartingBid = draftSeedString(draftSeed, 'startingBid');
  // Auction economics travel with the shared draft. They are required by the
  // publish pipeline (which hands them to the auction wizard) and were simply
  // never read on this screen, so the AI listing path dropped them.
  const seedReservePrice = draftSeedString(draftSeed, 'reservePrice');
  const seedAuctionDurationHours =
    typeof draftSeed.auctionDurationHours === 'number' ? draftSeed.auctionDurationHours : 0;
  const seedShareCountInput = draftSeedString(draftSeed, 'shareCountInput');
  const seedSharePriceInput = draftSeedString(draftSeed, 'sharePriceInput');
  const seedOfferingWindowHours =
    typeof draftSeed.offeringWindowHours === 'number' ? draftSeed.offeringWindowHours : 0;
  const seedAuthPhotos = draftSeedStringArray(draftSeed, 'authPhotos');
  const seedShippingMethod: 'standard' | 'express' | null =
    draftSeed.shippingMethod === 'standard' || draftSeed.shippingMethod === 'express'
      ? draftSeed.shippingMethod
      : null;
  const seedShippingPayer: 'buyer' | 'seller' | null =
    draftSeed.shippingPayer === 'buyer' || draftSeed.shippingPayer === 'seller'
      ? draftSeed.shippingPayer
      : null;

  // Track which fields the seller has manually edited — these are never
  // overwritten by suggestions. This is the dirty-field protection (P0).
  const dirtyFieldsRef = useRef<Set<ListingField>>(new Set());
  // Track which suggestions have been dismissed by the seller.
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<ListingField>>(new Set());

  // ── Draft persist on change ──
  // Patches only the keys this screen authors (plus the sell-only fields it
  // must keep alive — sustainability/material/weight/subcategory were being
  // silently wiped). mediaDraftItems carries the REAL items: a video keeps
  // kind:'video' and no remote/uploaded state is fabricated from a URI
  // prefix.
  const photoUris = useMemo(() => mediaDraftItems.map(mediaItemDisplayUri), [mediaDraftItems]);

  useEffect(() => {
    updateSellDraft(
      buildAISellDraftPatch({
        photos: photoUris,
        mediaDraftItems,
        title,
        description,
        price,
        brand,
        size,
        condition,
        category,
        subcategory,
        tags,
        sustainabilityTags,
        materialComposition,
        weightKg,
      }) as Parameters<typeof updateSellDraft>[0],
    );
  }, [photoUris, mediaDraftItems, title, description, price, brand, size, condition, category, subcategory, tags, sustainabilityTags, materialComposition, weightKg, updateSellDraft]);

  const {
    suggestion,
    isLoading: isAnalyzing,
    error: analysisError,
    analyze,
    clearError,
    reset: resetSuggestion,
    getField } = useAIListingSuggestion(photoUris);

  // The user's device-local choice for listing suggestions (@thryftverse/
  // ai_prefs). When off — or the master switch is off — this AI-assisted flow
  // offers nothing: the auto-analysis below never runs and the screen renders
  // an honest off-state instead of a silent empty result.
  const listingSuggestionsEnabled = useAIPreferenceEnabled('listingSuggestions');

  // -- Consume enhancement result when returning from AIPhotoEnhancement ----
  // The enhancement modal writes the result to a module-level handoff store
  // before goBack(). We consume it here when this screen regains focus.
  useFocusEffect(
    useCallback(() => {
      const handoff = consumeEnhancementResult();
      if (!handoff) return;
      setMediaDraftItems((prev) =>
        prev.map((m) =>
          mediaItemDisplayUri(m) === handoff.originalUri
            // New image content → new asset id: the recovery context keys
            // uploads/finalizations by id, so keeping the old id would
            // attach the pre-enhancement image. The enhanced bytes are
            // local, so the item owes a fresh upload.
            ? {
                ...m,
                id: makeStableId('ai_photo'),
                uri: handoff.enhancedUri,
                kind: 'image',
                source: 'local',
                status: 'draft',
                publicUrl: undefined,
                needsReupload: true,
              }
            : m,
        ),
      );
      showInfo(t('toast.photoEnhanced'), handoff.appliedOperationLabel);
    }, [showInfo, t]),
  );

  // -- Auto-analyze whenever the photo set changes --------------------------
  // NOTE: This does NOT auto-apply suggestions. It only triggers analysis.
  // The seller must explicitly accept each suggestion via the inline row.
  const analyzeSignatureRef = useRef<string>('');
  useEffect(() => {
    if (!listingSuggestionsEnabled) {
      resetSuggestion();
      return;
    }
    if (photoUris.length === 0) {
      resetSuggestion();
      return;
    }
    const sig = photoUris.join('|');
    if (sig === analyzeSignatureRef.current) return;
    analyzeSignatureRef.current = sig;
    analyze();
  }, [photoUris, analyze, resetSuggestion, listingSuggestionsEnabled]);

  // -- Media spec (server-driven listing media policy, same as SellScreen) --
  const [mediaSpec, setMediaSpec] = useState<ListingMediaSpec>(resolveListingMediaSpec);
  useEffect(() => {
    let alive = true;
    void getListingMediaSpec().then((spec) => {
      if (alive) setMediaSpec(spec);
    });
    return () => { alive = false; };
  }, []);

  const [cameraSheetVisible, setCameraSheetVisible] = useState(false);

  // -- Photo capture / pick ------------------------------------------------
  const appendMediaAsset = useCallback(
    (asset: MediaUploadAsset) => {
      setMediaDraftItems((prev) => {
        // Validation is the gatekeeper for the spec cap; this is only the
        // race safety-net (drop silently rather than evict a different item).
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
        return [...prev, draftItem];
      });
    },
    [mediaSpec.maxCount],
  );

  // Validate → report → append, mirroring useSellScreenActions.processValidatedAssets.
  const processMediaAssets = useCallback(
    (assets: MediaUploadAsset[]) => {
      const existing = mediaDraftItems.map((m) => ({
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
      const validation = validateMediaAssets(assets, existing, specValidationOptions(mediaSpec));
      if (validation.errors.length > 0) {
        showError(
          t('toast.pickFailedTitle'),
          validation.errors.map((e) => e.message).join('. '),
        );
      }
      for (const asset of validation.assets) {
        appendMediaAsset(asset);
      }
      if (validation.assets.length > 0) {
        haptics.success();
      }
    },
    [mediaDraftItems, mediaSpec, appendMediaAsset, showError, t],
  );

  const handlePickFromLibrary = useCallback(async () => {
    haptics.tap();
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showError(t('toast.photoAccessTitle'), t('toast.photoAccessBody'));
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
        selectionLimit: Math.max(1, mediaSpec.maxCount - mediaDraftItems.length),
        quality: 0.9,
        exif: false });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      processMediaAssets(result.assets.map(convertPickerAsset));
    } catch {
      showError(t('toast.pickFailedTitle'), t('toast.pickFailedBody'));
    }
  }, [mediaSpec, mediaDraftItems.length, processMediaAssets, showError, t]);

  // Opens the shared flagship camera (ListingCameraSheet → CreatorCamera):
  // multi-capture staging tray + CreatorCamera's own permission UX. The
  // system camera (ImagePicker.launchCameraAsync) is gone — it offered
  // none of those affordances and bypassed validateMediaAssets entirely.
  const handlePickFromCamera = useCallback(() => {
    haptics.tap();
    setCameraSheetVisible(true);
  }, []);

  const handleCameraCapture = useCallback(
    (uris: string[]) => {
      setCameraSheetVisible(false);
      if (uris.length === 0) return;
      processMediaAssets(uris.map(convertCaptureUri));
    },
    [processMediaAssets],
  );

  const handleRemovePhoto = useCallback((id: string) => {
    haptics.tap();
    setMediaDraftItems((prev) => prev.filter((m) => m.id !== id));
  }, []);

  // -- Photo reorder (SortablePhotoStrip) ---------------------------------
  // Reorders by stable item id — the first item is always the cover.
  const handleReorderPhotos = useCallback((newOrderIds: string[]) => {
    setMediaDraftItems((prev) => {
      const byId = new Map(prev.map((m) => [m.id, m]));
      return newOrderIds
        .map((id) => byId.get(id))
        .filter((m): m is RestoredListingMediaDraftItem => !!m);
    });
  }, []);

  // -- Enhance photo (navigate to AI Photo Enhancement) --------------------
  const handleEnhancePhoto = useCallback(
    (uri: string) => {
      haptics.tap();
      navigation.navigate('AIPhotoEnhancement', { imageUri: uri });
    },
    [navigation],
  );

  // -- Suggestion accept / dismiss -----------------------------------------
  const handleAcceptSuggestion = useCallback(
    (field: ListingField, candidate: FieldSuggestion['candidate']) => {
      haptics.selection();
      if (field === 'title' && typeof candidate === 'string') setTitle(candidate);
      else if (field === 'description' && typeof candidate === 'string') setDescription(candidate);
      else if (field === 'category' && typeof candidate === 'string') {
        setCategory((prev) => {
          // Category change invalidates a carried subcategory (SellScreen
          // clears it the same way).
          if (prev !== candidate) setSubcategory('');
          return candidate;
        });
      }
      else if (field === 'brand' && typeof candidate === 'string') setBrand(candidate);
      else if (field === 'tags' && Array.isArray(candidate)) setTags(candidate as string[]);
      else if (
        field === 'price' &&
        candidate !== null &&
        typeof candidate === 'object' &&
        !Array.isArray(candidate)
      ) {
        // {min,max} range — apply the midpoint rounded to a sensible
        // whole-pound price. The range stays visible as guidance; this
        // fills the field so the seller can adjust rather than type.
        const midpoint = (candidate.min + candidate.max) / 2;
        setPrice(String(Math.round(midpoint)));
      } else if (field === 'color' && Array.isArray(candidate)) {
        // Colors are informational; don't fill a form field, just dismiss
      }
      // Condition is never suggested — it requires seller attestation

      // Mark as dismissed so the suggestion row hides after accepting
      setDismissedSuggestions((prev) => new Set(prev).add(field));
    },
    [],
  );

  const handleDismissSuggestion = useCallback((field: ListingField) => {
    haptics.tap();
    setDismissedSuggestions((prev) => new Set(prev).add(field));
  }, []);

  // -- Mark fields dirty when the seller edits them ------------------------
  const markDirty = useCallback((field: ListingField) => {
    dirtyFieldsRef.current.add(field);
    // Dismiss the suggestion for this field since the seller is editing manually
    setDismissedSuggestions((prev) => {
      if (prev.has(field)) return prev;
      return new Set(prev).add(field);
    });
  }, []);

  const handleTitleChange = useCallback((v: string) => {
    markDirty('title');
    setTitle(v);
  }, [markDirty]);
  const handleDescriptionChange = useCallback((v: string) => {
    markDirty('description');
    setDescription(v);
  }, [markDirty]);
  const handleCategorySelect = useCallback((val: string) => {
    markDirty('category');
    setCategory((prev) => {
      if (prev !== val) setSubcategory('');
      return val;
    });
    setPickerMode(null);
    haptics.selection();
  }, [markDirty]);
  const handleConditionSelect = useCallback((val: string) => {
    markDirty('condition');
    setCondition(val);
    setPickerMode(null);
    haptics.selection();
  }, [markDirty]);
  const handleBrandChange = useCallback((v: string) => {
    markDirty('brand');
    setBrand(v);
  }, [markDirty]);
  const handlePriceChange = useCallback((v: string) => {
    markDirty('price');
    setPrice(v);
  }, [markDirty]);

  // -- Tags ----------------------------------------------------------------
  const handleAddTag = useCallback(() => {
    const trimmed = tagInput.trim().toLowerCase();
    if (!trimmed) return;
    if (tags.includes(trimmed)) {
      setTagInput('');
      return;
    }
    markDirty('tags');
    setTags((prev) => [...prev, trimmed]);
    setTagInput('');
    haptics.tap();
  }, [tagInput, tags, markDirty]);

  const handleRemoveTag = useCallback((tag: string) => {
    haptics.tap();
    setTags((prev) => prev.filter((t) => t !== tag));
  }, []);

  // -- Picker --------------------------------------------------------------
  const pickerOptions = useMemo(() => {
    if (pickerMode === 'Category') return categoryOptions;
    if (pickerMode === 'Condition') return conditionOptions;
    return [];
  }, [pickerMode, categoryOptions, conditionOptions]);

  // -- Publish pipeline -----------------------------------------------------
  const uploadQueueRef = useRef(new MediaUploadQueue());

  // Stop orphaned upload workers on unmount so background uploads don't
  // continue after the screen is gone.
  useEffect(() => {
    const queue = uploadQueueRef.current;
    return () => {
      queue.destroy();
    };
  }, []);

  // photos[] is a projection of mediaDraftItems — the shared pipeline asks
  // for a setPhotos so it can clear the projection after a successful
  // publish; the adapter reconciles items to the URI list it is given
  // (only ever [] today).
  const setPhotosFromUris = useCallback<React.Dispatch<React.SetStateAction<string[]>>>(
    (action) => {
      setMediaDraftItems((prev) => {
        const current = prev.map(mediaItemDisplayUri);
        const next = typeof action === 'function' ? action(current) : action;
        if (next.length === current.length && next.every((u, i) => u === current[i])) {
          return prev;
        }
        return next
          .map((uri) => prev.find((m) => mediaItemDisplayUri(m) === uri))
          .filter((m): m is ListingMediaDraftItem => !!m);
      });
    },
    [],
  );

  // The picker stores the taxonomy display name; the category policy keys
  // on the taxonomy id, so resolve it once here ('Women' → 'women').
  const categoryTaxonomyId = useMemo(
    () => categories.find((n) => n.parentId === null && n.name === category)?.id ?? null,
    [categories, category],
  );

  const numericPrice = Number(sanitizeDecimalInput(price));
  const hasValidPrice = Number.isFinite(numericPrice) && numericPrice > 0;
  // Backend create contract requires description >= 10 chars — the
  // completeness check only asserts non-empty, so gate the length here
  // exactly like useSellScreenForm.hasDescription does.
  const hasDescription = description.trim().length >= 10;

  // ── Category-aware completeness (same policy as SellScreen) ──
  // description / category / condition / images are required for
  // activation; size is additionally required by size-bound policies
  // (e.g. shoes) — resolveListingCategoryPolicy owns that decision.
  const completeness = useMemo(() => {
    const fieldValues: ListingFieldValues = {
      title: title.trim() || null,
      description: description.trim() || null,
      price: hasValidPrice ? numericPrice : null,
      category: categoryTaxonomyId,
      size: size || null,
      condition: condition || null,
      images: photoUris.length > 0 ? photoUris : null,
    };
    return evaluateListingCompleteness(fieldValues);
  }, [title, description, numericPrice, hasValidPrice, categoryTaxonomyId, size, condition, photoUris]);

  const sizeRequired = completeness.policy.requiredForActivation.includes('size');

  // ── Shared publish pipeline (F1-owned) ──
  // One publish path: validation → executePublication (upload → create →
  // attach) with idempotent recovery + the resume-PATCH (attachmentOrder /
  // removedAttachmentIds / minOfferPct / acceptsOffers / shipping included —
  // the deleted in-file copy omitted all of them). Sell-only inputs come
  // from the shared draft so this flow never clears them.
  const { isPublishing, handlePublish } = useListingPublishPipeline({
    listingMode: seedListingMode,
    title,
    desc: description,
    tags,
    sustainabilityTags,
    price,
    originalPrice: seedOriginalPrice,
    minOfferPct: seedMinOfferPct,
    acceptsOffers: seedAcceptsOffers,
    category,
    subcategory,
    brand,
    size,
    condition,
    startingBid: seedStartingBid,
    reservePrice: seedReservePrice,
    auctionDurationHours: seedAuctionDurationHours,
    shareCountInput: seedShareCountInput,
    sharePriceInput: seedSharePriceInput,
    offeringWindowHours: seedOfferingWindowHours,
    authPhotos: seedAuthPhotos,
    shippingMethod: seedShippingMethod,
    shippingPayer: seedShippingPayer,
    mediaDraftItems,
    completeness,
    isOffline,
    currentUser,
    // The screen's prop is route-narrowed; the pipeline drives cross-route
    // replaces (ListingSuccess/CreateAuction/CreateCoOwn) so it takes the
    // full-stack navigator type — same object, widened contract.
    navigation: navigation as unknown as NativeStackNavigationProp<RootStackParamList>,
    uploadQueueRef,
    setMediaDraftItems,
    setErrors: setFieldErrors,
    setErrorMsg: setPublishError,
  });

  const canPublish = useMemo(() => {
    return (
      completeness.canActivate &&
      hasDescription &&
      hasValidPrice &&
      !!currentUser?.id &&
      !isPublishing
    );
  }, [completeness.canActivate, hasDescription, hasValidPrice, currentUser?.id, isPublishing]);

  // Field-level publish errors (missing title/photo/etc.) are the specific
  // truth; the pipeline's generic banner copy is the fallback.
  const displayPublishError = useMemo(() => {
    const specific = Object.values(fieldErrors).filter(Boolean);
    return specific.length > 0 ? specific.join(' ') : publishError;
  }, [fieldErrors, publishError]);

  const clearPublishFeedback = useCallback(() => {
    setFieldErrors({});
    setPublishError(null);
  }, []);

  const numericPriceForPreview = Number(sanitizeDecimalInput(price)) || 0;
  // Cover = first image in the seller's order (same rule executePublication
  // applies — a video cannot serve as the still cover image).
  const previewCoverUri = useMemo(() => {
    const cover = mediaDraftItems.find((m) => m.kind === 'image');
    return cover ? mediaItemDisplayUri(cover) : null;
  }, [mediaDraftItems]);
  const sellerName = currentUser?.username ?? currentUser?.handle ?? null;
  const sellerAvatar = currentUser?.avatar ?? null;
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Helper: should we show a suggestion row for this field?
  const shouldShowSuggestion = useCallback(
    (field: ListingField): FieldSuggestion | null => {
      if (dismissedSuggestions.has(field)) return null;
      if (dirtyFieldsRef.current.has(field)) return null;
      const s = getField(field);
      if (!s || s.abstained) return null;
      return s;
    },
    [dismissedSuggestions, getField],
  );

  const titleSuggestion = shouldShowSuggestion('title');
  const descSuggestion = shouldShowSuggestion('description');
  const categorySuggestion = shouldShowSuggestion('category');
  const brandSuggestion = shouldShowSuggestion('brand');
  const tagsSuggestion = shouldShowSuggestion('tags');
  const priceSuggestion = shouldShowSuggestion('price');
  const conditionField = getField('condition');

  // Depop parity (`prediction_empty`): when the analysis ran but every field
  // abstained — or the seller dismissed every row back into silence — say so.
  // A silent no-result is indistinguishable from a dead button, and the
  // reference ships an explicit empty-prediction state for exactly this.
  const showPredictionEmpty =
    !isAnalyzing &&
    !analysisError &&
    mediaDraftItems.length > 0 &&
    suggestion !== null &&
    !titleSuggestion &&
    !descSuggestion &&
    !categorySuggestion &&
    !brandSuggestion &&
    !tagsSuggestion &&
    !priceSuggestion;

  // Off-state — the listingSuggestions preference (or the master switch) is
  // off, so this AI-assisted flow has nothing to offer. One honest message and
  // the path back on; no fabricated suggestions, no silent emptiness. Placed
  // after every hook above, so the rules of hooks hold.
  if (!listingSuggestionsEnabled) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background }]}>
        <ScreenHeader
          title={t('header.title')}
          subtitle={t('header.subtitle')}
          backIcon="arrow-back"
          onBack={() => navigation.goBack()}
          style={{
            borderBottomWidth: StyleSheet.hairlineWidth,
            borderBottomColor: colors.border }}
        />
        <View style={styles.offStateBody}>
          <Text style={[styles.offStateTitle, { color: colors.textPrimary }]}>
            {t('offState.title')}
          </Text>
          <Text style={[styles.offStateText, { color: colors.textSecondary }]}>
            {t('offState.body')}
          </Text>
          <AppButton
            title={t('offState.openPreferences')}
            onPress={() => navigation.navigate('AIPreferences')}
            variant="primary"
            size="lg"
            accessibilityLabel={t('offState.openPreferences')}
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      {/* -- Header -- product language, not AI branding */}
      <ScreenHeader
        title={t('header.title')}
        subtitle={t('header.subtitle')}
        backIcon="arrow-back"
        onBack={() => navigation.goBack()}
        style={{
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border }}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        keyboardVerticalOffset={0}
      >
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + Space.xxl }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* -- 1. PHOTO CAPTURE SECTION (empty media slot when no photos) -- */}
          <PhotoCaptureSection
            items={mediaDraftItems}
            onPickFromLibrary={handlePickFromLibrary}
            onPickFromCamera={handlePickFromCamera}
            onRemovePhoto={handleRemovePhoto}
            onEnhancePhoto={handleEnhancePhoto}
            onReorderPhotos={handleReorderPhotos}
            colors={colors}
            styles={styles}
          />

          {/* -- 2. ANALYSIS ERROR -- */}
          {analysisError && mediaDraftItems.length > 0 && !isAnalyzing && (
            <ErrorBanner
              message={analysisError}
              onRetry={() => {
                clearError();
                analyze();
              }}
              onDismiss={clearError}
              colors={colors}
              styles={styles}
            />
          )}

          {/* -- 3. PUBLISH ERROR -- */}
          {displayPublishError && (
            <ErrorBanner
              message={displayPublishError}
              onRetry={() => {
                clearPublishFeedback();
                handlePublish();
              }}
              onDismiss={clearPublishFeedback}
              colors={colors}
              styles={styles}
            />
          )}

          {/* -- 4. FORM FIELDS -- always mounted; the composer is never
              gated behind photos (media empty-state lives above). */}
          <View>
            {/* Analyzing state — scoped to the suggestion rail only; the
                form itself stays mounted so seller edits, keyboard state
                and scroll position survive a re-analysis. */}
            {isAnalyzing && (
              <View
                style={styles.analyzingRow}
                accessibilityLabel={t('accessibility.loadingSuggestions')}
                accessibilityHint={t('accessibility.loadingSuggestionsHint')}
                accessibilityState={{ busy: true }}
              >
                <PremiumSkeletonTile width={IconSize.sm} height={IconSize.sm} borderRadius={Radius.full} />
                <PremiumSkeletonTile width="45%" height={TypographyV2.meta.size + 2} borderRadius={Radius.sm} />
              </View>
            )}

            {/* Prediction-empty state — the analysis completed and abstained
                on every field. One quiet line; the form below is unaffected. */}
            {showPredictionEmpty && (
              <View style={styles.predictionEmptyRow} accessibilityLiveRegion="polite">
                <Text style={[styles.predictionEmptyText, { color: colors.textMuted }]}>
                  {t('suggestion.empty')}
                </Text>
              </View>
            )}

            {/* Title */}
            <FieldLabel label={t('fields.title')} required colors={colors} styles={styles} />
            <TextInput
              style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.border }]}
              value={title}
              onChangeText={handleTitleChange}
              placeholder={t('placeholders.title')}
              placeholderTextColor={colors.textMuted}
              returnKeyType="next"
            />
            {titleSuggestion && (
              <SuggestionRow
                suggestion={titleSuggestion}
                onAccept={() => handleAcceptSuggestion('title', titleSuggestion.candidate)}
                onDismiss={() => handleDismissSuggestion('title')}
                colors={colors}
                styles={styles}
              />
            )}

            {/* Description */}
            <FieldLabel label={t('fields.description')} required colors={colors} styles={styles} />
            <TextInput
              style={[styles.fieldTextarea, { color: colors.textPrimary, borderColor: colors.border }]}
              value={description}
              onChangeText={handleDescriptionChange}
              placeholder={t('placeholders.description')}
              placeholderTextColor={colors.textMuted}
              multiline
              numberOfLines={4}
              textAlignVertical="top"
            />
            {descSuggestion && (
              <SuggestionRow
                suggestion={descSuggestion}
                onAccept={() => handleAcceptSuggestion('description', descSuggestion.candidate)}
                onDismiss={() => handleDismissSuggestion('description')}
                colors={colors}
                styles={styles}
              />
            )}

            {/* Category + Brand row */}
            <View style={styles.fieldRow}>
              <View style={{ flex: 1, marginRight: Space.sm }}>
                <FieldLabel label={t('fields.category')} required colors={colors} styles={styles} />
                <Pressable
                  style={({ pressed }) => [styles.pickerField, { borderColor: colors.border }, pressed && { opacity: 0.6 }]}
                  onPress={() => setPickerMode('Category')}
                  accessibilityRole="button"
                  accessibilityLabel={t('accessibility.selectCategory')}
                  accessibilityHint={t('accessibility.opensCategoryPicker')}
                >
                  <Text
                    style={[
                      styles.pickerValue,
                      { color: category ? colors.textPrimary : colors.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {category || t('placeholders.selectCategory')}
                  </Text>
                  <AppIcon name="chevronDown" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                </Pressable>
                {categorySuggestion && (
                  <SuggestionRow
                    suggestion={categorySuggestion}
                    onAccept={() => handleAcceptSuggestion('category', categorySuggestion.candidate)}
                    onDismiss={() => handleDismissSuggestion('category')}
                    colors={colors}
                    styles={styles}
                    compact
                  />
                )}
              </View>

              <View style={{ flex: 1 }}>
                <FieldLabel label={t('fields.brand')} colors={colors} styles={styles} />
                <TextInput
                  style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.border }]}
                  value={brand}
                  onChangeText={handleBrandChange}
                  placeholder={t('placeholders.brand')}
                  placeholderTextColor={colors.textMuted}
                />
                {brandSuggestion && (
                  <SuggestionRow
                    suggestion={brandSuggestion}
                    onAccept={() => handleAcceptSuggestion('brand', brandSuggestion.candidate)}
                    onDismiss={() => handleDismissSuggestion('brand')}
                    colors={colors}
                    styles={styles}
                    compact
                  />
                )}
              </View>
            </View>

            {/* Condition + Price row */}
            <View style={styles.fieldRow}>
              <View style={{ flex: 1, marginRight: Space.sm }}>
                <FieldLabel label={t('fields.condition')} required colors={colors} styles={styles} />
                <Pressable
                  style={({ pressed }) => [styles.pickerField, { borderColor: colors.border }, pressed && { opacity: 0.6 }]}
                  onPress={() => setPickerMode('Condition')}
                  accessibilityRole="button"
                  accessibilityLabel={t('accessibility.selectCondition')}
                  accessibilityHint={t('accessibility.opensConditionPicker')}
                >
                  <Text
                    style={[
                      styles.pickerValue,
                      { color: condition ? colors.textPrimary : colors.textMuted },
                    ]}
                    numberOfLines={1}
                  >
                    {condition || t('placeholders.selectCondition')}
                  </Text>
                  <AppIcon name="chevronDown" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
                </Pressable>
                {/* Condition always requires seller attestation — no suggestion */}
                {conditionField?.abstained && !condition && (
                  <Text style={[styles.attentionHint, { color: colors.warningText }]}>
                    {conditionField.reason}
                  </Text>
                )}
              </View>

              <View style={{ flex: 1 }}>
                <FieldLabel label={t('fields.price')} required colors={colors} styles={styles} />
                {/* Publishes as `priceGbp` verbatim — GBP-denominated entry
                    through the shared money component (the field previously
                    showed no currency glyph at all). */}
                <PriceInput
                  variant="field"
                  currencyCode="GBP"
                  value={price}
                  onChangeText={handlePriceChange}
                  placeholder="0.00"
                  accessibilityLabel={t('fields.price')}
                />
                {priceSuggestion && (
                  <SuggestionRow
                    suggestion={priceSuggestion}
                    onAccept={() => handleAcceptSuggestion('price', priceSuggestion.candidate)}
                    onDismiss={() => handleDismissSuggestion('price')}
                    colors={colors}
                    styles={styles}
                    compact
                  />
                )}
              </View>
            </View>

            {/* Size — required for activation on size-bound categories
                (policy-driven, e.g. shoes); optional elsewhere. */}
            <FieldLabel label={t('fields.size')} required={sizeRequired} colors={colors} styles={styles} />
            <TextInput
              style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.border }]}
              value={size}
              onChangeText={setSize}
              placeholder={t('placeholders.size')}
              placeholderTextColor={colors.textMuted}
              returnKeyType="next"
            />

            {/* Tags */}
            <FieldLabel label={t('fields.tags')} colors={colors} styles={styles} />
            <View style={styles.tagsWrap}>
              {tags.map((tag) => (
                <View key={tag} style={[styles.tagChip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <Text style={[styles.tagText, { color: colors.brand }]}>{tag}</Text>
                  <Pressable
                    hitSlop={HitSlop.around(IconSize.xs)}
                    onPress={() => handleRemoveTag(tag)}
                    style={({ pressed }) => pressed && { opacity: 0.5 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('accessibility.removeTag', { tag })}
                    accessibilityHint={t('accessibility.removeTagHint', { tag })}
                  >
                    <AppIcon name="close" size={IconSize.xs} color="textMuted" opticalCenter accessible={false} />
                  </Pressable>
                </View>
              ))}
              <View style={[styles.tagInputWrap, { borderColor: colors.border }]}>
                <TextInput
                  style={[styles.tagInput, { color: colors.textPrimary }]}
                  value={tagInput}
                  onChangeText={setTagInput}
                  placeholder={t('placeholders.addTag')}
                  placeholderTextColor={colors.textMuted}
                  onSubmitEditing={handleAddTag}
                  returnKeyType="done"
                />
                {tagInput.trim().length > 0 && (
                  <Pressable
                    hitSlop={HitSlop.around(IconSize.sm)}
                    onPress={handleAddTag}
                    style={({ pressed }) => pressed && { opacity: 0.5 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('accessibility.addTag')}
                    accessibilityHint={t('accessibility.addTagHint')}
                  >
                    <AppIcon name="plus" size={IconSize.sm} color="brand" opticalCenter accessible={false} />
                  </Pressable>
                )}
              </View>
            </View>
            {tagsSuggestion && (
              <SuggestionRow
                suggestion={tagsSuggestion}
                onAccept={() => handleAcceptSuggestion('tags', tagsSuggestion.candidate)}
                onDismiss={() => handleDismissSuggestion('tags')}
                colors={colors}
                styles={styles}
              />
            )}

            {/* Sustainability tags */}
            <SustainabilityTags
              selectedTags={sustainabilityTags}
              onTagsChange={setSustainabilityTags}
            />

            {/* Material composition + weight — used to calculate real environmental impact */}
            <FieldLabel label={t('fields.materialComposition')} colors={colors} styles={styles} />
            <TextInput
              style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.border }]}
              value={materialComposition}
              onChangeText={setMaterialComposition}
              placeholder={t('placeholders.material')}
              placeholderTextColor={colors.textMuted}
            />
            <FieldLabel label={t('fields.weight')} colors={colors} styles={styles} />
            <TextInput
              style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.border }]}
              value={weightKg}
              onChangeText={(v) => setWeightKg(sanitizeDecimalInput(v))}
              placeholder={t('placeholders.weight')}
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
            />
            <Text style={[styles.impactHelperText, { color: colors.textMuted }]}>
              {t('impact.helper')}
            </Text>

            {/* Listing preview */}
            <View style={styles.sectionLabelWrap}>
              <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
                {t('preview.label')}
              </Text>
            </View>
            <ListingPreviewCard
              coverPhotoUri={previewCoverUri}
              title={title}
              price={numericPriceForPreview}
              condition={condition || null}
              sellerName={sellerName}
              sellerAvatar={sellerAvatar}
            />
          </View>
        </ScrollView>

        {/* -- Sticky publish footer — always mounted; the button's disabled
            state is the gate (completeness policy + price + sign-in), not
            whether photos exist yet. Lives inside the KeyboardAvoidingView
            so the keyboard lifts it instead of covering the action. */}
        <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
          <AppButton
            title={isPublishing ? t('publish.publishing') : t('publish.reviewPublish')}
            onPress={handlePublish}
            disabled={!canPublish}
            loading={isPublishing}
            variant="primary"
            size="lg"
            accessibilityLabel={t('accessibility.publishListing')}
            accessibilityHint={t('accessibility.publishListingHint')}
            icon={<AppIcon name="verified" focused size={IconSize.sm} color={colors.textInverse} opticalCenter accessible={false} />}
          />
        </View>
      </KeyboardAvoidingView>

      {/* -- Picker bottom sheet (shared BottomSheetPicker — replaces the
          in-file PickerSheet duplicate) -- */}
      <BottomSheetPicker
        visible={pickerMode !== null}
        onClose={() => setPickerMode(null)}
        title={pickerMode === 'Category' ? t('picker.selectCategory') : t('picker.selectCondition')}
        options={pickerOptions}
        selectedValue={pickerMode === 'Category' ? category : condition}
        onSelect={pickerMode === 'Category' ? handleCategorySelect : handleConditionSelect}
      />

      {/* -- Shared flagship camera sheet (CreatorCamera multi-capture) -- */}
      <ListingCameraSheet
        visible={cameraSheetVisible}
        onClose={() => setCameraSheetVisible(false)}
        onCapture={handleCameraCapture}
        maxPhotos={Math.max(0, mediaSpec.maxCount - mediaDraftItems.length)}
      />
    </View>
  );
}

// ===========================================================================
// Suggestion row — inline, restrained, one row per field
// ===========================================================================

interface SuggestionRowProps {
  suggestion: FieldSuggestion;
  onAccept: () => void;
  onDismiss: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  compact?: boolean;
}

function SuggestionRow({ suggestion, onAccept, onDismiss, colors, styles, compact }: SuggestionRowProps) {
  const { t } = useAppTranslation('aiListing');
  const { currencySymbol } = useFormattedPrice();
  const candidateText = useMemo(() => {
    const c = suggestion.candidate;
    if (typeof c === 'string') return c;
    if (Array.isArray(c)) return (c as string[]).join(', ');
    // {min,max} range candidates (price) render as a formatted range so
    // the "Use" action has a real value to display.
    if (c && typeof c === 'object' && 'min' in c && 'max' in c) {
      return `${currencySymbol}${c.min}–${currencySymbol}${c.max}`;
    }
    return '';
  }, [suggestion.candidate, currencySymbol]);

  const evidenceText = suggestion.evidence.length > 0
    ? suggestion.evidence[0].ref
    : t('suggestion.suggested');

  return (
    <View style={[styles.suggestionRow, compact && styles.suggestionRowCompact]}>
      <View style={styles.suggestionContent}>
        <Text
          style={[styles.suggestionCandidate, { color: colors.textSecondary }]}
          numberOfLines={compact ? 1 : 2}
        >
          {candidateText}
        </Text>
        <Text style={[styles.suggestionEvidence, { color: colors.textMuted }]}>
          {evidenceText}
        </Text>
      </View>
      <View style={styles.suggestionActions}>
        <Pressable
          hitSlop={HitSlop.around(IconSize.sm)}
          onPress={onAccept}
          style={({ pressed }) => [
            styles.suggestionAcceptBtn,
            { borderColor: colors.brand },
            pressed && { opacity: 0.6 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={t('accessibility.acceptSuggestion', { text: candidateText })}
          accessibilityHint={t('accessibility.acceptSuggestionHint')}
        >
          <Text style={[styles.suggestionAcceptText, { color: colors.brand }]}>
            {t('suggestion.use')}
          </Text>
        </Pressable>
        <Pressable
          hitSlop={HitSlop.around(IconSize.sm)}
          onPress={onDismiss}
          style={({ pressed }) => pressed && { opacity: 0.5 }}
          accessibilityRole="button"
          accessibilityLabel={t('accessibility.dismissSuggestion')}
          accessibilityHint={t('accessibility.dismissSuggestionHint')}
        >
          <AppIcon name="close" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
        </Pressable>
      </View>
    </View>
  );
}

// ===========================================================================
// Field label — simple, no AI badge
// ===========================================================================

function FieldLabel({
  label,
  required = false,
  colors,
  styles }: {
  label: string;
  /** Required-for-activation marker — same category-policy gate as
   *  SellScreen's completeness evaluation (title, description, category,
   *  condition, price, photos; size only for size-bound policies). */
  required?: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>
      {label}
      {required ? <Text style={{ color: colors.dangerText }}> *</Text> : null}
    </Text>
  );
}

// ===========================================================================
// Photo capture section
// ===========================================================================

interface PhotoCaptureSectionProps {
  items: RestoredListingMediaDraftItem[];
  onPickFromLibrary: () => void;
  onPickFromCamera: () => void;
  onRemovePhoto: (id: string) => void;
  onEnhancePhoto: (uri: string) => void;
  /** Reordered item ids — the first item is always the cover. */
  onReorderPhotos: (newOrderIds: string[]) => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}

function PhotoCaptureSection({
  items,
  onPickFromLibrary,
  onPickFromCamera,
  onRemovePhoto,
  onEnhancePhoto,
  onReorderPhotos,
  colors,
  styles }: PhotoCaptureSectionProps) {
  const { t } = useAppTranslation('aiListing');

  return (
    <View style={styles.photoSection}>
      {items.length === 0 ? (
        // Same empty-media grammar as SellScreen: the capture affordances
        // are the empty state's own CTAs, and the form below stays mounted.
        <EmptyState
          icon="camera"
          title={t('empty.title')}
          subtitle={t('empty.body')}
          ctaLabel={t('photo.library')}
          onCtaPress={onPickFromLibrary}
          secondaryCtaLabel={t('photo.camera')}
          onSecondaryCtaPress={onPickFromCamera}
        />
      ) : (
        <>
          {/* Same reorderable strip as SellScreen/EditListing — the seller
              can drag to reorder and the first item is the cover. Reorder
              is keyed by stable item id, not URI. */}
          <SortablePhotoStrip
            photos={items.map(mediaItemDisplayUri)}
            itemIds={items.map((m) => m.id)}
            onReorder={onReorderPhotos}
            onAddPhoto={onPickFromLibrary}
            renderItem={(index) => {
              const item = items[index];
              if (!item) return null;
              const displayUri = mediaItemDisplayUri(item);
              const isVideo = item.kind === 'video';
              return (
                <View style={styles.photoThumbFill}>
                  {isVideo ? (
                    <Video
                      source={{ uri: displayUri }}
                      style={styles.photoImage}
                      resizeMode={ResizeMode.COVER}
                      shouldPlay={false}
                      isMuted
                      isLooping={false}
                    />
                  ) : (
                    <Image source={{ uri: displayUri }} style={styles.photoImage} />
                  )}
                  {isVideo && (
                    <View style={[styles.videoBadge, { backgroundColor: colors.overlay }]} pointerEvents="none">
                      <AppIcon name="play" variant="filled" size={IconSize.micro} color="scrimTextPrimary" accessible={false} />
                    </View>
                  )}
                  {index === 0 && (
                    <View style={[styles.coverBadge, { backgroundColor: colors.brand }]}>
                      <Text style={[styles.coverBadgeText, { color: colors.textInverse }]}>{t('photo.cover')}</Text>
                    </View>
                  )}
                  <Pressable
                    style={({ pressed }) => [styles.photoRemoveBtn, pressed && { opacity: 0.5 }]}
                    onPress={() => onRemovePhoto(item.id)}
                    accessibilityRole="button"
                    accessibilityLabel={t('accessibility.removePhoto')}
                    accessibilityHint={t('accessibility.removePhotoHint')}
                  >
                    <AppIcon name="close" size={IconSize.md} color={colors.textInverse} opticalCenter accessible={false} />
                  </Pressable>
                  {/* Enhancement edits stills — a video item keeps its own
                      toolset, so the enhance affordance is images-only. */}
                  {!isVideo && (
                    <Pressable
                      style={({ pressed }) => [styles.photoEnhanceBtn, { backgroundColor: colors.overlay }, pressed && { opacity: 0.6 }]}
                      onPress={() => onEnhancePhoto(displayUri)}
                      accessibilityRole="button"
                      accessibilityLabel={t('accessibility.enhancePhoto')}
                      accessibilityHint={t('accessibility.enhancePhotoHint')}
                    >
                      <AppIcon name="palette" size={IconSize.micro} color="brand" opticalCenter accessible={false} />
                      <Text style={[styles.photoEnhanceText, { color: colors.brand }]}>{t('photo.enhance')}</Text>
                    </Pressable>
                  )}
                </View>
              );
            }}
          />

          <View style={styles.captureRow}>
            <Pressable
              style={({ pressed }) => [styles.captureBtn, { borderColor: colors.border, backgroundColor: colors.surface }, pressed && { opacity: 0.6 }]}
              onPress={onPickFromCamera}
              accessibilityRole="button"
              accessibilityLabel={t('accessibility.takePhotoWithCamera')}
              accessibilityHint={t('accessibility.takePhotoWithCameraHint')}
            >
              <AppIcon name="camera" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
              <Text style={[styles.captureBtnText, { color: colors.textPrimary }]}>{t('photo.camera')}</Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.captureBtn, { borderColor: colors.border, backgroundColor: colors.surface }, pressed && { opacity: 0.6 }]}
              onPress={onPickFromLibrary}
              accessibilityRole="button"
              accessibilityLabel={t('accessibility.pickPhotosFromGallery')}
              accessibilityHint={t('accessibility.pickPhotosFromGalleryHint')}
            >
              <AppIcon name="image" size={IconSize.md} color="textPrimary" opticalCenter accessible={false} />
              <Text style={[styles.captureBtnText, { color: colors.textPrimary }]}>{t('photo.library')}</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}

// ===========================================================================
// Error banner
// ===========================================================================

interface ErrorBannerProps {
  message: string;
  onRetry: () => void;
  onDismiss: () => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}

function ErrorBanner({ message, onRetry, onDismiss, colors, styles }: ErrorBannerProps) {
  const { t } = useAppTranslation('aiListing');
  return (
    <View style={[styles.errorBanner, { backgroundColor: colors.dangerSubtle, borderColor: colors.dangerBorder }]}>
      <View style={styles.errorHeader}>
        <AppIcon name="warning" size={IconSize.sm} color="dangerText" opticalCenter accessible={false} />
        <Text style={[styles.errorText, { color: colors.dangerText }]} numberOfLines={3}>
          {message}
        </Text>
        <Pressable
          hitSlop={HitSlop.around(IconSize.sm)}
          onPress={onDismiss}
          style={({ pressed }) => pressed && { opacity: 0.5 }}
          accessibilityRole="button"
          accessibilityLabel={t('accessibility.dismissError')}
          accessibilityHint={t('accessibility.dismissErrorHint')}
        >
          <AppIcon name="close" size={IconSize.sm} color="textMuted" opticalCenter accessible={false} />
        </Pressable>
      </View>
      <Pressable
        style={({ pressed }) => [styles.errorRetryBtn, { borderColor: colors.danger }, pressed && { opacity: 0.6 }]}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={t('error.retry')}
        accessibilityHint={t('accessibility.retryHint')}
      >
        <Text style={[styles.errorRetryText, { color: colors.dangerText }]}>{t('error.retry')}</Text>
      </Pressable>
    </View>
  );
}

// ===========================================================================
// Styles
// ===========================================================================

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      flex: 1 },
    scrollContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.md },
    // Off-state (listingSuggestions preference off) — one honest message and
    // the path back on; no card chrome, no fabricated content.
    offStateBody: {
      flex: 1,
      paddingHorizontal: Space.md,
      paddingTop: Space.xxl },
    offStateTitle: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight,
      fontFamily: FontFamily.bold,
      marginBottom: Space.sm },
    offStateText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      marginBottom: Space.lg },
    // Photo capture
    photoSection: {
      marginBottom: Space.md },
    // Fills the fixed 80×80 slot SortablePhotoStrip gives each item.
    photoThumbFill: {
      width: '100%',
      height: '100%',
      backgroundColor: colors.surfaceAlt },
    photoImage: {
      width: '100%',
      height: '100%' },
    /* Play glyph over the paused frame — same scrim-circle grammar as the
       SortablePhotoStrip default video thumb (decorative; aria-hidden). */
    videoBadge: {
      position: 'absolute',
      top: Space.xsSm,
      right: Space.xsSm,
      width: Space.lg,
      height: Space.lg,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center' },
    coverBadge: {
      position: 'absolute',
      top: Space.xs,
      left: Space.xs,
      paddingHorizontal: Space.xs,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm },
    coverBadgeText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      letterSpacing: LetterSpacing.wide + 0.18 },
    photoRemoveBtn: {
      position: 'absolute',
      top: Space.xs,
      right: Space.xs,
      width: Control.hit - Space.lg,
      height: Control.hit - Space.lg,
      alignItems: 'center',
      justifyContent: 'center' },
    photoEnhanceBtn: {
      position: 'absolute',
      bottom: Space.xs,
      left: Space.xs,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm },
    photoEnhanceText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.bold,
      letterSpacing: LetterSpacing.wide + 0.08 },
    captureRow: {
      flexDirection: 'row',
      gap: Space.sm },
    captureBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs,
      paddingVertical: Space.smPlus,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      minHeight: Control.row },
    captureBtnText: {
      fontSize: TypographyV2.body.size,
      fontFamily: FontFamily.semibold },
    // Form fields
    fieldLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.medium,
      marginBottom: Space.xs,
      marginTop: Space.md },
    fieldInput: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.smPlus,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      minHeight: Control.row + Space.sm },
    fieldTextarea: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.smPlus,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      minHeight: Space.xxl + Space.xxl + Space.sm },
    fieldRow: {
      flexDirection: 'row' },
    pickerField: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.smPlus,
      minHeight: Control.row + Space.sm },
    pickerValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      flex: 1 },
    attentionHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.xs,
      lineHeight: TypographyV2.meta.lineHeight },
    impactHelperText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.xs,
      lineHeight: TypographyV2.meta.lineHeight },
    // Suggestion row — inline, restrained
    suggestionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.xs,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.smPlus,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt },
    suggestionRowCompact: {
      paddingVertical: Space.xsSm },
    suggestionContent: {
      flex: 1 },
    suggestionCandidate: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      lineHeight: TypographyV2.body.lineHeight },
    suggestionEvidence: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.xxs },
    suggestionActions: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    suggestionAcceptBtn: {
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xsSm,
      borderRadius: Radius.sm,
      borderWidth: Stroke.standard },
    suggestionAcceptText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold },
    // Analyzing indicator — scoped to the suggestion rail; the form itself
    // stays mounted while re-analysis runs.
    analyzingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      marginTop: Space.xs,
      marginBottom: Space.xs },
    // Prediction-empty line — flat meta copy, no chrome (the form is the
    // surface; this only states that the analysis found nothing to advise).
    predictionEmptyRow: {
      marginTop: Space.xs,
      marginBottom: Space.xs },
    predictionEmptyText: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular },
    // Tags
    tagsWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.xs,
      marginTop: Space.xs },
    tagChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      borderWidth: Stroke.hairline },
    tagText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold },
    tagInputWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      paddingHorizontal: Space.sm,
      paddingVertical: Space.xs,
      borderRadius: Radius.full,
      borderWidth: Stroke.hairline },
    tagInput: {
      minWidth: Space.xxl + Space.lg - 2,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      padding: 0 },
    // Section labels
    sectionLabelWrap: {
      marginTop: Space.md,
      marginBottom: Space.xs },
    sectionLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold,
      letterSpacing: LetterSpacing.wide + 0.28,
      textTransform: 'uppercase' },
    // Error banner
    errorBanner: {
      borderRadius: Radius.md,
      borderWidth: Stroke.hairline,
      padding: Space.smPlus,
      marginBottom: Space.md },
    errorHeader: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.xs },
    errorText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    errorRetryBtn: {
      alignSelf: 'flex-start',
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
      borderRadius: Radius.sm,
      borderWidth: Stroke.standard,
      marginTop: Space.xs },
    errorRetryText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: FontFamily.semibold },
    // Footer
    footer: {
      borderTopWidth: StyleSheet.hairlineWidth,
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: Space.md } });
}
