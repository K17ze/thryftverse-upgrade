import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, Stroke } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { formatFullCount } from '../../utils/numberFormat';
import { formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { IconSize } from '../../theme/iconTokens';

export type CoOwnReceiptStatus = 'pending' | 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | 'expired';

export interface CoOwnTradeReceiptProps {
  imageUri?: string | null;
  title: string;
  orderId?: string | number;
  side: 'buy' | 'sell';
  orderType: 'market' | 'limit' | 'protected_instant' | 'protected_market';
  units: number;
  filledUnits?: number;
  remainingUnits?: number;
  unitPriceLabel: string;
  limitPriceLabel?: string;
  /** Protection price (max/min) for protected_market orders. */
  protectionPriceLabel?: string;
  /** Duration label (GFD / GTC90) with human-readable expiry. */
  durationLabel?: string;
  grossLabel: string;
  feeLabel: string;
  totalLabel: string;
  totalCaption: string;
  settlementLabel: string;
  status: CoOwnReceiptStatus;
  timestamp?: string;
  // ── Phase 2.5: exchange-grade additions (all optional — fail closed) ──
  /** Prominent max-reserved amount (full obligation confirmed by the backend). */
  maxReservedLabel?: string;
  /** Estimated average fill price. */
  avgFillPriceLabel?: string;
  /** Worst price the order would execute at. */
  worstPriceLabel?: string;
  /** Post-trade position: units after + ownership % of outstanding. */
  postTradeUnits?: number;
  postTradeOwnershipPct?: number;
  postTradeOutstanding?: number;
  /** Local-fiat indication. */
  localFiatLabel?: string;
  localFiatSource?: string;
  /** Market & liquidity warning. */
  marketWarning?: string;
  /** Disclosure version. */
  rightsVersion?: string;
  /** Vehicle name for plain-language explanation. */
  vehicleName?: string;
}

const STATUS_CONFIG: Record<CoOwnReceiptStatus, { label: string; icon: IoniconsGlyphName; positive: boolean }> = {
  pending: { label: 'Pending', icon: 'time-outline', positive: false },
  open: { label: 'Open', icon: 'hourglass-outline', positive: true },
  partially_filled: { label: 'Partially filled', icon: 'trade', positive: true },
  filled: { label: 'Filled', icon: 'checkmark-circle', positive: true },
  cancelled: { label: 'Cancelled', icon: 'close-circle', positive: false },
  rejected: { label: 'Rejected', icon: 'alert-circle', positive: false },
  expired: { label: 'Expired', icon: 'time-outline', positive: false },
};

const NOT_AVAILABLE = 'Not available';

export function CoOwnTradeReceipt({
  imageUri,
  title,
  orderId,
  side,
  orderType,
  units,
  filledUnits,
  remainingUnits,
  unitPriceLabel,
  limitPriceLabel,
  protectionPriceLabel,
  durationLabel,
  grossLabel,
  feeLabel,
  totalLabel,
  totalCaption,
  settlementLabel,
  status,
  timestamp,
  maxReservedLabel,
  avgFillPriceLabel,
  worstPriceLabel,
  postTradeUnits,
  postTradeOwnershipPct,
  postTradeOutstanding,
  localFiatLabel,
  localFiatSource,
  marketWarning,
  rightsVersion,
  vehicleName,
}: CoOwnTradeReceiptProps) {
  const { colors } = useAppTheme();
  const isBuy = side === 'buy';
  const statusCfg = STATUS_CONFIG[status];
  const statusColor = statusCfg.positive ? colors.successText : colors.textSecondary;
  // Disc fill is the `*Subtle` partner of the status ink — the token
  // contract that replaced `color + 'NN'` hex-alpha; the neutral ink takes
  // `surfaceAlt`, the same fallback StatusIconChip uses for untinted discs.
  const statusDiscColor = statusCfg.positive ? colors.successSubtle : colors.surfaceAlt;

  // Composite accessibility label for screen readers
  const a11yParts: string[] = [
    `${statusCfg.label}. ${isBuy ? 'Buy' : 'Sell'} ${orderType === 'limit' ? 'limit' : 'protected instant'} order`,
    `${units} units`,
  ];
  if (filledUnits != null) a11yParts.push(`${filledUnits} estimated fill`);
  if (remainingUnits != null) a11yParts.push(`${remainingUnits} unfilled remainder`);
  if (avgFillPriceLabel) a11yParts.push(`average fill ${avgFillPriceLabel}`);
  if (worstPriceLabel) a11yParts.push(`worst price ${worstPriceLabel}`);
  if (unitPriceLabel) a11yParts.push(`unit price ${unitPriceLabel}`);
  if (protectionPriceLabel) a11yParts.push(`protection price ${protectionPriceLabel}`);
  if (durationLabel) a11yParts.push(`duration ${durationLabel}`);
  a11yParts.push(`gross ${grossLabel}`, `fee ${feeLabel}`, `${isBuy ? 'total cost' : 'net proceeds'} ${totalLabel}`);
  a11yParts.push(`settlement ${settlementLabel}`);
  if (maxReservedLabel) a11yParts.push(`max reserved ${maxReservedLabel}`);
  if (postTradeUnits != null) a11yParts.push(`after: ${postTradeUnits} units${postTradeOwnershipPct != null ? `, ${formatRatePercent(percentNumberToRatio(postTradeOwnershipPct), 2)} of outstanding` : ''}`);
  if (rightsVersion) a11yParts.push(`rights ${rightsVersion}`);

  return (
    <View style={styles.wrap} accessibilityRole="summary" accessibilityLabel={a11yParts.join('. ')}>
      {/* Status header */}
      <View style={styles.statusHeader}>
        <View style={[styles.statusIconWrap, { backgroundColor: statusDiscColor }]}>
          <AppIcon name={statusCfg.icon} size="xl" color={statusColor} decorative />
        </View>
        <Text style={[styles.statusTitle, { color: colors.textPrimary }]} numberOfLines={1}>{statusCfg.label}</Text>
        {timestamp ? (
          <Text style={[styles.timestamp, { color: colors.textMuted }]} numberOfLines={1}>{timestamp}</Text>
        ) : null}
      </View>

      {/* Product identity */}
      <View style={[styles.productCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.imageWrap}>
          {imageUri ? (
            <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
          ) : (
            <View style={[styles.image, styles.imageFallback, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon concept="image" size="md" color="textMuted" decorative />
            </View>
          )}
        </View>
        <View style={styles.productBody}>
          <Text style={[styles.productTitle, { color: colors.textPrimary }]} numberOfLines={2}>{title}</Text>
          <View style={styles.productMeta}>
            <View style={[styles.sidePill, { backgroundColor: isBuy ? colors.coownUpSubtle : colors.coownDownSubtle }]}>
              <Text style={[styles.sideText, { color: isBuy ? colors.coownUp : colors.coownDown }]} numberOfLines={1}>
                {isBuy ? 'BUY' : 'SELL'}
              </Text>
            </View>
            <Text style={[styles.orderType, { color: colors.textSecondary }]} numberOfLines={1}>
              {orderType === 'limit' ? 'Limit order' : 'Protected instant'}
            </Text>
          </View>
        </View>
      </View>

      {/* Receipt details */}
      <View style={[styles.receiptCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Side</Text>
          <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {isBuy ? 'BUY' : 'SELL'}
          </Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Order type</Text>
          <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {orderType === 'limit' ? 'Limit' : 'Protected instant'}
            {limitPriceLabel ? ` (${limitPriceLabel})` : ''}
          </Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Unit price</Text>
          <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {unitPriceLabel || NOT_AVAILABLE}
          </Text>
        </View>
        {protectionPriceLabel ? (
          <View style={[styles.receiptRow, { borderColor: colors.border }]}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>
              {isBuy ? 'Max price' : 'Min price'}
            </Text>
            <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>
              {protectionPriceLabel}
            </Text>
          </View>
        ) : null}
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Units</Text>
          <CoOwnNumericText value={units} unit="units" size="price" align="right" />
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Estimated fill</Text>
          {filledUnits != null ? (
            <CoOwnNumericText value={filledUnits} unit="units" size="price" align="right" />
          ) : (
            <Text style={[styles.receiptValue, { color: colors.textMuted }]} numberOfLines={1}>{NOT_AVAILABLE}</Text>
          )}
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Unfilled remainder</Text>
          {remainingUnits != null ? (
            <CoOwnNumericText value={remainingUnits} unit="units" size="price" align="right" />
          ) : (
            <Text style={[styles.receiptValue, { color: colors.textMuted }]} numberOfLines={1}>{NOT_AVAILABLE}</Text>
          )}
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Avg fill est.</Text>
          <Text style={[styles.receiptValue, { color: avgFillPriceLabel ? colors.textPrimary : colors.textMuted }]} numberOfLines={1}>
            {avgFillPriceLabel || NOT_AVAILABLE}
          </Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Worst price</Text>
          <Text style={[styles.receiptValue, { color: worstPriceLabel ? colors.textPrimary : colors.textMuted }]} numberOfLines={1}>
            {worstPriceLabel || NOT_AVAILABLE}
          </Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Gross</Text>
          <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>{grossLabel}</Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Fee</Text>
          <Text style={[styles.receiptValue, { color: colors.textSecondary }]} numberOfLines={1}>{feeLabel}</Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Settlement</Text>
          <Text style={[styles.receiptValue, { color: colors.textSecondary }]} numberOfLines={1}>{settlementLabel}</Text>
        </View>
        {durationLabel ? (
          <View style={[styles.receiptRow, { borderColor: colors.border }]}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Duration</Text>
            <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>{durationLabel}</Text>
          </View>
        ) : null}
        {orderId != null ? (
          <View style={[styles.receiptRow, { borderColor: colors.border }]}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Order ID</Text>
            <Text style={[styles.receiptValue, { color: colors.textMuted }]} numberOfLines={1}>#{orderId}</Text>
          </View>
        ) : null}
        <View style={styles.totalRow}>
          <View style={styles.totalLabelWrap}>
            <Text style={[styles.totalLabel, { color: colors.textPrimary }]} numberOfLines={1}>
              {isBuy ? 'Total cost' : 'Net proceeds'}
            </Text>
            <Text style={[styles.totalCaption, { color: colors.textMuted }]} numberOfLines={1}>{totalCaption}</Text>
          </View>
          <Text style={[styles.totalValue, { color: colors.textPrimary }]} numberOfLines={1}>{totalLabel}</Text>
        </View>

        {/* Max reserved — prominent (full obligation confirmed by the backend) */}
        {maxReservedLabel && (
          <View style={[styles.maxReservedRow, { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder }]}>
            <AppIcon concept="lock" variant="filled" size="xs" color="brand" decorative />
            <Text style={[styles.maxReservedLabel, { color: colors.textMuted }]} numberOfLines={1}>
              {isBuy ? 'MAX 1ZE RESERVED' : 'UNITS RESERVED'}
            </Text>
            <Text style={[styles.maxReservedValue, { color: colors.textPrimary }]} numberOfLines={1}>
              {maxReservedLabel}
            </Text>
          </View>
        )}
      </View>

      {/* Plain language — what you will own */}
      {postTradeUnits != null && (
        <View style={[styles.plainLanguageCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.plainLanguageHeader, { color: colors.textMuted }]}>Plain language</Text>
          <Text style={[styles.plainLanguageText, { color: colors.textSecondary }]}>
            You'll {isBuy ? 'own' : 'hold'} {postTradeUnits} units
            {postTradeOwnershipPct != null && ` (${formatRatePercent(percentNumberToRatio(postTradeOwnershipPct), 2)} of outstanding)`}
            {postTradeOutstanding != null && ` of ${formatFullCount(postTradeOutstanding)}`}
            {vehicleName ? `, settled in 1ZE. This is a beneficial interest in ${vehicleName}, not title to the underlying asset.` : '.'}
          </Text>
        </View>
      )}

      {/* Local-fiat indication */}
      {localFiatLabel && (
        <View style={styles.localFiatRow}>
          <AppIcon concept="payout" size={IconSize.xs} color="textMuted" decorative />
          <Text style={[styles.localFiatText, { color: colors.textSecondary }]} numberOfLines={1}>
            {localFiatLabel}
            {localFiatSource ? ` · ${localFiatSource}` : ''}
          </Text>
        </View>
      )}

      {/* Market & liquidity warning */}
      {marketWarning && (
        <View style={[styles.warningCard, { backgroundColor: colors.warningSubtle, borderColor: colors.warningBorder }]}>
          <View style={styles.warningRow}>
            <AppIcon concept="warning" size="xs" color="warningText" decorative />
            <Text style={[styles.warningTitle, { color: colors.warningText }]}>Market & liquidity</Text>
          </View>
          <Text style={[styles.warningText, { color: colors.textSecondary }]}>
            {marketWarning}
          </Text>
        </View>
      )}

      {/* Disclosure */}
      {rightsVersion && (
        <View style={styles.disclosureRow}>
          <AppIcon name="document" size={IconSize.xs} color="textMuted" decorative />
          <Text style={[styles.disclosureText, { color: colors.textMuted }]} numberOfLines={1}>
            {rightsVersion} · accepted
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Space.md,
  },
  statusHeader: {
    alignItems: 'center',
    gap: Space.xs,
    paddingVertical: Space.md,
  },
  statusIconWrap: {
    width: 56,
    height: 56,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.xs,
  },
  statusTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
  },
  timestamp: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
  },
  imageWrap: {
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  image: {
    width: 56,
    height: 56,
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  productBody: {
    flex: 1,
    minWidth: 0,
    gap: Space.xs,
  },
  productTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  productMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  sidePill: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  sideText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.label.fontFamily,
  },
  orderType: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  receiptCard: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: 0,
  },
  receiptRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.md,
  },
  receiptLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    flexShrink: 1,
    minWidth: 0,
  },
  receiptValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flexShrink: 0,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Space.md,
    gap: Space.md,
  },
  totalLabel: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flexShrink: 1,
    minWidth: 0,
  },
  totalLabelWrap: {
    flex: 1,
    minWidth: 0,
    flexShrink: 1,
  },
  totalCaption: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xxs,
  },
  totalValue: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: TypographyV2.priceHero.fontFamily,
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  // ── Phase 2.5: max reserved row ──
  maxReservedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginTop: Space.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  maxReservedLabel: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  maxReservedValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  // ── Phase 2.5: plain language card ──
  plainLanguageCard: {
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.xs,
  },
  plainLanguageHeader: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
  },
  plainLanguageText: {
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing,
  },
  // ── Phase 2.5: local-fiat row ──
  localFiatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  localFiatText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Phase 2.5: market warning card ──
  warningCard: {
    borderRadius: Radius.lg,
    borderWidth: Stroke.standard,
    padding: Space.md,
    gap: Space.xs,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  warningTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  warningText: {
    fontSize: TypographyV2.bodyCopy.size,
    lineHeight: TypographyV2.bodyCopy.lineHeight,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing,
  },
  // ── Phase 2.5: disclosure row ──
  disclosureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  disclosureText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
