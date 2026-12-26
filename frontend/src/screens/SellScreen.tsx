import React, { useRef, useMemo, useState, useCallback, useEffect } from 'react';
import {
  View,
  Text,
  type LayoutChangeEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Reanimated, { FadeIn, FadeOut } from 'react-native-reanimated';
import * as ImagePicker from 'expo-image-picker';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, DockConstants } from '../theme/designTokens';
import { AppIcon } from '../components/common/AppIcon';
import { AppIconButton } from '../components/common/AppIconButton';
import { IconSize } from '../theme/iconTokens';
import { Motion } from '../theme/motionTokens';
import { useIsGuest } from '../store/useStore';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useA11yAudit } from '../hooks/useA11yAudit';
import { sanitizeDecimalInput } from '../utils/currencyAuthoringFlows';
import { haptics } from '../utils/haptics';
import { BottomSheetPicker } from '../components/BottomSheetPicker';
import { ListingCameraSheet } from '../components/listing/ListingCameraSheet';
import { ListingPublishFooter } from '../components/listing/ListingPublishFooter';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewRef } from '../platform/keyboard/KeyboardProvider';
import { getI18nLocale } from '../i18n/i18n';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { CONDITION_DESCRIPTION_I18N_KEYS } from '../contracts/taxonomy';
import { formatDateRange } from '../utils/dateFormat';
import { useSellScreenData, useSellScreenForm, useSellScreenActions } from '../hooks/sell';
import {
  resolveCategoryId,
  resolveSubcategoryId,
  resolveTaxonomyName,
} from '../hooks/sell/listingDraftModel';
import {
  convertPickerAsset,
  validateMediaAssets } from '../utils/mediaUploadAsset';
import { specValidationOptions } from '../services/listingMediaSpec';
import { useTaxonomy } from '../context/TaxonomyContext';
import type { TemplateFields } from '../services/listingTemplatesApi';
import type { PickerMode } from '../utils/sellScreenLogic';
import ShippingPickerSheet from '../components/sell/ShippingPickerSheet';
import { normaliseNativeTemplateFields } from '../components/sell/nativeTemplateFields';
import { SellMediaSection } from '../components/sell/SellMediaSection';
import { SellTemplatesSection } from '../components/sell/SellTemplatesSection';
import { SellQuickActionsRow } from '../components/sell/SellQuickActionsRow';
import { SellTitleSection } from '../components/sell/SellTitleSection';
import { SellAssistSection } from '../components/sell/SellAssistSection';
import { SellDescriptionSection } from '../components/sell/SellDescriptionSection';
import { SellDetailsSection } from '../components/sell/SellDetailsSection';
import { SellItemSpecificsSection } from '../components/sell/SellItemSpecificsSection';
import { SellProgressBanner } from '../components/sell/SellProgressBanner';
import { SellPricingSection } from '../components/sell/SellPricingSection';
import { SellShippingSection } from '../components/sell/SellShippingSection';
import { SellEnhanceSection } from '../components/sell/SellEnhanceSection';
import { SellCoOwnAuthSection, SELL_AUTH_PHOTO_MAX } from '../components/sell/SellCoOwnAuthSection';
import { SellPublishMetaSection } from '../components/sell/SellPublishMetaSection';
import {
  firstErrorSection,
  resolveMissingFieldScrollTarget,
  type SellSectionKey,
  type SellSheetPickerRequest,
} from '../components/sell/sellSectionTargets';
import { sellFormStyles as styles, useSellFormThemedStyles } from '../components/sell/sellFormStyles';
import { resolveCategoryAttributeSchema } from '../services/categoryAttributes';
import type { ListingAttributeValue } from '../services/categoryAttributes';

/**
 * SellScreen — the create-listing orchestrator. All domain logic lives in
 * the three hooks (data → form → actions) and all rendering in the
 * components/sell/ sections, mirroring EditListingScreen's grammar. Section
 * order keeps media first, then item identity and terms, with the publish
 * action fixed at the bottom. The screen
 * itself owns the nav chrome, the sheet surfaces (picker/shipping/camera),
 * the scroll-to-first-error wiring, and the two apply/pick callbacks that
 * reach across many setters.
 */
export default function SellScreen() {
  const a11yRef = useRef<View>(null);
  useA11yAudit(a11yRef, 'SellScreen');
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  // Guided-condition copy lives in the namespaced catalogue (the maintained
  // system), while the rest of this screen still reads the legacy flat table.
  const { t: tListing } = useAppTranslation('listing');
  const isGuest = useIsGuest();
  const reducedMotion = useReducedMotion();
  const themed = useSellFormThemedStyles();

  // ── Domain hooks (3-hook pattern: data → form → actions) ──
  const data = useSellScreenData({ isGuest });
  const form = useSellScreenForm({
    values: data.values,
    photos: data.photos,
    soldComps: data.soldComps,
    errors: data.errors,
    errorMsg: data.errorMsg,
    setErrors: data.setErrors,
    setErrorMsg: data.setErrorMsg,
  });
  const actions = useSellScreenActions({ data, form });
  const taxonomy = useTaxonomy();

  // ── Destructure for render ──
  const {
    navigation,
    values,
    setters,
    mediaDraftItems,
    queueState,
    errors,
    setErrors,
    errorMsg,
    setErrorMsg,
    pickerMode,
    setPickerMode,
    autofillSuggestion,
    autofillDismissed,
    setAutofillDismissed,
    draftSavedVisible,
    currency,
    currencySymbol,
    tagSuggestions,
    tagSuggestionsVisible,
    setTagSuggestionsVisible,
    setTagSuggestions,
    soldComps,
    hasDraftContent,
    aiListingAssistEnabled,
    pickerTaxonomy,
    sellerTrust,
    sellerMomentum,
  } = data;

  // Freshness window for the sold-comparables hint — '' when the comps
  // carry no usable date range (client-derived fallback, missing fields).
  const soldCompsWindow = formatDateRange(soldComps.dateFrom, soldComps.dateTo, getI18nLocale());

  // ── Guided condition picker ──
  // eBay's condition step pairs every grade with its definition
  // (listing_form_condition_picker → listing_form_condition_definitions).
  // The same option set gets a second line of definitional copy so the
  // picker teaches the scale instead of asking the seller to already know it.
  const conditionDescriptions = useMemo(() => {
    const map: Record<string, string> = {};
    for (const name of pickerTaxonomy.condition) {
      const key = CONDITION_DESCRIPTION_I18N_KEYS[name];
      if (key) map[name] = tListing(key);
    }
    return map;
  }, [pickerTaxonomy.condition, tListing]);

  const {
    title, desc, price, originalPrice, minOfferPct, acceptsOffers, tags, sustainabilityTags, materialComposition, weightKg, tagInput, category, subcategory, brand, size, condition,
    shippingMethod, shippingPayer, shippingCostText, shippingSheetOpen,
    dispatchDays, deliveryEstimate, localPickup, returnPolicy, listingMode,
    shareCountInput, sharePriceInput, offeringWindowHours, authPhotos,
    startingBid, reservePrice, auctionDurationHours,
    attributes, scheduledAt,
  } = values;

  const {
    setTitle, setDesc, setOriginalPrice, setMinOfferPct, setAcceptsOffers, setTagInput,
    setMaterialComposition, setWeightKg,
    setShippingMethod, setShippingPayer, setShippingCostText, setShippingSheetOpen,
    setDispatchDays, setDeliveryEstimate, setLocalPickup, setReturnPolicy,
    setSharePriceInput, setOfferingWindowHours,
    setAuthPhotos, setStartingBid, setReservePrice, setAuctionDurationHours,
    setAttributes, setScheduledAt,
  } = setters;

  const {
    completeness,
    publishReady,
    completenessLabel,
    recommendedLabel,
    hasValidPrice,
    numericPrice,
    hasValidStartingBid,
    numericStartingBid,
    parsedShareCount,
    parsedSharePrice,
    priceVsMarket,
    hasDiscount,
    discountPercent,
    enhanceError,
  } = form;

  const {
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
  } = actions;

  // ── "Enhance your listing" disclosure ──
  // Depop keeps the sell form to its required spine and puts the optional
  // extras behind one collapsed section (`enhance_your_listing`, expanded
  // via `isEnhanceListingExpanded` in ViewState). Ours holds tags,
  // sustainability attributes, original price and the offer floor — every
  // one optional. It opens pre-expanded only when a restored draft already
  // carries those values.
  const [enhanceOpen, setEnhanceOpen] = useState(
    () => tags.length > 0 || sustainabilityTags.length > 0 || originalPrice.trim() !== '' || minOfferPct.trim() !== ''
  );

  // ── Templates disclosure ──
  // A secondary feature below media — collapsed so the first viewport
  // stays media-led (the old top-of-form panel owned the fold).
  const [templatesOpen, setTemplatesOpen] = useState(false);

  // ── Section-owned sheet requests ──
  // A BottomSheetPicker is absolute-fill — rendered inside a section it
  // would be confined to that section's bounds, so sections (item
  // specifics, the schedule row) describe the picker they need and this
  // single root-mounted sheet fulfils it.
  const [sheetRequest, setSheetRequest] = useState<SellSheetPickerRequest | null>(null);
  const openSheetPicker = useCallback(
    (request: SellSheetPickerRequest) => setSheetRequest(request),
    [],
  );

  // ── Item specifics (GAP #1 — eBay Essential/Optional) ──
  // The registry resolves the schema for the picked category leaf → root
  // → empty; the section renders only when the schema declares rows.
  const attributeSchema = useMemo(
    () => resolveCategoryAttributeSchema(category, subcategory),
    [category, subcategory],
  );
  // The taxonomy vocabulary the registry's colour/material string constraints
  // point at (migration 419/413 rows). Resolved from the loaded taxonomy
  // once per render — the section's rows turn picker-backed only for keys
  // whose constraint declares a vocabulary AND whose options loaded; an
  // absent option list keeps the plain free-text input (degraded path).
  const specificsVocabularyOptions = useMemo(
    () => ({
      colour: taxonomy.colours.map((node) => node.name),
      material: taxonomy.materials.map((node) => node.name),
    }),
    [taxonomy.colours, taxonomy.materials],
  );
  const handleAttributeChange = useCallback(
    (key: string, value: ListingAttributeValue | undefined) => {
      setAttributes((prev) => {
        const next = { ...prev };
        if (value === undefined) {
          delete next[key];
        } else {
          next[key] = value;
        }
        return next;
      });
      if (errors.attributes) setErrors((p) => ({ ...p, attributes: '' }));
    },
    [setAttributes, errors.attributes, setErrors],
  );

  // ── Scroll-to-first-error ──
  // Depop's grammar: typed validation → targeted scroll, not a generic
  // toast. F1's pipeline writes the keyed `errors` record on a failed
  // publish; a new failing key scrolls that field's section into view
  // (and opens the enhance disclosure when the hidden floor errors).
  const scrollRef = useRef<KeyboardAwareScrollViewRef | null>(null);
  const sectionYRef = useRef<Partial<Record<SellSectionKey, number>>>({});
  const trackSectionY = useCallback(
    (key: SellSectionKey) => (e: LayoutChangeEvent) => {
      sectionYRef.current[key] = e.nativeEvent.layout.y;
    },
    [],
  );
  const failingKeysRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const failing = new Set(Object.keys(errors).filter((key) => Boolean(errors[key])));
    const hasNewFailure = [...failing].some((key) => !failingKeysRef.current.has(key));
    failingKeysRef.current = failing;
    if (!hasNewFailure) return;
    const target = firstErrorSection(errors);
    if (!target) return;
    if (target === 'enhance') setEnhanceOpen(true);
    const y = sectionYRef.current[target];
    if (y != null) {
      scrollRef.current?.scrollTo({ y: Math.max(0, y - Space.lg), animated: !reducedMotion });
    }
  }, [errors, reducedMotion]);

  const handleJumpToFirstMissing = useCallback(() => {
    const target = resolveMissingFieldScrollTarget(
      completeness.missingRequired,
      sectionYRef.current,
      Space.lg,
      reducedMotion,
    );
    if (target) scrollRef.current?.scrollTo(target);
  }, [completeness.missingRequired, reducedMotion]);

  // ── Template apply ──
  // Stored template fields carry display names (normaliseNativeTemplateFields
  // validates against node.name); the form's category/subcategory slots hold
  // taxonomy node ids (F1's contract), so category/type resolve back through
  // the vocabulary instead of writing a name into an id slot.
  const handleTemplateApply = useCallback((rawFields: TemplateFields) => {
    const fields = normaliseNativeTemplateFields(rawFields, [
      ...taxonomy.categories, ...taxonomy.conditions, ...taxonomy.sizes,
      ...taxonomy.brands, ...taxonomy.colours, ...taxonomy.materials,
    ]);
    if (fields.brand !== undefined) setters.setBrand(fields.brand);
    if (fields.category !== undefined) setters.setCategory(resolveCategoryId(fields.category, taxonomy.categories));
    if (fields.subcategory !== undefined) setters.setSubcategory(resolveSubcategoryId(fields.subcategory, taxonomy.categories));
    if (fields.condition !== undefined) setters.setCondition(fields.condition);
    if (fields.size !== undefined) setters.setSize(fields.size);
    if (fields.description !== undefined) setters.setDesc(fields.description);
    if (fields.tags !== undefined) setters.setTags([...fields.tags]);
    if (fields.sustainabilityTags !== undefined) setters.setSustainabilityTags([...fields.sustainabilityTags]);
    if (fields.price !== undefined) setters.setPrice(fields.price);
    if (fields.originalPrice !== undefined) setters.setOriginalPrice(fields.originalPrice);
    if (fields.shippingMethod !== undefined) setters.setShippingMethod(fields.shippingMethod as 'standard' | 'express');
    if (fields.shippingPayer !== undefined) setters.setShippingPayer(fields.shippingPayer as 'buyer' | 'seller');
  }, [taxonomy, setters]);

  // The template snapshot a save captures — display names, matching the
  // service's name-based normalisation on apply.
  const templateFields = useMemo<TemplateFields>(() => ({
    brand,
    category: resolveTaxonomyName(category, taxonomy.categories),
    subcategory: resolveTaxonomyName(subcategory, taxonomy.categories),
    condition,
    size,
    description: desc,
    tags,
    sustainabilityTags,
    price,
    originalPrice,
    shippingMethod: shippingMethod ?? '',
    shippingPayer: shippingPayer ?? '',
  }), [brand, category, subcategory, condition, size, desc, tags, sustainabilityTags, price, originalPrice, shippingMethod, shippingPayer, taxonomy.categories]);

  // ── Co-own auth-photo pick ──
  // Dedicated evidence pick: routes through the same shared helpers as the
  // listing-media path (convertPickerAsset → validateMediaAssets against the
  // server-driven spec) but appends to `authPhotos` — the old wiring called
  // the listing picker, so the button claimed "authentication photo" while
  // appending listing media (E3 co-own defect).
  const handlePickAuthPhoto = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg(tListing('create.errorGalleryAccess'));
        return;
      }
      const remaining = Math.max(1, SELL_AUTH_PHOTO_MAX - authPhotos.length);
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        allowsEditing: false,
        selectionLimit: remaining,
        quality: 0.9 });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const assets = result.assets.map(convertPickerAsset);
      const validation = validateMediaAssets(assets, [], {
        ...specValidationOptions(mediaSpec),
        maxTotalCount: remaining });
      if (validation.errors.length > 0) {
        const skipped = validation.errors.map((e) => e.message).join('. ');
        if (skipped) setErrorMsg(skipped);
      }
      const fresh = validation.assets
        .map((a) => a.uri)
        .filter((uri) => !authPhotos.includes(uri));
      if (fresh.length === 0) return;
      setAuthPhotos((prev) => [...prev, ...fresh].slice(0, SELL_AUTH_PHOTO_MAX));
      setErrors((p) => ({ ...p, authPhotos: '' }));
      haptics.success();
    } catch {
      setErrorMsg(tListing('create.errorPhotoLibrary'));
    }
  }, [authPhotos, mediaSpec, setAuthPhotos, setErrors, setErrorMsg, tListing]);

  const openPicker = useCallback(
    (mode: Exclude<PickerMode, null>) => setPickerMode(mode),
    [setPickerMode],
  );

  return (
    <SafeAreaView ref={a11yRef} testID="sell-screen" style={[styles.root, themed.root]} edges={['top']}>
        {/* -- 1. COMPACT NAVIGATION HEADER -- */}
        <View style={[styles.navHeader, themed.navHeader, { paddingTop: 0 }]}>
          <AppIconButton
            name="close"
            size={IconSize.md}
            color="textPrimary"
            onPress={() => navigation.goBack()}
            accessibilityLabel={tListing('create.a11y.closeAndGoBack')}
          />
          <Text style={[styles.navTitle, themed.navTitle]}>{tListing('title')}</Text>
          {/* Transient "Saved" indicator — subtle checkmark that fades after
              1.5s; never a toast (audit 04). */}
          <View style={styles.navDraftStatus}>
            {draftSavedVisible ? (
              <Reanimated.View
                entering={reducedMotion ? undefined : FadeIn.duration(Motion.duration.railSwap)}
                exiting={reducedMotion ? undefined : FadeOut.duration(Motion.duration.railSwap)}
                style={styles.navDraftSavedRow}
              >
                <AppIcon name="checkmark-circle" focused size={IconSize.micro} color="successText" opticalCenter accessible={false} />
                <Text style={[styles.navDraftText, { color: colors.successText }]}>{tListing('saved')}</Text>
              </Reanimated.View>
            ) : null}
          </View>
        </View>

        <KeyboardAwareScrollView
          ref={scrollRef}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          showsVerticalScrollIndicator={false}
        >
          {/* -- 1a. Seller momentum (Depop listing-screen grammar, OBSERVED
              via REA: itemsListed / itemsListedToday / listingsPosted) — one
              quiet meta line: the seller's cumulative listings and today's
              activity. Nothing renders for a seller with zero listings (no
              discouraging zeros) and nothing while loading — fail-closed,
              never a guessed count. */}
          {sellerMomentum && sellerMomentum.listingsPosted > 0 ? (
            <View style={styles.momentumRow}>
              <Text style={[styles.momentumText, { color: colors.textMuted }]}>
                {tListing(
                  sellerMomentum.listingsPosted === 1
                    ? 'create.momentumPosted_one'
                    : 'create.momentumPosted_other',
                  { count: sellerMomentum.listingsPosted },
                )}
                {sellerMomentum.listedToday > 0
                  ? ` · ${tListing(
                      sellerMomentum.listedToday === 1
                        ? 'create.momentumToday_one'
                        : 'create.momentumToday_other',
                      { count: sellerMomentum.listedToday },
                    )}`
                  : ''}
              </Text>
            </View>
          ) : null}

          {/* -- 2. LISTING MEDIA (dominant first-viewport object) --
              Depop grammar: the media area leads; everything else follows. */}
          <SellMediaSection
            showDraftHint={hasDraftContent && !title.trim() && mediaDraftItems.length > 0}
            items={mediaDraftItems}
            queueItems={queueState.items}
            maxCount={mediaSpec.maxCount}
            photoQualityFloor={mediaSpec.coachingMinImageShortSide}
            recommendedPhotoCount={mediaSpec.recommendedPhotoCount}
            errorText={errors.photos}
            isOffline={data.isOffline}
            onPickFromLibrary={handlePickFromLibrary}
            onPickFromCamera={handlePickFromCamera}
            onReorder={handleReorderIds}
            onRemoveItem={removeItem}
            onRetryItem={handleRetryItem}
            onTransformItem={handleTransformItem}
            onSectionLayout={trackSectionY('media')}
          />

          {/* -- 2a-i. Progress summary (hidden until the draft has content). -- */}
          <SellProgressBanner
            visible={hasDraftContent}
            ready={completeness.canActivate}
            missingLabel={completenessLabel}
            showSellerNudge={sellerTrust?.completedSales === 0}
            onPressMissing={handleJumpToFirstMissing}
          />

          {/* -- 2a. TEMPLATES (collapsed, below media — must not own the
                  first viewport; was rendered above photos at the top of
                  the scroll body, the headline E3 defect) -- */}
          <SellTemplatesSection
            fields={templateFields}
            onApply={handleTemplateApply}
            expanded={templatesOpen}
            onToggle={() => setTemplatesOpen((open) => !open)}
          />

          {/* -- 2b. QUICK ACTIONS (fresh form only) -- */}
          {!hasDraftContent ? (
            <SellQuickActionsRow
              onBulkListing={() => navigation.navigate('BulkListing')}
              onInventory={() => navigation.navigate('InventoryManagement')}
              onSellerHub={() => navigation.navigate('SellerHub')}
            />
          ) : null}

          {/* -- 2c. TITLE (first identity field) -- */}
          <SellTitleSection
            title={title}
            onChangeTitle={setTitle}
            onImmediateChange={() => { if (errors.title) setErrors((p) => ({ ...p, title: '' })); }}
            error={errors.title || undefined}
            onSectionLayout={trackSectionY('title')}
          />

          {/* -- 2d. AI ASSIST BANNER + AUTOFILL SUGGESTION -- */}
          <SellAssistSection
            showAiAssistBanner={aiListingAssistEnabled && mediaDraftItems.length > 0}
            onAiAssistPress={() => navigation.navigate('AIPoweredListing')}
            suggestion={autofillSuggestion}
            dismissed={autofillDismissed}
            onDismiss={() => setAutofillDismissed(true)}
            onApply={handleApplyAutofill}
          />

          {/* -- 3. DESCRIPTION -- */}
          <SellDescriptionSection
            description={desc}
            onChangeDescription={setDesc}
            onImmediateChange={() => { if (errors.description) setErrors((p) => ({ ...p, description: '' })); }}
            error={errors.description || undefined}
            onSectionLayout={trackSectionY('description')}
          />

          {/* -- 4. PRODUCT DETAILS (attribute pills) -- */}
          <SellDetailsSection
            categoryLabel={category ? resolveTaxonomyName(category, taxonomy.categories) : ''}
            subcategoryLabel={subcategory ? resolveTaxonomyName(subcategory, taxonomy.categories) : ''}
            hasSubcategoryOptions={pickerTaxonomy.subcategory.length > 0}
            brand={brand}
            size={size}
            brandlessValid={completeness.policy.brandlessValid}
            sizelessValid={completeness.policy.sizelessValid}
            errors={errors}
            onOpenPicker={openPicker}
            onSectionLayout={trackSectionY('details')}
          />

          {/* -- 4a. ITEM SPECIFICS (eBay Essential/Optional — required
                      attrs lead, optional collapse; renders only when the
                      picked category's registry schema declares rows) -- */}
          <SellItemSpecificsSection
            schema={attributeSchema}
            attributes={attributes}
            error={errors.attributes || undefined}
            onChangeAttribute={handleAttributeChange}
            onOpenSheet={openSheetPicker}
            onSectionLayout={trackSectionY('specifics')}
            vocabularyOptions={specificsVocabularyOptions}
          />

          {/* -- 5. PRICE & CONDITION (deal terms — the selling-format
                  decision row leads the section so it sits beside the
                  fields it switches, per Depop's price/seller row block) -- */}
          <SellPricingSection
            listingMode={listingMode}
            onOpenFormatPicker={() => { setPickerMode('Format'); haptics.tap(); }}
            condition={condition}
            onOpenConditionPicker={() => openPicker('Condition')}
            price={price}
            onChangePrice={(v) => { handlePriceChange(v); setErrors((p) => ({ ...p, price: '' })); }}
            currencyCode={currency.currencyCode}
            hasValidPrice={hasValidPrice}
            numericPrice={numericPrice}
            soldComps={soldComps}
            soldCompsWindow={soldCompsWindow}
            priceVsMarket={priceVsMarket}
            startingBid={startingBid}
            onStartingBidChange={(v) => { setStartingBid(sanitizeDecimalInput(v)); setErrors((p) => ({ ...p, startingBid: '' })); }}
            reservePrice={reservePrice}
            onReservePriceChange={(v) => setReservePrice(sanitizeDecimalInput(v))}
            auctionDurationHours={auctionDurationHours}
            onAuctionDurationHoursChange={setAuctionDurationHours}
            hasValidStartingBid={hasValidStartingBid}
            numericStartingBid={numericStartingBid}
            shareCountInput={shareCountInput}
            onShareCountChange={(v) => { handleShareCountChange(v); setErrors((p) => ({ ...p, shareCount: '' })); }}
            sharePriceInput={sharePriceInput}
            onSharePriceChange={(v) => { setSharePriceInput(sanitizeDecimalInput(v)); setErrors((p) => ({ ...p, sharePrice: '' })); }}
            offeringWindowHours={offeringWindowHours}
            onOfferingWindowHoursChange={setOfferingWindowHours}
            errors={errors}
            onSectionLayout={trackSectionY('price')}
          />

          {/* -- 6. SHIPPING -- */}
          <SellShippingSection
            shippingMethod={shippingMethod}
            shippingPayer={shippingPayer}
            dispatchDays={dispatchDays}
            deliveryEstimate={deliveryEstimate}
            localPickup={localPickup}
            returnPolicy={returnPolicy}
            onOpenShippingSheet={() => setShippingSheetOpen(true)}
            onSectionLayout={trackSectionY('shipping')}
          />

          {/* -- 7. ENHANCE YOUR LISTING (collapsed optional extras) -- */}
          <SellEnhanceSection
            expanded={enhanceOpen}
            onToggle={() => setEnhanceOpen((open) => !open)}
            error={enhanceError}
            listingMode={listingMode}
            tags={tags}
            tagInput={tagInput}
            onTagInputChange={setTagInput}
            onTagSubmit={handleTagSubmit}
            onRemoveTag={removeTag}
            tagSuggestions={tagSuggestions}
            tagSuggestionsVisible={tagSuggestionsVisible}
            onSuggestionsVisibleChange={setTagSuggestionsVisible}
            onSuggestionsClear={() => setTagSuggestions([])}
            onSuggestionPick={handleTagSuggestionPick}
            sustainabilityTags={sustainabilityTags}
            onSustainabilityTagsChange={setters.setSustainabilityTags}
            materialComposition={materialComposition}
            onMaterialCompositionChange={setters.setMaterialComposition}
            weightKg={weightKg}
            onWeightKgChange={setters.setWeightKg}
            originalPrice={originalPrice}
            onOriginalPriceChange={setOriginalPrice}
            acceptsOffers={acceptsOffers}
            onAcceptsOffersChange={setAcceptsOffers}
            minOfferPct={minOfferPct}
            onMinOfferPctChange={(v) => { setMinOfferPct(v.replace(/[^0-9]/g, '')); setErrors((p) => ({ ...p, minOfferPct: '' })); }}
            hasValidPrice={hasValidPrice}
            numericPrice={numericPrice}
            hasDiscount={hasDiscount}
            discountPercent={discountPercent}
            minOfferPctError={errors.minOfferPct || undefined}
            onSectionLayout={trackSectionY('enhance')}
          />

          {/* -- 8. CO-OWN AUTHENTICATION MEDIA -- */}
          {listingMode === 'co_own' ? (
            <SellCoOwnAuthSection
              authPhotos={authPhotos}
              onRemovePhoto={(i) => setAuthPhotos((prev) => prev.filter((_, idx) => idx !== i))}
              onAddPhoto={handlePickAuthPhoto}
              error={errors.authPhotos || undefined}
              onSectionLayout={trackSectionY('auth')}
            />
          ) : null}

          {/* -- 9. INLINE ERROR + COMPLETENESS + REVIEW SUMMARY -- */}
          <SellPublishMetaSection
            errorMsg={errorMsg}
            canActivate={completeness.canActivate}
            completenessLabel={completenessLabel}
            recommendedLabel={recommendedLabel}
            completenessScore={completeness.completenessScore}
            listingMode={listingMode}
            publishReady={publishReady}
            auctionDurationHours={auctionDurationHours}
            numericStartingBid={numericStartingBid}
            reservePrice={reservePrice}
            currencySymbol={currencySymbol}
            parsedShareCount={parsedShareCount}
            parsedSharePrice={parsedSharePrice}
            authPhotosCount={authPhotos.length}
            scheduledAt={scheduledAt}
            onScheduledAtChange={setScheduledAt}
            onOpenSheet={openSheetPicker}
          />

          <View style={{ height: DockConstants.singleActionHeight }} />
        </KeyboardAwareScrollView>

      {/* -- 10. STICKY PREVIEW / PUBLISH FOOTER --
          Readiness state renders from F1's single validation contract:
          `publishDisabled = isPublishing || !publishReady` where
          publishReady = evaluatePublishReady (the same predicate the
          submit path re-checks) — no diverging local gate. */}
      <ListingPublishFooter
        mode={listingMode}
        isPublishing={isPublishing}
        publishDisabled={publishDisabled}
        publicationStage={publicationStage}
        errorMsg={errorMsg}
        onPreview={handlePreview}
        onPublish={handlePublish}
        // Co-own listings are minted via the CreateCoOwn flow — there is no
        // sell_now listing row to persist, so the draft affordance stays
        // hidden there.
        onSaveDraft={listingMode === 'co_own' ? undefined : () => { void handleSaveDraft(); }}
        isSavingDraft={isSavingDraft}
        bottomInset={insets.bottom}
      />

      {/* -- picker -- */}
      <BottomSheetPicker
        visible={pickerMode !== null}
        onClose={() => setPickerMode(null)}
        title={pickerMode === 'Condition' ? tListing('condition.pickerTitle') : pickerMode ?? ''}
        options={getPickerOptions()}
        selectedValue={getPickerSelected()}
        onSelect={handlePickerSelect}
        searchable={pickerMode === 'Brand'}
        optionDescriptions={pickerMode === 'Condition' ? conditionDescriptions : undefined}
      />

      {/* -- section-requested sheet (item specifics / schedule) --
          Sections describe the picker; the sheet lives at the root so the
          overlay is never confined to a section's bounds. */}
      <BottomSheetPicker
        visible={sheetRequest !== null}
        onClose={() => setSheetRequest(null)}
        title={sheetRequest?.title ?? ''}
        options={sheetRequest?.options ?? []}
        selectedValue={sheetRequest?.selectedValue}
        searchable={sheetRequest?.searchable}
        onSelect={(val) => {
          sheetRequest?.onSelect(val);
          setSheetRequest(null);
        }}
      />

      {/* -- shipping bottom sheet -- */}
      <ShippingPickerSheet
        visible={shippingSheetOpen}
        onClose={() => setShippingSheetOpen(false)}
        shippingMethod={shippingMethod}
        shippingPayer={shippingPayer}
        shippingCostText={shippingCostText}
        dispatchDays={dispatchDays}
        deliveryEstimate={deliveryEstimate}
        localPickup={localPickup}
        returnPolicy={returnPolicy}
        onSetShippingMethod={setShippingMethod}
        onSetShippingPayer={setShippingPayer}
        onSetShippingCostText={setShippingCostText}
        onSetDispatchDays={setDispatchDays}
        onSetDeliveryEstimate={setDeliveryEstimate}
        onSetLocalPickup={setLocalPickup}
        onSetReturnPolicy={setReturnPolicy}
      />

      {/* Flagship camera sheet — replaces system camera for listing photos.
          The capture cap comes from the same media spec that gates the
          picker, not a hardcoded count. */}
      <ListingCameraSheet
        visible={cameraSheetVisible}
        onClose={() => setCameraSheetVisible(false)}
        onCapture={handleCameraCapture}
        maxPhotos={Math.max(0, mediaSpec.maxCount - mediaDraftItems.length)}
      />
    </SafeAreaView>
  );
}
