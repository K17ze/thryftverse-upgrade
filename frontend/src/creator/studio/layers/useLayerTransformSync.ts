import { useEffect } from 'react';
import { useAnimatedReaction, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import type { LayerManipulation, LayerTransformValues } from './layerManipulation';
import { Motion } from '../../../theme/motionTokens';

interface Params {
  canonical: LayerTransformValues;
  values: { x: SharedValue<number>; y: SharedValue<number>; scale: SharedValue<number>; rotation: SharedValue<number> };
  session: SharedValue<LayerManipulation>;
  pending: SharedValue<LayerTransformValues | null>;
  groupActive?: SharedValue<number>;
  isGroupMember?: boolean;
  reducedMotion: boolean;
  spring: Parameters<typeof withSpring>[1];
}

/** A late document acknowledgement must not rewind a newer UI-thread gesture. */
export function useLayerTransformSync({ canonical, values, session, pending, groupActive, isGroupMember, reducedMotion, spring }: Params) {
  const { x, y, scale, rotation } = canonical;
  const { x: px, y: py, scale: scaleSV, rotation: rotationSV } = values;
  const model = useSharedValue(canonical);
  useEffect(() => {
    model.value = { x, y, scale, rotation };
  }, [x, y, scale, rotation, model]);
  useAnimatedReaction(() => ({ canonical: model.value, pending: pending.value, active: session.value.active,
    groupActive: isGroupMember && groupActive?.value === 1 }), (state) => {
    'worklet';
    const expected = state.pending;
    const canonicalValue = state.canonical;
    if (expected) {
      if (Math.abs(expected.x - canonicalValue.x) <= 0.0001 && Math.abs(expected.y - canonicalValue.y) <= 0.0001
        && Math.abs(expected.scale - canonicalValue.scale) <= 0.0001 && Math.abs(expected.rotation - canonicalValue.rotation) <= 0.0001) pending.value = null;
      return;
    }
    if (state.active !== 0 || state.groupActive) return;
    if (reducedMotion) {
      px.value = withTiming(canonicalValue.x, { duration: Motion.duration.instant }); py.value = withTiming(canonicalValue.y, { duration: Motion.duration.instant });
      scaleSV.value = withTiming(canonicalValue.scale, { duration: Motion.duration.instant }); rotationSV.value = withTiming(canonicalValue.rotation, { duration: Motion.duration.instant });
    } else {
      px.value = withSpring(canonicalValue.x, spring); py.value = withSpring(canonicalValue.y, spring);
      scaleSV.value = withSpring(canonicalValue.scale, spring); rotationSV.value = withSpring(canonicalValue.rotation, spring);
    }
  });
}
