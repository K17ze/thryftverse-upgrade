/**
 * GestureBadge — floating transform indicator (Snapchat/Instagram pattern).
 *
 * A compact pill that appears near the actively manipulated layer showing the
 * real-time scale percentage or rotation degrees. Positioned above the
 * layer's center and driven by Reanimated shared values so it tracks the
 * layer in real-time during drag/pinch/rotate.
 *
 * Visual-only — `pointerEvents="none"` so it never intercepts gestures.
 * Respects `useReducedMotion` (instant appear/disappear when enabled).
 *
 * Per AGENTS.md §4: a single small pill, restrained chrome, one motion
 * language. The badge is a semi-transparent dark pill with white text —
 * readable over any content, not a decorated card. The pill fill is the
 * canonical on-media chip token (ScrimChrome.chip), never a themed surface
 * token that flips light/dark over the media.
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  type SharedValue } from 'react-native-reanimated';
import { Space, Radius, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useAppTheme } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Motion } from '../../theme/motionTokens';
import { ScrimChrome } from '../shared/scrimChrome';

// Instagram's rotation pill (PillDegreeLabelManager.setDegree — REA on
// Instagram 454.0.0.54.77) schedules a 750 ms delayed hide when the gesture
// value neutralises and cancels it (Handler.removeMessages) whenever the value
// changes again, so the final number stays readable for a beat after the
// finger lifts instead of vanishing with it. This badge mirrors that grammar:
// on gesture end (badgeText → null) the last value holds for HOLD_MS before
// fading; a new gesture cancels the pending hide.
const HOLD_MS = 750;

export interface GestureBadgeProps {
  /** Current badge text (e.g. "120%" or "45°"). `null` = hidden (fade-out). */
  badgeText: string | null;
  /** Shared value for the layer's center x in canvas pixels. Drives
   *  real-time horizontal tracking during drag. */
  positionXSv: SharedValue<number>;
  /** Shared value for the layer's center y in canvas pixels. Drives
   *  real-time vertical tracking during drag. */
  positionYSv: SharedValue<number>;
  /** Pixel offset above the layer center (positive = higher). Default 60. */
  offsetY?: number;
}

export function GestureBadge({
  badgeText,
  positionXSv,
  positionYSv,
  offsetY = 60 }: GestureBadgeProps) {
  const reducedMotion = useReducedMotion();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const opacitySV = useSharedValue(0);
  const scaleSV = useSharedValue(reducedMotion ? 1 : 0.85);
  // Hold the last text so it remains visible during the hold + fade-out when
  // badgeText becomes null (gesture end).
  const [displayText, setDisplayText] = useState('');
  // Pending hide timer (IG grammar: hold the final value, then fade). Tracked
  // in a ref and cleared on unmount so no timer leaks (AGENTS.md §37.8).
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (badgeText !== null) {
      // Active or continued gesture — cancel any pending hide and show the value.
      if (hideTimer.current !== null) {
        clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
      setDisplayText(badgeText);
      if (reducedMotion) {
        opacitySV.value = 1;
        scaleSV.value = 1;
      } else {
        opacitySV.value = withTiming(1, {
          duration: Motion.duration.fast,
          easing: Motion.easing.entrance });
        scaleSV.value = withSpring(1, Motion.spring.layerLift);
      }
    } else {
      // Gesture end — hold the last value for HOLD_MS so it stays readable
      // after the finger lifts, then fade. A new gesture before the timer
      // fires cancels this (the IG removeMessages pattern).
      if (hideTimer.current !== null) clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => {
        hideTimer.current = null;
        // displayText retains the last value for the exit.
        if (reducedMotion) {
          opacitySV.value = 0;
        } else {
          opacitySV.value = withTiming(0, {
            duration: Motion.duration.fast,
            easing: Motion.easing.exit });
          scaleSV.value = withSpring(0.85, Motion.spring.layerLift);
        }
      }, HOLD_MS);
    }
  }, [badgeText, reducedMotion, opacitySV, scaleSV]);

  // Clear a pending hide on unmount — no timer leak.
  useEffect(() => () => {
    if (hideTimer.current !== null) clearTimeout(hideTimer.current);
  }, []);

  // Position + appearance in one animated style so the pill tracks the
  // layer center on the UI thread without JS bridge hops.
  const containerStyle = useAnimatedStyle(() => ({
    left: positionXSv.value,
    top: positionYSv.value - offsetY,
    opacity: opacitySV.value,
    transform: [{ scale: scaleSV.value }] }));

  return (
    <Reanimated.View
      style={[styles.anchor, containerStyle]}
      pointerEvents="none"
      accessibilityLabel={badgeText ? t('gestureBadge.transformA11y', { value: badgeText }) : undefined}
      accessibilityHint={t('gestureBadge.hint')}
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
    >
      <View style={[styles.pill, { backgroundColor: ScrimChrome.chip }]}>
        <Text style={[styles.text, { color: colors.scrimTextPrimary }]} numberOfLines={1}>
          {displayText}
        </Text>
      </View>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  // Zero-width anchor at the layer center — the pill centers on this point
  // so it stays horizontally centered regardless of text length.
  anchor: {
    position: 'absolute',
    width: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 50 },
  pill: {
    borderRadius: Radius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs },
  text: {
    fontFamily: FontFamily.semibold,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    letterSpacing: 0.3 } });
