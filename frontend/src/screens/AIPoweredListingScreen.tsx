import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  Pressable,
  Image,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as ImagePicker from 'expo-image-picker';

import { NativeStackScreenProps, RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Control, LetterSpacing, FontFamily, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { PremiumSkeletonTile } from '../components/discover/PremiumSkeletonTile';
import { useAIListingSuggestion } from '../hooks/useAIListingSuggestion';
import { useConnectivity } from '../hooks/useConnectivity';
import { useStore } from '../store/useStore';
import { useNotifications } from '../hooks/useNotifications';
import { haptics } from '../utils/haptics';
import { sanitizeDecimalInput } from '../utils/currencyAuthoringFlows';
import {
  buildPublishErrors,
  composeDescriptionWithTags } from '../utils/sellScreenLogic';
import {
  evaluateListingCompleteness,
  type ListingFieldValues } from '../contracts/listingCategoryPolicy';
import { MediaUploadQueue } from '../services/mediaUploadQueue';
import {
  executePublication,
  type PublicationContext } from '../services/listingPublication';
import { patchListingOnApi } from '../services/listingsApi';
import type { ListingMediaDraftItem } from '../utils/mediaUploadAsset';
import { makeStableId } from '../utils/createStableId';
import { consumeEnhancementResult } from '../services/enhancementResultHandoff';
import { SortablePhotoStrip } from '../components/SortablePhotoStrip';
import { ListingPreviewCard } from '../components/sell/ListingPreviewCard';
import { SustainabilityTags } from '../components/sell/SustainabilityTags';
import {
  type FieldSuggestion,
  type ListingField } from '../services/aiListingApi';
import { useTaxonomy } from '../context/TaxonomyContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'AIPoweredListing'>;

interface DraftPhoto {
  /** Stable asset id — carried into the publish media manifest and the
   *  persisted draft so a publication retry/resume reuses the same ids
   *  the recovery context recorded (no duplicate uploads/attachments). */
  id: string;
  uri: string;
  width?: number;
  height?: number;
}

export default function AIPoweredListingScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const { isOffline } = useConnectivity();
  const currentUser = useStore((s) => s.currentUser);
  const { showError, showInfo } = useNotifications();
  const { categories, conditions } = useTaxonomy();
  const { currencySymbol } = useFormattedPrice();
  const { t } = useAppTranslation('aiListing');
  const updateSellDraft = useStore((s) => s.updateSellDraft);
  const clearSellDraft = useStore((s) => s.clearSellDraft);
  // Persisted server-draft linkage — lets a retry resume against the same
  // listing row instead of minting a duplicate (mirrors
  // useListingPublishPipeline.serverRecoveryContext).
  const persistedServerListingId = useStore((s) => s.sellDraft.serverListingId);
  const persistedServerPublication = useStore((s) => s.sellDraft.serverPublication);
  const categoryOptions = useMemo(
    () => categories.filter((n) => n.parentId === null).map((n) => n.name),
    [categories],
  );
  const conditionOptions = useMemo(() => conditions.map((n) => n.name), [conditions]);

  // ── Draft restore (adapted from useSellDraftPersistence) ──
  // The canonical hook owns the full sell-form field set; this flow owns a
  // subset, so the restore is seeded inline from the shared sell draft.
  // Only the keys this screen can author are read — and the persist effect
  // below writes only those keys — so sell-only draft fields (shipping,
  // listing mode, offer floor) survive a visit to this flow untouched.
  const draftSeedRef = useRef<Record<string, unknown> | null>(null);
  if (draftSeedRef.current === null) {
    draftSeedRef.current = useStore.getState().sellDraft as Record<string, unknown>;
  }
  const draftSeed = draftSeedRef.current;

  const [photos, setPhotos] = useState<DraftPhoto[]>(() => {
    const items = draftSeed.mediaDraftItems as ListingMediaDraftItem[] | undefined;
    if (items && items.length > 0) {
      return items.map((m) => ({
        id: m.id || makeStableId('ai_photo'),
        uri: m.publicUrl || m.uri,
        width: m.width,
        height: m.height,
      }));
    }
    const uris = (draftSeed.photos as string[] | undefined) ?? [];
    return uris.map((uri) => ({ id: makeStableId('ai_photo'), uri }));
  });
  const [title, setTitle] = useState(() => (draftSeed.title as string) || '');
  const [description, setDescription] = useState(() => (draftSeed.description as string) || '');
  const [category, setCategory] = useState(() => (draftSeed.categoryId as string) || '');
  const [brand, setBrand] = useState(() => (draftSeed.brand as string) || '');
  const [condition, setCondition] = useState(() => (draftSeed.condition as string) || '');
  const [size, setSize] = useState(() => (draftSeed.size as string) || '');
  const [price, setPrice] = useState(() => (draftSeed.price as string) || '');
  const [tags, setTags] = useState<string[]>(() => (draftSeed.tags as string[]) ?? []);
  const [tagInput, setTagInput] = useState('');
  const [pickerMode, setPickerMode] = useState<'Category' | 'Condition' | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [sustainabilityTags, setSustainabilityTags] = useState<string[]>([]);
  const [materialComposition, setMaterialComposition] = useState<string>('');
  const [weightKg, setWeightKg] = useState<string>('');

  // Track which fields the seller has manually edited — these are never
  // overwritten by suggestions. This is the dirty-field protection (P0).
  const dirtyFieldsRef = useRef<Set<ListingField>>(new Set());
  // Track which suggestions have been dismissed by the seller.
  const [dismissedSuggestions, setDismissedSuggestions] = useState<Set<ListingField>>(new Set());

  // Recovery context from the last failed publish attempt. Reused on retry
  // so the reserved listing id and completed uploads/attachments are never
  // redone — mirrors useListingPublishPipeline.recoveryRef.
  const recoveryRef = useRef<PublicationContext | null>(null);

  /**
   * Recovery context for a listing row the server already holds — either
   * the failed publish attempt's context (in-session resume) or the
   * persisted server-draft linkage restored with the sell draft. Returns
   * null when no server-side listing exists yet.
   */
  const serverRecoveryContext = useCallback((): PublicationContext | null => {
    if (recoveryRef.current?.listingId) return recoveryRef.current;
    if (persistedServerListingId && persistedServerPublication) {
      return {
        ...persistedServerPublication,
        listingId: persistedServerListingId,
        listingCreated: true,
        offlineQueued: false,
        lastError: undefined,
      };
    }
    return null;
  }, [persistedServerListingId, persistedServerPublication]);

  /** Persist only the resumable parts of the context in the sell draft. */
  const persistServerDraftLinkage = useCallback(
    (ctx: PublicationContext) => {
      updateSellDraft({
        serverListingId: ctx.listingId,
        serverPublication: {
          clientPublicationId: ctx.clientPublicationId,
          mode: ctx.mode,
          stage: ctx.stage,
          listingId: ctx.listingId,
          listingCreated: ctx.listingCreated,
          offlineQueued: ctx.offlineQueued,
          uploadedMediaByAssetId: ctx.uploadedMediaByAssetId,
          uploadedFinalizationByAssetId: ctx.uploadedFinalizationByAssetId,
          attachedAssetIds: ctx.attachedAssetIds,
          coverImageUrl: ctx.coverImageUrl,
          listingStatus: ctx.listingStatus,
        },
      });
    },
    [updateSellDraft],
  );

  // ── Draft persist on change ──
  // Patches only the keys this screen authors — the shared sell draft also
  // backs SellScreen, and merge semantics keep its extra fields intact.
  // mediaDraftItems is written alongside photos so a restore on either
  // surface sees the same photo set (the canonical applier prefers it).
  useEffect(() => {
    updateSellDraft({
      photos: photos.map((p) => p.uri),
      mediaDraftItems: photos.map((p) => ({
        id: p.id,
        uri: p.uri,
        kind: 'image' as const,
        source: p.uri.startsWith('http') ? ('remote' as const) : ('local' as const),
        status: p.uri.startsWith('http') ? ('uploaded' as const) : ('draft' as const),
        publicUrl: p.uri.startsWith('http') ? p.uri : undefined,
        width: p.width,
        height: p.height,
      })),
      title,
      description,
      price,
      brand,
      size,
      condition,
      categoryId: category,
      tags,
    });
  }, [photos, title, description, price, brand, size, condition, category, tags, updateSellDraft]);

  const photoUris = useMemo(() => photos.map((p) => p.uri), [photos]);

  const {
    suggestion,
    isLoading: isAnalyzing,
    error: analysisError,
    analyze,
    clearError,
    reset: resetSuggestion,
    getField } = useAIListingSuggestion(photoUris);

  // -- Consume enhancement result when returning from AIPhotoEnhancement ----
  // The enhancement modal writes the result to a module-level handoff store
  // before goBack(). We consume it here when this screen regains focus.
  useFocusEffect(
    useCallback(() => {
      const handoff = consumeEnhancementResult();
      if (!handoff) return;
      setPhotos((prev) =>
        prev.map((p) =>
          p.uri === handoff.originalUri
            // New image content → new asset id: the recovery context keys
            // uploads/finalizations by id, so keeping the old id would
            // attach the pre-enhancement image.
            ? { ...p, id: makeStableId('ai_photo'), uri: handoff.enhancedUri }
            : p,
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
    if (photoUris.length === 0) {
      resetSuggestion();
      return;
    }
    const sig = photoUris.join('|');
    if (sig === analyzeSignatureRef.current) return;
    analyzeSignatureRef.current = sig;
    analyze();
  }, [photoUris, analyze, resetSuggestion]);

  // -- Photo capture / pick ------------------------------------------------
  const handlePickFromLibrary = useCallback(async () => {
    haptics.tap();
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        showError(t('toast.photoAccessTitle'), t('toast.photoAccessBody'));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: 8,
        quality: 0.85,
        exif: false });
      if (result.canceled) return;
      const assets = result.assets.map((a) => ({
        id: makeStableId('ai_photo'),
        uri: a.uri,
        width: a.width,
        height: a.height }));
      setPhotos((prev) => [...prev, ...assets].slice(0, 8));
    } catch {
      showError(t('toast.pickFailedTitle'), t('toast.pickFailedBody'));
    }
  }, [showError, t]);

  const handlePickFromCamera = useCallback(async () => {
    haptics.tap();
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        showError(t('toast.cameraAccessTitle'), t('toast.cameraAccessBody'));
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
        allowsEditing: false,
        exif: false });
      if (result.canceled) return;
      const asset = result.assets[0];
      if (!asset) return;
      setPhotos((prev) =>
        [...prev, { id: makeStableId('ai_photo'), uri: asset.uri, width: asset.width, height: asset.height }].slice(0, 8),
      );
    } catch {
      showError(t('toast.captureFailedTitle'), t('toast.captureFailedBody'));
    }
  }, [showError, t]);

  const handleRemovePhoto = useCallback((uri: string) => {
    haptics.tap();
    setPhotos((prev) => prev.filter((p) => p.uri !== uri));
  }, []);

  // -- Photo reorder (SortablePhotoStrip) ---------------------------------
  // The first item is the cover — reordering moves the cover with it.
  const handleReorderPhotos = useCallback((newOrder: string[]) => {
    setPhotos((prev) => {
      const byUri = new Map(prev.map((p) => [p.uri, p]));
      return newOrder
        .map((uri) => byUri.get(uri))
        .filter((p): p is DraftPhoto => !!p);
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
      else if (field === 'category' && typeof candidate === 'string') setCategory(candidate);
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
    setCategory(val);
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

  // -- Publish -------------------------------------------------------------
  const uploadQueueRef = useRef<MediaUploadQueue | null>(null);
  if (uploadQueueRef.current === null) {
    uploadQueueRef.current = new MediaUploadQueue();
  }

  // Stop orphaned upload workers on unmount so background uploads don't
  // continue after the screen is gone.
  useEffect(() => {
    return () => {
      uploadQueueRef.current?.destroy();
    };
  }, []);

  // The picker stores the taxonomy display name; the category policy and
  // the ListingSuccess route contract key on the taxonomy id, so resolve
  // it once here ('Women' → 'women').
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
      images: photos.length > 0 ? photoUris : null,
    };
    return evaluateListingCompleteness(fieldValues);
  }, [title, description, numericPrice, hasValidPrice, categoryTaxonomyId, size, condition, photos.length, photoUris]);

  const sizeRequired = completeness.policy.requiredForActivation.includes('size');

  const canPublish = useMemo(() => {
    return (
      completeness.canActivate &&
      hasDescription &&
      hasValidPrice &&
      !!currentUser?.id &&
      !isSubmitting
    );
  }, [completeness.canActivate, hasDescription, hasValidPrice, currentUser?.id, isSubmitting]);

  const handlePublish = useCallback(async () => {
    if (!currentUser?.id) {
      setPublishError(t('publish.signInToPublish'));
      haptics.error();
      return;
    }
    if (isOffline) {
      setPublishError(t('publish.offline'));
      haptics.error();
      return;
    }
    const trimmedTitle = title.trim();
    const trimmedDescription = description.trim();
    // Same validation domain as SellScreen: policy-driven required fields
    // (description/category/condition/images, plus size when the policy is
    // size-bound) → field errors → a single truthful banner message.
    const fieldErrors = buildPublishErrors({
      missingRequired: completeness.missingRequired,
      listingMode: 'sell_now',
      trimmedDescription,
      numericPrice,
      shareCountInput: '',
      sharePriceInput: '',
      authPhotosLength: 0,
      startingBid: '',
    });
    if (Object.keys(fieldErrors).length > 0) {
      setPublishError(Object.values(fieldErrors).join(' '));
      haptics.error();
      return;
    }

    setIsSubmitting(true);
    setPublishError(null);

    try {
      const queue = uploadQueueRef.current!;
      // Build draft media items in the shared contract shape so the
      // publication pipeline can upload, verify, and attach them with
      // the same idempotent/recoverable semantics as the standard sell
      // flow. Item ids are the STABLE per-photo ids (DraftPhoto.id) — not
      // re-minted per attempt — so a retry's recovery context matches the
      // same assets the first attempt uploaded/attached.
      const mediaDraftItems: ListingMediaDraftItem[] = photos.map((p, i) => ({
        id: p.id,
        uri: p.uri,
        fileName: p.uri.split('/').pop() || `photo_${i}.jpg`,
        mimeType: 'image/jpeg',
        kind: 'image' as const,
        source: p.uri.startsWith('http') ? ('remote' as const) : ('local' as const),
        publicUrl: p.uri.startsWith('http') ? p.uri : undefined,
        width: p.width,
        height: p.height,
        status: p.uri.startsWith('http') ? ('uploaded' as const) : ('draft' as const),
      }));

      // Resume against the listing row the server already holds — a retry
      // after create-succeeded/attach-failed re-attaches only what is
      // missing instead of minting a duplicate listing.
      const recovery = serverRecoveryContext();
      const resumedServerListing = recovery?.listingCreated === true && !!recovery.listingId;

      // Collected tags AND sustainability chips are seller-asserted labels
      // with no dedicated listings column — both persist as hashtags in
      // the description body so the collected fields are durable and
      // searchable rather than silently dropped.
      const composedDescription = composeDescriptionWithTags(
        trimmedDescription,
        [...tags, ...sustainabilityTags],
      );

      const result = await executePublication(
        {
          mode: 'sell_now',
          mediaDraftItems,
          title: trimmedTitle,
          description: composedDescription,
          priceGbp: numericPrice,
          category: category || undefined,
          brand: brand || undefined,
          condition: condition || undefined,
          size: size.trim() || undefined,
          // Shipping method/payer are intentionally NOT asserted here — the
          // seller never chose them on this flow, so hardcoding values would
          // fabricate a delivery commitment. Omitted fields stay unset and
          // the seller configures delivery on Manage/Edit after publish.
          materialComposition: materialComposition.trim() || undefined,
          weightKg: Number(sanitizeDecimalInput(weightKg)) || undefined,
          sellerId: currentUser.id,
          existingRecovery: recovery,
        },
        queue,
      );

      // A resumed server draft was created as 'draft' — the media step does
      // not transition it. PATCH the same row to 'active' with the current
      // field values so the backend's activation gate stays authoritative.
      let committedStatus = result.status;
      if (result.ok && result.listingId && resumedServerListing) {
        const coverItem = mediaDraftItems.find(
          (m) => result.context.attachedAssetIds.includes(m.id),
        );
        try {
          const patched = await patchListingOnApi(result.listingId, {
            title: trimmedTitle,
            description: composedDescription,
            priceGbp: numericPrice,
            category: category || undefined,
            brand: brand || undefined,
            condition: condition || undefined,
            size: size.trim() || undefined,
            materialComposition: materialComposition.trim() || undefined,
            weightKg: Number(sanitizeDecimalInput(weightKg)) || undefined,
            status: 'active',
            imageUrl: result.context.coverImageUrl,
            coverFinalizationId: coverItem
              ? result.context.uploadedFinalizationByAssetId[coverItem.id]
              : undefined,
          });
          committedStatus = patched.status ?? committedStatus;
        } catch (e) {
          const msg = e instanceof Error ? e.message : t('publish.failed');
          result.context.lastError = msg;
          result.context.stage = 'failed_recoverable';
          result.ok = false;
          result.error = msg;
        }
      }

      if (!result.ok || !result.listingId) {
        // Keep the recovery context for the in-session retry and persist
        // the linkage so a later session resumes the same listing row.
        recoveryRef.current = result.context;
        persistServerDraftLinkage(result.context);
        const rawMsg = result.error || t('publish.failed');
        setPublishError(
          result.context.listingCreated
            ? `${rawMsg} — your listing was created. Tap publish to retry attaching media.`
            : rawMsg,
        );
        haptics.error();
        return;
      }

      const listingId = result.listingId;
      recoveryRef.current = null;
      clearSellDraft();
      queue.reset();
      haptics.success();
      navigation.replace('ListingSuccess', {
        listingId,
        title: trimmedTitle,
        price: numericPrice,
        // Route contract is the taxonomy id (ListingSuccessScreen renders
        // it verbatim — the id→label display mapping is owned by that
        // screen's agent, do not paper over it here).
        categoryId: categoryTaxonomyId ?? undefined,
        // May be undefined while media is still finalizing server-side —
        // ListingSuccess tolerates a missing cover rather than a fake one.
        photoUri: result.context.coverImageUrl,
        status: committedStatus });
    } catch (e: unknown) {
      const isNetwork =
        isOffline ||
        (typeof e === 'object' && e !== null && 'code' in e && (e as { code?: string }).code === 'NETWORK_ERROR');
      const rawMsg =
        typeof e === 'object' && e && 'message' in e && typeof (e as Error).message === 'string'
          ? (e as Error).message
          : t('publish.failed');
      setPublishError(isNetwork ? t('publish.offline') : rawMsg);
      haptics.error();
    } finally {
      setIsSubmitting(false);
    }
  }, [currentUser, isOffline, photos, title, description, category, brand, condition, size, tags, materialComposition, weightKg, sustainabilityTags, completeness, numericPrice, categoryTaxonomyId, navigation, serverRecoveryContext, persistServerDraftLinkage, clearSellDraft, t]);

  const numericPriceForPreview = Number(sanitizeDecimalInput(price)) || 0;
  const previewCoverUri = photoUris[0] ?? null;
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
  const priceGuidance = suggestion?.priceGuidance;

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
          {/* -- 1. PHOTO CAPTURE SECTION -- */}
          <PhotoCaptureSection
            photos={photos}
            onPickFromLibrary={handlePickFromLibrary}
            onPickFromCamera={handlePickFromCamera}
            onRemovePhoto={handleRemovePhoto}
            onEnhancePhoto={handleEnhancePhoto}
            onReorderPhotos={handleReorderPhotos}
            colors={colors}
            styles={styles}
          />

          {/* -- 2. ANALYSIS ERROR -- */}
          {analysisError && photos.length > 0 && !isAnalyzing && (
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
          {publishError && (
            <ErrorBanner
              message={publishError}
              onRetry={() => {
                setPublishError(null);
                handlePublish();
              }}
              onDismiss={() => setPublishError(null)}
              colors={colors}
              styles={styles}
            />
          )}

          {/* -- 4. EMPTY STATE (no photos) -- */}
          {photos.length === 0 && (
            <EmptyState colors={colors} styles={styles} />
          )}

          {/* -- 6. FORM FIELDS -- always visible when photos exist, not hidden behind analysis */}
          {photos.length > 0 && (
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
                  <TextInput
                    style={[styles.fieldInput, { color: colors.textPrimary, borderColor: colors.border }]}
                    value={price}
                    onChangeText={handlePriceChange}
                    placeholder="0.00"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="decimal-pad"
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
          )}
        </ScrollView>

        {/* -- Sticky publish footer — lives inside the KeyboardAvoidingView
            so the keyboard lifts it instead of covering the publish action. */}
        {photos.length > 0 && (
          <View style={[styles.footer, { backgroundColor: colors.background, borderTopColor: colors.border }]}>
            <AppButton
              title={isSubmitting ? t('publish.publishing') : t('publish.reviewPublish')}
              onPress={handlePublish}
              disabled={!canPublish}
              loading={isSubmitting}
              variant="primary"
              size="lg"
              accessibilityLabel={t('accessibility.publishListing')}
              accessibilityHint={t('accessibility.publishListingHint')}
              icon={<AppIcon name="verified" focused size={IconSize.sm} color={colors.textInverse} opticalCenter accessible={false} />}
            />
          </View>
        )}
      </KeyboardAvoidingView>

      {/* -- Picker bottom sheet -- */}
      {pickerMode && (
        <PickerSheet
          options={pickerOptions}
          selectedValue={pickerMode === 'Category' ? category : condition}
          onSelect={pickerMode === 'Category' ? handleCategorySelect : handleConditionSelect}
          onClose={() => setPickerMode(null)}
          title={pickerMode === 'Category' ? t('picker.selectCategory') : t('picker.selectCondition')}
          colors={colors}
        />
      )}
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
          hitSlop={8}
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
  photos: DraftPhoto[];
  onPickFromLibrary: () => void;
  onPickFromCamera: () => void;
  onRemovePhoto: (uri: string) => void;
  onEnhancePhoto: (uri: string) => void;
  /** Reordered photo URIs — the first item is always the cover. */
  onReorderPhotos: (newOrder: string[]) => void;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}

function PhotoCaptureSection({
  photos,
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
      {photos.length > 0 && (
        // Same reorderable strip as SellScreen/EditListing — the seller can
        // drag to reorder and the first item is the cover.
        <SortablePhotoStrip
          photos={photos.map((p) => p.uri)}
          onReorder={onReorderPhotos}
          onAddPhoto={onPickFromLibrary}
          renderItem={(index) => {
            const photo = photos[index];
            if (!photo) return null;
            return (
              <View style={styles.photoThumbFill}>
                <Image source={{ uri: photo.uri }} style={styles.photoImage} />
                {index === 0 && (
                  <View style={[styles.coverBadge, { backgroundColor: colors.brand }]}>
                    <Text style={[styles.coverBadgeText, { color: colors.textInverse }]}>{t('photo.cover')}</Text>
                  </View>
                )}
                <Pressable
                  style={({ pressed }) => [styles.photoRemoveBtn, pressed && { opacity: 0.5 }]}
                  onPress={() => onRemovePhoto(photo.uri)}
                  accessibilityRole="button"
                  accessibilityLabel={t('accessibility.removePhoto')}
                  accessibilityHint={t('accessibility.removePhotoHint')}
                >
                  <AppIcon name="close" size={IconSize.md} color={colors.textInverse} opticalCenter accessible={false} />
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.photoEnhanceBtn, { backgroundColor: colors.overlay }, pressed && { opacity: 0.6 }]}
                  onPress={() => onEnhancePhoto(photo.uri)}
                  accessibilityRole="button"
                  accessibilityLabel={t('accessibility.enhancePhoto')}
                  accessibilityHint={t('accessibility.enhancePhotoHint')}
                >
                  <AppIcon name="palette" size={IconSize.micro} color="brand" opticalCenter accessible={false} />
                  <Text style={[styles.photoEnhanceText, { color: colors.brand }]}>{t('photo.enhance')}</Text>
                </Pressable>
              </View>
            );
          }}
        />
      )}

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
    </View>
  );
}

// ===========================================================================
// Empty state
// ===========================================================================

function EmptyState({
  colors,
  styles }: {
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
}) {
  const { t } = useAppTranslation('aiListing');
  return (
    <View style={styles.emptyState}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.surfaceAlt }]}>
        <AppIcon name="camera" size={IconSize.xl} color="textMuted" opticalCenter accessible={false} />
      </View>
      <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>
        {t('empty.title')}
      </Text>
      <Text style={[styles.emptyDesc, { color: colors.textSecondary }]}>
        {t('empty.body')}
      </Text>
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
// Picker sheet
// ===========================================================================

interface PickerSheetProps {
  options: string[];
  selectedValue: string;
  onSelect: (val: string) => void;
  onClose: () => void;
  title: string;
  colors: ThemeColors;
}

function PickerSheet({ options, selectedValue, onSelect, onClose, title, colors }: PickerSheetProps) {
  const insets = useSafeAreaInsets();
  const { t } = useAppTranslation('aiListing');
  return (
    // A real Modal — the previous absoluteFill overlay rendered a fake
    // sheet inside the layout tree and announced the container as a button.
    <Modal transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={[pickerStyles.overlay, { backgroundColor: colors.overlay }]} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common:accessibility.closePicker')} accessibilityHint={t('common:accessibility.closePickerHint')}>
        <Pressable
          style={[
            pickerStyles.sheet,
            {
              backgroundColor: colors.background,
              paddingBottom: insets.bottom + Space.md,
              borderTopColor: colors.border },
          ]}
          onPress={(e) => e.stopPropagation()}
          accessibilityViewIsModal
        >
        <View style={[pickerStyles.handle, { backgroundColor: colors.border }]} />
        <Text style={[pickerStyles.title, { color: colors.textPrimary }]}>{title}</Text>
        <ScrollView style={{ maxHeight: 320 }} showsVerticalScrollIndicator={false}>
          {options.map((opt) => {
            const selected = opt === selectedValue;
            return (
              <Pressable
                key={opt}
                style={({ pressed }) => [
                  pickerStyles.row,
                  { borderBottomColor: colors.border },
                  pressed && { opacity: 0.5 },
                ]}
                onPress={() => onSelect(opt)}
                accessibilityRole="button"
                accessibilityLabel={t('accessibility.selectOption', { option: opt })}
                accessibilityHint={t('accessibility.chooseOption', { option: opt })}
              >
                <Text
                  style={[
                    pickerStyles.rowText,
                    { color: selected ? colors.brand : colors.textPrimary },
                  ]}
                >
                  {opt}
                </Text>
                {selected && <AppIcon name="verified" focused size={IconSize.sm} color="brand" opticalCenter accessible={false} />}
              </Pressable>
            );
          })}
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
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
      paddingVertical: Space.sm + 2,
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
      paddingHorizontal: Space.sm + 2,
      paddingVertical: Space.sm + 2,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      minHeight: Control.row + Space.sm },
    fieldTextarea: {
      borderWidth: Stroke.standard,
      borderRadius: Radius.md,
      paddingHorizontal: Space.sm + 2,
      paddingVertical: Space.sm + 2,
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
      paddingHorizontal: Space.sm + 2,
      paddingVertical: Space.sm + 2,
      minHeight: Control.row + Space.sm },
    pickerValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      flex: 1 },
    priceRangeHint: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.body.fontFamily,
      marginTop: Space.xs,
      marginBottom: Space.md },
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
      paddingHorizontal: Space.sm + 2,
      borderRadius: Radius.md,
      backgroundColor: colors.surfaceAlt },
    suggestionRowCompact: {
      paddingVertical: Space.xs + 2 },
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
      paddingVertical: Space.xs + 2,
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
    // Empty state
    emptyState: {
      alignItems: 'center',
      paddingVertical: Space.xl,
      paddingHorizontal: Space.md },
    emptyIcon: {
      width: Space.xxl + Space.lg,
      height: Space.xxl + Space.lg,
      borderRadius: Radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Space.md },
    emptyTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: FontFamily.bold,
      marginBottom: Space.xs },
    emptyDesc: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: TypographyV2.body.lineHeight },
    // Error banner
    errorBanner: {
      borderRadius: Radius.md,
      borderWidth: Stroke.hairline,
      padding: Space.sm + 2,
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

const pickerStyles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end' },
  sheet: {
    borderTopLeftRadius: Radius.xl,
    borderTopRightRadius: Radius.xl,
    paddingTop: Space.sm,
    paddingHorizontal: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth },
  handle: {
    width: Space.xxl + Space.sm,
    height: Stroke.standard * 4,
    borderRadius: Radius.sm,
    backgroundColor: 'transparent',
    alignSelf: 'center',
    marginBottom: Space.sm },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: FontFamily.semibold,
    marginBottom: Space.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  rowText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily } });
