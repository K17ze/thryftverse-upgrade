import {
  useSharedValue,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  interpolate,
  Extrapolation,
} from 'react-native-reanimated';
import { useReducedMotion } from '../useReducedMotion';

/**
 * Closet scroll chrome: shared scroll position driving the header-border
 * fade and the pull-to-refresh indicator.
 *
 * The header border and its background exist so the bar stays readable over
 * content that has scrolled under it. Under Reduce Motion they still appear at
 * the midpoint of the same range - the legibility need does not go away with
 * the motion - they just stop fading in over 40 points of scroll.
 */
export function useClosetScroll() {
  const scrollY = useSharedValue(0);
  const reducedMotion = useReducedMotion();

  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      scrollY.value = e.contentOffset.y;
    },
  });

  const headerBgStyle = useAnimatedStyle(() => {
    if (reducedMotion) {
      const engaged = scrollY.value >= 20 ? 1 : 0;
      return { opacity: engaged, borderBottomWidth: engaged };
    }
    return {
      opacity: interpolate(scrollY.value, [0, 40], [0, 1], Extrapolation.CLAMP),
      borderBottomWidth: interpolate(scrollY.value, [0, 40], [0, 1], Extrapolation.CLAMP),
    };
  });

  return { scrollY, scrollHandler, headerBgStyle };
}
