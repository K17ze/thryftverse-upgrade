/**
 * useCropGestures — pan/pinch gesture cluster for CreatorCropSheet.
 *
 * Extracted verbatim from CreatorCropSheet.tsx. Owns the gesture-local
 * shared values (drag starts, image-pan starts, pinch start, active flag),
 * composes the simultaneous pan+pinch gesture, and keeps every worklet
 * byte-identical to the original. The gesture is suspended while
 * straightening (the frame is owned by the inscribed-rect math until the
 * angle returns to 0).
 */
import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import {
  useSharedValue,
  withSpring,
  runOnJS,
  type SharedValue } from 'react-native-reanimated';
import { Gesture } from 'react-native-gesture-handler';
import type { useMotionConfig } from '../../../hooks/useMotionConfig';

interface UseCropGesturesParams {
  // Crop frame shared values (source of truth for the frame)
  cropXSV: SharedValue<number>;
  cropYSV: SharedValue<number>;
  cropWSV: SharedValue<number>;
  cropHSV: SharedValue<number>;
  // Image zoom/pan shared values
  imageZoomSV: SharedValue<number>;
  imagePanXSV: SharedValue<number>;
  imagePanYSV: SharedValue<number>;
  imageSize: { width: number; height: number };
  displayW: number;
  displayH: number;
  straighten: number;
  spring: ReturnType<typeof useMotionConfig>['spring'];
  setCropRect: Dispatch<SetStateAction<{ x: number; y: number; width: number; height: number }>>;
  beginUndoTransaction: () => void;
  commitUndoTransaction: () => void;
}

export function useCropGestures({
  cropXSV,
  cropYSV,
  cropWSV,
  cropHSV,
  imageZoomSV,
  imagePanXSV,
  imagePanYSV,
  imageSize,
  displayW,
  displayH,
  straighten,
  spring,
  setCropRect,
  beginUndoTransaction,
  commitUndoTransaction }: UseCropGesturesParams) {
  // Gesture-local shared values (extracted from the sheet's zoom/pan and
  // drag blocks — they are read and written only inside these gestures).
  const panStartImageX = useSharedValue(0);
  const panStartImageY = useSharedValue(0);
  const pinchStartZoom = useSharedValue(1);

  // ── Drag to reposition crop frame (1:1, clamped) ─────────────────
  const dragStartX = useSharedValue(0);
  const dragStartY = useSharedValue(0);
  const isGestureActive = useSharedValue(0);
  const panStarted = useSharedValue(0);
  const pinchStarted = useSharedValue(0);

  // Pan and pinch are composed simultaneously. Keep their edits inside one
  // logical undo transaction so a second recognizer cannot replace the
  // snapshot captured by the first one.
  const activeUndoGestures = useRef(0);
  const beginGestureUndo = useCallback(() => {
    if (activeUndoGestures.current === 0) beginUndoTransaction();
    activeUndoGestures.current += 1;
  }, [beginUndoTransaction]);
  const finishGestureUndo = useCallback(() => {
    if (activeUndoGestures.current === 0) return;
    activeUndoGestures.current -= 1;
    if (activeUndoGestures.current === 0) commitUndoTransaction();
  }, [commitUndoTransaction]);

  const panGesture = Gesture.Pan()
    .onStart(() => {
      panStarted.value = 1;
      isGestureActive.value = 1;
      runOnJS(beginGestureUndo)();
      dragStartX.value = cropXSV.value;
      dragStartY.value = cropYSV.value;
      panStartImageX.value = imagePanXSV.value;
      panStartImageY.value = imagePanYSV.value;
    })
    .onUpdate((e) => {
      if (imageZoomSV.value > 1.01) {
        // Image pan mode: move the image within the frame
        const maxPanX = (imageZoomSV.value - 1) * displayW / 2;
        const maxPanY = (imageZoomSV.value - 1) * displayH / 2;
        imagePanXSV.value = Math.max(-maxPanX, Math.min(maxPanX, panStartImageX.value + e.translationX));
        imagePanYSV.value = Math.max(-maxPanY, Math.min(maxPanY, panStartImageY.value + e.translationY));
      } else {
        // Frame pan mode: move the crop frame within the image (existing behavior)
        if (!imageSize.width) return;
        const scale = imageSize.width / displayW;
        const dx = e.translationX * scale;
        const dy = e.translationY * scale;
        const maxX = imageSize.width - cropWSV.value;
        const maxY = imageSize.height - cropHSV.value;
        cropXSV.value = Math.max(0, Math.min(maxX, dragStartX.value + dx));
        cropYSV.value = Math.max(0, Math.min(maxY, dragStartY.value + dy));
      }
    })
    .onFinalize(() => {
      if (panStarted.value !== 1) return;
      panStarted.value = 0;
      isGestureActive.value = pinchStarted.value;
      if (imageZoomSV.value <= 1.01) {
        runOnJS(setCropRectFromSV)();
      }
      runOnJS(finishGestureUndo)();
    });

  const setCropRectFromSV = useCallback(() => {
    setCropRect((prev) => ({
      ...prev,
      x: cropXSV.value,
      y: cropYSV.value }));
  }, [setCropRect, cropXSV, cropYSV]);

  // ── Pinch to zoom the image within the frame (Instagram-style) ───
  const pinchGesture = Gesture.Pinch()
    .onStart(() => {
      pinchStarted.value = 1;
      isGestureActive.value = 1;
      pinchStartZoom.value = imageZoomSV.value;
      runOnJS(beginGestureUndo)();
    })
    .onUpdate((e) => {
      const next = Math.max(1, Math.min(4, pinchStartZoom.value * e.scale));
      imageZoomSV.value = next;
    })
    .onFinalize(() => {
      if (pinchStarted.value !== 1) return;
      pinchStarted.value = 0;
      isGestureActive.value = panStarted.value;
      if (imageZoomSV.value < 1.01) {
        imageZoomSV.value = withSpring(1, spring.tap);
        imagePanXSV.value = withSpring(0, spring.tap);
        imagePanYSV.value = withSpring(0, spring.tap);
      }
      runOnJS(finishGestureUndo)();
    });

  // Compose pan + pinch. Suspended while straightening — the frame is owned
  // by the inscribed-rect math until the angle returns to 0.
  const cropGesture = Gesture.Simultaneous(
    panGesture.enabled(straighten === 0),
    pinchGesture.enabled(straighten === 0) );

  return { cropGesture, isGestureActive };
}
