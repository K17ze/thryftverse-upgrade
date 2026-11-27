import React, { useCallback, useMemo, useEffect } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useAppTheme } from '../theme/ThemeContext';
import { Motion } from '../theme/motionTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import type { Listing } from '../domain';
import VisualSearchCamera from '../components/VisualSearchCamera';
import { openProductDetail } from '../platform/product/openProductDetail';
import {
  useVisualSearchImage,
  useVisualSearchFilters,
  useVisualSearchResults,
  useVisualSearchSaveSearch } from '../hooks/visualsearch';
import { createVisualSearchStyles } from '../components/visualsearch/visualSearchStyles';
import { VisualSearchQueryHeader } from '../components/visualsearch/VisualSearchQueryHeader';
import { VisualSearchRefinementBar } from '../components/visualsearch/VisualSearchRefinementBar';
import { VisualSearchResults } from '../components/visualsearch/VisualSearchResults';
import { useStore } from '../store/useStore';
import { useSaveToCollectionPicker } from '../hooks/useSaveToCollectionPicker';
import { SaveToCollectionModal } from '../components/ui/SaveToCollectionModal';

type Props = NativeStackScreenProps<RootStackParamList, 'VisualSearch'>;

export default function VisualSearchScreen({ navigation, route }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('visualSearch');
  const { currencySymbol } = useFormattedPrice();
  const reducedMotionEnabled = useReducedMotion();
  const haptic = useHaptic();
  const isSavedProduct = useStore((state) => state.isSavedProduct);
  // Two-tier save: tap = quick-save, long-press = file to a collection.
  // The hook also owns the one-shot "Add to a list" teaching toast.
  const { savePickerItemId, savePickerPreview, handleQuickSave, handleSaveLongPress, closeSavePicker } = useSaveToCollectionPicker();
  const styles = useMemo(() => createVisualSearchStyles(colors), [colors]);
  const initialImageUri = route.params?.initialImageUri;

  const {
    imageUri,
    setImageUri,
    previewFailed,
    setPreviewFailed,
    handlePhotoCapture,
    openGallery } = useVisualSearchImage(initialImageUri);

  const {
    description,
    setDescription,
    selectedCategory,
    setSelectedCategory,
    brand,
    setBrand,
    minPrice,
    setMinPrice,
    maxPrice,
    setMaxPrice,
    selectedColor,
    setSelectedColor,
    selectedStyle,
    setSelectedStyle,
    availableCategories,
    brandSuggestions,
    applyServerGuides,
    buildFilterPayload,
    filterCachedListings,
    hasActiveFilters,
    clearFields } = useVisualSearchFilters();

  const {
    status,
    results,
    facetCounts,
    matchCount,
    coverageText,
    provenanceText,
    refreshing,
    region,
    applyRegion,
    runSearch,
    handleRefresh,
    resetResults,
    honestNoteText } = useVisualSearchResults({
    imageUri,
    buildFilterPayload,
    filterCachedListings,
    // W26-G: the serve's pool-grounded refinement guides drive the
    // category/brand rails when present (cold-cache sessions included).
    onRetrievalGuides: applyServerGuides });

  const {
    isCurrentSaved,
    handleSaveSearch } = useVisualSearchSaveSearch({
    imageUri,
    description,
    selectedCategory,
    brand,
    minPrice,
    maxPrice });

  // Reset preview-failed flag whenever a new image is set.
  useEffect(() => {
    if (imageUri) setPreviewFailed(false);
  }, [imageUri, setPreviewFailed]);

  // Re-seed when a later navigate() lands on this already-mounted screen
  // with a new initialImageUri (e.g. PDP → long-press → Search image while
  // a VisualSearch screen sits underneath in the stack). useState only
  // reads the param once; the hook's image-change effect then invalidates
  // the pending request, clears the framed region and re-runs the search.
  useEffect(() => {
    if (initialImageUri && initialImageUri !== imageUri) {
      setPreviewFailed(false);
      setImageUri(initialImageUri);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- imageUri is read as the comparison only; depending on it would retrigger on camera captures.
  }, [initialImageUri]);

  // Auto-run search once a photo is selected (initial coarse result set).
  useEffect(() => {
    if (imageUri && status === 'idle') {
      void runSearch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUri]);

  const handleRemoveImage = useCallback(() => {
    haptic.warning();
    setPreviewFailed(false);
    setImageUri(null);
    resetResults();
    clearFields();
  }, [haptic, setPreviewFailed, setImageUri, resetResults, clearFields]);

  const handleRetake = useCallback(() => {
    haptic.selection();
    setImageUri(null);
  }, [haptic, setImageUri]);

  const handlePreviewError = useCallback(() => {
    setPreviewFailed(true);
  }, [setPreviewFailed]);

  const handleApplyFilters = useCallback(() => {
    haptic.medium();
    if (imageUri) void runSearch();
  }, [haptic, imageUri, runSearch]);

  const handleClearFilters = useCallback(() => {
    haptic.light();
    // clearFields resets the payload source-of-truth ref synchronously, so
    // this runSearch — even a closure captured before the clear rendered —
    // builds the cleared payload. The previous setTimeout re-dispatch still
    // invoked the pre-clear runSearch whose buildFilterPayload was closed
    // over the pre-clear filter state (P1-3).
    clearFields();
    if (imageUri) {
      void runSearch();
    }
  }, [haptic, clearFields, imageUri, runSearch]);

  const handleBrowseCategory = useCallback(
    (categoryId: string, categoryTitle: string) => {
      haptic.selection();
      navigation.navigate('Browse', { categoryId, title: categoryTitle });
    },
    [haptic, navigation]
  );

  const handlePressItem = useCallback(
    (item: Listing) => {
      openProductDetail(navigation, { referenceKind: 'listing', canonicalId: item.id, sourceSurface: 'VisualSearch' });
    },
    [navigation]
  );

  // When no photo is selected, show the full-screen Google Lens-style camera.
  if (!imageUri) {
    return (
      <>
        <StatusBar style="light" />
        <VisualSearchCamera
          onPhotoCapture={handlePhotoCapture}
          onGallery={openGallery}
          onClose={() => navigation.goBack()}
          onSavedSearches={() => navigation.navigate('SavedSearches')}
        />
      </>
    );
  }

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader title={t('title')} onBack={() => navigation.goBack()} />
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <View style={styles.screenRoot}>
        <Reanimated.View entering={reducedMotionEnabled ? undefined : FadeIn.duration(Motion.duration.slow)} style={styles.headerSection}>
          <VisualSearchQueryHeader
            imageUri={imageUri}
            previewFailed={previewFailed}
            onPreviewError={handlePreviewError}
            onRemove={handleRemoveImage}
            onRetake={handleRetake}
            onReplace={openGallery}
            region={region}
            onApplyRegion={applyRegion}
          />
          <VisualSearchRefinementBar
            description={description}
            onChangeDescription={setDescription}
            availableCategories={availableCategories}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            selectedColor={selectedColor}
            onSelectColor={setSelectedColor}
            colorCounts={facetCounts?.colors}
            selectedStyle={selectedStyle}
            onSelectStyle={setSelectedStyle}
            styleCounts={facetCounts?.styles}
            brand={brand}
            onChangeBrand={setBrand}
            minPrice={minPrice}
            onChangeMinPrice={setMinPrice}
            maxPrice={maxPrice}
            onChangeMaxPrice={setMaxPrice}
            currencySymbol={currencySymbol}
            brandSuggestions={brandSuggestions}
            hasActiveFilters={hasActiveFilters}
            onApply={handleApplyFilters}
            onClear={handleClearFilters}
          />
        </Reanimated.View>
        {/* VisualSearchResults owns the results section's flex + top
            margin itself — a second wrapper doubled the gap between the
            refinement bar and the grid rail. */}
        <VisualSearchResults
          status={status}
          results={results}
          honestNoteText={honestNoteText}
          matchCount={matchCount}
          coverageText={coverageText}
          provenanceText={provenanceText}
          refreshing={refreshing}
          onRefresh={handleRefresh}
          onPressItem={handlePressItem}
          isCurrentSaved={isCurrentSaved}
          onSaveSearch={handleSaveSearch}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={handleClearFilters}
          availableCategories={availableCategories}
          onBrowseCategory={handleBrowseCategory}
          onRetry={runSearch}
          onItemSaveToggle={handleQuickSave}
          onItemSaveLongPress={handleSaveLongPress}
          isItemSaved={isSavedProduct}
        />
      </View>

      {/* ── Save-to-collection picker — long-press a tile bookmark ── */}
      <SaveToCollectionModal
        visible={savePickerItemId !== null}
        itemId={savePickerItemId ?? ''}
        itemPreview={savePickerPreview}
        onClose={closeSavePicker}
      />
    </FlagshipScreen>
  );
}
