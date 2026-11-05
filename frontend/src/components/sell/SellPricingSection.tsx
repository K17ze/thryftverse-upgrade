import React from 'react';
import { View, Text, TextInput, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { t } from '../../i18n';
import { ListingModeSelector, type ListingMode } from '../listing/ListingModeSelector';
import AuctionFieldsSection from './AuctionFieldsSection';
import { SellCoOwnFieldsSection } from './SellCoOwnFieldsSection';
import { SellPickerRow, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';
import { calculatePlatformChargeGbp } from '../../utils/currencyAuthoringFlows';
import type { PriceVsMarket } from '../../utils/sellScreenLogic';
import type { SoldCompsResult } from '../../hooks/useSoldComps';

interface SellPricingSectionProps {
  listingMode: ListingMode;
  /** Opens the format BottomSheetPicker — a decision row grouped with the
   *  price fields it switches (Depop: format sits near price, not wedged
   *  between unrelated fields mid-form). */
  onOpenFormatPicker: () => void;
  condition: string;
  onOpenConditionPicker: () => void;

  /* sell_now deal terms */
  price: string;
  onChangePrice: (text: string) => void;
  currencySymbol: string;
  currencyCode: string;
  hasValidPrice: boolean;
  numericPrice: number;
  soldComps: SoldCompsResult;
  /** Pre-formatted freshness window ('' when comps carry no usable range). */
  soldCompsWindow: string;
  priceVsMarket: PriceVsMarket;

  /* auction terms */
  startingBid: string;
  onStartingBidChange: (text: string) => void;
  reservePrice: string;
  onReservePriceChange: (text: string) => void;
  auctionDurationHours: number;
  onAuctionDurationHoursChange: (hours: number) => void;
  hasValidStartingBid: boolean;
  numericStartingBid: number;

  /* co-own terms */
  shareCountInput: string;
  onShareCountChange: (text: string) => void;
  sharePriceInput: string;
  onSharePriceChange: (text: string) => void;
  offeringWindowHours: number;
  onOfferingWindowHoursChange: (hours: number) => void;

  /** Keyed error record (the form's `errors` slots) — the section reads
   *  condition/price/share* and forwards the same record to the auction
   *  fields, which expect the full Record shape. */
  errors: Record<string, string>;
  onSectionLayout?: (e: LayoutChangeEvent) => void;
}

/**
 * PRICE & CONDITION — deal terms grouped per Depop's grammar
 * (price/shipping/seller rows together). The selling-format selector opens
 * the section as a decision row immediately above the fields it switches;
 * condition, then the mode-specific economics (sell_now price + comps +
 * proceeds, auction bid/reserve/duration, co-own share math).
 */
export function SellPricingSection({
  listingMode,
  onOpenFormatPicker,
  condition,
  onOpenConditionPicker,
  price,
  onChangePrice,
  currencySymbol,
  currencyCode,
  hasValidPrice,
  numericPrice,
  soldComps,
  soldCompsWindow,
  priceVsMarket,
  startingBid,
  onStartingBidChange,
  reservePrice,
  onReservePriceChange,
  auctionDurationHours,
  onAuctionDurationHoursChange,
  hasValidStartingBid,
  numericStartingBid,
  shareCountInput,
  onShareCountChange,
  sharePriceInput,
  onSharePriceChange,
  offeringWindowHours,
  onOfferingWindowHoursChange,
  errors,
  onSectionLayout,
}: SellPricingSectionProps) {
  const { colors } = useAppTheme();
  const themed = useSellFormThemedStyles();
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('listing.create.priceAndCondition')}</Text>

      {/* Selling format — compact disclosure row opening the format picker.
          Grouped with the deal terms it switches (audit 04: progressive
          disclosure, not three equal tabs). */}
      <ListingModeSelector mode={listingMode} onChange={onOpenFormatPicker} />
      <SellHairline />

      <SellPickerRow
        label={t('listing.create.condition')}
        value={condition}
        placeholder={t('listing.create.selectCondition')}
        status={condition ? 'filled' : 'required'}
        onPress={onOpenConditionPicker}
        accessibilityLabel="Select condition"
      />
      {errors.condition ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.condition}</Text> : null}
      <SellHairline />

      {listingMode === 'sell_now' ? (
        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('listing.create.price')}</Text>
          <View style={styles.priceInputRow}>
            <Text style={[styles.currencySymbol, themed.currencySymbol]}>{currencySymbol}</Text>
            <TextInput
              style={[styles.priceInput, themed.priceInput]}
              placeholder="0"
              placeholderTextColor={colors.textMuted}
              keyboardType="decimal-pad"
              value={price}
              onChangeText={onChangePrice}
              maxLength={8}
              accessibilityLabel={t('listing.create.price')}
            />
          </View>
          {errors.price ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.price}</Text> : null}

          {/* Sold comparables hint -- truthful pricing guidance from real data */}
          {soldComps.hasComps && soldComps.minPrice != null && soldComps.maxPrice != null ? (
            <View style={styles.priceSuggestionBlock}>
              <View style={styles.soldCompsHint}>
                <AppIcon name="bag-handle-outline" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                <Text style={[styles.soldCompsText, themed.soldCompsText]}>
                  {soldCompsWindow
                    ? t('comps.soldRangeWindow', { min: `${currencySymbol}${soldComps.minPrice.toFixed(0)}`, max: `${currencySymbol}${soldComps.maxPrice.toFixed(0)}`, count: soldComps.sampleSize, window: soldCompsWindow })
                    : t('listing.create.soldCompsRange', { min: `${currencySymbol}${soldComps.minPrice.toFixed(0)}`, max: `${currencySymbol}${soldComps.maxPrice.toFixed(0)}`, count: soldComps.sampleSize })}
                </Text>
              </View>
              {soldComps.medianPrice != null ? (
                <AnimatedPressable
                  style={styles.soldCompsHint}
                  scaleValue={0.98}
                  hapticFeedback="light"
                  onPress={() => {
                    if (!price) {
                      onChangePrice(soldComps.medianPrice!.toFixed(2));
                    }
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Suggested price ${currencySymbol}${soldComps.medianPrice.toFixed(0)}. Tap to set suggested price.`}
                >
                  <AppIcon concept="sparkle" size={IconSize.micro} color="brand" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceSuggestion]}>
                    {t('listing.create.suggestedPrice', { amount: `${currencySymbol}${soldComps.medianPrice.toFixed(0)}` })}
                  </Text>
                  {!price ? (
                    <Text style={[styles.soldCompsAction, themed.soldCompsAction]}>{t('listing.create.tapToSet')}</Text>
                  ) : null}
                </AnimatedPressable>
              ) : null}
              {priceVsMarket === 'above' ? (
                <View style={styles.soldCompsHint}>
                  <AppIcon name="trending-up-outline" size={IconSize.micro} color="warningText" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceMarketHigh]}>
                    {t('listing.create.pricedAboveRange')}
                  </Text>
                </View>
              ) : null}
              {priceVsMarket === 'below' ? (
                <View style={styles.soldCompsHint}>
                  <AppIcon name="trending-up-outline" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceMarketLow]}>
                    {t('listing.create.pricedBelowRange')}
                  </Text>
                </View>
              ) : null}
              {priceVsMarket === 'in_range' ? (
                <View style={styles.soldCompsHint}>
                  <AppIcon name="checkmark-circle" size={IconSize.micro} color="successText" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceMarketGood]}>
                    {t('listing.create.pricedInRange')}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.soldCompsHint}>
              <AppIcon name="information-circle-outline" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
              <Text style={[styles.soldCompsText, themed.priceNoCompsHint]}>
                {t('listing.create.priceCompetitively')}
              </Text>
            </View>
          )}

          {/* ── Seller proceeds estimate ──
              Per audit 04 P1: "Add seller-proceeds preview beside price."
              Shows the estimated amount the seller will receive after
              platform fees. Uses the same fee structure as checkout
              (calculatePlatformChargeGbp). Only shows when price is valid. */}
          {hasValidPrice && numericPrice > 0 ? (
            <View style={styles.proceedsRow}>
              <View style={styles.proceedsLeft}>
                <AppIcon name="card-outline" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
                <Text style={[styles.proceedsLabel, themed.fieldHelper]}>
                  {t('listing.create.youReceive')}
                </Text>
              </View>
              <View style={styles.proceedsRight}>
                <Text style={[styles.proceedsAmount, { color: colors.successText }]}>
                  {currencySymbol}{(numericPrice - calculatePlatformChargeGbp(numericPrice)).toFixed(2)}
                </Text>
                <Text style={[styles.proceedsFeeHint, themed.fieldHelper]}>
                  {t('listing.create.afterFee', { amount: `${currencySymbol}${calculatePlatformChargeGbp(numericPrice).toFixed(2)}` })}
                </Text>
              </View>
            </View>
          ) : null}
          <SellHairline />
        </View>
      ) : null}

      {listingMode === 'auction' ? (
        <AuctionFieldsSection
          currencySymbol={currencySymbol}
          startingBid={startingBid}
          onStartingBidChange={onStartingBidChange}
          reservePrice={reservePrice}
          onReservePriceChange={onReservePriceChange}
          auctionDurationHours={auctionDurationHours}
          onAuctionDurationHoursChange={onAuctionDurationHoursChange}
          errors={errors}
          hasValidStartingBid={hasValidStartingBid}
          numericStartingBid={numericStartingBid}
        />
      ) : null}

      {listingMode === 'co_own' ? (
        <SellCoOwnFieldsSection
          price={price}
          onChangePrice={onChangePrice}
          currencySymbol={currencySymbol}
          currencyCode={currencyCode}
          shareCountInput={shareCountInput}
          onShareCountChange={onShareCountChange}
          sharePriceInput={sharePriceInput}
          onSharePriceChange={onSharePriceChange}
          offeringWindowHours={offeringWindowHours}
          onOfferingWindowHoursChange={onOfferingWindowHoursChange}
          errors={errors}
        />
      ) : null}
    </View>
  );
}
