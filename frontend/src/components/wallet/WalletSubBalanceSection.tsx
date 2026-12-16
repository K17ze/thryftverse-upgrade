import React from 'react';
import { View, Text } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { AppIcon } from '../common/AppIcon';
import { AnimatedPressable } from '../AnimatedPressable';
import { PressScale } from '../../theme/designTokens';
import type { CoOwn1ZeBalance } from '../coown';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatWalletBalance, hasWalletCommittedHolds } from './walletViewModels';
import { walletScreenStyles as styles } from './walletScreenStyles';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';

export interface WalletSubBalanceSectionProps {
  balance: CoOwn1ZeBalance;
  /** Spendable 1ZE — the position read's `withdrawable` (= availableIze).
   *  The row this feeds states where that balance can actually go, so the
   *  prop keeps the backend's field name; the display names the path. */
  withdrawable: number;
  balanceHidden: boolean;
}

/**
 * WalletSubBalanceSection — the flat hairline-separated sub-balance rows
 * (spec 17 viewport 2). When any non-available bucket is present it renders
 * the breakdown ending in the emphasized 1ZE exit row; otherwise it renders
 * the standalone exit row. Incoming positions live by the hero.
 *
 * The exit row used to read "Withdrawable" beside the Withdraw action — a
 * claim the product could not honour: the withdraw rail moves completed
 * sale proceeds (seller_payable → payout account), and the 1ZE position has
 * no bank-withdrawal rail of its own. The row now names the movement the
 * balance actually supports — Convert to the fiat pocket — and opens that
 * screen, so every figure on this surface maps to an executable path.
 */
export function WalletSubBalanceSection({ balance, withdrawable, balanceHidden }: WalletSubBalanceSectionProps) {
  const { t } = useAppTranslation('commerce');
  const { colors } = useAppTheme();
  const hiddenLabel = balanceHidden ? t('commerce:wallet.balanceHidden') : undefined;
  const convertLabel = t('commerce:wallet.convertToFiat');
  const convertHint = t('commerce:wallet.a11y.opensConvertScreen');
  const navigation = useNavigation<any>();
  const openConvert = React.useCallback(() => {
    navigation.navigate('WalletConvert');
  }, [navigation]);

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
        <SubBalanceRow
          label={convertLabel}
          value={withdrawable}
          colors={colors}
          hiddenLabel={hiddenLabel}
          emphasize
          onPress={openConvert}
          accessibilityHint={convertHint}
        />
      </View>
    );
  }

  // ── Standalone 1ZE exit row (no other sub-balances) ──
  return (
    <AnimatedPressable
      style={[styles.withdrawableRow, { borderTopColor: colors.border, borderBottomColor: colors.border }]}
      onPress={openConvert}
      scaleValue={PressScale.gentle}
      activeOpacity={0.6}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={`${convertLabel}: ${hiddenLabel ?? `${formatWalletBalance(withdrawable)} 1ZE`}`}
      accessibilityHint={convertHint}
    >
      <View style={styles.withdrawableLeft}>
        {/* The trade glyph is the Convert action's own icon — same family,
            same meaning, so the row and the action read as one movement. */}
        <AppIcon name="trade" size="sm" color="textMuted" decorative />
        <Text style={[styles.withdrawableLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {convertLabel}
        </Text>
      </View>
      <Text style={[styles.withdrawableValue, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
        {balanceHidden ? '••••' : `${formatWalletBalance(withdrawable)} 1ZE`}
      </Text>
    </AnimatedPressable>
  );
}

/** Flat sub-balance row — muted label left, tabular-nums value right.
 *  With `onPress` the row is the 1ZE exit: same flat geometry, press
 *  feedback from the wallet family's nav-row grammar. */
function SubBalanceRow({
  label,
  value,
  colors,
  hiddenLabel,
  emphasize = false,
  onPress,
  accessibilityHint }: {
  label: string;
  value: number;
  colors: ThemeColors;
  hiddenLabel?: string;
  emphasize?: boolean;
  onPress?: () => void;
  accessibilityHint?: string;
}) {
  const amount = `${formatWalletBalance(value)} 1ZE`;
  const content = (
    <>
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
    </>
  );

  if (!onPress) {
    return (
      <View
        style={[styles.subBalanceRow, { borderBottomColor: colors.border }]}
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${label}: ${hiddenLabel ?? amount}`}
      >
        {content}
      </View>
    );
  }

  return (
    <AnimatedPressable
      style={[styles.subBalanceRow, { borderBottomColor: colors.border }]}
      onPress={onPress}
      scaleValue={PressScale.gentle}
      activeOpacity={0.6}
      hapticFeedback="light"
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${hiddenLabel ?? amount}`}
      accessibilityHint={accessibilityHint}
    >
      {content}
    </AnimatedPressable>
  );
}