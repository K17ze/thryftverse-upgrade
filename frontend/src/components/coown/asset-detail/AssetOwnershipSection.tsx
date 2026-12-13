import React, { useState } from 'react';
import { AppIcon } from '../../common/AppIcon';
import { IconSize } from '../../../theme/iconTokens';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Control, Space, FontFamily, Radius, Stroke } from '../../../theme/designTokens';
import { TypographyV2 } from '../../../theme/typography.v2';
import { useAppTheme } from '../../../theme/ThemeContext';
import { formatCoOwnGbp, formatRatePercent } from '../../../utils/currency';
import { resolveDistributionCashEffect } from '../../../../../packages/domain/coownDistributionLedger';
import type { CoOwnCorporateAction, CoOwnDistribution, MarketCoOwnAsset } from '../../../services/marketApi';
import { CoOwnCorporateActionRow, type CoOwnCorporateActionStatus, type CoOwnCorporateActionType } from '../';
import { CoOwnDripToggle } from '../CoOwnDripToggle';
import type { CoOwnDistributionCalendarEntry } from '../CoOwnDistributionCalendar';
import { CommerceDetailDisclosureRow, CommerceDetailMetricRow } from '../../commerce/detail';
import { formatDayMonth, corporateActionAmountLabel } from './corporateActionHelpers';
import { distributionStatusLabelKey } from './distributionStatusDisplay';
import { formatFullCount } from '../../../utils/numberFormat';
import { readerLocale } from '../../../utils/readerLocale';
import { useAppTranslation } from '../../../i18n/useAppTranslation';

export interface AssetOwnershipSectionProps {
  isHolder: boolean;
  yourUnits: number | null;
  viewerPct: number | null;
  reservedUnits?: number | null;
  sellableUnits?: number | null;
  holdingsLoading?: boolean;
  /** Current market value of the holder's position (units × unit price).
   * Robinhood-pattern position hero; null when price or units unknown. */
  positionValueGbp: number | null;
  /** Which price the mark uses — always labelled so the mark can never
   * be mistaken for estimated sale proceeds. */
  positionMarkBasis?: 'last trade' | 'reference price';
  avgEntryPriceGbp: number | null;
  unrealizedPnlGbp: number | null;
  unrealizedPnlPct: number | null;
  /** Cumulative realised gain/loss from completed sales (holdings
   *  contract). Rendered only when non-zero — a £0 row does no work. */
  realizedPnlGbp?: number | null;
  yourSegmentPct: number;
  otherHoldersSegmentPct: number;
  availableSegmentPct: number;
  availableUnits: number;
  totalUnits: number;
  /** Total distinct holder count from the asset contract. */
  holderCount?: number | null;
  onOpenRights: () => void;
  /** Versioned, backend-published rights document. */
  rights?: MarketCoOwnAsset['rights'];
  lastDistribution: CoOwnDistribution | null;
  lastDistributionAmount: number | null;
  lastDistributionDate: string | null;
  lastDistributionPerUnit: number | null;
  onNavigateToDistributionHistory: () => void;
  /** True when the distributions fetch failed — quiet inline line instead of rows. */
  distributionsFailed?: boolean;
  /** True while the distributions fetch is in flight — quiet loading line. */
  distributionsLoading?: boolean;
  /** Latest corporate actions, already limited (null = not loaded / failed). */
  corporateActions: CoOwnCorporateAction[] | null;
  /** True when the corporate actions fetch failed — events block shows a quiet unavailable line. */
  corporateActionsFailed?: boolean;
  /** True while the corporate actions fetch is in flight. */
  corporateActionsLoading?: boolean;
  onNavigateToCorporateAction: (action: CoOwnCorporateAction) => void;
  /** Navigate to the governance vote screen for a votable corporate action.
   * When omitted, open governance actions render without a vote affordance. */
  onNavigateToVote?: (action: CoOwnCorporateAction) => void;
  /** True when the device is offline — ownership sub-queries show
   * offline-aware empty states instead of bare failure text. */
  isOffline?: boolean;
  onOpenBuyout: () => void;
  /** ISO date when the position lockup / holding period ends. */
  lockupEndDate?: string | null;
  /** Active buyout offer price (GBP major). */
  activeBuyoutOfferPriceGbp?: number | null;
  /** Active buyout offer premium/discount vs last mark (percentage). */
  activeBuyoutOfferPremiumPct?: number | null;
  /** Active buyout offer expiry (ISO date). */
  activeBuyoutOfferExpiry?: string | null;
  /** Distribution entries (upcoming + recent) shared with the parent —
   * used to derive the single "Next · per-unit · payable" line in the
   * hero. The full timeline lives on the distribution history screen. */
  distributionCalendarEntries?: CoOwnDistributionCalendarEntry[];
  /** DRIP (dividend reinvestment) support + enrollment. The toggle is
   * only rendered when the asset supports DRIP and the viewer holds
   * units. Undefined dripSupported = not supported (hidden). */
  dripSupported?: boolean;
  dripEnrolled?: boolean;
  onToggleDrip?: (enrolled: boolean) => void;
  dripPending?: boolean;
  dripError?: string | null;
  dripProjectedUnits?: number | null;
  /** Asset id — required by the CoOwnDripToggle contract for telemetry. */
  assetId?: string;
}

const ACTION_TYPE_MAP: Record<string, CoOwnCorporateActionType> = {
  distribution: 'distribution', operating_cost: 'operating_cost',
  new_issuance: 'new_issuance', split: 'split', consolidation: 'consolidation',
  buyback: 'buyback', compulsory_buyout: 'compulsory_buyout',
  revaluation: 'revaluation', insurance_proceeds: 'insurance_proceeds',
  liquidation: 'liquidation', vote: 'vote', governance: 'vote', exit: 'liquidation',
};

const ACTION_STATUS_MAP: Record<string, CoOwnCorporateActionStatus> = {
  announced: 'pending', open: 'pending', executing: 'effective',
  executed: 'effective', settled: 'completed', cancelled: 'cancelled',
};

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

const BASIS_KEYS: Record<string, string> = {
  'last trade': 'ownership.basis.lastTrade',
  'reference price': 'ownership.basis.referencePrice',
};

function keyedLabel(map: Record<string, string>, value: string, t: AppTFunction): string {
  const key = map[value];
  return key ? t(key) : value;
}

export function AssetOwnershipSection({
  isHolder, yourUnits, viewerPct, reservedUnits, sellableUnits, holdingsLoading = false,
  positionValueGbp, positionMarkBasis = 'reference price',
  avgEntryPriceGbp, unrealizedPnlGbp, unrealizedPnlPct, realizedPnlGbp,
  yourSegmentPct, otherHoldersSegmentPct, availableSegmentPct,
  availableUnits, totalUnits, holderCount, onOpenRights, rights,
  lastDistribution, lastDistributionAmount, lastDistributionDate, lastDistributionPerUnit,
  onNavigateToDistributionHistory, distributionsFailed, distributionsLoading = false,
  corporateActions, corporateActionsFailed, corporateActionsLoading = false,
  onNavigateToCorporateAction, onNavigateToVote, isOffline = false, onOpenBuyout, lockupEndDate,
  activeBuyoutOfferPriceGbp, activeBuyoutOfferPremiumPct, activeBuyoutOfferExpiry,
  distributionCalendarEntries,
  dripSupported, dripEnrolled, onToggleDrip, dripPending, dripError, dripProjectedUnits,
  assetId,
}: AssetOwnershipSectionProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('coOwn');
  const [allocationExpanded, setAllocationExpanded] = useState(false);
  const [eventsExpanded, setEventsExpanded] = useState(false);
  const lockupMs = lockupEndDate ? new Date(lockupEndDate).getTime() : NaN;
  const lockupActive = Number.isFinite(lockupMs) && lockupMs > Date.now();
  const expiryMs = activeBuyoutOfferExpiry ? new Date(activeBuyoutOfferExpiry).getTime() : NaN;
  // The caller supplies an active offer; an invalid/elapsed explicit expiry
  // cannot confirm that it is still actionable.
  const hasActiveBuyout = activeBuyoutOfferPriceGbp != null
    && Number.isFinite(activeBuyoutOfferPriceGbp) && activeBuyoutOfferPriceGbp > 0
    && (!activeBuyoutOfferExpiry || (Number.isFinite(expiryMs) && expiryMs > Date.now()));
  const pnlPositive = unrealizedPnlGbp != null && unrealizedPnlGbp > 0;
  const pnlNegative = unrealizedPnlGbp != null && unrealizedPnlGbp < 0;
  const pnlColor = !pnlPositive && !pnlNegative ? colors.textMuted
    : pnlPositive ? colors.coownUp : colors.coownDown;
  const pnlBg = !pnlPositive && !pnlNegative ? undefined
    : pnlPositive ? colors.coownUpSubtle : colors.coownDownSubtle;
  // ── Open governance decisions ──
  // The backend only accepts votes on governance actions with status
  // 'open' (record-date gate enforced server-side at the vote screen).
  // Surface them separately from the passive event log — a decision
  // awaiting the holder's ballot is actionable, not history.
  const openVotes = (corporateActions ?? []).filter(action =>
    action.actionType === 'governance' && action.status === 'open');
  const showOpenVotes = openVotes.length > 0 && typeof onNavigateToVote === 'function';
  const activeEvents = (corporateActions ?? []).filter(action =>
    ['open', 'announced', 'executing'].includes(action.status));
  const pastEvents = (corporateActions ?? []).filter(action =>
    !['open', 'announced', 'executing'].includes(action.status));
  const displayEvents = eventsExpanded ? [...activeEvents, ...pastEvents] : activeEvents;
  const showEvents = corporateActionsLoading || corporateActionsFailed
    || (corporateActions?.length ?? 0) > 0;
  const owned = isHolder && yourUnits != null && yourUnits > 0;
  const unitsLabel = (units: number) => t('ownership.unitsLabel', { count: units, formatted: formatFullCount(units) });
  const lockupLabel = lockupActive
    ? t('ownership.lockup.until', { date: new Date(lockupMs).toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })
    : t('ownership.lockup.ended');
  // ── Ownership bar segments ──
  const hasOwnershipSegments = yourSegmentPct > 0
    || otherHoldersSegmentPct > 0 || availableSegmentPct > 0;
  // ── Distribution hero status chip ──
  // The status vocabulary is the database's (coown_distributions_status_check,
  // migration 279), normalised through packages/domain/coownDistributionLedger
  // — the same module the distribution history ledger uses. The old raw test
  // read a phantom 'paid' synonym as settled and fell every unknown status
  // through to "Pending". Now: the word comes from the canonical set, only a
  // credited (settled) distribution earns the success tone, and a status the
  // product cannot name renders Unavailable — never a guessed state.
  const distStatusLabelKey = distributionStatusLabelKey(lastDistribution?.status);
  const distSettled = resolveDistributionCashEffect(lastDistribution?.status) === 'credited';
  const distChipBg = distSettled ? colors.successSubtle : colors.warningSubtle;
  const distChipColor = distSettled ? colors.successText : colors.warningText;
  const distChipLabel = distStatusLabelKey ? t(distStatusLabelKey) : t('ownership.unavailable');
  // ── Per-unit yield on reference price ──
  // Derived from the position mark (market value / units) so the yield
  // is always truthful and requires no extra prop wiring.
  const perUnitReference = owned && positionValueGbp != null
    && yourUnits != null && yourUnits > 0
    ? positionValueGbp / yourUnits : null;
  const distributionYieldPct = perUnitReference != null
    && perUnitReference > 0 && lastDistributionPerUnit != null
    ? (lastDistributionPerUnit / perUnitReference) * 100 : null;

  // ── DRIP toggle visibility ──
  // Only holders with units see the reinvestment toggle, and only when
  // the asset supports DRIP and a toggle handler is wired.
  const showDripToggle = owned
    && dripSupported === true
    && typeof onToggleDrip === 'function';

  // ── Next scheduled distribution ──
  // The forward-looking fact a buyer actually needs ("buy before the
  // ex-date to receive this payout") is folded into the hero as a single
  // line. The full timeline lives on the distribution history screen —
  // a second collapsed disclosure here only duplicated it.
  const nextScheduled = React.useMemo(() => {
    const scheduled = (distributionCalendarEntries ?? [])
      .filter(entry => entry.status === 'scheduled')
      .map(entry => ({ entry, ms: new Date(entry.payableDate ?? entry.date).getTime() }))
      .filter(({ ms }) => Number.isFinite(ms))
      .sort((a, b) => a.ms - b.ms);
    return scheduled[0]?.entry ?? null;
  }, [distributionCalendarEntries]);

  return (
    <View style={styles.container}>
      {/* 1 ─ Position hero — the dominant panel above the fold. */}
      <View style={styles.section}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
          {owned ? t('ownership.viewer.title') : t('ownership.title')}
        </Text>
        {owned ? (
          <>
            <View style={styles.positionRow}>
              <Text style={[styles.positionValue, { color: colors.textPrimary }]}>
                {positionValueGbp != null ? formatCoOwnGbp(positionValueGbp) : t('ownership.valueUnavailable')}
              </Text>
              {unrealizedPnlGbp != null ? (
                <View style={[styles.pnlBadge, { backgroundColor: pnlBg }]}>
                  <Text style={[styles.pnlBadgeText, { color: pnlColor }]}>
                    {pnlPositive ? '+' : pnlNegative ? '−' : ''}{formatCoOwnGbp(Math.abs(unrealizedPnlGbp))}
                    {unrealizedPnlPct != null
                      ? ` · ${formatRatePercent(unrealizedPnlPct / 100, 1, { signed: true })}`
                      : ''}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.body, { color: colors.textSecondary }]}>
              {unitsLabel(yourUnits)}{viewerPct != null ? t('ownership.ofAsset', { pct: viewerPct }) : ''}
            </Text>
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('ownership.indicativeValue', { basis: keyedLabel(BASIS_KEYS, positionMarkBasis, t) })}
            </Text>
            {unrealizedPnlGbp != null ? (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                Unrealised — excludes distributions and fees
              </Text>
            ) : null}
            {/* Cost basis | Market value — two aligned columns, Robinhood-style.
                Replaces the stacked single-row layout so the two figures
                read as a comparison rather than two unrelated metric rows. */}
            <View style={[styles.costMarketRow, { borderTopColor: colors.borderSubtle }]}>
              <View style={styles.costMarketCol}>
                <Text style={[styles.costMarketLabel, { color: colors.textSecondary }]}>
                  Cost basis
                </Text>
                <Text style={[styles.costMarketValue, { color: colors.textPrimary }]}>
                  {avgEntryPriceGbp != null ? formatCoOwnGbp(avgEntryPriceGbp * yourUnits) : t('ownership.unavailable')}
                </Text>
              </View>
              <View style={[styles.costMarketDivider, { backgroundColor: colors.borderSubtle }]} />
              <View style={styles.costMarketCol}>
                <Text style={[styles.costMarketLabel, { color: colors.textSecondary }]}>
                  Market value
                </Text>
                <Text style={[styles.costMarketValue, { color: colors.textPrimary }]}>
                  {positionValueGbp != null ? formatCoOwnGbp(positionValueGbp) : t('ownership.unavailable')}
                </Text>
              </View>
            </View>
            {/* Realised P&L — cumulative gain/loss from completed sales,
                reported by the holdings contract. Rendered only when the
                holder has actually sold (a £0.00 row does no work). Kept
                separate from the unrealised figure so marked value never
                reads as realised proceeds. */}
            {realizedPnlGbp != null && realizedPnlGbp !== 0 ? (
              <CommerceDetailMetricRow
                label={t('ownership.realisedFromSales')}
                value={`${realizedPnlGbp > 0 ? '+' : '−'}${formatCoOwnGbp(Math.abs(realizedPnlGbp))}`}
              />
            ) : null}
            {sellableUnits != null ? (
              <CommerceDetailMetricRow label={t('ownership.unreservedUnits')} value={unitsLabel(sellableUnits)}
                subLabel={t('ownership.subjectToTransferTerms')} />
            ) : null}
            {reservedUnits != null && reservedUnits > 0 ? (
              <CommerceDetailMetricRow label={t('ownership.reservedInOrders')} value={unitsLabel(reservedUnits)} />
            ) : null}
          </>
        ) : (
          <Text style={[styles.body, { color: colors.textSecondary }]} accessibilityLiveRegion="polite">
            {holdingsLoading ? t('ownership.position.loading')
              : yourUnits == null ? t('ownership.position.unavailableBody')
                : yourUnits === 0 ? t('ownership.position.noUnits') : t('ownership.position.unavailableBody')}
          </Text>
        )}
        <CommerceDetailMetricRow label={t('ownership.availableToBuy')}
          value={t('ownership.availableValue', { available: formatFullCount(availableUnits), total: formatFullCount(totalUnits) })} />
        {/* Stacked ownership bar — always visible breakdown of the asset
            supply. Replaces the collapsed disclosure as the primary
            ownership visualization. The disclosure below retains the
            numeric details (holder count, allocated units, avg entry). */}
        {hasOwnershipSegments ? (
          <View style={styles.ownershipBarBlock}>
            <View style={[styles.ownershipBar, { backgroundColor: colors.borderSubtle }]}>
              {yourSegmentPct > 0 ? (
                <View style={[styles.ownershipSegment, { flex: yourSegmentPct, backgroundColor: colors.coownUpSubtle }]} />
              ) : null}
              {otherHoldersSegmentPct > 0 ? (
                <View style={[styles.ownershipSegment, { flex: otherHoldersSegmentPct, backgroundColor: colors.surfaceAlt }]} />
              ) : null}
              {availableSegmentPct > 0 ? (
                <View style={[styles.ownershipSegment, { flex: availableSegmentPct, backgroundColor: colors.borderSubtle }]} />
              ) : null}
            </View>
            <View style={styles.ownershipLabels}>
              <View style={styles.ownershipLabelItem}>
                <View style={[styles.ownershipDot, { backgroundColor: colors.coownUpSubtle }]} />
                <Text style={[styles.caption, { color: colors.textSecondary }]}>
                  {t('ownership.bar.you', { pct: yourSegmentPct })}
                </Text>
              </View>
              <Text style={[styles.caption, { color: colors.textMuted }]}>·</Text>
              <View style={styles.ownershipLabelItem}>
                <View style={[styles.ownershipDot, { backgroundColor: colors.surfaceAlt }]} />
                <Text style={[styles.caption, { color: colors.textSecondary }]}>
                  {t('ownership.bar.others', { pct: otherHoldersSegmentPct })}
                </Text>
              </View>
              <Text style={[styles.caption, { color: colors.textMuted }]}>·</Text>
              <View style={styles.ownershipLabelItem}>
                <View style={[styles.ownershipDot, { backgroundColor: colors.borderSubtle }]} />
                <Text style={[styles.caption, { color: colors.textSecondary }]}>
                  {t('ownership.bar.available', { pct: availableSegmentPct })}
                </Text>
              </View>
            </View>
          </View>
        ) : (
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {t('ownership.breakdown.unavailable')}
          </Text>
        )}
        <Pressable onPress={() => setAllocationExpanded(value => !value)}
          accessibilityRole="button" accessibilityState={{ expanded: allocationExpanded }}
          accessibilityLabel={t('ownership.breakdown.a11y')}
          style={({ pressed }) => [styles.disclosure, { borderTopColor: colors.borderSubtle }, pressed && styles.pressed]}>
          <Text style={[styles.body, styles.flex, { color: colors.textPrimary }]}>{t('ownership.breakdown.title')}</Text>
          <AppIcon
            name={allocationExpanded ? 'chevron-up' : 'chevron-down'}
            size={IconSize.md}
            color={colors.textMuted}
            decorative
          />
        </Pressable>
        {allocationExpanded ? (
          <View>
            {holderCount != null ? (
              <CommerceDetailMetricRow label="Co-owners" value={formatFullCount(holderCount)} />
            ) : null}
            <CommerceDetailMetricRow label={t('ownership.allocatedUnits')}
              value={formatFullCount(Math.max(0, totalUnits - availableUnits))} />
            {avgEntryPriceGbp != null && owned ? (
              <CommerceDetailMetricRow label={t('ownership.avgEntryPerUnit')} value={formatCoOwnGbp(avgEntryPriceGbp)} />
            ) : null}
          </View>
        ) : null}
      </View>

      {/* 2 ─ Buyout offer CTA — a time-sensitive action, separated from
            the passive corporate-action event log. */}
      {hasActiveBuyout ? (
        <View style={[styles.section, styles.separated, { borderTopColor: colors.borderSubtle }]}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
            {t('ownership.buyout.title')}
          </Text>
          <Pressable onPress={onOpenBuyout} accessibilityRole="button"
            accessibilityLabel={t('ownership.buyout.reviewA11y')}
            style={({ pressed }) => [
              styles.offer,
              { backgroundColor: colors.warningSubtle, borderColor: colors.borderSubtle },
              pressed && styles.pressed,
            ]}>
            <View style={styles.offerBody}>
              <Text style={[styles.offerValue, { color: colors.textPrimary }]}>
                {formatCoOwnGbp(activeBuyoutOfferPriceGbp!)}
              </Text>
              {activeBuyoutOfferPremiumPct != null && Number.isFinite(activeBuyoutOfferPremiumPct) ? (
                <Text style={[styles.caption, { color: colors.textSecondary }]}>
                  {activeBuyoutOfferPremiumPct >= 0
                    ? t('ownership.buyout.premiumAbove', { pct: formatRatePercent(activeBuyoutOfferPremiumPct / 100, 1) })
                    : t('ownership.buyout.premiumBelow', { pct: formatRatePercent(activeBuyoutOfferPremiumPct / 100, 1) })}
                </Text>
              ) : null}
              {Number.isFinite(expiryMs) ? (
                <Text style={[styles.caption, { color: colors.warningText }]}>
                  {t('ownership.buyout.expires', { date: formatDayMonth(activeBuyoutOfferExpiry!) })}
                </Text>
              ) : null}
            </View>
            <View style={styles.offerCta}>
              <Text style={[styles.offerCtaText, { color: colors.textPrimary }]}>{t('ownership.buyout.review')}</Text>
              <AppIcon
                concept="forward"
                size={IconSize.compact}
                color={colors.textMuted}
                decorative
              />
            </View>
          </Pressable>
        </View>
      ) : null}

      {/* 2b ─ Open decisions — governance actions awaiting a holder vote.
            Actionable ballots are separated from the passive event log:
            a vote is something the holder does, not something that
            happened to them. Backend gates eligibility on status 'open'
            + record date + holdings; the vote screen re-checks. */}
      {showOpenVotes ? (
        <View style={[styles.section, styles.separated, { borderTopColor: colors.borderSubtle }]}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
            {t('ownership.decisions.title')}
          </Text>
          {openVotes.map(action => {
            const deadlineMs = action.votingDeadline ? new Date(action.votingDeadline).getTime() : NaN;
            const deadlineLabel = Number.isFinite(deadlineMs)
              ? deadlineMs > Date.now()
                ? t('ownership.decisions.closes', { date: formatDayMonth(action.votingDeadline!) })
                : t('ownership.decisions.closed')
              : null;
            // Voting-power context — the holder's stake IS their ballot
            // weight on this market (the vote screen reports the same
            // "Your voting power: N units" figure from the backend
            // eligibility contract). Only shown to holders.
            const voteWeightLabel = owned && yourUnits != null
              ? t('ownership.voteWeight', {
                  units: unitsLabel(yourUnits),
                  defaultValue: 'Voting power: {{units}}',
                })
              : null;
            return (
              <Pressable
                key={action.id}
                onPress={() => onNavigateToVote!(action)}
                accessibilityRole="button"
                accessibilityLabel={t('ownership.decisions.voteOnA11y', { title: action.title })}
                accessibilityHint={t('ownership.decisions.voteHint')}
                style={({ pressed }) => [styles.voteRow, { borderTopColor: colors.borderSubtle }, pressed && styles.pressed]}
              >
                <View style={styles.flex}>
                  <Text style={[styles.body, { color: colors.textPrimary }]} numberOfLines={2}>
                    {action.title}
                  </Text>
                  {deadlineLabel || voteWeightLabel ? (
                    <Text style={[styles.caption, { color: colors.textMuted }]}>
                      {[deadlineLabel, voteWeightLabel].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.voteCta, { borderColor: colors.borderSubtle }]}>
                  <Text style={[styles.voteCtaText, { color: colors.textPrimary }]}>{t('ownership.decisions.vote')}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {/* 3 ─ Events — corporate actions as a progressive-disclosure log.
            Buyout offers are intentionally excluded (they own block 2). */}
      {showEvents ? (
        <View style={[styles.section, styles.separated, { borderTopColor: colors.borderSubtle }]}>
          <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
            {t('ownership.events.title')}
          </Text>
          {corporateActionsFailed ? (
            <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textMuted }]}>
              {isOffline ? t('ownership.events.offline') : t('ownership.events.failed')}
            </Text>
          ) : null}
          {corporateActionsLoading && !corporateActions?.length ? (
            <Text accessibilityLiveRegion="polite" style={[styles.body, { color: colors.textMuted }]}>
              {t('ownership.events.loading')}
            </Text>
          ) : null}
          {displayEvents.map(action => {
            const rowType = ACTION_TYPE_MAP[action.actionType];
            const rowStatus = ACTION_STATUS_MAP[action.status];
            const dateSource = action.payableDate ?? action.recordDate ?? action.exDate ?? action.createdAt;
            if (!rowType || !rowStatus) {
              return <CommerceDetailDisclosureRow key={action.id} label={action.title}
                leadingIcon="document-text-outline"
                onPress={() => onNavigateToCorporateAction(action)} />;
            }
            return (
              <CoOwnCorporateActionRow key={action.id} type={rowType} status={rowStatus}
                dateLabel={Number.isFinite(new Date(dateSource).getTime()) ? formatDayMonth(dateSource) : t('ownership.dateUnavailable')}
                effectLabel={action.title} amountLabel={corporateActionAmountLabel(action)}
                onPress={() => onNavigateToCorporateAction(action)} />
            );
          })}
          {pastEvents.length > 0 ? (
            <Pressable onPress={() => setEventsExpanded(value => !value)}
              accessibilityRole="button" accessibilityState={{ expanded: eventsExpanded }}
              accessibilityLabel={eventsExpanded ? t('ownership.events.hide') : t('ownership.events.show', { count: pastEvents.length })}
              style={({ pressed }) => [styles.disclosure, { borderTopColor: colors.borderSubtle }, pressed && styles.pressed]}>
              <Text style={[styles.body, styles.flex, { color: colors.textPrimary }]}>
                {eventsExpanded ? t('ownership.events.hide') : t('ownership.events.show', { count: pastEvents.length })}
              </Text>
              <AppIcon
                name={eventsExpanded ? 'chevron-up' : 'chevron-down'}
                size={IconSize.md}
                color={colors.textMuted}
                decorative
              />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* 4 ─ Rights & transfers — grouped into Transfers, Rights, Exit.
            The lockup restriction is surfaced as a prominent status chip. */}
      <View style={[styles.section, styles.separated, { borderTopColor: colors.borderSubtle }]}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
          {t('ownership.rights.title')}
        </Text>
        <CommerceDetailMetricRow
          label={t('ownership.rights.transfers')}
          value={typeof rights?.transferable === 'boolean'
            ? rights.transferable ? t('ownership.rights.transferPermitted') : t('ownership.rights.transferNotTransferable')
            : t('ownership.rights.transferNotPublished')}
          muted={typeof rights?.transferable !== 'boolean'}
          trailing={Number.isFinite(lockupMs) ? (
            <View style={[styles.lockupChip, { backgroundColor: lockupActive ? colors.warningSubtle : colors.surfaceAlt }]}>
              <Text style={[styles.lockupChipText, { color: lockupActive ? colors.warningText : colors.textMuted }]}>
                {lockupLabel}
              </Text>
            </View>
          ) : undefined}
        />
        <CommerceDetailDisclosureRow label={t('ownership.rights.fullAgreement')} onPress={onOpenRights} />
        {/* Pillar 4: Fee schedule removed from Ownership tab — now lives
            in the unified CoOwnAssetDossierSheet (Pillar 2) to eliminate
            cross-tab duplication. */}
        {!hasActiveBuyout ? (
          <CommerceDetailDisclosureRow label={t('ownership.rights.buyoutOffers')} onPress={onOpenBuyout} />
        ) : null}
      </View>

      {/* 5 ─ Distributions — last distribution as a hero, history behind a
            disclosure. Clear empty / loading / error states. */}
      <View style={[styles.section, styles.separated, { borderTopColor: colors.borderSubtle }]}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
          {t('ownership.distributions.title')}
        </Text>
        {lastDistribution ? (
          <>
            <View style={styles.distributionHeroRow}>
              <Text style={[styles.distributionValue, { color: colors.textPrimary }]}>
                {lastDistributionPerUnit != null ? t('ownership.distributions.perUnit', { amount: formatCoOwnGbp(lastDistributionPerUnit) }) : t('ownership.distributions.amountUnavailable')}
              </Text>
              <View style={[styles.distChip, { backgroundColor: distChipBg }]}>
                <Text style={[styles.distChipText, { color: distChipColor }]}>
                  {distChipLabel}
                </Text>
              </View>
            </View>
            <Text style={[styles.caption, { color: colors.textSecondary }]}>
              {[distStatusLabelKey ? t(distStatusLabelKey) : null, lastDistributionDate].filter(Boolean).join(' · ')}
            </Text>
            {distributionYieldPct != null ? (
              <Text style={[styles.caption, { color: colors.textSecondary }]}>
                {t('ownership.distributions.yieldOnReference', { pct: formatRatePercent(distributionYieldPct / 100, 1) })}
              </Text>
            ) : null}
            {lastDistributionAmount != null ? (
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {t('ownership.distributions.totalAmount', { amount: formatCoOwnGbp(lastDistributionAmount) })}
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={[styles.body, { color: colors.textMuted }]} accessibilityLiveRegion="polite">
            {distributionsLoading ? t('ownership.distributions.loading')
              : distributionsFailed
                ? (isOffline ? t('ownership.distributions.offline') : t('ownership.distributions.unavailable'))
                : t('ownership.distributions.empty')}
          </Text>
        )}
        {nextScheduled ? (
          <Text style={[styles.caption, { color: colors.textSecondary }]}>
            {t('ownership.distributions.next', { amount: formatCoOwnGbp(nextScheduled.perUnitGbp), date: formatDayMonth(nextScheduled.payableDate ?? nextScheduled.date) })}
          </Text>
        ) : null}
        {lastDistribution && distributionsFailed ? (
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('ownership.distributions.refreshFailed')}</Text>
        ) : null}
        {showDripToggle ? (
          <View style={[styles.dripBlock, { borderTopColor: colors.borderSubtle }]}>
            <CoOwnDripToggle
              assetId={assetId ?? ''}
              enrolled={dripEnrolled === true}
              onToggle={onToggleDrip!}
              pending={dripPending}
              error={dripError}
              projectedUnits={dripProjectedUnits}
            />
          </View>
        ) : null}
        <CommerceDetailDisclosureRow label={t('ownership.distributions.history')} onPress={onNavigateToDistributionHistory} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: Space.md, paddingVertical: Space.md, gap: Space.sm },
  section: { gap: Space.xs },
  separated: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Space.md },
  heading: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
    marginBottom: Space.xs,
  },
  body: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.regular,
  },
  caption: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.regular,
  },
  // ── Position hero ──
  positionRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  positionValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  pnlBadge: {
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
  },
  pnlBadgeText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  // ── Cost basis | Market value two-column ──
  costMarketRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: Space.sm,
    marginTop: Space.sm,
  },
  costMarketCol: { flex: 1, gap: Space.xs },
  costMarketLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.medium,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  costMarketValue: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  costMarketDivider: { width: StyleSheet.hairlineWidth, marginHorizontal: Space.md },
  // ── Stacked ownership bar ──
  ownershipBarBlock: { gap: Space.sm, paddingVertical: Space.xs },
  ownershipBar: {
    height: 8,
    flexDirection: 'row',
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  ownershipSegment: { height: 8 },
  ownershipLabels: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.xs },
  ownershipLabelItem: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
  ownershipDot: { width: 8, height: 8, borderRadius: Radius.full },
  // ── Buyout offer CTA ──
  offer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: Stroke.standard,
    minHeight: Control.row,
  },
  offerBody: { flex: 1, gap: Space.xs },
  offerValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  offerCta: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
  offerCtaText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  // ── Rights & transfers ──
  lockupChip: {
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
  },
  lockupChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    fontVariant: ['tabular-nums'],
  },
  // ── Distributions hero ──
  distributionHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  distributionValue: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: FontFamily.bold,
    fontVariant: ['tabular-nums'],
  },
  distChip: {
    borderRadius: Radius.md,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs,
  },
  distChipText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: FontFamily.semibold,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  // ── Open decisions / vote rows ──
  voteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: Control.row,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  voteCta: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    minHeight: Control.row,
    justifyContent: 'center',
  },
  voteCtaText: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: FontFamily.semibold,
  },
  // ── DRIP toggle block ──
  dripBlock: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.xs,
  },
  // ── Shared ──
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: Control.row,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  flex: { flex: 1, gap: Space.xs },
  pressed: { opacity: 0.85 },
});
