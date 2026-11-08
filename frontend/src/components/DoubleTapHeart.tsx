/**
 * DoubleTapHeart - Instagram-style double-tap to like
 * Shows animated heart overlay on double tap
 */
import React, { useCallback } from 'react';
import { View, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSequence,
  withDelay,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useHaptic } from '../hooks/useHaptic';
import { AppIcon } from './common/AppIcon';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { useAppTheme } from '../theme/ThemeContext';
import { Motion } from '../theme/motionTokens';
import { ZIndex } from '../theme/designTokens';

interface Props {
  /** Whether the item is already liked */
  isLiked: boolean;
  /** Callback when like is triggered */
  onLike: () => void;
  /** Children to render inside the gesture detector */
  children: React.ReactNode;
  /** Size of the heart animation */
  heartSize?: number;
}

export function DoubleTapHeart({
  isLiked,
  onLike,
  children,
  heartSize = 80,
}: Props) {
  const haptic = useHaptic();
  const reducedMotionEnabled = useReducedMotion();
  const { colors } = useAppTheme();
  const heartScale = useSharedValue(0);
  const heartOpacity = useSharedValue(0);

  const triggerLike = useCallback(() => {
    if (!isLiked) {
      haptic.patterns.like();
      onLike();
    }

    if (reducedMotionEnabled) {
      return;
    }

    // Reset and trigger animation
    heartScale.value = 0;
    heartOpacity.value = 1;

    // Clean scale-up with ease-out, hold, then fade out
    heartScale.value = withSequence(
      withTiming(1.2, { duration: Motion.duration.pressRelease, easing: Easing.out(Easing.quad) }),
      withTiming(1.2, { duration: Motion.duration.slower }),
      withTiming(0, { duration: Motion.duration.normal, easing: Easing.in(Easing.quad) })
    );
    heartOpacity.value = withSequence(
      withTiming(1, { duration: Motion.duration.fast }),
      withDelay(620, withTiming(0, { duration: Motion.duration.normal }))
    );
  }, [isLiked, onLike, haptic, reducedMotionEnabled, heartScale, heartOpacity]);

  const gesture = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd(() => {
      runOnJS(triggerLike)();
    });

  const heartStyle = useAnimatedStyle(() => ({
    transform: [{ scale: heartScale.value }],
    opacity: heartOpacity.value,
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View style={styles.container}>
        {children}

        {/* Animated heart overlay */}
        <Animated.View style={[styles.heartOverlay, heartStyle]} pointerEvents="none">
          <AppIcon concept="heart" variant="filled" size={heartSize} color="dangerText" decorative />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  heartOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: ZIndex.elevated,
  },
});

export default DoubleTapHeart;
