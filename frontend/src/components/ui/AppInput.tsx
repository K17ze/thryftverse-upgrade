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
import { Control, FieldGeometry, Radius, Space, State, Stroke } from '../../theme/designTokens';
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
  /** Override the input row min-height (section variant). Prefer `minRows` — a field is authored in lines. */
  minHeight?: number;
  /** How many lines this field is meant to show before it grows. The field's floor is then those lines of its own
   *  type plus its own padding (`FieldGeometry.multiline`), which is how the reference apps author a field: none
   *  of the 278 input elements read in their compiled layouts state a pixel height, they state a line count.
   *  Defaults to `FieldGeometry.defaultRows`. */
  minRows?: number;
  /** How many lines the field caps its own growth at, so a long answer cannot push the controls under it away. */
  maxRows?: number;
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
    minRows,
    maxRows,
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

    // A field's height is the lines it is for, not a constant every field inherits. The old default was a bare
    // `120` for every multiline field in the app — 21 of them across return cases, support conversations,
    // collections, syndicates, the gallery desk and the bot builder. The text carries its own padding
    // (`sectionStyles.input` / `inputMultiline`, Space.md), which is what the derivation consumes.
    const fieldRows = minRows ?? FieldGeometry.defaultRows;
    const resolvedMinHeight = minHeight ?? (multiline
      ? FieldGeometry.multiline(fieldRows, TypographyV2.bodyStrong, Space.md)
      : Control.row);
    const resolvedMaxHeight = multiline && typeof maxRows === 'number'
      ? FieldGeometry.cap(maxRows, TypographyV2.bodyStrong, Space.md)
      : undefined;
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
            { borderColor: sectionBorderColor, minHeight: resolvedMinHeight, maxHeight: resolvedMaxHeight },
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
          // A multiline field is not a bar: its text starts at the top of the box, and the box carries a floor only
          // when the screen has said how many lines it means to show. Across the reference apps' compiled layouts
          // 277 of 278 input elements author no height at all; the ones that need one author a line count.
          multiline && styles.inputWrapMultiline,
          multiline && typeof minRows === 'number'
            ? { minHeight: FieldGeometry.multiline(minRows, TypographyV2.bodyStrong, Space.smMd) }
            : null,
          multiline && typeof maxRows === 'number'
            ? { maxHeight: FieldGeometry.cap(maxRows, TypographyV2.bodyStrong, Space.smMd) }
            : null,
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
          style={[styles.input, { color: colors.textPrimary }, multiline && styles.inputMultiline, inputStyle]}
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
  /** The box a multiline field is drawn in: the text starts at the top and the box grows with it. A field with a
   *  declared line count also gets a floor (see the call site); one without a declared line count carries no
   *  authored height, which is what 277 of the 278 reference input elements do. */
  inputWrapMultiline: {
    alignItems: 'flex-start' },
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
  /** The line height a multiline field's arithmetic is built on. A caller asking for `minRows` lines is asking for
   *  `rows × this line height + Space.smMd × 2` (FieldGeometry.multiline); if the field let the font choose its
   *  own line spacing the arithmetic would not be the render. */
  inputMultiline: {
    textAlignVertical: 'top',
    lineHeight: TypographyV2.bodyStrong.lineHeight },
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
    paddingBottom: Space.md,
    // The height this primitive reserves for a multiline field is `rows × this line height + padding`
    // (FieldGeometry.multiline). A line count only means something if the text grows on that line height, so the
    // field declares it instead of letting the font's own spacing decide how tall a line is.
    lineHeight: TypographyV2.bodyStrong.lineHeight },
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
