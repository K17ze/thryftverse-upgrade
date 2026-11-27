/**
 * PosterCanvasStage — the gesture-wrapped frame canvas region of the
 * Poster composer.
 *
 * Extracted from PosterComposerScreen (pure extraction — no visual or
 * behavioral change). Owns the frame-swipe GestureDetector, the
 * CreatorCanvas, the drag-to-trash overlay, the multi-select dim overlay,
 * the floating layer menu, the filter HUD pill, the in-place text editor,
 * and the loading / empty / error / safe-zone overlays. Presentational
 * only: all state, gestures, shared values and callbacks arrive as props.
 */
import {
  Control,
  HitSlop,
  Space } from '../../../theme/designTokens';
import React from 'react';
import type { MultiDragCommit } from '../../shared/useMultiSelect';
import {
  View,
  Text,
  ActivityIndicator,
  type ViewStyle,
  type TextStyle,
} from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import Reanimated, {
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import type { RouteProp } from '@react-navigation/native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import type { ThemeColors } from '../../../theme/ThemeContext';
import { ScrimChrome } from '../../shared/scrimChrome';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { posterDraftExportSignal, useProgressSignal } from '../../export/progressSignal';
import { ExportProgressBar } from '../../export/ExportProgress';
import { requestPosterMediaIntake } from './posterMediaIntake';
import { CreatorCanvas, isFullBleedMediaLayer, type VideoPlayerRef } from '../../canvas/CreatorCanvas';
import { useLayerPinning } from '../../canvas/useLayerPinning';
import { promoteCanvasLayerSelection } from '../../core/a11y/CanvasAccessibilityLabels';
import { InlineTextEditor } from '../../tools/text/InlineTextEditor';
import { buildPosterTextLayer } from '../../canvas/buildPosterTextLayer';
import { commitTextEdit, type TextLayer } from '../../core/projectStore/composition';
import { TrashZone } from '../../surfaces/TrashZone';
import { LayerFloatingMenu, type LayerFloatingMenuAction } from '../../controls/LayerFloatingMenu';
import { safeZoneInsets } from '../../shared/safeZone';
import type { CreatorDocument, CreatorLayer, CreatorPage } from '../../core/projectStore/composition';
import type { PlaybackClock, PlaybackState, ProjectedClip } from '../../core/playback';
import {
  TransitionStage,
  transitionNodeStyle,
} from '../transitions/engine/TransitionStage';
import type { ActiveTransition } from '../../core/playback/transitionTiming';
import type { RootStackParamList } from '../../../navigation/types';
import type { useHaptic } from '../../../hooks/useHaptic';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Types ────────────────────────────────────────────────────────────

/**
 * The haptic engine returned by useHaptic.
 */
type Haptic = ReturnType<typeof useHaptic>;

/**
 * Bottom lift for the export-in-progress chip — clears the ~72pt tool
 * rail plus a small gap so the chip reads as floating chrome, not part
 * of the rail. Added to `insets.bottom` at the render site.
 */
const EXPORT_CHIP_LIFT = 84;

/**
 * The subset of the screen's StyleSheet styles the canvas stage renders.
 * The parent passes its full `styles` object; only these keys are read.
 */
export interface PosterCanvasStageStyles {
  canvasStage: ViewStyle;
  canvasDimOverlay: ViewStyle;
  filterHudPill: ViewStyle;
  filterHudText: TextStyle;
  canvasLoadingOverlay: ViewStyle;
  canvasLoadingPill: ViewStyle;
  canvasLoadingText: TextStyle;
  canvasEmptyHint: ViewStyle;
  canvasEmptyHintTitle: TextStyle;
  canvasEmptyHintSubtitle: TextStyle;
  canvasEmptyCta: ViewStyle;
  canvasEmptyCtaText: TextStyle;
  canvasErrorOverlay: ViewStyle;
  canvasErrorTitle: TextStyle;
  canvasErrorSubtitle: TextStyle;
  canvasErrorRetry: ViewStyle;
  canvasErrorRetryText: TextStyle;
  canvasExportChipWrap: ViewStyle;
  safeZoneOverlay: ViewStyle;
  safeZoneTop: ViewStyle;
  safeZoneBottom: ViewStyle;
  safeZoneContent: ViewStyle;
}

export interface PosterCanvasStageProps {
  /** Frame-swipe pan gesture (horizontal frame nav / swipe-to-filter). */
  frameSwipeGesture: PanGesture;
  /** Screen styles (the parent's full createStyles() object). */
  styles: PosterCanvasStageStyles;
  /** Theme colors. */
  colors: ThemeColors;
  /** Safe-area insets (filter HUD offset, safe-zone guides). */
  insets: EdgeInsets;
  /** The composition document. */
  document: CreatorDocument;
  /** The active page being edited. */
  page: CreatorPage;
  /** Authored canvas geometry (immutable 9:16 aspect for posters). */
  canvasWidth: number;
  canvasHeight: number;
  /** Vertical letterbox offset of the authored canvas within the viewport. */
  canvasVerticalOffset: number;
  canvasHorizontalOffset: number;
  screenWidth: number;
  screenHeight: number;
  selectedLayerId: string | null;
  selectedLayerIds: string[];
  selectedLayer: CreatorLayer | null;
  multiSelectMode: boolean;
  /** Haptic engine for canvas feedback. */
  haptic: Haptic;
  handleLayerPress: (layerId: string) => void;
  handleCanvasPress: () => void;
  commitLayerTransform: (id: string, updates: Partial<CreatorLayer>, label: string) => void;
  /** Opens the layer-type-mapped editor (picker-mapped stickers reopen
   *  their picker, media opens crop/replace). From usePosterLayerEditFlow. */
  handleEditLayer: (layer: CreatorLayer) => void;
  handleOverlapCycle: (layerId: string) => void;
  setEditingTextLayerId: React.Dispatch<React.SetStateAction<string | null>>;
  setMultiSelectMode: (active: boolean) => void;
  selectLayers: (ids: string[] | null) => void;
  handleMultiDragStart: () => void;
  handleMultiDragCommit: MultiDragCommit;
  removeLayer: (id: string) => void;
  /** The single playback clock driving temporal layers. */
  playbackClock: PlaybackClock;
  /** Playback snapshot (currentTimeMs drives clip-relative layer state). */
  playbackState: PlaybackState;
  /** The active page transition inside its window — composited over the
   *  canvas when the playhead is in the source page's tail. */
  activeTransition?: ActiveTransition | null;
  /** The clip under the playhead (freeze preview, timed overlays). */
  canvasActiveClip: ProjectedClip | null;
  /** The incoming page's clip during a transition window — the B side of
   *  the composite plays its head through the blend (xfade semantics:
   *  the window consumes the incoming head, so B advances 0→duration
   *  inside the overlap, not a static start state). */
  transitionIncomingClip?: ProjectedClip | null;
  /** Populated by the canvas with the active video layer's player. */
  videoPlayerRef: React.MutableRefObject<VideoPlayerRef | null>;
  /** 1 while a layer manipulation gesture is active (drives chrome fade + trash zone). */
  manipulationActiveSV: SharedValue<number>;
  setIsManipulating: (active: boolean) => void;
  /** 1 while the dragged layer's center is inside the trash zone. */
  isInTrashZoneSV: SharedValue<number>;
  /** Long-press compare-to-original toggle. */
  compareOriginal: boolean;
  setCompareOriginal: (active: boolean) => void;
  /** Floating layer action bubble state. */
  floatingMenuVisible: boolean;
  isManipulating: boolean;
  floatingMenuActions: LayerFloatingMenuAction[];
  floatingMenuPos: { x: number; y: number };
  /** Swipe-to-filter HUD (Instagram/Snapchat pattern). */
  filterHudName: string | null;
  filterHudAnimatedStyle: ReturnType<typeof useAnimatedStyle>;
  /** In-place text editing target — also the draft id for a new caption. */
  editingTextLayerId: string | null;
  updateLayer: (id: string, updates: Partial<CreatorLayer>, label?: string) => void;
  /** Commits a confirmed draft caption as a new layer. */
  addLayer: (layer: CreatorLayer) => void;
  /** Draft loading / error / empty states. */
  isLoadingDraft: boolean;
  hasContent: boolean;
  draftError: string | null;
  entryComplete: boolean;
  /** Route params (draftId/sourceDocumentId) for the error retry action. */
  route: RouteProp<RootStackParamList, 'CreatorStudio'>;
  retryDraftLoad: (id: string) => void;
  /** Safe-zone overlay toggle (advanced, behind More). */
  showSafeZone: boolean;
  /**
   * Draft export render-in-progress — shows a non-blocking scrim chip
   * above the tool rail while the frame renders/saves. Failure still
   * surfaces through the export hook's named toast copy.
   */
  isExportingDraft?: boolean;
}

export function PosterCanvasStage({
  frameSwipeGesture,
  styles,
  colors,
  insets,
  document,
  page,
  canvasWidth,
  canvasHeight,
  canvasVerticalOffset,
  canvasHorizontalOffset,
  screenWidth,
  screenHeight,
  selectedLayerId,
  selectedLayerIds,
  selectedLayer,
  multiSelectMode,
  haptic,
  handleLayerPress,
  handleCanvasPress,
  commitLayerTransform,
  handleEditLayer,
  handleOverlapCycle,
  setEditingTextLayerId,
  setMultiSelectMode,
  selectLayers,
  handleMultiDragStart,
  handleMultiDragCommit,
  removeLayer,
  playbackClock,
  playbackState,
  activeTransition,
  canvasActiveClip,
  transitionIncomingClip,
  videoPlayerRef,
  manipulationActiveSV,
  setIsManipulating,
  isInTrashZoneSV,
  compareOriginal,
  setCompareOriginal,
  floatingMenuVisible,
  isManipulating,
  floatingMenuActions,
  floatingMenuPos,
  filterHudName,
  filterHudAnimatedStyle,
  editingTextLayerId,
  updateLayer,
  addLayer,
  isLoadingDraft,
  hasContent,
  draftError,
  entryComplete,
  route,
  retryDraftLoad,
  showSafeZone,
  isExportingDraft,
}: PosterCanvasStageProps) {
  const { t } = useAppTranslation('creator');
  // Draft-export progress reaches this chip through the shared signal —
  // usePosterDraftExport lives three surfaces up and the intermediate
  // chrome cannot grow a prop for it. `null` = the phase is still
  // indeterminate (gate, permission, prepare); a number is real 0..1
  // pipeline progress and flips the chip to determinate.
  const exportSignal = useProgressSignal(posterDraftExportSignal);
  const exportPct = exportSignal.active ? exportSignal.progress : null;
  // An editingTextLayerId with no committed layer is a caption DRAFT —
  // the editor renders from this template and nothing enters the document
  // (or history) until the user types and confirms.
  const draftTextLayer = React.useMemo<TextLayer | null>(() => (
    editingTextLayerId && !page?.layers.some((l) => l.id === editingTextLayerId)
      ? ({ ...buildPosterTextLayer(), id: editingTextLayerId } as TextLayer)
      : null
  ), [editingTextLayerId, page]);
  // While the inline editor is open, blank the text layer's canvas
  // content — otherwise the committed layer AND the editor render the
  // same text at the same spot (double text / ghosting).
  const layerContentOverrides = React.useMemo<ReadonlyMap<string, React.ReactNode> | undefined>(() => {
    if (!editingTextLayerId || draftTextLayer) return undefined;
    return new Map<string, React.ReactNode>([[editingTextLayerId, null]]);
  }, [editingTextLayerId, draftTextLayer]);
  // ── Page transition composite ────────────────────────────────────────
  // While the playhead sits inside the outgoing page's tail window
  // (computeActiveTransition — same clock, same xfade boundary semantics),
  // the outgoing page keeps rendering under spec.a's transform and the
  // incoming page composites on top under spec.b. The guard pins the
  // composite to the boundary's source page so a playhead parked inside a
  // different boundary never composites the wrong pair.
  const transitionForPage =
    activeTransition && document.pages[activeTransition.fromPageIndex]?.id === page?.id
      ? activeTransition
      : null;
  const transitionToPage = transitionForPage
    ? document.pages[transitionForPage.toPageIndex]
    : undefined;

  // ── Object pinning (Snap press-and-hold grammar) ──────────────────
  // "Pin to object" in the floating menu arms the selected layer; its
  // next drag hit-tests siblings on the UI thread and commits
  // layer.pin + the resolved transform in one update. The clip-relative
  // clock mirrors CreatorCanvas's clipTimeMs so the anchor resolves
  // against the same animated pose the user sees.
  const pinClipTimeMs = canvasActiveClip
    ? Math.max(0, Math.min(playbackState.currentTimeMs - canvasActiveClip.timelineStartMs, canvasActiveClip.durationMs))
    : playbackState.currentTimeMs;
  const pinning = useLayerPinning({
    page,
    canvasWidth,
    canvasHeight,
    clipTimeMs: pinClipTimeMs,
    pageDurationMs: page?.durationMs,
    updateLayer,
    haptic,
  });
  // The full-bleed base media is the canvas surface — it is never a pin
  // source (its gestures are canvas chrome, not layer manipulation).
  const pinMenuLayer = selectedLayer && !isFullBleedMediaLayer(selectedLayer) ? selectedLayer : null;
  const pinMenuActions = pinning.pinMenuActions(pinMenuLayer);
  const handleAccessibilityLayerSelect = React.useCallback((layerId: string) => {
    selectLayers(promoteCanvasLayerSelection(selectedLayerIds, layerId));
  }, [selectLayers, selectedLayerIds]);
  return (
    <GestureDetector gesture={frameSwipeGesture}>
      <View style={styles.canvasStage}>
        <View style={{ position: 'absolute', top: canvasVerticalOffset, left: canvasHorizontalOffset, width: canvasWidth }}>
          <View style={[{ width: canvasWidth, height: canvasHeight },
            transitionForPage
              ? transitionNodeStyle(transitionForPage.spec.a, canvasWidth, canvasHeight)
              : undefined]}>
          <CreatorCanvas
            document={document}
            page={page}
            canvasWidth={canvasWidth}
            canvasHeight={canvasHeight}
            mode="edit"
            selectedLayerId={selectedLayerId}
            selectedLayerIds={selectedLayerIds}
            onLayerPress={handleLayerPress}
            onAccessibilityLayerSelect={handleAccessibilityLayerSelect}
            onCanvasPress={handleCanvasPress}
            layerContentOverrides={layerContentOverrides}
            onLayerTransformChange={(layerId, updates) => commitLayerTransform(layerId, updates, t('history.transformLayer'))}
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
              // stickers reopen their picker, media opens crop/replace.
              // handleEditLayer no-ops on types without an editor.
              handleEditLayer(l);
            }}
            onLayerLongPress={(layerId) => {
              // Long-press enters multi-select mode and selects the layer —
              // same grammar as the Look composer (Snapchat/IG pattern).
              // The layers sheet stays reachable via the rail's Layers tool.
              if (!multiSelectMode) {
                haptic.medium();
                setMultiSelectMode(true);
                selectLayers([layerId]);
              }
            }}
            onMultiDragStart={handleMultiDragStart}
            onMultiDragCommit={handleMultiDragCommit}
            onLayerDelete={removeLayer}
            onTrashZoneEnter={() => {
              // Medium haptic when the dragged layer enters the trash
              // zone — "you're about to delete" feedback.
              haptic.medium();
            }}
            playbackClock={playbackClock}
            currentTimeMs={playbackState.currentTimeMs}
            activeClip={canvasActiveClip}
            videoPlayerRef={videoPlayerRef}
            manipulationActiveSV={manipulationActiveSV}
            onManipulationChange={setIsManipulating}
            isInTrashZoneSV={isInTrashZoneSV}
            compareOriginal={compareOriginal}
            onCanvasLongPress={() => {
              // The base media's hold arrives here too (the full-bleed
              // layer IS the canvas). Compare whenever a media layer
              // with effects is in play — the selected one, else the
              // page's full-bleed base media being held.
              const candidate = selectedLayer?.type === 'media'
                ? selectedLayer
                : page?.layers.find((l) => l.type === 'media' && l.width >= 1 && l.height >= 1) ?? null;
              if (candidate?.type === 'media' && (candidate.payload.effects?.length ?? 0) > 0) {
                setCompareOriginal(true);
                haptic.light();
              }
            }}
            onCanvasLongPressEnd={() => setCompareOriginal(false)}
            pinArmedLayerId={pinning.pinArmedLayerId}
            onPinCommit={pinning.handlePinCommit}
            onPinDisarm={pinning.disarmPin}
          />
          </View>
          {/* ── Incoming-page composite — the transition window's B side.
              The window overlaps the two clips' folded spans, so B's
              content clock is the same absolute timeline time the canvas
              uses — B advances through its head during the blend, the
              exact frames xfade consumes (no clock → video layers play
              muted-looping, temporal layers evaluate at the playhead's
              absolute position). All views inside TransitionStage are
              pointerEvents=none, so layer gestures keep working through
              the composite. */}
          {transitionForPage && transitionToPage && (
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} pointerEvents="none">
              <TransitionStage
                spec={transitionForPage.spec}
                width={canvasWidth}
                height={canvasHeight}
                b={
                  <CreatorCanvas
                    document={document}
                    page={transitionToPage}
                    canvasWidth={canvasWidth}
                    canvasHeight={canvasHeight}
                    mode="edit"
                    interactionEnabled={false}
                    currentTimeMs={playbackState.currentTimeMs}
                    activeClip={transitionIncomingClip ?? null}
                  />
                }
              />
            </View>
          )}
          {/* Drag-to-trash overlay — fades in during layer drag, highlights
              when the dragged layer enters the bottom zone. Visual-only. */}
          <TrashZone
            manipulationActiveSV={manipulationActiveSV}
            isInTrashZoneSV={isInTrashZoneSV}
          />
        </View>

        {/* Canvas dim overlay — emphasises selected layers in multi-select */}
        {multiSelectMode && (
          <View style={styles.canvasDimOverlay} pointerEvents="none" />
        )}

        {/* Floating layer actions — z-order/duplicate/lock/delete bubble
            anchored above the selected layer (Look parity). Hidden during
            active manipulation so it doesn't float over a live drag. */}
        <LayerFloatingMenu
          visible={floatingMenuVisible && !isManipulating}
          actions={[...floatingMenuActions, ...pinMenuActions]}
          x={floatingMenuPos.x}
          y={floatingMenuPos.y}
          bounds={{ width: screenWidth, height: canvasVerticalOffset + canvasHeight }}
        />

        {/* ── Filter HUD pill (Instagram/Snapchat swipe-to-filter indicator) ── */}
        {filterHudName && (
          <Reanimated.View
            style={[styles.filterHudPill, filterHudAnimatedStyle, { top: insets.top + 64 }]}
            pointerEvents="none"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            <Text style={styles.filterHudText}>{filterHudName}</Text>
          </Reanimated.View>
        )}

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

        {/* Canvas loading overlay */}
        {isLoadingDraft && (
          <View style={styles.canvasLoadingOverlay} pointerEvents="none">
            {/* Scrim chip — the pill floats over media in a dark room, not
                on a themed surface that flips light/dark. */}
            <View style={[styles.canvasLoadingPill, { backgroundColor: ScrimChrome.chip }]}>
              <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
              <Text style={[styles.canvasLoadingText, { color: colors.scrimTextPrimary }]}>{t('composer.loading')}</Text>
            </View>
          </View>
        )}

        {/* Export render-in-progress — a quiet scrim chip floating above
            the bottom rail. Non-blocking (pointerEvents="none"): the user
            can keep editing while the frame renders; completion and
            failure are announced by toast. Once the pipeline reports real
            0..1 progress the chip goes determinate — bar + percent replace
            the spinner because the number IS the activity signal. */}
        {isExportingDraft && (
          <View
            style={[styles.canvasExportChipWrap, { bottom: insets.bottom + EXPORT_CHIP_LIFT }]}
            pointerEvents="none"
            accessibilityLiveRegion="polite"
            accessibilityLabel={
              exportPct != null
                ? t('composer.exportingProgress', { pct: Math.round(exportPct * 100) })
                : t('composer.exportingA11y')
            }
          >
            {exportPct != null ? (
              <View style={[styles.canvasLoadingPill, {
                backgroundColor: ScrimChrome.chip,
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: Space.xs,
                minWidth: 168,
                paddingVertical: Space.sm,
              }]}>
                <Text style={[styles.canvasLoadingText, { color: colors.scrimTextPrimary, textAlign: 'center' }]}>
                  {t('composer.exportingProgress', { pct: Math.round(exportPct * 100) })}
                </Text>
                <ExportProgressBar
                  progress={exportPct}
                  trackColor={ScrimChrome.inactiveTrack}
                  fillColor={colors.scrimTextPrimary}
                  accessibilityLabel={t('composer.exportingA11y')}
                />
              </View>
            ) : (
              <View style={[styles.canvasLoadingPill, { backgroundColor: ScrimChrome.chip }]}>
                <ActivityIndicator size="small" color={colors.scrimTextPrimary} />
                <Text style={[styles.canvasLoadingText, { color: colors.scrimTextPrimary }]}>{t('composer.exporting')}</Text>
              </View>
            )}
          </View>
        )}

        {/* Empty frame hint — authored two-line empty state with ONE
            truthful primary action. The CTA publishes a media-intake
            request; usePosterLayerEditFlow owns setPickerMode and opens
            the same 'media' picker the timeline empty dock uses.
            box-none keeps the hint text non-interactive while the button
            alone takes touches. */}
        {!hasContent && !isLoadingDraft && !draftError && entryComplete && !selectedLayer && (
          <View style={styles.canvasEmptyHint} pointerEvents="box-none">
            <Text style={[styles.canvasEmptyHintTitle, { color: colors.scrimTextSecondary }]}>
              {t('composer.addMedia')}
            </Text>
            <Text style={styles.canvasEmptyHintSubtitle}>
              {t('composer.addMediaSubtitle')}
            </Text>
            <AnimatedPressable
              onPress={() => { haptic.light(); requestPosterMediaIntake(); }}
              style={styles.canvasEmptyCta}
              accessibilityLabel={t('composer.addMedia')}
              accessibilityHint={t('composer.addMediaHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.canvasEmptyCtaText, { color: colors.brand }]}>
                {t('composer.add')}
              </Text>
            </AnimatedPressable>
          </View>
        )}

        {/* Draft load error overlay — visible when loading failed */}
        {!isLoadingDraft && draftError && (
          <View style={styles.canvasErrorOverlay}>
            <AppIcon name="alert" size="xl" color="dangerText" decorative />
            <Text style={[styles.canvasErrorTitle, { color: colors.scrimTextPrimary }]}>
              {t('composer.draftErrorTitle')}
            </Text>
            <Text style={[styles.canvasErrorSubtitle, { color: colors.scrimTextSecondary }]}>
              {draftError}
            </Text>
            <AnimatedPressable
              onPress={() => {
                const id = route.params?.draftId ?? route.params?.sourceDocumentId;
                if (id) retryDraftLoad(id);
              }}
              style={styles.canvasErrorRetry}
              hitSlop={HitSlop.around(Control.hit)}
              accessibilityLabel={t('composer.draftRetry')}
              accessibilityHint={t('composer.draftRetryHint')}
              accessibilityRole="button"
            >
              <Text style={[styles.canvasErrorRetryText, { color: colors.brand }]}>
                {t('common:buttons.retry')}
              </Text>
            </AnimatedPressable>
          </View>
        )}

        {/* Safe zone overlay (advanced — behind More) */}
        {showSafeZone && (
          <View style={styles.safeZoneOverlay} pointerEvents="none">
            <View style={[styles.safeZoneTop, { top: 0, height: safeZoneInsets(insets).top }]} />
            <View style={[styles.safeZoneBottom, { bottom: 0, height: safeZoneInsets(insets).bottom }]} />
            <View style={[styles.safeZoneContent, { top: safeZoneInsets(insets).top, bottom: safeZoneInsets(insets).bottom }]} />
          </View>
        )}
      </View>
    </GestureDetector>
  );
}
