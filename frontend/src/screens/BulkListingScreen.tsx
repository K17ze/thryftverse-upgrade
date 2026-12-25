import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeStackScreenProps, type RootStackParamList } from '../navigation/types';
import { Space } from '../theme/designTokens';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { BottomSheet } from '../components/BottomSheet';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useTaxonomy } from '../context/TaxonomyContext';
import { sizesForCategoryRoute } from '../contracts/taxonomy';
import { useConnectivity } from '../hooks/useConnectivity';
import { haptics } from '../utils/haptics';
import { makeStableId } from '../utils/createStableId';
import {
  validateBulkListing,
  submitBulkListings,
  type BulkListingItem } from '../services/bulkListingApi';
import {
  getListingMediaSpec,
  pickerMediaKindFilter,
  resolveListingMediaSpec,
  specValidationOptions,
  type ListingMediaSpec,
} from '../services/listingMediaSpec';
import {
  convertPickerAsset,
  inferMimeTypeFromUri,
  resolveKind,
  validateMediaAssets,
  type MediaUploadAsset,
} from '../utils/mediaUploadAsset';
import { t } from '../i18n';
import { BulkBatchRow } from '../components/bulkListing/BulkBatchRow';
import { BulkActionsBar } from '../components/bulkListing/BulkActionsBar';
import { BulkDraftSheet } from '../components/bulkListing/BulkDraftSheet';
import { bulkListingStyles as styles, useBulkListingThemedStyles } from '../components/bulkListing/bulkListingStyles';

type Props = NativeStackScreenProps<RootStackParamList, 'BulkListing'>;

function makeTempId(): string {
  return makeStableId('draft');
}

function emptyDraft(): BulkListingItem {
  return {
    tempId: makeTempId(),
    title: '',
    description: '',
    price: 0,
    category: '',
    subcategory: '',
    condition: '',
    brand: '',
    size: '',
    images: [],
    mediaAssets: [],
    status: 'pending',
    errors: [] };
}

// Local draft persistence — an in-progress batch survives leaving the
// screen or an app restart (same AsyncStorage convention as
// `@thryftverse_recently_viewed_listings`).
const BULK_DRAFT_STORAGE_KEY = '@thryftverse_bulk_listing_draft';
const DRAFT_SAVE_DEBOUNCE_MS = 500;

/**
 * Bulk List — the batch-listing orchestrator. All domain logic stays here
 * (draft persistence, server media spec, validation, publication resume,
 * pickers) and all rendering lives in components/bulkListing/, mirroring
 * SellScreen's data → form → actions grammar at batch scale. The publish
 * dock is fixed below the list: the batch's state and actions are always
 * reachable, and submission progress is determinate instead of a scrim.
 */
export default function BulkListingScreen({ navigation }: Props) {
  const themed = useBulkListingThemedStyles();
  const currentUser = useStore((s) => s.currentUser);
  const { show } = useToast();
  const { isOffline } = useConnectivity();
  const { categories, conditions, brands, sizes } = useTaxonomy();
  const categoryOptions = useMemo(
    () => categories.filter((n) => n.parentId === null).map((n) => n.name),
    [categories],
  );
  const conditionOptions = useMemo(() => conditions.map((n) => n.name), [conditions]);
  // Brand/size converge on the same taxonomy vocabulary the composer and the
  // import workbench use (wave 81) — the surface's own picker grammar below,
  // not free-text fields that drift from the canonical spellings.
  const brandOptions = useMemo(() => brands.map((n) => n.name), [brands]);

  const [items, setItems] = useState<BulkListingItem[]>([]);
  // Hydrate the persisted batch once on mount; the save effect below is
  // gated on this ref so hydration can never overwrite the store with the
  // empty initial state.
  const draftHydratedRef = useRef(false);
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const raw = await AsyncStorage.getItem(BULK_DRAFT_STORAGE_KEY);
        if (!mounted || !raw) return;
        const parsed: unknown = JSON.parse(raw);
        if (!Array.isArray(parsed)) return;
        const restored = parsed
          .filter(
            (it): it is BulkListingItem =>
              it != null && typeof it === 'object' &&
              typeof (it as BulkListingItem).tempId === 'string' &&
              typeof (it as BulkListingItem).title === 'string',
          )
          .map((it) => ({
            ...it,
            // A persisted 'validating' is stale — the check is no longer in
            // flight, so the restored item goes back to pending.
            status: it.status === 'validating' ? 'pending' as const : it.status,
          }));
        if (restored.length > 0) setItems(restored);
      } catch {
        // A corrupt or unreadable draft must not break the batch screen.
      } finally {
        draftHydratedRef.current = true;
      }
    })();
    return () => { mounted = false; };
  }, []);

  // Debounced save — every keystroke rewrites state, so writes batch up
  // rather than hammering storage on each character.
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    const timer = setTimeout(() => {
      const write = items.length === 0
        ? AsyncStorage.removeItem(BULK_DRAFT_STORAGE_KEY)
        : AsyncStorage.setItem(BULK_DRAFT_STORAGE_KEY, JSON.stringify(items));
      write.catch(() => undefined);
    }, DRAFT_SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [items]);

  // Server-driven media spec (same contract SellScreen uses — docs 121
  // §C.2 / D14): the picker cap and validation rules come from
  // GET /uploads/policy, falling back to the pinned defaults — never a
  // hardcoded photo count.
  const [mediaSpec, setMediaSpec] = useState<ListingMediaSpec>(resolveListingMediaSpec);
  useEffect(() => {
    let alive = true;
    void getListingMediaSpec().then((spec) => {
      if (alive) setMediaSpec(spec);
    });
    return () => { alive = false; };
  }, []);

  // Lets the 'validating' row state actually paint before the synchronous
  // per-item checks resolve it (see validateAll) — a real frame flush, not
  // an artificial delay.
  const validateFrameRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (validateFrameRef.current != null) cancelAnimationFrame(validateFrameRef.current);
  }, []);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pickerMode, setPickerMode] = useState<'Category' | 'Subcategory' | 'Condition' | 'Brand' | 'Size' | null>(null);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishProgress, setPublishProgress] = useState({ done: 0, total: 0 });
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel: string;
    onConfirm: () => void;
    variant: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', confirmLabel: t('bulkListing.confirm'), cancelLabel: t('bulkListing.cancel'), onConfirm: () => {}, variant: 'default' });

  // Sheet form state (used for both add and edit)
  const [form, setForm] = useState<BulkListingItem>(emptyDraft());

  const readyCount = items.filter((i) => i.status === 'ready').length;
  const errorCount = items.filter((i) => i.status === 'error').length;
  const canPublish = items.length > 0 && !isPublishing && !isOffline;

  const updateItem = useCallback((tempId: string, patch: Partial<BulkListingItem>) => {
    setItems((prev) => prev.map((it) => (it.tempId === tempId ? { ...it, ...patch } : it)));
  }, []);

  const removeItem = useCallback((tempId: string) => {
    setItems((prev) => prev.filter((it) => it.tempId !== tempId));
    setExpandedId((cur) => (cur === tempId ? null : cur));
  }, []);

  const openAddSheet = useCallback(() => {
    setEditingId(null);
    setForm(emptyDraft());
    setSheetVisible(true);
  }, []);

  const openEditSheet = useCallback((item: BulkListingItem) => {
    setEditingId(item.tempId);
    setForm({ ...item });
    setSheetVisible(true);
  }, []);

  const handlePickPhotos = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        show(t('bulkListing.galleryPermission'), 'error');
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
        selectionLimit: Math.max(1, mediaSpec.maxCount - form.images.length),
        quality: 0.9 });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        const assets = result.assets.map(convertPickerAsset);
        // validateMediaAssets enforces the spec's accepted formats, byte /
        // dimension / duration caps and the maxCount budget including the
        // photos already on the draft — the same gate SellScreen uses.
        // Existing assets come from the draft's real picker metadata so a
        // stored video is not mis-counted as an image here.
        const existing: MediaUploadAsset[] = form.mediaAssets && form.mediaAssets.length > 0
          ? form.mediaAssets
          : form.images.map((uri, i) => ({
              id: `existing_${i}`,
              uri,
              fileName: uri.split('/').pop() || 'existing',
              mimeType: inferMimeTypeFromUri(uri),
              kind: resolveKind(inferMimeTypeFromUri(uri)) }));
        const validation = validateMediaAssets(assets, existing, specValidationOptions(mediaSpec));
        if (validation.errors.length > 0) {
          show(validation.errors.map((e) => e.message).join('. '), 'error');
        }
        if (validation.assets.length > 0) {
          const uris = validation.assets.map((a) => a.uri);
          // Keep the real picker metadata on the draft — publish
          // classifies each asset by it instead of a fabricated image/jpeg.
          setForm((prev) => ({
            ...prev,
            images: [...prev.images, ...uris],
            mediaAssets: [...(prev.mediaAssets ?? []), ...validation.assets] }));
          haptics.success();
        }
      }
    } catch {
      show(t('bulkListing.pickerFailed'), 'error');
    }
  }, [show, form.images, form.mediaAssets, mediaSpec]);

  const removePhoto = useCallback((index: number) => {
    setForm((prev) => {
      const removedUri = prev.images[index];
      return {
        ...prev,
        images: prev.images.filter((_, i) => i !== index),
        mediaAssets: prev.mediaAssets?.filter((a) => a.uri !== removedUri) };
    });
  }, []);

  const saveForm = useCallback(() => {
    const trimmed = { ...form, title: form.title.trim(), description: form.description.trim() };
    if (editingId) {
      // Re-validate on save when editing
      const result = validateBulkListing(trimmed, { categories });
      updateItem(editingId, { ...trimmed, status: result.valid ? 'ready' : 'pending', errors: result.errors });
    } else {
      const result = validateBulkListing(trimmed, { categories });
      const newItem: BulkListingItem = {
        ...trimmed,
        status: result.valid ? 'ready' : 'pending',
        errors: result.errors };
      setItems((prev) => [...prev, newItem]);
    }
    setSheetVisible(false);
    haptics.selection();
  }, [form, editingId, updateItem, categories]);

  const validateAll = useCallback(() => {
    haptics.selection();
    // Mark every item 'validating' first so the row status reports the
    // pass is in flight, then run the checks on the next frame so the
    // intermediate state actually paints — a real commit boundary, not an
    // artificial delay (the checks resolve synchronously otherwise and
    // 'validating' could never render).
    const checking = items.map((it) => ({ ...it, status: 'validating' as const }));
    setItems(checking);
    validateFrameRef.current = requestAnimationFrame(() => {
      // Compute the failing count from the validation just run — the
      // pre-render `errorCount` is stale by one pass and would report the
      // previous state (e.g. "all ready" while items still fail).
      const validated = checking.map((it) => {
        const result = validateBulkListing(it, { categories });
        return { ...it, status: (result.valid ? 'ready' : 'error') as BulkListingItem['status'], errors: result.errors };
      });
      setItems(validated);
      const failing = validated.filter((it) => it.status === 'error').length;
      show(failing > 0 ? t('bulkListing.someNeedAttention') : t('bulkListing.allReady'), failing > 0 ? 'error' : 'success');
    });
  }, [items, categories, show]);

  const publishAll = useCallback(async () => {
    if (!currentUser?.id) {
      show(t('bulkListing.signIn'), 'error');
      return;
    }
    if (isOffline) {
      show(t('bulkListing.offline'), 'error');
      return;
    }
    // Validate everything first; only ready items are submitted.
    const validated = items.map((it) => {
      const result = validateBulkListing(it, { categories });
      return { ...it, status: result.valid ? 'ready' : 'error', errors: result.errors } as BulkListingItem;
    });
    setItems(validated);
    const ready = validated.filter((it) => it.status === 'ready');
    if (ready.length === 0) {
      show(t('bulkListing.fixErrors'), 'error');
      return;
    }

    setIsPublishing(true);
    setPublishProgress({ done: 0, total: ready.length });
    try {
      const results = await submitBulkListings(ready, currentUser.id, (done, total) => {
        setPublishProgress({ done, total });
      });
      const succeeded = results.filter((r) => r.success);
      // A held publish is a real per-item outcome — 'risk_pending' means
      // "under review", not live. Count it separately so the toast never
      // claims a held item went live.
      const held = succeeded.filter((r) => r.status === 'risk_pending').length;
      const failures = results.length - succeeded.length;
      if (failures === 0) {
        show(
          held > 0
            ? t('bulkListing.publishedWithReview', {
                count: succeeded.length,
                plural: succeeded.length === 1 ? '' : 's',
                review: held })
            : t('bulkListing.publishedCount', {
                count: succeeded.length,
                plural: succeeded.length === 1 ? '' : 's' }),
          'success',
        );
        haptics.success();
        // Clear only items the server accepted — drafts that failed local
        // validation were never submitted and must stay for the user to fix.
        const succeededIds = new Set(succeeded.map((r) => r.tempId));
        setItems((prev) => prev.filter((it) => !succeededIds.has(it.tempId)));
      } else {
        show(t('bulkListing.publishedPartial', { successes: succeeded.length, failures }), 'error');
        haptics.error();
        // Keep failed items so the user can retry; annotate each with the
        // real per-item error from the receipt instead of a generic note.
        // The publication context rides along on the item — the retry
        // hands it back to executePublication as existingRecovery so an
        // attach-stage failure resumes the SAME server row instead of
        // minting a duplicate listingId.
        const resultByTempId = new Map(results.map((r) => [r.tempId, r]));
        setItems((prev) =>
          prev
            .filter((it) => resultByTempId.get(it.tempId)?.success !== true)
            .map((it) => {
              const res = resultByTempId.get(it.tempId);
              return res
                ? {
                    ...it,
                    status: 'error' as const,
                    errors: [res.error ?? t('bulkListing.publishItemFailed')],
                    publication: res.context ?? it.publication }
                : it;
            }));
      }
    } catch {
      show(t('bulkListing.publishFailed'), 'error');
      haptics.error();
    } finally {
      setIsPublishing(false);
    }
  }, [items, categories, currentUser?.id, isOffline, show]);

  const clearAll = useCallback(() => {
    if (items.length === 0) return;
    setConfirmSheet({
      visible: true,
      title: t('bulkListing.clearTitle'),
      message: t('bulkListing.clearMessage'),
      confirmLabel: t('bulkListing.clearLabel'),
      cancelLabel: t('bulkListing.cancel'),
      onConfirm: () => {
        setItems([]);
        setExpandedId(null);
        haptics.selection();
      },
      variant: 'danger' });
  }, [items.length]);

  const renderItem = useCallback(
    ({ item }: { item: BulkListingItem; index: number }) => (
      <BulkBatchRow
        item={item}
        expanded={expandedId === item.tempId}
        onToggleExpand={() => setExpandedId((cur) => (cur === item.tempId ? null : item.tempId))}
        // Inline edits invalidate the last validation pass — a row that
        // was 'ready' must not keep that status once its fields changed.
        onTitleChange={(text) => updateItem(item.tempId, { title: text, status: 'pending', errors: [] })}
        onPriceChange={(text) => {
          // Strict single parse — "12.5.4" is NaN, never silently
          // truncated by parseFloat into a price the seller didn't type.
          const numeric = Number(text.replace(/[^0-9.]/g, ''));
          updateItem(item.tempId, { price: Number.isFinite(numeric) ? numeric : 0, status: 'pending', errors: [] });
        }}
        onEdit={() => openEditSheet(item)}
        onDelete={() => removeItem(item.tempId)}
      />
    ),
    [expandedId, updateItem, openEditSheet, removeItem],
  );

  // Second-level taxonomy — children of the draft's picked root category.
  // Same derivation as the sell form's "Type" row: empty until a category
  // with children is picked, and the value resets when the root changes.
  const subcategoryOptions = useMemo(() => {
    const root = categories.find((n) => n.parentId === null && n.name === form.category);
    return root ? categories.filter((n) => n.parentId === root.id).map((n) => n.name) : [];
  }, [categories, form.category]);

  // Size vocabulary routed by the draft's picked category — the same family
  // routing the composer uses (shoes pick UK/EU, clothing picks alpha). The
  // bulk form stores display names, which the router resolves by name.
  const sizeOptions = useMemo(
    () => sizesForCategoryRoute(sizes, categories, form.category, form.subcategory).map((n) => n.name),
    [sizes, categories, form.category, form.subcategory],
  );

  const pickerOptions = pickerMode === 'Category'
    ? categoryOptions
    : pickerMode === 'Subcategory'
      ? subcategoryOptions
      : pickerMode === 'Brand'
        ? brandOptions
        : pickerMode === 'Size'
          ? sizeOptions
          : conditionOptions;
  const pickerTitle = pickerMode === 'Category'
    ? t('bulkListing.pickerCategory')
    : pickerMode === 'Subcategory'
      ? t('bulkListing.pickerSubcategory')
      : pickerMode === 'Brand'
        ? t('bulkListing.pickerBrand')
        : pickerMode === 'Size'
          ? t('bulkListing.pickerSize')
          : t('bulkListing.pickerCondition');
  const pickerSelected = pickerMode === 'Category'
    ? form.category
    : pickerMode === 'Subcategory'
      ? form.subcategory
      : pickerMode === 'Brand'
        ? form.brand ?? ''
        : pickerMode === 'Size'
          ? form.size ?? ''
          : form.condition;

  const showList = items.length > 0 || isPublishing;

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('bulkListing.title')}
          subtitle={items.length > 0 ? t('bulkListing.draftCount', { count: items.length, plural: items.length === 1 ? '' : 's' }) : undefined}
          onBack={() => navigation.goBack()}
          rightAction={
            <AnimatedPressable
              style={styles.addBtn}
              onPress={openAddSheet}
              disabled={isPublishing}
              hapticFeedback="light"
              accessibilityRole="button"
              accessibilityLabel={t('bulkListing.a11y.addDraft')}
            >
              <AppIcon name="add" size={IconSize.lg} color="brand" accessible={false} />
            </AnimatedPressable>
          }
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      {showList ? (
        <FlashList
          style={styles.listFill}
          data={items}
          keyExtractor={(item) => item.tempId}
          renderItem={renderItem}
          contentContainerStyle={[styles.list, { paddingBottom: Space.lg }]}
          ItemSeparatorComponent={() => <View style={[styles.hairline, themed.hairline]} />}
          showsVerticalScrollIndicator={false}
          // Performance: bulk batches can grow large; FlashList v2 handles
          // recycling automatically.
        />
      ) : (
        <View style={styles.emptyBody}>
          <EmptyState
            icon="layers-outline"
            title={t('bulkListing.emptyTitle')}
            subtitle={t('bulkListing.emptySubtitle')}
            ctaLabel={t('bulkListing.emptyCta')}
            onCtaPress={openAddSheet}
          />
        </View>
      )}

      {/* The batch dock — fixed below the list so the batch's state and the
          publish action are always reachable, and submission progress is a
          determinate bar in the dock instead of a full-screen scrim. */}
      {showList && (
        <BulkActionsBar
          readyCount={readyCount}
          errorCount={errorCount}
          isPublishing={isPublishing}
          publishProgress={publishProgress}
          canPublish={canPublish}
          onValidate={validateAll}
          onPublish={() => { void publishAll(); }}
          onClearAll={clearAll}
        />
      )}

      {/* Add / edit sheet */}
      <BottomSheet visible={sheetVisible} onDismiss={() => setSheetVisible(false)} snapPoint={0.82}>
        <BulkDraftSheet
          form={form}
          setForm={setForm}
          onPickPhotos={handlePickPhotos}
          maxPhotos={mediaSpec.maxCount}
          onRemovePhoto={removePhoto}
          onOpenPicker={(mode) => setPickerMode(mode)}
          subcategoryOptions={subcategoryOptions}
          categories={categories}
          onSave={saveForm}
          onCancel={() => setSheetVisible(false)}
          isEditing={!!editingId}
        />
      </BottomSheet>

      <BottomSheetPicker
        visible={pickerMode !== null}
        onClose={() => setPickerMode(null)}
        title={pickerTitle}
        options={pickerOptions}
        selectedValue={pickerSelected}
        searchable={pickerMode === 'Category' || pickerMode === 'Brand'}
        // Open-marketplace escape hatch: brand and size are the vocabulary's
        // open fields (the write path accepts off-taxonomy values), so the
        // typed query stays enterable. Category/condition are closed
        // vocabularies — a free-text one would be non-canonical garbage.
        customEntryLabel={
          pickerMode === 'Brand' || pickerMode === 'Size'
            ? (query) => t('bulkListing.pickerUseCustom', { value: query })
            : undefined
        }
        onSelect={(value) => {
          if (pickerMode === 'Category') {
            // A new root invalidates the picked type — 'Shoes' under Women
            // is a different taxonomy node than under Men.
            setForm((prev) => ({ ...prev, category: value, subcategory: '' }));
          } else if (pickerMode === 'Subcategory') {
            setForm((prev) => ({ ...prev, subcategory: value }));
          } else if (pickerMode === 'Brand') {
            setForm((prev) => ({ ...prev, brand: value }));
          } else if (pickerMode === 'Size') {
            setForm((prev) => ({ ...prev, size: value }));
          } else if (pickerMode === 'Condition') {
            setForm((prev) => ({ ...prev, condition: value }));
          }
        }}
      />

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel}
        cancelLabel={confirmSheet.cancelLabel}
        onConfirm={confirmSheet.onConfirm}
        variant={confirmSheet.variant}
      />
    </FlagshipScreen>
  );
}