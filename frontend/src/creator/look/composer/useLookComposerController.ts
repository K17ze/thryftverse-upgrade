/**
 * useLookComposerController — composition root for the Look composer's
 * state, handlers, and derived data.
 *
 * Extracted from LookComposerScreen — pure relocation, no changes.
 * Calls the domain hooks in exactly the order their contents originally
 * appeared in LookComposerInner (hook call order preserved) and returns
 * a flat bag consumed by LookComposerWorkspace.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useToast } from '../../../context/ToastContext';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { useHaptic } from '../../../hooks/useHaptic';
import type { NativeStackNavigationProp, RootStackParamList } from '../../../navigation/types';
import { useCreator, type CreatorContextValue } from '../../core/session/CreatorContext';
import type { VideoPlayerRef } from '../../canvas/CreatorCanvas';
import { editorDockHeightLimit, useEditorCanvasViewport } from '../../shared/useEditorCanvasViewport';
import { TOP_BAR_HEIGHT } from '../../shared/safeZone';
import { useMultiSelect } from '../../shared/useMultiSelect';
import { useLookEffects } from '../useLookEffects';
import { useLookComposerState } from './useLookComposerState';
import { useLookSourceLoader } from './useLookSourceLoader';
import { useLookBackGuard } from './useLookBackGuard';
import { useLookMultiSelectActions } from './useLookMultiSelectActions';
import { useLookSurfaceDismiss } from './useLookSurfaceDismiss';
import { useLookSelectionHandlers } from './useLookSelectionHandlers';
import { useLookFloatingMenu } from './useLookFloatingMenu';
import { useLookChromeFade } from './useLookChromeFade';
import { useLookEntryTransition } from './useLookEntryTransition';
import { useLookObjectActions } from './useLookObjectActions';
import { useLookSurfaceActions } from './useLookSurfaceActions';
import { useLookTextActions } from './useLookTextActions';
import { useLookToolGroups } from './useLookToolGroups';
import { useLookDraftExport } from './useLookDraftExport';
import type { ExportQuality } from '../../export/ExportQualityPicker';
import { useLookVideoSave } from './useLookVideoSave';
import { buildLookGlobalOverflow } from './lookGlobalOverflow';
import { useLookLayoutState } from './useLookLayoutState';

type LookComposerRouteProp = RouteProp<RootStackParamList, 'CreatorStudio'>;
type LookComposerNavProp = NativeStackNavigationProp<RootStackParamList, 'CreatorStudio'>;

export function useLookComposerController({ openEntry }: { openEntry?: boolean } = {}) {
  const navigation = useNavigation<LookComposerNavProp>();
  const route = useRoute<LookComposerRouteProp>();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const insets = useSafeAreaInsets();
  const haptic = useHaptic();
  const { show } = useToast();
  const creator: CreatorContextValue = useCreator();

  // Sheet / overlay state machine + local UI state.
  const cs = useLookComposerState({
    openTemplates: route.params?.openTemplates,
    startBlank: route.params?.startBlank });

  const sourceDocumentId = route.params?.sourceDocumentId;
  const sourceMode = route.params?.sourceMode ?? 'edit';
  const source = useLookSourceLoader({
    sourceDocumentId,
    sourceMode,
    draftId: route.params?.draftId,
    templateId: route.params?.templateId,
    setDocument: creator.setDocument,
    setEditingLookId: cs.setEditingLookId,
    setIsLoadingSourceLook: cs.setIsLoadingSourceLook,
    setSourceLookError: cs.setSourceLookError,
    setSourceLookRetryNonce: cs.setSourceLookRetryNonce,
    sourceLookRetryNonce: cs.sourceLookRetryNonce });

  // Show entry screen when document is empty and not loading. The
  // `openEntry` route intent (Create tab / CreateCamera redirect) forces
  // the entry overlay even when the document already has content; once
  // entry completes the cs.entryComplete latch consumes it, so the
  // sticky param cannot re-show the overlay.
  // A pending route seed counts as content — the localize hop is async,
  // so document.pages is still empty while the copy is in flight and the
  // entry overlay would otherwise flash over media that is about to land.
  const hasContent = creator.document.pages.some((p) => p.layers.length > 0)
    || creator.entryMediaSeeding;
  const openEntryIntent = openEntry ?? Boolean(route.params?.openEntry);
  const showEntryScreen = !cs.entryComplete && (openEntryIntent || !hasContent) && !creator.isLoadingDraft && !cs.isLoadingSourceLook;

  const page = creator.document.pages[0]; // Look is always single-page

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();

  // ── Canvas geometry ──────────────────────────────────────────────────
  // The authored coordinate space is always the document's canvas aspect
  // ratio (4:5 for looks). The edit surface letterboxes around this
  // authored space — it never mutates the document geometry to match the
  // physical screen. Full-bleed media is achieved by the media layer's
  // contentFit="cover" filling the authored canvas, not by changing the
  // canvas dimensions. This ensures editor, viewer, thumbnail, and export
  // all use the same coordinate space.
  const topClearance = insets.top + TOP_BAR_HEIGHT;
  const maxDockHeight = editorDockHeightLimit(screenHeight, topClearance, insets.bottom);
  const { frame: canvasViewport, onDockLayout } = useEditorCanvasViewport({
    width: screenWidth, height: screenHeight, aspectRatio: creator.document.canvas.aspectRatio,
    topClearance, bottomInset: insets.bottom, bottomSurface: cs.bottomSurface,
    estimatedDockHeight: cs.bottomSurface === 'tools' ? 112 : Math.min(maxDockHeight, 300),
  });
  const canvasWidth = canvasViewport?.width ?? 0;
  const canvasHeight = canvasViewport?.height ?? 0;
  const canvasVerticalOffset = canvasViewport?.top ?? 0;
  const canvasHorizontalOffset = canvasViewport?.left ?? 0;

  // Truthful back + autosave, then the shared surface-dismiss cascade,
  // then canvas/selection handlers — in the original declaration order.
  const back = useLookBackGuard({ cs, creator, navigation });
  const multiActions = useLookMultiSelectActions({ cs, creator, haptic });
  useLookSurfaceDismiss({
    cs,
    creator,
    exitMultiSelect: multiActions.exitMultiSelect,
    handleMultiDelete: multiActions.handleMultiDelete,
    handleBack: back.handleBack });
  const selection = useLookSelectionHandlers({
    cs,
    creator,
    haptic,
    exitMultiSelect: multiActions.exitMultiSelect });

  const selectedLayer = page?.layers.find((l) => l.id === creator.selectedLayerId) ?? null;

  const floating = useLookFloatingMenu({
    cs,
    creator,
    selectedLayer,
    canvasWidth,
    canvasHeight,
    canvasVerticalOffset,
    canvasHorizontalOffset,
    haptic });

  const chrome = useLookChromeFade();
  const entry = useLookEntryTransition({
    cs,
    creator,
    navigation,
    canvasWidth,
    canvasHeight,
    canvasVerticalOffset, canvasHorizontalOffset,
    screenWidth, screenHeight });

  // ── Review-surface landing action ──────────────────────────────────
  // Snap's preview preselects the plugin the verb implies (tap-to-caption
  // opens CAPTION; Send To preloads SEND). The review overlay forwards the
  // verb through entry, and the composer lands on the matching surface:
  // 'caption' opens the text tool, 'send' opens the publish sheet.
  const { pendingEntryAction, clearEntryAction } = entry;
  useEffect(() => {
    if (!cs.entryComplete || !pendingEntryAction) return;
    clearEntryAction();
    if (pendingEntryAction === 'caption') {
      cs.setPickerMode('text');
    } else if (pendingEntryAction === 'send') {
      cs.setShowPublish(true);
    }
  }, [cs, pendingEntryAction, clearEntryAction]);

  const objectActions = useLookObjectActions({ cs, creator, haptic });
  const surfaceActions = useLookSurfaceActions({ cs, selectedLayer, haptic });

  // Effects sheet — derived state & handlers (extracted to useLookEffects)
  const effects = useLookEffects(selectedLayer, creator.updateLayer, creator.updateLayerLive);

  const textActions = useLookTextActions({
    cs,
    creator,
    selectedLayer,
    handleEditLayer: objectActions.handleEditLayer,
    haptic });

  // Multi-select operations (extracted to useLookMultiSelect)
  const multi = useMultiSelect(
    page,
    creator.selectedLayerIds,
    cs.multiSelectMode,
    {
      commitMultiLayerTransform: creator.commitMultiLayerTransform,
      bringSelectedToFront: creator.bringSelectedToFront,
      sendSelectedToBack: creator.sendSelectedToBack,
      toggleLayerInSelection: creator.toggleLayerInSelection,
      selectLayer: creator.selectLayer },
    haptic,
  );

  // Context-sensitive tool rail (extracted to lookToolRailConfig)
  const tools = useLookToolGroups({
    cs,
    creator,
    selectedLayer,
    objectActions,
    surfaceActions,
    textActions,
    multi,
    multiActions,
    effects });

  // The Look canvas has no playback clock — its video layer autoplays
  // (legacy shouldPlay). The canvas populates this ref with the live
  // expo-video player so export entry points can settle the preview
  // deterministically before export work begins
  // (`playbackController.pause` before `prepareExportData`).
  const videoPlayerRef = useRef<VideoPlayerRef | null>(null);
  const pausePlaybackForExport = useCallback(() => {
    try { videoPlayerRef.current?.pause(); } catch { /* player released */ }
  }, []);

  // Export tier (G7) — one choice feeds both the still-image draft export
  // and the on-device video save; the overflow menu's quality row writes it.
  const [exportQuality, setExportQuality] = useState<ExportQuality>('feed');

  const draft = useLookDraftExport({
    document: creator.document,
    page,
    haptic,
    show,
    pausePlayback: pausePlaybackForExport,
    quality: exportQuality });

  // Saving the edited video to the device. `canSaveVideo` is the same plan
  // the exporter itself runs, so the overflow item below is an offer the
  // pipeline has already accepted, not a guess about the frame.
  //
  // The sheet stays open while the encode runs — the row in it carries the
  // progress — and closes when the save settles so the outcome toast, which
  // lives below a native Modal, is actually readable.
  const { setShowOverflow } = cs;
  const closeOverflowWhenSaveSettles = useCallback(
    () => { setShowOverflow(false); },
    [setShowOverflow]);

  const videoSave = useLookVideoSave({
    document: creator.document,
    page,
    haptic,
    show,
    onSettled: closeOverflowWhenSaveSettles,
    pausePlayback: pausePlaybackForExport,
    quality: exportQuality });

  // Preupload (`exportSnapForPreupload`): the overflow sheet is the
  // surface that carries the save action — it stays open while the save
  // runs and reports its progress — so export preparation starts when the
  // sheet opens and the tap is then only the encode. warmUp is itself a
  // no-op for a frame the save offer already declined, so an open for a
  // different reason costs nothing.
  const warmUpVideoSave = videoSave.warmUp;
  useEffect(() => {
    if (cs.showOverflow) warmUpVideoSave();
  }, [cs.showOverflow, warmUpVideoSave]);

  const overflow = buildLookGlobalOverflow({
    cs,
    navigation,
    canExportDraft: draft.canExportDraft,
    handleExportDraftImage: draft.handleExportDraftImage,
    canSaveVideo: videoSave.canSaveVideo,
    videoSaveStatus: videoSave.state.status,
    videoSaveProgress: videoSave.state.progress,
    handleSaveVideo: videoSave.start,
    handleStopVideoSave: videoSave.stop,
    contextOverflowTools: tools.railModel.contract.overflow,
    railToolIds: tools.railModel.contract.cells.map((c) => c.id),
    t });
  const layout = useLookLayoutState({
    page,
    canvasWidth,
    canvasHeight,
    isLayoutPanelOpen: cs.bottomSurface === 'layout',
    applyLayerLayout: creator.applyLayerLayout,
    haptic });

  return {
    draftId: route.params?.draftId,
    sourceDocumentId: route.params?.sourceDocumentId,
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
    ...creator,
    ...cs,
    ...source,
    ...back,
    ...multiActions,
    ...selection,
    ...floating,
    ...chrome,
    ...entry,
    ...objectActions,
    ...surfaceActions,
    ...effects,
    ...textActions,
    ...multi,
    ...tools,
    ...draft,
    exportQuality,
    setExportQuality,
    canSaveVideo: videoSave.canSaveVideo,
    ...overflow,
    ...layout,
  };
}

export type LookComposerControllerResult = ReturnType<typeof useLookComposerController>;
