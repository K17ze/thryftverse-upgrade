import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Motion } from '../../theme/motionTokens';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Control, LetterSpacing, Radius, Space, State, Stroke, ThumbSize } from '../../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE, TABULAR_NUMERAL_FRAGMENT } from '../../theme/typography.v2';
import { resolveDeltaAccent, resolveDeltaTone } from '../../theme/statusAccents';
import { CachedImage } from '../CachedImage';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import type { CoOwnPositionState as CanonicalCoOwnPositionState } from '../../data/coOwnModels';
import { formatFullCount } from '../../utils/numberFormat';
import { formatRatePercent, groupedNumber, percentNumberToRatio } from '../../utils/currency';
import { formatMonthHeading, formatShortMonthHeading } from '../../utils/dateFormat';
import { formatQuoteAge } from '../../utils/quoteAge';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { POSITION_STATUS_KEYS, type CoOwnAssetMarketStatus } from './marketSessionState';

export type CoOwnPositionStatus = CoOwnAssetMarketStatus;

/** Phase 3: mark source + age for the position row.
 * U38: 'reference' replaces 'mid' — a reference price is NOT a
 * bid/ask midpoint. 'nav' retained for backward compatibility. */
export interface CoOwnPositionMark {
  source: 'last' | 'nav' | 'reference';
  /** Mark price — null when the position has no mark at all (the backend
   *  reports mark basis 'none'). Null means unpriced, never £0.00. */
  price: number | null;
  ageSeconds: number | null;
  /** True if mark is stale (>24h). */
  isStale?: boolean;
}

/**
 * Phase 3: reserved/pending split — aligned to the canonical model.
 * `outstandingUnits` is included per the canonical CoOwnPositionState.
 * Re-exported from coOwnModels.ts for single-source-of-truth.
 */
export type CoOwnPositionState = CanonicalCoOwnPositionState;

export interface CoOwnPositionCardProps {
  positionId?: string;
  imageUri?: string | null;
  title: string;
  unitsOwned: number;
  totalUnits: number;
  ownershipPct: number;
  currentValueLabel: string;
  /** Executable sale estimate from current bid depth; may be "No current bids". */
  estimatedSaleProceedsLabel?: string;
  saleDepthLabel?: string;
  /** U39: Partial liquidity label, e.g. "Can sell 5 of 10 units at current bid". */
  partialLiquidityLabel?: string;
  /** U39: Quote age label for the sale estimate, e.g. "Quote 2h old". */
  saleQuoteAgeLabel?: string;
  avgEntryLabel?: string;
  unrealizedLabel?: string;
  realizedLabel?: string;
  /** Signed unrealised P&L behind `unrealizedLabel` — the tone source for the
   *  row (the published delta rule in theme/statusAccents: direction hue belongs
   *  to a value that moved). Absent → the row renders neutral: no number, no
   *  direction claim. The label stays the caller's formatted string; this is only
   *  the sign the tone resolves from. */
  unrealizedPnl?: number | null;
  /** Signed realised P&L behind `realizedLabel` — same contract. */
  realizedPnl?: number | null;
  status: CoOwnPositionStatus;
  sellable: boolean;
  onPress?: () => void;
  onBuyMore?: () => void;
  onSell?: () => void;
  index?: number;
  // ── Phase 3: exchange-grade additions (all optional — fail closed) ──
  /** Mark source + age. */
  mark?: CoOwnPositionMark;
  /** Mark value label (e.g. "6,200.00 1ZE"). */
  markValueLabel?: string;
  /** Local-fiat indication for mark value. */
  localFiatLabel?: string;
  /** NAV per unit label. */
  navPerUnitLabel?: string;
  /** NAV valuation date. */
  navValuedAt?: string;
  /** Premium of last/NAV percentage. */
  premiumLastNavPct?: number | null;
  /** Reserved/pending split. */
  positionState?: CoOwnPositionState;
  /** Outstanding units (labelled denominator). */
  outstandingUnits?: number;
  /** Distributions received label. */
  distributionsLabel?: string;
  /** Portfolio weight (fraction of total portfolio). */
  portfolioWeightPct?: number;
  /** Doc 10 §3.3: settlement state for pending units. */
  settlementState?: 'settling' | 'settled';
  /** Settlement ETA label (e.g. "ETA 2h"). */
  settlementEtaLabel?: string;
  /** ISO date when the position lockup / holding period ends. */
  lockupEndDate?: string | null;
}

export function CoOwnPositionCard({
  positionId,
  imageUri,
  title,
  unitsOwned,
  totalUnits,
  ownershipPct,
  currentValueLabel,
  estimatedSaleProceedsLabel,
  saleDepthLabel,
  partialLiquidityLabel,
  saleQuoteAgeLabel,
  avgEntryLabel,
  unrealizedLabel,
  realizedLabel,
  unrealizedPnl,
  realizedPnl,
  status,
  sellable,
  onPress,
  onBuyMore,
  onSell,
  index = 0,
  mark,
  markValueLabel,
  localFiatLabel,
  navPerUnitLabel,
  navValuedAt,
  premiumLastNavPct,
  positionState,
  outstandingUnits,
  distributionsLabel,
  portfolioWeightPct,
  settlementState,
  settlementEtaLabel,
  lockupEndDate,
}: CoOwnPositionCardProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const [expanded, setExpanded] = React.useState(false);
  React.useEffect(() => setExpanded(false), [positionId, title, imageUri]);

  const statusLabel = t(POSITION_STATUS_KEYS[status]);
  const statusColor = status === 'open' ? colors.successText : status === 'paused' ? colors.textSecondary : colors.textMuted;

  // Delta tone — the published direction-hue rule (theme/statusAccents): a P&L row
  // or a premium percentage wears direction hue when its signed number exists, and
  // the neutral secondary ink at exactly zero. An absent number renders neutral
  // primary — no direction is claimed for a value the caller did not state. This is
  // the one doctrine for every signed value on the card; the buy/sell controls
  // below keep the order-book family's side grammar, which the rule names as a
  // separate lane (it is not delta tone and is never reused on a value).
  const unrealizedValueColor = unrealizedPnl != null
    ? resolveDeltaAccent(colors, resolveDeltaTone(unrealizedPnl))
    : colors.textPrimary;
  const realizedValueColor = realizedPnl != null
    ? resolveDeltaAccent(colors, resolveDeltaTone(realizedPnl))
    : colors.textPrimary;
  const premiumValueColor = resolveDeltaAccent(colors, resolveDeltaTone(premiumLastNavPct));

  // Mark source label + age
  // U38: 'reference' is a reference price, NOT a bid/ask midpoint.
  // A null price means there is no mark — say so instead of printing a
  // source name beside a fabricated number or a bare dash.
  const markSourceLabel = mark
    ? mark.price == null
      ? t('money.position.markSourceNone')
      : mark.source === 'last'
        ? t('money.position.markSourceLast')
        : mark.source === 'nav'
          ? t('money.position.markSourceNav')
          : t('money.position.markSourceReference')
    : null;
  // U38: When the reference price has no timestamp, freshness is unknown
  // — never implied fresh. Show "unknown" instead of hiding the age.
  // No mark → no age line at all ("unknown" would age a price that
  // doesn't exist).
  const markAgeLabel = mark?.ageSeconds != null
    ? formatQuoteAge(mark.ageSeconds, t)
    : (mark && mark.price != null ? t('money.position.markAgeUnknown') : null);
  const isStaleMark = mark?.isStale ?? false;
  const markColor = isStaleMark ? colors.textMuted : colors.textPrimary;

  // Position state: settled/reserved/pending
  const settledUnits = positionState?.settled ?? unitsOwned;
  const reservedUnits = positionState?.reservedForSale ?? 0;
  const pendingInUnits = positionState?.pendingIn ?? 0;
  const pendingOutUnits = positionState?.pendingOut ?? 0;

  // Outstanding denominator — prefer positionState.outstandingUnits, then the
  // separate prop, then fall back to totalUnits
  const supply = positionState?.outstandingUnits ?? outstandingUnits ?? totalUnits;
  const ownershipLabel = supply > 0
    ? t('money.position.unitsOfSupply', {
        settled: formatFullCount(settledUnits),
        supply: formatFullCount(supply),
        pct: formatRatePercent(percentNumberToRatio(ownershipPct), 2),
      })
    : t('money.position.unitsOnly', { count: settledUnits });

  // Lockup / holding period — only render a chip when the lockup is still
  // in the future. Past lockups are not shown (no chrome for resolved state).
  const lockupActive = lockupEndDate ? new Date(lockupEndDate).getTime() > Date.now() : false;
  // One month, two lengths: the compact form fits the status line, the full month
  // name is what a screen reader should say. Both come from the month authority,
  // so the card cannot show one month and announce another.
  const lockupLabel = lockupActive
    ? t('money.position.lockedUntil', {
        date: formatShortMonthHeading(lockupEndDate!),
      })
    : null;
  const lockupA11y = lockupActive
    ? t('money.position.lockedUntilA11y', {
        date: formatMonthHeading(lockupEndDate!),
      })
    : '';

  return (
    <View>
        <View style={[styles.root, { backgroundColor: colors.background, borderColor: colors.border }]}>
          <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button"
            accessibilityLabel={t('money.position.cardA11y', { title, units: settledUnits, status: statusLabel })}
            style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}>
          <View style={styles.mediaRow}>
            <View style={styles.imageWrap}>
              {imageUri ? (
                <CachedImage uri={imageUri} style={styles.image} contentFit="cover" transition={Motion.transitions.mediaLoad.duration} />
              ) : (
                <View style={[styles.image, styles.imageFallback, { backgroundColor: colors.surfaceAlt }]}>
                  <AppIcon concept="image" size="lg" color="textMuted" decorative />
                </View>
              )}
            </View>

            <View style={styles.identity}>
              <View style={styles.statusRow}>
                <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
                <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
                {lockupLabel && (
                  <View
                    style={[styles.lockupChip, { borderColor: colors.border }]}
                    accessibilityLabel={lockupA11y}
                  >
                    <AppIcon concept="lock" size="micro" color="textMuted" decorative />
                    <Text style={[styles.lockupChipText, { color: colors.textMuted }]} numberOfLines={1}>
                      {lockupLabel}
                    </Text>
                  </View>
                )}
                {isStaleMark && (
                  <View style={[styles.staleBadge, { backgroundColor: colors.warningSubtle }]}>
                    <Text style={[styles.staleBadgeText, { color: colors.warningText }]}>{t('money.position.staleMark')}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{title}</Text>
              <Text style={[styles.ownership, { color: colors.textSecondary }]}>
                {ownershipLabel}
              </Text>
            </View>
          </View>

          </Pressable>

          {/* Phase 3: position state — settled/reserved/pending split */}
          {positionState && (reservedUnits > 0 || pendingInUnits > 0 || pendingOutUnits > 0) && (
            <View style={[styles.stateRow, { borderColor: colors.border }]}>
              <StateItem label={t('money.position.settledUnits')} value={settledUnits} colors={colors} />
              {reservedUnits > 0 && <StateItem label={t('money.position.reservedUnits')} value={reservedUnits} colors={colors} />}
              {pendingInUnits > 0 && <StateItem label={t('money.position.pendingIn')} value={pendingInUnits} colors={colors} />}
              {pendingOutUnits > 0 && <StateItem label={t('money.position.pendingOut')} value={pendingOutUnits} colors={colors} />}
            </View>
          )}

          {/* Doc 10 §3.3: settlement state badge for pending units */}
          {settlementState && settlementState === 'settling' && pendingInUnits > 0 && (
            <View style={[styles.settlementBadge, { backgroundColor: colors.warningSubtle }]}>
              <AppIcon name="hourglass-outline" size="micro" color="warningText" decorative />
              <Text style={[styles.settlementBadgeText, { color: colors.warningText }]} numberOfLines={1}>
                {settlementEtaLabel
                  ? t('money.position.settlingBadgeWithEta', { eta: settlementEtaLabel, units: pendingInUnits })
                  : t('money.position.settlingBadge', { units: pendingInUnits })}
              </Text>
            </View>
          )}

          {/* U37: Marked value hero — the dominant element. Cost/P&L and
              units follow as concise secondary context, not equally-weighted
              tiles. Hierarchy, not a grid. */}
          <View style={[styles.heroRow, { borderColor: colors.border }]}>
            <Text style={[styles.heroLabel, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('money.position.markedValue')}</Text>
            <Text style={[styles.heroValue, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{currentValueLabel}</Text>
          </View>

          <Pressable onPress={() => setExpanded(value => !value)} accessibilityRole="button"
            accessibilityState={{ expanded }} accessibilityLabel={expanded
              ? t('money.position.breakdownA11yHide', { title })
              : t('money.position.breakdownA11yShow', { title })}
            style={({ pressed }) => ({ minHeight: Control.hit, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: pressed ? 0.72 : 1 })}>
            <Text style={[styles.ownership, { color: colors.textSecondary }]}>{expanded ? t('money.position.hideBreakdown') : t('money.position.positionBreakdown')}</Text>
            <AppIcon concept={expanded ? 'chevron-up' : 'chevron-down'} size="md" color="textMuted" decorative />
          </Pressable>
          {expanded && <View style={{ gap: Space.sm }}>
          {/* Phase 3: mark source + age + value */}
          {mark && markValueLabel && (
            <View style={[styles.markRow, { borderColor: colors.border }]}>
              <View style={styles.markSourceCol}>
                <Text style={[styles.markLabel, { color: colors.textMuted }]}>{t('money.position.markLabel')}</Text>
                <Text style={[styles.markSource, { color: markColor }]}>
                  {markSourceLabel}{mark.price != null ? ` ${groupedNumber(mark.price, 2)}` : ''}
                  {markAgeLabel && (
                    <Text style={[styles.markAge, { color: colors.textMuted }]}> · {markAgeLabel}</Text>
                  )}
                </Text>
              </View>
              <View style={styles.markValueCol}>
                <Text style={[styles.markValueLabel, { color: colors.textMuted }]}>{t('money.position.markValue')}</Text>
                {/* Money values reflow instead of ellipsising: the one-line
                    truncation hid the figure at large OS text. The rows grow
                    with the value; tabular-nums geometry at default scale is
                    unchanged. */}
                <Text style={[styles.markValue, { color: markColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {markValueLabel}
                </Text>
                {localFiatLabel && (
                  <Text style={[styles.localFiat, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                    {localFiatLabel}
                  </Text>
                )}
              </View>
            </View>
          )}

          {/* U37: Concise cost/P&L context — compact hairline rows.
              Fee-row grammar per CheckoutFooter: the label takes the utility
              ceiling, the money value the financial one, and neither row
              ellipsises — at large text the row grows instead of hiding the
              figure or the label it belongs to. */}
          <View style={styles.contextRows}>
            <View style={[styles.contextRow, { borderBottomColor: colors.border }]}>
              <Text style={[styles.contextLabel, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('money.position.averageEntryPerUnit')}</Text>
              <Text style={[styles.contextValue, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{avgEntryLabel ?? '—'}</Text>
            </View>
            {unrealizedLabel ? (
              <View style={[styles.contextRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.contextLabel, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('money.position.unrealised')}</Text>
                <Text style={[styles.contextValue, { color: unrealizedValueColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{unrealizedLabel}</Text>
              </View>
            ) : null}
            {realizedLabel ? (
              <View style={[styles.contextRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.contextLabel, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('money.position.realised')}</Text>
                <Text style={[styles.contextValue, { color: realizedValueColor }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{realizedLabel}</Text>
              </View>
            ) : null}
            {estimatedSaleProceedsLabel ? (
              <View style={[styles.contextRow, { borderBottomColor: colors.border }]}>
                <Text style={[styles.contextLabel, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('money.position.estimatedSaleProceeds')}</Text>
                <Text style={[styles.contextValue, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{estimatedSaleProceedsLabel}</Text>
              </View>
            ) : null}
          </View>

          {/* U39: Partial liquidity + quote age — after the value, not as a tile */}
          {(partialLiquidityLabel || saleDepthLabel || saleQuoteAgeLabel) && (
            <View style={styles.liquidityRow}>
              {partialLiquidityLabel && (
                <Text style={[styles.liquidityText, { color: colors.textMuted }]} numberOfLines={2}>
                  {partialLiquidityLabel}
                </Text>
              )}
              {saleDepthLabel && !partialLiquidityLabel && (
                <Text style={[styles.liquidityText, { color: colors.textMuted }]} numberOfLines={1}>
                  {saleDepthLabel}
                </Text>
              )}
              {saleQuoteAgeLabel && (
                <Text style={[styles.liquidityText, { color: colors.textMuted }]} numberOfLines={1}>
                  {saleQuoteAgeLabel}
                </Text>
              )}
            </View>
          )}

          {/* Phase 3: NAV + premium of last/NAV — the truth-telling line */}
          {navPerUnitLabel && (
            <View style={styles.navRow}>
              <Text style={[styles.navLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {t('money.position.navPerUnit')} {navPerUnitLabel}
                {navValuedAt && ` · ${navValuedAt}`}
              </Text>
              {premiumLastNavPct != null && (
                <View style={styles.premiumRow}>
                  <Text style={[styles.premiumLabel, { color: colors.textMuted }]}>{t('money.position.premiumLastNav')}</Text>
                  <Text
                    style={[
                      styles.premiumValue,
                      { color: premiumValueColor },
                    ]}
                    maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
                  >
                    {formatRatePercent(percentNumberToRatio(premiumLastNavPct), 1, { signed: true })}
                  </Text>
                </View>
              )}
            </View>
          )}

          {/* Phase 3: distributions received */}
          {distributionsLabel && (
            <View style={styles.distributionRow}>
              <AppIcon concept="payout" size="micro" color="textMuted" decorative />
              <Text style={[styles.distributionText, { color: colors.textSecondary }]} numberOfLines={1}>
                {t('money.position.distributionsReceived', { value: distributionsLabel })}
              </Text>
            </View>
          )}

          {/* Ownership bar — portfolio weight when available, else ownership % */}
          {(portfolioWeightPct != null || supply > 0) && <View style={styles.ownershipBar}>
            <View style={[styles.ownershipBarBg, { backgroundColor: colors.surfaceAlt }]}>
              <View
                style={[
                  styles.ownershipBarFill,
                  {
                    width: `${Math.max(0, Math.min(portfolioWeightPct ?? ownershipPct, 100))}%`,
                    backgroundColor: colors.brand,
                  },
                ]}
              />
            </View>
            {portfolioWeightPct != null && (
              <Text style={[styles.portfolioWeightLabel, { color: colors.textMuted }]}>
                {formatRatePercent(percentNumberToRatio(portfolioWeightPct), 2)} of your portfolio
              </Text>
            )}
          </View>}

          </View>}

          {/* U43: Buy/Sell are permission-aware — disabled with reason when
              the asset is closed or has no sellable units. */}
          <View style={styles.actionRow}>
            {onBuyMore ? (
              <Pressable
                onPress={(e) => { if (status !== 'open') return; e.stopPropagation(); onBuyMore(); }}
                // Direction-tinted secondary action — subtle bid fill +
                // direction border + direction label, the same quiet
                // grammar as the book's depth rows. This is the order-book
                // family's SIDE grammar (bid/ask), which the published delta
                // rule in theme/statusAccents names as a separate lane: it is
                // not delta tone, and a value never borrows it.
                style={({ pressed }) => [styles.buyBtn, { backgroundColor: colors.coownUpSubtle, borderColor: colors.coownUpBorder, borderWidth: StyleSheet.hairlineWidth, opacity: status !== 'open' ? State.disabledOpacity : pressed ? 0.65 : 1 }]}
                disabled={status !== 'open'}
                accessibilityState={{ disabled: status !== 'open' }}
                accessibilityRole="button"
                accessibilityLabel={status === 'open' ? t('money.actions.buyMoreA11y', { title }) : t('money.actions.buyUnavailableA11y', { status: statusLabel })}
                accessibilityHint={status === 'open' ? undefined : t('money.actions.itemStatusHint', { status: statusLabel.toLowerCase() })}
              >
                {/* Action labels take the financial tier like every other
                    commit control (CheckoutFooter's wallet buttons); the
                    button's minHeight floor lets it grow with the text. */}
                <Text style={[styles.buyBtnText, { color: status === 'open' ? colors.coownUp : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {status === 'open' ? t('money.actions.buyMore') : statusLabel}
                </Text>
              </Pressable>
            ) : null}
            {onSell ? (
              <Pressable
                onPress={(e) => { if (!sellable) return; e.stopPropagation(); onSell(); }}
                style={({ pressed }) => [styles.sellBtn, { backgroundColor: sellable ? colors.coownDownSubtle : 'transparent', borderColor: sellable ? colors.coownDownBorder : colors.border, opacity: !sellable ? State.disabledOpacity : pressed ? 0.65 : 1 }]}
                disabled={!sellable}
                accessibilityState={{ disabled: !sellable }}
                accessibilityRole="button"
                accessibilityLabel={sellable ? t('money.actions.sellA11y', { title }) : t('money.actions.sellUnavailableA11y', { title })}
                accessibilityHint={sellable ? undefined : t('money.actions.noSellableUnitsA11y')}
              >
                <Text style={[styles.sellBtnText, { color: sellable ? colors.coownDown : colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                  {sellable ? t('money.actions.sell') : t('money.actions.noSellable')}
                </Text>
              </Pressable>
            ) : null}
            {onPress && <Pressable
              onPress={onPress}
              style={styles.detailBtn}
              accessibilityRole="button"
              accessibilityLabel={t('money.actions.viewDetailsA11y', { title })}
            >
              <AppIcon concept="chevron-right" size="md" color="textMuted" decorative />
            </Pressable>}
          </View>
        </View>
    </View>
  );
}

/** A position state item — label + value. */
function StateItem({
  label,
  value,
  colors,
}: {
  label: string;
  value: number;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View style={styles.stateItem}>
      <Text style={[styles.stateLabel, { color: colors.textMuted }]}>{label}</Text>
      <CoOwnNumericText
        value={value}
        unit="units"
        size="price"
        align="left"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.md,
    gap: Space.sm,
  },
  mediaRow: {
    flexDirection: 'row',
    gap: Space.md,
  },
  imageWrap: {
    width: ThumbSize.md,
    height: ThumbSize.md,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  image: {
    width: ThumbSize.md,
    height: ThumbSize.md,
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  identity: {
    flex: 1,
    gap: Space.xs,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    flexWrap: 'wrap',
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: Radius.sm,
  },
  statusText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  title: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
  },
  ownership: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // U37: Marked value hero — dominant element, larger than context rows
  heroRow: {
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Space.xxs,
  },
  heroLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
  },
  heroValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  // U37: Concise cost/P&L context — compact hairline rows, not tiles
  contextRows: {
    gap: 0,
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.smPlus,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  contextLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  contextValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  // U39: Partial liquidity + quote age
  liquidityRow: {
    gap: Space.xxs,
    paddingTop: Space.xs,
  },
  liquidityText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  ownershipBar: {
    gap: 0,
  },
  ownershipBarBg: {
    height: 3,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  ownershipBarFill: {
    height: 3,
    borderRadius: Radius.full,
  },
  actionRow: {
    flexDirection: 'row',
    gap: Space.sm,
    alignItems: 'center',
  },
  buyBtn: {
    flex: 1,
    minHeight: Control.row,
    paddingVertical: Space.smMd,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buyBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  sellBtn: {
    flex: 1,
    minHeight: Control.row,
    paddingVertical: Space.smMd,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: Stroke.standard,
  },
  sellBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  detailBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ── Phase 3: stale mark badge ──
  staleBadge: {
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
    marginLeft: Space.xs,
  },
  staleBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Lockup / holding-period chip ──
  lockupChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    marginLeft: Space.xs,
  },
  lockupChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Phase 3: position state row ──
  stateRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.md,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  // Doc 10 §3.3: settlement badge
  settlementBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs + 1,
    borderRadius: Radius.sm,
    alignSelf: 'flex-start',
    marginTop: Space.xs,
  },
  settlementBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  stateItem: {
    gap: Space.xxs,
    minWidth: 70,
  },
  stateLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Phase 3: mark row ──
  markRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: Space.md,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  markSourceCol: {
    flex: 1,
    gap: Space.xxs,
  },
  markLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
  },
  markSource: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  markAge: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  markValueCol: {
    flex: 1,
    alignItems: 'flex-end',
    gap: Space.xxs,
  },
  markValueLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    textTransform: 'uppercase',
  },
  markValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  localFiat: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Phase 3: NAV + premium row ──
  navRow: {
    gap: Space.xs,
    paddingTop: Space.sm,
  },
  navLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  premiumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  premiumLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  premiumValue: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    ...TABULAR_NUMERAL_FRAGMENT,
  },
  // ── Phase 3: distribution row ──
  distributionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  distributionText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Phase 3: portfolio weight label ──
  portfolioWeightLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs,
  },
});
