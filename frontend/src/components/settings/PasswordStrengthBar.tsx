import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export type PasswordStrength = 'weak' | 'fair' | 'good' | 'strong';

interface PasswordStrengthBarProps {
  password: string;
  /** Show the per-requirement checklist below the bar */
  showChecklist?: boolean;
}

interface Requirement {
  label: string;
  test: (pw: string) => boolean;
}

const REQUIREMENTS: Requirement[] = [
  { label: 'At least 8 characters', test: (pw) => pw.length >= 8 },
  { label: 'Uppercase letter', test: (pw) => /[A-Z]/.test(pw) },
  { label: 'Number', test: (pw) => /[0-9]/.test(pw) },
  { label: 'Special character', test: (pw) => /[^A-Za-z0-9]/.test(pw) },
];

function computeStrength(password: string): PasswordStrength {
  if (!password || password.length < 6) return 'weak';
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (score <= 1) return 'weak';
  if (score === 2) return 'fair';
  if (score === 3) return 'good';
  return 'strong';
}

function strengthColor(strength: PasswordStrength, colors: ThemeColors): string {
  switch (strength) {
    case 'weak':
      return colors.dangerText;
    case 'fair':
      // Same AA ladder as SignUpScreen's strength copy ('Fair' = warningText):
      // bronze feeds this component's Text label too, where it measured
      // 3.97:1 on dark surfaces — below AA. The bar fill gains from the lift.
      return colors.warningText;
    case 'good':
      return colors.successText;
    case 'strong':
      return colors.successText;
  }
}

function strengthLabel(strength: PasswordStrength): string {
  switch (strength) {
    case 'weak':
      return 'Weak';
    case 'fair':
      return 'Fair';
    case 'good':
      return 'Good';
    case 'strong':
      return 'Strong';
  }
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: {
      marginTop: Space.sm,
      gap: Space.xs },
    barRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm },
    bars: {
      flexDirection: 'row',
      gap: Space.xs,
      flex: 1 },
    segment: {
      flex: 1,
      height: 4,
      borderRadius: Radius.sm,
      backgroundColor: colors.border },
    label: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      minWidth: 50,
      textAlign: 'right' },
    checklist: {
      gap: Space.xsSm,
      marginTop: Space.xs },
    checklistItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xsSm },
    checklistIcon: {
      width: 18,
      height: 18,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center' },
    checklistText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
 } });

export function PasswordStrengthBar({ password, showChecklist = true }: PasswordStrengthBarProps) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const strength = computeStrength(password);
  const color = strengthColor(strength, colors);
  const segments = ['weak', 'fair', 'good', 'strong'] as PasswordStrength[];
  const activeIndex = segments.indexOf(strength);

  return (
    <View style={styles.container}>
      {/* Strength bar + label */}
      <View style={styles.barRow}>
        <View style={styles.bars}>
          {segments.map((seg, idx) => (
            <View
              key={seg}
              style={[
                styles.segment,
                idx <= activeIndex && { backgroundColor: color },
              ]}
            />
          ))}
        </View>
        <Text style={[styles.label, { color }]}>
          {strengthLabel(strength)}
        </Text>
      </View>

      {/* Requirement checklist */}
      {showChecklist && (
        <View style={styles.checklist}>
          {REQUIREMENTS.map((req) => {
            const met = req.test(password);
            return (
              <View key={req.label} style={styles.checklistItem}>
                <View
                  style={[
                    styles.checklistIcon,
                    { backgroundColor: met ? colors.successSubtle : colors.surfaceAlt },
                  ]}
                >
                  <AppIcon
                    concept={met ? 'check' : 'close'}
                    size="micro"
                    color={met ? 'successText' : 'textMuted'}
                    decorative
                  />
                </View>
                <Text
                  style={[
                    styles.checklistText,
                    { color: met ? colors.textPrimary : colors.textMuted },
                  ]}
                >
                  {req.label}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}
