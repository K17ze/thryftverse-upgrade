import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { AspectRatio, LetterSpacing, Radius, Space, ThumbSize } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { AnimatedPressable } from '../AnimatedPressable';
import { formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { MARKET_MODE_KEYS } from './marketSessionState';
import type { CoOwnMarketMode } from '../../data/coOwnModels';
import type { CoOwnAssetStatus } from './CoOwnFeaturedAsset';
import { ASSET_MARKET_STATUS_KEYS } from './marketSessionState';

export type CoOwnAssetTileVariant = 'discovery' | 'market';

/** Phase 2: market-variant data for the sortable market row. */
export interface CoOwnMarketTileData {
  /** Ticker symbol (e.g. "MYA-01"). */
  ticker?: string;
  /** Last price label. */
  lastPriceLabel?: string;
  /** Last trade age label (e.g. "3h ago"). */
  lastAgeLabel?: string;
  /** 24h change percentage. */
  change24hPct?: number;
  /** 24h change timestamp. */
  change24hTimestamp?: string;
  /** Spread label. */
  spreadLabel?: string;
  /** Depth ±2% label. */
  depthLabel?: string;
  /** Market mode for status pill. */
  marketMode?: CoOwnMarketMode;
}

export interface CoOwnAssetTileProps {
  imageUri?: string | null;
  title: string;
  unitPriceLabel: string;
  availableUnits: number;
  totalUnits: number;
  status: CoOwnAssetStatus;
  onPress?: () => void;
  index?: number;
  /** Phase 2: variant — 'discovery' (default, art-directed tile) or 'market' (sortable row). */
  variant?: CoOwnAssetTileVariant;
  /** Phase 2: market-variant data. Only used when variant='market'. */
  marketData?: CoOwnMarketTileData;
}

export function CoOwnAssetTile({
  imageUri,
  title,
  unitPriceLabel,
  availableUnits,
  totalUnits,
  status,
  onPress,
  index = 0,
  variant = 'discovery',
  marketData,
}: CoOwnAssetTileProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const allocatedPct = totalUnits > 0 ? Math.round(((totalUnits - availableUnits) / totalUnits) * 100) : 0;

  const statusLabel = t(ASSET_MARKET_STATUS_KEYS[status]);
  const statusColor = status === 'open' ? colors.successText : status === 'paused' ? colors.textSecondary : colors.textMuted;

  // Market variant — sortable market row
  if (variant === 'market') {
    return (
        <AnimatedPressable
          onPress={onPress}
          activeOpacity={0.92}
          accessibilityRole="button"
          accessibilityLabel={`${marketData?.ticker ?? title}, last ${marketData?.lastPriceLabel ?? unitPriceLabel}${marketData?.lastAgeLabel ? `, ${marketData.lastAgeLabel}` : ''}${marketData?.change24hPct != null ? `, ${marketData.change24hPct >= 0 ? 'up' : 'down'} ${formatRatePercent(percentNumberToRatio(Math.abs(marketData.change24hPct)), 1)}` : ''}${marketData?.spreadLabel ? `, spread ${marketData.spreadLabel}` : ''}`}
        >
          <View style={[styles.marketRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            {/* Thumbnail */}
            <View style={styles.marketImageWrap}>
              {imageUri ? (
                <CachedImage uri={imageUri} style={styles.marketImage} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
              ) : (
                <View style={[styles.marketImage, styles.imageFallback, { backgroundColor: colors.surfaceAlt }]}>
                  <AppIcon concept="image" size="sm" color="textMuted" decorative />
                </View>
              )}
            </View>

            {/* Identity + ticker */}
            <View style={styles.marketIdentity}>
              {marketData?.ticker && (
                <Text style={[styles.marketTicker, { color: colors.textMuted }]} numberOfLines={1}>
                  {marketData.ticker}
                </Text>
              )}
              <Text style={[styles.marketTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                {title}
              </Text>
              {/* Status pill */}
              <View style={styles.marketStatusRow}>
                <View style={[styles.marketStatusDot, { backgroundColor: statusColor }]} />
                <Text style={[styles.marketStatusText, { color: colors.textSecondary }]} numberOfLines={1}>
                  {marketData?.marketMode
                    ? t(MARKET_MODE_KEYS[marketData.marketMode])
                    : statusLabel}
                </Text>
              </View>
            </View>

            {/* Price + change */}
            <View style={styles.marketPriceCol}>
              <Text style={[styles.marketPrice, { color: colors.textPrimary }]} numberOfLines={1}>
                {marketData?.lastPriceLabel ?? unitPriceLabel}
              </Text>
              {marketData?.lastAgeLabel && (
                <Text style={[styles.marketAge, { color: colors.textMuted }]} numberOfLines={1}>
                  {marketData.lastAgeLabel}
                </Text>
              )}
              {marketData?.change24hPct != null && (
                <Text
                  style={[
                    styles.marketChange,
                    { color: marketData.change24hPct >= 0 ? colors.coownUp : colors.coownDown },
                  ]}
                  numberOfLines={1}
                >
                  {marketData.change24hPct >= 0 ? '▲ ' : '▼ '}{formatRatePercent(percentNumberToRatio(marketData.change24hPct), 1, { signed: true })}
                </Text>
              )}
            </View>

            {/* Spread + depth */}
            <View style={styles.marketSpreadCol}>
              {marketData?.spreadLabel && (
                <>
                  <Text style={[styles.marketSpreadLabel, { color: colors.textMuted }]} numberOfLines={1}>
                    Spread
                  </Text>
                  <Text style={[styles.marketSpreadValue, { color: colors.textSecondary }]} numberOfLines={1}>
                    {marketData.spreadLabel}
                  </Text>
                </>
              )}
              {marketData?.depthLabel && (
                <Text style={[styles.marketDepth, { color: colors.textMuted }]} numberOfLines={1}>
                  ±2%: {marketData.depthLabel}
                </Text>
              )}
            </View>
          </View>
        </AnimatedPressable>
    );
  }

  // Discovery variant — art-directed tile (original)
  return (
    <AnimatedPressable
      onPress={onPress}
      activeOpacity={0.92}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${unitPriceLabel} per unit, ${availableUnits} of ${totalUnits} units available, ${statusLabel}`}
    >
        <View style={styles.imageWrap}>
          {imageUri ? (
            <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
          ) : (
            <View style={[styles.image, styles.imageFallback, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon concept="image" size="xl" color="textMuted" decorative />
              <Text style={[styles.imageFallbackText, { color: colors.textMuted }]}>No photo yet</Text>
            </View>
          )}
          <View style={[styles.statusPill, { backgroundColor: colors.surface }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: colors.textPrimary }]} numberOfLines={1}>{statusLabel}</Text>
          </View>
        </View>

        <View style={styles.content}>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>{title}</Text>
          <View style={styles.priceRow}>
            <Text style={[styles.unitPrice, { color: colors.textPrimary }]} numberOfLines={1}>{unitPriceLabel}</Text>
            <Text style={[styles.perUnit, { color: colors.textSecondary }]}>/unit</Text>
          </View>
          <View style={[styles.allocationBarBg, { backgroundColor: colors.surfaceAlt }]}>
            <View style={[styles.allocationBarFill, { width: `${Math.min(allocatedPct, 100)}%`, backgroundColor: colors.brand }]} />
          </View>
          <Text style={[styles.allocationText, { color: colors.textMuted }]} numberOfLines={1}>
            {availableUnits} left
          </Text>
        </View>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  imageWrap: {
    width: '100%',
    position: 'relative',
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    aspectRatio: AspectRatio.marketplace,
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  imageFallbackText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  statusPill: {
    position: 'absolute',
    top: Space.xs,
    left: Space.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.sm,
  },
  statusText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  content: {
    paddingTop: Space.sm,
    gap: Space.xs,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
    minWidth: 0,
  },
  unitPrice: {
    fontSize: TypographyV2.priceList.size,
    fontFamily: TypographyV2.priceList.fontFamily,
    flexShrink: 1,
    minWidth: 0,
    fontVariant: ['tabular-nums'],
  },
  perUnit: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    flexShrink: 0,
  },
  allocationBarBg: {
    height: 3,
    borderRadius: Radius.full,
    overflow: 'hidden',
    marginTop: Space.xs,
  },
  allocationBarFill: {
    height: 3,
    borderRadius: Radius.full,
  },
  allocationText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // ── Phase 2: market variant styles ──
  marketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
  },
  marketImageWrap: {
    borderRadius: Radius.sm,
    overflow: 'hidden',
  },
  marketImage: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.sm,
  },
  marketIdentity: {
    flex: 1,
    gap: Space.xxs,
    minWidth: 0,
  },
  marketTicker: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
  },
  marketTitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  marketStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.xxs,
  },
  marketStatusDot: {
    width: 5,
    height: 5,
    borderRadius: Radius.full,
  },
  marketStatusText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  marketPriceCol: {
    alignItems: 'flex-end',
    gap: Space.xxs,
    minWidth: 70,
  },
  marketPrice: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  marketAge: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  marketChange: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  marketSpreadCol: {
    alignItems: 'flex-end',
    gap: Space.xxs,
    minWidth: 60,
  },
  marketSpreadLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
  },
  marketSpreadValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  marketDepth: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
