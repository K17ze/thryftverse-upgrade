import React from 'react';
import { Text, View, StyleSheet } from 'react-native';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { TypographyV2 } from '../../theme/typography.v2';
import { AppButton } from '../ui/AppButton';

interface OfferAttemptRecoveryProps {
  amountGbp: number;
  expiryHours: number;
  busy: boolean;
  mayRetry: boolean;
  retryAllowed?: boolean;
  checkFailed: boolean;
  offline: boolean;
  onCheck: () => void;
  onRetry: () => void;
}

export function OfferAttemptRecovery({
  amountGbp, expiryHours, busy, mayRetry, retryAllowed = true, checkFailed, offline, onCheck, onRetry,
}: OfferAttemptRecoveryProps) {
  const { t } = useAppTranslation('offers');
  const { colors } = useAppTheme();
  const { formatFromFiat } = useFormattedPrice();
  const amount = formatFromFiat(amountGbp, 'GBP');
  let description = t('make.recovery.pending', { defaultValue: 'Check whether your offer was sent before sending another.' });
  if (offline) description = t('make.recovery.offline', { defaultValue: 'Reconnect to check this offer.' });
  else if (busy) description = t('make.recovery.checking', { defaultValue: 'Waiting for the server to confirm this offer.' });
  else if (mayRetry) description = retryAllowed
    ? t('make.recovery.missing', { defaultValue: 'The offer is not visible yet. You can retry the same offer safely.' })
    : t('make.recovery.listingClosed', { defaultValue: 'This listing is not accepting offers now.' });
  else if (checkFailed) description = t('make.recovery.checkFailed', { defaultValue: 'The result is still unconfirmed. Check again in a moment.' });
  return (
    <View style={styles.content}>
      <View>
        <Text style={[styles.amount, { color: colors.textPrimary }]}>{amount}</Text>
        <Text style={[styles.body, { color: colors.textSecondary }]}>
          {t('make.recovery.expiry', { defaultValue: '{{hours}}-hour offer', hours: expiryHours })}
        </Text>
      </View>
      <Text style={[styles.body, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">{description}</Text>
      {mayRetry && retryAllowed && (
        <AppButton title={t('make.recovery.retrySame', { defaultValue: 'Retry same offer' })}
          size="lg" onPress={onRetry} disabled={busy || offline} />
      )}
      <AppButton title={t('make.recovery.check', { defaultValue: 'Check offer' })}
        size="lg" variant={mayRetry && retryAllowed ? 'secondary' : 'primary'} onPress={onCheck}
        loading={busy} disabled={busy || offline} />
    </View>
  );
}

const styles = StyleSheet.create({
  content: { gap: Space.md },
  amount: { fontSize: TypographyV2.priceHero.size, lineHeight: TypographyV2.priceHero.lineHeight, fontFamily: TypographyV2.priceHero.fontFamily },
  body: { fontSize: TypographyV2.body.size, lineHeight: TypographyV2.body.lineHeight, fontFamily: TypographyV2.body.fontFamily },
});
