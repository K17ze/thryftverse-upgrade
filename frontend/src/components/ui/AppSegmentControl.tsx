import React, { useEffect, useRef } from 'react';
import { StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import Reanimated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming } from 'react-native-reanimated';
import { AnimatedPressable } from '../AnimatedPressable';
import { useMotionConfig } from '../../hooks/useMotionConfig';
import { Control, Radius, Space } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';

export interface AppSegmentOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  accessibilityLabel?: string;
  /** Tint for the sliding indicator when this option is active — lets a
   *  segment carry semantic colour (e.g. buy=green, sell=red on a trade
   *  ticket). Defaults to the neutral surface fill. */
  activeBackgroundColor?: string;
  /** Label colour when this option is active. Defaults to textPrimary. */
  activeTextColor?: string;
}

interface AppSegmentControlProps<T extends string> {
  options: AppSegmentOption<T>[];
  value: T;
  onChange: (next: T) => void;
  style?: StyleProp<ViewStyle>;
  optionStyle?: StyleProp<ViewStyle>;
  optionActiveStyle?: StyleProp<ViewStyle>;
  optionTextStyle?: StyleProp<TextStyle>;
  optionTextActiveStyle?: StyleProp<TextStyle>;
  fullWidth?: boolean;
  /** Values that cannot be selected; each renders with `accessibilityState.disabled` (P1-4). */
  disabledOptions?: string[];
}

export function AppSegmentControl<T extends string>({
  options,
  value,
  onChange,
  style,
  optionStyle,
  optionActiveStyle,
  optionTextStyle,
  optionTextActiveStyle,
  fullWidth = false,
  disabledOptions }: AppSegmentControlProps<T>) {
  const { colors } = useAppTheme();
  const { spring, duration } = useMotionConfig();
  const indicatorX = useSharedValue(0);
  const indicatorWidth = useSharedValue(0);
  const optionLayouts = useRef<Array<{ x: number; width: number }>>([]);

  useEffect(() => {
    const activeIndex = options.findIndex((o) => o.value === value);
    if (activeIndex >= 0 && optionLayouts.current[activeIndex]) {
      const layout = optionLayouts.current[activeIndex];
      indicatorX.value = withSpring(layout.x, spring.tap);
      indicatorWidth.value = withSpring(layout.width, spring.tap);
    }
  }, [value, options, spring, indicatorX, indicatorWidth]);

  // Semantic indicator tint — the active option can carry colour (buy/sell
  // direction, destructive toggles). Animated so switching segments
  // cross-fades colour alongside the position spring.
  const activeOption = options.find((o) => o.value === value);
  const indicatorBg = activeOption?.activeBackgroundColor ?? colors.surface;
  const indicatorColor = useSharedValue(indicatorBg);
  useEffect(() => {
    // duration.fast collapses to 0 under reduced motion — the tint snaps
    // instantly alongside the critically-damped position spring.
    indicatorColor.value = withTiming(indicatorBg, { duration: duration.fast });
  }, [indicatorBg, indicatorColor, duration]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: indicatorX.value }],
    width: indicatorWidth.value,
    backgroundColor: indicatorColor.value }));

  return (
    <View
      style={[
        styles.row,
        { backgroundColor: colors.surfaceAlt, borderColor: colors.border },
        style,
      ]}
      accessibilityRole="tablist"
    >
      <Reanimated.View
        style={[
          styles.indicator,
          indicatorStyle,
        ]}
        pointerEvents="none"
      />
      {options.map((option, index) => {
        const isActive = option.value === value;
        const isDisabled = disabledOptions?.includes(option.value) ?? false;

        return (
          <AnimatedPressable
            key={option.value}
            onLayout={(e) => {
              optionLayouts.current[index] = {
                x: e.nativeEvent.layout.x,
                width: e.nativeEvent.layout.width };
              // Set initial indicator position without animation on first layout
              if (isActive && indicatorWidth.value === 0) {
                indicatorX.value = e.nativeEvent.layout.x;
                indicatorWidth.value = e.nativeEvent.layout.width;
              }
            }}
            style={[
              styles.option,
              fullWidth && styles.optionFull,
              { backgroundColor: 'transparent' },
              optionStyle,
              isActive && { backgroundColor: 'transparent' },
              isActive && optionActiveStyle,
            ]}
            onPress={() => {
              if (isDisabled) return;
              if (!isActive) {
                onChange(option.value);
              }
            }}
            disabled={isDisabled}
            activeOpacity={0.9}
            hapticFeedback={isActive || isDisabled ? 'none' : 'selection'}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive, disabled: isDisabled }}
            accessibilityLabel={option.accessibilityLabel ?? option.label}
          >
            {option.icon}
            <Text
              style={[
                styles.optionText,
                { color: colors.textSecondary },
                isDisabled && { color: colors.textMuted },
                optionTextStyle,
                isActive && { color: option.activeTextColor ?? colors.textPrimary },
                isActive && optionTextActiveStyle,
              ]}
              maxFontSizeMultiplier={MAX_FONT_SCALE.utility}
            >
              {option.label}
            </Text>
          </AnimatedPressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: Space.xxs,
    padding: Space.xs,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth },
  indicator: {
    position: 'absolute',
    top: 3,
    bottom: 3,
    left: 0,
    borderRadius: Radius.sm },
  option: {
    minHeight: Control.row,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: Space.xs },
  optionFull: {
    flex: 1 },
  optionText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily } });
