import React from 'react';
import { View, Text, type LayoutChangeEvent } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme } from '../../theme/ThemeContext';
import { AnimatedPressable } from '../AnimatedPressable';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { ListingModeSelector } from './ListingModeSelector';
import type { ListingMode } from '../../constants/listingModes';
import AuctionFieldsSection from './AuctionFieldsSection';
import { SellCoOwnFieldsSection } from './SellCoOwnFieldsSection';
import { SellPickerRow, SellHairline } from './SellFieldChrome';
import { sellFormStyles as styles, useSellFormThemedStyles } from './sellFormStyles';
import { PriceInput } from '../ui/PriceInput';
import { CURRENCIES } from '../../constants/currencies';
import { calculatePlatformChargeGbp } from '../../utils/currencyAuthoringFlows';
import type { PriceVsMarket } from '../../utils/sellScreenLogic';
import type { SoldCompsResult } from '../../hooks/useSoldComps';
import { groupedNumber } from '../../utils/currency';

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
  const { t } = useAppTranslation('listing');
  // Sold-comparable captions are shared with the edit-listing and product
  // detail surfaces, so they come from the `comps` namespace rather than a
  // pricing-local copy.
  const { t: tComps } = useAppTranslation('comps');
  // Currency truth for this block: the sell-now `price` persists verbatim
  // into `priceGbp`/`originalPriceGbp`, and sold comps + the proceeds
  // estimate are GBP-denominated — so the glyphs here name GBP, not the
  // reader's display currency (which the auction/co-own children below
  // still use for their display-denominated fields).
  const gbpSymbol = CURRENCIES.GBP.symbol;
  const compsSymbol = CURRENCIES[soldComps.currency].symbol;
  return (
    <View style={styles.sectionGroup} onLayout={onSectionLayout}>
      <Text style={[styles.sectionHeading, themed.sectionHeading]}>{t('create.priceAndCondition')}</Text>

      {/* Selling format — compact disclosure row opening the format picker.
          Grouped with the deal terms it switches (audit 04: progressive
          disclosure, not three equal tabs). */}
      <ListingModeSelector mode={listingMode} onChange={onOpenFormatPicker} />
      <SellHairline />

      <SellPickerRow
        label={t('create.condition')}
        value={condition}
        placeholder={t('create.selectCondition')}
        status={condition ? 'filled' : 'required'}
        onPress={onOpenConditionPicker}
        accessibilityLabel="Select condition"
      />
      {errors.condition ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.condition}</Text> : null}
      <SellHairline />

      {listingMode === 'sell_now' ? (
        <View style={styles.fieldGroup}>
          <Text style={[styles.fieldLabel, themed.fieldLabel]}>{t('create.price')}</Text>
          {/* Shared money entry (VNT-043/044): currency glyph inside the
              field, tabular figures, declared 44pt box. `currencyCode="GBP"`
              because the value persists verbatim as `priceGbp`. */}
          <PriceInput
            variant="field"
            currencyCode="GBP"
            value={price}
            onChangeText={onChangePrice}
            placeholder="0"
            maxLength={8}
            accessibilityLabel={t('create.price')}
          />
          {errors.price ? <Text style={[styles.fieldError, themed.fieldError]}>{errors.price}</Text> : null}

          {/* Sold comparables hint -- truthful pricing guidance from real data */}
          {soldComps.hasComps && soldComps.minPrice != null && soldComps.maxPrice != null ? (
            <View style={styles.priceSuggestionBlock}>
              <View style={styles.soldCompsHint}>
                <AppIcon concept="cart" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                <Text style={[styles.soldCompsText, themed.soldCompsText]}>
                  {soldCompsWindow
                    ? tComps('soldRangeWindow', { min: `${compsSymbol}${groupedNumber(soldComps.minPrice, 0)}`, max: `${compsSymbol}${soldComps.maxPrice.toFixed(0)}`, count: soldComps.sampleSize, window: soldCompsWindow })
                    : t('create.soldCompsRange', { min: `${compsSymbol}${groupedNumber(soldComps.minPrice, 0)}`, max: `${compsSymbol}${soldComps.maxPrice.toFixed(0)}`, count: soldComps.sampleSize })}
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
                  accessibilityLabel={`Suggested price ${compsSymbol}${groupedNumber(soldComps.medianPrice, 0)}. Tap to set suggested price.`}
                >
                  <AppIcon concept="sparkle" size={IconSize.micro} color="brand" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceSuggestion]}>
                    {t('create.suggestedPrice', { amount: `${compsSymbol}${groupedNumber(soldComps.medianPrice, 0)}` })}
                  </Text>
                  {!price ? (
                    <Text style={[styles.soldCompsAction, themed.soldCompsAction]}>{t('create.tapToSet')}</Text>
                  ) : null}
                </AnimatedPressable>
              ) : null}
              {priceVsMarket === 'above' ? (
                <View style={styles.soldCompsHint}>
                  <AppIcon name="trending-up-outline" size={IconSize.micro} color="warningText" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceMarketHigh]}>
                    {t('create.pricedAboveRange')}
                  </Text>
                </View>
              ) : null}
              {priceVsMarket === 'below' ? (
                <View style={styles.soldCompsHint}>
                  <AppIcon name="trending-up-outline" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceMarketLow]}>
                    {t('create.pricedBelowRange')}
                  </Text>
                </View>
              ) : null}
              {priceVsMarket === 'in_range' ? (
                <View style={styles.soldCompsHint}>
                  <AppIcon name="checkmark-circle" size={IconSize.micro} color="successText" opticalCenter accessible={false} />
                  <Text style={[styles.soldCompsText, themed.priceMarketGood]}>
                    {t('create.pricedInRange')}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : (
            <View style={styles.soldCompsHint}>
              <AppIcon concept="info" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
              <Text style={[styles.soldCompsText, themed.priceNoCompsHint]}>
                {t('create.priceCompetitively')}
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
                <AppIcon concept="card" size={IconSize.sm} color="textSecondary" opticalCenter accessible={false} />
                <Text style={[styles.proceedsLabel, themed.fieldHelper]}>
                  {t('create.youReceive')}
                </Text>
              </View>
              <View style={styles.proceedsRight}>
                <Text style={[styles.proceedsAmount, { color: colors.successText }]}>
                  {gbpSymbol}{(numericPrice - calculatePlatformChargeGbp(numericPrice)).toFixed(2)}
                </Text>
                <Text style={[styles.proceedsFeeHint, themed.fieldHelper]}>
                  {t('create.afterFee', { amount: `${gbpSymbol}${calculatePlatformChargeGbp(numericPrice).toFixed(2)}` })}
                </Text>
              </View>
            </View>
          ) : null}
          <SellHairline />
        </View>
      ) : null}

      {listingMode === 'auction' ? (
        <AuctionFieldsSection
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
