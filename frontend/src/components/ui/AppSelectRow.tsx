import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space, State, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';

interface AppSelectRowProps {
  label: string;
  value?: string;
  placeholder?: string;
  icon?: string;
  helperText?: string;
  errorText?: string;
  disabled?: boolean;
  onPress?: () => void;
  style?: import('react-native').ViewStyle;
}

export function AppSelectRow({
  label,
  value,
  placeholder = 'Select',
  icon,
  helperText,
  errorText,
  disabled = false,
  onPress }: AppSelectRowProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const hasError = Boolean(errorText);
  const isEmpty = !value || value.length === 0;

  const borderColor = hasError
    ? colors.dangerText
    : colors.border;

  return (
    <View style={styles.container}>
      <Text style={[styles.label, hasError && styles.labelError]}>
        {label}
      </Text>

      <AnimatedPressable
        style={[
          styles.row,
          { borderColor },
          disabled && styles.rowDisabled,
        ]}
        onPress={disabled ? undefined : onPress}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${isEmpty ? placeholder : value}`}
      >
        {icon ? (
          <AppIcon
            name={icon}
            size="compact"
            color={hasError ? 'dangerText' : 'textMuted'}
            style={styles.icon}
            decorative
          />
        ) : null}

        <Text
          style={[
            styles.valueText,
            isEmpty && styles.placeholderText,
          ]}
          numberOfLines={1}
        >
          {isEmpty ? placeholder : value}
        </Text>

        <AppIcon
          concept="chevron-right"
          size="sm"
          color={disabled ? 'border' : 'textMuted'}
          decorative
        />
      </AnimatedPressable>

      {hasError ? (
        <Text style={styles.errorText}>{errorText}</Text>
      ) : helperText ? (
        <Text style={styles.helperText}>{helperText}</Text>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    marginBottom: Space.md },
  label: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    marginBottom: Space.sm,
 },
  labelError: {
    color: colors.dangerText },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    backgroundColor: colors.surfaceAlt,
    paddingHorizontal: Space.md,
    minHeight: Control.row,
    gap: Space.sm },
  rowDisabled: {
    // A locked select field's chosen value is still content to read — the
    // input alpha (`State.disabledInputOpacity`), not the action one.
    opacity: State.disabledInputOpacity },
  icon: {
    marginRight: Space.xxs },
  valueText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  placeholderText: {
    color: colors.textMuted },
  helperText: {
    marginTop: Space.sm,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    lineHeight: TypographyV2.meta.lineHeight },
  errorText: {
    marginTop: Space.sm,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.dangerText,
    lineHeight: TypographyV2.meta.lineHeight } });
