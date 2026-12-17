/**
 * LiveSellerLotTerms — the per-lot money-terms block for one listing in the
 * seller broadcast surfaces: buy-now (toggle + amount) and reserve
 * (optional amount), in the setup flow's existing label-over-field grammar.
 *
 * One grammar, two surfaces: the setup phase configures terms before
 * go-live; the mid-stream queue sheet configures them when the host adds a
 * listing to a running show. Both run the same `validateLiveLotTerms`
 * validation (liveLotConfig) against the lot's own listing price — the
 * money rules live in one module, not two.
 */
import React from 'react';
import { View, Text } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { PriceInput } from '../ui/PriceInput';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useSellerStyles } from './liveSellerStyles';
import type { LiveLotMoneyConfig, LiveLotTermsCheck, LiveLotTermsErrorKey } from '../../hooks/livestream/liveLotConfig';
import type { SellerTranslate } from './liveSellerUtils';

/** Error copy for one terms field — an explicit switch keeps the keys
 *  greppable (the auction draft's grammar) instead of building key
 *  strings dynamically. */
export function lotTermsErrorLabel(key: LiveLotTermsErrorKey | undefined, t: SellerTranslate): string | null {
  switch (key) {
    case 'invalidBuyNow': return t('setup.invalidBuyNow');
    case 'buyNowBelowListing': return t('setup.buyNowBelowListing');
    case 'invalidReserve': return t('setup.invalidReserve');
    case 'reserveBelowListing': return t('setup.reserveBelowListing');
    case 'reserveAboveBuyNow': return t('setup.reserveAboveBuyNow');
    default: return null;
  }
}

export function LiveSellerLotTerms({
  terms,
  check,
  onChange,
}: {
  terms: LiveLotMoneyConfig;
  check: LiveLotTermsCheck;
  onChange: (patch: Partial<LiveLotMoneyConfig>) => void;
}) {
  const { colors } = useAppTheme();
  const styles = useSellerStyles();
  const { t } = useAppTranslation('liveSeller');
  const buyNowError = lotTermsErrorLabel(check.errors.buyNow, t);
  const reserveError = lotTermsErrorLabel(check.errors.reserve, t);

  return (
    <View style={styles.lotTermsBlock}>
      <View style={styles.lotTermsFieldRow}>
        <Text style={[styles.lotTermsFieldLabel, { color: colors.textSecondary }]}>
          {t('setup.buyNowLabel')}
        </Text>
        {terms.buyNowEnabled ? (
          <View style={styles.lotTermsAmount}>
            <PriceInput
              variant="field"
              currencyCode="GBP"
              value={terms.buyNowInput}
              onChangeText={(next) => onChange({ buyNowInput: next })}
              placeholder="0.00"
              accessibilityLabel={t('setup.buyNowA11y')}
            />
          </View>
        ) : null}
        <AnimatedPressable
          onPress={() => onChange({ buyNowEnabled: !terms.buyNowEnabled })}
          style={[styles.lotTermsSwitch, { backgroundColor: terms.buyNowEnabled ? colors.brand : colors.border }]}
          hapticFeedback="selection"
          accessibilityRole="switch"
          accessibilityLabel={t('setup.buyNowLabel')}
          accessibilityState={{ checked: terms.buyNowEnabled }}
        >
          <View style={[styles.lotTermsSwitchThumb, terms.buyNowEnabled && styles.lotTermsSwitchThumbOn]} />
        </AnimatedPressable>
      </View>
      {buyNowError ? (
        <Text style={[styles.lotTermsError, { color: colors.dangerText }]} accessibilityLiveRegion="polite">
          {buyNowError}
        </Text>
      ) : null}
      <View style={styles.lotTermsFieldRow}>
        <Text style={[styles.lotTermsFieldLabel, { color: colors.textSecondary }]}>
          {t('setup.reserveLabel')}
        </Text>
        <View style={styles.lotTermsAmount}>
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={terms.reserveInput}
            onChangeText={(next) => onChange({ reserveInput: next })}
            placeholder="0.00"
            accessibilityLabel={t('setup.reserveA11y')}
          />
        </View>
      </View>
      {reserveError ? (
        <Text style={[styles.lotTermsError, { color: colors.dangerText }]} accessibilityLiveRegion="polite">
          {reserveError}
        </Text>
      ) : null}
    </View>
  );
}