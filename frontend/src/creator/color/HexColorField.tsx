/**
 * HexColorField — TextInput for exact HEX color entry.
 *
 * Per spec 04_COLOR_SYSTEM_ZERO_GAP §2:
 * Accept #RGB, #RRGGBB, #RRGGBBAA.
 * Normalize case, sanitize paste, reject invalid values, and never
 * commit malformed colors.
 *
 * History semantics (spec §12): commit on valid submit/blur.
 * Invalid input is visually indicated but never persisted.
 */
import React, { useState, useCallback, useRef, useEffect } from 'react';
import {
  StyleSheet,
  TextInput,
  View,
  Text,
  ViewStyle } from 'react-native';
import { Control, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { sanitizeHexInput, isValidHex, parseHexToColor, colorToHexDisplay } from './ColorParser';
import type { CreatorColor } from './ColorTypes';

// ── Props ────────────────────────────────────────────────────────────
interface HexColorFieldProps {
  /** Current color value */
  color: CreatorColor;
  /** Commit a valid color on submit/blur */
  onCommit: (color: CreatorColor) => void;
  /** Optional draft-only preview, including restoration when the entry is invalid. */
  onPreview?: (color: CreatorColor) => void;
  /** Style override for the container */
  style?: ViewStyle | ViewStyle[];
  /** Accessibility label override */
  accessibilityLabel?: string;
}

// ── Component ────────────────────────────────────────────────────────
export function HexColorField({
  color,
  onCommit,
  onPreview,
  style,
  accessibilityLabel }: HexColorFieldProps) {
  const { t } = useAppTranslation('creator');
  const resolvedLabel = accessibilityLabel ?? t('color.hexValue');
  const { colors } = useAppTheme();
  const styles = useHexFieldStyles(colors);
  const inputRef = useRef<TextInput>(null);

  // Display value — synced from color prop, edited locally
  const [displayValue, setDisplayValue] = useState(() => colorToHexDisplay(color));
  const [isValid, setIsValid] = useState(true);
  const [isFocused, setIsFocused] = useState(false);
  const editStartColor = useRef(color);
  const latestEntry = useRef(displayValue);
  const editCompleted = useRef(false);

  // Sync display when color changes externally
  useEffect(() => {
    if (!isFocused) {
      setDisplayValue(colorToHexDisplay(color));
      latestEntry.current = colorToHexDisplay(color);
      setIsValid(true);
    }
  }, [color, isFocused]);

  const handleChangeText = useCallback((text: string) => {
    // Sanitize: strip non-hex characters, ensure leading #
    const sanitized = sanitizeHexInput(text);
    latestEntry.current = sanitized;
    editCompleted.current = false;
    setDisplayValue(sanitized);
    setIsValid(isValidHex(sanitized));
    // Done may belong to an enclosing editor and run before this field blurs.
    // Publish only a valid draft value, never an incomplete hexadecimal prefix.
    onPreview?.(parseHexToColor(sanitized) ?? editStartColor.current);
  }, [onPreview]);

  const handleCommit = useCallback(() => {
    if (editCompleted.current) return;
    editCompleted.current = true;
    const parsed = parseHexToColor(latestEntry.current);
    if (parsed) {
      onCommit(parsed);
      setDisplayValue(colorToHexDisplay(parsed));
      setIsValid(true);
    } else {
      // Revert to current color on invalid
      const restored = onPreview ? editStartColor.current : color;
      onPreview?.(restored);
      setDisplayValue(colorToHexDisplay(restored));
      latestEntry.current = colorToHexDisplay(restored);
      setIsValid(true);
    }
    setIsFocused(false);
  }, [color, onCommit, onPreview]);

  const handleSubmitEditing = useCallback(() => {
    handleCommit();
    inputRef.current?.blur();
  }, [handleCommit]);

  const handleFocus = useCallback(() => {
    editCompleted.current = false;
    editStartColor.current = color;
    setIsFocused(true);
    // Select all on focus for easy replacement
  }, [color]);

  return (
    <View style={[styles.container, style]}>
      <Text style={styles.label}>HEX</Text>
      <TextInput
        ref={inputRef}
        style={[
          styles.input,
          !isValid && styles.inputInvalid,
        ]}
        value={displayValue}
        onChangeText={handleChangeText}
        onBlur={handleCommit}
        onFocus={handleFocus}
        onSubmitEditing={handleSubmitEditing}
        placeholder="#RRGGBB"
        placeholderTextColor={colors.textMuted}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={9}
        keyboardType="ascii-capable"
        accessibilityLabel={resolvedLabel}
        accessibilityHint={t('color.hexHint')}
        accessibilityRole="text"
        accessibilityValue={{
          text: displayValue }}
      />
      {!isValid && (
        <Text style={styles.errorText} accessibilityLiveRegion="polite">{t('color.invalidHex')}</Text>
      )}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────
function useHexFieldStyles(colors: ThemeColors) {
  return React.useMemo(
    () =>
      StyleSheet.create({
        container: {
          gap: Space.xs },
        label: {
          fontFamily: Typography.family.semibold,
          fontSize: TypographyV2.label.size,
          letterSpacing: TypographyV2.label.letterSpacing,
          color: colors.textSecondary,
          textTransform: 'uppercase' },
        input: {
          fontFamily: Typography.family.medium,
          fontSize: TypographyV2.bodyStrong.size,
          color: colors.textPrimary,
          borderWidth: Stroke.standard,
          borderColor: colors.border,
          borderRadius: Radius.md,
          paddingHorizontal: Space.sm,
          paddingVertical: Space.sm,
          minHeight: Control.row },
        inputInvalid: {
          borderColor: colors.danger },
        errorText: {
          fontFamily: Typography.family.regular,
          fontSize: TypographyV2.meta.size,
          color: colors.dangerText } }),
    [colors],
  );
}
