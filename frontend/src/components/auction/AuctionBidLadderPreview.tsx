import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Control, LetterSpacing, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2, TABULAR_FIGURE_FEATURES, type TabularTextStyle } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { toIze, formatIzeAmount, type SupportedCurrencyCode, groupedNumber } from '../../utils/currency';

// Declared tabular treatment: RN TextStyle does not type fontFeatureSettings,
// so both forms travel as a TabularTextStyle spread at each money call site.
const TABULAR_MONEY: TabularTextStyle = {
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

/**
 * The auction's terms as they will apply, shown while the seller is still setting them.
 *
 * This component renders; it does not decide money. The opening price and the step the lot will enforce
 * are resolved by the caller through the shared bid-increment authority
 * (packages/domain/auctionBidIncrement.js), in GBP — the currency a lot is stored and bid in. A ladder
 * that walked its own price bands was a second answer to a question the bid route already answers, and
 * it answered in the wrong unit: a seller bidding in another currency was shown a step the auction would
 * not enforce.
 */
interface AuctionBidLadderPreviewProps {
  /** The opening price the seller set, in their display currency. */
  startingBid: number;
  /** What every new bid must clear at that opening price, in the seller's display currency. */
  enforcedStep: number;
  reservePrice?: number;
  buyNowPrice?: number;
  currencyCode: SupportedCurrencyCode | string;
}

export function AuctionBidLadderPreview({
  startingBid,
  enforcedStep,
  reservePrice,
  buyNowPrice,
  currencyCode,
}: AuctionBidLadderPreviewProps) {
  const { colors } = useAppTheme();
  const { fxRates } = useCurrencyContext();
  const { t } = useAppTranslation('commerce');
  const styles = useMemo(() => createStyles(colors), [colors]);

  // The rung the first bidder has to reach, at the step the lot actually enforces.
  const nextBid = startingBid > 0 ? startingBid + enforcedStep : 0;

  const startingIze = useMemo(() => {
    if (startingBid <= 0) return null;
    return formatIzeAmount(toIze(startingBid, currencyCode as SupportedCurrencyCode, fxRates));
  }, [startingBid, currencyCode, fxRates]);

  const reserveIze = useMemo(() => {
    if (!reservePrice || reservePrice <= 0) return null;
    return formatIzeAmount(toIze(reservePrice, currencyCode as SupportedCurrencyCode, fxRates));
  }, [reservePrice, currencyCode, fxRates]);

  const buyNowIze = useMemo(() => {
    if (!buyNowPrice || buyNowPrice <= 0) return null;
    return formatIzeAmount(toIze(buyNowPrice, currencyCode as SupportedCurrencyCode, fxRates));
  }, [buyNowPrice, currencyCode, fxRates]);

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <AppIcon name="podium-outline" size={IconSize.sm} color="brand" decorative />
          <Text style={styles.headerTitle}>{t('auction.create.ladderTitle')}</Text>
        </View>
      </View>

      <View style={styles.ladderList}>
        {/* Level 1: Starting Floor */}
        <View style={styles.rungRow}>
          <View style={styles.rungIndicatorCol}>
            <View style={[styles.rungDot, styles.rungDotStart]}>
              <AppIcon name="play" size={IconSize.micro} color="textInverse" decorative />
            </View>
            <View style={styles.rungLine} />
          </View>
          <View style={styles.rungContent}>
            <View style={styles.rungLabelRow}>
              {/* The same word the field above uses for the same figure — the ladder is that number's
                  consequence, not a separate concept. */}
              <Text style={styles.rungTitle}>{t('auction.create.floorHeading')}</Text>
            </View>
            <View style={styles.rungValuesRow}>
              <Text style={[styles.rungPrimaryValue, TABULAR_MONEY]}>
                {startingBid > 0 ? `${currencyCode} ${groupedNumber(startingBid, 2)}` : '—'}
              </Text>
              {startingIze ? <Text style={[styles.rungSecondaryValue, TABULAR_MONEY]}>{startingIze}</Text> : null}
            </View>
          </View>
        </View>

        {/* Level 2: Minimum Next Bid */}
        <View style={styles.rungRow}>
          <View style={styles.rungIndicatorCol}>
            <View style={[styles.rungDot, styles.rungDotNext]}>
              <AppIcon name="arrow-up" size={IconSize.micro} color="textSecondary" decorative />
            </View>
            <View style={styles.rungLine} />
          </View>
          <View style={styles.rungContent}>
            <View style={styles.rungLabelRow}>
              <Text style={styles.rungTitle}>{t('auction.create.ladderNextBid')}</Text>
              {/* The step itself, not a restatement of it: the field above is labelled "Minimum bid
                  increase", so the tag is the only place this rung needs to say it. */}
              <Text style={[styles.rungIncrementTag, TABULAR_MONEY]}>+{currencyCode} {groupedNumber(enforcedStep, 2)}</Text>
            </View>
            <View style={styles.rungValuesRow}>
              {/* No English-only a11y override: the computed value is read as
                  rendered, so it stays in the caller's locale. */}
              <Text style={[styles.rungPrimaryValue, TABULAR_MONEY]}>
                {nextBid > 0 ? `${currencyCode} ${groupedNumber(nextBid, 2)}` : '—'}
              </Text>
            </View>
          </View>
        </View>

        {/* Level 3: Reserve Threshold */}
        <View style={styles.rungRow}>
          <View style={styles.rungIndicatorCol}>
            <View style={[styles.rungDot, reservePrice ? styles.rungDotReserveActive : styles.rungDotReserveMuted]}>
              <AppIcon
                name="protection"
                  variant={reservePrice ? 'filled' : 'outline'}
                size={IconSize.sm}
                color={reservePrice ? colors.brand : colors.textMuted}
                decorative
              />
            </View>
            {buyNowPrice ? <View style={styles.rungLine} /> : null}
          </View>
          <View style={styles.rungContent}>
            <View style={styles.rungLabelRow}>
              <Text style={styles.rungTitle}>{t('auction.create.reserveEyebrow')}</Text>
              <Text style={[styles.rungBadge, reservePrice ? styles.rungBadgeConfidential : styles.rungBadgeNone]}>
                {reservePrice ? t('auction.create.confidentialPill') : t('auction.create.ladderNoReserve')}
              </Text>
            </View>
            <View style={styles.rungValuesRow}>
              {/* No reserve is no figure: the rung carries a dash rather than a claim about how the lot
                  settles, which the reserve field already explains. */}
              <Text style={[styles.rungPrimaryValue, TABULAR_MONEY, !reservePrice && styles.rungValueMuted]}>
                {reservePrice ? `${currencyCode} ${groupedNumber(reservePrice, 2)}` : '—'}
              </Text>
              {reserveIze ? <Text style={[styles.rungSecondaryValue, TABULAR_MONEY]}>{reserveIze}</Text> : null}
            </View>
          </View>
        </View>

        {/* Level 4: Buy Now (Instant Buyout) */}
        {buyNowPrice && buyNowPrice > 0 ? (
          <View style={styles.rungRow}>
            <View style={styles.rungIndicatorCol}>
              <View style={[styles.rungDot, styles.rungDotBuyNow]}>
                <AppIcon name="flash" size={IconSize.micro} color={colors.warning} decorative />
              </View>
            </View>
            <View style={styles.rungContent}>
              <View style={styles.rungLabelRow}>
                <Text style={styles.rungTitle}>{t('auction.create.buyNowHeading')}</Text>
              </View>
              <View style={styles.rungValuesRow}>
                <Text style={[styles.rungPrimaryValueHighlight, TABULAR_MONEY]}>
                  {currencyCode} {groupedNumber(buyNowPrice, 2)}
                </Text>
                {buyNowIze ? <Text style={[styles.rungSecondaryValue, TABULAR_MONEY]}>{buyNowIze}</Text> : null}
              </View>
            </View>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: {
      backgroundColor: colors.surfaceAlt,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.md,
      marginVertical: Space.sm,
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Space.md,
      paddingBottom: Space.xs,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    headerTitleWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
    },
    headerTitle: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
    },
    ladderList: {
      gap: 0,
    },
    rungRow: {
      flexDirection: 'row',
      minHeight: Control.row,
    },
    rungIndicatorCol: {
      width: 24,
      alignItems: 'center',
      marginRight: Space.sm,
    },
    rungDot: {
      width: 20,
      height: 20,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 2,
    },
    rungDotStart: {
      backgroundColor: colors.brand,
    },
    rungDotNext: {
      backgroundColor: colors.surface,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
    },
    // The reserve and buy-now rungs are the two states that change what a bid
    // means, so they carry the palette's semantic pairs rather than per-theme
    // blends. A reserved ladder is a brand-marked state (its dot border was
    // already colors.brand while its fill was a hand-rolled blue that ignored
    // the user's accent preset). An instant buyout is the irreversible rung,
    // which is the cautionary role: warningSubtle fill with a warning border.
    rungDotReserveActive: {
      backgroundColor: colors.brandSubtle,
      borderWidth: Stroke.standard,
      borderColor: colors.brand,
    },
    rungDotReserveMuted: {
      backgroundColor: colors.surface,
      borderWidth: Stroke.standard,
      borderColor: colors.border,
    },
    rungDotBuyNow: {
      backgroundColor: colors.warningSubtle,
      borderWidth: Stroke.standard,
      borderColor: colors.warningBorder,
    },
    rungLine: {
      width: Stroke.emphasis,
      flex: 1,
      backgroundColor: colors.border,
      marginVertical: Space.xxs,
    },
    rungContent: {
      flex: 1,
      paddingBottom: Space.sm,
    },
    rungLabelRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: Space.xxs,
    },
    rungTitle: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.semibold,
      color: colors.textPrimary,
    },
    rungBadge: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.bold,
      paddingHorizontal: Space.xsSm,
      paddingVertical: Space.xxs,
      borderRadius: Radius.sm,
      backgroundColor: colors.surface,
      color: colors.textMuted,
      overflow: 'hidden',
    },
    rungBadgeConfidential: {
      backgroundColor: colors.brandSubtle,
      color: colors.brand,
    },
    rungBadgeNone: {
      backgroundColor: colors.surface,
      color: colors.textMuted,
    },
    rungIncrementTag: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.bold,
      color: colors.textSecondary,
    },
    rungValuesRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      gap: Space.xsSm,
    },
    rungPrimaryValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    rungPrimaryValueHighlight: {
      fontSize: TypographyV2.body.size,
      fontFamily: Typography.family.bold,
      // Same role as the buy-now badge: a figure that is not an ordinary bid.
      // warningText is the AA-safe foreground for it in both themes; the
      // previous amber (#f59e0b) measured about 2.1:1 on the light surface.
      color: colors.warningText,
      fontVariant: ['tabular-nums'],
    },
    rungValueMuted: {
      color: colors.textMuted,
      fontFamily: Typography.family.medium,
      fontSize: TypographyV2.meta.size,
    },
    rungSecondaryValue: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
      fontVariant: ['tabular-nums'],
    },
  });
}
