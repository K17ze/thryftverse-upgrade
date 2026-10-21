import React from 'react';
import { View, Text } from 'react-native';

import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatFeeRateFromBasisPoints, formatIzeAmount, formatUsd } from '../../utils/currency';
import type { ConvertQuotePayload } from '../../services/walletApi';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import { createConvertStyles } from './convertStyles';
import { ConvertSummaryRow } from './ConvertSummaryRow';
import { ConvertRateTimestamp } from './ConvertRateTimestamp';

interface Props {
  quote: ConvertQuotePayload;
  izeValue: number;
  usdEquivalent: number;
  currencyCode: SupportedCurrencyCode;
  rateTimestampLabel: string | null;
  /** Server quote-validity countdown — null when the quote carries no
   *  expiresAt or it has lapsed. */
  quoteCountdownLabel?: string | null;
  isQuoteExpired?: boolean;
}

// STEP 2: REVIEW — full transparent principal/fee/net breakdown for the
// quoted conversion before biometric confirmation.
export function ConvertReviewStep({
  quote,
  izeValue,
  usdEquivalent,
  currencyCode,
  rateTimestampLabel,
  quoteCountdownLabel,
  isQuoteExpired,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createConvertStyles(colors), [colors]);
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();

  // Format in the currency the quote actually settled in — never a
  // hardcoded 'GBP', which would mislabel non-GBP quotes.
  const quoteCurrency: SupportedCurrencyCode =
    quote.fiatCurrency in CURRENCIES
      ? (quote.fiatCurrency as SupportedCurrencyCode)
      : currencyCode;

  return (
    <View style={styles.reviewBlock}>
      <Text style={[styles.reviewTitle, { color: colors.textPrimary }]}>
        Conversion summary
      </Text>

      <ConvertSummaryRow
        label="You convert"
        value={`${formatIzeAmount(izeValue, 2)} · ${formatUsd(usdEquivalent)}`}
        emphasis
      />
      <ConvertSummaryRow
        label="Principal"
        value={formatFromFiat(quote.principalAmount, quoteCurrency, { displayMode: 'fiat' })}
      />
      <ConvertSummaryRow
        label={`Platform fee (${formatFeeRateFromBasisPoints(quote.feeBps)})`}
        value={`−${formatFromFiat(quote.feeAmount, quoteCurrency, { displayMode: 'fiat' })}`}
      />
      <ConvertSummaryRow
        label="You receive"
        value={formatFromFiat(quote.netFiatAmount, quoteCurrency, { displayMode: 'fiat' })}
        total
      />

      <Text style={[styles.reviewHint, { color: colors.textMuted }]}>
        1ZE is burned at par (1 1ZE = $1.00 USD) and converted to {quoteCurrency} at the
        prevailing rate. The fee is a transparent line item — you see exactly what you pay.
        {isQuoteExpired
          ? ` ${t('wallet.convertExpiredHint')}`
          : quoteCountdownLabel
            ? ` ${t('wallet.convertHeldHint', { countdown: quoteCountdownLabel })}`
            : ` ${t('wallet.convertIndicativeHint')}`}
      </Text>
      <ConvertRateTimestamp
        label="Reference rate as of"
        rateTimestampLabel={rateTimestampLabel}
        expiryLabel={
          quoteCountdownLabel
            ? t('wallet.convertQuoteHeldFor', { countdown: quoteCountdownLabel })
            : null
        }
        expiredLabel={t('wallet.convertQuoteExpired')}
        isQuoteExpired={isQuoteExpired}
      />
    </View>
  );
}
