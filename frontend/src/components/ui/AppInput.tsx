import React, { forwardRef, useId, useState } from 'react';
import {
  KeyboardTypeOptions,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  TextStyle,
  View,
  ViewStyle } from 'react-native';
import { Control, Radius, Space, State, Stroke } from '../../theme/designTokens';
import { AppIcon } from '../common/AppIcon';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';

export type AppInputAppearance = 'filled' | 'outline' | 'underline';
export type AppInputVariant = 'default' | 'section';

interface AppInputCustomProps {
  label?: string;
  helperText?: string;
  errorText?: string;
  containerStyle?: StyleProp<ViewStyle>;
  inputContainerStyle?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  labelStyle?: StyleProp<TextStyle>;
  helperStyle?: StyleProp<TextStyle>;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  keyboardType?: KeyboardTypeOptions;
  /**
   * Visual appearance of the input boundary.
   * - filled: subtle background fill (default). Settings/utility.
   * - outline: 1px border, transparent background. Auth/standalone.
   * - underline: bottom border only. Dense authoring.
   */
  appearance?: AppInputAppearance;
  /**
   * Visual variant of the input.
   * - default: original AppInput behaviour (bordered filled, compact label).
   * - section: formerly PremiumTextField — borderless filled surface, focus-
   *   reactive label, larger tap target, section-level bottom margin.
   */
  variant?: AppInputVariant;
  /** Ionicons/semantic glyph name rendered on the left (section variant). */
  leftIcon?: string;
  /** Trailing React node (alias for `suffix`, section variant). */
  rightAction?: React.ReactNode;
  /** Override the input row min-height (section variant). */
  minHeight?: number;
}

type AppInputProps = Omit<TextInputProps, 'style'> & AppInputCustomProps & (
  | { label: string; placeholder?: string }
  | { label?: string; placeholder: string }
);

export const AppInput = forwardRef<TextInput, AppInputProps>(function AppInput(
  {
    label,
    helperText,
    errorText,
    containerStyle,
    inputContainerStyle,
    inputStyle,
    labelStyle,
    helperStyle,
    prefix,
    suffix,
    rightAction,
    leftIcon,
    minHeight,
    value,
    placeholder,
    placeholderTextColor,
    keyboardType,
    onChangeText,
    editable = true,
    multiline = false,
    onFocus,
    onBlur,
    appearance = 'filled',
    variant = 'default',
    accessibilityLabel: passedAccessibilityLabel,
    accessibilityLabelledBy: passedAccessibilityLabelledBy,
    accessibilityHint: passedAccessibilityHint,
    ...rest
  },
  ref
) {
  const { colors } = useAppTheme();
  const [isFocused, setIsFocused] = useState(false);
  const hasError = Boolean(errorText);
  const labelId = useId();
  const trailingNode = suffix ?? rightAction;

  // ── Section variant (formerly PremiumTextField) ────────────────────
  if (variant === 'section') {
    const sectionBorderColor = hasError
      ? colors.dangerText
      : isFocused
        ? colors.brand
        : colors.border;

    const sectionAppearanceStyle = (() => {
      switch (appearance) {
        case 'outline':
          return {
            backgroundColor: 'transparent',
            borderWidth: isFocused ? Stroke.soft : Stroke.standard,
            borderRadius: Radius.xl };
        case 'underline':
          return {
            backgroundColor: 'transparent',
            borderWidth: 0,
            borderBottomWidth: isFocused ? Stroke.emphasis : Stroke.standard,
            borderRadius: Radius.none,
            paddingHorizontal: 0 };
        case 'filled':
        default:
          return {
            backgroundColor: colors.surfaceAlt,
            borderWidth: isFocused ? Stroke.soft : 0,
            borderRadius: Radius.xl };
      }
    })();

    const resolvedMinHeight = minHeight ?? (multiline ? 120 : Control.row);
    const leftIconColor = hasError ? colors.dangerText : isFocused ? colors.brand : colors.textMuted;
    // The visible supporting line is the hint; an error replaces it. Never
    // announce copy the user cannot see (CO-9).
    const resolvedHint = passedAccessibilityHint ?? (hasError ? errorText : helperText);

    return (
      <View style={[sectionStyles.container, containerStyle]}>
        {label ? (
          <Text
            nativeID={labelId}
            style={[
              sectionStyles.label,
              { color: hasError ? colors.dangerText : isFocused ? colors.brand : colors.textSecondary },
              labelStyle,
            ]}
          >
            {label}
          </Text>
        ) : null}

        <View
          style={[
            sectionStyles.inputRow,
            sectionAppearanceStyle,
            { borderColor: sectionBorderColor, minHeight: resolvedMinHeight },
            !editable && sectionStyles.inputRowDisabled,
            inputContainerStyle,
          ]}
        >
          {leftIcon ? (
            <AppIcon name={leftIcon} size="compact" color={leftIconColor} style={sectionStyles.leftIcon} decorative />
          ) : null}

          {typeof prefix === 'string' ? <Text style={sectionStyles.prefixText}>{prefix}</Text> : null}
          {prefix && typeof prefix !== 'string' ? <View style={sectionStyles.prefixNode}>{prefix}</View> : null}

          <TextInput
            ref={ref}
            {...rest}
            value={value}
            editable={editable}
            onChangeText={onChangeText}
            keyboardType={keyboardType}
            placeholder={placeholder}
            placeholderTextColor={placeholderTextColor ?? colors.textMuted}
            multiline={multiline}
            accessibilityLabel={passedAccessibilityLabel ?? label ?? placeholder}
            accessibilityLabelledBy={label ? (passedAccessibilityLabelledBy ?? labelId) : passedAccessibilityLabelledBy}
            accessibilityHint={resolvedHint}
            accessibilityState={{ disabled: !editable }}
            aria-invalid={hasError || undefined}
            onFocus={(e) => { setIsFocused(true); onFocus?.(e); }}
            onBlur={(e) => { setIsFocused(false); onBlur?.(e); }}
            style={[
              sectionStyles.input,
              multiline && sectionStyles.inputMultiline,
              { color: colors.textPrimary },
              inputStyle,
            ]}
          />

          {trailingNode ? <View style={sectionStyles.trailingNode}>{trailingNode}</View> : null}
        </View>

        {hasError ? (
          <Text
            style={[sectionStyles.errorText, { color: colors.dangerText }, helperStyle]}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >{errorText}</Text>
        ) : helperText ? (
          <Text style={[sectionStyles.helperText, { color: colors.textMuted }, helperStyle]}>{helperText}</Text>
        ) : null}
      </View>
    );
  }

  // ── Default variant (original AppInput) ────────────────────────────
  const appearanceStyle = (() => {
    switch (appearance) {
      case 'outline':
        return {
          backgroundColor: 'transparent',
          borderWidth: isFocused ? Stroke.soft : Stroke.standard,
          borderRadius: Radius.xl };
      case 'underline':
        return {
          backgroundColor: 'transparent',
          borderWidth: 0,
          borderBottomWidth: Stroke.standard,
          borderRadius: Radius.none,
          paddingHorizontal: 0 };
      case 'filled':
      default:
        return {
          backgroundColor: colors.input,
          borderWidth: isFocused ? Stroke.soft : Stroke.standard,
          borderRadius: Radius.xl };
    }
  })();

  const appearanceBorderColor = hasError
    ? colors.dangerText
    : isFocused
      ? colors.brand
      : colors.border;
  // Mirrors the section variant: the hint is the visible helper line, or the
  // error that replaced it (CO-9).
  const resolvedHint = passedAccessibilityHint ?? (hasError ? errorText : helperText);

  return (
    <View style={containerStyle}>
      {label ? <Text nativeID={labelId} style={[styles.label, { color: colors.textSecondary }, labelStyle]}>{label}</Text> : null}
      <View
        style={[
          styles.inputWrap,
          appearanceStyle,
          { borderColor: appearanceBorderColor },
          !editable && styles.inputWrapDisabled,
          inputContainerStyle,
        ]}
      >
        {typeof prefix === 'string' ? <Text style={styles.prefixText}>{prefix}</Text> : null}
        {prefix && typeof prefix !== 'string' ? <View style={styles.prefixNode}>{prefix}</View> : null}
        <TextInput
          ref={ref}
          {...rest}
          value={value}
          editable={editable}
          onChangeText={onChangeText}
          keyboardType={keyboardType}
          placeholder={placeholder}
          placeholderTextColor={placeholderTextColor ?? colors.textMuted}
          multiline={multiline}
          style={[styles.input, { color: colors.textPrimary }, inputStyle]}
          accessibilityLabel={passedAccessibilityLabel ?? label ?? placeholder}
          accessibilityLabelledBy={label ? (passedAccessibilityLabelledBy ?? labelId) : passedAccessibilityLabelledBy}
          accessibilityHint={resolvedHint}
          accessibilityState={{ disabled: !editable }}
          aria-invalid={hasError || undefined}
          onFocus={(e) => { setIsFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setIsFocused(false); onBlur?.(e); }}
        />
        {trailingNode}
      </View>
      {errorText ? (
        <Text
          style={[styles.errorText, { color: colors.dangerText }, helperStyle]}
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >{errorText}</Text>
      ) : null}
      {!errorText && helperText ? <Text style={[styles.helperText, { color: colors.textMuted }, helperStyle]}>{helperText}</Text> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  label: {
    marginBottom: Space.xsSm,
    fontSize: TypographyV2.metaCopy.size,
    lineHeight: TypographyV2.metaCopy.lineHeight,
    fontFamily: TypographyV2.metaCopy.fontFamily,
    letterSpacing: TypographyV2.metaCopy.letterSpacing },
  inputWrap: {
    // `comp_textfield_horizontal_padding` = 16dp and the no-label field is 48dp
    // (`comp_textfield_min_height_no_label`); the field boundary rounds at the
    // references' `field_rounding` = 16dp (`Radius.xl` in the appearance blocks).
    paddingHorizontal: Space.md,
    minHeight: Control.row,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  inputWrapDisabled: {
    opacity: State.disabledInputOpacity },
  prefixText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  prefixNode: {
    alignItems: 'center',
    justifyContent: 'center' },
  input: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    paddingVertical: Space.smMd },
  helperText: {
    marginTop: Space.sm,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  errorText: {
    marginTop: Space.sm,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily } });

const sectionStyles = StyleSheet.create({
  container: {
    marginBottom: Space.md },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginBottom: Space.sm,
    letterSpacing: TypographyV2.meta.letterSpacing },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Space.md,
    gap: Space.sm },
  inputRowDisabled: {
    opacity: State.disabledInputOpacity },
  leftIcon: {
    marginRight: Space.xxs },
  prefixText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  prefixNode: {
    alignItems: 'center',
    justifyContent: 'center' },
  input: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    paddingVertical: Space.md,
    textAlignVertical: 'center' },
  inputMultiline: {
    textAlignVertical: 'top',
    paddingTop: Space.md,
    paddingBottom: Space.md },
  trailingNode: {
    marginLeft: Space.xxs },
  helperText: {
    marginTop: Space.sm,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight },
  errorText: {
    marginTop: Space.sm,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    lineHeight: TypographyV2.meta.lineHeight } });
