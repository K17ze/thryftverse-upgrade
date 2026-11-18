import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { TxRow } from './OrderDetailRows';

interface Props {
  subtotal: number;
  platformCharge: number;
  buyerProtectionFee?: number | null;
  postageFee?: number | null;
  /** W30-A: the persisted postage classification — 'seller_covered' lines
   *  render the exact covered-by-seller wording, 'combined_*' lines name
   *  the group rate. Absent on orders written before postage model v2. */
  postageModel?: 'per_item' | 'seller_covered' | 'combined_payer' | 'combined_member' | null;
  totalPaid: number;
  formatFromFiat: ReturnType<typeof import('../../hooks/useFormattedPrice').useFormattedPrice>['formatFromFiat'];
  fiatOpts: { displayMode: 'fiat' };
}

export function TransactionBreakdown({
  subtotal,
  platformCharge,
  buyerProtectionFee,
  postageFee,
  postageModel,
  totalPaid,
  formatFromFiat,
  fiatOpts }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('orders');

  const themed = useMemo(() => ({
    sectionLabel: { color: colors.textMuted },
    txDivider: { backgroundColor: colors.border } }), [colors]);

  return (
    <View style={styles.transactionSection}>
      <Text style={[styles.sectionLabel, themed.sectionLabel]}>{t('transaction.title')}</Text>
      <TxRow label={t('commerce:checkout.item')} value={formatFromFiat(subtotal, 'GBP', fiatOpts)} />
      <TxRow label={t('commerce:order.receipt.platformCharge')} value={formatFromFiat(platformCharge, 'GBP', fiatOpts)} />
      {buyerProtectionFee != null && buyerProtectionFee !== 0 && buyerProtectionFee !== platformCharge ? (
        <TxRow label={t('commerce:checkout.breakdown.buyerProtectionFee')} value={formatFromFiat(buyerProtectionFee, 'GBP', fiatOpts)} />
      ) : null}
      <TxRow
        label={
          postageModel === 'combined_payer' || postageModel === 'combined_member'
            ? t('commerce:order.receipt.combinedPostage')
            : t('commerce:checkout.delivery')
        }
        value={
          postageModel === 'seller_covered'
            ? t('commerce:order.receipt.sellerCoveredDelivery')
            : postageFee != null
              ? formatFromFiat(postageFee, 'GBP', fiatOpts)
              : t('transaction.notRecorded')
        }
      />
      <View style={[styles.txDivider, themed.txDivider]} />
      <TxRow label={t('commerce:checkout.total')} value={formatFromFiat(totalPaid, 'GBP', fiatOpts)} bold />
    </View>
  );
}

const styles = StyleSheet.create({
  transactionSection: {
    paddingVertical: Space.sm },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.sm },
  txDivider: {
    height: StyleSheet.hairlineWidth,
    marginVertical: Space.sm } });
