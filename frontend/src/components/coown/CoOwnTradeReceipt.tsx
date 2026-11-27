import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import type { IoniconsGlyphName } from '../../theme/iconTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space, Stroke, ThumbSize } from '../../theme/designTokens'
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { formatFullCount } from '../../utils/numberFormat';
import { formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { IconSize } from '../../theme/iconTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export type CoOwnReceiptStatus = 'preview' | 'pending' | 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | 'expired';

export interface CoOwnTradeReceiptProps {
  imageUri?: string | null;
  title: string;
  orderId?: string | number;
  side: 'buy' | 'sell';
  orderType: 'market' | 'limit' | 'protected_instant' | 'protected_market';
  units: number;
  filledUnits?: number;
  remainingUnits?: number;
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

/** Status vocabulary keys under `money.receipt.status`. The table is a
 *  presentation config — icon, tint and copy key per state — never a copy table. */
type ReceiptStatusLabelKey =
  | 'preview' | 'pending' | 'open' | 'partiallyFilled'
  | 'filled' | 'cancelled' | 'rejected' | 'expired';

const STATUS_CONFIG: Record<CoOwnReceiptStatus, { labelKey: ReceiptStatusLabelKey; icon: IoniconsGlyphName; positive: boolean }> = {
  preview: { labelKey: 'preview', icon: 'receipt-outline', positive: false },
  pending: { labelKey: 'pending', icon: 'time-outline', positive: false },
  open: { labelKey: 'open', icon: 'hourglass-outline', positive: true },
  partially_filled: { labelKey: 'partiallyFilled', icon: 'trade', positive: true },
  filled: { labelKey: 'filled', icon: 'checkmark-circle', positive: true },
  cancelled: { labelKey: 'cancelled', icon: 'close-circle', positive: false },
  rejected: { labelKey: 'rejected', icon: 'alert-circle', positive: false },
  expired: { labelKey: 'expired', icon: 'time-outline', positive: false },
};

/** Instruction vocabulary keys under `money.receipt.orderType`.
 *  `protected_instant` is a legacy ticket alias for the backend's price-capped
 *  `protected_market` instruction, so both resolve to the same copy key. */
type OrderTypeLabelKey = 'market' | 'limit' | 'protectedMarket';

const ORDER_TYPE_KEYS: Record<CoOwnTradeReceiptProps['orderType'], OrderTypeLabelKey> = {
  market: 'market',
  limit: 'limit',
  protected_instant: 'protectedMarket',
  protected_market: 'protectedMarket',
};

export function getCoOwnReceiptOrderTypeKey(orderType: CoOwnTradeReceiptProps['orderType']): OrderTypeLabelKey {
  return ORDER_TYPE_KEYS[orderType];
}

export function CoOwnTradeReceipt({
  imageUri,
  title,
  orderId,
  side,
  orderType,
  units,
  filledUnits,
  remainingUnits,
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
  const { t } = useAppTranslation('coOwn');
  const isBuy = side === 'buy';
  const statusCfg = STATUS_CONFIG[status];
  const statusLabel = t(`money.receipt.status.${statusCfg.labelKey}`);
  const orderTypeLabel = t(`money.receipt.orderType.${getCoOwnReceiptOrderTypeKey(orderType)}`);
  const notAvailable = t('money.receipt.notAvailable');
  const statusColor = statusCfg.positive ? colors.successText : colors.textSecondary;
  // Disc fill is the `*Subtle` partner of the status ink — the token
  // contract that replaced `color + 'NN'` hex-alpha; the neutral ink takes
  // `surfaceAlt`, the same fallback StatusIconChip uses for untinted discs.
  const statusDiscColor = statusCfg.positive ? colors.successSubtle : colors.surfaceAlt;

  // Composite accessibility label for screen readers
  const a11yParts: string[] = [
    t('money.receipt.a11yHead', {
      status: statusLabel,
      side: isBuy ? t('money.receipt.sideBuy') : t('money.receipt.sideSell'),
      orderType: orderTypeLabel.toLowerCase(),
    }),
    title,
    t('money.receipt.a11yUnits', { units }),
  ];
  if (limitPriceLabel) a11yParts.push(t('money.receipt.a11yLimitPrice', { value: limitPriceLabel }));
  if (protectionPriceLabel) {
    a11yParts.push(t(isBuy ? 'money.receipt.a11yMaxPrice' : 'money.receipt.a11yMinPrice', { value: protectionPriceLabel }));
  }
  if (filledUnits != null) a11yParts.push(t('money.receipt.a11yEstimatedFill', { units: filledUnits }));
  if (remainingUnits != null) a11yParts.push(t('money.receipt.a11yUnfilled', { units: remainingUnits }));
  if (avgFillPriceLabel) a11yParts.push(t('money.receipt.a11yAverageFill', { value: avgFillPriceLabel }));
  if (worstPriceLabel) a11yParts.push(t('money.receipt.a11yWorstPrice', { value: worstPriceLabel }));
  if (durationLabel) a11yParts.push(t('money.receipt.a11yDuration', { value: durationLabel }));
  a11yParts.push(
    t('money.receipt.a11yGross', { value: grossLabel }),
    t('money.receipt.a11yFee', { value: feeLabel }),
    t(isBuy ? 'money.receipt.a11yTotalCost' : 'money.receipt.a11yNetProceeds', { value: totalLabel }),
  );
  a11yParts.push(t('money.receipt.a11ySettlement', { value: settlementLabel }));
  if (maxReservedLabel) a11yParts.push(t('money.receipt.a11yMaxReserved', { value: maxReservedLabel }));
  if (postTradeUnits != null) {
    a11yParts.push(
      t('money.receipt.a11yAfterUnits', { units: postTradeUnits })
      + (postTradeOwnershipPct != null
        ? t('money.receipt.a11yOfOutstanding', { pct: formatRatePercent(percentNumberToRatio(postTradeOwnershipPct), 2) })
        : ''),
    );
  }
  if (rightsVersion) a11yParts.push(t('money.receipt.a11yRights', { version: rightsVersion }));

  return (
    <View style={styles.wrap} accessibilityRole="summary" accessibilityLabel={a11yParts.join('. ')}>
      {/* Status header */}
      <View style={styles.statusHeader}>
        <View style={[styles.statusIconWrap, { backgroundColor: statusDiscColor }]}>
          <AppIcon name={statusCfg.icon} size="xl" color={statusColor} decorative />
        </View>
        <Text style={[styles.statusTitle, { color: colors.textPrimary }]} numberOfLines={1}>{statusLabel}</Text>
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
              {orderTypeLabel}
            </Text>
          </View>
        </View>
      </View>

      {/* Receipt details */}
      <View style={[styles.receiptCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        {limitPriceLabel || protectionPriceLabel ? (
          <View style={[styles.receiptRow, { borderColor: colors.border }]}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>
              {limitPriceLabel
                ? t('money.receipt.priceHeadingLimit')
                : isBuy ? t('money.receipt.priceHeadingMax') : t('money.receipt.priceHeadingMin')}
            </Text>
            <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>
              {limitPriceLabel ?? protectionPriceLabel}
            </Text>
          </View>
        ) : null}
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.units')}</Text>
          <CoOwnNumericText value={units} unit="units" size="price" align="right" />
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.estimatedFill')}</Text>
          {filledUnits != null ? (
            <CoOwnNumericText value={filledUnits} unit="units" size="price" align="right" />
          ) : (
            <Text style={[styles.receiptValue, { color: colors.textMuted }]} numberOfLines={1}>{notAvailable}</Text>
          )}
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.unfilledRemainder')}</Text>
          {remainingUnits != null ? (
            <CoOwnNumericText value={remainingUnits} unit="units" size="price" align="right" />
          ) : (
            <Text style={[styles.receiptValue, { color: colors.textMuted }]} numberOfLines={1}>{notAvailable}</Text>
          )}
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.averageFillEstimate')}</Text>
          <Text style={[styles.receiptValue, { color: avgFillPriceLabel ? colors.textPrimary : colors.textMuted }]} numberOfLines={1}>
            {avgFillPriceLabel || notAvailable}
          </Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.worstPrice')}</Text>
          <Text style={[styles.receiptValue, { color: worstPriceLabel ? colors.textPrimary : colors.textMuted }]} numberOfLines={1}>
            {worstPriceLabel || notAvailable}
          </Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.gross')}</Text>
          <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>{grossLabel}</Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>Fee</Text>
          <Text style={[styles.receiptValue, { color: colors.textSecondary }]} numberOfLines={1}>{feeLabel}</Text>
        </View>
        <View style={[styles.receiptRow, { borderColor: colors.border }]}>
          <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.settlement')}</Text>
          <Text style={[styles.receiptValue, { color: colors.textSecondary }]} numberOfLines={1}>{settlementLabel}</Text>
        </View>
        {durationLabel ? (
          <View style={[styles.receiptRow, { borderColor: colors.border }]}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.duration')}</Text>
            <Text style={[styles.receiptValue, { color: colors.textPrimary }]} numberOfLines={1}>{durationLabel}</Text>
          </View>
        ) : null}
        {orderId != null ? (
          <View style={[styles.receiptRow, { borderColor: colors.border }]}>
            <Text style={[styles.receiptLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.receipt.orderId')}</Text>
            <Text style={[styles.receiptValue, { color: colors.textMuted }]} numberOfLines={1}>#{orderId}</Text>
          </View>
        ) : null}
        <View style={styles.totalRow}>
          <View style={styles.totalLabelWrap}>
            <Text style={[styles.totalLabel, { color: colors.textPrimary }]} numberOfLines={1}>
              {isBuy ? t('money.receipt.totalCost') : t('money.receipt.netProceeds')}
            </Text>
            <Text style={[styles.totalCaption, { color: colors.textMuted }]} numberOfLines={1}>{totalCaption}</Text>
          </View>
          <Text style={[styles.totalValue, { color: colors.textPrimary }]}>{totalLabel}</Text>
        </View>

        {/* Max reserved — prominent (full obligation confirmed by the backend) */}
        {maxReservedLabel && (
          <View style={[styles.maxReservedRow, { backgroundColor: colors.brandSubtle, borderColor: colors.brandBorder }]}>
            <AppIcon concept="lock" variant="filled" size="xs" color="brand" decorative />
            <Text style={[styles.maxReservedLabel, { color: colors.textMuted }]} numberOfLines={1}>
              {isBuy ? t('money.receipt.maxReservedMoney') : t('money.receipt.maxReservedUnits')}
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
          <Text style={[styles.plainLanguageHeader, { color: colors.textMuted }]}>{t('money.receipt.plainLanguage')}</Text>
          <Text style={[styles.plainLanguageText, { color: colors.textSecondary }]}>
            {t(isBuy ? 'money.receipt.plainLanguageOwn' : 'money.receipt.plainLanguageHold', { units: postTradeUnits })}
            {postTradeOwnershipPct != null && t('money.receipt.plainLanguageOfOutstanding', { pct: formatRatePercent(percentNumberToRatio(postTradeOwnershipPct), 2) })}
            {postTradeOutstanding != null && t('money.receipt.plainLanguageOfTotal', { total: formatFullCount(postTradeOutstanding) })}
            {vehicleName
              ? t('money.receipt.plainLanguageLegal', { vehicle: vehicleName })
              : t('money.receipt.plainLanguageEnd')}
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
            <Text style={[styles.warningTitle, { color: colors.warningText }]}>{t('money.receipt.marketLiquidity')}</Text>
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
            {t('money.receipt.rightsAccepted', { version: rightsVersion })}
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
    width: ThumbSize.row,
    height: ThumbSize.row,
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
    flexWrap: 'wrap',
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
    flexGrow: 1,
    flexBasis: 112,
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
    flexShrink: 1,
    minWidth: 0,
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
