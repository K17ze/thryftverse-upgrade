import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Control, LetterSpacing, Radius, Space, Stroke, Typography } from '../../theme/designTokens';
import { TypographyV2, TABULAR_FIGURE_FEATURES, type TabularTextStyle } from '../../theme/typography.v2';
import { AppIcon } from '../common/AppIcon';
import { IconSize } from '../../theme/iconTokens';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { toIze, formatIzeAmount, type SupportedCurrencyCode, groupedNumber } from '../../utils/currency';

// Declared tabular treatment: RN TextStyle does not type fontFeatureSettings,
// so both forms travel as a TabularTextStyle spread at each money call site.
const TABULAR_MONEY: TabularTextStyle = {
  fontVariant: ['tabular-nums'],
  fontFeatureSettings: TABULAR_FIGURE_FEATURES,
};

/**
 * Suggested minimum bid step for a given opening floor (display-currency
 * units). Price-band ladder matching the marketplace convention — larger
 * lots need larger steps. This is only a suggestion: the seller's chosen
 * step (or this suggestion as the submitted default) is what the auction
 * actually enforces via `min_increment_gbp`.
 */
export function suggestedBidIncrement(startingBid: number): number {
  if (startingBid <= 0) return 5;
  if (startingBid < 50) return 2;
  if (startingBid < 200) return 5;
  if (startingBid < 500) return 10;
  if (startingBid < 2000) return 25;
  return 50;
}

interface AuctionBidLadderPreviewProps {
  startingBid: number;
  /** The minimum bid step that will be enforced on the live auction
   *  (display-currency units). When omitted the suggested increment for
   *  the opening floor is shown — the caller submits that same value, so
   *  the rung can never promise a step the server will not enforce. */
  minIncrement?: number;
  reservePrice?: number;
  buyNowPrice?: number;
  currencyCode: SupportedCurrencyCode | string;
}

export function AuctionBidLadderPreview({
  startingBid,
  minIncrement,
  reservePrice,
  buyNowPrice,
  currencyCode,
}: AuctionBidLadderPreviewProps) {
  const { colors } = useAppTheme();
  const { fxRates } = useCurrencyContext();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // The step that will actually be enforced — the seller's chosen value or
  // the suggested default that is submitted alongside the auction.
  const increment =
    minIncrement != null && minIncrement > 0
      ? minIncrement
      : suggestedBidIncrement(startingBid);

  const nextBid = startingBid > 0 ? startingBid + increment : 0;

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
          <Text style={styles.headerTitle}>BID PROGRESSION LADDER</Text>
        </View>
        <Text style={styles.headerSubtitle}>Preview</Text>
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
              <Text style={styles.rungTitle}>Opening Hammer (Floor)</Text>
              <Text style={styles.rungBadge}>Step 1</Text>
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
              <Text style={styles.rungTitle}>Min Next Valid Bid</Text>
              <Text style={[styles.rungIncrementTag, TABULAR_MONEY]}>+{currencyCode} {groupedNumber(increment, 2)}</Text>
            </View>
            <View style={styles.rungValuesRow}>
              {/* No English-only a11y override: the computed value is read as
                  rendered, so it stays in the caller's locale. */}
              <Text style={[styles.rungPrimaryValue, TABULAR_MONEY]}>
                {nextBid > 0 ? `${currencyCode} ${groupedNumber(nextBid, 2)}` : '—'}
              </Text>
              <Text style={styles.rungNote}>Minimum bid step</Text>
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
              <Text style={styles.rungTitle}>Reserve Safeguard</Text>
              <Text style={[styles.rungBadge, reservePrice ? styles.rungBadgeConfidential : styles.rungBadgeNone]}>
                {reservePrice ? 'Confidential' : 'No Reserve'}
              </Text>
            </View>
            <View style={styles.rungValuesRow}>
              <Text style={[styles.rungPrimaryValue, TABULAR_MONEY, !reservePrice && styles.rungValueMuted]}>
                {reservePrice ? `${currencyCode} ${groupedNumber(reservePrice, 2)}` : 'Will sell at any bid'}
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
                <Text style={styles.rungTitle}>Instant Buyout Ceiling</Text>
                <Text style={styles.rungBadgeBuyNow}>Instant Escrow</Text>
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
    headerSubtitle: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: Typography.family.medium,
      color: colors.textMuted,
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
    rungBadgeBuyNow: {
      fontSize: TypographyV2.meta.size,
      fontFamily: Typography.family.bold,
      paddingHorizontal: Space.xsSm,
      paddingVertical: Space.xxs,
      borderRadius: Radius.sm,
      // warningText, not warning: this is meta-size bold text on a tinted fill, and
      // the fill accent does not meet AA as text (F08).
      backgroundColor: colors.warningSubtle,
      color: colors.warningText,
      overflow: 'hidden',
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
    rungNote: {
      fontSize: TypographyV2.meta.size - 1,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted,
    },
  });
}
