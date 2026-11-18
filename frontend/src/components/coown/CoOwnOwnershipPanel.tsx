import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { LetterSpacing, Radius, Space } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { CoOwnNumericText } from '../ui/CoOwnNumericText';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { formatRatePercent, ratePercentSpoken } from '../../utils/currency';
import type { CoOwnPositionState } from '../../data/coOwnModels';
import { formatFullCount } from '../../utils/numberFormat';

export type CoOwnSettlementMode = 'ONEZE';

/** Supply buckets — the instrument series structure (§01 §3). */
export interface CoOwnSupplyBuckets {
  // Per spec 03_COOWN §6: nullable to support "do not infer treasury,
  // authorised, issued, public float or sponsor locked from available
  // units". The frontend must not fabricate these values.
  authorised?: number | null;
  issued?: number | null;
  publicFloat?: number | null;
  sponsorLocked?: number | null;
  treasury?: number | null;
}

/**
 * Viewer position state — aligned to the canonical CoOwnPositionState.
 * Kept as an alias for backward compatibility with existing imports.
 */
export type CoOwnViewerPosition = CoOwnPositionState;

export interface CoOwnOwnershipPanelProps {
  unitPriceLabel: string;
  totalUnits: number;
  availableUnits: number;
  allocatedPct: number;
  viewerUnits: number | null;
  viewerPct: number | null;
  settlementMode: CoOwnSettlementMode;
  feePct: string;
  holderCount: number;
  status: 'open' | 'closed' | 'paused';
  /** New: supply buckets (authorised/issued/float/locked/treasury). Optional — fail closed. */
  supply?: CoOwnSupplyBuckets;
  /** New: viewer position state (settled/reserved/pending). Optional — fall back to viewerUnits. */
  viewerPosition?: CoOwnViewerPosition;
  /** New: rights version badge. Optional. */
  rightsVersion?: string;
  /** New: release schedule link for sponsor locked units. Optional. */
  sponsorLockedReleaseNote?: string;
}

export function CoOwnOwnershipPanel({
  unitPriceLabel,
  totalUnits,
  availableUnits,
  allocatedPct,
  viewerUnits,
  viewerPct,
  settlementMode,
  feePct,
  holderCount,
  status,
  supply,
  viewerPosition,
  rightsVersion,
  sponsorLockedReleaseNote,
}: CoOwnOwnershipPanelProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');

  const settlementLabel = '1ZE';
  const statusLabel = status === 'open'
    ? t('ownership.status.open')
    : status === 'paused'
      ? t('ownership.status.paused')
      : t('ownership.status.closed');
  const statusColor = status === 'open' ? colors.successText : status === 'paused' ? colors.textSecondary : colors.textMuted;
  // Pill fill is the `*Subtle` partner of the status ink — the token
  // contract that replaced `color + 'NN'` hex-alpha. Neutral inks
  // (textSecondary/textMuted) take `surfaceAlt`, the quiet-chip fill.
  const statusPillColor = status === 'open' ? colors.successSubtle : colors.surfaceAlt;

  // Use viewerPosition if available, fall back to legacy viewerUnits/viewerPct
  const hasViewerPosition = viewerPosition != null;
  const viewerDataAvailable = hasViewerPosition || (viewerUnits != null && viewerPct != null);
  const viewerSettled = hasViewerPosition ? viewerPosition!.settled : viewerUnits ?? 0;
  const viewerReserved = hasViewerPosition ? viewerPosition!.reservedForSale : 0;
  const viewerPendingIn = hasViewerPosition ? viewerPosition!.pendingIn : 0;
  const viewerPendingOut = hasViewerPosition ? viewerPosition!.pendingOut : 0;
  const outstandingDenom = hasViewerPosition ? viewerPosition!.outstandingUnits : totalUnits;
  const computedViewerPct = hasViewerPosition && outstandingDenom > 0
    ? (viewerSettled / outstandingDenom) * 100
    : viewerPct ?? 0;

  // A rate inside a sentence is spoken, not punctuated: the symbol is for the eye
  // and the unit is a word. Both figures here are quoted at the precision the
  // ownership row uses, so the panel says exactly the numbers the panel shows.
  const ownershipRatePrecision = 2;
  const ownershipRateSpoken = ratePercentSpoken(
    formatRatePercent(computedViewerPct / 100, ownershipRatePrecision),
  );
  const allocatedRateSpoken = ratePercentSpoken(
    formatRatePercent(allocatedPct / 100, ownershipRatePrecision),
  );

  return (
    <View
      style={[styles.root, { backgroundColor: colors.surface, borderColor: colors.border }]}
      accessibilityRole="summary"
      accessibilityLabel={t('ownership.a11y.panel', {
        status: statusLabel,
        allocated: allocatedRateSpoken,
        available: availableUnits,
        position: !viewerDataAvailable
          ? t('ownership.a11y.positionUnavailable')
          : viewerSettled > 0
            ? t('ownership.a11y.positionOwned', {
                units: viewerSettled,
                pct: ownershipRateSpoken,
                total: formatFullCount(outstandingDenom) })
            : '',
        rights: rightsVersion ? t('ownership.a11y.rights', { version: rightsVersion }) : '' })}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerLeft}>
          <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('ownership.title')}</Text>
        </View>
        <View style={styles.headerRight}>
          {rightsVersion && (
            <View style={[styles.rightsBadge, { backgroundColor: colors.surfaceAlt }]}>
              <Text style={[styles.rightsBadgeText, { color: colors.textMuted }]} numberOfLines={1}>
                {rightsVersion}
              </Text>
            </View>
          )}
          <View style={[styles.statusPill, { backgroundColor: statusPillColor }]}>
            <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
          </View>
        </View>
      </View>

      <View style={styles.priceBlock}>
        <Text style={[styles.priceLabel, { color: colors.textMuted }]} numberOfLines={1}>{t('ownership.unitPrice')}</Text>
        <View style={styles.priceRow}>
          <Text style={[styles.priceValue, { color: colors.textPrimary }]} numberOfLines={1}>{unitPriceLabel}</Text>
          <Text style={[styles.pricePer, { color: colors.textSecondary }]}>{t('ownership.perUnit')}</Text>
        </View>
      </View>

      {/* Supply section — new. Falls back to legacy stats grid when not provided. */}
      {supply ? (
        <View style={[styles.supplySection, { borderColor: colors.border }]}>
          <Text style={[styles.supplyHeader, { color: colors.textMuted }]}>{t('ownership.supply.title')}</Text>
          <View style={styles.supplyRows}>
            <SupplyRow label={t('ownership.supply.authorised')} value={supply.authorised} colors={colors} />
            <SupplyRow label={t('ownership.supply.issued')} value={supply.issued} colors={colors} />
            <SupplyRow label={t('ownership.supply.publicFloat')} value={supply.publicFloat} colors={colors} />
            <SupplyRow
              label={t('ownership.supply.sponsorLocked')}
              value={supply.sponsorLocked}
              colors={colors}
              note={sponsorLockedReleaseNote}
            />
            <SupplyRow label={t('ownership.supply.treasury')} value={supply.treasury} colors={colors} />
          </View>
        </View>
      ) : (
        <View style={[styles.statsGrid, { borderColor: colors.border }]}>
          <View style={styles.statItem}>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>{t('ownership.stats.totalUnits')}</Text>
            <Text style={[styles.statValue, { color: colors.textPrimary }]}>{totalUnits}</Text>
          </View>
          <View style={[styles.statItem, { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }]}>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>{t('ownership.stats.available')}</Text>
            <Text style={[styles.statValue, { color: colors.textPrimary }]}>{availableUnits}</Text>
          </View>
          <View style={[styles.statItem, { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }]}>
            <Text style={[styles.statLabel, { color: colors.textMuted }]}>{t('ownership.stats.holders')}</Text>
            <Text style={[styles.statValue, { color: colors.textPrimary }]}>{holderCount}</Text>
          </View>
        </View>
      )}

      <View style={styles.allocationBlock}>
        <View style={styles.allocationHeader}>
          <Text style={[styles.allocationLabel, { color: colors.textSecondary }]}>{t('ownership.allocation.label', { pct: allocatedPct })}</Text>
          <Text style={[styles.allocationRemaining, { color: colors.textMuted }]}>{t('ownership.allocation.remaining', { count: availableUnits })}</Text>
        </View>
        <View style={[styles.allocationBarBg, { backgroundColor: colors.surfaceAlt }]}>
          <View style={[styles.allocationBarFill, { width: `${Math.min(allocatedPct, 100)}%`, backgroundColor: colors.brand }]} />
        </View>
      </View>

      {!viewerDataAvailable ? (
        <View style={[styles.viewerBlock, { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.viewerHeader}>
            <AppIcon concept="error" size="compact" color="textMuted" decorative />
            <Text style={[styles.viewerTitle, { color: colors.textSecondary }]}>
              {t('ownership.viewer.unavailable')}
            </Text>
          </View>
        </View>
      ) : viewerSettled > 0 || viewerPendingIn > 0 ? (
        <View style={[styles.viewerBlock, { backgroundColor: colors.surfaceAlt }]}>
          <View style={styles.viewerHeader}>
            <AppIcon name="person-circle" size="compact" color="brand" decorative />
            <Text style={[styles.viewerTitle, { color: colors.textPrimary }]}>{t('ownership.viewer.title')}</Text>
          </View>
          {hasViewerPosition ? (
            <View style={styles.viewerPositionGrid}>
              <ViewerStat label={t('ownership.viewer.settled')} value={viewerSettled} colors={colors} />
              {viewerReserved > 0 && <ViewerStat label={t('ownership.viewer.reservedForSale')} value={viewerReserved} colors={colors} />}
              {viewerPendingIn > 0 && <ViewerStat label={t('ownership.viewer.pendingIn')} value={viewerPendingIn} colors={colors} />}
              {viewerPendingOut > 0 && <ViewerStat label={t('ownership.viewer.pendingOut')} value={viewerPendingOut} colors={colors} />}
              <View style={styles.viewerOwnershipRow}>
                <Text style={[styles.viewerStatLabel, { color: colors.textMuted }]}>{t('ownership.viewer.ownership')}</Text>
                <CoOwnNumericText
                  value={computedViewerPct}
                  unit="pct"
                  size="price"
                  precision={ownershipRatePrecision}
                  align="left"
                />
                <Text style={[styles.viewerDenomLabel, { color: colors.textMuted }]}>
                  {t('ownership.viewer.ofTotal', { total: formatFullCount(outstandingDenom) })}
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.viewerStats}>
              <View style={styles.viewerStat}>
                <Text style={[styles.viewerStatLabel, { color: colors.textMuted }]}>{t('ownership.viewer.units')}</Text>
                <Text style={[styles.viewerStatValue, { color: colors.textPrimary }]}>{viewerUnits ?? 0}</Text>
              </View>
              <View style={styles.viewerStat}>
                <Text style={[styles.viewerStatLabel, { color: colors.textMuted }]}>{t('ownership.viewer.ownership')}</Text>
                <Text style={[styles.viewerStatValue, { color: colors.textPrimary }]}>{viewerPct ?? 0}%</Text>
              </View>
            </View>
          )}
        </View>
      ) : null}

      <View style={[styles.footerRow, { borderColor: colors.border }]}>
        <View style={styles.footerItem}>
          <AppIcon name="card" size="xs" color="textMuted" decorative />
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>{settlementLabel}</Text>
        </View>
        <View style={styles.footerItem}>
          <AppIcon concept="payout" size="xs" color="textMuted" decorative />
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>{feePct === 'Unavailable' ? t('ownership.fee.unavailable') : t('ownership.fee.value', { pct: feePct })}</Text>
        </View>
      </View>
    </View>
  );
}

/** A supply row — label on left, value on right, optional note. */
function SupplyRow({
  label,
  value,
  colors,
  note,
}: {
  label: string;
  value: number | null | undefined;
  colors: ReturnType<typeof useAppTheme>['colors'];
  note?: string;
}) {
  return (
    <View style={styles.supplyRow}>
      <Text style={[styles.supplyRowLabel, { color: colors.textSecondary }]}>{label}</Text>
      <View style={styles.supplyRowRight}>
        {note && (
          <Text style={[styles.supplyRowNote, { color: colors.textMuted }]} numberOfLines={1}>
            {note}
          </Text>
        )}
        {value != null ? (
          <CoOwnNumericText
            value={value}
            unit="units"
            size="price"
            align="right"
          />
        ) : (
          <Text style={[styles.supplyRowMissing, { color: colors.textMuted }]}>—</Text>
        )}
      </View>
    </View>
  );
}

/** A viewer position stat. */
function ViewerStat({
  label,
  value,
  colors,
}: {
  label: string;
  value: number;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  return (
    <View style={styles.viewerStatCol}>
      <Text style={[styles.viewerStatLabel, { color: colors.textMuted }]}>{label}</Text>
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
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    padding: Space.md,
    gap: Space.md,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  headerLeft: {
    gap: Space.xxs,
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    lineHeight: TypographyV2.screenTitle.lineHeight,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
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
  priceBlock: {
    gap: Space.xs,
  },
  priceLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.sm,
  },
  priceValue: {
    fontSize: TypographyV2.priceHero.size,
    fontFamily: TypographyV2.priceHero.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  pricePer: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  statsGrid: {
    flexDirection: 'row',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.sm,
  },
  statItem: {
    flex: 1,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    gap: Space.xs,
  },
  statLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  statValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  allocationBlock: {
    gap: Space.sm,
  },
  allocationHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  allocationLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  allocationRemaining: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  allocationBarBg: {
    height: 5,
    borderRadius: Radius.full,
    overflow: 'hidden',
  },
  allocationBarFill: {
    height: 5,
    borderRadius: Radius.full,
  },
  viewerBlock: {
    borderRadius: Radius.md,
    padding: Space.smPlus,
    gap: Space.sm,
  },
  viewerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
  },
  viewerTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  viewerStats: {
    flexDirection: 'row',
    gap: Space.lg,
  },
  viewerStat: {
    gap: Space.xxs,
  },
  viewerStatLabel: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  viewerStatValue: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'] as ['tabular-nums'],
  },
  footerRow: {
    flexDirection: 'row',
    gap: Space.md,
    paddingTop: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  footerItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  footerText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  // ── New styles for supply section ──
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
  },
  rightsBadge: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
    borderRadius: Radius.full,
  },
  rightsBadgeText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  supplySection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.sm,
    gap: Space.xs,
  },
  supplyHeader: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
  },
  supplyRows: {
    gap: Space.xs,
  },
  supplyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xxs,
  },
  supplyRowLabel: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
  },
  supplyRowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
  },
  supplyRowNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  supplyRowMissing: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  // ── New styles for viewer position grid ──
  viewerPositionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.md,
  },
  viewerStatCol: {
    gap: Space.xxs,
    minWidth: 80,
  },
  viewerOwnershipRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: Space.xs,
    width: '100%',
    paddingTop: Space.xs,
  },
  viewerDenomLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
});
