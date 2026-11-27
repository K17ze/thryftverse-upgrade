import React from 'react';
import {
  View,
  Text,
  ActivityIndicator } from 'react-native';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import type { SharedValue } from 'react-native-reanimated';
import { Control, Elevation, HitSlop, Space } from '../../../theme/designTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import type { CreatorContextValue } from '../../core/session/CreatorContext';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../../core/projectStore/composition';
import { CreatorCanvas, isFullBleedMediaLayer, type CreatorCanvasProps } from '../../canvas/CreatorCanvas';
import { useLayerPinning } from '../../canvas/useLayerPinning';
import { LayerFloatingMenu, type LayerFloatingMenuAction } from '../../controls/LayerFloatingMenu';
import { TrashZone } from '../../surfaces/TrashZone';
import { InlineTextEditor } from '../../tools/text/InlineTextEditor';
import { buildPosterTextLayer } from '../../canvas/buildPosterTextLayer';
import { commitTextEdit, type TextLayer } from '../../core/projectStore/composition';
import { safeZoneInsets, TOP_BAR_HEIGHT } from '../../shared/safeZone';
import { useHaptic } from '../../../hooks/useHaptic';
import { promoteCanvasLayerSelection } from '../../core/a11y/CanvasAccessibilityLabels';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { lookComposerStyles as styles } from '../LookComposerStyles';

// ── Canvas stage (presentational) ───────────────────────────────────
// Extracted from LookComposerScreen — pure relocation, no changes.
// Owns the neutral workspace canvas region: the CreatorCanvas itself,
// the drag-to-trash overlay, the floating z-order menu, the in-place
// text editor, and the canvas-level loading / error / dim overlays.
export function LookCanvasStage({
  canvasVerticalOffset,
  canvasHorizontalOffset,
  canvasViewRef,
  document,
  page,
  layoutPreviewPage,
  canvasWidth,
  canvasHeight,
  selectedLayerId,
  selectedLayerIds,
  handleLayerPress,
  handleCanvasPress,
  commitLayerTransform,
  multiSelectMode,
  videoPlayerRef,
  handleOverlapCycle,
  handleEditLayer,
  setEditingTextLayerId,
  haptic,
  setMultiSelectMode,
  selectLayers,
  handleMultiDragStart,
  handleMultiDragCommit,
  removeLayer,
  showSafeZone,
  insets,
  manipulationActiveSV,
  setIsManipulating,
  isInTrashZoneSV,
  floatingMenuVisible,
  isManipulating,
  floatingMenuActions,
  floatingMenuPos,
  editingTextLayerId,
  updateLayer,
  addLayer,
  screenWidth,
  screenHeight,
  isLoadingSourceLook,
  isLoadingDraft,
  draftError,
  onRetryDraft,
  sourceLookError,
  handleRetrySourceLook,
  colors }: {
  canvasVerticalOffset: number;
  canvasHorizontalOffset: number;
  canvasViewRef: React.RefObject<View | null>;
  document: CreatorDocument;
  page: CreatorPage;
  layoutPreviewPage?: CreatorPage | null;
  canvasWidth: number;
  canvasHeight: number;
  selectedLayerId: string | null;
  selectedLayerIds: string[];
  handleLayerPress: (layerId: string) => void;
  handleCanvasPress: () => void;
  commitLayerTransform: CreatorContextValue['commitLayerTransform'];
  multiSelectMode: boolean;
  videoPlayerRef?: CreatorCanvasProps['videoPlayerRef'];
  handleOverlapCycle: (layerId: string) => void;
  /** Opens the layer-type-mapped editor (picker-mapped stickers reopen
   *  their picker, media opens swap/replace). From useLookObjectActions.
   *  No-ops on types without an editor. */
  handleEditLayer: (layer: CreatorLayer) => void;
  setEditingTextLayerId: React.Dispatch<React.SetStateAction<string | null>>;
  haptic: ReturnType<typeof useHaptic>;
  setMultiSelectMode: React.Dispatch<React.SetStateAction<boolean>>;
  selectLayers: CreatorContextValue['selectLayers'];
  handleMultiDragStart: CreatorCanvasProps['onMultiDragStart'];
  handleMultiDragCommit: CreatorCanvasProps['onMultiDragCommit'];
  removeLayer: CreatorContextValue['removeLayer'];
  showSafeZone: boolean;
  insets: EdgeInsets;
  manipulationActiveSV: SharedValue<number>;
  setIsManipulating: CreatorCanvasProps['onManipulationChange'];
  isInTrashZoneSV: SharedValue<number>;
  floatingMenuVisible: boolean;
  isManipulating: boolean;
  floatingMenuActions: LayerFloatingMenuAction[];
  floatingMenuPos: { x: number; y: number };
  editingTextLayerId: string | null;
  updateLayer: CreatorContextValue['updateLayer'];
  /** Commits a confirmed draft caption as a new layer. */
  addLayer: CreatorContextValue['addLayer'];
  screenWidth: number;
  screenHeight: number;
  isLoadingSourceLook: boolean;
  isLoadingDraft: boolean;
  draftError: string | null;
  onRetryDraft?: () => void;
  sourceLookError: boolean;
  handleRetrySourceLook: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const { t } = useAppTranslation('creator');
  // An editingTextLayerId with no committed layer is a caption DRAFT —
  // the editor renders from this template and nothing enters the document
  // (or history) until the user types and confirms.
  const draftTextLayer = React.useMemo<TextLayer | null>(() => (
    editingTextLayerId && !page?.layers.some((l) => l.id === editingTextLayerId)
      ? ({ ...buildPosterTextLayer(), id: editingTextLayerId } as TextLayer)
      : null
  ), [editingTextLayerId, page]);
  const layerContentOverrides = React.useMemo<ReadonlyMap<string, React.ReactNode> | undefined>(() => (
    editingTextLayerId && page?.layers.some((layer) => layer.id === editingTextLayerId && layer.type === 'text')
      ? new Map([[editingTextLayerId, null]]) : undefined
  ), [editingTextLayerId, page]);

  // ── Object pinning (Snap press-and-hold grammar) ──────────────────
  // Same grammar as the Poster composer: "Pin to object" arms the
  // selected layer, its next drag hit-tests siblings on the UI thread,
  // and release over a target commits layer.pin + resolved transform.
  // Look renders without a playback clock → pins resolve the authored
  // pose (static), matching evaluateScene's timeMs === undefined path.
  const pinning = useLayerPinning({
    page,
    canvasWidth,
    canvasHeight,
    pageDurationMs: page?.durationMs,
    updateLayer,
    haptic,
  });
  // The floating menu anchors to the primary selection — mirror that
  // for the pin action's target layer. Base media never pins (it IS
  // the canvas surface).
  const pinSelectedLayer = React.useMemo(() => {
    const id = selectedLayerIds?.[0] ?? selectedLayerId;
    if (!id) return null;
    const layer = page?.layers.find((l) => l.id === id) ?? null;
    return layer && !isFullBleedMediaLayer(layer) ? layer : null;
  }, [page, selectedLayerId, selectedLayerIds]);
  const pinMenuActions = pinning.pinMenuActions(pinSelectedLayer);
  const handleAccessibilityLayerSelect = React.useCallback((layerId: string) => {
    selectLayers(promoteCanvasLayerSelection(selectedLayerIds, layerId));
  }, [selectLayers, selectedLayerIds]);
  return (
    <>
      {/* ── Neutral workspace canvas ───────────────────────────────── */}
      {/* Look is spatial. The 4:5 canvas sits in a neutral dark workspace
          with breathing room. Media objects are directly manipulated. */}
      <View style={styles.canvasStage}>
        <View
          ref={canvasViewRef}
          collapsable={false}
          style={[{ position: 'absolute', top: canvasVerticalOffset, left: canvasHorizontalOffset, width: canvasWidth }, Elevation.subtle]}
        >
          <CreatorCanvas
            document={document}
            page={layoutPreviewPage ?? page}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            mode={layoutPreviewPage ? 'preview' : 'edit'}
            videoPlayerRef={videoPlayerRef}
            selectedLayerId={selectedLayerId}
            selectedLayerIds={selectedLayerIds}
            layerContentOverrides={layerContentOverrides}
            onLayerPress={handleLayerPress}
            onAccessibilityLayerSelect={handleAccessibilityLayerSelect}
            onCanvasPress={handleCanvasPress}
            onLayerTransformChange={(layerId, updates) => commitLayerTransform(layerId, updates, t('composer.history.transformObject'))}
            onLayerDoubleTap={(layerId) => {
              if (multiSelectMode) {
                handleOverlapCycle(layerId);
                return;
              }
              const l = page?.layers.find((x) => x.id === layerId);
              if (!l) return;
              if (l.type === 'text') {
                // In-place content editing — the TextInput renders AT the
                // layer's position on the canvas. The canvas stays visible.
                setEditingTextLayerId(l.id);
                return;
              }
              // Every picker-mapped layer type gets double-tap-to-edit —
              // the Poster-composer grammar: media reopens the swap picker,
              // products/stickers reopen their editor. handleEditLayer
              // no-ops on types without an editor.
              handleEditLayer(l);
            }}
            onLayerLongPress={(layerId) => {
              // Long-press enters multi-select mode and selects the layer.
              haptic.medium();
              setMultiSelectMode(true);
              selectLayers([layerId]);
            }}
            onMultiDragStart={handleMultiDragStart}
            onMultiDragCommit={handleMultiDragCommit}
            onLayerDelete={removeLayer}
            onTrashZoneEnter={() => {
              // One taptic event for one moment. This used to fire medium AND
              // warning back-to-back on the same rising edge — a double buzz — and
              // because `warning` is the one haptic class useHaptic exempts from
              // Reduce Motion, a Reduce Motion user felt a different tone for the
              // same event. The poster tray that mirrors this surface fires one.
              haptic.medium();
            }}
            showSafeZone={showSafeZone}
            safeZoneTop={safeZoneInsets(insets).top}
            safeZoneBottom={safeZoneInsets(insets).bottom}
            manipulationActiveSV={manipulationActiveSV}
            onManipulationChange={setIsManipulating}
            isInTrashZoneSV={isInTrashZoneSV}
            pinArmedLayerId={pinning.pinArmedLayerId}
            onPinCommit={pinning.handlePinCommit}
            onPinDisarm={pinning.disarmPin}
          />

          {/* Drag-to-trash overlay — fades in during layer drag, highlights
              when the dragged layer enters the bottom zone. Visual-only. */}
          <TrashZone
            manipulationActiveSV={manipulationActiveSV}
            isInTrashZoneSV={isInTrashZoneSV}
          />

          {/* ── Floating z-order / context menu for the selected layer ── */}
          {/* Appears above the selected layer. Provides quick access to
              z-order, duplicate, lock, and delete without opening the
              Layers sheet (§3.3 gap: "z-order hidden in a sheet"). */}
          <LayerFloatingMenu
            visible={floatingMenuVisible && !isManipulating && !layoutPreviewPage}
            actions={[...floatingMenuActions, ...pinMenuActions]}
            x={floatingMenuPos.x - canvasHorizontalOffset}
            y={floatingMenuPos.y - canvasVerticalOffset}
            bounds={{ width: canvasWidth, height: canvasHeight }}
          />

          {/* ── In-place text content editor (Snapchat/Instagram pattern) ── */}
          {/* Renders a TextInput AT the text layer's position so the user can
              type in place while the canvas stays visible. The modal
              TextEditorSheet is reserved for advanced styling (More button). */}
          {editingTextLayerId && (() => {
            const found = page?.layers.find((l) => l.id === editingTextLayerId);
            if (found && found.type !== 'text') return null;
            const editingTextLayer = found ?? draftTextLayer;
            if (!editingTextLayer) return null;
            return (
              <InlineTextEditor
                key={JSON.stringify([document.id, page.id, editingTextLayer.id])}
                layer={editingTextLayer}
                canvasWidth={canvasWidth}
                canvasHeight={canvasHeight}
                canvasTopOffset={canvasVerticalOffset}
                canvasLeftOffset={canvasHorizontalOffset}
                screenWidth={screenWidth}
                screenHeight={screenHeight}
                onCommit={(text, styleUpdates, fit) => {
                  commitTextEdit({
                    isDraft: !found,
                    layer: editingTextLayer,
                    text,
                    styleUpdates,
                    fit,
                    addLayer,
                    updateLayer,
                    removeLayer,
                  });
                }}
                onDismiss={() => setEditingTextLayerId(current => current === editingTextLayer.id ? null : current)}
              />
            );
          })()}
        </View>

        {/* Canvas loading overlay */}
        {(isLoadingSourceLook || isLoadingDraft) && (
          <View
            style={styles.canvasLoadingOverlay}
            pointerEvents="none"
            accessibilityLabel={isLoadingSourceLook ? t('look.canvas.loadingSourceLook') : t('look.canvas.loadingDraft')}
            accessibilityLiveRegion="polite"
          >
            <ActivityIndicator size="small" color={colors.textSecondary} />
          </View>
        )}

        {draftError && !isLoadingDraft && (
          <View style={[styles.sourceLookErrorBanner, { backgroundColor: colors.surfaceAlt, marginTop: insets.top + TOP_BAR_HEIGHT + Space.xs }]}
            accessibilityLiveRegion="polite">
            <Text style={[styles.sourceLookErrorText, { color: colors.dangerText }]}>{draftError}</Text>
            {onRetryDraft && (
              <AnimatedPressable onPress={onRetryDraft}
                style={{
                  // This text action is a full-width banner control, so grow
                  // its drawn row rather than borrowing space with hitSlop.
                  minHeight: Control.row,
                  justifyContent: 'center',
                }}
                accessibilityRole="button" accessibilityLabel={t('composer.draftRetry')}
                accessibilityHint={t('look.canvas.retryDraftHint')}>
                <Text style={[styles.sourceLookErrorRetry, { color: colors.dangerText }]}>{t('common:buttons.retry')}</Text>
              </AnimatedPressable>
            )}
          </View>
        )}

        {/* Source look error banner — minimal, one line + retry button */}
        {sourceLookError && !isLoadingSourceLook && (
          <View style={[styles.sourceLookErrorBanner, { backgroundColor: colors.surfaceAlt, marginTop: insets.top + TOP_BAR_HEIGHT + Space.xs }]}
            accessibilityLiveRegion="polite">
            <Text style={[styles.sourceLookErrorText, { color: colors.dangerText }]}>
              {t('look.canvas.sourceError')}
            </Text>
            <AnimatedPressable
              onPress={handleRetrySourceLook}
              hitSlop={HitSlop.around(21)}
              accessibilityLabel={t('look.canvas.retrySourceA11y')}
              accessibilityHint={t('look.canvas.retrySourceHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.sourceLookErrorRetry, { color: colors.dangerText }]}>
                {t('common:buttons.retry')}
              </Text>
            </AnimatedPressable>
          </View>
        )}

        {/* Canvas dim overlay — emphasises selected layers in multi-select */}
        {multiSelectMode && !layoutPreviewPage && (
          <View style={styles.canvasDimOverlay} pointerEvents="none" />
        )}
      </View>
    </>
  );
}
