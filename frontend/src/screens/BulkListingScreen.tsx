import React, { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  ActivityIndicator } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Reanimated, {
  useAnimatedStyle,
  withTiming,
  useSharedValue } from 'react-native-reanimated';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackScreenProps, type RootStackParamList } from '../navigation/types';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Control, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { Motion } from '../theme/motionTokens';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { AppIcon } from '../components/common/AppIcon';
import { IconSize } from '../theme/iconTokens';
import { AppInput } from '../components/ui/AppInput';
import { BottomSheet } from '../components/BottomSheet';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { CachedImage } from '../components/CachedImage';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useTaxonomy } from '../context/TaxonomyContext';
import { sizesForCategoryRoute, type TaxonomyNode } from '../contracts/taxonomy';
import { useConnectivity } from '../hooks/useConnectivity';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { PriceInput } from '../components/ui/PriceInput';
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

type Props = NativeStackScreenProps<RootStackParamList, 'BulkListing'>;

type ItemStatus = BulkListingItem['status'];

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

const STATUS_COLOR: Record<ItemStatus, 'textMuted' | 'warningText' | 'successText' | 'dangerText'> = {
  pending: 'textMuted',
  validating: 'warningText',
  ready: 'successText',
  error: 'dangerText' };

function statusLabelFor(status: ItemStatus): string {
  switch (status) {
    case 'pending': return t('bulkListing.status.pending');
    case 'validating': return t('bulkListing.status.validating');
    case 'ready': return t('bulkListing.status.ready');
    case 'error': return t('bulkListing.status.error');
  }
}

// Local draft persistence — an in-progress batch survives leaving the
// screen or an app restart (same AsyncStorage convention as
// `@thryftverse_recently_viewed_listings`).
const BULK_DRAFT_STORAGE_KEY = '@thryftverse_bulk_listing_draft';
const DRAFT_SAVE_DEBOUNCE_MS = 500;

export default function BulkListingScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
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
    ({ item, index }: { item: BulkListingItem; index: number }) => (
      <BulkRow
        item={item}
        index={index}
        expanded={expandedId === item.tempId}
        colors={colors}
        styles={styles}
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
    [expandedId, colors, styles, updateItem, openEditSheet, removeItem],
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

  const renderHeader = () => {
    if (items.length === 0) return null;
    return (
      <View style={styles.bulkBarWrap}>
        <View style={styles.bulkBar}>
          <AnimatedPressable
            style={[styles.bulkAction, { borderColor: colors.border }]}
            onPress={validateAll}
            disabled={isPublishing}
            accessibilityRole="button"
            accessibilityLabel={t('bulkListing.a11y.validateAll')}
          >
            <AppIcon name="checkmark-done-outline" size={IconSize.sm} color="brand" accessible={false} />
            <Text style={[styles.bulkActionText, { color: colors.brand }]}>{t('bulkListing.validateAll')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={[styles.bulkAction, { borderColor: colors.border }]}
            onPress={publishAll}
            disabled={!canPublish}
            accessibilityRole="button"
            accessibilityLabel={t('bulkListing.a11y.publishAll')}
          >
            <AppIcon name="cloud-upload-outline" size={IconSize.sm} color={canPublish ? 'successText' : 'textMuted'} accessible={false} />
            <Text style={[styles.bulkActionText, { color: canPublish ? colors.successText : colors.textMuted }]}>{t('bulkListing.publishAll')}</Text>
          </AnimatedPressable>
          <AnimatedPressable
            style={[styles.bulkAction, { borderColor: colors.dangerBorder }]}
            onPress={clearAll}
            disabled={isPublishing}
            accessibilityRole="button"
            accessibilityLabel={t('bulkListing.a11y.clearAll')}
          >
            <AppIcon name="trash-outline" size={IconSize.sm} color="dangerText" accessible={false} />
            <Text style={[styles.bulkActionText, { color: colors.dangerText }]}>{t('bulkListing.clearAll')}</Text>
          </AnimatedPressable>
        </View>
        {(readyCount > 0 || errorCount > 0) && (
          <View style={styles.statusSummaryRow}>
            {readyCount > 0 && (
              <Text style={[styles.statusSummaryText, { color: colors.successText }]}>
                {t('bulkListing.readyCount', { count: readyCount })}
              </Text>
            )}
            {errorCount > 0 && (
              <Text style={[styles.statusSummaryText, { color: colors.dangerText }]}>
                {t('bulkListing.attentionCount', { count: errorCount })}
              </Text>
            )}
          </View>
        )}
      </View>
    );
  };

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
      {items.length === 0 && !isPublishing ? (
        <View style={styles.emptyBody}>
          <EmptyState
            icon="layers-outline"
            title={t('bulkListing.emptyTitle')}
            subtitle={t('bulkListing.emptySubtitle')}
            ctaLabel={t('bulkListing.emptyCta')}
            onCtaPress={openAddSheet}
          />
        </View>
      ) : (
        <FlashList
          data={items}
          keyExtractor={(item) => item.tempId}
          renderItem={renderItem}
          ListHeaderComponent={renderHeader}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + Space.xl }]}
          ItemSeparatorComponent={() => <View style={styles.hairline} />}
          showsVerticalScrollIndicator={false}
          // Performance: bulk batches can grow large; FlashList v2 handles
          // recycling automatically.
        />
      )}

      {/* Publishing progress overlay */}
      {isPublishing && (
        <View style={styles.progressOverlay} pointerEvents="none">
          <View style={[styles.progressCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <ActivityIndicator size="small" color={colors.brand} />
            <Text style={[styles.progressText, { color: colors.textPrimary }]}>
              {t('bulkListing.publishing', { done: publishProgress.done, total: publishProgress.total })}
            </Text>
          </View>
        </View>
      )}

      {/* Add / edit sheet */}
      <BottomSheet visible={sheetVisible} onDismiss={() => setSheetVisible(false)} snapPoint={0.82}>
        <DraftForm
          form={form}
          setForm={setForm}
          colors={colors}
          styles={styles}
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

// ---------------------------------------------------------------------------
// Row
// ---------------------------------------------------------------------------

interface RowProps {
  item: BulkListingItem;
  index: number;
  expanded: boolean;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onToggleExpand: () => void;
  onTitleChange: (text: string) => void;
  onPriceChange: (text: string) => void;
  onEdit: () => void;
  onDelete: () => void;
}

const BulkRow = React.memo(function BulkRow({
  item,
  index,
  expanded,
  colors,
  styles,
  onToggleExpand,
  onTitleChange,
  onPriceChange,
  onEdit,
  onDelete }: RowProps) {
  const statusLabel = statusLabelFor(item.status);
  const statusColor = colors[STATUS_COLOR[item.status]];
  const reducedMotion = useReducedMotion();
  const rotate = useSharedValue(expanded ? 1 : 0);

  React.useEffect(() => {
    rotate.value = withTiming(expanded ? 1 : 0, { duration: reducedMotion ? 0 : Motion.duration.normal });
  }, [expanded, rotate, reducedMotion]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${rotate.value * 180}deg` }] }));

  return (
    <View style={styles.rowWrap}>
      <AnimatedPressable
        style={styles.row}
        onPress={onToggleExpand}
        accessibilityRole="button"
        accessibilityLabel={`${t('bulkListing.rowA11y', { title: item.title || t('bulkListing.untitled'), status: statusLabel })} ${t('bulkListing.tapToExpand')}`}
      >
        {/* Thumbnail */}
        {item.images[0] ? (
          <CachedImage uri={item.images[0]} style={styles.thumb} containerStyle={styles.thumbWrap} contentFit="cover" />
        ) : (
          <View style={[styles.thumbWrap, styles.thumbFallback]}>
            <AppIcon concept="image" size={IconSize.compact} color="textMuted" accessible={false} />
          </View>
        )}

        {/* Inline-editable title + price */}
        <View style={styles.rowBody}>
          <View style={styles.rowTitleRow}>
            <TextInput
              style={[styles.rowTitleInput, { color: colors.textPrimary }]}
              value={item.title}
              placeholder={t('bulkListing.untitled')}
              placeholderTextColor={colors.textMuted}
              onChangeText={onTitleChange}
              numberOfLines={1}
              accessibilityLabel={t('bulkListing.a11y.editTitle')}
            />
          </View>
          {/* Shared money entry — `item.price` publishes as `priceGbp`
              verbatim, so the field is GBP-denominated (currency glyph
              inside the field, DEP-048). */}
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={item.price > 0 ? String(item.price) : ''}
            placeholder="0.00"
            onChangeText={onPriceChange}
            accessibilityLabel={t('bulkListing.a11y.editPrice')}
          />
          <View style={styles.rowStatusRow}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
            {item.images.length > 0 && (
              <Text style={[styles.metaText, { color: colors.textMuted }]}>
                {t('bulkListing.photoCount', { count: item.images.length, plural: item.images.length === 1 ? '' : 's' })}
              </Text>
            )}
          </View>
        </View>

        <Reanimated.View style={chevronStyle}>
          <AppIcon name="chevron-down" size={IconSize.compact} color="textMuted" accessible={false} />
        </Reanimated.View>
      </AnimatedPressable>

      {/* Expanded detail */}
      {expanded && (
        <View style={styles.expandedBody}>
          {item.errors && item.errors.length > 0 && (
            <View style={styles.errorList}>
              {item.errors.map((err, i) => (
                <Text key={i} style={[styles.errorText, { color: colors.dangerText }]}>
                  • {err}
                </Text>
              ))}
            </View>
          )}
          <View style={styles.expandedMetaRow}>
            {item.category ? (
              <Text style={[styles.expandedMetaText, { color: colors.textSecondary }]}>
                {item.subcategory ? `${item.category} · ${item.subcategory}` : item.category}
              </Text>
            ) : (
              <Text style={[styles.expandedMetaText, { color: colors.textMuted }]}>{t('bulkListing.noCategory')}</Text>
            )}
            {item.condition ? (
              <Text style={[styles.expandedMetaText, { color: colors.textSecondary }]}>
                {item.condition}
              </Text>
            ) : (
              <Text style={[styles.expandedMetaText, { color: colors.textMuted }]}>{t('bulkListing.noCondition')}</Text>
            )}
          </View>
          {item.description ? (
            <Text style={[styles.expandedDesc, { color: colors.textSecondary }]} numberOfLines={3}>
              {item.description}
            </Text>
          ) : null}
          <View style={styles.expandedActions}>
            <AppButton title={t('bulkListing.edit')} variant="secondary" size="sm" onPress={onEdit} hapticFeedback="light" />
            <AppButton
              title={t('bulkListing.delete')}
              variant="ghost"
              size="sm"
              onPress={onDelete}
              titleStyle={{ color: colors.dangerText }}
              hapticFeedback="medium"
              accessibilityLabel={t('bulkListing.a11y.deleteDraft')}
            />
          </View>
        </View>
      )}
    </View>
  );
});

// ---------------------------------------------------------------------------
// Draft form (inside BottomSheet)
// ---------------------------------------------------------------------------

interface DraftFormProps {
  form: BulkListingItem;
  setForm: React.Dispatch<React.SetStateAction<BulkListingItem>>;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onPickPhotos: () => void;
  /** Server media spec's maxCount — the photo cap, never hardcoded. */
  maxPhotos: number;
  onRemovePhoto: (index: number) => void;
  onOpenPicker: (mode: 'Category' | 'Subcategory' | 'Condition' | 'Brand' | 'Size') => void;
  /** Children of the picked root category — the "Type" row only renders
   *  when the category actually has children (same as the sell form). */
  subcategoryOptions: string[];
  /** Taxonomy category nodes — the live error preview evaluates the same
   *  policy-aware completeness as saveForm/publishAll, not the default
   *  policy (a shoes draft missing size must flag in-sheet too). */
  categories: TaxonomyNode[];
  onSave: () => void;
  onCancel: () => void;
  isEditing: boolean;
}

function DraftForm({
  form,
  setForm,
  colors,
  styles,
  onPickPhotos,
  maxPhotos,
  onRemovePhoto,
  onOpenPicker,
  subcategoryOptions,
  categories,
  onSave,
  onCancel,
  isEditing }: DraftFormProps) {
  const validation = validateBulkListing(form, { categories });

  return (
    <View style={styles.formWrap}>
      <Text style={[styles.formTitle, { color: colors.textPrimary }]}>
        {isEditing ? t('bulkListing.editDraft') : t('bulkListing.newDraft')}
      </Text>

      {/* Photos */}
      <View style={styles.photoSection}>
        <View style={styles.photoRow}>
          {form.images.map((uri, i) => (
            <View key={`${uri}-${i}`} style={[styles.photoTile, { borderColor: colors.border }]}>
              <CachedImage uri={uri} style={styles.photoImg} containerStyle={styles.photoImgWrap} contentFit="cover" />
              <AnimatedPressable
                style={[styles.photoRemove, { backgroundColor: colors.danger }]}
                hitSlop={HitSlop.around(Space.md + 2)}
                onPress={() => onRemovePhoto(i)}
                accessibilityRole="button"
                accessibilityLabel={t('bulkListing.a11y.removePhoto')}
              >
                <AppIcon name="close" size={IconSize.micro} color="textInverse" accessible={false} />
              </AnimatedPressable>
            </View>
          ))}
          {form.images.length < maxPhotos && (
            <AnimatedPressable
              style={[styles.photoAdd, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
              onPress={onPickPhotos}
              accessibilityRole="button"
              accessibilityLabel={t('bulkListing.a11y.addPhotos')}
            >
              <AppIcon concept="camera" size={IconSize.md} color="brand" accessible={false} />
              <Text style={[styles.photoAddText, { color: colors.brand }]}>{t('bulkListing.add')}</Text>
            </AnimatedPressable>
          )}
        </View>
      </View>

      <AppInput
        label={t('bulkListing.field.title')}
        value={form.title}
        onChangeText={(text) => setForm((prev) => ({ ...prev, title: text }))}
        placeholder={t('bulkListing.field.titlePlaceholder')}
        containerStyle={styles.field}
      />

      <AppInput
        label={t('bulkListing.field.description')}
        value={form.description}
        onChangeText={(text) => setForm((prev) => ({ ...prev, description: text }))}
        placeholder={t('bulkListing.field.descPlaceholder')}
        multiline
        containerStyle={styles.field}
        inputStyle={{ minHeight: Space.xxl + Space.xxl }}
      />

      <View style={styles.fieldRow}>
        {/* `form.price` publishes as `priceGbp` verbatim — GBP entry. */}
        <View style={[styles.field, { flex: 1 }]}>
          <Text style={[styles.pickerLabel, { color: colors.textSecondary }]}>
            {t('bulkListing.field.price', { code: 'GBP' })}
          </Text>
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={form.price > 0 ? String(form.price) : ''}
            onChangeText={(text) => {
              // Strict single parse — a multi-dot entry is NaN, never
              // silently truncated into a price the seller didn't type.
              const numeric = Number(text.replace(/[^0-9.]/g, ''));
              setForm((prev) => ({ ...prev, price: Number.isFinite(numeric) ? numeric : 0 }));
            }}
            placeholder="0.00"
            accessibilityLabel={t('bulkListing.a11y.editPrice')}
          />
        </View>
        {/* Brand — the taxonomy picker grammar (wave 81), not free text:
            the vocabulary's canonical spellings, with the picker's
            free-text escape row keeping off-taxonomy brands enterable. */}
        <AnimatedPressable
          style={[styles.pickerField, { borderColor: colors.border, backgroundColor: colors.input }]}
          onPress={() => onOpenPicker('Brand')}
          accessibilityRole="button"
          accessibilityLabel={t('bulkListing.a11y.selectBrand')}
        >
          <Text style={[styles.pickerLabel, { color: colors.textSecondary }]}>{t('bulkListing.field.brand')}</Text>
          <View style={styles.pickerValueRow}>
            <Text style={[styles.pickerValue, { color: form.brand ? colors.textPrimary : colors.textMuted }]}>
              {form.brand || t('bulkListing.select')}
            </Text>
            <AppIcon name="chevron-down" size={IconSize.sm} color="textMuted" accessible={false} />
          </View>
        </AnimatedPressable>
      </View>

      <View style={styles.fieldRow}>
        <AnimatedPressable
          style={[styles.pickerField, { borderColor: colors.border, backgroundColor: colors.input }]}
          onPress={() => onOpenPicker('Category')}
          accessibilityRole="button"
          accessibilityLabel={t('bulkListing.a11y.selectCategory')}
        >
          <Text style={[styles.pickerLabel, { color: colors.textSecondary }]}>{t('bulkListing.field.category')}</Text>
          <View style={styles.pickerValueRow}>
            <Text style={[styles.pickerValue, { color: form.category ? colors.textPrimary : colors.textMuted }]}>
              {form.category || t('bulkListing.select')}
            </Text>
            <AppIcon name="chevron-down" size={IconSize.sm} color="textMuted" accessible={false} />
          </View>
        </AnimatedPressable>
        <AnimatedPressable
          style={[styles.pickerField, { borderColor: colors.border, backgroundColor: colors.input }]}
          onPress={() => onOpenPicker('Condition')}
          accessibilityRole="button"
          accessibilityLabel={t('bulkListing.a11y.selectCondition')}
        >
          <Text style={[styles.pickerLabel, { color: colors.textSecondary }]}>{t('bulkListing.field.condition')}</Text>
          <View style={styles.pickerValueRow}>
            <Text style={[styles.pickerValue, { color: form.condition ? colors.textPrimary : colors.textMuted }]}>
              {form.condition || t('bulkListing.select')}
            </Text>
            <AppIcon name="chevron-down" size={IconSize.sm} color="textMuted" accessible={false} />
          </View>
        </AnimatedPressable>
      </View>

      {/* Type — second-level taxonomy, only when the picked category has
          children (same reveal rule as the sell form). The value also
          feeds the category-policy check, so a size-bound type like Shoes
          can't publish without a size. */}
      {subcategoryOptions.length > 0 && (
        <AnimatedPressable
          style={[styles.pickerField, styles.field, { flex: 0, borderColor: colors.border, backgroundColor: colors.input }]}
          onPress={() => onOpenPicker('Subcategory')}
          accessibilityRole="button"
          accessibilityLabel={t('bulkListing.a11y.selectSubcategory')}
        >
          <Text style={[styles.pickerLabel, { color: colors.textSecondary }]}>{t('bulkListing.field.subcategory')}</Text>
          <View style={styles.pickerValueRow}>
            <Text style={[styles.pickerValue, { color: form.subcategory ? colors.textPrimary : colors.textMuted }]}>
              {form.subcategory || t('bulkListing.select')}
            </Text>
            <AppIcon name="chevron-down" size={IconSize.sm} color="textMuted" accessible={false} />
          </View>
        </AnimatedPressable>
      )}

      {/* Size — the same routed picker grammar as the composer: the picked
          category's size family, with the free-text escape row for sizes the
          vocabulary does not carry. */}
      <AnimatedPressable
        style={[styles.pickerField, styles.field, { flex: 0, borderColor: colors.border, backgroundColor: colors.input }]}
        onPress={() => onOpenPicker('Size')}
        accessibilityRole="button"
        accessibilityLabel={t('bulkListing.a11y.selectSize')}
      >
        <Text style={[styles.pickerLabel, { color: colors.textSecondary }]}>{t('bulkListing.field.size')}</Text>
        <View style={styles.pickerValueRow}>
          <Text style={[styles.pickerValue, { color: form.size ? colors.textPrimary : colors.textMuted }]}>
            {form.size || t('bulkListing.select')}
          </Text>
          <AppIcon name="chevron-down" size={IconSize.sm} color="textMuted" accessible={false} />
        </View>
      </AnimatedPressable>

      {!validation.valid && (form.title || form.price > 0 || form.images.length > 0) && (
        <View style={styles.formErrorList}>
          {validation.errors.map((err, i) => (
            <Text key={i} style={[styles.formErrorText, { color: colors.dangerText }]}>
              • {err}
            </Text>
          ))}
        </View>
      )}

      <View style={styles.formActions}>
        <AppButton title={t('bulkListing.cancel')} variant="ghost" size="md" onPress={onCancel} style={{ flex: 1 }} />
        <AppButton
          title={isEditing ? t('bulkListing.saveChanges') : t('bulkListing.addToBatch')}
          variant="primary"
          size="md"
          onPress={onSave}
          style={{ flex: 1 }}
          hapticFeedback="light"
        />
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    addBtn: {
      width: Control.hit,
      height: Control.hit,
      alignItems: 'center',
      justifyContent: 'center' },
    emptyBody: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: Space.md },
    list: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm },
    hairline: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.border,
      marginHorizontal: 0 },
    bulkBarWrap: {
      marginBottom: Space.sm },
    bulkBar: {
      flexDirection: 'row',
      gap: Space.xs },
    bulkAction: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xsSm,
      paddingVertical: Space.sm,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      minHeight: Control.row },
    bulkActionText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    statusSummaryRow: {
      flexDirection: 'row',
      gap: Space.md,
      marginTop: Space.xs,
      paddingHorizontal: Space.xs },
    statusSummaryText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    rowWrap: {
      backgroundColor: colors.background },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.smPlus },
    thumbWrap: {
      width: Space.xxl + Space.xs,
      height: Space.xxl + Space.xs,
      borderRadius: Radius.md,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt },
    thumb: {
      width: Space.xxl + Space.xs,
      height: Space.xxl + Space.xs },
    thumbFallback: {
      alignItems: 'center',
      justifyContent: 'center' },
    rowBody: {
      flex: 1,
      gap: Space.xs },
    rowTitleRow: {
      flexDirection: 'row',
      alignItems: 'center' },
    rowTitleInput: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      padding: 0 },
    rowStatusRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm },
    statusDot: {
      width: Space.xxsXs,
      height: Space.xxsXs,
      borderRadius: Radius.sm },
    statusText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    metaText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    expandedBody: {
      paddingTop: Space.xs,
      paddingBottom: Space.sm,
      paddingLeft: (Space.xxl + Space.xs) + Space.md,
      gap: Space.xs },
    errorList: {
      gap: Space.xxs },
    errorText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    expandedMetaRow: {
      flexDirection: 'row',
      gap: Space.md },
    expandedMetaText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    expandedDesc: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    expandedActions: {
      flexDirection: 'row',
      gap: Space.sm,
      marginTop: Space.xs },
    progressOverlay: {
      ...StyleSheet.absoluteFill,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.overlay },
    progressCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smPlus,
      borderRadius: Radius.lg,
      borderWidth: Stroke.standard },
    progressText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily },
    // Form
    formWrap: {
      gap: Space.sm,
      paddingBottom: Space.lg },
    formTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily },
    photoSection: {
      marginBottom: Space.xs },
    photoRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.xs },
    photoTile: {
      width: Space.xxl + Space.xxl,
      height: Space.xxl + Space.xxl,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      overflow: 'hidden' },
    photoImgWrap: {
      width: Space.xxl + Space.xxl,
      height: Space.xxl + Space.xxl },
    photoImg: {
      width: Space.xxl + Space.xxl,
      height: Space.xxl + Space.xxl },
    photoRemove: {
      position: 'absolute',
      top: Space.xs,
      right: Space.xs,
      width: Space.md + 2,
      height: Space.md + 2,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center' },
    photoAdd: {
      width: Space.xxl + Space.xxl,
      height: Space.xxl + Space.xxl,
      borderRadius: Radius.md,
      borderWidth: Stroke.standard,
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs },
    photoAddText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    field: {
      marginBottom: 0 },
    fieldRow: {
      flexDirection: 'row',
      gap: Space.sm },
    pickerField: {
      flex: 1,
      borderWidth: Stroke.standard,
      borderRadius: Radius.xl,
      paddingHorizontal: Space.smPlus,
      paddingVertical: Space.sm,
      gap: Space.xxs,
      minHeight: Control.row + Space.sm,
      justifyContent: 'center' },
    pickerLabel: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    pickerValueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between' },
    pickerValue: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    formErrorList: {
      gap: Space.xxs,
      paddingHorizontal: Space.xs },
    formErrorText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily },
    formActions: {
      flexDirection: 'row',
      gap: Space.sm,
      marginTop: Space.sm } });
}
