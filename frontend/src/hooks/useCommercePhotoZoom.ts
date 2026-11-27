import { useCallback, useEffect, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue } from 'react-native-reanimated';

/** A pinch or a zoomed image owns horizontal travel until the image returns to 1×. */
export function useCommercePhotoZoom(
  mediaKey: string,
  maxZoom: number,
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
  const updateZoomMode = useCallback((zoomed: boolean) => {
    setIsZoomed(zoomed);
    setZoomLock(mediaKey, zoomed);
  }, [mediaKey, setZoomLock]);
  useEffect(() => () => setZoomLock(mediaKey, false), [mediaKey, setZoomLock]);

  const pinch = Gesture.Pinch()
    .onTouchesDown(({ numberOfTouches }) => {
      if (numberOfTouches < 2) return;
      isPinching.value = true;
      runOnJS(setZoomLock)(mediaKey, true);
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
