import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../common/AppIcon';
import { Control, HitSlop, Space } from '../../theme/designTokens';
import { SheetChrome } from '../../theme/sheetChrome';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTheme } from '../../theme/ThemeContext';
import { BottomSheet } from '../BottomSheet';
import {
  normaliseOrderStatus,
  needsAction,
  type OrderRole } from './orderCapabilities';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface OrderActionItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: 'default' | 'primary' | 'destructive';
}

interface OrderActionsSheetProps {
  visible: boolean;
  orderStatus: string;
  role: OrderRole;
  orderId: string;
  listingAvailable: boolean;
  actions: OrderActionItem[];
  onClose: () => void;
}

export function OrderActionsSheet({
  visible,
  orderStatus,
  role,
  orderId,
  listingAvailable,
  actions,
  onClose }: OrderActionsSheetProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');
  const statusLabel = normaliseOrderStatus(orderStatus);
  const hasAction = needsAction(orderStatus, role);

  return (
    <BottomSheet visible={visible} onDismiss={onClose} snapPoint={0.7} scrollable={false}>
        <View style={styles.content} accessibilityRole="button">
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.textPrimary }]}>
              {t('actionsSheet.title')}
            </Text>
            <Pressable
              onPress={onClose}
              hitSlop={{ top: HitSlop.around(IconSize.standard), bottom: HitSlop.around(IconSize.standard), left: 12, right: 12 }}
              accessibilityRole="button"
              accessibilityLabel={t('actionsSheet.closeA11y')}
            >
              <AppIcon concept="close" size="standard" color="textPrimary" decorative />
            </Pressable>
          </View>

          {hasAction && (
            <View style={styles.actionBanner}>
              <AppIcon concept="error" size="sm" color="brand" decorative />
              <Text style={[styles.actionBannerText, { color: colors.brand }]}>
                {t('actionsSheet.needsAttention')}
              </Text>
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false}>
            {actions.map((action) => {
              const color =
                action.variant === 'destructive'
                  ? colors.dangerText
                  : action.variant === 'primary'
                    ? colors.brand
                    : colors.textPrimary;
              return (
                <Pressable
                  key={action.key}
                  style={styles.actionRow}
                  onPress={() => {
                    action.onPress();
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={action.label}
                >
                  <AppIcon name={action.icon} size="md" color={color} decorative />
                  <Text style={[styles.actionText, { color }]}>{action.label}</Text>
                  <AppIcon concept="chevron-right" size="sm" color="textMuted" decorative />
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={[styles.orderIdRow, { borderTopColor: colors.borderSubtle }]}>
            <Text style={[styles.orderIdLabel, { color: colors.textMuted }]}>
              {t('actionsSheet.orderNumber')}
            </Text>
            <Text style={[styles.orderIdValue, { color: colors.textSecondary }]}>
              {orderId.slice(0, 12).toUpperCase()}
            </Text>
          </View>
        </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.sm,
    minHeight: SheetChrome.header.minHeight },
  title: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  actionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingVertical: Space.xs,
    marginBottom: Space.xs },
  actionBannerText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    minHeight: Control.row },
  actionText: {
    flex: 1,
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily },
  orderIdRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: Space.md,
    marginTop: Space.xs,
    borderTopWidth: StyleSheet.hairlineWidth },
  orderIdLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily },
  orderIdValue: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] } });
