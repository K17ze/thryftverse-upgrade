/**
 * HoldToSubmitButton — press-and-hold confirmation button with progress ring.
 *
 * Spec §05: Orders > 5,000 1ZE OR > 5% of public float require hold-to-submit
 * (600ms hold with progress ring + haptic heavy on completion).
 * Below threshold: tap-to-submit with haptic medium.
 * Reduced motion: tap-to-confirm with a confirmation dialog fallback.
 *
 * See docs/coown/flagship-exchange-upgrade/05 §Review & Confirm + 07 §Motion.
 */
import React, { useRef, useCallback, useState } from 'react';
import { View, Pressable, StyleSheet, AccessibilityInfo } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  runOnJS,
  Easing,
  cancelAnimation } from 'react-native-reanimated';
import { useAppTheme } from '../../theme/ThemeContext';
import { ButtonGeometry, Control, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { Motion } from '../../theme/motionTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { AppIcon } from '../common/AppIcon';

const HOLD_DURATION_MS = Motion.duration.crawl;

export interface HoldToSubmitButtonProps {
  /** Whether hold-to-submit is required (above threshold). */
  requireHold: boolean;
  /** Button label (e.g. "Confirm buy"). */
  title: string;
  /** Icon name to show inside the button. */
  iconName?: string;
  /** Whether the button is disabled. */
  disabled?: boolean;
  /** Called when the hold completes (or tap, if below threshold). */
  onSubmit: () => void;
  /** Accessibility label. */
  accessibilityLabel?: string;
  /** Optional accent fill — direction colour for commit actions
   *  (buy=coownUp, sell=coownDown). Defaults to brand. The label text
   *  stays explicit so direction is never colour-only. */
  accentColor?: string;
}

export function HoldToSubmitButton({
  requireHold,
  title,
  iconName,
  disabled,
  onSubmit,
  accessibilityLabel,
  accentColor }: HoldToSubmitButtonProps) {
  const { colors } = useAppTheme();
  const reducedMotion = useReducedMotion();
  const haptic = useHaptic();
  const progress = useSharedValue(0);
  const [isHolding, setIsHolding] = useState(false);
  const completedRef = useRef(false);

  const triggerSubmit = useCallback(() => {
    haptic.heavy();
    onSubmit();
  }, [haptic, onSubmit]);

  const handlePressIn = useCallback(() => {
    if (disabled) return;
    if (!requireHold || reducedMotion) {
      // Tap-to-submit path
      return;
    }
    completedRef.current = false;
    setIsHolding(true);
    progress.value = withTiming(
      1,
      { duration: HOLD_DURATION_MS, easing: Easing.linear },
      (finished) => {
        if (finished && !completedRef.current) {
          completedRef.current = true;
          runOnJS(triggerSubmit)();
        }
      }
    );
  }, [disabled, requireHold, reducedMotion, progress, triggerSubmit]);

  const handlePressOut = useCallback(() => {
    if (disabled) return;
    if (!requireHold || reducedMotion) {
      return;
    }
    cancelAnimation(progress);
    progress.value = withTiming(0, { duration: Motion.duration.fast });
    setIsHolding(false);
  }, [disabled, requireHold, reducedMotion, progress]);

  const handleTap = useCallback(() => {
    if (disabled) return;
    if (!requireHold || reducedMotion) {
      triggerSubmit();
    }
  }, [disabled, requireHold, reducedMotion, triggerSubmit]);

  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: progress.value }] }));

  const bgColor = disabled ? colors.surfaceAlt : (accentColor ?? colors.brand);
  const textColor = disabled ? colors.textMuted : colors.background;

  const a11yHint = requireHold && !reducedMotion
    ? 'Press and hold to confirm'
    : 'Double tap to confirm';

  return (
    <Pressable
      onPress={handleTap}
      onPressIn={handlePressIn}
      onPressOut={handlePressOut}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={a11yHint}
      accessibilityState={{ disabled: !!disabled }}
      style={[styles.button, { backgroundColor: bgColor }]}
    >
      {/* Progress ring — scales from 0 to 1 during hold */}
      {requireHold && !reducedMotion && (
        <Reanimated.View
          style={[styles.ring, ringStyle, { borderColor: textColor }]}
          pointerEvents="none"
        />
      )}

      <View style={styles.content}>
        {iconName && (
          <AppIcon name={iconName} size="sm" color={textColor} decorative />
        )}
        <Reanimated.Text
          style={[styles.label, { color: textColor }]}
          numberOfLines={1}
        >
          {isHolding && requireHold && !reducedMotion ? 'Hold to confirm…' : title}
        </Reanimated.Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    // A 48dp labelled commit action draws the published large-button rung
    // (`ButtonGeometry.lg`: 48dp min height, 16dp rounding, 16/8dp padding)
    // — the hand-rolled 48/r8/20dp box it replaces drew none of them.
    borderRadius: ButtonGeometry.lg.radius,
    paddingVertical: ButtonGeometry.lg.paddingVertical,
    paddingHorizontal: ButtonGeometry.lg.paddingHorizontal,
    alignItems: 'center',
    justifyContent: 'center',
    // Labelled 48pt commit action: the drawn box already clears the floor.
    // Naming Control.hit declares the >=44pt target without padding that
    // would steal touch area from neighbouring ticket rows.
    minWidth: Control.hit,
    minHeight: ButtonGeometry.lg.minHeight,
    overflow: 'hidden' },
  ring: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    // The hold-progress ring is a state ring on the control, not an outline:
    // `Stroke.emphasis` is the named 2dp role it replaces.
    borderWidth: Stroke.emphasis,
    borderRadius: ButtonGeometry.lg.radius },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: ButtonGeometry.lg.iconGap },
  label: {
    // The canonical large-button label: 16sp semibold, the same rung AppButton
    // draws at this height.
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing } });
