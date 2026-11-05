import React from 'react';
import {
  View,
  Text,
  TextInput,
  ActivityIndicator,
  Pressable } from 'react-native';
import { AppIcon } from '../common/AppIcon';

import { useAppTheme } from '../../theme/ThemeContext';
import { HitSlop } from '../../theme/designTokens';
import { useHaptic } from '../../hooks/useHaptic';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { formatIzeAmount, izeToUsd, formatUsd } from '../../utils/currency';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import type { ConvertQuotePayload } from '../../services/walletApi';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createConvertStyles } from './convertStyles';
import { ConvertSummaryRow } from './ConvertSummaryRow';
import { ConvertRateTimestamp } from './ConvertRateTimestamp';
import { IconSize } from '../../theme/iconTokens';

interface Props {
  availableIze: number;
  amount: string;
  onAmountChange: (value: string) => void;
  izeValue: number;
  usdEquivalent: number;
  exceedsBalance: boolean;
  currencyCode: SupportedCurrencyCode;
  isFetchingQuote: boolean;
  quoteError: boolean;
  quote: ConvertQuotePayload | null;
  onRetryQuote: () => void;
  rateTimestampLabel: string | null;
  /** Server quote-validity countdown (e.g. "4:32") — null when the quote
   *  carries no expiresAt or it has lapsed. */
  quoteCountdownLabel?: string | null;
  isQuoteExpired?: boolean;
}

// STEP 1: AMOUNT — available 1ZE hero, decimal amount input and the live
// backend quote breakdown with the rate observation timestamp.
export function ConvertAmountStep({
  availableIze,
  amount,
  onAmountChange,
  izeValue,
  usdEquivalent,
  exceedsBalance,
  currencyCode,
  isFetchingQuote,
  quoteError,
  quote,
  onRetryQuote,
  rateTimestampLabel,
  quoteCountdownLabel,
  isQuoteExpired,
}: Props) {
  const { colors } = useAppTheme();
  const styles = React.useMemo(() => createConvertStyles(colors), [colors]);
  const haptic = useHaptic();
  const { t } = useAppTranslation('commerce');
  const { formatFromFiat } = useFormattedPrice();

  // The quote carries its own fiat currency — formatting against a hardcoded
  // 'GBP' would show a £ sign on EUR/USD quotes. Fall back to the selected
  // currency only when the payload code is outside the supported registry.
  const quoteCurrency: SupportedCurrencyCode =
    quote && quote.fiatCurrency in CURRENCIES
      ? (quote.fiatCurrency as SupportedCurrencyCode)
      : currencyCode;

  return (
    <>
      {/* Available 1ZE balance — flat, no card or decorative icon circle */}
      <View style={styles.balanceBlock}>
        <Text style={[styles.heroTitle, { color: colors.textPrimary }]}>
          {formatIzeAmount(availableIze, 2)}
        </Text>
        <Text style={[styles.heroSubtitle, { color: colors.textSecondary }]}>
          Available 1ZE · {formatUsd(izeToUsd(availableIze))} at par
        </Text>
      </View>

      {/* Amount input */}
      <View>
        <View style={styles.amountWrap}>
          <Text style={styles.amountSuffix}>1ZE</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={(value) => {
              haptic.selection();
              onAmountChange(sanitizeDecimalInput(value));
            }}
            onFocus={() => haptic.light()}
            keyboardType="decimal-pad"
            autoFocus
            selectionColor={colors.brand}
            placeholder="0.00"
            placeholderTextColor={colors.textMuted}
            accessibilityLabel="Amount in 1ZE"
            accessibilityHint="Enter the 1ZE amount to convert to fiat"
          />
        </View>
        <Text style={styles.availableText}>
          Available: {formatIzeAmount(availableIze, 2)} · {formatUsd(izeToUsd(availableIze))}
        </Text>
        {exceedsBalance ? (
          <Text style={styles.balanceError}>
            Entered amount exceeds available 1ZE balance.
          </Text>
        ) : null}
      </View>

      {/* Live calculation summary -- transparent at-par breakdown */}
      {izeValue > 0 && !exceedsBalance && (
        <View>
          <View style={styles.calcBlock}>
            {isFetchingQuote ? (
              <View style={styles.quoteLoadingRow}>
                <ActivityIndicator size="small" color={colors.textMuted} />
                <Text style={[styles.quoteStatusText, { color: colors.textMuted }]}>
                  Fetching live quote…
                </Text>
              </View>
            ) : quoteError ? (
              <View style={styles.quoteErrorRow}>
                <AppIcon concept="error" size="xs" color="dangerText" decorative />
                <Text style={[styles.quoteStatusText, { color: colors.dangerText }]}>
                  Couldn't fetch quote.
                </Text>
                <Pressable
                  hitSlop={HitSlop.around(IconSize.sm)}
                  onPress={onRetryQuote}
                  accessibilityRole="button"
                  accessibilityLabel="Retry quote fetch"
                >
                  <Text style={[styles.quoteStatusText, { color: colors.brand }]}>
                    Retry
                  </Text>
                </Pressable>
              </View>
            ) : quote ? (
              <>
                <ConvertSummaryRow
                  label="You convert"
                  value={`${formatIzeAmount(izeValue, 2)} · ${formatUsd(usdEquivalent)}`}
                />
                <ConvertSummaryRow
                  label="Principal"
                  value={formatFromFiat(quote.principalAmount, quoteCurrency, { displayMode: 'fiat' })}
                />
                <ConvertSummaryRow
                  label={`Platform fee (${quote.feeBps} bps)`}
                  value={`−${formatFromFiat(quote.feeAmount, quoteCurrency, { displayMode: 'fiat' })}`}
                />
                <ConvertSummaryRow
                  label="You receive"
                  value={formatFromFiat(quote.netFiatAmount, quoteCurrency, { displayMode: 'fiat' })}
                  total
                />
              </>
            ) : null}
          </View>
          <ConvertRateTimestamp
            label="Rate as of"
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
      )}
    </>
  );
}
