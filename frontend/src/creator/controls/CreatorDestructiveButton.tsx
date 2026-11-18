/**
 * CreatorDestructiveButton — destructive action button with confirmation.
 *
 * Features:
 *   - Red tint, not filled (restrained visual weight for destructive actions)
 *   - Two-press confirmation: first press shows "Are you sure?" state,
 *     second press within 3s confirms the action
 *   - Warning haptic on first press
 *   - Error haptic on confirm
 *   - Press feedback via canonical AnimatedPressable (PressScale.tap)
 *   - Disabled at canonical disabled opacity (State.disabledOpacity)
 *   - Loading spinner replaces label
 *   - Corner radius 12pt
 *   - Auto-resets to initial state after 3s timeout
 *
 * Design references:
 *   - 05_ICONS_BUTTONS_CONTROL_CRAFT.md §2
 *   - AGENTS.md §13 (Destructive actions clearly separated and confirmed)
 *   - AGENTS.md §17 (Motion and interaction)
 *   - AGENTS.md §27.3 (Flagship spring configs — tap)
 */
import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, ActivityIndicator, View, Text } from 'react-native';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Control, HitSlop, PressScale, Radius, Space, Stroke, LetterSpacing } from '../../theme/designTokens';
import { FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Constants ────────────────────────────────────────────────────────

const MIN_HEIGHT = Control.row;
const PRESS_SCALE = PressScale.tap;
const LABEL_SIZE = TypographyV2.bodyStrong.size;
const CONFIRM_TIMEOUT_MS = 3000;

// ── Props ────────────────────────────────────────────────────────────

export interface CreatorDestructiveButtonProps {
  /** Button label text (e.g. "Delete"). */
  label: string;
  /** Press handler — called only on confirm (second press). */
  onPress?: () => void;
  /** Disabled state. */
  disabled?: boolean;
  /** Loading state — spinner replaces label. */
  loading?: boolean;
  /** Accessibility label override. */
  accessibilityLabel?: string;
  /** Test ID. */
  testID?: string;
}

// ── Component ────────────────────────────────────────────────────────

export function CreatorDestructiveButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  accessibilityLabel,
  testID,
}: CreatorDestructiveButtonProps): React.ReactElement {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();

  const [confirming, setConfirming] = useState(false);
  const confirmTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearConfirmTimeout = useCallback(() => {
    if (confirmTimeoutRef.current) {
      clearTimeout(confirmTimeoutRef.current);
      confirmTimeoutRef.current = null;
    }
  }, []);

  const resetConfirm = useCallback(() => {
    setConfirming(false);
    clearConfirmTimeout();
  }, [clearConfirmTimeout]);

  const handlePress = useCallback(() => {
    // Loading keeps the button inert: disableAnimation suppresses the
    // press spring and this guard suppresses the haptics + callback —
    // matching the previous Pressable disabled={isDisabled} contract.
    if (loading) return;

    if (!confirming) {
      // First press — enter confirmation state
      haptic.warning();
      setConfirming(true);
      // Auto-reset after 3s
      clearConfirmTimeout();
      confirmTimeoutRef.current = setTimeout(() => {
        resetConfirm();
      }, CONFIRM_TIMEOUT_MS);
    } else {
      // Second press — confirm the destructive action
      haptic.error();
      clearConfirmTimeout();
      setConfirming(false);
      onPress?.();
    }
  }, [loading, confirming, haptic, clearConfirmTimeout, resetConfirm, onPress]);

  // Cleanup on unmount
  React.useEffect(() => {
    return () => clearConfirmTimeout();
  }, [clearConfirmTimeout]);

  const isDisabled = disabled || loading;
  // Fill vs foreground roles (theme contract): `danger` is the fill accent,
  // `dangerText` is the readable foreground for borders, labels and spinner.
  const dangerFill = colors.danger;
  const dangerForeground = colors.dangerText;

  return (
    <AnimatedPressable
      onPress={handlePress}
      // `disabled` covers the real disabled state only; `loading` uses
      // disableAnimation + the onPress guard so the spinner stays
      // full-opacity and inert, exactly as before. The button draws a
      // Control.row (48pt) box, so the derivation adds no extra slop.
      disabled={disabled}
      disableAnimation={loading}
      scaleValue={PRESS_SCALE}
      activeOpacity={1}
      hapticFeedback="none"
      hitSlop={HitSlop.around(Control.row)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (confirming ? t('controls.confirmA11y', { label }) : label)}
      accessibilityState={{ disabled: isDisabled || undefined }}
      accessibilityHint={confirming ? t('controls.confirmHint') : undefined}
      testID={testID}
    >
      <View
        style={[
          styles.button,
          {
            borderRadius: Radius.lg,
            backgroundColor: confirming ? dangerFill : 'transparent',
            borderWidth: Stroke.standard,
            borderColor: dangerForeground,
          },
        ]}
      >
        {loading ? (
          <ActivityIndicator
            size="small"
            color={confirming ? colors.textInverse : dangerForeground}
          />
        ) : (
          <Text
            style={[
              styles.label,
              { color: confirming ? colors.textInverse : dangerForeground },
            ]}
            numberOfLines={1}
          >
            {confirming ? t('controls.confirmLabel') : label}
          </Text>
        )}
      </View>
    </AnimatedPressable>
  );
}

// ── Styles ───────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  label: {
    fontFamily: FontFamily.bold,
    fontSize: LABEL_SIZE,
    letterSpacing: LetterSpacing.normal,
  },
});

export default CreatorDestructiveButton;
