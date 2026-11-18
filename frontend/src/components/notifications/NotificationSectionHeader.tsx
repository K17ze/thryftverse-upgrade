import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Radius, Space, Stroke } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';

export interface NotificationSectionHeaderProps {
  sectionTitle: string;
  unreadCount: number;
  isAttention: boolean;
  itemCount: number;
}

/**
 * Section header row for the flattened notifications list — one instance per
 * group ("Needs attention" / "Today" / "Yesterday" / "Earlier"). The
 * attention variant leads with a danger glyph and a response hint; every
 * section carries a quiet unread-count badge when non-zero.
 */
function NotificationSectionHeaderBase({
  sectionTitle,
  unreadCount,
  isAttention,
  itemCount,
}: NotificationSectionHeaderProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.sectionHeaderRow, isAttention && styles.sectionHeaderRowAttention]}>
      {isAttention ? (
        <View style={styles.sectionAttentionLeading}>
          {/* Decorative: the section title next to it names the attention group. */}
          <AppIcon name="alert-circle" size="xs" color="dangerText" decorative />
          <Text style={[styles.sectionTitle, styles.sectionTitleAttention]}>{sectionTitle}</Text>
        </View>
      ) : (
        <Text style={styles.sectionTitle}>{sectionTitle}</Text>
      )}
      {isAttention && itemCount > 0 ? (
        <Text style={styles.sectionAttentionHint}>
          {t('sections.attentionHint', { count: itemCount })}
        </Text>
      ) : null}
      {unreadCount > 0 ? (
        <View style={[styles.sectionCountBadge, isAttention && styles.sectionCountBadgeAttention]}>
          <Text style={[styles.sectionCountText, isAttention && styles.sectionCountTextAttention]}>{unreadCount}</Text>
        </View>
      ) : null}
    </View>
  );
}

export const NotificationSectionHeader = React.memo(NotificationSectionHeaderBase);

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1,
    marginTop: Space.smMd,
    marginBottom: Space.sm,
    marginLeft: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.sm },
  sectionHeaderRowAttention: {
    marginLeft: 0 },
  sectionAttentionLeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs },
  sectionAttentionHint: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    marginLeft: Space.xs },
  sectionTitle: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    letterSpacing: TypographyV2.meta.letterSpacing },
  sectionTitleAttention: {
    color: colors.dangerText,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  sectionCountBadge: {
    minWidth: Space.mdLg,
    height: Space.mdLg,
    borderRadius: Radius.full,
    paddingHorizontal: Space.xsSm,
    borderWidth: Stroke.standard,
    borderColor: colors.border,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center' },
  sectionCountBadgeAttention: {
    backgroundColor: colors.danger,
    borderColor: 'transparent' },
  sectionCountText: {
    fontSize: TypographyV2.meta.size - 2,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    fontVariant: ['tabular-nums'] },
  sectionCountTextAttention: {
    color: colors.textInverse },
  });
}
