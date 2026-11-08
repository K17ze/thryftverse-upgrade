import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AppIcon } from './common/AppIcon';
import { LetterSpacing, Radius, Space, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';

export type SyncStatusTone = 'live' | 'syncing' | 'offline';

interface SyncStatusPillProps {
  tone: SyncStatusTone;
  label: string;
  compact?: boolean;
}

function resolveToneStyles(tone: SyncStatusTone, colors: ThemeColors) {
  switch (tone) {
    case 'live':
      return {
        icon: 'checkmark-circle' as const,
        background: colors.successSubtle,
        border: colors.borderSubtle,
        iconColor: colors.successText,
        textColor: colors.successText };
    case 'syncing':
      return {
        icon: 'sync-outline' as const,
        background: colors.warningSubtle,
        border: colors.borderSubtle,
        iconColor: colors.warningText,
        textColor: colors.warningText };
    case 'offline':
    default:
      return {
        icon: 'cloud-offline-outline' as const,
        background: colors.dangerSubtle,
        border: colors.borderSubtle,
        iconColor: colors.dangerText,
        textColor: colors.dangerText };
  }
}

export function SyncStatusPill({ tone, label, compact = false }: SyncStatusPillProps) {
  const { colors } = useAppTheme();
  const toneStyle = resolveToneStyles(tone, colors);
  const styles = React.useMemo(() => createStyles(colors), [colors]);

  return (
    <View
      style={[
        styles.pill,
        compact && styles.pillCompact,
        {
          backgroundColor: toneStyle.background,
          borderColor: toneStyle.border },
      ]}
    >
      <AppIcon name={toneStyle.icon} size="micro" color={toneStyle.iconColor} decorative />
      <Text style={[styles.text, compact && styles.textCompact, { color: toneStyle.textColor }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    borderWidth: Stroke.standard,
    borderRadius: Radius.full,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xs,
    maxWidth: 150 },
  pillCompact: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    gap: Space.xs,
    maxWidth: 130 },
  text: {
    color: colors.textSecondary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
 },
  textCompact: {
    fontSize: TypographyV2.meta.size } });