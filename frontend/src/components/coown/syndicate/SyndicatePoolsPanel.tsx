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
 *
 * Composition (2026-12-15 visual rebuild): the funding story is the
 * dominant object in both modes — the row leads with its numbers + meter,
 * the detail opens on a flat funding hero (no bordered 'TARGET' card);
 * sections are hairline-separated, not stacked grey panels. The members
 * privacy projection is visible grammar: a withheld roster (aggregate-only
 * public read) marks the section with a lock and renders no rows, so the
 * pool-level view is never mistaken for — or defaulted to — an empty
 * roster. REA grounding: neither reference APK ships a group-buy pool
 * (REA 2026-12-15 — Robinhood's JADX class inventory unreadable; Coinbase
 * complete at 39,748 classes, zero pool/vault/contribution classes), so
 * composition follows this repo's decoded reference row contracts and
 * Design.md's dominant-object rule rather than a copied pool screen.
 */
import React from 'react';
import {
  ActivityIndicator,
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
import { TypographyV2, MAX_FONT_SCALE } from '../../../theme/typography.v2';
import { Control, LetterSpacing, Radius, RowGeometry, Space, Stroke, ThumbSize } from '../../../theme/designTokens';
import { useToast } from '../../../context/ToastContext';
import { useConfirmation } from '../../../hooks/useConfirmation';
import { getAccountScope } from '../../../lib/accountScope';
import { parseApiError } from '../../../lib/apiClient';
import { coOwnComplianceRecovery } from '../../../utils/coOwnComplianceDenials';
import { createStableId } from '../../../utils/createStableId';
import { getCategoryFocalPoint } from '../../../utils/media';
import { formatCoOwnGbp, formatRatePercent } from '../../../utils/currency';
import { readerLocale } from '../../../utils/readerLocale';
import { useAppTranslation } from '../../../i18n/useAppTranslation';
import {
  peekContributionIntent,
  runSyndicateContribution,
  type SyndicateContributionAction,
  type SyndicateContributionIntent,
} from '../../../services/syndicateContributionAttempt';
import {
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
  isSyndicateNotOpenError,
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
function deadlineCopy(syndicate: Syndicate, asset: MarketCoOwnAsset, t: AppTFunction): string | null {
  if (syndicate.status !== 'open') return null;
  const phase = syndicatePhase(syndicate, asset);
  const deadlineIso = activeDeadlineIso(syndicate, asset);
  const deadline = deadlineIso ? formatDeadline(deadlineIso) : null;
  if (phase === 'funded') {
    return deadline
      ? t('pools.deadline.fundedWithDeadline', { deadline })
      : t('pools.deadline.funded');
  }
  return deadline
    ? t('pools.deadline.openWithDeadline', { deadline })
    : null;
}

type AppTFunction = ReturnType<typeof useAppTranslation>['t'];

export function SyndicatePoolsPanel({
  userId,
  onOpenAsset,
  onVerifyIdentity,
}: {
  userId: string | null;
  onOpenAsset?: (assetId: string) => void;
  /** Routes a self-resolvable KYC-family contribution denial to the
   * identity verification flow — the recovery the denial's code names
   * (coOwnComplianceDenials). Optional: hosts without the route show the
   * honest reason without an action. */
  onVerifyIdentity?: () => void;
}) {
  const { colors } = useAppTheme();
  const { show } = useToast();
  const { t } = useAppTranslation('coOwn');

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
  // P1 — the persisted contribution intent for the open pool, when one is
  // unresolved (submitted, response lost, or resolved-but-ambiguous). Drives
  // the composer's confirming/check-result row and the restored amount.
  const [pendingIntent, setPendingIntent] = React.useState<SyndicateContributionIntent | null>(null);
  const [resolvingIntent, setResolvingIntent] = React.useState(false);
  // Every money-moving confirmation on this panel goes through one surface.
  const confirmation = useConfirmation();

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
        setError(err instanceof Error ? err.message : t('pools.errors.loadPools'));
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [t]);

  React.useEffect(() => {
    void load('initial');
  }, [load]);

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

  /**
   * One contribution attempt through the persisted-intent lifecycle
   * (services/syndicateContributionAttempt.ts). The key belongs to the
   * intent: a retry, or a cold start, replays the SAME key — so a
   * response lost after commit can never debit the escrow twice, and an
   * ambiguous outcome is never told as a failure or a success. The typed
   * amount is cleared only on a confirmed commit.
   */
  const runContribution = React.useCallback(async (
    syndicateId: string,
    action: SyndicateContributionAction,
  ) => {
    const scope = getAccountScope();
    setBusy('contribute');
    if (action.kind === 'resolve') setResolvingIntent(true);
    try {
      const outcome = await runSyndicateContribution(scope, { syndicateId }, action);
      switch (outcome.status) {
        case 'confirmed':
          setPendingIntent(null);
          // Confirmed commit — now, and only now, the amount is consumed.
          setAmountInput('');
          show(
            outcome.funded ? t('pools.contribute.recordedFunded') : t('pools.contribute.recorded'),
            'success',
          );
          await refreshDetail();
          await load('refresh');
          break;
        case 'rejected': {
          // Definite: the server proved no commitment exists for this key.
          // The amount stays so the person can correct it; the next tap
          // starts a fresh intent.
          setPendingIntent(null);
          const denial = parseApiError(outcome.error, t('pools.errors.contributeFallback'));
          // A self-resolvable compliance denial carries its recovery
          // instead of being a dead-end reason — the machine CODE decides,
          // never the prose (coOwnComplianceDenials): the KYC family
          // routes to identity verification; the disclosure denial routes
          // to the pool's asset, where the disclosure accept flow lives.
          // Halt / exit / sanctions / jurisdiction / limit denials have no
          // in-app recovery and stay text.
          const recovery = coOwnComplianceRecovery(denial.code);
          const action =
            recovery === 'verify_identity' && onVerifyIdentity
              ? { label: t('pools.denials.verifyIdentity'), onPress: onVerifyIdentity }
              : recovery === 'accept_risk_disclosure' && detailAsset?.id
                ? {
                    label: t('pools.denials.reviewDisclosure'),
                    onPress: () => onOpenAsset?.(detailAsset.id),
                  }
                : undefined;
          show(denial.message, 'error', action ? { action } : undefined);
          break;
        }
        case 'unconfirmed':
          // §37.7 unknown outcome — a state, not a success and not a plain
          // failure. The intent (and its key) persists; the composer keeps
          // the amount and offers the check-result action.
          setPendingIntent(outcome.intent);
          show(t('pools.contribute.checkBody'), 'info');
          break;
        case 'pending':
          // A different-amount intent is unresolved — restore it and say
          // why the new amount can't fire yet.
          setPendingIntent(outcome.intent);
          setAmountInput(String(outcome.intent.amountGbp));
          show(t('pools.contribute.checkBody'), 'info');
          break;
        case 'store_unavailable':
          // The device can't verify a previous write — firing a fresh one
          // could double-commit. Fail closed with the honest reason.
          show(t('pools.contribute.storeUnavailable'), 'error');
          break;
        case 'none':
        case 'ignored':
          // Nothing to resolve, or the account/in-flight guard spoke — the
          // outcome belongs to another session or already settled.
          break;
      }
    } finally {
      setBusy(null);
      setResolvingIntent(false);
    }
  }, [detailAsset, load, onOpenAsset, onVerifyIdentity, refreshDetail, show, t]);

  const openDetail = React.useCallback(async (syndicateId: string) => {
    setSelectedId(syndicateId);
    setDetail(null);
    setDetailAsset(null);
    setDetailError(null);
    setAmountInput('');
    setPendingIntent(null);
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
      // P1 cold start: the app was killed mid-contribute, or an earlier
      // attempt's outcome was never resolved. Restore the amount and
      // resolve by replaying the SAME key — the server's replay check
      // answers with the stored response when the original committed, so
      // this is a lookup of the person's own persisted intent, never a
      // fresh commitment and never a new key.
      const scope = getAccountScope();
      const intent = scope.ownerId ? peekContributionIntent(scope, syndicateId) : null;
      if (intent) {
        setAmountInput(String(intent.amountGbp));
        setPendingIntent(intent);
        void runContribution(syndicateId, { kind: 'resolve' });
      }
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : t('pools.errors.loadPool'));
    } finally {
      setDetailLoading(false);
    }
  }, [assetsById, runContribution, t]);

  const closeDetail = React.useCallback(() => {
    setSelectedId(null);
    setDetail(null);
    setDetailAsset(null);
    setDetailError(null);
    setAmountInput('');
    setPendingIntent(null);
  }, []);

  /**
   * Runs a pool action and propagates it: the open pool is re-read, the list
   * is re-read, so the row on the hub and this panel agree. A failure is
   * rethrown rather than swallowed into a toast — the caller states it where the
   * person acted, and a confirmation states it inline in the sheet with the
   * retry still live. Contributions no longer route through here: they own a
   * persisted-intent lifecycle (runContribution) that resolves ambiguous
   * outcomes instead of re-firing them.
   */
  const runAction = React.useCallback(async (
    kind: 'withdraw' | 'execute' | 'dissolve',
    fn: () => Promise<unknown>,
    successMessage: string,
  ) => {
    setBusy(kind);
    try {
      await fn();
      show(successMessage, 'success');
      await refreshDetail();
      await load('refresh');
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
        pool_closed: t('pools.contribute.poolClosed'),
        member_cap: t('pools.contribute.memberCap'),
        below_min: t('pools.contribute.belowMin', { min: formatCoOwnGbp(detail.minContributionGbp) }),
        above_max: t('pools.contribute.aboveMax', { max: formatCoOwnGbp(detail.maxContributionGbp) }),
        over_remaining: t('pools.contribute.overRemaining', { remaining: formatCoOwnGbp(remainingGbp(detail, detailAsset)) }),
      };
      show(copy[issue] ?? t('pools.errors.contributeFallback'), 'error');
      return;
    }
    // The inline control owns its own failure: no confirmation sheet is open to
    // carry it, so runContribution states every outcome — success, definite
    // rejection, or the §37.7 unknown outcome — where the person acted.
    void runContribution(detail.id, { kind: 'submit', amountGbp: amount });
  }, [amountInput, detail, detailAsset, runContribution, show, userId, t]);

  const handleWithdraw = React.useCallback(() => {
    if (!detail || !userId) return;
    const member = memberByUserId(detail, userId);
    if (!member || member.contributionGbp <= 0) return;
    // The key belongs to the intent, not to the attempt. Taken at the moment
    // the person decides, the same key replays on the sheet's retry — so a
    // withdrawal whose response was lost cannot be taken twice.
    const key = createStableId('syn_withdraw');
    confirmation.ask({
      title: t('pools.withdraw.title'),
      message: t('pools.withdraw.message', { amount: formatCoOwnGbp(member.contributionGbp) }),
      confirmLabel: t('pools.withdraw.confirm'),
      cancelLabel: t('pools.withdraw.keep'),
      variant: 'danger',
      failureCopy: t('pools.errors.generic'),
      onConfirm: () => runAction(
        'withdraw',
        () => withdrawFromSyndicate(detail.id, member.contributionGbp, key),
        t('pools.withdraw.done'),
      ),
    });
  }, [confirmation, detail, runAction, t, userId]);

  const handleExecute = React.useCallback(() => {
    if (!detail || !detailAsset || !userId) return;
    confirmation.ask({
      title: t('pools.execute.title'),
      message: t('pools.execute.message', { units: detail.unitsTarget, asset: detailAsset.title }),
      confirmLabel: t('pools.execute.confirm'),
      cancelLabel: t('pools.execute.notYet'),
      failureCopy: t('pools.errors.generic'),
      onConfirm: async () => {
        try {
          await runAction(
            'execute',
            () => executeSyndicate(detail.id),
            t('pools.execute.done'),
          );
        } catch (err) {
          // P2 — the ambiguous execute. This POST may have committed while
          // its response was lost; the retry then meets 409
          // SYNDICATE_NOT_OPEN ("Pool is executed — it cannot be
          // executed"). Showing that as a failure would tell the person a
          // succeeded money-move failed. Re-read the pool and render its
          // actual state: executed ⇒ the buy did run — resolve as success
          // with the pool's own copy. Anything else (dissolved, gone) is
          // an honest failure, and the caches refresh so the panel never
          // renders a pool the server has already moved past.
          if (isSyndicateNotOpenError(err)) {
            let pool: Syndicate | null = null;
            try {
              pool = await fetchSyndicateById(detail.id);
            } catch {
              pool = null;
            }
            if (pool?.status === 'executed') {
              show(t('pools.execute.done'), 'success');
              await refreshDetail();
              await load('refresh');
              return;
            }
            await Promise.allSettled([refreshDetail(), load('refresh')]);
          }
          throw err;
        }
      },
    });
  }, [confirmation, detail, detailAsset, load, refreshDetail, runAction, show, t, userId]);

  const handleDissolve = React.useCallback(() => {
    if (!detail || !userId) return;
    confirmation.ask({
      title: t('pools.dissolve.title'),
      message: t('pools.dissolve.message'),
      confirmLabel: t('pools.dissolve.confirm'),
      cancelLabel: t('pools.dissolve.keep'),
      variant: 'danger',
      failureCopy: t('pools.errors.generic'),
      onConfirm: () => runAction(
        'dissolve',
        () => dissolveSyndicate(detail.id),
        t('pools.dissolve.done'),
      ),
    });
  }, [confirmation, detail, runAction, t, userId]);

  // ── Render ──────────────────────────────────────────────────────────

  if (loading) {
    return <PoolsListSkeleton colors={colors} />;
  }

  if (unavailable) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('pools.unavailableTitle')}</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('pools.unavailableBody')}
        </Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('pools.loadErrorTitle')}</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{error}</Text>
        <AnimatedPressable
          onPress={() => void load('initial')}
          style={[styles.retryButton, { borderColor: colors.border }]}
          accessibilityRole="button"
          accessibilityLabel={t('pools.retryA11y')}
        >
          <Text style={[styles.retryText, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('pools.tryAgain')}</Text>
        </AnimatedPressable>
      </View>
    );
  }

  if (selectedId) {
    return (
      <>
      <PoolDetail
        syndicate={detail}
        asset={detailAsset}
        loading={detailLoading}
        error={detailError}
        userId={userId}
        amountInput={amountInput}
        onAmountChange={setAmountInput}
        busy={busy}
        pendingContribution={
          pendingIntent
            ? { amountGbp: pendingIntent.amountGbp, resolving: resolvingIntent }
            : null
        }
        onCheckContribution={() => {
          if (detail) void runContribution(detail.id, { kind: 'resolve' });
        }}
        onBack={closeDetail}
        onOpenAsset={onOpenAsset}
        onContribute={handleContribute}
        onWithdraw={handleWithdraw}
        onExecute={handleExecute}
        onDissolve={handleDissolve}
        onRetry={() => void openDetail(selectedId)}
        colors={colors}
      />
      {/* The confirmation the pool actions open. `PoolDetail` is a segment, not
          a screen, so the overlay is mounted with the segment that can open it. */}
      {confirmation.node}
      </>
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
      {/* No kicker/title/subtitle here: the hub header and the segment tab
          already name this surface, and the explanatory blurb restated the
          per-pool deadline note the detail renders. The list starts with
          the pools. */}
      {pools.length === 0 ? (
        <View style={styles.emptyWrap}>
          <AppIcon concept="people" size="lg" color="textMuted" decorative />
          <Text style={[styles.emptyTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('pools.emptyTitle')}</Text>
          <Text style={[styles.emptyBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('pools.emptyBody')}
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
              accessibilityLabel={t('pools.viewPoolA11y', { name: pool.name })}
            >
              <View style={[styles.fallbackThumb, { backgroundColor: colors.surfaceAlt }]}>
                <AppIcon concept="package" size="sm" color="textMuted" decorative />
              </View>
              <View style={styles.fallbackBody}>
                <Text style={[styles.fallbackName, { color: colors.textPrimary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
                  {pool.name}
                </Text>
                <Text style={[styles.fallbackMeta, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                  {t('pools.membersMeta', { count: pool.memberCount, cap: pool.memberCap })}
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
  pendingContribution,
  onCheckContribution,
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
  /** P1 — an unresolved persisted contribution intent for this pool. */
  pendingContribution: { amountGbp: number; resolving: boolean } | null;
  onCheckContribution: () => void;
  onBack: () => void;
  onOpenAsset?: (assetId: string) => void;
  onContribute: () => void;
  onWithdraw: () => void;
  onExecute: () => void;
  onDissolve: () => void;
  onRetry: () => void;
  colors: ReturnType<typeof useAppTheme>['colors'];
}) {
  const { t } = useAppTranslation('coOwn');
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
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('pools.detail.poolUnavailable')}</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{error ?? t('pools.detail.poolLoadFallback')}</Text>
        <View style={styles.detailActionsRow}>
          <ActionButton label={t('pools.detail.backToPools')} variant="outline" onPress={onBack} disabled={false} colors={colors} />
          <ActionButton label={t('pools.tryAgain')} variant="primary" onPress={onRetry} disabled={false} colors={colors} />
        </View>
      </View>
    );
  }
  if (!asset) {
    return (
      <View style={styles.center}>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{t('pools.detail.assetUnavailable')}</Text>
        <Text style={[styles.emptyBody, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
          {t('pools.detail.assetUnavailableBody')}
        </Text>
        <View style={styles.detailActionsRow}>
          <ActionButton label={t('pools.detail.backToPools')} variant="outline" onPress={onBack} disabled={false} colors={colors} />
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
  const lockCopy = deadlineCopy(syndicate, asset, t);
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
        accessibilityLabel={t('pools.detail.backA11y')}
      >
        <AppIcon concept="back" size="sm" color="textSecondary" decorative />
        <Text style={[styles.backText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('pools.title')}</Text>
      </AnimatedPressable>

      <View style={styles.detailHeader}>
        <View style={styles.detailTitleRow}>
          <Text style={[styles.detailTitle, { color: colors.textPrimary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
            {syndicate.name}
          </Text>
          <SyndicateStatusTag
            syndicate={syndicate}
            assetUnitPriceGbp={asset.unitPriceGbp}
            viewerIsMember={member != null}
          />
        </View>
        <Text style={[styles.detailMeta, { color: colors.textSecondary }]} numberOfLines={2} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
          {t('pools.detail.organizedBy', { user: syndicate.organizerUsername, count: syndicate.memberCount, cap: syndicate.memberCap, date: formatDeadline(syndicate.createdAt) })}
        </Text>
      </View>

      {/* Funding — the dominant object of the pool. The media row states
          what is being bought; the numerals and the hero meter state where
          the money stands. Flat canvas: the old bordered 'TARGET' card made
          every section an equal grey panel and buried the pool's one story
          under a label. */}
      <View style={styles.fundingBlock}>
        <AnimatedPressable
          onPress={() => onOpenAsset?.(asset.id)}
          style={styles.targetRow}
          accessibilityRole="button"
          accessibilityLabel={t('pools.detail.openMarketA11y', { asset: asset.title })}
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
            <Text style={[styles.targetTitle, { color: colors.textPrimary }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>
              {asset.title}
            </Text>
            <Text style={[styles.targetMeta, { color: colors.textMuted }]} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {t('pools.detail.unitTarget', { price: formatCoOwnGbp(asset.unitPriceGbp), units: syndicate.unitsTarget })}
            </Text>
          </View>
          <AppIcon concept="forward" size="sm" color="textMuted" decorative />
        </AnimatedPressable>

        <View style={styles.meterBlock}>
          <View style={styles.meterHeader}>
            {/* The funding line is the pool detail's dominant object. It
                reflows at large text instead of ellipsising: the one-line
                constraint is dropped so the held amount — the number the
                member commits against — is never truncated, and every
                nested Text restates the ceiling (nested <Text> does not
                inherit maxFontSizeMultiplier). */}
            <Text style={styles.meterAmountRow} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
              {/* The dominant number: what the pool holds, at the price-hero
                  rung with tabular figures; the target recedes beside it. */}
              <Text style={[styles.meterAmount, { color: colors.textPrimary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {formatCoOwnGbp(pooled)}
              </Text>
              <Text style={[styles.meterContext, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>
                {t('pools.detail.pooledOf')}
                <Text style={{ color: colors.textPrimary }} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatCoOwnGbp(target)}</Text>
              </Text>
            </Text>
            <Text style={[styles.meterPct, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
              {phase === 'open' ? t('pools.detail.toGo', { amount: formatCoOwnGbp(remaining) }) : t('pools.detail.pctFunded', { pct })}
            </Text>
          </View>
          <PoolMeter pct={pct} variant="hero" />
        </View>

        {phase === 'funded' && syndicate.fundedPriceGbp != null &&
          Math.abs(syndicate.fundedPriceGbp - asset.unitPriceGbp) > 0.005 ? (
          <Text style={[styles.driftNote, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('pools.detail.driftNote', { funded: formatCoOwnGbp(syndicate.fundedPriceGbp), current: formatCoOwnGbp(asset.unitPriceGbp) })}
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
            <Text style={[styles.noteText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{lockCopy}</Text>
          </View>
        ) : null}

        {phase === 'executed' ? (
          <Text style={[styles.phaseNote, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('pools.detail.executedNote')}
          </Text>
        ) : null}
        {phase === 'dissolved' ? (
          <Text style={[styles.phaseNote, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
            {t('pools.detail.dissolvedNote')}
          </Text>
        ) : null}
      </View>

      {/* Your position + actions — a flat section under a hairline, not a
          second grey panel competing with the funding hero. */}
      {(canContribute || member || canExecute || canDissolve) && (
        <View style={[styles.detailSection, { borderTopColor: colors.border }]}>
          <Text style={[styles.cardLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {phase === 'open' ? (member ? t('pools.detail.positionTitle') : t('pools.detail.joinTitle')) : t('pools.detail.statusTitle')}
          </Text>
          {member ? (
            <Text style={[styles.positionLine, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              <Text style={{ color: colors.textPrimary }} maxFontSizeMultiplier={MAX_FONT_SCALE.financial}>{formatCoOwnGbp(member.contributionGbp)}</Text>
              {t('pools.detail.committed')}
              {sharePct != null ? t('pools.detail.ofPooledBuy', { pct: formatRatePercent(sharePct / 100, 1) }) : ''}
            </Text>
          ) : null}

          {canContribute ? (
            <View style={styles.composer}>
              <TextInput
                value={amountInput}
                onChangeText={onAmountChange}
                placeholder={t('pools.detail.amountPlaceholder', { min: formatCoOwnGbp(syndicate.minContributionGbp) })}
                placeholderTextColor={colors.textMuted}
                keyboardType="decimal-pad"
                maxFontSizeMultiplier={MAX_FONT_SCALE.financial}
                style={[styles.amountInput, { color: colors.textPrimary, borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}
                accessibilityLabel={t('pools.detail.amountA11y')}
              />
              {amountInput.length > 0 && contributionIssue ? (
                <Text style={[styles.issueText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {contributionIssue === 'below_min'
                    ? t('pools.issues.belowMin', { min: formatCoOwnGbp(syndicate.minContributionGbp) })
                    : contributionIssue === 'above_max'
                      ? t('pools.issues.aboveMax', { max: formatCoOwnGbp(syndicate.maxContributionGbp) })
                      : contributionIssue === 'member_cap'
                        ? t('pools.issues.memberCap')
                        : contributionIssue === 'over_remaining'
                          ? t('pools.issues.overRemaining', { remaining: formatCoOwnGbp(remaining) })
                          : t('pools.issues.closed')}
                </Text>
              ) : null}
              {/* P1 — an unresolved persisted intent: the amount above is the
                  restored one. While resolving, the replay of the SAME key is
                  in flight; once it lands ambiguous, this row is the §37.7
                  "check result" treatment — the intent is never re-fired with
                  a new key and never claimed as settled. */}
              {pendingContribution ? (
                <View style={styles.pendingRow} accessibilityRole="alert">
                  <Text style={[styles.pendingText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {pendingContribution.resolving
                      ? t('pools.contribute.confirming')
                      : t('pools.contribute.checkBody')}
                  </Text>
                  {!pendingContribution.resolving ? (
                    <AnimatedPressable
                      onPress={onCheckContribution}
                      disabled={busy != null}
                      accessibilityRole="button"
                      accessibilityLabel={t('pools.contribute.checkA11y')}
                      accessibilityState={{ disabled: busy != null }}
                    >
                      <Text
                        style={[
                          styles.pendingAction,
                          { color: colors.brand, opacity: busy != null ? 0.5 : 1 },
                        ]}
                        maxFontSizeMultiplier={MAX_FONT_SCALE.content}
                      >
                        {t('pools.contribute.checkResult')}
                      </Text>
                    </AnimatedPressable>
                  ) : null}
                </View>
              ) : null}
              <ActionButton
                label={busy === 'contribute' ? t('pools.actions.committing') : member ? t('pools.actions.addToCommitment') : t('pools.actions.joinPool')}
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
                label={busy === 'execute' ? t('pools.actions.executing') : t('pools.actions.executePooledBuy')}
                variant="primary"
                onPress={onExecute}
                disabled={busy != null}
                colors={colors}
              />
            ) : null}
            {canWithdraw ? (
              <ActionButton
                label={busy === 'withdraw' ? t('pools.actions.withdrawing') : t('pools.actions.withdrawAmount', { amount: formatCoOwnGbp(member!.contributionGbp) })}
                variant="outline"
                onPress={onWithdraw}
                disabled={busy != null}
                colors={colors}
              />
            ) : null}
            {canDissolve ? (
              <ActionButton
                label={busy === 'dissolve' ? t('pools.actions.dissolving') : t('pools.actions.dissolveRefund')}
                variant="danger"
                onPress={onDissolve}
                disabled={busy != null}
                colors={colors}
              />
            ) : null}
            {!userId ? (
              <Text style={[styles.guestNote, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
                {t('pools.detail.guestNote')}
              </Text>
            ) : null}
          </View>

        </View>
      )}

      {/* Members. The privacy projection is visible grammar: when the
          backend withholds the roster from this viewer (aggregate-only
          public read — syndicate.members stays undefined, never defaulted
          to []), the section carries a lock beside the truthful aggregate
          count and renders no rows. The roster view is avatar rows; the
          pool view is one locked count — the two can never be mistaken
          for each other, and neither defaults to a false zero. */}
      <View style={styles.section}>
        <View style={styles.sectionLabelRow}>
          <Text style={[styles.sectionLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            {t('pools.detail.membersLabel', { count: syndicate.memberCount, cap: syndicate.memberCap })}
          </Text>
          {syndicate.members == null ? (
            <AppIcon concept="lock" size="xs" color="textMuted" decorative />
          ) : null}
        </View>
        <MemberList syndicate={syndicate} asset={asset} viewerId={userId} formatGbp={formatCoOwnGbp} />
      </View>

      {/* Order history */}
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>{t('pools.detail.orderHistory')}</Text>
        <ExecutionList syndicate={syndicate} formatGbp={formatCoOwnGbp} />
      </View>

      {syndicate.termsNote ? (
        <View style={[styles.noteRow, styles.termsRow]}>
          <AppIcon name="document" size="xs" color="textMuted" decorative />
          <Text style={[styles.noteText, { color: colors.textSecondary }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
            <Text style={{ color: colors.textPrimary }}>{t('pools.detail.termsPrefix')}</Text>
            {syndicate.termsNote}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.footnote, { color: colors.textMuted }]} maxFontSizeMultiplier={MAX_FONT_SCALE.utility}>
        {t('pools.detail.footnote')}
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
      <Text style={[styles.actionButtonText, { color: fg }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{label}</Text>
    </AnimatedPressable>
  );
}

/**
 * First-load skeleton for the pool list — the row silhouette, not a
 * floating spinner: 48pt media block, name line, the dominant funding
 * line, meter strip and muted target line, on the same row geometry
 * SyndicateRow draws (RowGeometry.withMedia floor). Deterministic widths,
 * no shimmer, no random values — the final layout without the data, so
 * load-to-final geometry does not shift.
 */
function PoolsListSkeleton({ colors }: { colors: ReturnType<typeof useAppTheme>['colors'] }) {
  const widths = ['62%', '78%', '55%'] as const;
  return (
    <View style={styles.skeletonContent} accessibilityRole="progressbar">
      {[0, 1, 2].map((index) => (
        <View key={index} style={styles.skeletonRow}>
          <View style={[styles.skeletonThumb, { backgroundColor: colors.surfaceAlt }]} />
          <View style={styles.skeletonBody}>
            <View style={[styles.skeletonLine, { backgroundColor: colors.surfaceAlt, width: widths[index] }]} />
            <View style={[styles.skeletonLine, { backgroundColor: colors.surfaceAlt, width: '88%' }]} />
            <View style={[styles.skeletonMeter, { backgroundColor: colors.surfaceAlt }]} />
            <View style={[styles.skeletonLine, styles.skeletonLineThin, { backgroundColor: colors.surfaceAlt, width: '70%' }]} />
          </View>
        </View>
      ))}
    </View>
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
  // The pool row's stand-in when a pool cannot be read. It has to draw the same geometry SyndicateRow draws,
  // or the list reflows when the network comes back: media at ThumbSize.row, row floor at RowGeometry.withMedia,
  // Space.xs padding around it.
  fallbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.xs,
    minHeight: RowGeometry.withMedia,
  },
  fallbackThumb: {
    width: ThumbSize.row,
    height: ThumbSize.row,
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
  // The flat section grammar of the detail: a hairline separator and
  // spacing, not a bordered grey panel. One dominant funding block above,
  // hairlines below — the canvas stays flat.
  fundingBlock: {
    marginBottom: Space.md,
    gap: Space.sm,
  },
  detailSection: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: Space.md,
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
    width: ThumbSize.sm,
    height: ThumbSize.sm,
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
  meterBlock: { marginTop: Space.xxs, gap: Space.xsSm },
  meterHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  meterAmountRow: {
    flexShrink: 1,
    minWidth: 0,
  },
  // The dominant number of the pool detail: what the escrow holds, at the
  // price-hero rung. Reflows at large text instead of shrinking (Design.md:
  // no shrink-to-fit on dominant financial values).
  meterAmount: {
    fontSize: TypographyV2.priceList.size,
    lineHeight: TypographyV2.priceList.lineHeight,
    fontFamily: TypographyV2.priceList.fontFamily,
    letterSpacing: TypographyV2.priceList.letterSpacing,
    fontVariant: ['tabular-nums'],
  },
  meterContext: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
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
  // The unresolved-intent row: quiet status text + one text action. No card,
  // no pill — the composer already owns this block's containment.
  pendingRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.smPlus,
    marginTop: Space.xxs,
  },
  pendingText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
  },
  pendingAction: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    paddingVertical: Space.xxs,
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
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginBottom: Space.xs,
  },
  sectionLabel: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
  },
  termsRow: { marginTop: Space.sm },
  footnote: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.lg,
  },
  // Skeleton geometry mirrors SyndicateRow: same list inset, same row floor,
  // same 48pt media block and radius, so the swap to real rows is geometry-
  // stable (charter §14 — the skeleton resembles the final layout).
  skeletonContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md,
  },
  skeletonRow: {
    flexDirection: 'row',
    gap: Space.smPlus,
    paddingVertical: Space.xs,
    minHeight: RowGeometry.withMedia,
    marginBottom: Space.md,
  },
  skeletonThumb: {
    width: ThumbSize.row,
    height: ThumbSize.row,
    borderRadius: Radius.md,
  },
  skeletonBody: { flex: 1, minWidth: 0, gap: Space.xs, justifyContent: 'center' },
  // Radius.xs is the registered skeleton-line corner (2px — "a corner that
  // should read as not-quite-sharp without becoming a visible shape").
  skeletonLine: { height: 12, borderRadius: Radius.xs },
  skeletonLineThin: { height: 9 },
  skeletonMeter: { height: Space.xxsXs, borderRadius: Radius.full, width: '100%' },
});

export default SyndicatePoolsPanel;
