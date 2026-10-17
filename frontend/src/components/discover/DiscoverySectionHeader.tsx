import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTheme } from '../../theme/ThemeContext';
import { Typography, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

interface Props {
  kicker?: string;
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: object;
}

export function DiscoverySectionHeader({
  kicker,
  title,
  actionLabel,
  onAction,
  style }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.container, style]}>
      <View style={styles.textBlock}>
        {kicker ? (
          <Text style={styles.kicker}>{kicker}</Text>
        ) : null}
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
      </View>
      {actionLabel && onAction ? (
        <AnimatedPressable
          style={styles.actionBtn}
          onPress={onAction}
          activeOpacity={0.8}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`${actionLabel} ${title}`}
        >
          <Text style={styles.actionLabel}>{actionLabel}</Text>
          <Ionicons name="arrow-forward" size={14} color={colors.brand} />
        </AnimatedPressable>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useAppTheme>['colors']) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    marginBottom: Space.sm,
    gap: Space.sm },
  textBlock: {
    flex: 1,
    flexShrink: 1 },
  kicker: {
    fontFamily: Typography.family.medium,
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    marginBottom: Space.xxs,
    letterSpacing: 0.5,
    textTransform: 'uppercase' },
  title: {
    fontFamily: Typography.family.bold,
    fontSize: TypographyV2.priceList.size,
    color: colors.textPrimary,
    letterSpacing: -0.4,
    lineHeight: TypographyV2.priceList.lineHeight },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.xs },
  actionLabel: {
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    color: colors.brand,
    letterSpacing: -0.2 } });
