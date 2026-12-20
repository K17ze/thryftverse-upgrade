/**
 * WalletHistoryScreen — the canonical wallet Activity destination.
 *
 * One ledger, one name. This is the single money-movement activity surface
 * for the wallet (1ZE + fiat): top-ups, redemptions, payouts, transfers and
 * Co-Own trade settlements. Filter chips switch between ALL / 1ZE / FIAT.
 *
 * Per spec 17 (Wallet & Money Movement V3): "One canonical Activity
 * destination with filters. Remove duplicate History/Activity terminology
 * unless two distinct ledgers truly exist." The wallet ledger
 * (`getWalletLedger`) is this canonical ledger; Co-Own exchange orders live
 * in their own hub and commerce payout history lives in BalanceHistory.
 */
import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { Space, Typography, Radius, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { WalletTransactionHistory } from '../components/wallet/WalletTransactionHistory';
import { haptics } from '../utils/haptics';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { useAppTranslation } from '../i18n/useAppTranslation';


type Props = NativeStackScreenProps<RootStackParamList, 'WalletHistory'>;

type AssetFilter = 'ALL' | '1ZE' | 'FIAT';

const FILTERS: Array<{ value: AssetFilter; labelKey: string; a11yKey: string }> = [
  { value: 'ALL', labelKey: 'wallet.history.filterAll', a11yKey: 'wallet.history.filterAllA11y' },
  { value: '1ZE', labelKey: 'wallet.history.filter1ze', a11yKey: 'wallet.history.filter1zeA11y' },
  { value: 'FIAT', labelKey: 'wallet.history.filterFiat', a11yKey: 'wallet.history.filterFiatA11y' },
];

export default function WalletHistoryScreen({ navigation }: Props) {
  useScreenCaptureProtection();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('commerce');
  const [assetFilter, setAssetFilter] = React.useState<AssetFilter>('ALL');

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('Wallet');
  }, [navigation]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('wallet.history.title')}
          subtitle={t('wallet.history.subtitle')}
          onBack={handleBack}
        />
      }
      scrollEnabled={false}
    >
      {/* Filter chips — single row, hairline-selected grammar per AGENTS.md §4 */}
      <View style={styles.filterRow} accessibilityRole="tablist">
        {FILTERS.map((filter) => {
          const selected = assetFilter === filter.value;
          return (
            <Pressable
              key={filter.value}
              style={({ pressed }) => [
                styles.filterChip,
                selected && { borderColor: colors.brand, backgroundColor: colors.brandSubtle },
                pressed && { opacity: 0.7 },
              ]}
              onPress={() => {
                haptics.tap();
                setAssetFilter(filter.value);
              }}
              accessibilityRole="tab"
              accessibilityLabel={t(filter.a11yKey)}
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: selected ? colors.brand : colors.textSecondary },
                  selected && { fontFamily: Typography.family.semibold },
                ]}
              >
                {t(filter.labelKey)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Density posture (wave 94): this destination's rows are text-only
          money rows, so they wear the compact posture — sourced from
          theme/density.ts inside WalletTransactionHistory, which both this
          screen and the wallet home's activity section render. The screen's
          own chrome is the filter strip above; the list owns the row
          grammar, so the posture is applied where the rows are. */}
      <View style={styles.listWrap}>
        {/* exportable: the canonical Activity destination carries the one
            CSV export action. It covers the loaded pages — the row states
            the covered range while more pages exist. */}
        <WalletTransactionHistory assetFilter={assetFilter} limit={200} exportable />
      </View>
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    gap: Space.xs },
  filterChip: {
    paddingVertical: Space.xsSm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.full,
    borderWidth: Stroke.standard,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center' },
  filterChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  listWrap: {
    flex: 1 } });
