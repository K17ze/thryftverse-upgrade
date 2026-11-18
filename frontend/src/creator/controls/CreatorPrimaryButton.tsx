/**
 * CreatorPrimaryButton — full-width primary action button.
 *
 * Features:
 *   - Filled with theme accent color
 *   - 48pt height minimum
 *   - Press feedback via canonical AnimatedPressable (PressScale.tap)
 *   - Loading spinner replaces label
 *   - Disabled at canonical disabled opacity (State.disabledOpacity)
 *   - Corner radius 12pt
 *   - Bold label
 *   - Selection haptic on press
 *
 * Design references:
 *   - 05_ICONS_BUTTONS_CONTROL_CRAFT.md §2
 *   - AGENTS.md §13 (Control quality — primary actions visually dominant)
 *   - AGENTS.md §17 (Motion and interaction)
 *   - AGENTS.md §27.3 (Flagship spring configs — tap)
 */
import React, { useCallback } from 'react';
import { StyleSheet, ActivityIndicator, View, Text } from 'react-native';
import { CreatorGlyph, IONICONS_MATCH_STROKE, type CreatorGlyphName } from './CreatorGlyph';
import { AppIcon } from '../../components/common/AppIcon';
import { AnimatedPressable } from '../../components/AnimatedPressable';
import { Control, HitSlop, Radius, Space, PressScale, LetterSpacing } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Constants ────────────────────────────────────────────────────────

const MIN_HEIGHT = Control.row;
const LABEL_SIZE = TypographyV2.bodyStrong.size;
const ICON_SIZE = IconSize.md;

// ── Props ────────────────────────────────────────────────────────────

export interface CreatorPrimaryButtonProps {
  /** Button label text. */
  label: string;
  /** Press handler. */
  onPress?: () => void;
  /** Disabled state. */
  disabled?: boolean;
  /** Loading state — spinner replaces label. */
  loading?: boolean;
  /** Optional leading icon (Ionicons name). */
  icon?: string;
  /** Optional leading creator glyph. */
  glyph?: CreatorGlyphName;
  /** Accessibility label override. */
  accessibilityLabel?: string;
  /** Test ID. */
  testID?: string;
}

// ── Component ────────────────────────────────────────────────────────

export function CreatorPrimaryButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  icon,
  glyph,
  accessibilityLabel,
  testID,
}: CreatorPrimaryButtonProps): React.ReactElement {
  const { t } = useAppTranslation('creator');
  const { colors } = useAppTheme();
  const haptic = useHaptic();

  const handlePress = useCallback(() => {
    // Loading keeps the button inert: disableAnimation suppresses the
    // press spring and this guard suppresses the haptic + callback —
    // matching the previous Pressable disabled={isDisabled} contract.
    if (loading) return;
    haptic.selection();
    onPress?.();
  }, [loading, haptic, onPress]);

  const isDisabled = disabled || loading;
  const labelColor = colors.textInverse;

  return (
    <AnimatedPressable
      onPress={handlePress}
      // `disabled` covers the real disabled state only; `loading` uses
      // disableAnimation + the onPress guard so the spinner stays
      // full-opacity and inert, exactly as before. The button draws a
      // Control.row (48pt) box, so the derivation adds no extra slop.
      disabled={disabled}
      disableAnimation={loading}
      scaleValue={PressScale.tap}
      activeOpacity={1}
      hapticFeedback="none"
      hitSlop={HitSlop.around(Control.row)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={t('controls.primaryHint')}
      accessibilityState={{ disabled: isDisabled || undefined, busy: loading || undefined }}
      testID={testID}
    >
      <View
        style={[
          styles.button,
          { backgroundColor: colors.brand, borderRadius: Radius.lg },
        ]}
      >
        {loading ? (
          <ActivityIndicator size="small" color={labelColor} />
        ) : (
          <View style={styles.content}>
            {(icon || glyph) && (
              <View style={styles.iconWrap}>
                {glyph ? (
                  <CreatorGlyph name={glyph} size={ICON_SIZE} colorRole="inverse" strokeWidth={IONICONS_MATCH_STROKE} />
                ) : icon ? (
                  <AppIcon
                    name={icon}
                    size={ICON_SIZE}
                    colorRole="inverse"
                    decorative
                  />
                ) : null}
              </View>
            )}
            <Text
              style={[styles.label, { color: labelColor }]}
              numberOfLines={1}
            >
              {label}
            </Text>
          </View>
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
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontFamily: FontFamily.bold,
    fontSize: LABEL_SIZE,
    letterSpacing: LetterSpacing.normal,
  },
});

export default CreatorPrimaryButton;
