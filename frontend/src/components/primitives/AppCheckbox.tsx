import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { HitSlop } from '../../theme/designTokens';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
  interpolateColor } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { useHaptics } from '../../platform/haptics';
import { REDUCED_SPRING } from '../../theme/motionTokens';
import { Control, Radius, Space, State, Stroke } from '../../theme/designTokens';
import { strokeFor } from '../../theme/iconTokens';
import { TypographyV2 } from '../../theme/typography.v2';

const ReanimatedView = Reanimated.View;

const BOX_SIZE = 24;
// Pinterest `comp_checkbox_rounding_container_md` = 8dp — `Radius.md`.
const BOX_RADIUS = Radius.md;
const BORDER_WIDTH = Stroke.standard;
const CHECK_PATH = 'M5 12.5 L10 17.5 L19 7';
// The check mark is a glyph, so it draws at the icon family's optical stroke
// rule — `strokeFor(24)` is exactly 2.0 (2/24 = 8.33% of nominal, the weight
// Instagram's vectors bake in and `ICON_STROKE_UNIT` publishes). The literal
// 2 agreed with the rule; the rule now owns it, so a box that resizes carries
// its weight with it instead of stranding a fixed stroke.
const CHECK_STROKE_WIDTH = strokeFor(BOX_SIZE);

export interface AppCheckboxProps {
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
  testID?: string;
}

/**
 * AppCheckbox — the canonical checkbox for Thryftverse.
 *
 * A 24×24pt box with an 8pt radius and a 1pt border. When checked, the
 * fill cross-fades to `Colors.brand` and an SVG check mark springs in from
 * scale 0. A selection haptic fires on every toggle, gated by reduced-motion
 * and the haptics rate limiter.
 *
 * Fully accessible: `accessibilityRole="checkbox"` with a checked state, and
 * the optional label is exposed as the accessibility label.
 */
export function AppCheckbox({
  checked,
  onCheckedChange,
  disabled = false,
  label,
  testID }: AppCheckboxProps) {
  const { colors } = useAppTheme();
  const { spring } = useMotionConfig();
  const haptics = useHaptics();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const progress = useSharedValue(checked ? 1 : 0);

  React.useEffect(() => {
    progress.value = withSpring(
      checked ? 1 : 0,
      disabled ? REDUCED_SPRING : spring.press,
    );
  }, [checked, disabled, spring.press, progress]);

  const checkScale = useDerivedValue(() => progress.value);

  const boxStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.value,
      [0, 1],
      ['transparent', colors.brand],
    ),
    borderColor: interpolateColor(
      progress.value,
      [0, 1],
      [colors.border, colors.brand],
    ) }));

  const checkStyle = useAnimatedStyle(() => ({
    transform: [{ scale: checkScale.value }],
    opacity: checkScale.value }));

  const handlePress = React.useCallback(() => {
    if (disabled) return;
    haptics.selection();
    onCheckedChange(!checked);
  }, [disabled, haptics, onCheckedChange, checked]);

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      /* Touch area derived from the box this control draws — the 24pt box
         plus the published derivation reaches the 48pt preferred target,
         so callers never hand-author a pad for it. */
      hitSlop={HitSlop.around(BOX_SIZE)}
      testID={testID}
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      accessibilityLabel={label}
      accessibilityHint={checked ? 'Double tap to uncheck' : 'Double tap to check'}
      style={[styles.row, disabled && styles.disabled]}
    >
      <ReanimatedView style={[styles.box, boxStyle]}>
        <ReanimatedView style={[styles.checkHost, checkStyle]}>
          <Svg width={BOX_SIZE} height={BOX_SIZE} viewBox="0 0 24 24">
            <Path
              d={CHECK_PATH}
              stroke={colors.textInverse}
              strokeWidth={CHECK_STROKE_WIDTH}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </Svg>
        </ReanimatedView>
      </ReanimatedView>
      {label ? <Text style={styles.label}>{label}</Text> : null}
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: Control.row },
    disabled: {
      // A disabled checkbox still shows checked/unchecked — data to read, so
      // it takes the input alpha rather than the action one.
      opacity: State.disabledInputOpacity },
    box: {
      width: BOX_SIZE,
      height: BOX_SIZE,
      borderRadius: BOX_RADIUS,
      borderWidth: BORDER_WIDTH,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: Space.sm },
    checkHost: {
      width: BOX_SIZE,
      height: BOX_SIZE,
      alignItems: 'center',
      justifyContent: 'center' },
    label: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight } });
}
