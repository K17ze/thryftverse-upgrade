import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import type { CoOwn1ZeBalance } from '../coown';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatWalletBalance, hasWalletCommittedHolds } from './walletViewModels';
import { walletScreenStyles as styles } from './walletScreenStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

export interface WalletSubBalanceSectionProps {
  balance: CoOwn1ZeBalance;
  withdrawable: number;
  balanceHidden: boolean;
}

/**
 * WalletSubBalanceSection — the flat hairline-separated sub-balance rows
 * (spec 17 viewport 2). When any non-available bucket is present it renders
 * the breakdown ending in an emphasised Withdrawable row; otherwise it
 * renders the standalone withdrawable row. Incoming positions live by the hero.
 */
export function WalletSubBalanceSection({ balance, withdrawable, balanceHidden }: WalletSubBalanceSectionProps) {
  const { t } = useAppTranslation('commerce');
  const { colors } = useAppTheme();
  const hiddenLabel = balanceHidden ? t('commerce:wallet.balanceHidden') : undefined;
  const withdrawableLabel = t('commerce:wallet.withdrawable');
  const withdrawableAmount = `${formatWalletBalance(withdrawable)} 1ZE`;

  if (hasWalletCommittedHolds(balance)) {
    return (
      <View style={[styles.breakdownSection, { borderTopColor: colors.border }]}>
        {balance.reservedForOrders > 0 && (
          <SubBalanceRow label={t('commerce:wallet.reservedForOrders')} value={balance.reservedForOrders} colors={colors} hiddenLabel={hiddenLabel} />
        )}
        {balance.redemptionInProgress > 0 && (
          <SubBalanceRow label={t('commerce:wallet.redemptionPending')} value={balance.redemptionInProgress} colors={colors} hiddenLabel={hiddenLabel} />
        )}
        {balance.otherHolds > 0 && (
          <SubBalanceRow label={t('commerce:wallet.otherHolds')} value={balance.otherHolds} colors={colors} hiddenLabel={hiddenLabel} />
        )}
        <SubBalanceRow label={withdrawableLabel} value={withdrawable} colors={colors} hiddenLabel={hiddenLabel} emphasize />
      </View>
    );
  }

  // ── Withdrawable-only (no other sub-balances) ──
  return (
    <View
      style={[styles.withdrawableRow, { borderTopColor: colors.border, borderBottomColor: colors.border }]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${withdrawableLabel}: ${hiddenLabel ?? withdrawableAmount}`}
    >
      <View style={styles.withdrawableLeft}>
        <AppIcon name="arrow-down-circle-outline" size="sm" color="textMuted" decorative />
        <Text style={[styles.withdrawableLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {withdrawableLabel}
        </Text>
      </View>
      <Text style={[styles.withdrawableValue, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {balanceHidden ? '••••' : withdrawableAmount}
      </Text>
    </View>
  );
}

/** Flat sub-balance row — muted label left, tabular-nums value right. */
function SubBalanceRow({
  label,
  value,
  colors,
  hiddenLabel,
  emphasize = false }: {
  label: string;
  value: number;
  colors: ThemeColors;
  hiddenLabel?: string;
  emphasize?: boolean;
}) {
  const amount = `${formatWalletBalance(value)} 1ZE`;
  return (
    <View
      style={[styles.subBalanceRow, { borderBottomColor: colors.border }]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label}: ${hiddenLabel ?? amount}`}
    >
      <Text
        style={[styles.subBalanceLabel, { color: emphasize ? colors.textSecondary : colors.textMuted }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {label}
      </Text>
      <Text
        style={[styles.subBalanceValue, { color: emphasize ? colors.textPrimary : colors.textSecondary }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {hiddenLabel ? '••••' : amount}
      </Text>
    </View>
  );
}
