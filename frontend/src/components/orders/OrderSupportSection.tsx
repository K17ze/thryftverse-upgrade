import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';

interface OpenTicket {
  id: string;
  topicLabel: string;
}

interface Props {
  openTicket: OpenTicket | null | undefined;
  onPressOpenTicket: (ticketId: string) => void;
  onPressGetSupport: () => void;
}

export function OrderSupportSection({
  openTicket,
  onPressOpenTicket,
  onPressGetSupport }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');

  const themed = useMemo(() => ({
    supportLabel: { color: colors.textPrimary },
    supportSub: { color: colors.textMuted } }), [colors]);

  if (openTicket) {
    return (
      <View style={styles.supportSection}>
        <Pressable
          style={({ pressed }) => [styles.supportRow, pressed && styles.supportRowPressed]}
          onPress={() => { haptics.tap(); onPressOpenTicket(openTicket.id); }}
          accessibilityRole="button"
          accessibilityLabel={t('detail.supportOpenA11y', { label: openTicket.topicLabel })}
        >
          <AppIcon name="help" size="standard" color="brand" decorative />
          <View style={styles.supportInfo}>
            <Text style={[styles.supportLabel, themed.supportLabel]}>{t('detail.supportRequestOpen')}</Text>
            <Text style={[styles.supportSub, themed.supportSub]}>{openTicket.topicLabel}</Text>
          </View>
          <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.supportSection}>
      <Pressable
        style={({ pressed }) => [styles.supportRow, pressed && styles.supportRowPressed]}
        onPress={() => { haptics.tap(); onPressGetSupport(); }}
        accessibilityRole="button"
        accessibilityLabel={t('detail.supportGetA11y')}
      >
        <AppIcon name="help" size="standard" color="brand" decorative />
        <View style={styles.supportInfo}>
          <Text style={[styles.supportLabel, themed.supportLabel]}>{t('detail.supportGetSupport')}</Text>
        </View>
        <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  supportSection: {
    paddingVertical: Space.sm },
  supportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    minHeight: Control.row },
  supportRowPressed: {
    opacity: 0.7 },
  supportInfo: {
    flex: 1 },
  supportLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing },
  supportSub: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xxs } });
