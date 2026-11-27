/**
 * DrawingWorkspace — full-screen freehand drawing canvas for the creator
 * department.
 *
 * Per spec 07_MEDIA_TOOLCHAIN: strokes are normalized 0–1 against the canvas
 * bounds so a DrawingDocument can be rendered at any resolution.
 *
 * PERFORMANCE ARCHITECTURE
 *   The active stroke is kept on the UI thread via Reanimated shared values.
 *   Points accumulate in a mutable ref (no O(n²) array copying) and a shared
 *   render-tick drives a throttled React state update for the live preview
 *   stroke only. The committed `strokes` array is updated ONCE, on gesture end
 *   — never point-by-point from JS at high frequency.
 *
 * RENDERING
 *   @shopify/react-native-skia is available in this project, so the canvas uses
 *   GPU-accelerated Skia paths with per-brush blend modes. A runtime
 *   availability guard prevents a hard crash if the native module is missing.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../../../components/common/AppIcon';
import { useTranslation } from 'react-i18next';
import { Space } from '../../../theme/designTokens';
import { Motion } from '../../../theme/motionTokens';
import { useAppTheme } from '../../../theme/ThemeContext';
import { ConfirmationSheet } from '../../../components/ConfirmationSheet';
import { AnimatedPressable } from '../../../components/AnimatedPressable';
import {
  DEFAULT_EMOJI_CHARACTER,
  DEFAULT_EMOJI_STAMP_JITTER,
  DEFAULT_EMOJI_STAMP_SIZE,
  DEFAULT_EMOJI_STAMP_SPACING,
} from '../../../../modules/thryft-media-export/src/drawingDefaults';
import {
  useCreatorColorHistory,
  toHexString,
  fromHexString,
  normalize } from '../../color/';
import type { CreatorColor } from '../../color/';
import type { BrushType, DrawingDocument, EmojiBrushConfig } from '../../core/projectStore/composition/drawingTypes';
import { brushSizeForType } from './DrawingBrushes';
import { skiaAvailable, probeSkiaAvailability, StrokePath, DoodleStrokePath, LiveStrokePath } from '../../core/drawing/drawingSkia';
import { BRUSH_LOOKS } from '../../../../modules/thryft-media-export/src/brushGraph';
import { DoodleClockContext, useCanvasDoodleClock } from '../../core/drawing/useDoodleClock';
import { useDrawingStrokes } from './useDrawingStrokes';
import { DrawingToolPanel } from './DrawingToolPanel';
import { DrawingCompositionStage, type DrawingScene } from './DrawingCompositionStage';
import { drawingInputTransform, fitDrawingViewport, type DrawLayer } from './drawingViewport';
import { drawingPresentation } from './drawingPresentation';
import { createDrawingWorkspaceStyles } from './drawingWorkspaceStyles';
import { DrawingWorkspaceHeader } from './DrawingWorkspaceHeader';
import type { DrawingPersistence } from './useDrawingPersistence';
import { useDrawingWorkspaceActions } from './useDrawingWorkspaceActions';
import { createDrawingMetrics } from './drawingMetrics';
import { CreatorAnalytics } from '../../shared/creatorAnalytics';

// ─────────────────────────────────────────────────────────────────────────────
// Constants
// ─────────────────────────────────────────────────────────────────────────────
interface DrawingWorkspaceProps {
  visible: boolean;
  onClose: () => void;
  onCommit: (drawing: DrawingDocument) => void;
  onCheckpoint: (drawing: DrawingDocument) => void;
  persistence: DrawingPersistence;
  canvasWidth: number;
  canvasHeight: number;
  scene: DrawingScene;
  layer: DrawLayer;
  commitEnabled?: boolean;
  initialDrawing?: DrawingDocument;
}

const SNAP_TIMING = { duration: Motion.duration.snapToGuide, easing: Motion.easing.entrance };

// ─────────────────────────────────────────────────────────────────────────────
// Main DrawingWorkspace
// ─────────────────────────────────────────────────────────────────────────────
export function DrawingWorkspace({
  visible,
  onClose,
  onCommit,
  onCheckpoint,
  persistence,
  canvasWidth,
  canvasHeight,
  scene, layer, initialDrawing, commitEnabled = true }: DrawingWorkspaceProps) {
  const { colors, isDark } = useAppTheme();
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const { t } = useTranslation('creator');
  const styles = useMemo(() => createDrawingWorkspaceStyles(colors), [colors]);

  const [skiaReady, setSkiaReady] = useState(skiaAvailable);
  const handleRetrySkia = useCallback(() => {
    setSkiaReady(probeSkiaAvailability());
  }, []);

  // ── Tool state ──
  const [brushType, setBrushType] = useState<BrushType>('pen');
  const lastDrawBrushRef = useRef<BrushType>('pen');
  // CreatorColor is the canonical color state (spec 04_COLOR_SYSTEM_ZERO_GAP §1).
  // brushColorHex is derived from it for the Skia renderer and DrawStrokeSchema.
  const [brushColorObj, setBrushColorObj] = useState<CreatorColor>(
    () => fromHexString(isDark ? '#FFFFFF' : '#000000') ?? { space: 'srgb', r: 0, g: 0, b: 0, a: 1 },
  );
  const brushColor = useMemo(() => toHexString(brushColorObj), [brushColorObj]);
  const [brushSize, setBrushSize] = useState<number>(8);
  const [brushOpacity, setBrushOpacity] = useState<number>(100);
  const [showColorPicker, setShowColorPicker] = useState<boolean>(true);
  const [showOverflow, setShowOverflow] = useState<boolean>(false);
  const [panelHeight, setPanelHeight] = useState<number>(0);
  const [topHeight, setTopHeight] = useState(0);
  const [stageBounds, setStageBounds] = useState({ width: 0, height: 0 });
  const viewport = useMemo(() => topHeight > 0 && panelHeight > 0
    ? fitDrawingViewport(stageBounds.width, stageBounds.height, scene.document.canvas.aspectRatio) : null,
  [stageBounds, topHeight, panelHeight, scene.document.canvas.aspectRatio]);
  const presentation = useMemo(() => drawingPresentation(layer, scene), [layer, scene]);
  const inputTransform = useMemo(() => viewport
    ? drawingInputTransform(presentation.frame, scene.document.canvas.aspectRatio, viewport.width) : undefined,
  [viewport, presentation.frame, scene.document.canvas.aspectRatio]);
  const canvasReady = skiaReady && !!viewport && commitEnabled;
  const drawingReady = canvasReady && !persistence.busy;
  const paintScale = inputTransform ? inputTransform.viewportScale * inputTransform.scale : 1;
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
    onConfirm: () => void;
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });

  // ── Emoji brush state ──
  const [emojiBrush, setEmojiBrush] = useState<EmojiBrushConfig>({
    emoji: DEFAULT_EMOJI_CHARACTER,
    size: DEFAULT_EMOJI_STAMP_SIZE,
    spacing: DEFAULT_EMOJI_STAMP_SPACING,
    // A brush the user is about to draw with starts unrotated. That is a different decision from the
    // range a stored stroke recovers to when it never declared one, which `drawingDefaults.ts` owns.
    rotation: 0,
    jitter: DEFAULT_EMOJI_STAMP_JITTER });

  // Recent color history (persisted via AsyncStorage, spec §4).
  const { recents, commitColor: commitRecentColor } = useCreatorColorHistory();
  const authoredEmojiBrush = useMemo(() => ({ ...emojiBrush, size: emojiBrush.size / paintScale,
    spacing: emojiBrush.spacing / paintScale }), [emojiBrush, paintScale]);

  // ── Per-session interaction metrics (Snap `drawTool*` counters) ──
  // Counters accumulate in a ref — analytics never crosses the stroke path.
  // The snapshot flushes once, when the workspace hides.
  const metrics = useRef(createDrawingMetrics()).current;
  const sessionStartRef = useRef(Date.now());

  // ── Stroke lifecycle + history (see useDrawingStrokes) ──
  const {
    strokes,
    canUndo,
    canRedo,
    liveStroke,
    liveMeta,
    livePathSV,
    drawGesture,
    handleUndo,
    handleRedo,
    handleClear: clearStrokes,
    resetStrokes, getSnapshot } = useDrawingStrokes({
    brushType,
    brushColor,
    brushSize: brushSize / paintScale,
    brushOpacity,
    emojiBrush: authoredEmojiBrush,
    inputTransform,
    enabled: drawingReady,
    initialStrokes: initialDrawing?.strokes,
    visible,
  });
  const strokesRef = useRef(strokes);
  strokesRef.current = strokes;

  // ── Panel entrance ──
  const panelTranslateY = useSharedValue(400);
  const panelOpacity = useSharedValue(0);
  const canvasOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      metrics.reset();
      sessionStartRef.current = Date.now();
      if (reduceMotion) {
        panelTranslateY.value = 0;
        panelOpacity.value = 1;
        canvasOpacity.value = 1;
      } else {
        panelTranslateY.value = withTiming(0, SNAP_TIMING);
        panelOpacity.value = withTiming(1, { duration: Motion.duration.normal });
        canvasOpacity.value = withTiming(1, { duration: Motion.duration.normal });
      }
    } else {
      panelTranslateY.value = 400;
      panelOpacity.value = 0;
      canvasOpacity.value = 0;
      // reset state when hidden
      resetStrokes();
      CreatorAnalytics.drawingSession(scene.document.type, {
        ...metrics.snapshot(),
        strokesDrawn: strokesRef.current.length,
        sessionDurationMs: Date.now() - sessionStartRef.current,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const panelStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: panelTranslateY.value }],
    opacity: panelOpacity.value }));

  const canvasStyle = useAnimatedStyle(() => ({
    opacity: canvasOpacity.value }));

  const confirmDiscard = useCallback(() => {
    setConfirmSheet({ visible: true, title: t('drawing.discardTitle'), message: t('drawing.discardMessage'),
      confirmLabel: t('drawing.discard'), variant: 'danger', onConfirm: onClose });
  }, [onClose, t]);
  const exit = useDrawingWorkspaceActions({ visible, ready: drawingReady, busy: persistence.busy,
    width: canvasWidth, height: canvasHeight, original: initialDrawing, getSnapshot,
    onClose, onCommit, confirmDiscard });

  const checkpointedStrokes = useRef(strokes);
  useEffect(() => {
    if (!visible) return;
    if (checkpointedStrokes.current === strokes) return;
    checkpointedStrokes.current = strokes;
    onCheckpoint({ strokes, width: canvasWidth, height: canvasHeight });
  }, [strokes, canvasWidth, canvasHeight, onCheckpoint, visible]);

  // ── Toolbar actions ──
  // Snap metrics: a button tap is counted even when nothing is undoable;
  // the undo itself is counted only when it restores state.
  const handleUndoTap = useCallback(() => {
    metrics.increment('drawToolUndoButtonTapCount');
    if (canUndo) {
      metrics.increment('drawToolUndoCount');
      handleUndo();
    }
  }, [metrics, canUndo, handleUndo]);
  const handleRedoTap = useCallback(() => {
    metrics.increment('drawToolRedoButtonTapCount');
    if (canRedo) {
      metrics.increment('drawToolRedoCount');
      handleRedo();
    }
  }, [metrics, canRedo, handleRedo]);
  const handleBrushSizeCommit = useCallback(() => {
    metrics.increment('brushResizeCount');
  }, [metrics]);
  const handleGradientPickCommit = useCallback(() => {
    metrics.increment('gradientBarColorPickCount');
  }, [metrics]);

  const handleClear = useCallback(() => {
    setShowOverflow(false);
    if (strokes.length === 0) return;
    setConfirmSheet({
      visible: true,
      title: t('drawing.clearTitle'),
      message: t('drawing.clearMessage'),
      confirmLabel: t('drawing.clear'),
      variant: 'danger',
      onConfirm: () => {
        metrics.increment('drawToolClearCount');
        clearStrokes();
      } });
  }, [strokes, clearStrokes, metrics, t]);

  const changeBrushType = useCallback((type: BrushType) => {
    setBrushType(type);
    setBrushSize((currentSize) => brushSizeForType(currentSize, type));
  }, []);

  // ── Color selection (CreatorColorPicker) ──
  // Transient change — updates the live color without creating a history entry.
  const handleColorChange = useCallback((color: CreatorColor) => {
    setBrushColorObj(color);
    if (brushType === 'eraser') changeBrushType('pen');
  }, [brushType, changeBrushType]);

  // Commit — updates color and adds to recent history.
  const handleColorCommit = useCallback((color: CreatorColor) => {
    const normalizedColor = normalize(color);
    setBrushColorObj(normalizedColor);
    commitRecentColor(normalizedColor);
    if (brushType === 'eraser') changeBrushType('pen');
  }, [brushType, changeBrushType, commitRecentColor]);

  const handleSelectBrush = useCallback((t: BrushType) => {
    changeBrushType(t);
    metrics.increment('brushSwitchCount');
    if (t !== 'eraser' && t !== 'emoji') {
      lastDrawBrushRef.current = t;
    }
  }, [changeBrushType, metrics]);

  const handleBrushTool = useCallback(() => {
    changeBrushType(lastDrawBrushRef.current);
  }, [changeBrushType]);

  const handleEraserTool = useCallback(() => {
    changeBrushType('eraser');
  }, [changeBrushType]);

  const handleColorTool = useCallback(() => {
    setShowColorPicker((v) => !v);
  }, []);
  const handleToggleOverflow = useCallback(() => setShowOverflow(value => !value), []);
  const toolbarProps = useMemo(() => ({ isDrawBrush: brushType !== 'eraser' && brushType !== 'emoji',
    eraserSelected: brushType === 'eraser', colorPickerSelected: showColorPicker && brushType !== 'emoji',
    undoDisabled: !canUndo, redoDisabled: !canRedo, overflowSelected: showOverflow,
    onBrushTool: handleBrushTool, onEraserTool: handleEraserTool, onColorTool: handleColorTool,
    onUndo: handleUndoTap, onRedo: handleRedoTap, onToggleOverflow: handleToggleOverflow }),
  [brushType, showColorPicker, canUndo, canRedo, showOverflow, handleBrushTool, handleEraserTool,
    handleColorTool, handleUndoTap, handleRedoTap, handleToggleOverflow]);
  const paletteProps = useMemo(() => ({ color: brushColorObj, onColorChange: handleColorChange,
    onColorCommit: handleColorCommit, recents, onCommitRecent: commitRecentColor,
    onGradientPickCommit: handleGradientPickCommit,
    accessibilityLabel: t('drawing.paletteBarA11y'), accessibilityHint: t('drawing.paletteBarHint') }),
  [brushColorObj, handleColorChange, handleColorCommit, recents, commitRecentColor, handleGradientPickCommit, t]);

  // ── Rendered strokes (committed) + live preview ──
  // One doodle clock per canvas drives every animated-doodle stroke via
  // context subscription — the workspace never re-renders on tick; only
  // the doodle strokes do. The interval runs only while an animated brush
  // is present (or selected).
  const hasDoodleStrokes = strokes.some((s) => !!BRUSH_LOOKS[s.brushType]?.animated);
  const doodleActive = visible && !reduceMotion
    && (hasDoodleStrokes || !!BRUSH_LOOKS[brushType]?.animated);
  const doodleClock = useCanvasDoodleClock(doodleActive);
  const committedPaths = useMemo(
    () =>
      strokes.map((s, i) => BRUSH_LOOKS[s.brushType]?.animated ? (
        <DoodleStrokePath key={`committed_${s.id}_${i}`} stroke={s} keyPrefix="committed" seed={i} layerWidth={canvasWidth} layerHeight={canvasHeight} />
      ) : (
        <StrokePath key={`committed_${s.id}_${i}`} stroke={s} keyPrefix="committed" seed={i} layerWidth={canvasWidth} layerHeight={canvasHeight} />
      )),
    [strokes],
  );

  // Stamp-laid-out brushes (emoji, marker, highlighter, chalk) and animated
  // doodles accumulate points on the JS thread, so their live stroke renders
  // through the same committed-stroke path — identical elements by
  // construction.
  const livePath = liveStroke ? (
    BRUSH_LOOKS[liveStroke.brushType]?.animated
      ? <DoodleStrokePath stroke={liveStroke} keyPrefix="live" seed={strokes.length} layerWidth={canvasWidth} layerHeight={canvasHeight} />
      : <StrokePath stroke={liveStroke} keyPrefix="live" seed={strokes.length} layerWidth={canvasWidth} layerHeight={canvasHeight} />
  ) : liveMeta ? (
    <LiveStrokePath meta={liveMeta} path={livePathSV} layerWidth={canvasWidth} layerHeight={canvasHeight} />
  ) : null;


  if (!visible) return null;

  return (
    <GestureHandlerRootView style={StyleSheet.absoluteFill}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
        <Reanimated.View style={[StyleSheet.absoluteFill, styles.canvasCenter,
          { top: topHeight, bottom: panelHeight }, canvasStyle]}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setStageBounds(previous => previous.width === width && previous.height === height ? previous : { width, height });
          }}>
          {canvasReady && viewport ? (
            <DoodleClockContext.Provider value={doodleClock}>
              <DrawingCompositionStage scene={scene} layer={presentation.frame} width={viewport.width} height={viewport.height}
                gesture={drawGesture}>{committedPaths}{livePath}</DrawingCompositionStage>
            </DoodleClockContext.Provider>
          ) : !commitEnabled ? <Text style={styles.fallbackText} accessibilityRole="alert">{t('drawing.changed')}</Text>
            : !skiaReady ? (
            <View style={styles.fallbackCanvas}>
              <Text style={styles.fallbackText} accessibilityRole="alert">{t('drawing.unavailable')}</Text>
              <AnimatedPressable onPress={handleRetrySkia} style={[styles.fallbackRetryBtn, { backgroundColor: colors.brand }]}
                accessibilityLabel={t('drawing.retry')} accessibilityHint={t('drawing.retryHint')} accessibilityRole="button">
                <Text style={[styles.fallbackRetryText, { color: colors.textInverse }]}>{t('drawing.retry')}</Text>
              </AnimatedPressable>
            </View>
          ) : <Text style={styles.fallbackText} accessibilityLiveRegion="polite">{t('drawing.preparing')}</Text>}
        </Reanimated.View>

        <DrawingWorkspaceHeader topInset={insets.top} ready={drawingReady && !exit.snapshotPending} hiddenPreview={presentation.hiddenPreview}
          snapshotPending={exit.snapshotPending} snapshotError={exit.snapshotError} onRetrySnapshot={exit.retrySnapshot}
          persistence={{ ...persistence, status: (liveMeta || liveStroke || checkpointedStrokes.current !== strokes) && persistence.status === 'saved' ? 'idle' : persistence.status }}
          onClose={exit.requestClose} onDone={exit.handleDone} onLayout={(event) => setTopHeight(event.nativeEvent.layout.height)} />

        <DrawingToolPanel busy={persistence.busy || exit.snapshotPending} brushType={brushType} brushColor={brushColor} brushSize={brushSize} brushOpacity={brushOpacity}
          setBrushSize={setBrushSize} setBrushOpacity={setBrushOpacity} onBrushSizeCommit={handleBrushSizeCommit} emojiBrush={emojiBrush} setEmojiBrush={setEmojiBrush}
          showColorPicker={showColorPicker} bottomInset={insets.bottom} panelStyle={panelStyle}
          toolbar={toolbarProps} palette={paletteProps} handleSelectBrush={handleSelectBrush}
          onLayout={(event) => setPanelHeight(event.nativeEvent.layout.height)} />



        {/* ── Overflow menu — Clear ── */}
        {showOverflow && (
          <AnimatedPressable
            style={styles.overflowBackdrop}
            onPress={() => setShowOverflow(false)}
            accessibilityLabel={t('drawing.dismissMenuA11y')}
            accessibilityHint={t('drawing.dismissMenuHint')}
            accessibilityRole="button"
          >
            <View
              style={[
                styles.overflowMenu,
                {
                  backgroundColor: colors.surfaceElevated,
                  borderColor: colors.borderSubtle,
                  bottom: panelHeight + Space.xs },
              ]}
            >
              <AnimatedPressable
                onPress={handleClear}
                disabled={strokes.length === 0}
                style={styles.overflowItem}
                accessibilityLabel={t('drawing.clearA11y')}
                accessibilityHint={t('drawing.clearHint')}
                accessibilityRole="button"
                accessibilityState={{ disabled: strokes.length === 0 }}
              >
                <AppIcon concept="delete" size="md" color="textPrimary" decorative />
                <Text style={styles.overflowItemText}>{t('drawing.clear')}</Text>
              </AnimatedPressable>
            </View>
          </AnimatedPressable>
        )}
      </View>
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? 'Confirm'}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={() => { const action = confirmSheet.onConfirm; setConfirmSheet((s) => ({ ...s, visible: false })); action(); }}
      />
    </GestureHandlerRootView>
  );
}
