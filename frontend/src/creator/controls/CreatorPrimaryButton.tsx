/**
 * CreatorPrimaryButton — full-width primary action button.
 *
 * Features:
 *   - Filled with theme accent color
 *   - 52pt height: `DockConstants.primaryButtonHeight`, the published primary-CTA rung
 *   - Press feedback via canonical AnimatedPressable (PressScale.tap)
 *   - Loading spinner replaces label
 *   - Disabled at canonical disabled opacity (State.disabledOpacity)
 *   - Pill radius (Radius.full), matching every other primary CTA in the app
 *   - Bold label
 *   - Selection haptic on press
 *   - Optional contextual accessibility hint (a scheduled publish says when it goes live)
 *
 * Why the rung is 52 and not 48: `Control.row` is the row rung. This control is a
 * primary CTA, and the app publishes one primary-CTA rung — `DockConstants.primaryButtonHeight`
 * (52pt, `Radius.full`) — which login, sign-up, checkout, the commerce detail dock, profile
 * sheets, the seller hub, the catalogue-import flow and this department's own publish sheet
 * already draw. A control that claims to be the department's primary action but draws the row
 * rung is a second grammar: the same button would read 48pt with square corners in the editor
 * and 52pt as a pill everywhere else.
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
import { DockConstants, Radius, Space, PressScale, LetterSpacing } from '../../theme/designTokens';
import { IconSize } from '../../theme/iconTokens';
import { FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';

// ── Constants ────────────────────────────────────────────────────────

const MIN_HEIGHT = DockConstants.primaryButtonHeight;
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
  /**
   * What happens on activation, in the caller's words. The default describes the
   * generic case; a surface that knows more (a publish scheduled for 18:40, a share
   * that stays private) says more, and that is the more useful announcement.
   */
  accessibilityHint?: string;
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
  accessibilityHint,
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
      // full-opacity and inert, exactly as before. No hit slop: the box
      // already measures DockConstants.primaryButtonHeight (52pt), which is
      // above the 48pt target, so extra slop would only widen it further.
      disabled={disabled}
      disableAnimation={loading}
      scaleValue={PressScale.tap}
      activeOpacity={1}
      hapticFeedback="none"
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint ?? t('controls.primaryHint')}
      accessibilityState={{ disabled: isDisabled || undefined, busy: loading || undefined }}
      testID={testID}
    >
      <View
        style={[
          styles.button,
          { backgroundColor: colors.brand, borderRadius: Radius.full },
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
