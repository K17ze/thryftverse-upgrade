import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, LetterSpacing, PressScale, Radius, Space, ThumbSize, RowGeometry } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CachedImage } from '../CachedImage';
import { CoOwnDepthPreview } from './CoOwnDepthPreview';
import { formatFullCount } from '../../utils/numberFormat';
import { FEE_RATE_PERCENT_DIGITS, formatCoOwnQuoteGbp, formatRatePercent, percentNumberToRatio } from '../../utils/currency';
import { IconSize } from '../../theme/iconTokens';
import { getCoOwnMaxOrderDisplayValue } from '../../utils/coOwnTradeTicket';
import { useAppTranslation } from '../../i18n/useAppTranslation';

export type CoOwnTradeSide = 'buy' | 'sell';
export type CoOwnTradeMode = 'market' | 'limit';

/** Phase 2.5: exchange-grade order type.
 * P0.1: 'protected_market' is the backend contract name for protected_instant. */
export type CoOwnTicketOrderType = 'protected_market' | 'limit' | 'protected_instant';

/** Phase 2.5: duration for resting orders. */
export type CoOwnTicketDuration = 'GFD' | 'GTC90';

/** Phase 2.5: estimated fill from walking the book. */
export interface CoOwnFillEstimate {
  avgFillPrice: number;
  worstPrice: number;
  unitsFilled: number;
  slippageBeyondDepth: boolean;
  gross: number;
}

/** Phase 2.5: depth context for the impact preview. */
export interface CoOwnDepthContext {
  orderUnits: number;
  depthUnits: number;
  slippageBeyondDepth: boolean;
  midPrice: number;
}

/** Phase 2.5: post-trade position preview. */
export interface CoOwnPostTradePreview {
  unitsAfter: number;
  ownershipPct: number;
  outstandingUnits: number;
}

export interface CoOwnTradeComposerProps {
  imageUri?: string | null;
  title: string;
  side: CoOwnTradeSide;
  mode: CoOwnTradeMode;
  units: number;
  unitPriceLabel: string;
  grossLabel: React.ReactNode;
  feeLabel: React.ReactNode;
  totalLabel: React.ReactNode;
  totalCaption: string;
  /** Backend-authoritative proportional trading fee. */
  feeRate?: number | null;
  settlementLabel: string;
  /** WS3: Escrow partner holding funds during settlement. */
  escrowPartner?: string | null;
  /** WS3: URL to the escrow terms document. */
  escrowTermsUrl?: string | null;
  /** WS3: Expected settlement time in hours. */
  settlementEtaHours?: number | null;
  availableUnits: number;
  sellableUnits: number | null;
  maxUnits: number;
  // ── Phase 2.5: exchange-grade additions (all optional — fail closed) ──
  /** Order type: protected_instant or limit. */
  orderType?: CoOwnTicketOrderType;
  /** Protection/limit price per unit. */
  protectionPrice?: number;
  /** Estimated fill from walking the book. */
  fillEstimate?: CoOwnFillEstimate;
  /** Depth context for impact preview. */
  depthContext?: CoOwnDepthContext;
  /** Duration for resting orders. */
  duration?: CoOwnTicketDuration;
  /** Post-trade position preview. */
  postTradePreview?: CoOwnPostTradePreview;
  /** Rights version badge. */
  rightsVersion?: string;
  /** Phase 2.5: whether the fill estimate is from a live order book or a
      development-fallback illustrative book. Controls truth-language copy. */
  bookSource?: 'live' | 'development-fallback';
  /** Optional interactive ticket configuration rendered above the quote summary. */
  children?: React.ReactNode;
}

export function CoOwnTradeComposer({
  imageUri,
  title,
  side,
  mode,
  units,
  unitPriceLabel,
  grossLabel,
  feeLabel,
  totalLabel,
  totalCaption,
  feeRate,
  settlementLabel,
  escrowPartner,
  escrowTermsUrl,
  settlementEtaHours,
  availableUnits,
  sellableUnits,
  maxUnits,
  orderType,
  protectionPrice,
  fillEstimate,
  depthContext,
  duration,
  postTradePreview,
  rightsVersion,
  bookSource,
  children,
}: CoOwnTradeComposerProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const isBuy = side === 'buy';
  const maxForSide = getCoOwnMaxOrderDisplayValue(maxUnits, isBuy || sellableUnits !== null);
  const isLiveBook = bookSource === 'live';
  const fillEstimateLabel = isLiveBook
    ? t('money.composer.fillLiveEstimate')
    : t('money.composer.fillEstimateIllustrative');
  const priceBasis = orderType === 'limit' ? t('money.composer.priceBasisLimit')
    : orderType === 'protected_instant' && (fillEstimate?.unitsFilled ?? 0) > 0
      ? t('money.composer.priceBasisEstimatedFill') : t('money.composer.priceBasisReference');

  // A quote in GBP cannot predict the token reservation without the server's FX snapshot.
  const reservationLine = isBuy
    ? t('money.composer.reservationBuy')
    : t('money.composer.reservationSell', { formatted: formatFullCount(units) });

  return (
    <View style={styles.wrap}>
      {/* Product identity */}
      <View style={styles.productCard}>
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
          <Text style={[styles.productPrice, { color: colors.textPrimary }]}>{unitPriceLabel}</Text>
          <Text style={[styles.productPriceBasis, { color: colors.textSecondary }]}>{priceBasis}</Text>
        </View>
        <View style={[styles.sidePill, { backgroundColor: isBuy ? colors.coownUpSubtle : colors.coownDownSubtle }]}>
          <Text style={[styles.sideText, { color: isBuy ? colors.coownUp : colors.coownDown }]} numberOfLines={1}>
            {isBuy ? t('money.composer.sideBuy') : t('money.composer.sideSell')}
          </Text>
        </View>
      </View>

      {/* Availability */}
      <View style={[styles.availRow, { borderColor: colors.border }]}>
        <View style={styles.availItem}>
          <Text style={[styles.availLabel, { color: colors.textMuted }]} numberOfLines={1}>
            {isBuy ? t('money.composer.availableNow') : t('money.composer.availableToSell')}
          </Text>
          <Text style={[styles.availValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {isBuy
              ? formatFullCount(availableUnits)
              : sellableUnits == null ? t('money.composer.unavailable') : formatFullCount(sellableUnits)}
          </Text>
        </View>
        <View style={[styles.availItem, { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }]}>
          <Text style={[styles.availLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('money.composer.maxPerOrder')}</Text>
          <Text style={[styles.availValue, { color: colors.textPrimary }]} numberOfLines={1}>
            {maxForSide === null ? t('money.composer.unavailable') : formatFullCount(maxForSide)}
          </Text>
        </View>
      </View>

      {/* Interactive ticket configuration (order type, quantity presets, limit price, duration) */}
      {children}

      {/* Quote summary */}
      <View style={styles.quoteCard}>
        <View style={styles.quoteRow}>
          <Text style={[styles.quoteLabel, { color: colors.textSecondary }]} numberOfLines={1}>
            {t('money.composer.orderQuote', { units, price: unitPriceLabel })}
          </Text>
          <View style={styles.quoteValueWrap}>{grossLabel}</View>
        </View>
        <View style={[styles.quoteRow, { borderColor: colors.border }]}>
          <Text style={[styles.quoteLabel, { color: colors.textMuted }]} numberOfLines={1}>
            {feeRate == null
              ? t('money.composer.feeUnavailable')
              : t('money.composer.feeLabel', { rate: formatRatePercent(feeRate, FEE_RATE_PERCENT_DIGITS) })}
          </Text>
          <View style={styles.quoteValueWrap}>{feeLabel}</View>
        </View>
        <View style={[styles.totalRow, { borderColor: colors.border }]}>
          <View style={styles.totalLabelWrap}>
            <Text style={[styles.totalLabel, { color: colors.textPrimary }]} numberOfLines={1}>
              {isBuy ? t('money.composer.totalCost') : t('money.composer.netProceeds')}
            </Text>
            <Text style={[styles.totalCaption, { color: colors.textMuted }]} numberOfLines={1}>{totalCaption}</Text>
          </View>
          <View style={styles.totalValueWrap}>{totalLabel}</View>
        </View>

        {/* Settlement remains distinct from the GBP quotation. */}
        {reservationLine && (
          <View style={[styles.reservationRow, { borderColor: colors.border }]}>
            <Text style={[styles.reservationText, { color: colors.textSecondary }]}>
              {reservationLine}
            </Text>
          </View>
        )}
      </View>

      {/* Expandable details — progressive disclosure */}
      {(fillEstimate || depthContext || duration || postTradePreview) && (
        <Pressable
          style={({ pressed }) => [
            styles.detailsToggle,
            pressed && { opacity: 0.85, transform: [{ scale: PressScale.gentle }] },
          ]}
          onPress={() => setDetailsExpanded((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel={detailsExpanded ? t('money.composer.collapseDetailsA11y') : t('money.composer.expandDetailsA11y')}
          accessibilityState={{ expanded: detailsExpanded }}
        >
          <Text style={[styles.detailsToggleText, { color: colors.textSecondary }]}>
            {t('money.composer.detailsToggle')}
          </Text>
          <AppIcon
            name={detailsExpanded ? 'chevron-up-outline' : 'chevron-down-outline'}
            size="sm"
            color="textSecondary"
            decorative
          />
        </Pressable>
      )}

      {detailsExpanded && (
        <View style={[styles.detailsSection, { borderTopColor: colors.border }]}>
          {/* Estimated fill + depth impact come from either a live order book
              or a deterministic development-fallback illustrative book
              (Phase 2.5). Label honestly so this cannot be mistaken for real
              market depth when it is not. */}
          {(fillEstimate || depthContext) && !isLiveBook && (
            <View style={styles.illustrativeNoteWrap}>
              <Text style={[styles.illustrativeNote, { color: colors.textMuted }]}>
                {t('money.composer.illustrativeNote')}
              </Text>
            </View>
          )}

          {/* Estimated fill */}
          {fillEstimate && (
            <View style={styles.detailBlock}>
              <Text style={[styles.detailHeader, { color: colors.textMuted }]}>{fillEstimateLabel}</Text>
              <DetailRow label={t('money.composer.averageFillPrice')} value={formatCoOwnQuoteGbp(fillEstimate.avgFillPrice)} colors={colors} />
              <DetailRow label={t('money.composer.worstPrice')} value={formatCoOwnQuoteGbp(fillEstimate.worstPrice)} colors={colors} />
              <DetailRow label={t('money.composer.units')} value={String(fillEstimate.unitsFilled)} colors={colors} />
              <DetailRow label={t('money.composer.gross')} value={formatCoOwnQuoteGbp(fillEstimate.gross)} colors={colors} />
              <DetailRow
                label={feeRate == null
                  ? t('money.composer.feeUnavailable')
                  : t('money.composer.feeLabel', { rate: formatRatePercent(feeRate, FEE_RATE_PERCENT_DIGITS) })}
                value={feeLabel}
                colors={colors}
              />
              <DetailRow label={t('money.composer.total')} value={totalLabel} colors={colors} emphasis />
            </View>
          )}

          {/* Depth impact */}
          {depthContext && (
            <View style={styles.detailBlock}>
              <CoOwnDepthPreview
                orderUnits={depthContext.orderUnits}
                depthUnits={depthContext.depthUnits}
                slippageBeyondDepth={depthContext.slippageBeyondDepth}
                midPrice={depthContext.midPrice}
              />
            </View>
          )}

          {/* Duration */}
          {duration && (
            <View style={styles.detailBlock}>
              <Text style={[styles.detailHeader, { color: colors.textMuted }]}>{t('money.composer.duration')}</Text>
              <View style={styles.durationRow}>
                <View style={[styles.durationChip, { backgroundColor: duration === 'GFD' ? colors.brand : colors.surfaceAlt }]}>
                  <Text style={[styles.durationText, { color: duration === 'GFD' ? colors.background : colors.textSecondary }]}>
                    {t('money.composer.durationGfd')}
                  </Text>
                </View>
                <View style={[styles.durationChip, { backgroundColor: duration === 'GTC90' ? colors.brand : colors.surfaceAlt }]}>
                  <Text style={[styles.durationText, { color: duration === 'GTC90' ? colors.background : colors.textSecondary }]}>
                    {t('money.composer.durationGtc90')}
                  </Text>
                </View>
              </View>
            </View>
          )}

          {/* After this order */}
          {postTradePreview && (
            <View style={styles.detailBlock}>
              <Text style={[styles.detailHeader, { color: colors.textMuted }]}>{t('money.composer.afterThisOrder')}</Text>
              <Text style={[styles.postTradeText, { color: colors.textPrimary }]}>
                {t('money.composer.postTradeUnitsOfOutstanding', { units: postTradePreview.unitsAfter, pct: formatRatePercent(percentNumberToRatio(postTradePreview.ownershipPct), 2) })}
              </Text>
              <Text style={[styles.postTradeDenom, { color: colors.textMuted }]}>
                {t('money.composer.postTradeOutstanding', { formatted: formatFullCount(postTradePreview.outstandingUnits) })}
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Settlement + rights version */}
      <View style={styles.footerRow}>
        <View style={styles.settlementRow}>
          <AppIcon name="card" size="xs" color="textMuted" decorative />
          <Text style={[styles.settlementText, { color: colors.textSecondary }]} numberOfLines={1}>
            Settlement: {settlementLabel}
            {settlementEtaHours != null ? ` · ~${settlementEtaHours}h` : ''}
          </Text>
        </View>
        {rightsVersion && (
          <View style={[styles.rightsChip, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.rightsChipText, { color: colors.textMuted }]} numberOfLines={1}>
              {rightsVersion}
            </Text>
          </View>
        )}
      </View>

      {/* WS3: Escrow disclosure — show the escrow partner and terms link
          when the backend provides them. Fail closed (omit when null). */}
      {escrowPartner ? (
        <View style={[styles.settlementRow, { marginTop: Space.xs }]}>
          <AppIcon concept="lock" size="xs" color="textMuted" decorative />
          <Text style={[styles.settlementText, { color: colors.textSecondary }]} numberOfLines={1}>
            Escrow: {escrowPartner}
            {escrowTermsUrl ? ' · terms available' : ''}
          </Text>
        </View>
      ) : null}

      {/* P0: Risk disclosure — visible above the confirm button so the user
          sees the irrevocable nature of fractional ownership before
          committing. Concise, truthful, not buried. Shown for buy side only
          (sells are disposals, not new commitments). */}
      {isBuy ? (
        <View style={[styles.riskDisclosureRow, { borderColor: colors.borderSubtle }]}>
          <AppIcon concept="warning" size={IconSize.xs} color="textMuted" decorative />
          <Text style={[styles.riskDisclosureText, { color: colors.textMuted }]}>
            {t('money.composer.riskNote')}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** A detail row — label on left, value on right. */
function DetailRow({
  label,
  value,
  colors,
  emphasis,
}: {
  label: string;
  value: React.ReactNode;
  colors: ReturnType<typeof useAppTheme>['colors'];
  emphasis?: boolean;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailRowLabel, { color: colors.textMuted }]}>{label}</Text>
      {typeof value === 'string' || typeof value === 'number' ? (
        <Text
          style={[
            styles.detailRowValue,
            { color: emphasis ? colors.textPrimary : colors.textSecondary },
            emphasis && { fontFamily: TypographyV2.bodyStrong.fontFamily },
          ]}
          numberOfLines={1}
        >
          {value}
        </Text>
      ) : (
        <View style={styles.detailRowValueWrap}>{value}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: Space.md,
  },
  // Item media at ThumbSize.row and the row at RowGeometry.withMedia: 48 + Space.xs x2 = 56. The attachment was 56 inside Space.sm padding, which made a 72pt row and left the row with no padding of its own.
  productCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: RowGeometry.withMedia,
    paddingVertical: Space.xs,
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
  productPrice: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  productPriceBasis: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  sidePill: {
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  sideText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.label.fontFamily,
  },
  availRow: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.sm,
  },
  availItem: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    gap: Space.xs,
  },
  availLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  availValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  quoteCard: {
    paddingVertical: Space.sm,
    gap: Space.sm,
  },
  quoteRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Space.sm,
  },
  quoteLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    flexShrink: 1,
    minWidth: 0,
  },
  quoteValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  quoteValueWrap: {
    flexShrink: 0,
    alignItems: 'flex-end',
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.sm,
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
  totalValueWrap: {
    flexShrink: 0,
    alignItems: 'flex-end',
  },
  settlementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  settlementText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // ── Phase 2.5: reservation row ──
  reservationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: Space.sm,
  },
  reservationText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  // ── Phase 2.5: details toggle + section ──
  detailsToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
    minHeight: Control.row,
  },
  detailsToggleText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  detailsSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.md,
    gap: Space.md,
  },
  detailBlock: {
    gap: Space.xs,
  },
  illustrativeNoteWrap: {
    paddingBottom: Space.xxs,
  },
  illustrativeNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    fontStyle: 'italic',
  },
  detailHeader: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xxs,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xxs,
    gap: Space.md,
  },
  detailRowLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  detailRowValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  detailRowValueWrap: {
    alignItems: 'flex-end',
  },
  durationRow: {
    flexDirection: 'row',
    gap: Space.sm,
  },
  durationChip: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xsSm,
    borderRadius: Radius.full,
  },
  durationText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  postTradeText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  postTradeDenom: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Phase 2.5: footer row ──
  footerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  // ── P0: risk disclosure row ──
  riskDisclosureRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  riskDisclosureText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  rightsChip: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  rightsChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
