/**
 * SyndicatePoolsPanel — the Co-Own hub's "Pools" segment (parity C1).
 *
 * Group-buy pools were API-complete but unreachable on native: no screen
 * listed them and executeSyndicate had zero call sites, so a pool opened
 * from the app could never be executed from the app — and funded escrow
 * had no visible deadline or recourse. This panel mounts the whole
 * lifecycle on the hub: browse pools, join/top up, withdraw while open,
 * organizer execute once funded, organizer dissolve at any open phase —
 * every money-moving call hits the real endpoints in marketApi.ts.
 *
 * Honesty rules baked in:
 *  - 'funded' is derived client-side exactly like the backend (pool math
 *    in syndicateDomain.ts) — never a stored flag.
 *  - Commitments are described as locked once funded, with the
 *    execution/funding deadline and the automatic refund promise.
 *  - fundedPriceGbp discloses the price the target was measured against
 *    so members see drift before the pooled buy fills at live price.
 */
import React from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { AppRefreshControl } from '../../AppRefreshControl';
import { AppIcon } from '../../common/AppIcon';
import { AnimatedPressable } from '../../AnimatedPressable';
import { CachedImage } from '../../CachedImage';
import { useAppTheme } from '../../../theme/ThemeContext';
import { TypographyV2 } from '../../../theme/typography.v2';
import { Control, LetterSpacing, Radius, Space, Stroke } from '../../../theme/designTokens';
import { useToast } from '../../../context/ToastContext';
import { createStableId } from '../../../utils/createStableId';
import { getCategoryFocalPoint } from '../../../utils/media';
import { formatCoOwnGbp, formatRatePercent } from '../../../utils/currency';
import { readerLocale } from '../../../utils/readerLocale';
import {
  contributeToSyndicate,
  dissolveSyndicate,
  executeSyndicate,
  fetchCoOwnAssetById,
  fetchSyndicateById,
  listCoOwnAssets,
  listSyndicates,
  SyndicatesUnavailableError,
  withdrawFromSyndicate,
  type MarketCoOwnAsset,
  type Syndicate,
} from '../../../services/marketApi';
import {
  activeDeadlineIso,
  checkContribution,
  isDeadlinePassed,
  memberByUserId,
  pooledGbp,
  poolProgressPct,
  remainingGbp,
  sharePctOfPool,
  syndicatePhase,
  targetTotalGbp,
} from './syndicateDomain';
import { SyndicateRow } from './SyndicateRow';
import { SyndicateStatusTag } from './SyndicateStatusTag';
import { PoolMeter } from './PoolMeter';
import { MemberList } from './MemberList';
import { ExecutionList } from './ExecutionList';

const POOL_PAGE_LIMIT = 50;
const MAX_POOL_PAGES = 5;
const ASSET_PAGE_LIMIT = 200;

function formatDeadline(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Deadline + lock-risk line for the pool's current phase — the copy the
 * RC audit found missing everywhere ("funds locked until organizer
 * executes; auto-refund after <deadline>"). */
function deadlineCopy(syndicate: Syndicate, asset: MarketCoOwnAsset): string | null {
  if (syndicate.status !== 'open') return null;
  const phase = syndicatePhase(syndicate, asset);
  const deadlineIso = activeDeadlineIso(syndicate, asset);
  const deadline = deadlineIso ? formatDeadline(deadlineIso) : null;
  if (phase === 'funded') {
    return deadline
      ? `Commitments are locked until the organizer executes the pooled buy. If it isn't executed by ${deadline}, every commitment is refunded automatically.`
      : 'Commitments are locked until the organizer executes the pooled buy.';
  }
  return deadline
    ? `If the pool isn't fully funded by ${deadline}, it dissolves and every commitment is refunded.`
    : null;
}

export function SyndicatePoolsPanel({
  userId,
  onOpenAsset,
}: {
  userId: string | null;
  onOpenAsset?: (assetId: string) => void;
}) {
  const { colors } = useAppTheme();
  const { show } = useToast();

  const [pools, setPools] = React.useState<Syndicate[]>([]);
  const [assetsById, setAssetsById] = React.useState<Map<string, MarketCoOwnAsset>>(new Map());
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [unavailable, setUnavailable] = React.useState(false);

  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [detail, setDetail] = React.useState<Syndicate | null>(null);
  const [detailAsset, setDetailAsset] = React.useState<MarketCoOwnAsset | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);
  const [amountInput, setAmountInput] = React.useState('');
  const [busy, setBusy] = React.useState<'contribute' | 'withdraw' | 'execute' | 'dissolve' | null>(null);

  const load = React.useCallback(async (mode: 'initial' | 'refresh' = 'initial') => {
    if (mode === 'initial') setLoading(true);
    else setRefreshing(true);
    setError(null);
    try {
      // Pools page through a cursor; assets come from the same catalogue
      // endpoint the hub uses so rows carry real title/price/media.
      const collected: Syndicate[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < MAX_POOL_PAGES; page += 1) {
        const result = await listSyndicates({ limit: POOL_PAGE_LIMIT, cursor: cursor ?? undefined });
        collected.push(...result.items);
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      setPools(collected);

      try {
        const assets = await listCoOwnAssets({ limit: ASSET_PAGE_LIMIT });
        setAssetsById(new Map(assets.map((a) => [a.id, a])));
      } catch {
        // Asset context is enrichment — pools still render without it.
      }
      setUnavailable(false);
    } catch (err) {
      if (err instanceof SyndicatesUnavailableError) {
        setUnavailable(true);
      } else {
        setError(err instanceof Error ? err.message : 'Could not load pools');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void load('initial');
  }, [load]);

  const openDetail = React.useCallback(async (syndicateId: string) => {
    setSelectedId(syndicateId);
    setDetail(null);
    setDetailAsset(null);
    setDetailError(null);
    setAmountInput('');
    setDetailLoading(true);
    try {
      const syndicate = await fetchSyndicateById(syndicateId);
      setDetail(syndicate);
      // Asset context: cached catalogue first, live fetch as fallback so a
      // pool for a delisted/older asset still resolves honestly.
      const cached = assetsById.get(syndicate.assetId) ?? null;
      if (cached) {
        setDetailAsset(cached);
      } else {
        try {
          setDetailAsset(await fetchCoOwnAssetById(syndicate.assetId));
        } catch {
          setDetailAsset(null);
        }
      }
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : 'Could not load this pool');
    } finally {
      setDetailLoading(false);
    }
  }, [assetsById]);

  const closeDetail = React.useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setDetailAsset(null);
    setDetailError(null);
    setAmountInput('');
  }, []);

  const refreshDetail = React.useCallback(async () => {
    if (!selectedId) return;
    try {
      const syndicate = await fetchSyndicateById(selectedId);
      setDetail(syndicate);
      setPools((prev) => prev.map((p) => (p.id === syndicate.id ? syndicate : p)));
    } catch {
      // Detail refresh is best-effort — the list reload covers staleness.
    }
  }, [selectedId]);

  const runAction = React.useCallback(async (
    kind: 'contribute' | 'withdraw' | 'execute' | 'dissolve',
    fn: () => Promise<unknown>,
    successMessage: string,
  ) => {
    setBusy(kind);
    try {
      await fn();
      show(successMessage, 'success');
      await refreshDetail();
      await load('refresh');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Something went wrong';
      show(message, 'error');
    } finally {
      setBusy(null);
    }
  }, [load, refreshDetail, show]);

  // ── Detail actions ──────────────────────────────────────────────────

  const handleContribute = React.useCallback(() => {
    if (!detail || !detailAsset || !userId) return;
    const amount = Number(amountInput);
    const issue = checkContribution(detail, detailAsset, userId, amount);
    if (issue) {
      const copy: Record<string, string> = {
        pool_closed: 'This pool is no longer accepting funds',
        member_cap: 'This pool has reached its member cap',
        below_min: `Minimum contribution is ${formatCoOwnGbp(detail.minContributionGbp)}`,
        above_max: `Total commitment can't exceed ${formatCoOwnGbp(detail.maxContributionGbp)}`,
        over_remaining: `Only ${formatCoOwnGbp(remainingGbp(detail, detailAsset))} left to fund`,
      };
      show(copy[issue] ?? 'Check the amount and try again', 'error');
      return;
    }
    const key = createStableId('syn_contrib');
    void runAction(
      'contribute',
      () => contributeToSyndicate(detail.id, amount, key).then((r) => r.syndicate),
      amount >= remainingGbp(detail, detailAsset) - 0.005
        ? 'Contribution recorded — the pool is now fully funded'
        : 'Contribution recorded',
    );
    setAmountInput('');
  }, [amountInput, detail, detailAsset, runAction, show, userId]);

  const handleWithdraw = React.useCallback(() => {
    if (!detail || !userId) return;
    const member = memberByUserId(detail, userId);
    if (!member || member.contributionGbp <= 0) return;
    Alert.alert(
      'Withdraw commitment?',
      `Your ${formatCoOwnGbp(member.contributionGbp)} commitment is released back to your balance and you leave the pool. You can rejoin while it stays open.`,
      [
        { text: 'Keep pool', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: () => {
            const key = createStableId('syn_withdraw');
            void runAction(
              'withdraw',
              () => withdrawFromSyndicate(detail.id, member.contributionGbp, key),
              'Commitment withdrawn',
            );
          },
        },
      ],
    );
  }, [detail, runAction, userId]);

  const handleExecute = React.useCallback(() => {
    if (!detail || !detailAsset || !userId) return;
    Alert.alert(
      'Execute the pooled buy?',
      `Buys ${detail.unitsTarget} units of ${detailAsset.title} against the primary allocation and allocates them to members pro-rata — this can't be undone.`,
      [
        { text: 'Not yet', style: 'cancel' },
        {
          text: 'Execute buy',
          onPress: () => {
            void runAction(
              'execute',
              () => executeSyndicate(detail.id),
              'Pooled buy executed — units allocated to members',
            );
          },
        },
      ],
    );
  }, [detail, detailAsset, runAction, userId]);

  const handleDissolve = React.useCallback(() => {
    if (!detail || !userId) return;
    Alert.alert(
      'Dissolve this pool?',
      'Every member\u2019s commitment is refunded to their balance and the pool closes. This can\u2019t be undone.',
      [
        { text: 'Keep pool', style: 'cancel' },
        {
          text: 'Dissolve pool',
          style: 'destructive',
          onPress: () => {
            void runAction(
              'dissolve',
              () => dissolveSyndicate(detail.id),
              'Pool dissolved — commitments refunded',
            );
          },
        },
      ],
    );
  }, [detail, runAction, userId]);

  // ── Render ──────────────────────────────────────────────────────────

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.textSecondary} />
      </View>
    );
  }

  if (unavailable) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Pools aren\u2019t available yet</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
          Group-buy pools aren\u2019t supported by this backend yet.
        </Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Couldn\u2019t load pools</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{error}</Text>
        <AnimatedPressable
          onPress={() => void load('initial')}
          style={[styles.retryButton, { borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel="Retry loading pools"
        >
          <Text style={[styles.retryText, { color: colors.textPrimary }]}>Try again</Text>
        </AnimatedPressable>
      </View>
    );
  }

  if (selectedId) {
    return (
      <PoolDetail
        syndicate={detail}
        asset={detailAsset}
        loading={detailLoading}
        error={detailError}
        userId={userId}
        amountInput={amountInput}
        onAmountChange={setAmountInput}
        busy={busy}
        onBack={closeDetail}
        onOpenAsset={onOpenAsset}
        onContribute={handleContribute}
        onWithdraw={handleWithdraw}
        onExecute={handleExecute}
        onDissolve={handleDissolve}
        onRetry={() => void openDetail(selectedId)}
        colors={colors}
      />
    );
  }

  return (
    <ScrollView keyboardShouldPersistTaps="handled"
      style={styles.flex}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <AppRefreshControl refreshing={refreshing} onRefresh={() => void load('refresh')} tintColor={colors.textSecondary} />
      }
    >
      <Text style={[styles.sectionKicker, { color: colors.textMuted }]}>GROUP BUYS</Text>
      <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Pools</Text>
      <Text style={[styles.sectionSubtitle, { color: colors.textSecondary }]}>
        Members pool commitments to buy a co-own asset together. Commitments are
        locked once a pool is funded — every pool has a deadline that refunds
        them automatically if the buy doesn&apos;t settle.
      </Text>

      {pools.length === 0 ? (
        <View style={styles.emptyWrap}>
          <AppIcon concept="people" size="lg" color="textMuted" decorative />
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>No pools yet</Text>
          <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
            When someone opens a group buy for a co-own asset, it will appear here.
          </Text>
        </View>
      ) : (
        pools.map((pool) => {
          const asset = assetsById.get(pool.assetId);
          if (asset) {
            return (
              <SyndicateRow
                key={pool.id}
                syndicate={pool}
                asset={asset}
                viewerId={userId}
                formatGbp={formatCoOwnGbp}
                onPress={() => void openDetail(pool.id)}
              />
            );
          }
          // Asset not in the loaded catalogue — still openable; the detail
          // view resolves the asset itself.
          return (
            <AnimatedPressable
              key={pool.id}
              onPress={() => void openDetail(pool.id)}
              style={styles.fallbackRow}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`View ${pool.name} pool`}
            >
              <View style={[styles.fallbackThumb, { backgroundColor: colors.surfaceAlt }]}>
                <AppIcon concept="package" size="sm" color="textMuted" decorative />
              </View>
              <View style={styles.fallbackBody}>
                <Text style={[styles.fallbackName, { color: colors.textPrimary }]} numberOfLines={1}>
                  {pool.name}
                </Text>
                <Text style={[styles.fallbackMeta, { color: colors.textMuted }]} numberOfLines={1}>
                  {pool.members.length}/{pool.memberCap} members
                </Text>
              </View>
              <AppIcon concept="forward" size="sm" color="textMuted" decorative />
            </AnimatedPressable>
          );
        })
      )}
    </ScrollView>
  );
}

// ── Pool detail ────────────────────────────────────────────────────────

function PoolDetail({
  syndicate,
  asset,
  loading,
  error,
  userId,
  amountInput,
  onAmountChange,
  busy,
  onBack,
  onOpenAsset,
  onContribute,
  onWithdraw,
  onExecute,
  onDissolve,
  onRetry,
  colors,
}: {
  syndicate: Syndicate | null;
  asset: MarketCoOwnAsset | null;
  loading: boolean;
  error: string | null;
  userId: string | null;
  amountInput: string;
  onAmountChange: (value: string) => void;
  busy: 'contribute' | 'withdraw' | 'execute' | 'dissolve' | null;
  onBack: () => void;
  onOpenAsset?: (assetId: string) => void;
  onContribute: () => void;
  onWithdraw: () => void;
  onExecute: () => void;
  onDissolve: () => void;
  onRetry: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.textSecondary} />
      </View>
    );
  }
  if (error || !syndicate) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Pool unavailable</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>{error ?? 'This pool could not be loaded.'}</Text>
        <View style={styles.detailActionsRow}>
          <ActionButton label="Back to pools" variant="outline" onPress={onBack} disabled={false} colors={colors} />
          <ActionButton label="Try again" variant="primary" onPress={onRetry} disabled={false} colors={colors} />
        </View>
      </View>
    );
  }
  if (!asset) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>Asset unavailable</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]}>
          The asset this pool targets is no longer listed, so its funding math can&apos;t be shown.
        </Text>
        <View style={styles.detailActionsRow}>
          <ActionButton label="Back to pools" variant="outline" onPress={onBack} disabled={false} colors={colors} />
        </View>
      </View>
    );
  }

  const phase = syndicatePhase(syndicate, asset);
  const member = userId ? memberByUserId(syndicate, userId) : undefined;
  const pct = poolProgressPct(syndicate, asset);
  const pooled = pooledGbp(syndicate);
  const target = targetTotalGbp(syndicate, asset);
  const remaining = remainingGbp(syndicate, asset);
  const sharePct = member ? sharePctOfPool(member.contributionGbp, syndicate, asset) : null;
  const isOrganizer = userId != null && syndicate.organizerId === userId;
  const canContribute = phase === 'open' && userId != null;
  const canWithdraw = phase === 'open' && member != null && member.contributionGbp > 0;
  const canExecute = phase === 'funded' && isOrganizer;
  const canDissolve = phase === 'open' && isOrganizer;
  const lockCopy = deadlineCopy(syndicate, asset);
  const deadlinePassed = isDeadlinePassed(syndicate, asset);
  const amount = Number(amountInput);
  const contributionIssue = canContribute
    ? checkContribution(syndicate, asset, userId!, Number.isFinite(amount) ? amount : 0)
    : null;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={styles.flex} contentContainerStyle={styles.detailContent}>
      <AnimatedPressable
        onPress={onBack}
        style={styles.backRow}
        accessibilityRole="button"
        accessibilityLabel="Back to pools"
      >
        <AppIcon concept="back" size="sm" color="textSecondary" decorative />
        <Text style={[styles.backText, { color: colors.textSecondary }]}>Pools</Text>
      </AnimatedPressable>

      <View style={styles.detailHeader}>
        <View style={styles.detailTitleRow}>
          <Text style={[styles.detailTitle, { color: colors.textPrimary }]} numberOfLines={2}>
            {syndicate.name}
          </Text>
          <SyndicateStatusTag
            syndicate={syndicate}
            assetUnitPriceGbp={asset.unitPriceGbp}
            viewerIsMember={member != null}
          />
        </View>
        <Text style={[styles.detailMeta, { color: colors.textSecondary }]} numberOfLines={2}>
          Organized by @{syndicate.organizerUsername} · {syndicate.members.length}/{syndicate.memberCap} members
          {' · '}Opened {formatDeadline(syndicate.createdAt)}
        </Text>
      </View>

      {/* Target */}
      <View style={[styles.card, { borderColor: colors.border }]}>
        <Text style={[styles.cardLabel, { color: colors.textMuted }]}>TARGET</Text>
        <AnimatedPressable
          onPress={() => onOpenAsset?.(asset.id)}
          style={styles.targetRow}
          accessibilityRole="button"
          accessibilityLabel={`Open ${asset.title} market`}
        >
          <CachedImage
            uri={asset.imageUrl ?? ''}
            style={styles.targetThumb}
            contentFit="cover"
            focalPoint={getCategoryFocalPoint(asset.category)}
            downscaleWidth={128}
            emptyIcon="cube-outline"
          />
          <View style={styles.targetBody}>
            <Text style={[styles.targetTitle, { color: colors.textPrimary }]} numberOfLines={1}>
              {asset.title}
            </Text>
            <Text style={[styles.targetMeta, { color: colors.textMuted }]} numberOfLines={1}>
              {formatCoOwnGbp(asset.unitPriceGbp)} / unit · {syndicate.unitsTarget} units target
            </Text>
          </View>
          <AppIcon concept="forward" size="sm" color="textMuted" decorative />
        </AnimatedPressable>

        <View style={styles.meterBlock}>
          <View style={styles.meterHeader}>
            <Text style={[styles.meterText, { color: colors.textSecondary }]}>
              <Text style={{ color: colors.textPrimary }}>{formatCoOwnGbp(pooled)}</Text>
              {' pooled of '}
              <Text style={{ color: colors.textPrimary }}>{formatCoOwnGbp(target)}</Text>
            </Text>
            <Text style={[styles.meterPct, { color: colors.textMuted }]}>
              {phase === 'open' ? `${formatCoOwnGbp(remaining)} to go` : `${pct}% funded`}
            </Text>
          </View>
          <PoolMeter pct={pct} />
        </View>

        {phase === 'funded' && syndicate.fundedPriceGbp != null &&
          Math.abs(syndicate.fundedPriceGbp - asset.unitPriceGbp) > 0.005 ? (
          <Text style={[styles.driftNote, { color: colors.textSecondary }]}>
            Funded at {formatCoOwnGbp(syndicate.fundedPriceGbp)}/unit — the pooled buy fills at the
            then-current price ({formatCoOwnGbp(asset.unitPriceGbp)}/unit now), so unit counts can differ.
          </Text>
        ) : null}

        {lockCopy ? (
          <View style={styles.noteRow}>
            <AppIcon
              name={deadlinePassed ? 'clock' : 'info'}
              size="xs"
              color={deadlinePassed ? 'antiqueGold' : 'textMuted'}
              decorative
            />
            <Text style={[styles.noteText, { color: colors.textSecondary }]}>{lockCopy}</Text>
          </View>
        ) : null}

        {phase === 'executed' ? (
          <Text style={[styles.phaseNote, { color: colors.textSecondary }]}>
            The pooled buy executed and units were allocated pro-rata.
          </Text>
        ) : null}
        {phase === 'dissolved' ? (
          <Text style={[styles.phaseNote, { color: colors.textSecondary }]}>
            This pool was dissolved and commitments returned.
          </Text>
        ) : null}
      </View>

      {/* Your position + actions */}
      {(canContribute || member || canExecute || canDissolve) && (
        <View style={[styles.card, { borderColor: colors.border }]}>
          <Text style={[styles.cardLabel, { color: colors.textMuted }]}>
            {phase === 'open' ? (member ? 'YOUR POSITION' : 'JOIN THE POOL') : 'POOL STATUS'}
          </Text>
          {member ? (
            <Text style={[styles.positionLine, { color: colors.textSecondary }]}>
              <Text style={{ color: colors.textPrimary }}>{formatCoOwnGbp(member.contributionGbp)}</Text>
              {' committed'}
              {sharePct != null ? ` · ${formatRatePercent(sharePct / 100, 1)} of the pooled buy` : ''}
            </Text>
          ) : null}

          {canContribute ? (
            <View style={styles.composer}>
              <TextInput
                value={amountInput}
                onChangeText={onAmountChange}
                placeholder={`Amount (min ${formatCoOwnGbp(syndicate.minContributionGbp)})`}
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                style={[styles.amountInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                accessibilityLabel="Contribution amount in GBP"
              />
              {amountInput.length > 0 && contributionIssue ? (
                <Text style={[styles.issueText, { color: colors.textSecondary }]}>
                  {contributionIssue === 'below_min'
                    ? `Minimum is ${formatCoOwnGbp(syndicate.minContributionGbp)}`
                    : contributionIssue === 'above_max'
                      ? `Max per member is ${formatCoOwnGbp(syndicate.maxContributionGbp)}`
                      : contributionIssue === 'member_cap'
                        ? 'Member cap reached'
                        : contributionIssue === 'over_remaining'
                          ? `Only ${formatCoOwnGbp(remaining)} left to fund`
                          : 'Pool is closed'}
                </Text>
              ) : null}
              <ActionButton
                label={busy === 'contribute' ? 'Committing…' : member ? 'Add to commitment' : 'Join pool'}
                variant="primary"
                onPress={onContribute}
                disabled={busy != null || !Number.isFinite(amount) || amount <= 0 || contributionIssue != null}
                colors={colors}
              />
            </View>
          ) : null}

          <View style={styles.actionStack}>
            {canExecute ? (
              <ActionButton
                label={busy === 'execute' ? 'Executing…' : 'Execute pooled buy'}
                variant="primary"
                onPress={onExecute}
                disabled={busy != null}
                colors={colors}
              />
            ) : null}
            {canWithdraw ? (
              <ActionButton
                label={busy === 'withdraw' ? 'Withdrawing…' : `Withdraw ${formatCoOwnGbp(member!.contributionGbp)}`}
                variant="outline"
                onPress={onWithdraw}
                disabled={busy != null}
                colors={colors}
              />
            ) : null}
            {canDissolve ? (
              <ActionButton
                label={busy === 'dissolve' ? 'Dissolving…' : 'Dissolve pool — refund all'}
                variant="danger"
                onPress={onDissolve}
                disabled={busy != null}
                colors={colors}
              />
            ) : null}
            {!userId ? (
              <Text style={[styles.guestNote, { color: colors.textMuted }]}>
                Sign in to join or manage pools.
              </Text>
            ) : null}
          </View>

        </View>
      )}

      {/* Members */}
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
          MEMBERS · {syndicate.members.length} OF {syndicate.memberCap}
        </Text>
        <MemberList syndicate={syndicate} asset={asset} viewerId={userId} formatGbp={formatCoOwnGbp} />
      </View>

      {/* Order history */}
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>ORDER HISTORY</Text>
        <ExecutionList syndicate={syndicate} formatGbp={formatCoOwnGbp} />
      </View>

      {syndicate.termsNote ? (
        <View style={[styles.noteRow, styles.termsRow]}>
          <AppIcon name="document" size="xs" color="textMuted" decorative />
          <Text style={[styles.noteText, { color: colors.textSecondary }]}>
            <Text style={{ color: colors.textPrimary }}>Pool terms — </Text>
            {syndicate.termsNote}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.footnote, { color: colors.textMuted }]}>
        Commitments debit your 1ZE balance and are released on withdrawal, on
        dissolve, or as unspent share after the pooled buy settles. Capital at risk.
      </Text>
    </ScrollView>
  );
}

function ActionButton({
  label,
  variant,
  onPress,
  disabled,
  colors,
}: {
  label: string;
  variant: 'primary' | 'outline' | 'danger';
  onPress: () => void;
  disabled: boolean;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const bg =
    variant === 'primary'
      ? colors.brand
      : colors.surfaceAlt;
  const fg =
    variant === 'primary'
      ? colors.textInverse
      : variant === 'danger'
        ? colors.dangerText
        : colors.textPrimary;
  const borderColor =
    variant === 'outline' ? colors.border : variant === 'danger' ? colors.dangerBorder : 'transparent';
  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.actionButton,
        { backgroundColor: bg, borderColor },
        disabled ? styles.actionButtonDisabled : null,
      ]}
      activeOpacity={disabled ? 1 : 0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Text style={[styles.actionButtonText, { color: fg }]}>{label}</Text>
    </AnimatedPressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.xl,
    gap: Space.sm,
  },
  listContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
    paddingBottom: Space.xxl,
  },
  sectionKicker: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
  },
  sectionTitle: {
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    marginTop: Space.xxs,
  },
  sectionSubtitle: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    marginTop: Space.xs,
    marginBottom: Space.md,
  },
  emptyWrap: {
    alignItems: 'center',
    paddingVertical: Space.xxl,
    gap: Space.sm,
  },
  emptyTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  emptyBody: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Space.sm,
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm,
  },
  retryText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  fallbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.smPlus,
    minHeight: Control.row,
  },
  fallbackThumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackBody: { flex: 1, minWidth: 0, gap: Space.xxs },
  fallbackName: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  fallbackMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  detailContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: Space.xxl,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    minHeight: Control.row,
    alignSelf: 'flex-start',
  },
  backText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  detailHeader: { marginTop: Space.sm, marginBottom: Space.md, gap: Space.xs },
  detailTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  detailTitle: {
    flex: 1,
    fontSize: TypographyV2.screenTitle.size,
    lineHeight: TypographyV2.screenTitle.lineHeight,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
  },
  detailMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  card: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: Radius.lg,
    padding: Space.md,
    marginBottom: Space.md,
    gap: Space.sm,
  },
  cardLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.xxs,
  },
  targetThumb: {
    width: 64,
    height: 64,
    borderRadius: Radius.md,
  },
  targetBody: { flex: 1, minWidth: 0, gap: Space.xxs },
  targetTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  targetMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  meterBlock: { marginTop: Space.xs, gap: Space.xs },
  meterHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  meterText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    flexShrink: 1,
  },
  meterPct: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  driftNote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  noteRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs,
    marginTop: Space.xxs,
  },
  noteText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  phaseNote: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    marginTop: Space.xxs,
  },
  positionLine: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
  },
  composer: { gap: Space.sm, marginTop: Space.xs },
  amountInput: {
    borderWidth: Stroke.standard,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
  },
  issueText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  actionStack: { gap: Space.sm, marginTop: Space.xs },
  actionButton: {
    minHeight: Control.row,
    borderRadius: Radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Space.md,
  },
  actionButtonText: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
  },
  actionButtonDisabled: { opacity: 0.5 },
  guestNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    textAlign: 'center',
    marginTop: Space.xxs,
  },
  detailActionsRow: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.sm,
  },
  section: { marginTop: Space.md },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    marginBottom: Space.xs,
  },
  termsRow: { marginTop: Space.sm },
  footnote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.lg,
  },
});

export default SyndicatePoolsPanel;
