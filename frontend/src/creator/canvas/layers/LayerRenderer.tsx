// ── Layer renderer ─────────────────────────────────────────────────
// The per-layer chrome + gesture orchestrator for the creator canvas.
// Extracted from CreatorCanvas.tsx — gesture construction lives in
// useLayerGestures, temporal/keyframe evaluation in
// useLayerTemporalPlayback, alignment-guide computation in
// useSmartGuides, per-type content dispatch in renderLayerContent, and
// the numeric contracts in layerGeometry. Behavior is unchanged.
import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../../../components/common/AppIcon';
import { GestureDetector } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
  interpolate,
  Extrapolation,
  type SharedValue } from 'react-native-reanimated';
import { Radius, Stroke, Typography } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useHaptic } from '../../../hooks/useHaptic';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { layerScalesContent, type CreatorLayer, type CreatorDocument } from '../../core/projectStore/composition';
import type { MultiDragCommit } from '../../shared/useMultiSelect';
import { ScrimChrome } from '../../shared/scrimChrome';
import type { ResolvedLayer } from '../../engine/evaluateScene';
import type { PlaybackClock } from '../../core/playback/PlaybackClock';
import type { ProjectedClip } from '../../core/playback';
import { getLayerCategoryLabel } from '../../core/projectStore/composition/layerCategories';
import { GestureBadge } from '../GestureBadge';
import type { VideoPlayerRef } from './layerContentShared';
import { normaliseDegrees, type LayerTrashTarget } from './layerGeometry';
import { motionClipDurationMs } from '../../../../modules/thryft-media-export/src/motionEffects';
import { renderLayerContent, getLayerRadius } from './renderLayerContent';
import { useLayerTransformSync } from './useLayerTransformSync';
import { useLayerGestures, type MultiDragChannel, type LayerPositionRegistry } from './useLayerGestures';
import { useLayerTemporalPlayback } from './useLayerTemporalPlayback';
import { useSmartGuides } from './useSmartGuides';
import { SelectionHandles } from './SelectionHandles';
import { TRANSFORM_PARTS } from './layerManipulation';
import { TransformChrome } from '../../shared/transformChrome';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export type { MultiDragChannel, LayerPositionRegistry };

export interface LayerRendererProps {
  layer: CreatorLayer;
  siblingLayers: CreatorLayer[];
  documentType: CreatorDocument['type'];
  /** Resolved scene data for this layer from evaluateScene. Carries the
   *  effect graph and Skia-video-frame gating decision so the renderer
   *  does not re-derive them. Optional — absent when the layer was filtered
   *  out by the evaluator (e.g. temporally invisible in a static context). */
  resolvedLayer?: ResolvedLayer;
  canvasWidth: number;
  canvasHeight: number;
  mode: 'edit' | 'preview' | 'view';
  contentOverride?: React.ReactNode;
  isSelected: boolean;
  /** True for the first (primary) layer in a multi-select set. */
  isPrimarySelected?: boolean;
  /** True when this layer is selected AND multiple layers are selected. */
  isMultiSelectActive?: boolean;
  /** 1-based index within the multi-select set; 0 when not multi-selected. */
  multiSelectIndex?: number;
  onPress?: (layerId: string) => void;
  onTransformChange?: (layerId: string, updates: Partial<CreatorLayer>) => void;
  onDoubleTap?: (layerId: string) => void;
  onLongPress?: (layerId: string) => void;
  /** Fires when a base-media hold ends — the host releases
   *  compare-to-original. Only meaningful with `isBaseMedia`. */
  onLongPressEnd?: () => void;
  /** True when this layer is the page's full-bleed base media — the
   *  canvas surface itself. Its gesture grammar is reduced to tap +
   *  hold (no pan/pinch/rotate/trash, no selection handles). */
  isBaseMedia?: boolean;
  onMultiDragStart?: () => void;
  onMultiDragCommit?: MultiDragCommit;
  /** Canvas-level multi-drag channel — the gesture owner writes its pixel
   *  delta; selected peers follow it on the UI thread. */
  multiDrag?: MultiDragChannel;
  /** Registry of selected layers' position shared values — lets the drag
   *  owner snap peers to committed positions atomically with the shared
   *  delta release. */
  layerPosSVs?: React.MutableRefObject<LayerPositionRegistry>;
  onContextMenu?: (layer: CreatorLayer) => void;
  onDuplicate?: (layerId: string) => void;
  onDelete?: (layerId: string) => void;
  onReorder?: (layerId: string, direction: 'front' | 'back') => void;
  onToggleLock?: (layerId: string) => void;
  /** Playback clock — drives temporal visibility, keyframes, video play/pause/seek. */
  playbackClock?: PlaybackClock | null;
  /** Current playback time (ms) — absolute timeline clock, used for
   *  temporal visibility (`layer.timeRange` is absolute). */
  currentTimeMs?: number;
  /** Clip-relative playback time (ms) — keyframes are authored against
   *  clip-local time, so keyframe evaluation uses this base. */
  clipTimeMs?: number;
  /** The clip active at the playhead, or null. Used by the media layer to
   *  render a truthful freeze-frame overlay when the playhead is inside the
   *  active clip's freeze window. */
  activeClip?: ProjectedClip | null;
  /** The page's authored duration (ms) — the window progress-keyed motion
   *  effects span on image pages (video clips use their output window via
   *  motionClipDurationMs on the layer payload). */
  pageDurationMs?: number;
  /** Ref populated with the active video layer's expo-video player instance. */
  videoPlayerRef?: React.MutableRefObject<VideoPlayerRef | null>;
  /** Shared value set to 1 during active gesture, 0 when idle. */
  manipulationActiveSV?: SharedValue<number>;
  onManipulationChange?: (active: boolean) => void;
  /** Sink for canvas-space alignment-guide state — the parent renders the
   *  overlay at stage level so guides aren't displaced by this layer's
   *  transform. null hides the overlay. */
  onGuidesChange?: (guides: { vertical: number[]; horizontal: number[]; center: boolean } | null) => void;
  trashTargetSV?: SharedValue<LayerTrashTarget | null>;
  /** When true, media layers render without effects (compare-to-original). */
  compareOriginal?: boolean;
  /** ALL page layers (incl. hidden) — pin target lookup for `layer.pin`. */
  pinTargetLayers?: CreatorLayer[];
  /** Shared value holding the layer id currently hovered as a pin target
   *  during an armed pin drag ('' = none). Every layer reads it to draw
   *  the pin-target outline on the UI thread. */
  pinHoverSV?: SharedValue<string>;
  /** True while THIS layer is the armed pin source — its drag tracks
   *  pin candidates and commits a pin instead of a free drop. */
  pinArmed?: boolean;
  /** Fired when an armed pin drag releases over a target layer. */
  onPinCommit?: (layerId: string, targetLayerId: string, dropX: number, dropY: number) => void;
}

export const LayerRenderer = React.memo(function LayerRenderer({
  layer,
  siblingLayers,
  documentType,
  resolvedLayer,
  canvasWidth,
  canvasHeight,
  mode,
  contentOverride,
  isSelected,
  isMultiSelectActive,
  multiSelectIndex,
  onPress,
  onTransformChange,
  onDoubleTap,
  onLongPress,
  onLongPressEnd,
  isBaseMedia = false,
  onMultiDragStart,
  onMultiDragCommit,
  multiDrag,
  layerPosSVs,
  onContextMenu,
  onDelete,
  playbackClock,
  currentTimeMs,
  clipTimeMs,
  activeClip,
  pageDurationMs,
  videoPlayerRef,
  manipulationActiveSV,
  onManipulationChange,
  onGuidesChange,
  trashTargetSV,
  compareOriginal,
  pinTargetLayers,
  pinHoverSV,
  pinArmed = false,
  onPinCommit }: LayerRendererProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const { t } = useAppTranslation('creator');
  const haptic = useHaptic();
  const { spring } = useMotionConfig();
  const translateX = useSharedValue(layer.x * canvasWidth);
  const translateY = useSharedValue(layer.y * canvasHeight);
  const scaleSV = useSharedValue(layer.scale);
  const rotationSV = useSharedValue(layer.rotation);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startRotation = useSharedValue(0);
  // During-drag: compute guides. Guide state is pushed to the parent via
  // onGuidesChange — the overlay renders at stage level in canvas space.
  const [showGuides, setShowGuides] = useState(false);
  // Throttle: last position at which smart guides were computed, to avoid
  // running the O(n²) computation + JS bridge hop on every animation frame.
  const lastGuideX = useSharedValue(0);
  const lastGuideY = useSharedValue(0);

  // Selection animation: border + handles fade/scale in.
  // Per §5.14: replace decorative scale-from-0.8 spring with a quiet timing
  // transition. Selection is a state change, not direct manipulation — use
  // ease-out timing instead of spring bounce.
  const selectionOpacity = useSharedValue(0);
  const handleScale = useSharedValue(0.8);
  // Gesture lift shadow — increases during active gesture
  const liftSV = useSharedValue(0);
  const didSnap = useSharedValue(0);
  // Last gesture-badge value emitted to JS — dedupe so badge updates only
  // cross the bridge when the displayed number actually changes.
  const lastBadgeSV = useSharedValue(-1);

  useEffect(() => {
    if (isSelected) {
      selectionOpacity.value = withSpring(1, spring.tap);
      handleScale.value = withSpring(1, spring.tap);
      if (!reducedMotion) haptic.light();
    } else {
      selectionOpacity.value = withSpring(0, spring.settle);
      handleScale.value = withSpring(0.8, spring.settle);
    }
  }, [isSelected, selectionOpacity, handleScale, reducedMotion, haptic, spring.settle, spring.tap]);

  // Pin-target boxes for the armed drag's UI-thread hit test — static
  // authored transforms (the same approximation smart guides use). Only
  // computed for the armed layer; temporally-invisible layers are
  // excluded so a drop can't pin to something not on screen.
  const pinGestureTargets = React.useMemo(() => {
    if (!pinArmed || mode !== 'edit') return undefined;
    return siblingLayers
      .filter((l) => {
        if (l.type === 'adjustment') return false;
        if (!playbackClock) return true;
        if (!l.timeRange) return true;
        const t = currentTimeMs ?? 0;
        return t >= l.timeRange.startMs && t < l.timeRange.endMs;
      })
      .map((l) => ({
        id: l.id,
        cx: l.x * canvasWidth,
        cy: l.y * canvasHeight,
        halfW: (l.width * l.scale * canvasWidth) / 2,
        halfH: (l.height * l.scale * canvasHeight) / 2,
        rotationDeg: normaliseDegrees(l.rotation),
      }));
  }, [pinArmed, mode, siblingLayers, canvasWidth, canvasHeight, playbackClock, currentTimeMs]);

  // All manipulation gestures (pan/pinch/rotate/tap/double-tap/long-press)
  // plus their commit handlers — extracted to useLayerGestures.
  const { composedGesture, panGesture, gestureBadge, beginManipulation, finishManipulation, session, pendingTransform } = useLayerGestures({
    layer,
    siblingLayers,
    mode,
    canvasWidth,
    canvasHeight,
    isMultiSelectActive,
    baseMedia: isBaseMedia,
    onPress,
    onTransformChange,
    onDoubleTap,
    onLongPress,
    onLongPressEnd,
    onContextMenu,
    onDelete,
    onMultiDragStart,
    onMultiDragCommit,
    multiDrag,
    layerPosSVs,
    manipulationActiveSV,
    onManipulationChange,
    onGuidesChange,
    trashTargetSV,
    pinArmed,
    pinHoverSV,
    pinTargets: pinGestureTargets,
    onPinCommit,
    translateX,
    translateY,
    scaleSV,
    rotationSV,
    startX,
    startY,
    startScale,
    startRotation,
    liftSV,
    didSnap,
    lastBadgeSV,
    setShowGuides,
    haptic,
  });
  // Register this layer's position SVs while it belongs to the multi-
  // selection so the drag owner can snap peers to committed positions.
  useEffect(() => {
    const registry = layerPosSVs?.current;
    if (!registry || !isMultiSelectActive) return;
    const entry = { x: translateX, y: translateY, width: layer.width, height: layer.height,
      scale: layer.scale, rotation: normaliseDegrees(layer.rotation), pending: pendingTransform };
    registry[layer.id] = entry;
    if (multiDrag?.registry) multiDrag.registry.value = { ...multiDrag.registry.value, [layer.id]: entry };
  }, [layer.id, layer.width, layer.height, layer.scale, layer.rotation, isMultiSelectActive, layerPosSVs, multiDrag, translateX, translateY, pendingTransform]);
  useEffect(() => {
    if (!isMultiSelectActive) return;
    const registry = layerPosSVs?.current;
    return () => {
      if (registry) delete registry[layer.id];
      if (multiDrag?.registry) {
        const next = { ...multiDrag.registry.value };
        delete next[layer.id];
        multiDrag.registry.value = next;
      }
    };
  }, [layer.id, isMultiSelectActive, layerPosSVs, multiDrag]);

  // Temporal visibility + keyframe evaluation — two time bases preserved:
  // `currentTimeMs` (absolute) gates timeRange; `clipTimeMs` (clip-relative)
  // feeds keyframe interpolation. See useLayerTemporalPlayback. The hook
  // also resolves `pinTransform` — the object-pin placement through the
  // shared pinResolver (null when unpinned or target deleted).
  const { effectiveOpacity, keyframeValues, isTemporallyVisible, motionTransform, pinTransform } = useLayerTemporalPlayback({
    layer,
    playbackClock,
    currentTimeMs,
    clipTimeMs,
    clipDurationMs: layer.type === 'media'
      ? motionClipDurationMs(layer.payload, pageDurationMs ?? 5000)
      : undefined,
    canvasWidth,
    canvasHeight,
    reducedMotion,
    spring,
    session,
    pinTargetLayers,
    pageDurationMs,
    translateX,
    translateY,
    scaleSV,
    rotationSV,
  });

  // Static-mode canonical: with no playback clock the per-tick pin
  // effect never runs, so the transform sync must be driven by the
  // pin-resolved pose directly. With a clock the per-tick effect owns
  // the shared values — canonical stays authored so the sync reaction
  // never fights the pin writes.
  const pinCanonical = !playbackClock && pinTransform
    ? {
        x: pinTransform.x * canvasWidth,
        y: pinTransform.y * canvasHeight,
        scale: pinTransform.scale,
        rotation: normaliseDegrees(pinTransform.rotationDeg),
      }
    : null;

  useLayerTransformSync({
    canonical: pinCanonical ?? { x: layer.x * canvasWidth, y: layer.y * canvasHeight, scale: layer.scale, rotation: normaliseDegrees(layer.rotation) },
    values: { x: translateX, y: translateY, scale: scaleSV, rotation: rotationSV },
    session, pending: pendingTransform, groupActive: multiDrag?.active, isGroupMember: isMultiSelectActive,
    reducedMotion, spring: spring.settle,
  });

  // Resolved on the JS thread and captured by value. `layerScalesContent` is a
  // plain module function, so calling it inside the worklet below is a
  // synchronous remote call from the UI runtime: Worklets throws FATAL
  // "Tried to synchronously call a Remote Function" on the first frame and
  // the editor canvas goes down (observed on emulator-5554, Android 15).
  const layerScales = layerScalesContent(layer);

  // Motion-effect overlay — plain JS numbers evaluated on the JS thread
  // by useLayerTemporalPlayback (the shared evaluator is a remote call in
  // worklet space; it must NOT be invoked inside useAnimatedStyle — the
  // same remote-call constraint as layerScalesContent above). The Reanimated
  // dependency tracker refreshes these captures every quantised tick, so the
  // wobble advances with the clip clock like every other playback state.
  // When the layer is pinned, pinTransform already composes the layer's own
  // motion (the resolver adds dx/dy and multiplies scale/rotation) — adding
  // the overlay again here would double-apply it.
  const motionDX = pinTransform ? 0 : motionTransform.dx * canvasWidth;
  const motionDY = pinTransform ? 0 : motionTransform.dy * canvasHeight;
  const motionRot = pinTransform ? 0 : motionTransform.rotationDeg;
  const motionScale = pinTransform ? 1 : motionTransform.scale;

  const animatedStyle = useAnimatedStyle(() => {
    const baseWidth = layer.width * canvasWidth;
    const baseHeight = layer.height * canvasHeight;
    const scalesContent = layerScales;
    const w = baseWidth * (scalesContent ? 1 : scaleSV.value * motionScale);
    const h = baseHeight * (scalesContent ? 1 : scaleSV.value * motionScale);
    const lift = liftSV.value;
    // Selected peers follow the multi-drag delta on the UI thread. The
    // gesture owner already includes the translation in its own SVs.
    const followPeer = multiDrag != null && isMultiSelectActive === true
      && multiDrag.active.value === 1
      && multiDrag.owner.value !== layer.id;
    const peerDX = followPeer ? multiDrag.dx.value : 0;
    const peerDY = followPeer ? multiDrag.dy.value : 0;
    return {
      position: 'absolute' as const,
      left: translateX.value + peerDX + motionDX - w / 2,
      top: translateY.value + peerDY + motionDY - h / 2,
      width: w,
      height: h,
      transform: [
        { rotate: `${rotationSV.value + motionRot}deg` },
        { scale: (scalesContent ? scaleSV.value * motionScale : 1) * (1 + lift * 0.02) },
      ],
      opacity: effectiveOpacity,
      shadowColor: colors.shadow,
      shadowOpacity: lift * 0.08,
      shadowRadius: lift * 8,
      shadowOffset: { width: 0, height: lift * 6 },
      elevation: lift * 4 };
  });

  const content = contentOverride !== undefined ? contentOverride
    : renderLayerContent(layer, layer.width * canvasWidth, layer.height * canvasHeight, playbackClock, currentTimeMs, activeClip, videoPlayerRef, siblingLayers, compareOriginal, resolvedLayer, documentType, canvasWidth);

  // Smart alignment guides: while dragging, detect when this layer's
  // left/right/centre aligns with a sibling's left/right/centre (vertical
  // guide) or top/bottom/centre (horizontal guide). Computed on the UI
  // thread from the live translate AND the live scale shared values — a resize
  // writes scaleSV every frame while `layer.scale` still holds the
  // pre-gesture value — then mirrored to JS state for rendering.
  useSmartGuides({
    layer,
    siblingLayers,
    canvasWidth,
    canvasHeight,
    showGuides,
    lastGuideX,
    lastGuideY,
    translateX,
    translateY,
    scaleSV,
    onGuidesChange,
  });

  // Per-type corner radius: media = 0 (full-bleed), text = conditional,
  // product/mention/look/vote = 8px (pill content), decorative = 0
  const layerRadius = getLayerRadius(layer);

  // Direct manipulation is live when this layer's own gesture session holds a
  // transform part, or when the canvas-level manipulation flag is on. Both
  // are UI-thread reads, so the selection affordance retires and returns on
  // the same frame the gesture starts and commits — no bridge hop.
  const chromeActiveSV = useDerivedValue(() => (
    (session.value.active & TRANSFORM_PARTS) !== 0 || (manipulationActiveSV?.value ?? 0) > 0 ? 1 : 0),
    [session, manipulationActiveSV]);

  // Selection outline over content: 1pt neutral hairline at rest, fully
  // withdrawn while a finger is doing the work. It was a 2pt brand rectangle
  // that stayed at full strength through the whole pinch, which is what read
  // as a border reference line around text while it was being sized. See
  // creator/shared/transformChrome.ts for the reference weights.
  // Pin-target hover outline — drawn while ANOTHER layer's armed pin
  // drag hovers over this one. Reads the canvas-level pinHoverSV on the
  // UI thread so the highlight tracks the finger with zero JS round-
  // trips. Always mounted (opacity 0 at rest) so the animated style
  // never violates hook rules when pinHoverSV is absent.
  // Chrome grammar (transformChrome.ts rule 1): a boundary over content
  // is neutral — brand ink belongs on controls, never on the content's
  // own edge. The pin target takes the same hairline + neutral ink as
  // the selection outline; only the opacity differs.
  const pinHoverStyle = useAnimatedStyle(() => ({
    borderWidth: TransformChrome.outline.width,
    borderColor: TransformChrome.outline.color,
    borderRadius: layerRadius,
    opacity: pinHoverSV && pinHoverSV.value === layer.id ? 0.9 : 0,
  }), [pinHoverSV, layer.id, layerRadius]);

  const selectionBorderStyle = useAnimatedStyle(() => ({
    borderWidth: TransformChrome.outline.width,
    borderColor: layer.locked ? colors.warning : TransformChrome.outline.color,
    borderRadius: layerRadius,
    opacity: selectionOpacity.value * interpolate(
      chromeActiveSV.value, [0, 1],
      [TransformChrome.outline.idleAlpha, TransformChrome.outline.activeAlpha],
      Extrapolation.CLAMP ) }));

  if (mode === 'edit') {
    return (
      // Temporally-invisible layers render at opacity 0 during playback —
      // they must not keep their GestureDetector and steal taps while
      // invisible.
      <View style={StyleSheet.absoluteFill} pointerEvents={isTemporallyVisible ? 'box-none' : 'none'}>
        <GestureDetector gesture={composedGesture}>
          <Reanimated.View
            style={[animatedStyle, { zIndex: layer.zIndex }]}
            accessibilityLabel={t('layers.layerStateA11y', { kind: getLayerCategoryLabel(layer.type), locked: layer.locked ? `, ${t('layers.stateLocked')}` : '', hidden: layer.hidden ? `, ${t('layers.stateHidden')}` : '', selected: isSelected ? `, ${t('layers.stateSelected')}` : '' })}
            accessibilityRole="adjustable"
            accessibilityHint={t('layers.dragHint')}
          >
            <View style={[styles.layerInner, { borderRadius: layerRadius }]}>
              {content}
            </View>
            {/* Animated selection border — fades in with spring */}
            {isSelected && (
              <Reanimated.View style={[StyleSheet.absoluteFill, selectionBorderStyle]} pointerEvents="none" />
            )}
            {/* Pin-target hover outline — only visible while another
                layer's armed pin drag is over this layer. */}
            <Reanimated.View style={[StyleSheet.absoluteFill, pinHoverStyle]} pointerEvents="none" />
            {/* Multi-select index badge — 16pt circle, on-media scrim chip,
                white text, top-right. The chip is the fixed ScrimChrome backplate
                (readable over any media in both themes); colors.brand resolved to
                warm-white in dark mode and put white text on warm-white — invisible. */}
            {isSelected && isMultiSelectActive && (multiSelectIndex ?? 0) > 0 && (
              <View style={[styles.multiSelectBadge, { backgroundColor: ScrimChrome.chip }]} pointerEvents="none" accessibilityLabel={t('layers.selectedBadge', { index: multiSelectIndex })} accessibilityRole="text" accessibilityHint={t('layers.multiSelectHint')}>
                <Text style={[styles.multiSelectBadgeText, { color: colors.scrimTextPrimary }]}>{multiSelectIndex}</Text>
              </View>
            )}
            {/* Selection handles — draggable corner + rotation handles.
                Hidden in multi-select mode (only the primary shows
                handles) and on base media (the canvas surface has no
                on-canvas transform affordances — its tools live in the
                rail). */}
            {isSelected && !isMultiSelectActive && !isBaseMedia && (
              <SelectionHandles
                handleScaleSV={handleScale}
                colors={colors}
                layerLocked={layer.locked}
                scaleSV={scaleSV}
                rotationSV={rotationSV}
                layerWidth={layer.width * canvasWidth}
                layerHeight={layer.height * canvasHeight}
                scalesContent={layerScales}
                session={session}
                beginManipulation={beginManipulation}
                finishManipulation={finishManipulation}
                layerPan={panGesture}
              />
            )}
            {/* Locked badge */}
            {isSelected && layer.locked && (
              <View style={[styles.lockedBadge, { backgroundColor: colors.warning }]} pointerEvents="none" accessibilityLabel={t('layers.lockedBadge')} accessibilityRole="image" accessibilityHint={t('layers.lockedHint')}>
                <AppIcon name="lock-closed" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}
            {/* Pin badge — the layer is glued to another layer's anchor.
                Dragging it unpins (tears it off); the floating menu's
                Unpin action freezes it at its current pose. On-media scrim
                chip (fixed, theme-independent) so the white pin glyph reads
                over any media; colors.brand was warm-white in dark mode and
                swallowed the white glyph. */}
            {isSelected && layer.pin && (
              <View style={[styles.pinBadge, { backgroundColor: ScrimChrome.chip }]} pointerEvents="none" accessibilityLabel={t('layers.pinnedBadge')} accessibilityRole="image" accessibilityHint={t('layers.pinnedHint')}>
                <AppIcon name="pin" size="micro" color="scrimTextPrimary" decorative />
              </View>
            )}

          </Reanimated.View>
        </GestureDetector>
        {/* Gesture feedback badge — floating pill near the manipulated layer.
            Positioned by shared values so it tracks the layer center in
            real-time during drag/pinch/rotate. Visual-only — pointerEvents="none". */}
        <GestureBadge
          badgeText={gestureBadge}
          positionXSv={translateX}
          positionYSv={translateY}
        />
      </View>
    );
  }

  // Non-edit (preview/view) render path — apply keyframe-driven transform
  // and temporal opacity when a playback clock is present. The motion
  // overlay composes the same way it does in evaluateScene: dx/dy added to
  // the normalized centre, scale multiplied, rotation added. A pinned
  // layer's pinTransform already carries keyframes + motion + pin — it
  // replaces all three, never adds to them.
  const previewScale = pinTransform
    ? pinTransform.scale
    : (keyframeValues?.scale ?? layer.scale) * motionTransform.scale;
  const previewRotation = pinTransform
    ? pinTransform.rotationDeg
    : (keyframeValues?.rotation ?? layer.rotation) + motionTransform.rotationDeg;
  const previewLeft = pinTransform
    ? pinTransform.x * canvasWidth
    : (keyframeValues?.positionX ?? keyframeValues?.position ?? layer.x) * canvasWidth + motionDX;
  const previewTop = pinTransform
    ? pinTransform.y * canvasHeight
    : (keyframeValues?.positionY ?? layer.y) * canvasHeight + motionDY;
  const scalesContent = layerScalesContent(layer);
  const width = layer.width * canvasWidth * (scalesContent ? 1 : previewScale);
  const height = layer.height * canvasHeight * (scalesContent ? 1 : previewScale);

  return (
    <View
      style={{
        position: 'absolute',
        left: previewLeft - width / 2,
        top: previewTop - height / 2,
        width,
        height,
        transform: [{ rotate: `${previewRotation}deg` }, { scale: scalesContent ? previewScale : 1 }],
        opacity: effectiveOpacity,
        zIndex: layer.zIndex }}
      pointerEvents="none"
      accessibilityLabel={t('layers.layerStateA11y', { kind: getLayerCategoryLabel(layer.type), locked: layer.locked ? `, ${t('layers.stateLocked')}` : '', hidden: layer.hidden ? `, ${t('layers.stateHidden')}` : '', selected: '' })}
      accessibilityRole="image"
      accessibilityHint={t('layers.previewOnlyHint')}
    >
      <View style={[styles.layerInner, { borderRadius: getLayerRadius(layer) }]}>
        {content}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  layerInner: {
    width: '100%',
    height: '100%',
    overflow: 'hidden' },
  multiSelectBadge: {
    position: 'absolute',
    top: -8,
    right: -8,
    width: 16,
    height: 16,
    borderRadius: Radius.full,
    backgroundColor: 'transparent',
    justifyContent: 'center',
    alignItems: 'center' },
  multiSelectBadgeText: {
    // Count badge on media = numericMeta (13/16 semibold) — the quantity
    // role; 11px/12 lead sat under the scale.
    ...TypographyV2.numericMeta,
    textAlign: 'center' },
  // Locked badge
  pinBadge: {
    position: 'absolute',
    bottom: -10,
    right: -8,
    width: 22,
    height: 22,
    // 22px round badge — same fixed-circle idiom as every other chip in
    // the app (half-width magic numbers are how circles drift).
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: Stroke.standard,
    borderColor: 'rgba(0,0,0,0.15)',
  },
  lockedBadge: {
    position: 'absolute',
    top: -10,
    left: -10,
    width: 20,
    height: 20,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' } });
