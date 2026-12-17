import React from 'react';
import { View, Text, Pressable } from 'react-native';
import { PriceInput } from '../ui/PriceInput';
import { useAppTheme } from '../../theme/ThemeContext';
import { useFormattedPrice } from '../../hooks/useFormattedPrice';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { convertGbpToDisplayAmount } from '../../utils/currencyAuthoringFlows';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { offerShippingNote } from '../../utils/checkoutFlow';
import { makeOfferScreenStyles as styles } from './makeOfferScreenStyles';
import { MakeOfferExplainerCard } from '../ui/MakeOfferExplainerCard';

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
  /** Who pays shipping on this listing — the shipping-delta line under the
   *  amount field states the fact only when the record carries it. */
  shippingPayer?: string | null;
  shippingMethod?: string | null;
  onMessageSeller: () => void;
  onChangeOffer: (value: string) => void;
  onQuickOffer: (percentage: number) => void;
  /** True when the listing's own seller is composing this offer (a private
   *  offer from their chat with the buyer) — the explainer then speaks from
   *  the seller's side of the table instead of describing "the seller". */
  authorIsSeller?: boolean;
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
  shippingPayer,
  shippingMethod,
  onMessageSeller,
  onChangeOffer,
  onQuickOffer,
  authorIsSeller = false,
}: MakeOfferPriceSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const { currencySymbol, formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const quickOfferPercentages = [0.8, 0.9, 0.95];
  // DEP-035/038: the shipping-delta line sits under the amount field so the
  // buyer sees the total-cost implication before the CTA — the same fact the
  // PDP dock, purchase sheet and detail offer sheet state, resolved by the
  // shared helper. Null when the listing record carries neither fact.
  const shippingNote = offerShippingNote(shippingPayer, shippingMethod);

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
    {/* The sheet explains before it asks for money: the stable explainer
        row sits above the entry, exactly where the reference sheet puts its
        explainer CardView (DEP-035). The reactive below-floor notice below
        stays — different job, same floor fact. */}
    <MakeOfferExplainerCard offerFloorGbp={offerFloorGbp} authorIsSeller={authorIsSeller} />
    <View style={styles.priceSection}>
      <Text style={[styles.sectionLabel, { color: colors.textSecondary }]}>
        {isCounterOffer ? t('offers:make.label.yourCounterOffer') : t('offers:make.label.yourOffer')}
      </Text>

      {/* The amount is the visual object — currency glyph at display weight,
          hairline underline, tabular figures. Same shared price component the
          filter entry and the buyout form use (`components/ui/PriceInput`);
          the offer grammar is text entry throughout, never a slider (DEP-036). */}
      <PriceInput
        variant="amount"
        value={offerPrice}
        onChangeText={onChangeOffer}
        placeholder="0.00"
        accessibilityLabel={t('offers:make.a11y.offerAmount')}
      />

      {/* Shipping delta — the total-cost implication under the field, before
          the CTA (DEP-035/038). Same muted fact-row grammar as the floor
          context rows below; absent when the listing states no shipping fact. */}
      {shippingNote ? (
        <View style={styles.contextRow}>
          <AppIcon name="cube-outline" size="sm" color="textSecondary" accessible={false} />
          <Text style={[styles.contextText, { color: colors.textSecondary }]}>
            {shippingNote}
          </Text>
        </View>
      ) : null}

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
            <AppIcon concept="info" size="sm" color="textSecondary" accessible={false} />
            <Text style={[styles.contextText, { color: colors.textSecondary }]}>
              {t('offers:make.floor.belowMinimum', { amount: formatFromFiat(offerFloorGbp, 'GBP') })}
            </Text>
          </View>
          <Pressable
            style={styles.messageAction}
            onPress={onMessageSeller}
            accessibilityRole="button"
            accessibilityLabel={t('offers:make.floor.a11yMessageSeller')}
            accessibilityHint={t('offers:make.a11y.opensChatSeller')}
          >
            <AppIcon concept="inbox" size="md" color="brand" accessible={false} />
            <Text style={[styles.messageActionText, { color: colors.brand }]}>
              {t('offers:make.action.messageSeller')}
            </Text>
            <AppIcon concept="forward" size="sm" color="brand" accessible={false} />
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
