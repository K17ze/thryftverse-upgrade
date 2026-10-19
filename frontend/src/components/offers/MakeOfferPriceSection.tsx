import React from 'react';
import { View, Text, TextInput, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { convertGbpToDisplayAmount } from '../../utils/currencyAuthoringFlows';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';

export interface MakeOfferPriceSectionProps {
  isCounterOffer: boolean;
  previousOffer: number | undefined;
  price: number;
  offerPrice: string;
  numericOfferGbp: number;
  discountPct: number | null;
  /** Seller-declared offer floor in GBP — null when the listing has none. */
  offerFloorGbp: number | null;
  /** Entered amount sits under the floor — show the honest floor + the
   *  message-seller reroute instead of a doomed submit. */
  isOfferBelowFloor: boolean;
  onMessageSeller: () => void;
  onChangeOffer: (value: string) => void;
  onQuickOffer: (percentage: number) => void;
}

/** Price entry section for MakeOfferScreen: the large centered amount
 *  input with a hairline underline, live discount readout, quick-offer
 *  chips (80/90/95% of asking) and the counter-offer compare strip. */
export function MakeOfferPriceSection({
  isCounterOffer,
  previousOffer,
  price,
  offerPrice,
  numericOfferGbp,
  discountPct,
  offerFloorGbp,
  isOfferBelowFloor,
  onMessageSeller,
  onChangeOffer,
  onQuickOffer,
}: MakeOfferPriceSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { currencySymbol, formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const quickOfferPercentages = [0.8, 0.9, 0.95];

  return (
    /* ── Price input ──
       Large, centered price field. The currency symbol and amount
       are the dominant visual element. No heavy border — the input
       sits on the flat canvas with a subtle bottom hairline.
       Per Design.md form-field: input background, 52px height,
       Radius.xl. But for a price entry field, we want it to feel
       like a number, not a form field — so we use a larger,
       centered layout with a hairline underline. */
    <View>
    <View style={styles.priceSection}>
      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        {isCounterOffer ? t('offers:make.label.yourCounterOffer') : t('offers:make.label.yourOffer')}
      </Text>

      <View style={[styles.priceInputContainer, { borderBottomColor: colors.border }]}>
        <Text style={[styles.currencySymbol, { color: colors.brand }]}>
          {currencySymbol}
        </Text>
        <TextInput
          style={[styles.priceInput, { color: colors.textPrimary }]}
          value={offerPrice}
          onChangeText={onChangeOffer}
          keyboardType="decimal-pad"
          selectionColor={colors.brand}
          placeholderTextColor={colors.textMuted}
          placeholder="0.00"
          accessibilityLabel={t('offers:make.a11y.offerAmount')}
        />
      </View>

      {/* Discount indicator — dynamic, shows how much below asking */}
      {discountPct != null && (
        <View style={styles.discountRow}>
          <Text style={[styles.discountText, { color: colors.warningText }]}>
            {t('offers:make.discount.belowAsking', { percent: discountPct })}
          </Text>
        </View>
      )}

      {/* Quick offer chips — 80%, 90%, 95% of asking price */}
      <View style={styles.quickOfferRow}>
        {quickOfferPercentages.map((pct) => {
          const gbpAmount = price * pct;
          const displayAmount = convertGbpToDisplayAmount(gbpAmount, currencyCode, fxRates);
          const label = `${Math.round(pct * 100)}%`;
          const sublabel = Number.isFinite(displayAmount)
            ? `${currencySymbol}${displayAmount.toFixed(0)}`
            : '';
          return (
            <Pressable
              key={pct}
              style={[styles.quickOfferChip, { backgroundColor: colors.surfaceAlt, borderColor: colors.borderSubtle }]}
              onPress={() => onQuickOffer(pct)}
              hitSlop={4}
              accessibilityRole="button"
              accessibilityLabel={t('offers:make.a11y.quickOffer', { percent: Math.round(pct * 100), amount: `${currencySymbol}${displayAmount.toFixed(0)}` })}
            >
              <Text style={[styles.quickOfferChipLabel, { color: colors.textPrimary }]}>
                {label}
              </Text>
              {sublabel ? (
                <Text style={[styles.quickOfferChipSub, { color: colors.textSecondary }]}>
                  {sublabel}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>

      {/* Seller's offer floor — shown only when the entered amount sits
          below it. Quiet guidance + the Depop-parity reroute to
          messaging; the footer swaps its CTA to match, so a below-floor
          amount can never produce a doomed submit. */}
      {isOfferBelowFloor && offerFloorGbp != null && (
        <View>
          <View style={styles.contextRow}>
            <AppIcon name="information-circle-outline" size="sm" color="textSecondary" accessible={false} />
            <Text style={[styles.contextText, { color: colors.textSecondary }]}>
              {t('offers:make.floor.belowMinimum', { amount: formatFromFiat(offerFloorGbp, 'GBP') })}
            </Text>
          </View>
          <Pressable
            style={styles.messageAction}
            onPress={onMessageSeller}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={t('offers:make.floor.a11yMessageSeller')}
            accessibilityHint={t('offers:make.a11y.opensChatSeller')}
          >
            <AppIcon name="chatbubble-ellipses-outline" size="md" color="brand" accessible={false} />
            <Text style={[styles.messageActionText, { color: colors.brand }]}>
              {t('offers:make.action.messageSeller')}
            </Text>
            <AppIcon name="chevron-forward" size="sm" color="brand" accessible={false} />
          </Pressable>
        </View>
      )}

      {/* Counter-offer context — previous vs new side by side */}
      {isCounterOffer && previousOffer != null && (
        <View style={[styles.counterCompareBox, { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.counterCompareCol}>
            <Text style={[styles.counterCompareLabel, { color: colors.textMuted }]}>
              {t('offers:make.counter.previousOffer')}
            </Text>
            <Text style={[styles.counterCompareValue, { color: colors.textSecondary }]}>
              {formatFromFiat(previousOffer, 'GBP')}
            </Text>
          </View>
          <AppIcon name="arrow-forward" size="sm" color="textMuted" accessible={false} />
          <View style={styles.counterCompareCol}>
            <Text style={[styles.counterCompareLabel, { color: colors.brand }]}>
              {t('offers:make.counter.yourCounter')}
            </Text>
            <Text style={[styles.counterCompareValue, { color: colors.brand }]}>
              {numericOfferGbp > 0 ? formatFromFiat(numericOfferGbp, 'GBP') : '—'}
            </Text>
          </View>
        </View>
      )}

    </View>
    </View>
  );
}
