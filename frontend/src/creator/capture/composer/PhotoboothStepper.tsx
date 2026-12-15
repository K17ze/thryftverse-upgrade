import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import { Radius, Stroke, Space, Typography } from '../../../theme/designTokens';
import { Motion } from '../../../theme/motionTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { useReducedMotion } from '../../../hooks/useReducedMotion';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import { SHUTTER_SIZE } from './../camera/ShutterButton';
import { AppIcon } from '../../../components/common/AppIcon';
import { AnimatedPressable } from '../../../components/AnimatedPressable';

// ── Photobooth stepper ───────────────────────────────────────────────
// While a photobooth strip runs, the shutter becomes a progress stepper
// (Snap/IG grammar): the same 78pt ring silhouette stays in place so the
// capture control never jumps, and inside it a row of pips fills as each
// real capture lands. The in-flight pip pulses so the beat cadence is
// readable without a numeric countdown. Tapping the ring — or the small
// cancel badge — aborts the sequence; a cancelled strip commits nothing.

const PIP_SIZE = 9;
const PIP_GAP = 6;
// Cancel badge pinned to the ring's lower-right — the ✕ affordance is a
// deliberate target, not a gesture the user has to discover.
const CANCEL_BADGE = 24;

export interface PhotoboothStepperProps {
  /** 0-based index of the in-flight shot (0..frameCount-1). */
  frame: number;
  /** Total frames in the strip. */
  frameCount: number;
  /** Aborts the sequence — the partial strip is discarded. */
  onCancel: () => void;
}

export function PhotoboothStepper({
  frame,
  frameCount,
  onCancel,
}: PhotoboothStepperProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('creator');
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  // The in-flight pip breathes between beats — one timing loop, killed
  // the moment the sequence (or the component) ends.
  useEffect(() => {
    if (reducedMotion) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(withTiming(0.55, { duration: Motion.duration.slower }), -1, true);
    return () => cancelAnimation(pulse);
  }, [pulse, reducedMotion]);

  const activePipStyle = useAnimatedStyle(() => ({ opacity: pulse.value }));
  const pipsWidth = frameCount * PIP_SIZE + (frameCount - 1) * PIP_GAP;

  return (
    <View style={styles.wrap}>
      <AnimatedPressable
        onPress={onCancel}
        accessibilityLabel={t('camera.photoboothCancel')}
        accessibilityHint={t('camera.photoboothCancelHint')}
        accessibilityRole="button"
        style={[styles.ring, { borderColor: colors.scrimTextPrimary, width: SHUTTER_SIZE, height: SHUTTER_SIZE }]}
      >
        <View style={[styles.pipRow, { width: pipsWidth }]}>
          {Array.from({ length: frameCount }, (_, i) => {
            const done = i < frame;
            const active = i === frame;
            return (
              <View key={i} style={styles.pipSlot}>
                {active ? (
                  <Reanimated.View
                    style={[
                      styles.pip,
                      { borderColor: colors.scrimTextPrimary },
                      activePipStyle,
                    ]}
                  />
                ) : (
                  <View
                    style={[
                      styles.pip,
                      { borderColor: colors.scrimTextPrimary },
                      done && { backgroundColor: colors.scrimTextPrimary },
                    ]}
                  />
                )}
              </View>
            );
          })}
        </View>
      </AnimatedPressable>
      {/* Cancel badge — explicit ✕ affordance (the ring tap also
          cancels; the badge makes the grammar discoverable). */}
      <AnimatedPressable
        onPress={onCancel}
        accessibilityLabel={t('camera.photoboothCancel')}
        accessibilityHint={t('camera.photoboothCancelHint')}
        accessibilityRole="button"
        style={[styles.cancelBadge, { backgroundColor: colors.mediaOverlayScrim }]}
      >
        <AppIcon concept="close" size="sm" color="scrimTextPrimary" decorative />
      </AnimatedPressable>
      <Text
        style={[styles.progressLabel, { color: colors.scrimTextSecondary }]}
        accessibilityLiveRegion="polite"
      >
        {t('camera.photoboothProgress', { current: Math.min(frame + 1, frameCount), count: frameCount })}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: 'center',
    justifyContent: 'center' },
  ring: {
    borderRadius: Radius.full,
    borderWidth: Stroke.emphasis,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent' },
  pipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between' },
  pipSlot: {
    width: PIP_SIZE,
    height: PIP_SIZE },
  pip: {
    width: PIP_SIZE,
    height: PIP_SIZE,
    borderRadius: Radius.full,
    borderWidth: Stroke.emphasis },
  cancelBadge: {
    position: 'absolute',
    right: -2,
    bottom: 12,
    width: CANCEL_BADGE,
    height: CANCEL_BADGE,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  progressLabel: {
    marginTop: Space.xs,
    fontSize: TypographyV2.meta.size,
    fontFamily: Typography.family.medium },
});
