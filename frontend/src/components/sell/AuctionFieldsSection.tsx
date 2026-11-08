import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Control, FontFamily } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { CURRENCIES, type SupportedCurrencyCode } from '../../constants/currencies';
import { calculatePlatformChargeGbp, convertDisplayToGbpAmount } from '../../utils/currencyAuthoringFlows';
import { PriceInput } from '../price/PriceInput';
import { AppIcon } from '../../components/common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { haptics } from '../../utils/haptics';
import { t } from '../../i18n';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import FeeBreakdownSheet from './FeeBreakdownSheet';

const AUCTION_DURATIONS = [24, 48, 72, 168];

export interface AuctionFieldsSectionProps {
  startingBid: string;
  onStartingBidChange: (text: string) => void;
  reservePrice: string;
  onReservePriceChange: (text: string) => void;
  auctionDurationHours: number;
  onAuctionDurationHoursChange: (hours: number) => void;
  errors: Record<string, string>;
  hasValidStartingBid: boolean;
  numericStartingBid: number;
  /** Pre-formatted guidance band under the bid field (e.g. "Similar items
   *  sold for £8–£15") — rendered only when the caller merged real
   *  guidance. */
  guidanceHint?: string | null;
}

/**
 * Auction-specific fields rendered within the price & condition section:
 * starting bid, reserve price, and duration toggle. Includes a seller
 * proceeds estimate from the starting bid — tappable for the itemised fee
 * breakdown.
 */
function AuctionFieldsSection({
  startingBid,
  onStartingBidChange,
  reservePrice,
  onReservePriceChange,
  auctionDurationHours,
  onAuctionDurationHoursChange,
  errors,
  hasValidStartingBid,
  numericStartingBid,
  guidanceHint }: AuctionFieldsSectionProps) {
  const { colors } = useAppTheme();
  const { t: tSell } = useAppTranslation('sell');
  const { currencyCode, fxRates } = useCurrencyContext();
  const [feesVisible, setFeesVisible] = useState(false);

  // The bid inputs are display-denominated (they prefill CreateAuctionScreen,
  // which converts display→GBP at the wire). The fee math below is defined
  // on GBP (`calculatePlatformChargeGbp`), so the proceeds row and the
  // breakdown sheet must see the converted amount — feeding the raw display
  // number into the GBP formula misstated every non-GBP seller's payout.
  const startingBidGbp = Number.isFinite(numericStartingBid) && numericStartingBid > 0
    ? convertDisplayToGbpAmount(numericStartingBid, currencyCode as SupportedCurrencyCode, fxRates)
    : 0;
  const gbpSymbol = CURRENCIES.GBP.symbol;

  const showProceeds = hasValidStartingBid && startingBidGbp > 0;
  const durationA11y = (h: number) =>
    `${t('listing.create.duration')}: ${h < 72 ? `${h}h` : `${h / 24}d`}`;

  return (
    <>
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('listing.create.startingBid')}</Text>
        {/* Display-denominated entry (converted to GBP by CreateAuctionScreen
            on publish) — the field's glyph is the reader's currency. */}
        <PriceInput
          variant="field"
          value={startingBid}
          onChangeText={onStartingBidChange}
          placeholder="0"
          maxLength={8}
          returnKeyType="done"
          accessibilityLabel={t('listing.create.startingBid')}
        />
        {errors.startingBid ? <Text style={[styles.fieldError, { color: colors.dangerText }]}>{errors.startingBid}</Text> : null}

        {/* Guidance band under the bid field — same market-data hint the
            sell_now price input gets, applied to the auction floor. */}
        {guidanceHint ? (
          <View style={styles.guidanceRow}>
            <AppIcon name="bag-handle-outline" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
            <Text style={[styles.guidanceText, { color: colors.textMuted }]}>{guidanceHint}</Text>
          </View>
        ) : null}

        {/* ── Seller proceeds estimate (auction) ──
            Per audit 04 P1: "Add seller-proceeds preview beside price."
            For auctions, shows the minimum proceeds from the starting
            bid so sellers understand their floor payout. Tap opens the
            itemised fee breakdown (eBay listing_form_fee_* grammar). */}
        {showProceeds && (
          <Pressable
            style={({ pressed }) => [styles.proceedsRow, pressed && { opacity: 0.6 }]}
            onPress={() => { haptics.tap(); setFeesVisible(true); }}
            accessibilityRole="button"
            accessibilityLabel={tSell('fees.openA11y')}
          >
            <View style={styles.proceedsLeft}>
              <AppIcon name="wallet-outline" size={IconSize.sm} color="textSecondary" accessible={false} />
              <Text style={[styles.proceedsLabel, { color: colors.textMuted }]}>
                {t('listing.create.youReceiveFromBid')}
              </Text>
            </View>
            <View style={styles.proceedsRight}>
              <Text style={[styles.proceedsAmount, { color: colors.successText }]}>
                {gbpSymbol}{(startingBidGbp - calculatePlatformChargeGbp(startingBidGbp)).toFixed(2)}
              </Text>
              <Text style={[styles.proceedsFeeHint, { color: colors.textMuted }]}>
                {t('listing.create.afterFee', { amount: `${gbpSymbol}${calculatePlatformChargeGbp(startingBidGbp).toFixed(2)}` })}
              </Text>
              <AppIcon name="forward" size={IconSize.micro} color="textMuted" opticalCenter accessible={false} />
            </View>
          </Pressable>
        )}

        <View style={[styles.hairline, { backgroundColor: colors.border }]} />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('listing.create.reservePriceOptional')}</Text>
        <PriceInput
          variant="field"
          value={reservePrice}
          onChangeText={onReservePriceChange}
          placeholder="0"
          maxLength={8}
          returnKeyType="done"
          accessibilityLabel={t('listing.create.reservePriceOptional')}
        />
        <View style={[styles.hairline, { backgroundColor: colors.border }]} />
      </View>

      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: colors.textMuted }]}>{t('listing.create.duration')}</Text>
        <View style={styles.toggleRow}>
          {AUCTION_DURATIONS.map((h) => {
            const active = auctionDurationHours === h;
            return (
              <Pressable
                key={h}
                style={({ pressed }) => [styles.togglePill, { backgroundColor: colors.surface, borderColor: colors.border }, active && styles.togglePillActive, active && { backgroundColor: colors.brand, borderColor: colors.brand }, pressed && { opacity: 0.7 }]}
                onPress={() => onAuctionDurationHoursChange(h)}
                accessibilityRole="button"
                accessibilityLabel={durationA11y(h)}
              >
                <Text style={[styles.toggleText, { color: colors.textPrimary }, active && styles.toggleTextActive, active && { color: colors.textInverse }]}>
                  {h < 72 ? `${h}h` : `${h / 24}d`}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <View style={[styles.hairline, { backgroundColor: colors.border }]} />
      </View>

      <FeeBreakdownSheet
        visible={feesVisible}
        onClose={() => setFeesVisible(false)}
        subtotal={startingBidGbp}
        currencySymbol={gbpSymbol}
        basis="startingBid"
      />
    </>
  );
}

export default AuctionFieldsSection;

const styles = StyleSheet.create({
  fieldGroup: {
    paddingVertical: Space.sm },
  fieldLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    marginBottom: Space.xs },
  fieldError: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    marginTop: Space.xs },
  hairline: {
    height: StyleSheet.hairlineWidth,
    marginTop: Space.sm },
  guidanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xs,
    paddingVertical: Space.xs },
  guidanceText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.regular,
    flex: 1,
    fontVariant: ['tabular-nums'] },
  proceedsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    marginTop: Space.xs },
  proceedsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 1 },
  proceedsLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.medium,
    marginTop: 0 },
  proceedsRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs },
  proceedsAmount: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'] },
  proceedsFeeHint: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
    marginTop: 0 },
  toggleRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.xs },
  togglePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    borderRadius: RadiusRoleValue.mediaThumbnail,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: Control.hit },
  togglePillActive: {},
  toggleText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: FontFamily.medium },
  toggleTextActive: {
    fontFamily: FontFamily.bold } });
