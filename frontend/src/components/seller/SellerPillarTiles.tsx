import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';

export interface SellerPillarTilesProps {
  /** To-ship count — surfaces on the Orders row meta. */
  pendingOrdersCount: number;
  /** Optional formatted balance for the Wallet row meta. */
  walletBalanceLabel?: string;
  onOpenWallet: () => void;
  onOpenOrders: () => void;
  onOpenAnalytics: () => void;
  onOpenCloset: () => void;
  onOpenAuctions: () => void;
}

interface ManageRow {
  id: string;
  icon?: React.ComponentProps<typeof AppIcon>['concept'];
  iconName?: React.ComponentProps<typeof AppIcon>['name'];
  label: string;
  /** Right-side context (balance, "3 to ship"). Absent renders nothing. */
  meta?: string;
  /** Attention count — renders as a compact right-side badge, eBay-style. */
  badge?: string | null;
  onPress: () => void;
  accessibilityLabel: string;
}

/**
 * SellerPillarTiles — the hub's management links. eBay's Seller Hub ends
 * its overview with a plain list of destinations (Orders, Payments,
 * Marketing…), not a grid of equal tiles — so this is a flat hairline
 * row list on the canvas: 20pt icon, label, right-aligned context meta,
 * chevron. Wallet and Orders carry their live context (balance, to-ship
 * count); the rest navigate clean.
 */
export const SellerPillarTiles: React.FC<SellerPillarTilesProps> = ({
  pendingOrdersCount,
  walletBalanceLabel,
  onOpenWallet,
  onOpenOrders,
  onOpenAnalytics,
  onOpenCloset,
  onOpenAuctions,
}) => {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  const ordersMeta = pendingOrdersCount > 0 ? `${pendingOrdersCount} to ship` : 'Up to date';
  const ordersBadge =
    pendingOrdersCount > 0 ? (pendingOrdersCount > 99 ? '99+' : `${pendingOrdersCount}`) : null;

  const rows: ManageRow[] = [
    {
      id: 'orders', icon: 'package', label: 'Orders',
      meta: ordersMeta, badge: ordersBadge, onPress: onOpenOrders,
      accessibilityLabel:
        pendingOrdersCount > 0 ? `Orders, ${pendingOrdersCount} to ship` : 'Orders, up to date',
    },
    {
      id: 'wallet', icon: 'wallet', label: 'Wallet',
      meta: walletBalanceLabel, onPress: onOpenWallet,
      accessibilityLabel: walletBalanceLabel
        ? `Wallet, ${walletBalanceLabel}`
        : 'Wallet, balances and payouts',
    },
    {
      id: 'analytics', icon: 'trending', label: 'Analytics', onPress: onOpenAnalytics,
      accessibilityLabel: 'Analytics, store performance',
    },
    {
      id: 'auctions', iconName: 'hammer-outline', label: 'Auctions', onPress: onOpenAuctions,
      accessibilityLabel: 'Auctions, your auction centre',
    },
    {
      id: 'closet', icon: 'bookmark', label: 'Closet', onPress: onOpenCloset,
      accessibilityLabel: 'Closet, saved pieces',
    },
  ];

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>Manage</Text>
      <View style={styles.list}>
        {rows.map((row, index) => (
          <AnimatedPressable
            key={row.id}
            style={[styles.row, index === 0 && styles.rowFirst]}
            onPress={row.onPress}
            activeOpacity={0.7}
            scaleValue={0.985}
            hapticFeedback="light"
            accessibilityRole="button"
            accessibilityLabel={row.accessibilityLabel}
          >
            {row.iconName ? (
              <AppIcon name={row.iconName} size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
            ) : (
              <AppIcon concept={row.icon} size={IconSize.md} color="textSecondary" opticalCenter accessible={false} />
            )}
            <Text style={styles.rowLabel} numberOfLines={1}>
              {row.label}
            </Text>
            {row.badge != null ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText} numberOfLines={1}>
                  {row.badge}
                </Text>
              </View>
            ) : null}
            {row.meta ? (
              <Text style={styles.rowMeta} numberOfLines={1}>
                {row.meta}
              </Text>
            ) : null}
            <AppIcon concept="forward" size={IconSize.xs} color="textMuted" accessible={false} />
          </AnimatedPressable>
        ))}
      </View>
    </View>
  );
};

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { marginTop: Space.lg },
    sectionTitle: {
      paddingHorizontal: Space.md,
      marginBottom: Space.xxs,
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: FontFamily.bold,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary,
    },
    list: { paddingHorizontal: Space.md },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      minHeight: Control.row,
      paddingVertical: Space.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.borderSubtle,
    },
    rowFirst: { borderTopWidth: 0 },
    rowLabel: {
      flex: 1,
      fontSize: TypographyV2.caption.size,
      lineHeight: TypographyV2.caption.lineHeight,
      fontFamily: FontFamily.medium,
      color: colors.textPrimary,
    },
    rowMeta: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: FontFamily.regular,
      letterSpacing: TypographyV2.meta.letterSpacing,
      fontVariant: ['tabular-nums'],
      color: colors.textMuted,
    },
    badge: {
      minWidth: 20,
      height: 20,
      paddingHorizontal: Space.xs,
      borderRadius: Radius.full,
      backgroundColor: colors.danger,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeText: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: FontFamily.bold,
      color: colors.textInverse,
      fontVariant: ['tabular-nums'],
    },
  });
}
