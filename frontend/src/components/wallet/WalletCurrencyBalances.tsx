import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { MAX_FONT_SCALE } from '../../theme/typography.v2';
import type { RootStackParamList } from '../../navigation/types';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import {
  formatMinorAmount,
  type WalletCurrencyPocket } from '../../services/fxApi';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { walletScreenStyles as styles } from './walletScreenStyles';
import { IconSize } from '../../theme/iconTokens';

export interface WalletCurrencyBalancesProps {
  pockets: WalletCurrencyPocket[];
  hasError: boolean;
  onRetry: () => void;
  balanceHidden?: boolean;
}

/** Fiat pockets are rendered from the canonical WalletScreen data read. */
export function WalletCurrencyBalances({
  pockets,
  hasError,
  onRetry,
  balanceHidden = false }: WalletCurrencyBalancesProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('walletFx');
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const handleExchange = React.useCallback(() => {
    haptics.tap();
    navigation.navigate('WalletExchange');
  }, [navigation]);

  const handleRetry = React.useCallback(() => {
    haptics.tap();
    onRetry();
  }, [onRetry]);

  if (pockets.length === 0 && !hasError) return null;

  return (
    <View style={styles.txHistorySection}>
      <View style={styles.txHistoryHeader}>
        <Text style={[styles.txHistoryTitle, { color: colors.textPrimary }]}>
          {t('balancesTitle')}
        </Text>
        {pockets.length > 0 && (
          <Pressable
            onPress={handleExchange}
            hitSlop={HitSlop.around(IconSize.sm)}
            accessibilityRole="button"
            accessibilityLabel={t('balancesExchange')}
            accessibilityHint={t('a11y.exchangeHint')}
          >
            <Text style={[styles.txHistorySeeAll, { color: colors.brand }]}>
              {t('balancesExchange')}
            </Text>
          </Pressable>
        )}
      </View>
      {pockets.map((pocket, index) => (
        <PocketRow
          key={pocket.currency}
          pocket={pocket}
          isLast={index === pockets.length - 1}
          balanceHidden={balanceHidden}
          colors={colors}
        />
      ))}
      {hasError && <ErrorRow colors={colors} onRetry={handleRetry} />}
    </View>
  );
}

function ErrorRow({ colors, onRetry }: { colors: ThemeColors; onRetry: () => void }) {
  const { t } = useAppTranslation('walletFx');
  return (
    <View style={styles.subBalanceRow}>
      <Text
        style={[styles.subBalanceLabel, { color: colors.dangerText, flex: 1 }]}
        numberOfLines={2}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        accessibilityRole="alert"
      >
        {t('balancesError')}
      </Text>
      <Pressable
        onPress={onRetry}
        hitSlop={HitSlop.around(IconSize.sm)}
        accessibilityRole="button"
        accessibilityLabel={t('retry')}
      >
        <Text style={[styles.txHistorySeeAll, { color: colors.brand }]}>{t('retry')}</Text>
      </Pressable>
    </View>
  );
}

/** Flat pocket row — currency name/code left, amount right. */
function PocketRow({
  pocket,
  isLast,
  balanceHidden,
  colors }: {
  pocket: WalletCurrencyPocket;
  isLast: boolean;
  balanceHidden: boolean;
  colors: ThemeColors;
}) {
  const { t } = useAppTranslation('commerce');
  const meta = CURRENCIES[pocket.currency.toUpperCase() as SupportedCurrencyCode];
  const label = meta?.name ?? pocket.currency;
  const value = formatMinorAmount(pocket.balanceMinor, pocket.currency);
  const hiddenLabel = t('commerce:wallet.balanceHidden');
  const shownValue = balanceHidden ? '••••••' : value;

  return (
    <View
      style={[styles.subBalanceRow, !isLast && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
      accessible
      accessibilityRole="text"
      accessibilityLabel={`${label}: ${balanceHidden ? hiddenLabel : value}`}
    >
      <Text
        style={[styles.subBalanceLabel, { color: colors.textMuted }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
      >
        {label}
      </Text>
      <Text
        style={[styles.subBalanceValue, { color: colors.textSecondary }]}
        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
        accessibilityLabel={balanceHidden ? hiddenLabel : undefined}
      >
        {shownValue}
      </Text>
    </View>
  );
}
