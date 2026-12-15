import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, Radius, FontFamily, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export interface SellerPillarTilesProps {
  /** Optional formatted balance for the Wallet row meta. */
  walletBalanceLabel?: string;
  onOpenWallet: () => void;
  onOpenAuctions: () => void;
}

interface ManageRow {
  id: string;
  label: string;
  /** Right-side context (balance, "3 to ship"). Absent renders nothing. */
  meta?: string;
  /** Attention count — renders as a compact right-side badge, eBay-style. */
  badge?: string | null;
  onPress: () => void;
  accessibilityLabel: string;
}

/**
 * SellerPillarTiles — the hub's TRUE exits. eBay's Seller Hub ends its
 * overview with a plain list of destinations, not a grid of equal tiles —
 * so this is a flat hairline row list on the canvas: label, right-aligned
 * context meta, chevron.
 *
 * Folded (2026-12-05 UI/UX wave): Orders, Analytics and Closet used to be
 * rows here TOO, restating destinations the hub already renders as live
 * modules above/below the list — a navigation list that re-labels what the
 * reader just scrolled past is the label-everything disease at page scale.
 * Only the exits with no module on this surface remain: Wallet (balance
 * context) and Auctions.
 */
export const SellerPillarTiles: React.FC<SellerPillarTilesProps> = ({
  walletBalanceLabel,
  onOpenWallet,
  onOpenAuctions,
}) => {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  const { t } = useAppTranslation('myProfile');

  const rows: ManageRow[] = [
    {
      id: 'wallet', label: t('sellerHub.manage.wallet'),
      meta: walletBalanceLabel, onPress: onOpenWallet,
      accessibilityLabel: walletBalanceLabel
        ? t('sellerHub.manage.walletBalanceA11y', { balance: walletBalanceLabel })
        : t('sellerHub.manage.walletA11y'),
    },
    {
      id: 'auctions', label: t('sellerHub.manage.auctions'), onPress: onOpenAuctions,
      accessibilityLabel: t('sellerHub.manage.auctionsA11y'),
    },
  ];

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>{t('sellerHub.manage.title')}</Text>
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
