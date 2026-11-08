import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, HitSlop } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatWalletBalance } from './walletViewModels';
import { walletScreenStyles as styles } from './walletScreenStyles';

export interface WalletBalanceHeroProps {
  /** Spendable 1ZE balance (available bucket). */
  available: number;
  /** Privacy eye state (spec 17 viewport 1). */
  balanceHidden: boolean;
  /** At-par USD equivalent label — rendered only when balance is shown. */
  usdLabel?: string;
  onTogglePrivacy: () => void;
}

/**
 * WalletBalanceHero — flat, largest text on screen (spec 17 viewport 1):
 * "Spendable now" label, privacy eye toggle, the 1ZE figure (or mask),
 * and the at-par USD equivalent. Markup and a11y strings are lifted
 * verbatim from WalletScreen.
 */
export function WalletBalanceHero({
  available,
  balanceHidden,
  usdLabel,
  onTogglePrivacy }: WalletBalanceHeroProps) {
  const { t } = useAppTranslation('commerce');
  const { colors } = useAppTheme();

  return (
    <View style={styles.balanceHero}>
      <View style={styles.balanceHeader}>
        <Text style={[styles.balanceLabel, { color: colors.textMuted }]}>{t('commerce:wallet.spendableNow')}</Text>
        <Pressable
          onPress={() => { haptics.tap(); onTogglePrivacy(); }}
          style={styles.eyeToggle}
          // eyeToggle already declares a Control.hit (44pt) transparent box; the
          // derivation adds only what is left up to the 48pt target.
          hitSlop={HitSlop.around(Control.hit)}
          accessibilityRole="button"
          accessibilityLabel={balanceHidden ? t('commerce:wallet.showBalance') : t('commerce:wallet.hideBalance')}
          accessibilityHint={t('commerce:wallet.a11y.togglesPrivacy')}
        >
          <AppIcon
            name={balanceHidden ? 'eyeOff' : 'eye'}
            size="standard"
            color="textSecondary"
            decorative
          />
        </Pressable>
      </View>
      {balanceHidden ? (
        <Text
          style={[styles.balanceMasked, { color: colors.textMuted }]}
          accessibilityLabel={t('commerce:wallet.balanceHidden')}
          accessibilityHint={t('commerce:wallet.a11y.activateEyeToReveal')}
         maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          ••••••
        </Text>
      ) : (
        <Text
          style={[styles.balanceValue, { color: colors.textPrimary }]}
          accessibilityLabel={`${formatWalletBalance(available)} 1ZE`}
         maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {formatWalletBalance(available)}
          <Text style={[styles.balanceUnit, { color: colors.textSecondary }]}> 1ZE</Text>
        </Text>
      )}
      {usdLabel && !balanceHidden && (
        <View style={styles.localFiatRow}>
          <AppIcon concept="payout" size="micro" color="textMuted" decorative />
          <Text style={[styles.localFiatText, { color: colors.textMuted }]} numberOfLines={1} accessibilityLabel={`${usdLabel} USD at par`} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {usdLabel}
            <Text style={styles.localFiatSuffix}> USD · at par</Text>
          </Text>
        </View>
      )}
    </View>
  );
}
