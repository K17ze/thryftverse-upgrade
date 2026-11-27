import React, { forwardRef, useState } from 'react';
import {
  ActivityIndicator,
  View,
  TextInput,
  StyleSheet,
  ViewStyle,
  StyleProp,
  TextInputProps } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, ChromeGeometry, Stroke, HitSlop, State } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import '../../i18n/i18n';

interface AppSearchBarProps {
  placeholder?: string;
  value: string;
  onChangeText: (text: string) => void;
  onClear?: () => void;
  onCameraPress?: () => void;
  containerStyle?: StyleProp<ViewStyle>;
  inputProps?: Omit<TextInputProps, 'value' | 'onChangeText' | 'placeholder' | 'placeholderTextColor' | 'style'>;
  rightNode?: React.ReactNode;
  /** Disables text entry and the trailing affordances (P1-4). */
  disabled?: boolean;
  /** Replaces the clear/camera affordance with a small spinner (P1-4). */
  loading?: boolean;
}

export const AppSearchBar = forwardRef<TextInput, AppSearchBarProps>(function AppSearchBar(
  {
    placeholder = 'Search...',
    value,
    onChangeText,
    onClear,
    onCameraPress,
    containerStyle,
    inputProps,
    rightNode,
    disabled = false,
    loading = false },
  ref
) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('search');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const [isFocused, setIsFocused] = useState(false);

  const handleClear = () => {
    onChangeText('');
    onClear?.();
  };

  return (
    <View
      style={[
        styles.container,
        isFocused && !disabled && styles.containerFocused,
        disabled && styles.containerDisabled,
        containerStyle,
      ]}
    >
      <AppIcon
        name="search"
        size={IconSize.md}
        color={isFocused && !disabled ? colors.textSecondary : colors.textMuted}
        accessible={false}
      />
      <TextInput
        ref={ref}
        {...inputProps}
          autoCorrect={inputProps?.autoCorrect ?? false}
          autoCapitalize={inputProps?.autoCapitalize ?? 'none'}
        style={styles.input}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        value={value}
        onChangeText={onChangeText}
        editable={!disabled}
        accessibilityState={{ disabled, busy: loading }}
        onFocus={(e) => { setIsFocused(true); inputProps?.onFocus?.(e); }}
        onBlur={(e) => { setIsFocused(false); inputProps?.onBlur?.(e); }}
        accessibilityLabel={placeholder}
        accessibilityRole="search"
      />
      {loading ? (
        <ActivityIndicator
          size="small"
          color={colors.textMuted}
          accessibilityLabel={t('common:states.searching')}
        />
      ) : (
        <>
          {value.length > 0 ? (
            <AnimatedPressable
              onPress={handleClear}
              disabled={disabled}
              hapticFeedback="light"
              scaleValue={0.97}
              activeOpacity={0.65}
              hitSlop={HitSlop.around(IconSize.md)}
              accessibilityLabel={t('autocomplete.clearQueryA11y')}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
            >
              <AppIcon
                name="closeCircle"
                size={IconSize.md}
                color={colors.textMuted}
                focused={true}
                accessible={false}
              />
            </AnimatedPressable>
          ) : null}
          {onCameraPress ? (
            <AnimatedPressable
              onPress={onCameraPress}
              disabled={disabled}
              hapticFeedback="light"
              scaleValue={0.97}
              activeOpacity={0.7}
              hitSlop={HitSlop.around(IconSize.md)}
              accessibilityLabel={t('autocomplete.visualSearchA11y')}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
            >
              <AppIcon concept="camera" size="md" color="textSecondary" decorative />
            </AnimatedPressable>
          ) : rightNode ? (
            rightNode
          ) : null}
        </>
      )}
    </View>
  );
})

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    // Pinterest `comp_searchfield_rounding` = 16dp and `comp_searchfield_minimum_
    // height` = 48dp — `ChromeGeometry.searchField` publishes the height and
    // `Radius.xl` names the corner.
    borderRadius: Radius.xl,
    // The field carries its 1dp boundary at rest — `borderInteractive` is the
    // control-outline role (3:1, named for inputs) — and taps up to the 1.5pt
    // input weight while focused, per `comp_searchfield_tapped_border_weight`.
    borderWidth: Stroke.standard,
    borderColor: colors.borderInteractive,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    gap: Space.sm,
    minHeight: ChromeGeometry.searchField },
  containerFocused: {
    borderWidth: Stroke.soft,
    borderColor: colors.textSecondary },
  containerDisabled: {
    opacity: State.disabledInputOpacity },
  input: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing,
    paddingVertical: 0 } });
