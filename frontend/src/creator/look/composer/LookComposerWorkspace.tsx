/**
 * LookComposerWorkspace — presentational shell for the Look composer.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * Renders the entry screen (camera capture) and the editor workspace
 * (canvas stage, top bar, bottom surfaces, overflow menu, sheet host)
 * inside the CreatorEntryEditorCrossfade transition. All state and
 * handlers come from useLookComposerController via the `vm` bag.
 */
import React from 'react';
import { View } from 'react-native';
// Always-dark editor canvas (EditorCanvas) — the composer is a dark room
// in both app themes so scrim chrome and letterboxing read consistently.
import { EditorCanvas } from '../../../theme/designTokens';
import { useToast } from '../../../context/ToastContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { CreatorEntryScreen } from '../../studio/CreatorEntryScreen';
import { CreatorEntryEditorCrossfade } from '../../canvas/CreatorEntryEditorCrossfade';
import { lookComposerStyles as styles } from '../LookComposerStyles';
import { useToneCurvePreview } from '../../tools/effects/useToneCurvePreview';
import { LookRecoveryBanner } from './LookRecoveryBanner';
import { EntryMediaLocalizationBanner } from '../../shared/EntryMediaLocalizationBanner';
import { LookCanvasStage } from './LookCanvasStage';
import { LookTopBar } from './LookTopBar';
import { LookBottomSurfaces } from './LookBottomSurfaces';
import { LookOverflowMenu } from './LookOverflowMenu';
import { LookSheetHost } from './LookSheetHost';
import type { LookComposerControllerResult } from './useLookComposerController';

export function LookComposerWorkspace({
  vm,
  onEntryTypeChange,
}: {
  vm: LookComposerControllerResult;
  onEntryTypeChange: (type: 'look' | 'poster' | 'moodboard') => void;
}) {
  const {
    navigation,
    colors,
    insets,
    haptic,
    screenWidth,
    screenHeight,
    canvasWidth,
    canvasHeight,
    canvasVerticalOffset,
    canvasHorizontalOffset,
    maxDockHeight,
    onDockLayout,
    page,
    selectedLayer,
    showEntryScreen,
    videoPlayerRef,
    // creator context
    document,
    selectedLayerId,
    selectedLayerIds,
    selectLayer,
    selectLayers,
    commitLayerTransform,
    removeLayer,
    updateLayer,
    updateLayerLive,
    updateCanvas,
    applyTemplateDocument,
    isLoadingDraft,
    draftId,
    sourceDocumentId,
    draftError,
    retryDraftLoad,
    autosaveStatus,
    retryAutosave,
    saveDraft,
    isDirty,
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    swapLookAsset,
    addLayer,
    reorderLayer,
    hasPendingRecovery,
    recoverCrashedProject,
    dismissRecovery,
    // composer state machine + local UI state
    state,
    showSafeZone,
    showOverflow,
    setShowOverflow,
    pickerMode,
    setPickerMode,
    editingLayer,
    setEditingLayer,
    editingTextLayerId,
    setEditingTextLayerId,
    cropTarget,
    setCropTarget,
    cutoutTarget,
    setCutoutTarget,
    showTextColorPicker,
    setShowTextColorPicker,
    colorRecents,
    commitRecentColor,
    cutoutPreviewTarget,
    setCutoutPreviewTarget,
    editingLookId,
    isLoadingSourceLook,
    sourceLookError,
    bottomSurface,
    confirmSheet,
    setConfirmSheet,
    multiSelectMode,
    setMultiSelectMode,
    canvasViewRef,
    setShowLayers,
    setShowPreview,
    setShowPublish,
    setShowSettings,
    setShowHelp,
    setShowBackground,
    setShowTemplates,
    setShowAIEffects,
    setShowA11yMove,
    setShowA11yZOrder,
    setShowA11yTransform,
    // domain hooks
    handleRetrySourceLook,
    handleBack,
    exitMultiSelect,
    handleCanvasPress,
    handleLayerPress,
    handleUndo,
    handleRedo,
    floatingMenuVisible,
    floatingMenuPos,
    floatingMenuActions,
    instantCutVisible,
    setInstantCutVisible,
    manipulationActiveSV,
    isManipulating,
    setIsManipulating,
    chromeFadeStyle,
    entryPinnedUri,
    entryPinnedKind,
    entryPinnedDestination,
    entryPinnedAspect,
    entrySourceTransform,
    cameraViewportRef,
    handleEntryMediaSelected,
    handleEntryBlankStart,
    handleEntryClose,
    handleOpenItems,
    handleCloseSurface,
    handleSourceTrayAddItem,
    handleDropProduct,
    selectedMediaLayer,
    effectsSourceUri,
    selectedFilterId,
    activeAIEffectId,
    currentAdjustments,
    filterAmount,
    handleEffectFilterSelect,
    handleEffectIntensityChange,
    handleEffectIntensityCommit,
    handleEffectAdjustChange,
    handleEffectAdjustCommit,
    handleEffectReset,
    currentLut,
    handleLutImport,
    handleLutRemove,
    autoAdjustActive,
    handleAutoAdjust,
    isAutoAdjusting,
    autoAdjustWasReal,
    handleAIEffectApply,
    handleAIEffectRemove,
    handleMultiDragStart,
    handleMultiDragCommit,
    handleOverlapCycle,
    handleEditLayer,
    railModel,
    moreSummary,
    overflowContextTools,
    globalOverflowGroups,
    exportQuality,
    setExportQuality,
    canExportDraft,
    canSaveVideo,
    mediaLayers,
    onCanvasListingIds,
    sourcePeekThumbs,
    mediaAssetUris,
    mediaFocalPoints,
    hasMultipleMedia,
    allLayouts,
    selectedLayoutId,
    layoutSpacing,
    setLayoutSpacing,
    handleLayoutSpacingCommit,
    handleLayoutSelect,
    handleLayoutPreview,
    handleLayoutPreviewEnd,
  } = vm;

  // ── Quick save draft — the same ghost save affordance Poster carries
  // in its top bar. One persistence path (creator.saveDraft) and the
  // same haptic + toast grammar as usePosterTopBarActions. ─────────────
  const toneCurve = useToneCurvePreview(page, selectedMediaLayer, updateLayer);
  const { show } = useToast();
  const { t } = useAppTranslation('creator');
  const [isQuickSaving, setIsQuickSaving] = React.useState(false);
  const handleQuickSaveDraft = React.useCallback(async () => {
    if (isQuickSaving) return;
    try {
      setIsQuickSaving(true);
      haptic.medium();
      await saveDraft();
      show(t('look.topBar.savedToDrafts'), 'info');
    } catch {
      show(t('composer.backGuard.errorTitle'), 'error');
    } finally {
      setIsQuickSaving(false);
    }
  }, [isQuickSaving, haptic, saveDraft, show, t]);

  // ── Camera → Editor crossfade ────────────────────────────────────────
  // Per the human-flow reconstruction spec, the captured/selected media
  // should appear to stay in place while editor chrome fades in around it.
  // Both the entry (camera) and editor are mounted simultaneously during a
  // 200ms crossfade so the media reads as continuous. See
  // CreatorEntryEditorCrossfade for the transition implementation.
  const entryContent = showEntryScreen ? (
    <CreatorEntryScreen
      documentType="look"
      onDocumentTypeChange={onEntryTypeChange}
      onClose={handleEntryClose}
      onMediaSelected={handleEntryMediaSelected}
      onBlankStart={handleEntryBlankStart}
      onViewportChange={(vp) => { cameraViewportRef.current = vp; }}
      onVisualSearchCapture={(uri: string) => {
        navigation.navigate('VisualSearch', { initialImageUri: uri });
      }}
    />
  ) : null;

  const editorContent = (
    <View style={[styles.container, { backgroundColor: EditorCanvas }]}>
      {/* ── Crash recovery banner ──────────────────────────────────── */}
      <LookRecoveryBanner
        autosaveStatus={autosaveStatus}
        retryAutosave={retryAutosave}
        accountChanged={vm.accountBinding.invalidated || vm.draftSessionUnavailable}
        isDirty={isDirty}
        saveDeviceRecoveryCopy={vm.saveDeviceRecoveryCopy}
        hasPendingRecovery={hasPendingRecovery}
        recoverCrashedProject={recoverCrashedProject}
        dismissRecovery={dismissRecovery}
        colors={colors}
      />
      <EntryMediaLocalizationBanner
        failedCount={vm.entryMediaLocalizationFailedCount}
        retrying={vm.entryMediaLocalizationRetrying}
        onRetry={() => { void vm.retryEntryMediaLocalization(); }}
      />
      {/* ── Neutral workspace canvas ────────────────────────────────── */}
      <LookCanvasStage
        canvasVerticalOffset={canvasVerticalOffset}
        canvasHorizontalOffset={canvasHorizontalOffset}
        canvasViewRef={canvasViewRef}
        document={document}
        page={toneCurve.previewPage ?? page}
        layoutPreviewPage={vm.layoutPreviewPage}
        canvasWidth={canvasWidth}
        canvasHeight={canvasHeight}
        selectedLayerId={selectedLayerId}
        selectedLayerIds={selectedLayerIds}
        handleLayerPress={handleLayerPress}
        handleCanvasPress={handleCanvasPress}
        commitLayerTransform={commitLayerTransform}
        multiSelectMode={multiSelectMode}
        handleOverlapCycle={handleOverlapCycle}
        handleEditLayer={handleEditLayer}
        setEditingTextLayerId={setEditingTextLayerId}
        haptic={haptic}
        setMultiSelectMode={setMultiSelectMode}
        selectLayers={selectLayers}
        handleMultiDragStart={handleMultiDragStart}
        handleMultiDragCommit={handleMultiDragCommit}
        removeLayer={removeLayer}
        showSafeZone={showSafeZone}
        insets={insets}
        manipulationActiveSV={manipulationActiveSV}
        setIsManipulating={setIsManipulating}
        videoPlayerRef={videoPlayerRef}
        floatingMenuVisible={floatingMenuVisible}
        isManipulating={isManipulating}
        floatingMenuActions={floatingMenuActions}
        floatingMenuPos={floatingMenuPos}
        editingTextLayerId={editingTextLayerId}
        updateLayer={updateLayer}
        addLayer={addLayer}
        screenWidth={screenWidth}
        screenHeight={screenHeight}
        isLoadingSourceLook={isLoadingSourceLook}
        isLoadingDraft={isLoadingDraft}
        draftError={draftError}
        onRetryDraft={draftId
          ? () => retryDraftLoad(draftId)
          : sourceDocumentId
            ? () => retryDraftLoad(sourceDocumentId)
          : undefined}
        sourceLookError={sourceLookError}
        handleRetrySourceLook={handleRetrySourceLook}
        colors={colors}
      />

      {/* ── Top bar — minimal, neutral ──────────────────────────────── */}
      <LookTopBar
        topInset={insets.top}
        chromeFadeStyle={chromeFadeStyle}
        isManipulating={isManipulating}
        multiSelectMode={multiSelectMode}
        exitMultiSelect={exitMultiSelect}
        selectedLayerIds={selectedLayerIds}
        page={page}
        selectLayers={selectLayers}
        haptic={haptic}
        selectedLayer={selectedLayer}
        isEditingText={!!editingTextLayerId}
        selectLayer={selectLayer}
        setShowOverflow={setShowOverflow}
        handleBack={handleBack}
        isDirty={isDirty}
        handleUndo={handleUndo}
        canUndo={canUndo}
        undoLabel={undoLabel}
        handleRedo={handleRedo}
        canRedo={canRedo}
        redoLabel={redoLabel}
        hasMultipleMedia={hasMultipleMedia}
        setInstantCutVisible={setInstantCutVisible}
        setShowPublish={setShowPublish}
        onQuickSaveDraft={handleQuickSaveDraft}
        isQuickSaving={isQuickSaving}
        autosaveStatus={autosaveStatus}
        colors={colors}
      />

      {/* ── Bottom surface state machine ────────────────────────────── */}
      <LookBottomSurfaces
        bottomSurface={bottomSurface}
        insets={insets}
        maxDockHeight={maxDockHeight}
        onDockLayout={onDockLayout}
        chromeFadeStyle={chromeFadeStyle}
        isManipulating={isManipulating}
        sourcePeekThumbs={sourcePeekThumbs}
        handleOpenItems={handleOpenItems}
        railModel={railModel}
        moreSummary={moreSummary}
        haptic={haptic}
        setShowOverflow={setShowOverflow}
        handleCloseSurface={handleCloseSurface}
        handleSourceTrayAddItem={handleSourceTrayAddItem}
        handleDropProduct={handleDropProduct}
        onCanvasListingIds={onCanvasListingIds}
        colors={colors}
        mediaLayers={mediaLayers}
        includePositionedPhotos={vm.includePositionedPhotos}
        setIncludePositionedPhotos={vm.setIncludePositionedPhotos}
        mediaAssetUris={mediaAssetUris}
        mediaFocalPoints={mediaFocalPoints}
        allLayouts={allLayouts}
        selectedLayoutId={selectedLayoutId}
        layoutSpacing={layoutSpacing}
        setLayoutSpacing={setLayoutSpacing}
        handleLayoutSpacingCommit={handleLayoutSpacingCommit}
        handleLayoutSelect={handleLayoutSelect}
        handleLayoutPreview={handleLayoutPreview}
        handleLayoutPreviewEnd={handleLayoutPreviewEnd}
        selectedMediaLayer={selectedMediaLayer}
        effectsSourceUri={effectsSourceUri}
        selectedFilterId={selectedFilterId}
        handleEffectFilterSelect={handleEffectFilterSelect}
        filterAmount={filterAmount}
        handleEffectIntensityChange={handleEffectIntensityChange}
        handleEffectIntensityCommit={handleEffectIntensityCommit}
        setShowAIEffects={setShowAIEffects}
        autoAdjustActive={autoAdjustActive}
        handleAutoAdjust={handleAutoAdjust}
        isAutoAdjusting={isAutoAdjusting}
        autoAdjustWasReal={autoAdjustWasReal}
        currentAdjustments={currentAdjustments}
        handleEffectAdjustChange={handleEffectAdjustChange}
        handleEffectAdjustCommit={handleEffectAdjustCommit}
        handleEffectReset={handleEffectReset}
        toneCurve={toneCurve.editor}
        currentLut={currentLut}
        handleLutImport={handleLutImport}
        handleLutRemove={handleLutRemove}
      />

      {/* ── Overflow menu (context tools, then grouped global tools) ── */}
      <LookOverflowMenu
        showOverflow={showOverflow}
        topInset={insets.top}
        screenHeight={screenHeight}
        overflowContextTools={overflowContextTools}
        globalOverflowGroups={globalOverflowGroups}
        exportQuality={exportQuality}
        shortcuts={railModel.shortcuts}
        onExportQualityChange={setExportQuality}
        showExportQuality={canExportDraft || canSaveVideo}
        setShowOverflow={setShowOverflow}
        colors={colors}
      />

      {/* ── Sheets ──────────────────────────────────────────────────── */}
      <LookSheetHost
        state={state}
        setShowPreview={setShowPreview}
        setShowPublish={setShowPublish}
        setShowLayers={setShowLayers}
        setShowSettings={setShowSettings}
        setShowHelp={setShowHelp}
        setShowTemplates={setShowTemplates}
        setShowBackground={setShowBackground}
        setShowAIEffects={setShowAIEffects}
        setShowA11yMove={setShowA11yMove}
        setShowA11yZOrder={setShowA11yZOrder}
        setShowA11yTransform={setShowA11yTransform}
        editingLookId={editingLookId}
        instantCutVisible={instantCutVisible}
        setInstantCutVisible={setInstantCutVisible}
        mediaAssetUris={mediaAssetUris}
        handleLayoutSelect={handleLayoutSelect}
        document={document}
        mediaLayers={mediaLayers}
        updateCanvas={updateCanvas}
        applyTemplateDocument={applyTemplateDocument}
        activeAIEffectId={activeAIEffectId}
        effectsSourceUri={effectsSourceUri}
        handleAIEffectApply={handleAIEffectApply}
        handleAIEffectRemove={handleAIEffectRemove}
        selectedLayerId={selectedLayerId}
        selectedLayer={selectedLayer}
        updateLayer={updateLayer}
        updateLayerLive={updateLayerLive}
        page={page}
        reorderLayer={reorderLayer}
        cropTarget={cropTarget}
        setCropTarget={setCropTarget}
        cutoutTarget={cutoutTarget}
        setCutoutTarget={setCutoutTarget}
        cutoutPreviewTarget={cutoutPreviewTarget}
        setCutoutPreviewTarget={setCutoutPreviewTarget}
        showTextColorPicker={showTextColorPicker}
        setShowTextColorPicker={setShowTextColorPicker}
        colorRecents={colorRecents}
        commitRecentColor={commitRecentColor}
        haptic={haptic}
        pickerMode={pickerMode}
        editingLayer={editingLayer}
        setPickerMode={setPickerMode}
        setEditingLayer={setEditingLayer}
        swapLookAsset={swapLookAsset}
        addLayer={addLayer}
        addLookMedia={vm.addLookMedia}
        confirmSheet={confirmSheet}
        setConfirmSheet={setConfirmSheet}
      />
    </View>
  );

  return (
    <CreatorEntryEditorCrossfade
      showEntry={showEntryScreen}
      entryElement={entryContent}
      editorElement={editorContent}
      pinnedMediaUri={entryPinnedUri}
      pinnedMediaKind={entryPinnedKind}
      pinnedMediaAspect={entryPinnedAspect}
      pinnedMediaDestination={entryPinnedDestination}
      sourceContentTransform={entrySourceTransform}
      destinationContentTransform={entryPinnedDestination ? {
        frame: entryPinnedDestination } : null}
    />
  );
}
