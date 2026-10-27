/**
 * SyndicatePoolDetailScreen — one group-buy pool (web parity:
 * /co-own/pools/[id]). Target asset card, funding meter, members and the
 * pool's order history; the composer rail from web lands here as a section —
 * contribution composer + withdraw for members of an open pool.
 *
 * Money mutations carry idempotency keys minted once per attempt (TradeScreen
 * reserve pattern): a retried commit replays as a no-op on the backend rather
 * than a double commitment.
 *
 * Honesty posture: a 404 on the syndicate routes throws
 * SyndicatesUnavailableError and the whole screen degrades to the honest
 * "aren't available yet" state. The executions list endpoint is optional — a
 * miss falls back to the executions embedded in the pool payload (still real
 * data, never fabricated).
 */

import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { RouteProp, useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import {
  fetchSyndicateById,
  fetchCoOwnAssetById,
  listSyndicateExecutions,
  contributeToSyndicate,
  withdrawFromSyndicate,
  executeSyndicate,
  SyndicatesUnavailableError,
  type MarketCoOwnAsset,
  type Syndicate,
  type SyndicateExecution,
} from '../services/marketApi';
import { parseApiError } from '../lib/apiClient';
import { createStableId } from '../utils/createStableId';
import { sanitizeDecimalInput } from '../utils/currencyAuthoringFlows';
import { formatRatePercent } from '../utils/currency';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useToast } from '../context/ToastContext';
import { useConnectivity } from '../hooks/useConnectivity';
import { Radius, Space, Stroke, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { AppIcon } from '../components/common/AppIcon';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { FlagshipScreen, FlagshipHeader, SkeletonBlock } from '../components/flagship';
import { CoOwnStateCanvas, CoOwnOfflineBanner } from '../components/coown';
import { MemberList } from '../components/coown/syndicate/MemberList';
import { PoolMeter } from '../components/coown/syndicate/PoolMeter';
import { SyndicateStatusTag } from '../components/coown/syndicate/SyndicateStatusTag';
import { ExecutionList } from '../components/coown/syndicate/ExecutionList';
import {
  checkContribution,
  isMemberCapReached,
  memberByUserId,
  pooledGbp,
  poolProgressPct,
  remainingGbp,
  sharePctOfPool,
  syndicatePhase,
  targetTotalGbp,
  unitsForContribution,
  type SyndicateContributionIssue,
  type SyndicatePhase,
} from '../components/coown/syndicate/syndicateDomain';
import { getCategoryFocalPoint } from '../utils/media';
import { haptics } from '../utils/haptics';
import { readerLocale } from '../utils/readerLocale';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'SyndicatePoolDetail'>;

const PHASE_LINE: Record<SyndicatePhase, string | null> = {
  open: null,
  funded: 'The pool is fully funded — the pooled buy is queued for settlement.',
  executed: 'The pooled buy executed and units were allocated pro-rata.',
  dissolved: 'This pool was dissolved and contributions returned.',
};

function formatOpened(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

function parseAmountGbp(raw: string): number | null {
  const n = Number(raw);
  return raw.trim() !== '' && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function DetailSkeleton() {
  return (
    <View style={styles.skeletonWrap} accessibilityLiveRegion="polite" accessibilityLabel="Loading pool">
      <SkeletonBlock width="50%" height={16} radius={4} />
      <View style={styles.skeletonTarget}>
        <SkeletonBlock width={72} height={72} radius={8} />
        <View style={styles.skeletonBody}>
          <SkeletonBlock width="70%" height={14} radius={4} />
          <SkeletonBlock width="45%" height={10} radius={4} />
        </View>
      </View>
      <SkeletonBlock width="100%" height={6} radius={3} />
      <SkeletonBlock width="85%" height={12} radius={4} />
      <SkeletonBlock width="60%" height={12} radius={4} />
    </View>
  );
}

export default function SyndicatePoolDetailScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const syndicateId = route.params?.syndicateId;
  const currentUser = useStore((state) => state.currentUser);
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();
  const viewerId = currentUser?.id ?? null;

  const [syndicate, setSyndicate] = React.useState<Syndicate | null>(null);
  const [asset, setAsset] = React.useState<MarketCoOwnAsset | null>(null);
  const [executions, setExecutions] = React.useState<SyndicateExecution[] | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isUnavailable, setIsUnavailable] = React.useState(false);
  const [isError, setIsError] = React.useState(false);

  // Composer state — amount authoring + the two money mutations.
  const [amountRaw, setAmountRaw] = React.useState('');
  const [amountTouched, setAmountTouched] = React.useState(false);
  const [isCommitting, setIsCommitting] = React.useState(false);
  const [confirmingWithdraw, setConfirmingWithdraw] = React.useState(false);
  const [isWithdrawing, setIsWithdrawing] = React.useState(false);
  const [isExecuting, setIsExecuting] = React.useState(false);
  // One stable key per attempt — reused across retries so a retry is a
  // backend no-op, cleared when the attempt settles successfully.
  const contributeKeyRef = React.useRef<string | null>(null);
  const withdrawKeyRef = React.useRef<string | null>(null);
  const mountedRef = React.useRef(true);
  const epochRef = React.useRef(0);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const load = React.useCallback(() => {
    if (!syndicateId) {
      setIsLoading(false);
      setIsError(true);
      return () => {};
    }
    const epoch = ++epochRef.current;
    setIsError(false);
    let cancelled = false;

    fetchSyndicateById(syndicateId)
      .then(async (pool) => {
        const [assetResult, executionsResult] = await Promise.all([
          fetchCoOwnAssetById(pool.assetId),
          // Optional sub-endpoint — a miss falls back to the executions
          // embedded in the pool payload below.
          listSyndicateExecutions(pool.id, { limit: 50 }).catch(() => null),
        ]);
        if (cancelled || !mountedRef.current || epoch !== epochRef.current) return;
        setSyndicate(pool);
        setAsset(assetResult);
        setExecutions(executionsResult);
        setIsUnavailable(false);
      })
      .catch((error) => {
        if (cancelled || !mountedRef.current || epoch !== epochRef.current) return;
        if (error instanceof SyndicatesUnavailableError) {
          setIsUnavailable(true);
        } else {
          setIsError(true);
        }
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && epoch === epochRef.current) {
          setIsLoading(false);
        }
      });

    return () => { cancelled = true; };
  }, [syndicateId]);

  useFocusEffect(
    React.useCallback(() => {
      return load();
    }, [load]),
  );

  const formatGbp = React.useCallback(
    (valueGbp: number) => formatFromFiat(valueGbp, 'GBP', { displayMode: 'fiat', fiatFractionDigits: 2 }),
    [formatFromFiat],
  );

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate('SyndicatePools');
  }, [navigation]);

  // Derived pool state — all math lives in syndicateDomain, the same pure
  // layer the rows and tags read.
  const member = syndicate && viewerId != null ? memberByUserId(syndicate, viewerId) : undefined;
  const phase = syndicate && asset ? syndicatePhase(syndicate, asset) : null;
  const cappedOut = syndicate ? isMemberCapReached(syndicate) && member == null : false;
  const headroom = syndicate ? Math.max(0, syndicate.maxContributionGbp - (member?.contributionGbp ?? 0)) : 0;
  const remaining = syndicate && asset ? remainingGbp(syndicate, asset) : 0;
  const amountGbp = parseAmountGbp(amountRaw);

  const contributionIssue = React.useMemo<SyndicateContributionIssue | null>(() => {
    if (!syndicate || !asset || phase !== 'open' || cappedOut) return null;
    if (amountGbp == null) return null;
    return checkContribution(syndicate, asset, viewerId ?? '', amountGbp);
  }, [syndicate, asset, phase, cappedOut, amountGbp, viewerId]);

  const issueText = React.useMemo(() => {
    if (!syndicate) return null;
    switch (contributionIssue) {
      case 'below_min':
        return `Minimum contribution is ${formatGbp(syndicate.minContributionGbp)}`;
      case 'above_max':
        return `Your total commitment can't exceed ${formatGbp(syndicate.maxContributionGbp)} — you can add up to ${formatGbp(headroom)}`;
      case 'over_remaining':
        return `Only ${formatGbp(remaining)} left to fund`;
      case 'pool_closed':
        return 'This pool is no longer accepting funds.';
      case 'member_cap':
        return 'This pool has reached its member cap.';
      default:
        return null;
    }
  }, [contributionIssue, syndicate, formatGbp, headroom, remaining]);

  const applyPoolUpdate = React.useCallback((next: Syndicate) => {
    // Mutation responses return the whole pool — members, executions and
    // status all refresh from the server's record.
    setSyndicate(next);
    setExecutions(next.executions);
  }, []);

  const handleCommit = React.useCallback(async () => {
    if (!viewerId) {
      // Auth is requested at the point of funding — not at the point of
      // reading. Guests land on the auth flow, same gate as bids and buys.
      navigation.navigate('AuthLanding');
      return;
    }
    if (!syndicate || amountGbp == null || contributionIssue != null) {
      setAmountTouched(true);
      return;
    }
    setIsCommitting(true);
    if (!contributeKeyRef.current) {
      contributeKeyRef.current = createStableId('poolcontrib');
    }
    const idempotencyKey = contributeKeyRef.current;
    try {
      const result = await contributeToSyndicate(syndicate.id, amountGbp, idempotencyKey);
      contributeKeyRef.current = null;
      applyPoolUpdate(result.syndicate);
      setAmountRaw('');
      setAmountTouched(false);
      haptics.success();
      show(
        result.funded
          ? 'Committed — the pool is fully funded'
          : 'Contribution committed',
        'success',
      );
    } catch (error) {
      if (error instanceof SyndicatesUnavailableError) {
        setIsUnavailable(true);
      } else {
        haptics.error();
        show(parseApiError(error, 'Contribution failed').message, 'error');
      }
    } finally {
      setIsCommitting(false);
    }
  }, [syndicate, amountGbp, contributionIssue, viewerId, navigation, applyPoolUpdate, show]);

  const handleWithdraw = React.useCallback(async () => {
    if (!syndicate || !member) return;
    setIsWithdrawing(true);
    if (!withdrawKeyRef.current) {
      withdrawKeyRef.current = createStableId('poolwithdraw');
    }
    const idempotencyKey = withdrawKeyRef.current;
    try {
      const next = await withdrawFromSyndicate(syndicate.id, member.contributionGbp, idempotencyKey);
      withdrawKeyRef.current = null;
      applyPoolUpdate(next);
      setConfirmingWithdraw(false);
      haptics.success();
      show('Commitment withdrawn', 'success');
    } catch (error) {
      setConfirmingWithdraw(false);
      if (error instanceof SyndicatesUnavailableError) {
        setIsUnavailable(true);
      } else {
        haptics.error();
        show(parseApiError(error, 'Withdrawal failed').message, 'error');
      }
    } finally {
      setIsWithdrawing(false);
    }
  }, [syndicate, member, applyPoolUpdate, show]);

  const handleExecute = React.useCallback(async () => {
    if (!syndicate || isExecuting) return;
    setIsExecuting(true);
    try {
      const next = await executeSyndicate(syndicate.id);
      applyPoolUpdate(next);
      haptics.success();
      show('Pooled buy executed — units allocated to members', 'success');
    } catch (error) {
      if (error instanceof SyndicatesUnavailableError) {
        setIsUnavailable(true);
      } else {
        haptics.error();
        show(parseApiError(error, 'Execution failed').message, 'error');
      }
    } finally {
      setIsExecuting(false);
    }
  }, [syndicate, isExecuting, applyPoolUpdate, show]);

  const header = (
    <FlagshipHeader
      title={syndicate?.name ?? 'Pool'}
      onBack={handleBack}
    />
  );

  // ── Honest states ──────────────────────────────────────────────────────

  if (isLoading) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <DetailSkeleton />
      </FlagshipScreen>
    );
  }

  if (isUnavailable) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="unavailable"
            title="Pools aren't available yet"
            subtitle="Group-buy pools ship once the backend connection lands."
            actionLabel="Back to pools"
            onAction={() => navigation.navigate('SyndicatePools')}
          />
        </View>
      </FlagshipScreen>
    );
  }

  if (isError) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="error"
            title="Pool unavailable"
            subtitle="We couldn't load this pool. Check your connection and try again."
            actionLabel="Retry"
            onAction={() => {
              setIsLoading(true);
              load();
            }}
          />
        </View>
      </FlagshipScreen>
    );
  }

  if (!syndicate || !asset) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
        <View style={styles.canvasWrap}>
          <CoOwnStateCanvas
            variant="empty"
            title="Pool not found"
            subtitle="This pool may have closed, or the link is out of date."
            actionLabel="All pools"
            onAction={() => navigation.navigate('SyndicatePools')}
          />
        </View>
      </FlagshipScreen>
    );
  }

  const pooled = pooledGbp(syndicate);
  const target = targetTotalGbp(syndicate, asset);
  const pct = poolProgressPct(syndicate, asset);
  const phaseLine = phase ? PHASE_LINE[phase] : null;
  const sharePct = member ? sharePctOfPool(member.contributionGbp, syndicate, asset) : null;
  const preview = amountGbp != null && amountGbp > 0 && contributionIssue == null;
  const renderSyndicate: Syndicate = executions != null ? { ...syndicate, executions } : syndicate;
  const canWithdraw = phase === 'open' && member != null;

  return (
    <FlagshipScreen header={header} scrollEnabled={false} contentStyle={styles.canvasContent}>
      <CoOwnOfflineBanner isOffline={isOffline} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Meta line — status, organizer, members, opened. */}
        <View style={styles.metaRow}>
          <SyndicateStatusTag
            syndicate={syndicate}
            assetUnitPriceGbp={asset.unitPriceGbp}
            viewerIsMember={member != null}
          />
          <Text style={[styles.metaText, { color: colors.textSecondary }]} numberOfLines={1}>
            · @{syndicate.organizerUsername} · {syndicate.members.length}/{syndicate.memberCap} members
            {formatOpened(syndicate.createdAt) ? ` · Opened ${formatOpened(syndicate.createdAt)}` : ''}
          </Text>
        </View>

        {/* Target — the buy this pool is raising toward. */}
        <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Target</Text>
        <AnimatedPressable
          onPress={() => navigation.navigate('AssetDetail', { assetId: asset.id })}
          accessibilityRole="button"
          accessibilityLabel={`Open ${asset.title} market`}
          scaleValue={0.98}
          hapticFeedback="light"
          style={styles.targetRow}
        >
          <CachedImage
            uri={asset.imageUrl ?? ''}
            style={styles.targetThumb}
            contentFit="cover"
            focalPoint={getCategoryFocalPoint(asset.category ?? asset.title)}
            downscaleWidth={144}
            emptyIcon="cube-outline"
          />
          <View style={styles.targetBody}>
            <Text style={[styles.targetTitle, { color: colors.textPrimary }]} numberOfLines={2}>
              {asset.title}
            </Text>
            <Text style={[styles.targetMeta, { color: colors.textMuted }]} numberOfLines={1}>
              {formatGbp(asset.unitPriceGbp)} / unit
            </Text>
          </View>
          <AppIcon concept="forward" size="sm" color="textMuted" decorative />
        </AnimatedPressable>

        <View style={[styles.fundingBlock, { borderTopColor: colors.borderSubtle }]}>
          <Text style={[styles.fundingLine, { color: colors.textSecondary }]}>
            <Text style={[styles.fundingStrong, { color: colors.textPrimary }]}>{formatGbp(pooled)}</Text>
            {' pooled of '}
            {formatGbp(target)}
            {' · '}
            {syndicate.unitsTarget} units
          </Text>
          <Text style={[styles.fundingAside, { color: colors.textMuted }]}>
            {phase === 'open' ? `${formatGbp(remaining)} to go` : `${pct}% funded`}
          </Text>
          <View style={styles.meterWrap}>
            <PoolMeter pct={pct} />
          </View>
          {phaseLine ? (
            <Text style={[styles.phaseLine, { color: colors.textSecondary }]}>{phaseLine}</Text>
          ) : null}
        </View>

        {/* Composer — the join/commit surface. Every non-open phase
            degrades to a quiet notice; guests get sent to auth on commit. */}
        <View style={[styles.composerBlock, { borderTopColor: colors.borderSubtle, backgroundColor: colors.surfaceAlt }]}>
          <Text style={[styles.composerTitle, { color: colors.textMuted }]}>
            {phase === 'open' ? (member ? 'Your position' : 'Join the pool') : 'Pool status'}
          </Text>
          {member ? (
            <Text style={[styles.positionLine, { color: colors.textSecondary }]}>
              <Text style={[styles.fundingStrong, { color: colors.textPrimary }]}>{formatGbp(member.contributionGbp)}</Text>
              {' committed · '}
              {sharePct != null ? formatRatePercent(sharePct / 100, 1) : ''} of the pooled buy
            </Text>
          ) : null}

          {phase === 'executed' ? (
            <Text style={[styles.phaseNotice, { color: colors.textSecondary }]}>
              Buy executed — {syndicate.unitsTarget} units allocated to members pro-rata.
            </Text>
          ) : phase === 'dissolved' ? (
            <Text style={[styles.phaseNotice, { color: colors.textSecondary }]}>
              This pool was dissolved and contributions returned.
            </Text>
          ) : phase === 'funded' ? (
            <>
              <Text style={[styles.phaseNotice, { color: colors.textSecondary }]}>
                Pool fully funded — the pooled buy is queued for settlement.
              </Text>
              {syndicate.organizerId === viewerId ? (
                <AppButton
                  title="Execute the pooled buy"
                  onPress={() => void handleExecute()}
                  loading={isExecuting}
                  variant="primary"
                  size="lg"
                  style={styles.commitButton}
                  accessibilityLabel="Execute the pooled buy"
                />
              ) : null}
            </>
          ) : cappedOut ? (
            <Text style={[styles.phaseNotice, { color: colors.textSecondary }]}>
              Member cap reached — this pool isn't taking new members.
            </Text>
          ) : phase === 'open' ? (
            <>
              <AppInput
                label="Your contribution"
                value={amountRaw}
                onChangeText={(v) => setAmountRaw(sanitizeDecimalInput(v))}
                onBlur={() => setAmountTouched(true)}
                placeholder={syndicate.minContributionGbp.toFixed(2)}
                keyboardType="decimal-pad"
                errorText={amountTouched && contributionIssue != null && amountGbp != null ? issueText ?? undefined : undefined}
                helperText={`${formatGbp(syndicate.minContributionGbp)}–${formatGbp(syndicate.maxContributionGbp)} per member${member ? ` · ${formatGbp(headroom)} headroom left` : ''}`}
              />
              {preview ? (
                <Text style={[styles.previewLine, { color: colors.textSecondary }]}>
                  Your share: <Text style={[styles.fundingStrong, { color: colors.textPrimary }]}>{formatRatePercent(sharePctOfPool(amountGbp, syndicate, asset) / 100, 1)}</Text>
                  {' · ≈'}{unitsForContribution(amountGbp, asset).toFixed(2)} units
                  {member ? ` · total ${formatGbp(member.contributionGbp + amountGbp)}` : ''}
                </Text>
              ) : null}
              <AppButton
                title={viewerId == null ? 'Sign in to join' : member ? 'Add funds' : 'Join this pool'}
                onPress={() => void handleCommit()}
                disabled={amountGbp == null && viewerId != null}
                loading={isCommitting}
                variant="primary"
                size="lg"
                style={styles.commitButton}
                accessibilityLabel={member ? 'Add funds to this pool' : 'Join this pool'}
              />
            </>
          ) : null}

          {canWithdraw ? (
            <AppButton
              title={`Withdraw ${formatGbp(member?.contributionGbp ?? 0)}`}
              onPress={() => setConfirmingWithdraw(true)}
              variant="secondary"
              size="md"
              style={styles.withdrawButton}
              accessibilityLabel={`Withdraw your ${formatGbp(member.contributionGbp)} commitment`}
            />
          ) : null}
        </View>

        {syndicate.termsNote ? (
          <View style={styles.termsBlock}>
            <AppIcon name="document-text-outline" size="xs" color="textMuted" decorative />
            <Text style={[styles.termsText, { color: colors.textSecondary }]}>
              <Text style={[styles.fundingStrong, { color: colors.textPrimary }]}>Pool terms — </Text>
              {syndicate.termsNote}
            </Text>
          </View>
        ) : null}

        {/* Members — organizer first, then by commitment. */}
        <View style={[styles.section, { borderTopColor: colors.borderSubtle }]}>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, styles.sectionTitleFlush, { color: colors.textMuted }]}>Members</Text>
            <Text style={[styles.sectionCount, { color: colors.textMuted }]}>
              {syndicate.members.length} of {syndicate.memberCap}
            </Text>
          </View>
          <MemberList syndicate={syndicate} asset={asset} viewerId={viewerId} formatGbp={formatGbp} />
        </View>

        {/* Order history — contributions, executions and milestones. */}
        <View style={[styles.section, { borderTopColor: colors.borderSubtle }]}>
          <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>Order history</Text>
          <ExecutionList syndicate={renderSyndicate} formatGbp={formatGbp} />
        </View>

        <Text style={[styles.riskNote, { color: colors.textMuted }]}>
          Commitments are pooled in GBP and used only to buy the target units. Capital at risk.
        </Text>
      </ScrollView>

      <ConfirmationSheet
        visible={confirmingWithdraw}
        onDismiss={() => setConfirmingWithdraw(false)}
        title="Withdraw commitment?"
        message={member ? `Your ${formatGbp(member.contributionGbp)} commitment is released and you leave the pool. You can rejoin while it stays open.` : undefined}
        confirmLabel="Withdraw"
        cancelLabel="Keep pool"
        onConfirm={() => void handleWithdraw()}
        busy={isWithdrawing}
      />
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({
  canvasContent: {
    paddingHorizontal: 0,
    paddingTop: 0,
  },
  canvasWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.xxl,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    paddingTop: Space.sm,
    paddingBottom: Space.md,
  },
  metaText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  sectionTitle: {
    paddingBottom: Space.sm,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  sectionTitleFlush: {
    paddingBottom: 0,
  },
  targetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    paddingVertical: Space.xs,
  },
  targetThumb: {
    width: 72,
    height: 72,
    borderRadius: Radius.md,
  },
  targetBody: {
    flex: 1,
    minWidth: 0,
    gap: Space.xs / 2,
  },
  targetTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
  },
  targetMeta: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  fundingBlock: {
    borderTopWidth: Stroke.hairline,
    paddingTop: Space.md,
    marginTop: Space.sm,
    gap: Space.xs,
  },
  fundingLine: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  fundingStrong: {
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    fontVariant: ['tabular-nums'],
  },
  fundingAside: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  meterWrap: {
    paddingVertical: Space.xs,
  },
  phaseLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  composerBlock: {
    borderTopWidth: Stroke.hairline,
    marginTop: Space.lg,
    paddingTop: Space.md,
    paddingHorizontal: Space.md,
    marginHorizontal: -Space.md,
    paddingBottom: Space.lg,
    gap: Space.sm,
  },
  composerTitle: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
  },
  positionLine: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  phaseNotice: {
    paddingVertical: Space.xs,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  previewLine: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  commitButton: {
    marginTop: Space.xs,
  },
  withdrawButton: {
    marginTop: Space.xs,
  },
  termsBlock: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.xs + 2,
    paddingTop: Space.md,
  },
  termsText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  section: {
    borderTopWidth: Stroke.hairline,
    marginTop: Space.lg,
    paddingTop: Space.md,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingBottom: Space.sm,
  },
  sectionCount: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  riskNote: {
    paddingTop: Space.lg,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
  },
  skeletonWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    gap: Space.md,
  },
  skeletonTarget: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
  },
  skeletonBody: {
    flex: 1,
    gap: Space.xs,
  },
});
