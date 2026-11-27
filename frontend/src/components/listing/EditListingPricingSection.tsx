import React from 'react';
import { View, Text, TextInput, type LayoutChangeEvent } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { CURRENCIES } from '../../constants/currencies';
import { AppIcon } from '../common/AppIcon';
import { AppSwitch } from '../primitives';
import { PriceInput } from '../ui/PriceInput';
import type { SoldCompsResult } from '../../hooks/useSoldComps';
import type { PriceVsMarket } from './editListingViewModels';
import { t, getI18nLocale } from '../../i18n';
import { namespaceT } from '../../i18n/i18n';
import { formatDateRange } from '../../utils/dateFormat';
import { EditListingHairline, EditListingFieldLabel } from './EditListingFieldChrome';
import { editListingStyles as styles, useEditListingThemedStyles } from './editListingStyles';
import { groupedNumber } from '../../utils/currency';

const listingT = namespaceT('listing');

interface EditListingPricingSectionProps {
  price: string;
  onChangePrice: (v: string) => void;
  originalPrice: string;
  onChangeOriginalPrice: (v: string) => void;
  /** Seller-declared minimum offer as % of list price (0–100). '' = none. */
  minOfferPct: string;
  onChangeMinOfferPct: (v: string) => void;
  /** Seller offer opt-out (migration 378) — off closes Make offer
   *  server-side and dims the floor input (dead state otherwise). */
  acceptsOffers: boolean;
  onChangeAcceptsOffers: (v: boolean) => void;
  hasValidPrice: boolean;
  hasDiscount: boolean;
  discountPercent: number;
  soldComps: SoldCompsResult;
  priceVsMarket: PriceVsMarket;
  isEditingRestricted: boolean;
  /** Layout tracker for the 'price' deep-link scroll target. */
  onSectionLayout: (e: LayoutChangeEvent) => void;
}

/**
 * The PRICING section of the edit-listing form: price input with currency
 * symbol, discount-off-original preview, sold-comparables pricing guidance
 * (range / suggested / vs-market signals) and the original-price input.
 * Extracted verbatim from EditListingScreen.
 */
export function EditListingPricingSection({
  price,
  onChangePrice,
  originalPrice,
  onChangeOriginalPrice,
  minOfferPct,
  onChangeMinOfferPct,
  acceptsOffers,
  onChangeAcceptsOffers,
  hasValidPrice,
  hasDiscount,
  discountPercent,
  soldComps,
  priceVsMarket,
  isEditingRestricted,
  onSectionLayout,
}: EditListingPricingSectionProps) {
  const { colors } = useAppTheme();
  const themed = useEditListingThemedStyles();
  // Every money value in this section is GBP-denominated: `price`/
  // `originalPrice` persist verbatim into `priceGbp`/`originalPriceGbp`,
  // comps arrive in their declared currency, and the offer-floor hint is
  // a fraction of the GBP list price. The glyphs name those currencies —
  // not the reader's display currency, which these raw numbers are not.
  const gbpSymbol = CURRENCIES.GBP.symbol;
  const compsSymbol = CURRENCIES[soldComps.currency].symbol;
  // Freshness window for the sold-comparables hint — '' when the comps
  // carry no usable date range (client-derived fallback, missing fields).
  const soldCompsWindow = formatDateRange(soldComps.dateFrom, soldComps.dateTo, getI18nLocale());

  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{listingT('edit.pricing')}</Text>

      <View style={styles.fieldGroup}>
        <EditListingFieldLabel
          label={listingT('create.price')}
          status={hasValidPrice ? 'filled' : 'required'}
        />
        {/* GBP-denominated entry — the value PATCHes `priceGbp` verbatim.
            The restricted-edit dim is applied on the wrapper because
            PriceInput's own chrome doesn't carry a disabled treatment. */}
        <View style={isEditingRestricted ? styles.priceInputDisabledWrap : undefined}>
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={price}
            onChangeText={onChangePrice}
            placeholder="0.00"
            editable={!isEditingRestricted}
            accessibilityLabel={listingT('create.price')}
          />
        </View>
        {hasDiscount && (
          <Text style={[styles.discountPreview, themed.discountPreview]}>{t('listing.create.discountOffOriginal', { percent: discountPercent })}</Text>
        )}
        {soldComps.hasComps && soldComps.minPrice != null && soldComps.maxPrice != null ? (
          <View style={styles.priceSuggestionBlock}>
            <View style={styles.soldCompsHint}>
              <AppIcon name="cash-outline" size="micro" color="textMuted" opticalCenter accessible={false} />
              <Text style={[styles.soldCompsText, themed.soldCompsText]}>
                {soldCompsWindow
                  ? t('comps.soldRangeWindow', { min: `${compsSymbol}${groupedNumber(soldComps.minPrice, 0)}`, max: `${compsSymbol}${soldComps.maxPrice.toFixed(0)}`, count: soldComps.sampleSize, window: soldCompsWindow })
                  : t('listing.create.soldCompsRange', { min: `${compsSymbol}${groupedNumber(soldComps.minPrice, 0)}`, max: `${compsSymbol}${soldComps.maxPrice.toFixed(0)}`, count: soldComps.sampleSize })}
              </Text>
            </View>
            {soldComps.medianPrice != null && (
              <View style={styles.soldCompsHint}>
                <AppIcon name="bulb-outline" size="micro" color="brand" opticalCenter accessible={false} />
                <Text style={[styles.soldCompsText, themed.priceSuggestion]}>
                  {t('listing.create.suggestedPrice', { amount: `${compsSymbol}${groupedNumber(soldComps.medianPrice, 0)}` })}
                </Text>
              </View>
            )}
            {priceVsMarket === 'above' && (
              <View style={styles.soldCompsHint}>
                <AppIcon name="trending-up-outline" size="micro" color="warningText" opticalCenter accessible={false} />
                <Text style={[styles.soldCompsText, themed.priceMarketHigh]}>
                  {t('listing.create.pricedAboveRange')}
                </Text>
              </View>
            )}
            {priceVsMarket === 'below' && (
              <View style={styles.soldCompsHint}>
                <AppIcon name="trending-down-outline" size="micro" color="textMuted" opticalCenter accessible={false} />
                <Text style={[styles.soldCompsText, themed.priceMarketLow]}>
                  {t('listing.create.pricedBelowRange')}
                </Text>
              </View>
            )}
            {priceVsMarket === 'in_range' && (
              <View style={styles.soldCompsHint}>
                <AppIcon name="checkmark-circle" size="micro" color="successText" opticalCenter accessible={false} />
                <Text style={[styles.soldCompsText, themed.priceMarketGood]}>
                  {t('listing.create.pricedInRange')}
                </Text>
              </View>
            )}
          </View>
        ) : (
          <View style={styles.soldCompsHint}>
            <AppIcon name="information-circle-outline" size="micro" color="textMuted" opticalCenter accessible={false} />
            <Text style={[styles.soldCompsText, themed.priceNoCompsHint]}>
              {t('listing.create.priceCompetitively')}
            </Text>
          </View>
        )}
        <EditListingHairline />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.originalPrice')}</Text>
        <View style={isEditingRestricted ? styles.priceInputDisabledWrap : undefined}>
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={originalPrice}
            onChangeText={onChangeOriginalPrice}
            placeholder="0.00"
            editable={!isEditingRestricted}
            accessibilityLabel={t('listing.create.originalPrice')}
          />
        </View>
      </View>

      {/* Accept offers — seller opt-out for the Make-offer path. Off
          hides the PDP CTA and rejects offer creation server-side; the
          floor below is dead state while offers are closed, so the row
          dims with the toggle. */}
      <View style={styles.fieldGroup}>
        <AppSwitch
          value={acceptsOffers}
          onValueChange={onChangeAcceptsOffers}
          disabled={isEditingRestricted}
          label={t('listing.create.acceptsOffersLabel')}
          testID="edit-accepts-offers"
        />
        <Text style={[styles.soldCompsText, themed.soldCompsText]}>
          {acceptsOffers
            ? t('listing.create.acceptsOffersHelperOn')
            : t('listing.create.acceptsOffersHelperOff')}
        </Text>
      </View>

      {/* Minimum offer floor — % of list price below which offers are
          rejected server-side (OFFER_BELOW_FLOOR). Empty = no floor. */}
      <View style={[styles.fieldGroup, !acceptsOffers && styles.fieldMuted]}>
        <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.minOfferLabel')}</Text>
        <View style={styles.priceRow}>
          <TextInput
            style={[styles.fieldInput, themed.fieldInput, styles.priceInput, (isEditingRestricted || !acceptsOffers) && styles.fieldInputDisabled]}
            value={minOfferPct}
            onChangeText={onChangeMinOfferPct}
            placeholder={t('listing.create.minOfferPlaceholder')}
            placeholderTextColor={colors.textMuted}
            keyboardType="number-pad"
            maxLength={3}
            editable={!isEditingRestricted && acceptsOffers}
            accessibilityLabel={t('listing.create.minOfferLabel')}
          />
          <Text style={[styles.currencySymbol, themed.currencySymbol]}>%</Text>
        </View>
        {(() => {
          const trimmed = minOfferPct.trim();
          const numericPrice = Number(price);
          const pct = Number(trimmed);
          if (trimmed !== '' && Number.isFinite(numericPrice) && numericPrice > 0 && Number.isInteger(pct) && pct >= 0 && pct <= 100) {
            return (
              <Text style={[styles.soldCompsText, themed.soldCompsText]}>
                {t('listing.create.minOfferFloorHint', { amount: `${gbpSymbol}${groupedNumber((numericPrice * pct) / 100, 2)}` })}
              </Text>
            );
          }
          if (trimmed === '') {
            return <Text style={[styles.soldCompsText, themed.soldCompsText]}>{t('listing.create.minOfferHelper')}</Text>;
          }
          return null;
        })()}
      </View>
    </View>
  );
}
