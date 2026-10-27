import React from 'react';
import { View, Text } from 'react-native';
import { AppIcon } from '../common/AppIcon';

import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { formatFeeRateFromBasisPoints, formatIzeAmount, izeToUsd, formatUsd } from '../../utils/currency';
import { formatFullDateTime } from '../../utils/dateFormat';
import { createConvertStyles } from './convertStyles';
import { ConvertSummaryRow } from './ConvertSummaryRow';
import type { ConversionResult } from './convertViewModels';

interface Props {
  result: ConversionResult;
}

// STEP 5: RECEIPT — post-conversion breakdown with the full
// principal/fee/net disclosure from the executed conversion.
export function ConvertReceiptStep({ result }: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createConvertStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();

  return (
    <View>
      <View style={styles.receiptWrap}>
        <AppIcon name="checkmark-circle" size="display" color="successText" style={styles.stepIcon} decorative />
        <Text style={[styles.receiptTitle, { color: colors.textPrimary }]}>
          Conversion complete
        </Text>
        <Text style={[styles.receiptSubtitle, { color: colors.textSecondary }]}>
          Converted {formatIzeAmount(result.izeAmount, 2)} to{' '}
          {formatFromFiat(result.netRedemption, result.fiatCurrency as any, {
            displayMode: 'fiat' })}
        </Text>

        <View style={styles.receiptBlock}>
          <ConvertSummaryRow
            label="Converted"
            value={`${formatIzeAmount(result.izeAmount, 2)} · ${formatUsd(izeToUsd(result.izeAmount))}`}
          />
          <ConvertSummaryRow
            label="Principal"
            value={formatFromFiat(result.principalAmount, result.fiatCurrency as any, {
              displayMode: 'fiat' })}
          />
          <ConvertSummaryRow
            label={`Platform fee (${formatFeeRateFromBasisPoints(result.feeBps)})`}
            value={`−${formatFromFiat(result.feeAmount, result.fiatCurrency as any, {
              displayMode: 'fiat' })}`}
          />
          <ConvertSummaryRow
            label="You received"
            value={formatFromFiat(result.netRedemption, result.fiatCurrency as any, {
              displayMode: 'fiat' })}
          />
          <ConvertSummaryRow
            label="Currency"
            value={result.fiatCurrency}
          />
          {result.timestamp ? (
            <ConvertSummaryRow
              label="Timestamp"
              value={formatFullDateTime(result.timestamp)}
              total
            />
          ) : null}
        </View>
      </View>
    </View>
  );
}
