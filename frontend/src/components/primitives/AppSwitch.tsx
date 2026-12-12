import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  useDerivedValue,
  withSpring,
  interpolateColor } from 'react-native-reanimated';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { useHaptics } from '../../platform/haptics';
import { REDUCED_SPRING } from '../../theme/motionTokens';
import { Control, Elevation, Radius, Space, State } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

const ReanimatedView = Reanimated.View;

const TRACK_WIDTH = 52;
const TRACK_HEIGHT = 32;
const THUMB_SIZE = 28;
const THUMB_INSET = 2;
const THUMB_TRAVEL = TRACK_WIDTH - THUMB_SIZE - THUMB_INSET * 2;

export interface AppSwitchProps {
  value: boolean;
  onValueChange: (v: boolean) => void;
  disabled?: boolean;
  /** In-row label — rendered by the switch. Omit for sites whose label is a
   *  rich sibling (title + description); pass `accessibilityLabel` there so
   *  the control stays announced. */
  label?: string;
  /** Explicit screen-reader label — defaults to `label`. */
  accessibilityLabel?: string;
  /** Explicit screen-reader hint — defaults to the built-in turn off/on hint. */
  accessibilityHint?: string;
  /** Track colour when on — defaults to `colors.brand`. Surfaces with a
   *  domain accent (e.g. co-own growth green) keep their semantics. */
  activeTrackColor?: string;
  testID?: string;
}

/**
 * AppSwitch — the canonical toggle switch for Thryftverse.
 *
 * A 52×32pt pill track with a 28pt thumb that travels on a Reanimated
 * spring. The track colour cross-fades between `Colors.border` (off) and
 * `Colors.brand` (on); the thumb stays white for clear state contrast in
 * both themes. A light impact haptic fires on every toggle, gated by
 * reduced-motion and the haptics rate limiter.
 *
 * Fully accessible: `accessibilityRole="switch"` with a checked state, and
 * the optional label is exposed as the accessibility label so screen
 * readers announce the control's purpose before its state.
 */
export function AppSwitch({
  value,
  onValueChange,
  disabled = false,
  label,
  accessibilityLabel,
  accessibilityHint,
  activeTrackColor,
  testID }: AppSwitchProps) {
  const { colors } = useAppTheme();
  const { spring } = useMotionConfig();
  const haptics = useHaptics();
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  const progress = useSharedValue(value ? 1 : 0);

  React.useEffect(() => {
    progress.value = withSpring(
      value ? 1 : 0,
      disabled ? REDUCED_SPRING : spring.press,
    );
  }, [value, disabled, spring.press, progress]);

  const translateX = useDerivedValue(() => progress.value * THUMB_TRAVEL);

  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      progress.value,
      [0, 1],
      [colors.border, activeTrackColor ?? colors.brand],
    ) }));

  const thumbStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }] }));

  const handlePress = React.useCallback(() => {
    if (disabled) return;
    haptics.impact('light');
    onValueChange(!value);
  }, [disabled, haptics, onValueChange, value]);

  return (
    <Pressable
      onPress={handlePress}
      disabled={disabled}
      testID={testID}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint ?? (value ? 'Double tap to turn off' : 'Double tap to turn on')}
      style={[styles.row, disabled && styles.disabled]}
    >
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.trackHost}>
        <ReanimatedView style={[styles.track, trackStyle]}>
          <ReanimatedView style={[styles.thumb, thumbStyle]} />
        </ReanimatedView>
      </View>
    </Pressable>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: Control.row },
    disabled: {
      // The switch's on/off state is data that stays readable when locked —
      // the input alpha, not the action one.
      opacity: State.disabledInputOpacity },
    label: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing,
      lineHeight: TypographyV2.body.lineHeight,
      marginRight: Space.sm },
    trackHost: {
      padding: Space.xxs },
    track: {
      width: TRACK_WIDTH,
      height: TRACK_HEIGHT,
      // The track is a stadium — `Radius.full` (Pinterest `comp_switch`
      // rounding = 999), not a halved height written as a number.
      borderRadius: Radius.full,
      justifyContent: 'center',
      paddingHorizontal: THUMB_INSET },
    thumb: {
      width: THUMB_SIZE,
      height: THUMB_SIZE,
      // The thumb is a circle — the named shape, not box-halving arithmetic
      // (`comp_switch` handle rounding = 999).
      borderRadius: Radius.full,
      backgroundColor: colors.scrimTextPrimary,
      ...Elevation.modal } });
}
