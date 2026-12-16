import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { Space, Control, IconGrammar, HitSlop } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { t } from '../../i18n';

// Quiet completion state shown when status === 'completed'. Collapses
// operational chrome (timeline, inspection banner) and prioritises:
// receipt → review → buy/sell again → support history.

export function CompletedOrderSummary({
  onLeaveReview,
  onBuyAgain,
  onViewReceipt,
  onViewSupportHistory,
  hasReview }: {
  onLeaveReview: () => void;
  onBuyAgain: () => void;
  onViewReceipt: () => void;
  onViewSupportHistory: () => void;
  hasReview: boolean;
}) {
  const { colors } = useAppTheme();
  const themed = useMemo(() => ({
    label: { color: colors.textMuted },
    title: { color: colors.textPrimary },
    actionText: { color: colors.brand },
    actionRow: { borderBottomColor: colors.borderSubtle } }), [colors]);

  return (
    <View style={styles.completedSection}>
      <Text style={[styles.sectionLabel, themed.label]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('orderDetail.completed.label')}</Text>
      <Text style={[styles.completedTitle, themed.title]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
        {t('orderDetail.completed.title')}
      </Text>

      <Pressable
        style={({ pressed }) => [styles.completedActionRow, themed.actionRow, pressed && styles.completedActionPressed]}
        onPress={() => { haptics.tap(); onViewReceipt(); }}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={t('orderDetail.completed.viewReceiptA11y')}
      >
        <AppIcon concept="receipt" size={IconGrammar.standard} color="brand" accessible={false} />
        <Text style={[styles.completedActionText, themed.actionText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('orderDetail.completed.viewReceipt')}</Text>
        <AppIcon concept="forward" size={IconSize.sm} color="textMuted" accessible={false} />
      </Pressable>

      {!hasReview ? (
        <Pressable
          style={({ pressed }) => [styles.completedActionRow, themed.actionRow, pressed && styles.completedActionPressed]}
          onPress={() => { haptics.tap(); onLeaveReview(); }}
          hitSlop={HitSlop.around(IconSize.sm)}
          accessibilityRole="button"
          accessibilityLabel={t('orderDetail.completed.leaveReviewA11y')}
        >
          <AppIcon concept="star" size={IconGrammar.standard} color="brand" accessible={false} />
          <Text style={[styles.completedActionText, themed.actionText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('orderDetail.completed.leaveReview')}</Text>
          <AppIcon concept="forward" size={IconSize.sm} color="textMuted" accessible={false} />
        </Pressable>
      ) : null}

      <Pressable
        style={({ pressed }) => [styles.completedActionRow, themed.actionRow, pressed && styles.completedActionPressed]}
        onPress={() => { haptics.tap(); onBuyAgain(); }}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={t('orderDetail.completed.buyAgainA11y')}
      >
        <AppIcon concept="bag" size={IconGrammar.standard} color="brand" accessible={false} />
        <Text style={[styles.completedActionText, themed.actionText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('orderDetail.completed.buyAgain')}</Text>
        <AppIcon concept="forward" size={IconSize.sm} color="textMuted" accessible={false} />
      </Pressable>

      <Pressable
        style={({ pressed }) => [styles.completedActionRow, pressed && styles.completedActionPressed]}
        onPress={() => { haptics.tap(); onViewSupportHistory(); }}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={t('orderDetail.completed.supportHistoryA11y')}
      >
        <AppIcon concept="help" size={IconGrammar.standard} color="brand" accessible={false} />
        <Text style={[styles.completedActionText, themed.actionText]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{t('orderDetail.completed.supportHistory')}</Text>
        <AppIcon concept="forward" size={IconSize.sm} color="textMuted" accessible={false} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.sm },
  completedSection: {
    paddingVertical: Space.sm,
    gap: Space.xs },
  completedTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.sm },
  completedActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  completedActionPressed: {
    opacity: 0.6 },
  completedActionText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing } });
