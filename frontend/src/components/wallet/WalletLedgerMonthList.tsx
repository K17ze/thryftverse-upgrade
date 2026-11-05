import React, { useCallback, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { Space, IconGrammar } from '../../theme/designTokens';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useHaptic } from '../../hooks/useHaptic';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { WalletLedgerItem } from '../../services/walletApi';
import { EmptyState } from '../EmptyState';
import { LedgerRow, LedgerMonthHeader } from './LedgerRow';
import { groupLedgerByMonth, formatLedgerNets } from './ledgerViewModels';
import { WalletLedgerDetailSheet } from './WalletLedgerDetailSheet';

interface Props {
  items: WalletLedgerItem[];
}

/**
 * WalletLedgerMonthList — the month-railed ledger list: a LedgerMonthHeader
 * rail (signed per-asset net via formatLedgerNets) over hairline-separated
 * LedgerRows, grouped by calendar month via groupLedgerByMonth. Tapping a
 * row opens WalletLedgerDetailSheet — the same inspect path
 * WalletTransactionHistory wires for its FlashList rows; selection state
 * lives here in the embedding component (web LedgerList parity).
 */
export function WalletLedgerMonthList({ items }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();
  const haptic = useHaptic();
  const [selectedItem, setSelectedItem] = useState<WalletLedgerItem | null>(null);

  const handleSelect = useCallback((item: WalletLedgerItem) => {
    haptic.selection();
    setSelectedItem(item);
  }, [haptic]);

  if (items.length === 0) {
    return (
      <EmptyState
        icon="receipt-outline"
        title={t('wallet.history.emptyTitle')}
        subtitle={t('wallet.history.emptySubtitle')}
        density="compact"
      />
    );
  }

  return (
    <View>
      {groupLedgerByMonth(items).map((group) => (
        <View key={group.key}>
          <LedgerMonthHeader
            title={group.title}
            netText={formatLedgerNets(group.items, formatFromFiat)}
          />
          {group.items.map((item, index) => (
            <View key={item.id}>
              {index > 0 ? <View style={styles.separator} /> : null}
              <LedgerRow item={item} onPress={handleSelect} />
            </View>
          ))}
        </View>
      ))}
      <WalletLedgerDetailSheet item={selectedItem} onClose={() => setSelectedItem(null)} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Hairline sits under the label column — clears the icon + row gap.
    separator: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: colors.borderSubtle,
      marginLeft: IconGrammar.metadata + Space.smPlus } });
}
