import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { walletScreenStyles as styles } from './walletScreenStyles';

export interface WalletActionRowProps {
  /** False while reconciling or offline — mutes Add money / Withdraw /
   *  Convert and removes their press affordance. */
  isWalletOperational: boolean;
  /** Spendable 1ZE — Convert stays disabled at zero balance. */
  available: number;
  onAddMoney: () => void;
  onWithdraw: () => void;
  onConvert: () => void;
}

/**
 * WalletActionRow — 3 equal-width buttons in a row (spec 17 viewport 1):
 * Add money (primary), Withdraw (secondary), Convert (secondary, needs a
 * positive spendable balance). Secondary controls share the same geometry
 * and keep the canvas visible.
 */
export function WalletActionRow({
  isWalletOperational,
  available,
  onAddMoney,
  onWithdraw,
  onConvert }: WalletActionRowProps) {
  const { t } = useAppTranslation('commerce');
  const { colors } = useAppTheme();

  return (
    <View style={styles.actionRow}>
      <AnimatedPressable
        style={[
          styles.actionBtn,
          styles.actionBtnPrimary,
          { backgroundColor: colors.brand },
          !isWalletOperational && { opacity: 0.5 },
        ]}
        onPress={onAddMoney}
        disabled={!isWalletOperational}
        accessibilityRole="button"
        accessibilityLabel={t('commerce:wallet.a11y.addMoneyToWallet')}
        accessibilityHint={t('commerce:wallet.a11y.opensAddMoneyFlow')}
      >
        <AppIcon name="deposit" size="standard" color="background" decorative />
        <Text style={[styles.actionBtnLabel, { color: colors.background }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('commerce:wallet.addMoney')}
        </Text>
      </AnimatedPressable>
      <AnimatedPressable
        style={[
          styles.actionBtn,
          !isWalletOperational && { opacity: 0.5 },
        ]}
        onPress={onWithdraw}
        disabled={!isWalletOperational}
        accessibilityRole="button"
        accessibilityLabel={t('commerce:wallet.a11y.withdrawFromWallet')}
        accessibilityHint={t('commerce:wallet.a11y.opensWithdrawFlow')}
      >
        <AppIcon name="withdraw" size="standard" color="textPrimary" decorative />
        <Text style={[styles.actionBtnLabel, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('commerce:wallet.withdraw')}
        </Text>
      </AnimatedPressable>
      <AnimatedPressable
        style={[
          styles.actionBtn,
          (available <= 0 || !isWalletOperational) && { opacity: 0.5 },
        ]}
        onPress={onConvert}
        disabled={available <= 0 || !isWalletOperational}
        accessibilityRole="button"
        accessibilityLabel={t('commerce:wallet.a11y.convert1zeToFiat')}
        accessibilityHint={t('commerce:wallet.a11y.opensConvertScreen')}
      >
        <AppIcon name="trade" size="standard" color="textPrimary" decorative />
        <Text style={[styles.actionBtnLabel, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('commerce:wallet.convert')}
        </Text>
      </AnimatedPressable>
    </View>
  );
}
