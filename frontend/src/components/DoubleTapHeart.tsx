/**
 * DoubleTapHeart — double-tap gesture + affirm feedback for a media tile.
 *
 * Contract (callers uphold):
 *  - `onLike` fires on EVERY double-tap; the caller owns the like/unlike
 *    decision. This component no longer gates the action on `isLiked` —
 *    gating made the like one-way (no path back from the feed) and replayed
 *    the affirm burst over no-ops.
 *  - This component owns the single semantic haptic per action: the like
 *    pattern for the affirm, a light tap for the cancel. Callers must not
 *    add a second haptic (the home card used to — every like pulsed twice).
 *  - The heart burst plays on the affirm only; the cancel is
 *    feedback-light. Asymmetric grammar per §27.9 S1 — the same split
 *    LookLikeBadge ships for its fill moment. The burst's scale peak is the
 *    shared `FillMoment.affirmScale` (wave 91): one authored scale signature
 *    for the affirm moment across the app — the burst keeps its own
 *    hold-and-fade envelope because it is an overlay reveal, not a button
 *    settle, but it never re-declares the target locally.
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
import { FillMoment, Motion } from '../theme/motionTokens';
import { ZIndex } from '../theme/designTokens';

interface Props {
  /** Pre-toggle membership. Decides the feedback direction: unliked → this
   *  double-tap affirms (burst + like haptic); liked → it cancels (light
   *  haptic, no burst). */
  isLiked: boolean;
  /** Called on every double-tap; the caller toggles like/unlike. */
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
    const affirms = !isLiked;
    onLike();

    // One semantic haptic per action, owned here: the affirm earns the like
    // pattern; the cancel gets a light tap.
    if (affirms) haptic.patterns.like(); else haptic.light();

    // The burst belongs to the affirm only — replaying it over an already
    // liked item (or an unlike) would celebrate an action that did not
    // happen.
    if (reducedMotionEnabled || !affirms) {
      return;
    }

    // Reset and trigger animation
    heartScale.value = 0;
    heartOpacity.value = 1;

    // Clean scale-up to the shared affirm peak with ease-out, hold, then
    // fade out. The peak is `FillMoment.affirmScale` — the one scale
    // signature for the affirm moment (wave 91); the envelope below stays
    // the burst's own (overlay reveal: grow, hold, fade), not the hook's
    // pop-and-settle.
    heartScale.value = withSequence(
      withTiming(FillMoment.affirmScale, { duration: Motion.duration.pressRelease, easing: Easing.out(Easing.quad) }),
      withTiming(FillMoment.affirmScale, { duration: Motion.duration.slower }),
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
