import React, { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text } from 'react-native';
import { useAppTheme } from '../../../theme/ThemeContext';
import { DockConstants, PressScale, Radius, Space, Stroke } from '../../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { AnimatedPressable } from '../../AnimatedPressable';

/**
 * The dock's button — ONE owner for the sticky dock's press, state and
 * geometry (eBay 6.280 audit, wave 92 item 1).
 *
 * eBay renders every PDP CTA through one shared button primitive
 * (ButtonComponent + ButtonUiState) so press/state/geometry live in one
 * place. This dock family hand-composed its two action slots as separate
 * AnimatedPressable blocks inside CommerceDetailStateDock — the same press
 * grammar, fill ladder and label-fit guards written twice, one per slot.
 * Both slots now render through this component; the dock keeps the policy
 * (which slot, emphasis, stacking, the commitment haptic) and this component
 * owns the rendering.
 *
 * Why not AppButton: the canonical primitive's ladder is ButtonGeometry
 * (36/48 rungs, fixed radius, sectionTitle label) and it cannot express the
 * dock's states without contortion — no `adjustsFontSizeToFit`/`minimumFontScale`
 * anti-truncation guard on the label, no loading-silhouette minWidth
 * reservation (the measured label width), and its primary-variant haptic
 * default would double-fire against the dock's own commitment haptic. The
 * dock's grammar (full-pill Radius.full, DockConstants.primaryButtonHeight 52,
 * brand fill or quiet outline, dock-owned haptic) is a second ladder, so it
 * gets one owner here — inside the commerce family, not a new global.
 *
 * Haptic ownership stays with the dock: this component passes no
 * `hapticFeedback`, so AnimatedPressable's silent default holds and the
 * dock's `handlePress` remains the only haptic source (medium on the
 * committing action). Screens must not pre-fire their own haptic for actions
 * where the dock owns commitment.
 */
export interface CommerceDockButtonProps {
  label: string;
  /** Dock-guarded press — the dock fires the commitment haptic, then the
   *  action's handler. This component never calls the handler directly. */
  onPress: () => void;
  /** 'primary' is the dominant CTA (52pt full-pill, brand fill or quiet
   *  outline). 'secondary' is the quiet companion (48pt, no fill, no stroke). */
  slot: 'primary' | 'secondary';
  /** Primary slot only. True (default): brand fill with an inverse label.
   *  False: the page-canvas fill with a 1pt border — the quiet primary
   *  treatment a blocked or secondary-tier state wears. */
  emphasized?: boolean;
  /** The dock stacks its actions on compact widths / large accessibility
   *  text; the stacked rungs flex instead of declaring a minWidth. */
  stacked?: boolean;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
}

export function CommerceDockButton({
  label,
  onPress,
  slot,
  emphasized = true,
  stacked = false,
  disabled = false,
  loading = false,
  accessibilityLabel,
}: CommerceDockButtonProps) {
  const { colors } = useAppTheme();
  const isPrimary = slot === 'primary';
  const inactive = disabled || loading;

  // Loading silhouette reservation — the primary CTA reserves the box its
  // label occupied so swapping in the ActivityIndicator never collapses the
  // dock row. Measured per button instance; there is exactly one primary
  // slot per dock, so this is the same measurement the dock used to hold.
  const [labelWidth, setLabelWidth] = useState<number | null>(null);

  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={inactive}
      scaleValue={PressScale.tap}
      activeOpacity={0.85}
      style={
        isPrimary
          ? [
              stacked ? styles.primaryActionStacked : styles.primaryAction,
              {
                backgroundColor: disabled
                  ? colors.surfaceAlt
                  : emphasized
                    ? colors.brand
                    : colors.background,
                borderColor: colors.border,
                borderWidth: emphasized ? 0 : Stroke.standard,
              },
              loading && labelWidth != null
                ? { minWidth: labelWidth + Space.xl * 2 }
                : null,
              disabled && styles.disabled,
            ]
          : [
              stacked ? styles.secondaryActionStacked : styles.secondaryAction,
              disabled && styles.disabled,
            ]
      }
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled, busy: loading }}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={isPrimary ? (emphasized ? colors.textInverse : colors.textPrimary) : colors.textPrimary}
        />
      ) : (
        <Text
          style={[
            styles.actionText,
            {
              color: disabled
                ? colors.textMuted
                : isPrimary
                  ? (emphasized ? colors.textInverse : colors.textPrimary)
                  : colors.textSecondary,
            },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.75}
          maxFontSizeMultiplier={MAX_FONT_SCALE.content}
          onLayout={isPrimary ? (e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 0) setLabelWidth(w);
          } : undefined}
        >
          {label}
        </Text>
      )}
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  // Per Design.md button-primary spec: full-pill (Radius.full), 52px
  // height, brand fill, body-strong typography. The dock micro spec
  // confirms: "Primary CTA: full-pill." The 120pt minWidth keeps a
  // one-word label reading as a dominant control rather than a chip.
  primaryAction: {
    minHeight: DockConstants.primaryButtonHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: DockConstants.primaryActionMinWidth },
  // Stacked primary: flexes to consume available width so the label
  // never truncates on compact widths.
  primaryActionStacked: {
    minHeight: DockConstants.primaryButtonHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    flexShrink: 1 },
  // Per Design.md: secondary is a quiet text control, not a full
  // outlined button. Reduces visual noise so the primary action
  // dominates. Secondary action is a text link to reduce visual
  // competition.
  secondaryAction: {
    minHeight: DockConstants.secondaryButtonHeight,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center' },
  secondaryActionStacked: {
    minHeight: DockConstants.secondaryButtonHeight,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    flexBasis: '40%',
    flexShrink: 0 },
  actionText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  // Disabled state — opacity reduction per research: "Use opacity
  // reduction (40%), avoid graying out (can be confused with secondary
  // actions)."
  disabled: {
    opacity: 0.4 },
});