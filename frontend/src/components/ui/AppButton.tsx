import React from 'react';
import { AccessibilityRole, ActivityIndicator, PressableProps, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { ButtonGeometry, PressScale, Space, State, Stroke } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';

// ============================================================================
// SIMPLIFIED BUTTON COMPONENT (Phase 0 Cleanup)
// 5 variants: primary | secondary | danger | ghost | tertiary
// Uses 5-core color palette
// ============================================================================

export type AppButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'tertiary';
export type AppButtonSize = 'sm' | 'md' | 'lg';
type AppButtonHapticFeedback = 'none' | 'light' | 'medium' | 'heavy' | 'selection';

interface AppButtonProps {
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  trailingIcon?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  titleStyle?: StyleProp<TextStyle>;
  subtitleStyle?: StyleProp<TextStyle>;
  iconContainerStyle?: StyleProp<ViewStyle>;
  trailingIconContainerStyle?: StyleProp<ViewStyle>;
  align?: 'start' | 'center';
  activeOpacity?: number;
  hapticFeedback?: AppButtonHapticFeedback;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: PressableProps['accessibilityState'];
  onLongPress?: PressableProps['onLongPress'];
}

type VariantTokens = {
  backgroundColor: string;
  borderColor: string;
  titleColor: string;
  subtitleColor: string;
};

function resolveVariantTokens(variant: AppButtonVariant, colors: ThemeColors): VariantTokens {
  switch (variant) {
    case 'secondary':
      return {
        backgroundColor: colors.surface,
        borderColor: colors.border,
        titleColor: colors.textPrimary,
        subtitleColor: colors.textSecondary };
    case 'ghost':
      return {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        titleColor: colors.textPrimary,
        subtitleColor: colors.textSecondary };
    // The quiet action role — no fill, no stroke, brand ink (wave 91,
    // Pinterest GestaltButton's Tertiary color role). This names the grammar
    // the filter family used to hand-roll per surface: `variant="secondary"`
    // stripped of its fill and border through style overrides, re-inked
    // through a titleStyle. The role owns the colour grammar; a surface keeps
    // only genuinely local geometry (a compact rung beside a dense field).
    // Label weight/size stays the rung's — a tertiary BUTTON wears the ladder,
    // it is not a link.
    case 'tertiary':
      return {
        backgroundColor: 'transparent',
        borderColor: 'transparent',
        titleColor: colors.brand,
        subtitleColor: colors.brand };
    case 'danger':
      // The label sits on the danger FILL, so it is painted from the fill's own
      // foreground pair. `background`/`textInverse` invert against `brand`, not
      // against `danger`: the near-black label measured 2.40:1 here in dark
      // (color.md CO-1/CO-2). `onDanger` measures 8.74 on this fill in both
      // themes. The `primary` variant keeps its inverse label, which measures
      // 18.48 dark / 18.88 light on `brand`.
      return {
        backgroundColor: colors.danger,
        borderColor: colors.danger,
        titleColor: colors.onDanger,
        subtitleColor: colors.onDanger };
    case 'primary':
    default:
      return {
        backgroundColor: colors.brand,
        borderColor: colors.brand,
        titleColor: colors.background,
        subtitleColor: colors.background };
  }
}

function resolveSizeStyle(size: AppButtonSize): ViewStyle {
  switch (size) {
    case 'sm':
      return styles.sizeSm;
    case 'lg':
      return styles.sizeLg;
    case 'md':
    default:
      return styles.sizeMd;
  }
}

export function AppButton({
  title,
  subtitle,
  icon,
  trailingIcon,
  onPress,
  disabled,
  loading,
  variant = 'primary',
  size = 'md',
  style,
  contentStyle,
  titleStyle,
  subtitleStyle,
  iconContainerStyle,
  trailingIconContainerStyle,
  align,
  activeOpacity = 0.9,
  hapticFeedback,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole,
  accessibilityState,
  onLongPress }: AppButtonProps) {
  const { colors } = useAppTheme();
  const tokens = resolveVariantTokens(variant, colors);
  const resolvedAlign = align ?? (subtitle ? 'start' : 'center');
  // Haptic default — primary actions get a medium impact, all other variants
  // get a light impact. Most call sites don't opt in, so this ensures every
  // button communicates its press natively without each caller repeating the
  // prop. Explicit `hapticFeedback` overrides still win.
  const resolvedHaptic = hapticFeedback ?? (variant === 'primary' ? 'medium' : 'light');

  return (
    <AnimatedPressable
      style={[
        styles.base,
        resolveSizeStyle(size),
        {
          backgroundColor: tokens.backgroundColor,
          borderColor: tokens.borderColor },
        resolvedAlign === 'start' && styles.alignStart,
        disabled && styles.disabled,
        style,
      ]}
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={activeOpacity}
      disableAnimation={false}
      scaleValue={PressScale.gentle}
      hapticFeedback={resolvedHaptic}
      accessibilityLabel={accessibilityLabel ?? [title, subtitle].filter(Boolean).join(', ')}
      accessibilityHint={accessibilityHint}
      accessibilityRole={accessibilityRole}
      accessibilityState={{ ...accessibilityState, busy: !!loading || !!accessibilityState?.busy }}
      onLongPress={onLongPress}
    >
      <View style={[styles.contentRow, resolvedAlign === 'center' && styles.contentCentered, contentStyle]}>
        {loading ? (
          <ActivityIndicator size="small" color={tokens.titleColor} />
        ) : (
          <>
            {icon ? (
              <View style={[styles.iconWrap, iconContainerStyle]}>
                {icon}
              </View>
            ) : null}
            <View style={[styles.textCol, resolvedAlign === 'center' && styles.textColCentered]}>
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE.content} style={[styles.title, size === 'sm' && styles.titleSm, { color: tokens.titleColor }, titleStyle]}>{title}</Text>
              {subtitle ? (
                <Text style={[styles.subtitle, { color: tokens.subtitleColor }, subtitleStyle]}>{subtitle}</Text>
              ) : null}
            </View>
            {trailingIcon ? (
              <View style={[styles.iconWrap, trailingIconContainerStyle]}>
                {trailingIcon}
              </View>
            ) : null}
          </>
        )}
      </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderWidth: Stroke.standard,
    overflow: 'hidden',
    justifyContent: 'center',
    minWidth: 0 },
  alignStart: {
    alignItems: 'flex-start' },
  disabled: {
    opacity: State.disabledOpacity },
  // The compact rung of Pinterest's two-rung button ladder — 36dp min height,
  // 12dp rounding, 12dp horizontal padding (`comp_button_small_*`, published
  // here as `ButtonGeometry.sm`). It is the only sub-48 box a labelled button
  // may draw: the 44/52/56 heights the ladder carried before are gone, and the
  // 36pt rung is registered in controlBoxContract's FLOOR_REGISTER rather than
  // borrowed silently.
  sizeSm: {
    minHeight: ButtonGeometry.sm.minHeight,
    borderRadius: ButtonGeometry.sm.radius,
    paddingHorizontal: ButtonGeometry.sm.paddingHorizontal },
  // The canonical rung — `ButtonGeometry.lg` publishes Pinterest
  // `comp_button_large_*` = 48dp min height, 16dp rounding, 16dp horizontal
  // padding (eBay `ui_ebaybutton_height` = 48dp and Depop `min_touch_area_size`
  // = 48dp agree on the height). md and lg share it: the reference ladder has
  // exactly two rungs, so there is no third height for the middle size to
  // claim and no radius that changes with size.
  sizeMd: {
    minHeight: ButtonGeometry.lg.minHeight,
    borderRadius: ButtonGeometry.lg.radius,
    paddingHorizontal: ButtonGeometry.lg.paddingHorizontal },
  sizeLg: {
    minHeight: ButtonGeometry.lg.minHeight,
    borderRadius: ButtonGeometry.lg.radius,
    paddingHorizontal: ButtonGeometry.lg.paddingHorizontal },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // `comp_button_icon_padding` = 6 — the icon/label gap is part of the
    // button's published geometry (`ButtonGeometry.lg.iconGap` —
    // `ButtonGeometry.sm.iconGap` is the same rung).
    gap: ButtonGeometry.lg.iconGap },
  contentCentered: {
    justifyContent: 'center' },
  // Icon wrapper — transparent centering only. Per AGENTS.md §4, do not
  // render a visible grey circle around the glyph; the icon renders directly
  // with transparent background. The 44pt hit target is the button itself.
  iconWrap: {
    alignItems: 'center',
    justifyContent: 'center' },
  textCol: {
    flex: 1,
    flexShrink: 1,
    justifyContent: 'center' },
  textColCentered: {
    alignItems: 'center',
    flex: 0,
    flexShrink: 1 },
  // Button labels are chrome, not body copy: Pinterest sizes them 16sp at the
  // large rung (`comp_button_large_text_size`, ui_300) at semibold. The app's
  // 16pt semibold role is `sectionTitle`.
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  // The small rung's label is 14sp in the reference (`comp_button_small_text_size`,
  // ui_200); `bodyStrong` is the closest existing semibold role at 15pt.
  titleSm: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  subtitle: {
    marginTop: Space.xxs,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing } });
