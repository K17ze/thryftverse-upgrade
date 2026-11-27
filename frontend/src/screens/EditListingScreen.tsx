import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { BackHandler, Keyboard, View, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, usePreventRemove, useRoute, type NavigationAction, type RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useConnectivity } from '../hooks/useConnectivity';
import { useToast } from '../context/ToastContext';
import { Space, DockConstants } from '../theme/designTokens';
import { haptics } from '../utils/haptics';
import { sanitizeDecimalInput } from '../utils/currencyAuthoringFlows';
import { useTaxonomy } from '../context/TaxonomyContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { CONDITION_DESCRIPTION_I18N_KEYS } from '../contracts/taxonomy';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { ListingMediaStudio } from '../components/listing/ListingMediaStudio';
import { ListingCameraSheet } from '../components/listing/ListingCameraSheet';
import { EditListingFooter, type EditListingSaveState } from '../components/listing/EditListingFooter';
import { EditListingLoadingState, EditListingErrorState } from '../components/listing/EditListingStates';
import { EditListingStatusStrip } from '../components/listing/EditListingStatusStrip';
import { EditListingDetailsSection } from '../components/listing/EditListingDetailsSection';
import { EditListingSustainabilitySection } from '../components/listing/EditListingSustainabilitySection';
import { EditListingPricingSection } from '../components/listing/EditListingPricingSection';
import { EditListingDescriptionSection } from '../components/listing/EditListingDescriptionSection';
import { EditListingShippingSection } from '../components/listing/EditListingShippingSection';
import { EditListingInlineError, EditListingCompletenessRow } from '../components/listing/EditListingFeedbackRows';
import { editListingStyles as styles, useEditListingThemedStyles } from '../components/listing/editListingStyles';
import type {
  EditListingPickerMode,
  EditListingSectionFocus,
} from '../components/listing/editListingViewModels';
import type { ListingApiItem } from '../services/listingsApi';
import {
  useEditListingForm,
  useEditListingMedia,
  useEditListingData,
  useEditListingDerived,
  useEditListingSave,
} from '../hooks/listing';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from '../platform/keyboard/KeyboardProvider';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';

type RouteT = RouteProp<RootStackParamList, 'EditListing'>;
type NavT = NativeStackNavigationProp<RootStackParamList>;

interface EditListingRouteParams {
  itemId: string;
  focus?: EditListingSectionFocus;
}

/**
 * Edit-listing orchestrator — owns hook composition, deep-link focus
 * scrolling, preview/discard navigation and the sheet surfaces. All domain
 * logic lives in `hooks/listing/` (form, media, data, derived, save) and
 * all rendering in `components/listing/` sections.
 */
export default function EditListingScreen() {
  const { t } = useAppTranslation('listing');
  const insets = useSafeAreaInsets();
  const themed = useEditListingThemedStyles();
  const { isOffline } = useConnectivity();
  const { show: showToast } = useToast();
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { itemId, focus } = route.params as EditListingRouteParams;

  /* ── taxonomy options for the picker sheet ── */
  const { categories, conditions, sizes, brands } = useTaxonomy();
  const categoryOptions = useMemo(
    () => categories.filter((n) => n.parentId === null).map((n) => n.name),
    [categories],
  );

  /* ── domain hooks ── */
  const form = useEditListingForm();
  const media = useEditListingMedia(itemId, form.setErrorMsg);
  // Read the taxonomy through a ref so the hydrate callback (and the fetch
  // effect that depends on it) stays stable when the async taxonomy arrives
  // — otherwise a late taxonomy load would re-trigger the listing fetch
  // and clobber in-progress edits.
  const categoryOptionsRef = useRef(categoryOptions);
  categoryOptionsRef.current = categoryOptions;
  const hydrate = useCallback((l: ListingApiItem) => {
    form.hydrate(l, categoryOptionsRef.current);
    media.hydrate(l);
  }, [form.hydrate, media.hydrate]);
  const { listing, isLoading, loadError, retry } = useEditListingData({ itemId, onHydrate: hydrate });
  const derived = useEditListingDerived({
    itemId,
    listing,
    values: form.values,
    mediaItems: media.mediaItems,
    removedRemoteIds: media.removedRemoteIds,
    remoteMediaOrder: media.remoteMediaOrder,
    initialRemoteOrder: media.initialRemoteOrder,
    categoryNames: categoryOptions,
    categoryNodes: categories,
  });
  const { isSaving, saveStage, handleSave, pendingRevision, canRetryRevision, checkFailed, checkSave, retrySameSave } = useEditListingSave({
    itemId,
    isOwner: derived.isOwner,
    expectedUpdatedAt: listing?.updatedAt ?? null,
    values: form.values,
    mediaItems: media.mediaItems,
    removedRemoteIds: media.removedRemoteIds,
    initialRemoteOrder: media.initialRemoteOrder,
    uploadQueueRef: media.uploadQueueRef,
    setMediaItems: media.setMediaItems,
    setErrorMsg: form.setErrorMsg,
    validate: derived.validate,
  });

  const { isOwner, hasChanges, completeness, completenessLabel, recommendedLabel,
    hasDiscount, discountPercent, soldComps, hasValidPrice, priceVsMarket,
    listingStatusLabel, isEditingRestricted } = derived;

  const conditionOptions = useMemo(() => conditions.map((n) => n.name), [conditions]);
  // Second-level taxonomy — children of the form's picked root category
  // (same derivation as the sell form's "Type" row). Empty until a root
  // with children is picked; the value resets when the root changes.
  const subcategoryOptions = useMemo(() => {
    const root = categories.find((n) => n.parentId === null && n.name === form.category);
    return root ? categories.filter((n) => n.parentId === root.id).map((n) => n.name) : [];
  }, [categories, form.category]);
  // Guided condition copy (eBay listing_form_condition_definitions): each
  // grade carries its definition inside the picker so it teaches the scale.
  const conditionDescriptions = useMemo(() => {
    const map: Record<string, string> = {};
    for (const name of conditionOptions) {
      const key = CONDITION_DESCRIPTION_I18N_KEYS[name];
      if (key) map[name] = t(key);
    }
    return map;
  }, [conditionOptions, t]);
  const sizeOptions = useMemo(() => sizes.map((n) => n.name), [sizes]);
  const brandOptions = useMemo(() => brands.map((n) => n.name), [brands]);

  /* ── focus scroll (ManageListing deep-links: price / shipping / format) ── */
  const scrollRef = useRef<KeyboardAwareScrollViewRef | null>(null);
  const sectionYRef = useRef<Partial<Record<EditListingSectionFocus, number>>>({});
  const trackSectionY = useCallback((key: EditListingSectionFocus) => (e: { nativeEvent: { layout: { y: number } } }) => {
    sectionYRef.current[key] = e.nativeEvent.layout.y;
  }, []);
  useEffect(() => {
    if (!focus || isLoading || loadError) return;
    // Wait one frame so the restored form content has laid out.
    const timer = setTimeout(() => {
      const y = sectionYRef.current[focus];
      if (y != null) {
        scrollRef.current?.scrollTo({ y: Math.max(0, y - Space.lg), animated: true });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [focus, isLoading, loadError]);

  /* ── discard confirmation ── */
  const [discardAction, setDiscardAction] = useState<NavigationAction | null>(null);
  const saveCompleted = saveStage === 'completed';
  const saveUnconfirmed = pendingRevision && !saveCompleted;
  const editLocked = isSaving || saveUnconfirmed || saveCompleted;
  usePreventRemove(isOwner && !saveCompleted && (hasChanges || isSaving || saveUnconfirmed), ({ data }) => {
    if (isSaving) {
      showToast(t('listing:edit.savingButton'), 'info');
      return;
    }
    setDiscardAction((current) => current ?? data.action);
  });
  useFocusEffect(useCallback(() => {
    if (!discardAction) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setDiscardAction(null);
      return true;
    });
    return () => subscription.remove();
  }, [discardAction]));

  useEffect(() => {
    if (editLocked) Keyboard.dismiss();
  }, [editLocked]);

  // The route guard needs the committed save state before the screen can close.
  useEffect(() => {
    if (saveCompleted && !isSaving) navigation.goBack();
  }, [isSaving, navigation, saveCompleted]);

  /* ── preview handler ── */
  const handlePreview = useCallback(() => {
    haptics.press();
    const v = form.values;
    const photos = media.mediaItems.map((m) => m.publicUrl || m.uri);
    navigation.navigate('ListingPreview', {
      preview: {
        title: v.title.trim(),
        price: Number(sanitizeDecimalInput(v.price)) || undefined,
        originalPrice: v.originalPrice ? Number(sanitizeDecimalInput(v.originalPrice)) : undefined,
        brand: v.brand || undefined,
        condition: v.condition || undefined,
        category: v.category || undefined,
        subcategory: v.subcategory || undefined,
        size: v.size || undefined,
        description: v.description.trim() || undefined,
        photos,
        shippingMethod: v.shippingMethod || undefined,
        shippingPayer: v.shippingPayer || undefined,
        sustainabilityTags: v.sustainabilityTags.length > 0 ? [...v.sustainabilityTags] : undefined,
        acceptsOffers: v.acceptsOffers,
        minOfferPct: v.minOfferPct.trim() !== '' ? Number(v.minOfferPct) : undefined },
      origin: 'edit' });
  }, [form.values, media.mediaItems, navigation]);

  /* ── picker helpers ── */
  const { pickerMode, setPickerMode } = form;
  const getPickerOptions = useCallback(() => {
    switch (pickerMode) {
      case 'Category': return categoryOptions;
      case 'Subcategory': return subcategoryOptions;
      case 'Brand': return brandOptions;
      case 'Size': return sizeOptions;
      case 'Condition': return conditionOptions;
      default: return [];
    }
  }, [pickerMode, categoryOptions, subcategoryOptions, brandOptions, sizeOptions, conditionOptions]);

  const getPickerSelected = useCallback(() => {
    switch (pickerMode) {
      case 'Category': return form.category;
      case 'Subcategory': return form.subcategory;
      case 'Brand': return form.brand;
      case 'Size': return form.size;
      case 'Condition': return form.condition;
      default: return undefined;
    }
  }, [pickerMode, form.category, form.subcategory, form.brand, form.size, form.condition]);

  const handlePickerSelect = useCallback((val: string) => {
    if (pickerMode === 'Category') {
      // A new root invalidates the picked type — 'Shoes' under Women is a
      // different taxonomy node than under Men (same rule as the sell form).
      form.setCategory(val);
      form.setSubcategory('');
    }
    if (pickerMode === 'Subcategory') form.setSubcategory(val);
    if (pickerMode === 'Brand') form.setBrand(val);
    if (pickerMode === 'Size') form.setSize(val);
    if (pickerMode === 'Condition') form.setCondition(val);
    setPickerMode(null);
    haptics.selection();
  }, [pickerMode, form.setCategory, form.setSubcategory, form.setBrand, form.setSize, form.setCondition, setPickerMode]);

  const saveDisabled = !hasChanges || editLocked;
  // Coarse footer affordance — clean forms rest on "Saved", unsaved edits
  // made offline read as amber "Offline changes" instead of a dead Save.
  const saveState: EditListingSaveState = isSaving
    ? 'saving'
    : isOffline && hasChanges
      ? 'offline'
      : hasChanges
        ? 'dirty'
        : 'saved';
  let recoveryMessage = t('listing:edit.revisionPending');
  if (isOffline) recoveryMessage = t('listing:edit.revisionOffline');
  else if (canRetryRevision) recoveryMessage = t('listing:edit.revisionMissing');
  else if (checkFailed) recoveryMessage = t('listing:edit.revisionCheckFailed');
  const recoveryFooter = saveUnconfirmed ? (
    <EditListingFooter
      isSaving={isSaving}
      saveDisabled={isSaving || isOffline}
      saveStage={saveStage}
      errorMsg={recoveryMessage}
      onPreview={handlePreview}
      onViewListing={() => navigation.navigate('ItemDetail', { itemId })}
      onCheckSave={checkSave}
      onRetrySave={canRetryRevision ? retrySameSave : undefined}
      onSave={handleSave}
      bottomInset={insets.bottom}
    />
  ) : null;

  /* ── loading state ── */
  if (isLoading) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('listing:create.editTitle')} variant="modal" onClose={() => navigation.goBack()} />}>
        <EditListingLoadingState />
      </FlagshipScreen>
    );
  }

  if (loadError) {
    return (
      <FlagshipScreen header={<FlagshipHeader title={t('listing:create.editTitle')} variant="modal" onClose={() => navigation.goBack()} />}>
        <EditListingErrorState onRetry={retry} />
        {recoveryFooter}
      </FlagshipScreen>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('listing:create.editTitle')}
          variant="modal"
          onClose={() => navigation.goBack()}
          rightAction={
            <Text style={[styles.navStatusText, themed.navStatusText, hasChanges && styles.navStatusUnsaved, hasChanges && themed.navStatusUnsaved]}>
              {isSaving
                ? t('listing:edit.savingButton')
                : saveUnconfirmed
                ? t('listing:edit.saveUnconfirmed')
                : hasChanges ? t('listing:edit.unsaved') : t('listing:create.saved')}
            </Text>
          }
        />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
        <KeyboardAwareScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* ── 2. LISTING MEDIA STUDIO ── */}
          {isOwner && !editLocked ? (
            <ListingMediaStudio
              items={media.mediaItems}
              queueItems={media.queueState.items}
              maxCount={media.mediaSpec.maxCount}
              onPickFromLibrary={media.handlePickFromLibrary}
              onPickFromCamera={media.handlePickFromCamera}
              onReorder={media.handleReorder}
              onRemoveItem={media.handleRemoveItem}
              onRetryItem={media.handleRetryItem}
              onTransformItem={media.handleTransformItem}
              canRemoveItem={media.canRemoveItem}
              reorderEnabled={true}
              lockedNote={t('listing:edit.lockedPhotos')}
              removeLabel={t('listing:edit.remove')}
              isOffline={isOffline}
            />
          ) : (
            /* Read-only studio — a non-owner has no footer to persist with,
               so no pick/reorder/remove/retry handlers are wired at all. */
            <ListingMediaStudio
              items={media.mediaItems}
              queueItems={media.queueState.items}
              maxCount={media.mediaSpec.maxCount}
              reorderEnabled={false}
              canRemoveItem={() => false}
              lockedNote={isOwner ? undefined : t('listing:edit.noPermission')}
              isOffline={isOffline}
            />
          )}

          {/* ── 3. LISTING STATUS/CONTEXT ── */}
          <EditListingStatusStrip
            statusLabel={listingStatusLabel}
            statusActive={listing?.status === 'active'}
            isEditingRestricted={isEditingRestricted}
          />

          {/* ── 4. DETAILS ── */}
          <EditListingDetailsSection
            title={form.title}
            onChangeTitle={form.setTitle}
            category={form.category}
            subcategory={form.subcategory}
            subcategoryDisabled={subcategoryOptions.length === 0}
            brand={form.brand}
            size={form.size}
            condition={form.condition}
            brandlessValid={completeness.policy.brandlessValid}
            sizelessValid={completeness.policy.sizelessValid}
            isEditingRestricted={isEditingRestricted || editLocked}
            onOpenPicker={setPickerMode}
            onFormatLayout={trackSectionY('format')}
          />

          {/* ── 4b. SUSTAINABILITY ── */}
          <EditListingSustainabilitySection
            tags={form.sustainabilityTags}
            onTagsChange={form.setSustainabilityTags}
            materialComposition={form.materialComposition}
            onMaterialCompositionChange={form.setMaterialComposition}
            weightKg={form.weightKg}
            onWeightKgChange={form.setWeightKg}
            isEditingRestricted={isEditingRestricted || editLocked}
          />

          {/* ── 5. PRICING ── */}
          <EditListingPricingSection
            price={form.price}
            onChangePrice={(v) => form.setPrice(sanitizeDecimalInput(v))}
            originalPrice={form.originalPrice}
            onChangeOriginalPrice={(v) => form.setOriginalPrice(sanitizeDecimalInput(v))}
            minOfferPct={form.minOfferPct}
            onChangeMinOfferPct={(v) => form.setMinOfferPct(v.replace(/[^0-9]/g, ''))}
            acceptsOffers={form.acceptsOffers}
            onChangeAcceptsOffers={form.setAcceptsOffers}
            hasValidPrice={hasValidPrice}
            hasDiscount={hasDiscount}
            discountPercent={discountPercent}
            soldComps={soldComps}
            priceVsMarket={priceVsMarket}
            isEditingRestricted={isEditingRestricted || editLocked}
            onSectionLayout={trackSectionY('price')}
          />

          {/* ── 6. DESCRIPTION ── */}
          <EditListingDescriptionSection
            description={form.description}
            onChangeDescription={form.setDescription}
            isEditingRestricted={isEditingRestricted || editLocked}
          />

          {/* ── 7. SHIPPING ── */}
          <EditListingShippingSection
            shippingMethod={form.shippingMethod}
            onToggleShippingMethod={() => form.setShippingMethod(form.shippingMethod === 'standard' ? 'express' : 'standard')}
            shippingPayer={form.shippingPayer}
            onToggleShippingPayer={() => form.setShippingPayer(form.shippingPayer === 'buyer' ? 'seller' : 'buyer')}
            isEditingRestricted={isEditingRestricted || editLocked}
            onSectionLayout={trackSectionY('shipping')}
          />

          {/* ── 8. SAVE/UPDATE FEEDBACK ── */}
          <EditListingInlineError errorMsg={form.errorMsg} saveStage={saveStage} />
          <EditListingCompletenessRow
            canActivate={completeness.canActivate}
            completenessLabel={completenessLabel}
            recommendedLabel={recommendedLabel}
            score={completeness.completenessScore}
          />

          <View style={{ height: DockConstants.singleActionHeight }} />
        </KeyboardAwareScrollView>

      {/* ── 9. STICKY PREVIEW/SAVE FOOTER ── */}
      {recoveryFooter ?? (isOwner && (
        <EditListingFooter
          isSaving={isSaving}
          saveDisabled={saveDisabled}
          saveStage={saveStage}
          saveState={saveState}
          errorMsg={form.errorMsg || null}
          onPreview={handlePreview}
          onSave={handleSave}
          bottomInset={insets.bottom}
        />
      ))}

      <BottomSheetPicker
        visible={pickerMode !== null && !editLocked}
        onClose={() => setPickerMode(null)}
        title={pickerMode === 'Condition' ? t('condition.pickerTitle') : pickerMode ?? t('listing:edit.select')}
        options={getPickerOptions()}
        selectedValue={getPickerSelected()}
        onSelect={handlePickerSelect}
        searchable={pickerMode === 'Brand'}
        optionDescriptions={pickerMode === 'Condition' ? conditionDescriptions : undefined}
      />

      <ConfirmationSheet
        visible={discardAction !== null}
        onDismiss={() => setDiscardAction(null)}
        title={saveUnconfirmed ? t('listing:edit.leaveUnconfirmedTitle') : t('listing:edit.discardTitle')}
        message={saveUnconfirmed
          ? t('listing:edit.leaveUnconfirmedMessage')
          : t('listing:edit.discardMessage')}
        confirmLabel={saveUnconfirmed ? t('listing:edit.leaveEditor') : t('listing:edit.discard')}
        cancelLabel={t('listing:edit.keepEditing')}
        onConfirm={() => {
          if (!discardAction) return;
          setDiscardAction(null);
          navigation.dispatch(discardAction);
        }}
        variant="danger"
      />

      {/* Flagship camera sheet — replaces system camera for listing photos.
          The capture cap comes from the media spec, not a hardcoded count. */}
      <ListingCameraSheet
        visible={media.cameraSheetVisible && !editLocked}
        onClose={() => media.setCameraSheetVisible(false)}
        onCapture={media.handleCameraCapture}
        maxPhotos={Math.max(0, media.mediaSpec.maxCount - media.mediaItems.length)}
      />
    </FlagshipScreen>
  );
}
