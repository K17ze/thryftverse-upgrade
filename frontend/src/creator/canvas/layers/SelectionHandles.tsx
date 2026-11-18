// ── Selection handles ──────────────────────────────────────────────
// 11pt square handles, white fill, 1pt brand border, no shadow.
// 44pt hit area via hitSlop. The rotation handle sits above top-center and
// is joined to the layer by a 1pt stem. The stem is part of that control, so
// it now belongs to the rotation gesture: it rests at
// TransformChrome.handleStem.idleAlpha instead of reading as a stray line
// above every selected layer.
//
// The first active handle owns the canvas manipulation until finalization.
// Haptic fires on activation and on a successful, changed document commit.
//
// Resize is 1:1: the new scale is derived from the actual
// finger-to-centre distance ratio, not a fixed multiplier, so the
// corner tracks the finger exactly. Rotation follows the arc swept by
// the finger around the layer centre (not a fixed px→deg map); the 15°
// snap is applied only on commit.
//
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, type PanGesture } from 'react-native-gesture-handler';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  runOnJS,
  runOnUI,
  withTiming,
  type SharedValue } from 'react-native-reanimated';
import { Radius, Stroke } from '../../../theme/designTokens';
import type { useAppTheme } from '../../../theme/ThemeContext';
import { ScrimChrome } from '../../shared/scrimChrome';
import { TransformChrome } from '../../shared/transformChrome';
import { useHaptic } from '../../../hooks/useHaptic';
import { useMotionConfig } from '../../../hooks/useMotionConfig';
import { normaliseDegrees, RAD_TO_DEG } from './layerGeometry';
import { clampScale } from './layerTransformSnap';
import { HANDLE_PARTS, HANDLE_RESIZE_PARTS, HANDLE_ROTATION_PART, type LayerManipulation } from './layerManipulation';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

interface CornerPanOptions {
  layerLocked: boolean;
  scaleSV: SharedValue<number>;
  session: SharedValue<LayerManipulation>;
  beginManipulation: (part: number) => boolean;
  finishManipulation: (part: number, success: boolean, allowScaleSnap?: boolean) => void;
  layerWidth: number;
  layerHeight: number;
  touchDuration: number;
  releaseDuration: number;
  onActivate: () => void;
  /** The layer body's pan gesture — a handle activation must fail it so a
   *  corner-resize can never translate the layer underneath the finger. */
  layerPan?: PanGesture;
}

function useCornerPan({ layerLocked, scaleSV, session, beginManipulation, finishManipulation,
  layerWidth, layerHeight, touchDuration, releaseDuration, onActivate, layerPan }: CornerPanOptions,
signX: number, signY: number, part: number, touchSV: SharedValue<number>) {
  const startScale = useSharedValue(1);
  return useMemo(() => {
    const gesture = Gesture.Pan()
    .enabled(!layerLocked)
    .minDistance(3);
    // A handle lives INSIDE the layer's own GestureDetector. Without an
    // explicit relation the two pans can co-activate (minDistance 3 beats
    // the body pan's 5), which dragged the layer while resizing.
    if (layerPan) gesture.blocksExternalGesture(layerPan);
    return gesture
    .onStart(() => {
      if (!beginManipulation(part)) return;
      startScale.value = scaleSV.value;
      touchSV.value = withTiming(1.15, { duration: touchDuration });
      runOnJS(onActivate)();
    })
    .onUpdate((event) => {
      if (session.value.cancelled || (session.value.active & part) === 0) return;
      const halfW = layerWidth * startScale.value / 2;
      const halfH = layerHeight * startScale.value / 2;
      const initialDistance = Math.sqrt(halfW * halfW + halfH * halfH);
      if (initialDistance === 0) return;
      const x = halfW * signX + event.translationX;
      const y = halfH * signY + event.translationY;
      const distance = Math.sqrt(x * x + y * y);
      scaleSV.value = clampScale(startScale.value * distance / initialDistance);
    })
    .onFinalize((_event, success) => {
      touchSV.value = withTiming(1, { duration: releaseDuration });
      finishManipulation(part, success);
    });
  }, [layerLocked, scaleSV, session, beginManipulation, finishManipulation, layerWidth, layerHeight,
    touchDuration, releaseDuration, onActivate, layerPan, signX, signY, part, touchSV, startScale]);
}

export function SelectionHandles({
  handleScaleSV,
  colors,
  layerLocked,
  scaleSV,
  rotationSV,
  layerWidth,
  layerHeight,
  scalesContent = false,
  session,
  beginManipulation,
  finishManipulation,
  layerPan }: {
  handleScaleSV: ReturnType<typeof useSharedValue<number>>;
  colors: Pick<ReturnType<typeof useAppTheme>['colors'], 'warningText' | 'brand' | 'scrimTextPrimary'>;
  layerLocked: boolean;
  scaleSV: ReturnType<typeof useSharedValue<number>>;
  rotationSV: ReturnType<typeof useSharedValue<number>>;
  /** Rendered layer width in pixels (base, before scale). */
  layerWidth: number;
  /** Rendered layer height in pixels (base, before scale). */
  layerHeight: number;
  /** True when the layer's content scales itself (text-style layers): the
   *  container keeps its base layout size and the transform scale applies
   *  visually. Needed so the rotation arc maps around the real centre. */
  scalesContent?: boolean;
  session: SharedValue<LayerManipulation>;
  /** UI-thread callbacks owned by the layer's document transaction engine. */
  beginManipulation: (part: number) => boolean;
  finishManipulation: (part: number, success: boolean, allowScaleSnap?: boolean) => void;
  /** The layer body pan — handle pans block it so resize/rotation never
   *  translates the layer under the finger. */
  layerPan?: PanGesture;
}) {
  // A locked layer's handles keep warning ink, but on the fixed scrim value:
  // the editor canvas is dark in both app themes and colors.warningText flips
  // to a dark brown in light mode (see scrimChrome.ts). Brand on the handles
  // themselves is allowed — a handle is a control. What must stay neutral is
  // the outline drawn over the content, and that lives in LayerRenderer.
  const handleColor = layerLocked ? ScrimChrome.warning : colors.brand;
  const haptic = useHaptic();
  const { t } = useAppTranslation('creator');
  const { duration } = useMotionConfig();
  const startRotation = useSharedValue(0);
  const latestFinish = useRef(finishManipulation);
  useEffect(() => { latestFinish.current = finishManipulation; }, [finishManipulation]);
  useEffect(() => () => {
    // Deselecting a layer can remove its handles without unmounting the
    // layer renderer. Cancel that handle session even if RNGH has no final event.
    runOnUI((finish: typeof finishManipulation) => {
      'worklet';
      const activeHandle = session.value.active & HANDLE_PARTS;
      if (activeHandle !== 0) finish(activeHandle, false);
    })(latestFinish.current);
  }, [session]);

  // Per-handle press-scale shared values — one per handle so they
  // never share state (fixes the single-SharedValue tell).
  const touchTL = useSharedValue(1);
  const touchTR = useSharedValue(1);
  const touchBL = useSharedValue(1);
  const touchBR = useSharedValue(1);
  const touchRot = useSharedValue(1);
  // 0 = no rotation in progress, 1 = the rotation handle is being dragged.
  const rotationChrome = useSharedValue(0);

  const animatedHandleStyle = useAnimatedStyle(() => ({
    transform: [{ scale: handleScaleSV.value }] }));

  const touchStyleTL = useAnimatedStyle(() => ({ transform: [{ scale: touchTL.value }] }));
  const touchStyleTR = useAnimatedStyle(() => ({ transform: [{ scale: touchTR.value }] }));
  const touchStyleBL = useAnimatedStyle(() => ({ transform: [{ scale: touchBL.value }] }));
  const touchStyleBR = useAnimatedStyle(() => ({ transform: [{ scale: touchBR.value }] }));
  const touchStyleRot = useAnimatedStyle(() => ({ transform: [{ scale: touchRot.value }] }));

  // The stem is the only chrome here that is a line rather than a mark, and
  // at full strength it read as a reference line above every selected text
  // block. It rests at the idle alpha and answers the rotation gesture.
  // rotationChrome is driven to exactly 0 or 1 by withTiming, so the blend is
  // arithmetic rather than an interpolation helper.
  const stemStyle = useAnimatedStyle(() => ({
    opacity: TransformChrome.handleStem.idleAlpha
      + rotationChrome.value * (TransformChrome.handleStem.activeAlpha - TransformChrome.handleStem.idleAlpha) }));

  // Per-corner resize gestures. Each corner knows its sign multipliers so
  // dragging away from the layer centre enlarges and dragging toward the
  // centre shrinks. Scale is computed from the actual finger-to-centre
  // distance ratio for true 1:1 tracking.
  //   top-left:     -X / -Y  (centre is bottom-right; drag up-left enlarges)
  //   top-right:    +X / -Y  (centre is bottom-left;  drag up-right enlarges)
  //   bottom-left:  -X / +Y  (centre is top-right;    drag down-left enlarges)
  //   bottom-right: +X / +Y  (centre is top-left;     drag down-right enlarges)
  const cornerOptions = { layerLocked, scaleSV, session, beginManipulation, finishManipulation, layerWidth, layerHeight,
    touchDuration: duration.touch, releaseDuration: duration.pressRelease, onActivate: haptic.selection, layerPan };
  const cornerPanTL = useCornerPan(cornerOptions, -1, -1, HANDLE_RESIZE_PARTS[0], touchTL);
  const cornerPanTR = useCornerPan(cornerOptions, 1, -1, HANDLE_RESIZE_PARTS[1], touchTR);
  const cornerPanBL = useCornerPan(cornerOptions, -1, 1, HANDLE_RESIZE_PARTS[2], touchBL);
  const cornerPanBR = useCornerPan(cornerOptions, 1, 1, HANDLE_RESIZE_PARTS[3], touchBR);

  // Rotation: arc tracking — the rotation delta is the angle the finger
  // sweeps around the layer's centre, computed from the handle's local
  // translation relative to the handle-to-centre radius. This replaces
  // the old translationX→degrees 1:1 map (~1°/px, hyper-sensitive).
  // The transaction engine applies the 15° snap on completion.
  const rotationPan = useMemo(
    () => {
      const gesture = Gesture.Pan()
        .enabled(!layerLocked)
        .minDistance(3);
      if (layerPan) gesture.blocksExternalGesture(layerPan);
      return gesture
        .onStart(() => {
          if (!beginManipulation(HANDLE_ROTATION_PART)) return;
          startRotation.value = rotationSV.value;
          touchRot.value = withTiming(1.15, { duration: duration.touch });
          rotationChrome.value = withTiming(TransformChrome.handleStem.activeAlpha, { duration: duration.touch });
          runOnJS(haptic.selection)();
        })
        .onUpdate((e) => {
          if (session.value.cancelled || (session.value.active & HANDLE_ROTATION_PART) === 0) return;
          // The handle sits 16px above the layer's top edge, centred.
          // Radius from the handle to the layer centre in the handle's
          // local coords — the rendered height is the base height for
          // self-scaling content, base×scale otherwise.
          const renderedH = layerHeight * (scalesContent ? 1 : scaleSV.value);
          const radius = Math.max(24, 16 + renderedH / 2);
          // Angle swept from straight-up (the handle's rest direction):
          // atan2(dx, radius − dy) — rightward sweeps rotate clockwise.
          const angle = Math.atan2(e.translationX, Math.max(8, radius - e.translationY)) * RAD_TO_DEG;
          rotationSV.value = normaliseDegrees(startRotation.value + angle);
        })
        .onFinalize((_event, success) => {
          touchRot.value = withTiming(1, { duration: duration.pressRelease });
          rotationChrome.value = withTiming(TransformChrome.handleStem.idleAlpha, { duration: duration.pressRelease });
          finishManipulation(HANDLE_ROTATION_PART, success);
        });
    },
    [layerLocked, layerPan, rotationSV, startRotation, beginManipulation, finishManipulation, session, touchRot, rotationChrome, haptic, duration.touch, duration.pressRelease, layerHeight, scalesContent, scaleSV]
  );

  const adjust = useCallback((part: number, action: string) => {
    if (action !== 'increment' && action !== 'decrement') return;
    runOnUI((direction: number) => {
      'worklet';
      if (layerLocked || !beginManipulation(part)) return;
      if (part === HANDLE_ROTATION_PART) rotationSV.value = normaliseDegrees(rotationSV.value + direction * 15);
      else scaleSV.value = clampScale(scaleSV.value * (direction > 0 ? 1.1 : 1 / 1.1));
      // Accessibility increments are deliberately tiny semantic adjustments;
      // do not reinterpret one as a release aimed at a canvas snap target.
      finishManipulation(part, true, false);
    })(action === 'increment' ? 1 : -1);
  }, [layerLocked, beginManipulation, finishManipulation, scaleSV, rotationSV]);

  const accessibilityActions = [{ name: 'increment' as const }, { name: 'decrement' as const }];
  const accessibilityState = { disabled: layerLocked };
  const handleSize = 11;
  const halfHandle = handleSize / 2;
  const handleHitSlop = { top: 17, bottom: 17, left: 17, right: 17 };

  const handleBase: ViewStyle = {
    position: 'absolute',
    width: handleSize,
    height: handleSize,
    borderRadius: Radius.sm,
    backgroundColor: colors.scrimTextPrimary,
    borderWidth: Stroke.standard,
    borderColor: handleColor };

  return (
    <Reanimated.View style={[StyleSheet.absoluteFill, animatedHandleStyle]} accessible={false}>
      <GestureDetector gesture={cornerPanTL}>
        <Reanimated.View style={[handleBase, { top: -halfHandle, left: -halfHandle }, touchStyleTL]} hitSlop={handleHitSlop} accessible accessibilityLabel={t('layers.handleResizeA11y', { corner: t('layers.cornerTopLeft') })} accessibilityRole="adjustable" accessibilityHint={t('layers.handleResizeHint')} accessibilityState={accessibilityState} accessibilityActions={accessibilityActions} onAccessibilityAction={event => adjust(HANDLE_RESIZE_PARTS[0], event.nativeEvent.actionName)} />
      </GestureDetector>
      <GestureDetector gesture={cornerPanTR}>
        <Reanimated.View style={[handleBase, { top: -halfHandle, right: -halfHandle }, touchStyleTR]} hitSlop={handleHitSlop} accessible accessibilityLabel={t('layers.handleResizeA11y', { corner: t('layers.cornerTopRight') })} accessibilityRole="adjustable" accessibilityHint={t('layers.handleResizeHint')} accessibilityState={accessibilityState} accessibilityActions={accessibilityActions} onAccessibilityAction={event => adjust(HANDLE_RESIZE_PARTS[1], event.nativeEvent.actionName)} />
      </GestureDetector>
      <GestureDetector gesture={cornerPanBL}>
        <Reanimated.View style={[handleBase, { bottom: -halfHandle, left: -halfHandle }, touchStyleBL]} hitSlop={handleHitSlop} accessible accessibilityLabel={t('layers.handleResizeA11y', { corner: t('layers.cornerBottomLeft') })} accessibilityRole="adjustable" accessibilityHint={t('layers.handleResizeHint')} accessibilityState={accessibilityState} accessibilityActions={accessibilityActions} onAccessibilityAction={event => adjust(HANDLE_RESIZE_PARTS[2], event.nativeEvent.actionName)} />
      </GestureDetector>
      <GestureDetector gesture={cornerPanBR}>
        <Reanimated.View style={[handleBase, { bottom: -halfHandle, right: -halfHandle }, touchStyleBR]} hitSlop={handleHitSlop} accessible accessibilityLabel={t('layers.handleResizeA11y', { corner: t('layers.cornerBottomRight') })} accessibilityRole="adjustable" accessibilityHint={t('layers.handleResizeHint')} accessibilityState={accessibilityState} accessibilityActions={accessibilityActions} onAccessibilityAction={event => adjust(HANDLE_RESIZE_PARTS[3], event.nativeEvent.actionName)} />
      </GestureDetector>

      <Reanimated.View
        style={[
          {
            position: 'absolute',
            top: -16,
            left: '50%',
            marginLeft: -0.5,
            width: Stroke.standard,
            height: 16,
            backgroundColor: handleColor },
          stemStyle ]}
        pointerEvents="none"
      />
      <GestureDetector gesture={rotationPan}>
        <Reanimated.View
          style={[handleBase, { top: -16 - halfHandle, left: '50%', marginLeft: -halfHandle }, touchStyleRot]}
          hitSlop={handleHitSlop}
          accessible
          accessibilityLabel={t('layers.handleRotateA11y')}
          accessibilityRole="adjustable"
          accessibilityHint={t('layers.handleRotateHint')}
          accessibilityState={accessibilityState}
          accessibilityActions={accessibilityActions}
          onAccessibilityAction={event => adjust(HANDLE_ROTATION_PART, event.nativeEvent.actionName)}
        />
      </GestureDetector>
    </Reanimated.View>
  );
}
