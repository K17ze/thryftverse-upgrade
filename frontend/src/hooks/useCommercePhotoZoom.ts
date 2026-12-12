import { useCallback, useEffect, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue } from 'react-native-reanimated';

/**
 * The two zoom ceilings this app uses, named because they are two different
 * decisions rather than one value copied around.
 *
 * `MAX_INLINE_ZOOM` bounds a photo shown inside a page — a product-page gallery, a
 * look carousel — where the image shares the screen with price, seller and actions
 * and a heavily zoomed frame is unusable. `MAX_STAGE_ZOOM` is higher because a
 * full-bleed stage is the whole screen and nothing else competes for it.
 *
 * Three surfaces each declared their own `MAX_ZOOM = 4` beside their own copy of
 * the pan bound, the full-bleed stage carried a bare `5` as a default parameter,
 * and the poster viewer declared a fourth pair (`ZOOM_MIN`/`ZOOM_MAX`). The
 * distinction between inline and stage was written in a comment in one file and
 * nowhere else, which is how two limits that are meant to differ end up drifting
 * apart by accident.
 */
export const MAX_INLINE_ZOOM = 4;
/** Full-bleed media stage: the frame is the whole screen, so more zoom is usable. */
export const MAX_STAGE_ZOOM = 5;

/**
 * How far a zoomed image may travel before there is nothing left to bring to
 * centre: at zoom `z` an image of width `w` overhangs `(z − 1) · w`, half of it
 * past each edge.
 *
 * This is the same arithmetic that was written eight times across four surfaces.
 * Those surfaces legitimately differ in what they do with the bound — the poster
 * viewer passes it to `rubberBand` so an overshoot springs back, the commerce
 * stages pass it to `clamp` — but the bound itself is one physical fact about a
 * scaled image, and each copy computing it from its own locals meant a change to
 * one (say, allowing a half-step more travel on a tall photo) silently made the
 * four viewers disagree about how far the same photo can be dragged.
 */
export function zoomPanBounds(
  width: number,
  height: number,
  zoom: number,
): { maxX: number; maxY: number } {
  const factor = (Math.max(zoom, 1) - 1) / 2;
  return { maxX: width * factor, maxY: height * factor };
}

/** A pinch or a zoomed image owns horizontal travel until the image returns to 1×. */
export function useCommercePhotoZoom(
  mediaKey: string,
  maxZoom: number = MAX_INLINE_ZOOM,
  setZoomLock: (key: string, locked: boolean) => void,
  onZoomStart?: () => void,
) {
  const [isZoomed, setIsZoomed] = useState(false);
  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const savedTranslateX = useSharedValue(0);
  const savedTranslateY = useSharedValue(0);
  const isPinching = useSharedValue(false);
  const handedOffPager = useSharedValue(false);
  const updateZoomMode = useCallback((zoomed: boolean) => {
    setIsZoomed(zoomed);
    setZoomLock(mediaKey, zoomed);
  }, [mediaKey, setZoomLock]);
  useEffect(() => () => setZoomLock(mediaKey, false), [mediaKey, setZoomLock]);

  const pinch = Gesture.Pinch()
    .onTouchesDown(({ numberOfTouches }) => {
      if (numberOfTouches < 2 || handedOffPager.value) return;
      handedOffPager.value = true;
      isPinching.value = true;
      runOnJS(setZoomLock)(mediaKey, true);
    })
    .onTouchesUp(({ numberOfTouches }) => {
      if (numberOfTouches < 2) handedOffPager.value = false;
    })
    .onTouchesCancelled(() => {
      handedOffPager.value = false;
    })
    .onStart(() => {
      isPinching.value = true;
      runOnJS(setZoomLock)(mediaKey, true);
      if (onZoomStart) runOnJS(onZoomStart)();
    })
    .onUpdate(({ scale: gestureScale }) => {
      scale.value = Math.min(Math.max(savedScale.value * gestureScale, 1), maxZoom);
    })
    .onEnd((_event, success) => {
      if (success === false) return;
      isPinching.value = false;
      if (scale.value <= 1.01) {
        scale.value = 1;
        savedScale.value = 1;
        translateX.value = 0;
        translateY.value = 0;
        savedTranslateX.value = 0;
        savedTranslateY.value = 0;
        runOnJS(updateZoomMode)(false);
      } else {
        savedScale.value = scale.value;
        runOnJS(updateZoomMode)(true);
      }
    })
    .onFinalize((_event, success) => {
      if (success || !isPinching.value) return;
      isPinching.value = false;
      scale.value = savedScale.value;
      runOnJS(updateZoomMode)(savedScale.value > 1);
    });

  return { isZoomed, pinch, updateZoomMode, scale, savedScale, translateX, translateY, savedTranslateX, savedTranslateY };
}
