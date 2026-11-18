/**
 * CorporateActionDetailScreen — detail view for a single corporate action event.
 *
 * Spec 10 §7: corporate actions (distributions, votes, buyouts, etc.) must be
 * first-class timeline entries with detail views. When an actionId is provided,
 * this screen fetches the full record from the backend /co-own/corporate-actions
 * endpoint. When no actionId is available, it falls back to route params.
 *
 * Governance actions that are still open deep-link to the dedicated
 * 'CorporateActionVote' ballot ({ actionId, assetId }) — this screen stays
 * the event record, the ballot owns the mutation. Money-mutating context is
 * never implied here: voting eligibility and actor matching are enforced
 * server-side.
 *
 * Per AGENTS.md §11: no fabricated data. Missing fields are omitted.
 */
import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppIcon } from '../components/common/AppIcon';
import { RouteProp, useNavigation, useRoute, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import type { ThemeColors } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { Space, Radius, Control, DockConstants } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { haptics } from '../utils/haptics';
import {
  CoOwnStickyActionDock,
  CoOwnStateCanvas,
  CoOwnOfflineBanner } from '../components/coown';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import {
  fetchCoOwnAssetCorporateActions,
  fetchCoOwnHoldings,
  fetchGovernanceVotes,
  type CoOwnCorporateAction,
  type GovernanceVoteResult } from '../services/marketApi';
import { useStore } from '../store/useStore';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useConnectivity } from '../hooks/useConnectivity';
import { useSafeOpenURL } from '../hooks/useSafeOpenURL';
import { useScreenCaptureProtection } from '../platform/screenCapture';
import { groupedNumber } from '../utils/currency';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { readerLocale } from '../utils/readerLocale';

type RouteT = RouteProp<RootStackParamList, 'CorporateActionDetail'>;
type NavT = NativeStackNavigationProp<RootStackParamList>;

type CorporateActionTranslate = (key: string, options?: Record<string, unknown>) => string;

const ACTION_TYPE_KEYS: Record<string, string> = {
  distribution: 'types.distribution',
  operating_cost: 'types.operating_cost',
  new_issuance: 'types.new_issuance',
  split: 'types.split',
  consolidation: 'types.consolidation',
  buyback: 'types.buyback',
  compulsory_buyout: 'types.compulsory_buyout',
  revaluation: 'types.revaluation',
  insurance_proceeds: 'types.insurance_proceeds',
  liquidation: 'types.liquidation',
  vote: 'types.vote',
  governance: 'types.governance' };

const ACTION_DESCRIPTION_KEYS: Record<string, string> = {
  distribution: 'descriptions.distribution',
  operating_cost: 'descriptions.operating_cost',
  new_issuance: 'descriptions.new_issuance',
  split: 'descriptions.split',
  consolidation: 'descriptions.consolidation',
  buyback: 'descriptions.buyback',
  compulsory_buyout: 'descriptions.compulsory_buyout',
  revaluation: 'descriptions.revaluation',
  insurance_proceeds: 'descriptions.insurance_proceeds',
  liquidation: 'descriptions.liquidation',
  vote: 'descriptions.vote',
  governance: 'descriptions.governance' };

const STATUS_KEYS: Record<string, string> = {
  pending: 'statuses.pending',
  announced: 'statuses.announced',
  open: 'statuses.open',
  effective: 'statuses.effective',
  completed: 'statuses.completed',
  cancelled: 'statuses.cancelled',
  closed: 'statuses.closed' };

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Formats a voting deadline ISO string, appending a relative "closes in"
 *  suffix when the deadline is within 7 days. Returns "—" for null. */
function formatDeadline(iso: string | null | undefined, t: CorporateActionTranslate): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const diffDays = Math.ceil((d.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
  const formatted = d.toLocaleDateString(readerLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  if (diffDays <= 0) return t('corporateAction.deadline.closed', { date: formatted });
  if (diffDays <= 7) return t('corporateAction.deadline.closesIn', { date: formatted, count: diffDays });
  return formatted;
}

function statusLabel(status: string, t: CorporateActionTranslate): string {
  const key = STATUS_KEYS[status];
  return key ? t(`corporateAction.${key}`) : status.charAt(0).toUpperCase() + status.slice(1);
}

function voteLabel(vote: string, t: CorporateActionTranslate): string {
  if (vote === 'for') return t('corporateAction.voting.votes.for');
  if (vote === 'against') return t('corporateAction.voting.votes.against');
  return t('corporateAction.voting.votes.abstain');
}

function actionTypeLabel(type: string, t: CorporateActionTranslate): string {
  const key = ACTION_TYPE_KEYS[type];
  return key ? t(`corporateAction.${key}`) : type;
}

function actionDescription(type: string, t: CorporateActionTranslate): string | null {
  const key = ACTION_DESCRIPTION_KEYS[type];
  return key ? t(`corporateAction.${key}`) : null;
}

interface ProposalDocument {
  title: string;
  url: string;
}

/** Extracts proposal documents (attachments / rationale docs) from the
 *  corporate action's metadata JSONB field. Fail-closed: returns [] when
 *  metadata is absent or the attachments array is missing or malformed. */
function extractDocuments(metadata: Record<string, unknown> | null): ProposalDocument[] {
  if (!metadata) return [];
  const raw = metadata.attachments ?? metadata.documents;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (d): d is ProposalDocument =>
      typeof d === 'object' && d !== null &&
      typeof (d as Record<string, unknown>).title === 'string' &&
      typeof (d as Record<string, unknown>).url === 'string',
  );
}

/** Extracts a finite number from metadata, or null. */
function extractNumber(metadata: Record<string, unknown> | null, key: string): number | null {
  if (!metadata) return null;
  const value = metadata[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Extracts a non-empty string from metadata, or null. */
function extractString(metadata: Record<string, unknown> | null, key: string): string | null {
  if (!metadata) return null;
  const value = metadata[key];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export default function CorporateActionDetailScreen() {
  useScreenCaptureProtection();
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const { colors } = useAppTheme();
  const insets = useSafeAreaInsets();
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('coOwn');
  const { isOffline } = useConnectivity();
  const openURL = useSafeOpenURL();
  const currentUser = useStore((state) => state.currentUser);

  const {
    assetId,
    actionType,
    dateLabel,
    effectLabel,
    amountLabel,
    status,
    recordDateLabel,
    paymentDateLabel,
    actionId } = route.params;

  const [fetchedAction, setFetchedAction] = React.useState<CoOwnCorporateAction | null>(null);
  const [loading, setLoading] = React.useState(!!actionId);
  const [refreshing, setRefreshing] = React.useState(false);
  const [notFound, setNotFound] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Governance summary — read-only context for the ballot affordance. Vote
  // casting lives on the dedicated CorporateActionVote screen.
  const [votes, setVotes] = React.useState<GovernanceVoteResult | null>(null);
  // U49: vote fetch errors are surfaced with retry, not swallowed.
  const [voteError, setVoteError] = React.useState<string | null>(null);
  const [voteLoading, setVoteLoading] = React.useState(false);

  // Holder position for the effect-on-holding explainer. Null = unknown
  // (fetch failed or signed out) — the explainer degrades, never asserts zero.
  const [myUnits, setMyUnits] = React.useState<number | null>(null);

  const isGovernanceAction = (fetchedAction?.actionType ?? actionType) === 'governance'
    || (fetchedAction?.actionType ?? actionType) === 'vote';

  const loadVotes = React.useCallback(async () => {
    if (!actionId || !isGovernanceAction) return;
    setVoteLoading(true);
    setVoteError(null);
    try {
      setVotes(await fetchGovernanceVotes(actionId));
    } catch (err) {
      setVoteError(err instanceof Error ? err.message : t('corporateAction.errors.loadVotes'));
    } finally {
      setVoteLoading(false);
    }
  }, [actionId, isGovernanceAction, t]);

  const loadAction = React.useCallback(async () => {
    if (!actionId) return;
    try {
      setError(null);
      setNotFound(false);
      const actions = await fetchCoOwnAssetCorporateActions(assetId, { limit: 100 });
      const found = actions.find((a) => a.id === actionId) ?? null;
      setFetchedAction(found);
      if (!found) setNotFound(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('corporateAction.errors.loadAction'));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [actionId, assetId, t]);

  React.useEffect(() => {
    void loadAction();
  }, [loadAction]);

  // Holder position for the effect explainer — independent of the action
  // fetch so a holdings failure never blocks the event record.
  React.useEffect(() => {
    if (!currentUser?.id) return;
    let cancelled = false;
    fetchCoOwnHoldings(currentUser.id)
      .then((holdings) => {
        if (cancelled) return;
        setMyUnits(holdings.find((h) => h.assetId === assetId)?.unitsOwned ?? 0);
      })
      .catch(() => { /* null = unknown; explainer fails closed */ });
    return () => { cancelled = true; };
  }, [currentUser?.id, assetId]);

  React.useEffect(() => {
    void loadVotes();
  }, [loadVotes]);

  // Refresh the tally when returning from the ballot so "You voted …" and
  // the counts reflect the cast made on the vote screen.
  useFocusEffect(
    React.useCallback(() => {
      void loadVotes();
    }, [loadVotes]),
  );

  const handleRefresh = React.useCallback(() => {
    haptics.tap();
    setRefreshing(true);
    void loadAction();
    void loadVotes();
  }, [loadAction, loadVotes]);

  // Use fetched data if available, otherwise fall back to route params
  const displayActionType = fetchedAction?.actionType ?? actionType;
  const displayStatus = fetchedAction?.status ?? status;
  const displayDateLabel = fetchedAction ? formatDate(fetchedAction.createdAt) : dateLabel;
  const displayTitle = fetchedAction?.title ?? actionTypeLabel(displayActionType, t);

  // Proposal metadata — quorum, pass threshold, and voting deadline prefer
  // the Wave 10/11 top-level contract fields and fall back to the metadata
  // JSONB for older projections. All fields fail closed when absent.
  const metadata = fetchedAction?.metadata ?? null;
  const quorumUnits = fetchedAction?.quorumUnits ?? extractNumber(metadata, 'quorumUnits');
  const passThresholdPct = fetchedAction?.passThresholdPct ?? extractNumber(metadata, 'passThresholdPct');
  const votingDeadline = fetchedAction?.votingDeadline ?? extractString(metadata, 'votingDeadline');
  const proposalDocuments = React.useMemo(() => extractDocuments(metadata), [metadata]);

  const deadlineMs = votingDeadline ? Date.parse(votingDeadline) : null;
  const deadlinePassed = deadlineMs != null && Number.isFinite(deadlineMs) && deadlineMs <= Date.now();
  const voteOpen = displayStatus === 'open' && !deadlinePassed;
  // Deadline honesty: the server leaves status 'open' after the ballot
  // deadline passes (nothing auto-transitions it). Showing an "Open" chip
  // next to a "Voting closed" note contradicts itself on one surface —
  // derive the chip from the effective state, not the raw field.
  const chipStatus = isGovernanceAction && displayStatus === 'open' && deadlinePassed
    ? 'closed'
    : displayStatus;
  const eligibility = votes?.eligibility ?? null;
  const myVote = votes?.myVote ?? null;
  const totalVotingPower = votes?.totalVotingPower ?? 0;
  const quorumPct = quorumUnits != null && quorumUnits > 0
    ? Math.min(100, (totalVotingPower / quorumUnits) * 100)
    : null;
  const canVote = isGovernanceAction && !!actionId && voteOpen && eligibility?.eligible !== false;

  const perUnitMajor = fetchedAction?.perUnitValueGbpMinor != null
    ? fetchedAction.perUnitValueGbpMinor / 100 : null;
  const totalMajor = fetchedAction?.totalValueGbpMinor != null
    ? fetchedAction.totalValueGbpMinor / 100 : null;
  // Estimated effect = per-unit value × the holder's settled units. Rendered
  // only when both inputs are real contract data — never extrapolated.
  const estimatedEffect = myUnits != null && myUnits > 0 && perUnitMajor != null
    ? myUnits * perUnitMajor : null;

  const scrollBottomPadding = Math.max(insets.bottom, Space.md) + DockConstants.singleActionHeight;

  const handleBack = React.useCallback(() => {
    if (navigation.canGoBack()) { navigation.goBack(); return; }
    if (assetId) navigation.replace('AssetDetail', { assetId });
    else navigation.navigate('CoOwnHub');
  }, [navigation, assetId]);

  const statusChip = (
    <View
      style={[
        styles.statusChip,
        { backgroundColor: chipStatus === 'open' ? colors.successSubtle : colors.surfaceAlt },
      ]}
      accessibilityLabel={t('corporateAction.statusA11y', { status: statusLabel(chipStatus, t) })}
    >
      <Text
        maxFontSizeMultiplier={1.4}
        style={[styles.statusChipText, { color: chipStatus === 'open' ? colors.successText : colors.textSecondary }]}
      >
        {statusLabel(chipStatus, t)}
      </Text>
    </View>
  );

  const header = (
    <FlagshipHeader
      title={t('corporateAction.title')}
      subtitle={displayDateLabel}
      onBack={handleBack}
      rightAction={statusChip}
    />
  );

  // ── Loading ──
  if (loading) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false}>
        <CoOwnStateCanvas variant="loading" title={t('corporateAction.loading')} />
      </FlagshipScreen>
    );
  }

  // ── Offline with no data yet ──
  if (isOffline && !fetchedAction && actionId) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false}>
        <CoOwnStateCanvas
          variant="offline"
          actionLabel={t('corporateAction.retry')}
          onAction={() => { haptics.tap(); setLoading(true); void loadAction(); }}
        />
      </FlagshipScreen>
    );
  }

  // ── Fetch error ──
  if (error && !fetchedAction) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false}>
        <CoOwnStateCanvas
          variant="error"
          title={t('corporateAction.loadError')}
          subtitle={error}
          actionLabel={t('corporateAction.retry')}
          onAction={() => { haptics.tap(); setLoading(true); void loadAction(); }}
        />
      </FlagshipScreen>
    );
  }

  // ── Not found ──
  if (notFound) {
    return (
      <FlagshipScreen header={header} scrollEnabled={false}>
        <CoOwnStateCanvas
          variant="unavailable"
          title={t('corporateAction.notFound.title')}
          subtitle={t('corporateAction.notFound.subtitle')}
          actionLabel={t('corporateAction.notFound.action')}
          onAction={() => { haptics.tap(); handleBack(); }}
        />
      </FlagshipScreen>
    );
  }

  const renderRow = (id: string, label: string, value: string, opts?: { danger?: boolean }) => (
    <View style={styles.row} key={id}>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.rowLabel, { color: colors.textMuted }]}>{label}</Text>
      <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.rowValue, { color: opts?.danger ? colors.dangerText : colors.textPrimary }]}>
        {value}
      </Text>
    </View>
  );

  return (
    <FlagshipScreen header={header} scrollEnabled={false}>
      <CoOwnOfflineBanner isOffline={isOffline} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: scrollBottomPadding }]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          actionId ? (
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={colors.textSecondary}
            />
          ) : undefined
        }
      >
        {/* Event identity — type eyebrow + record title. The eyebrow is
            suppressed when the title itself is just the type label. */}
        <View style={styles.identity}>
          {displayTitle !== actionTypeLabel(displayActionType, t) && (
            <Text maxFontSizeMultiplier={1.4} style={[styles.typeEyebrow, { color: colors.textMuted }]}>
              {actionTypeLabel(displayActionType, t)}
            </Text>
          )}
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.utility} style={[styles.eventTitle, { color: colors.textPrimary }]}>
            {displayTitle}
          </Text>
        </View>

        {/* About — the record's own description first; the generic type
            explainer fills in when the record carries none. */}
        {(fetchedAction?.description ?? effectLabel ?? actionDescription(displayActionType, t)) && (
          <View style={styles.section}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('corporateAction.about')}</Text>
            <Text maxFontSizeMultiplier={1.6} style={[styles.body, { color: colors.textSecondary }]}>
              {fetchedAction?.description ?? effectLabel ?? actionDescription(displayActionType, t)}
            </Text>
          </View>
        )}

        {/* Key facts — only rows backed by real data render */}
        <View style={styles.section}>
          <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('corporateAction.details')}</Text>
          {renderRow('eventDate', t('corporateAction.rows.eventDate'), displayDateLabel)}
          {perUnitMajor != null && renderRow('perUnitValue', t('corporateAction.rows.perUnitValue'), formatFromFiat(perUnitMajor))}
          {totalMajor != null && renderRow('totalValue', t('corporateAction.rows.totalValue'), formatFromFiat(totalMajor))}
          {fetchedAction?.recordDate != null && renderRow('recordDate', t('corporateAction.rows.recordDate'), formatDate(fetchedAction.recordDate))}
          {fetchedAction?.exDate != null && renderRow('exDate', t('corporateAction.rows.exDate'), formatDate(fetchedAction.exDate))}
          {fetchedAction?.payableDate != null && renderRow('payableDate', t('corporateAction.rows.payableDate'), formatDate(fetchedAction.payableDate))}
          {!fetchedAction && recordDateLabel ? renderRow('recordDate', t('corporateAction.rows.recordDate'), recordDateLabel) : null}
          {!fetchedAction && paymentDateLabel ? renderRow('payableDate', t('corporateAction.rows.payableDate'), paymentDateLabel) : null}
          {!fetchedAction && amountLabel ? renderRow('amount', t('corporateAction.rows.amount'), amountLabel) : null}
          {votingDeadline != null && renderRow('votingDeadline', t('corporateAction.rows.votingDeadline'), formatDeadline(votingDeadline, t), { danger: deadlinePassed })}
        </View>

        {/* Effect on your holding — per-unit × units explainer, rendered
            only when both the contract value and the position are known. */}
        {(estimatedEffect != null || (myUnits != null && perUnitMajor != null)) && (
          <View style={styles.section}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('corporateAction.effect.title')}</Text>
            {renderRow('yourUnits', t('corporateAction.rows.yourUnits'), t('corporateAction.rows.unitsValue', { count: groupedNumber(myUnits ?? 0, 0) }))}
            {perUnitMajor != null && renderRow('perUnitValue', t('corporateAction.rows.perUnitValue'), formatFromFiat(perUnitMajor))}
            {estimatedEffect != null && renderRow('estimatedEffect', t('corporateAction.rows.estimatedEffect'), t('corporateAction.rows.estimatedEffectValue', { value: formatFromFiat(estimatedEffect) }))}
            {estimatedEffect != null && (
              <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.explainerNote, { color: colors.textMuted }]}>
                {t('corporateAction.rows.explainerNote')}
              </Text>
            )}
          </View>
        )}

        {/* Proposal documents — attachments / rationale docs from metadata */}
        {proposalDocuments.length > 0 && (
          <View style={styles.section}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.sectionTitle, { color: colors.textPrimary }]}>{t('corporateAction.documents.title')}</Text>
            {proposalDocuments.map((doc, index) => (
              <Pressable
                key={`${doc.title}-${index}`}
                onPress={() => { haptics.tap(); openURL(doc.url, doc.title); }}
                style={({ pressed }) => [
                  styles.docRow,
                  { borderColor: colors.borderSubtle, opacity: pressed ? 0.7 : 1 },
                ]}
                accessibilityRole="link"
                accessibilityLabel={t('corporateAction.documents.openA11y', { title: doc.title })}
              >
                <AppIcon name="document-text-outline" size="md" color="textSecondary" decorative />
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.docTitle, { color: colors.textPrimary }]} numberOfLines={1}>
                  {doc.title}
                </Text>
                <AppIcon name="chevron-forward" size="sm" color="textMuted" decorative />
              </Pressable>
            ))}
          </View>
        )}

        {/* Governance — read-only ballot context + the vote affordance.
            Casting happens on the dedicated CorporateActionVote screen. */}
        {isGovernanceAction && actionId && (
          <View style={styles.section}>
            <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.sectionTitle, { color: colors.textPrimary }]}>
              {t('corporateAction.voting.title')}
            </Text>

            {/* Votes needed to pass — quorum/threshold/deadline from the
                contract. Fails closed when absent. */}
            {quorumUnits != null && (
              <>
                {renderRow(
                  'quorum',
                  t('corporateAction.voting.quorum'),
                  t('corporateAction.voting.quorumValue', {
                    voted: groupedNumber(totalVotingPower, 0),
                    required: groupedNumber(quorumUnits, 0),
                    pct: quorumPct != null ? ` (${quorumPct.toFixed(1)}%)` : '' }),
                )}
                <View
                  style={[styles.meterTrack, { backgroundColor: colors.surfaceAlt }]}
                  accessibilityRole="progressbar"
                  accessibilityValue={{ min: 0, max: 100, now: Math.round(quorumPct ?? 0) }}
                  accessibilityLabel={t('corporateAction.voting.quorumProgressA11y')}
                >
                  <View style={[styles.meterFill, { width: `${quorumPct ?? 0}%`, backgroundColor: colors.brand }]} />
                </View>
              </>
            )}
            {passThresholdPct != null && renderRow('passThreshold', t('corporateAction.voting.passThreshold'), t('corporateAction.voting.passThresholdValue', { pct: passThresholdPct.toFixed(0) }))}
            {eligibility && renderRow('yourVotingPower', t('corporateAction.voting.yourVotingPower'), t('corporateAction.rows.unitsValue', { count: groupedNumber(eligibility.votingPowerUnits, 0) }))}

            {/* Current tally — live region so updates announce. */}
            {votes && votes.summary.length > 0 && totalVotingPower > 0 && (
              <View style={styles.tally} accessibilityLiveRegion="polite">
                {(['for', 'against', 'abstain'] as const).map((v) => {
                  const entry = votes.summary.find((s) => s.vote === v);
                  const power = entry?.votingPowerUnits ?? 0;
                  const pct = totalVotingPower > 0 ? (power / totalVotingPower) * 100 : 0;
                  const color = v === 'for' ? colors.successText : v === 'against' ? colors.dangerText : colors.textMuted;
                  return (
                    <View key={v} style={styles.tallyRow}>
                      <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.tallyLabel, { color: colors.textSecondary }]}>
                        {voteLabel(v, t)}
                      </Text>
                      <View style={[styles.tallyBar, { backgroundColor: colors.surfaceAlt }]}>
                        <View style={[styles.tallyFill, { width: `${pct}%`, backgroundColor: color }]} />
                      </View>
                      <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.tallyPct, { color }]}>
                        {pct.toFixed(1)}%
                      </Text>
                    </View>
                  );
                })}
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.tallyTotal, { color: colors.textMuted }]}>
                  {t('corporateAction.voting.unitsVoted', { count: groupedNumber(totalVotingPower, 0) })}
                </Text>
              </View>
            )}

            {/* My vote / eligibility / closed notes — honest states. */}
            {myVote && (
              <View style={[styles.note, { backgroundColor: colors.successSubtle }]} accessibilityLiveRegion="polite">
                <AppIcon name="checkmark-circle" size="sm" color="successText" accessible={false} />
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.noteText, { color: colors.textPrimary }]}>
                  {t('corporateAction.voting.youVoted', { vote: voteLabel(myVote, t), power: eligibility ? t('corporateAction.voting.youVotedPower', { units: groupedNumber(eligibility.votingPowerUnits, 0) }) : '' })}
                </Text>
              </View>
            )}
            {!voteOpen && (
              <View style={[styles.note, { backgroundColor: colors.surfaceAlt }]}>
                <AppIcon name="lock-closed-outline" size="sm" color="textMuted" accessible={false} />
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.noteText, { color: colors.textPrimary }]}>
                  {t('corporateAction.voting.closed')}
                </Text>
              </View>
            )}
            {voteOpen && eligibility && !eligibility.eligible && (
              <View style={[styles.note, { backgroundColor: colors.warningSubtle }]}>
                <AppIcon name="lock-closed-outline" size="sm" color="warningText" accessible={false} />
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.noteText, { color: colors.textPrimary }]}>
                  {eligibility.reason || t('corporateAction.voting.notEligible')}
                </Text>
              </View>
            )}

            {/* Vote fetch error — surfaced with retry, not swallowed. */}
            {voteError && (
              <View style={styles.voteError}>
                <Text maxFontSizeMultiplier={MAX_FONT_SCALE.heading} style={[styles.errorText, { color: colors.dangerText }]}>{voteError}</Text>
                <AppButton
                  title={t('corporateAction.retry')}
                  onPress={() => { haptics.tap(); void loadVotes(); }}
                  variant="secondary"
                  size="sm"
                  disabled={voteLoading}
                  accessibilityLabel={t('corporateAction.voting.retryVotesA11y')}
                />
              </View>
            )}
          </View>
        )}
      </ScrollView>

      <CoOwnStickyActionDock>
        {canVote ? (
          <View style={styles.dockRow}>
            <AppButton
              title={t('corporateAction.dock.back')}
              onPress={() => { haptics.tap(); handleBack(); }}
              variant="secondary"
              size="lg"
              accessibilityLabel={t('corporateAction.dock.backA11y')}
              style={{ flex: 1 }}
            />
            <AppButton
              title={myVote ? t('corporateAction.dock.changeVote') : t('corporateAction.dock.vote')}
              onPress={() => {
                haptics.press();
                navigation.navigate('CorporateActionVote', { actionId, assetId });
              }}
              variant="primary"
              size="lg"
              icon={<AppIcon name="podium-outline" size="sm" color="textInverse" decorative />}
              accessibilityLabel={myVote ? t('corporateAction.dock.changeVoteA11y') : t('corporateAction.dock.voteA11y')}
              accessibilityHint={t('corporateAction.dock.ballotHint')}
              style={{ flex: 2 }}
            />
          </View>
        ) : (
          <AppButton
            title={t('corporateAction.dock.backToAsset')}
            onPress={() => { haptics.tap(); handleBack(); }}
            variant="secondary"
            size="lg"
            icon={<AppIcon name="arrow-back" size="sm" color="textPrimary" decorative />}
            accessibilityLabel={t('corporateAction.dock.backToAssetA11y')}
            style={{ flex: 1 }}
          />
        )}
      </CoOwnStickyActionDock>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    paddingHorizontal: Space.md,
    paddingTop: Space.md },
  identity: {
    paddingBottom: Space.md },
  typeEyebrow: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.captionElevated.letterSpacing,
    textTransform: 'uppercase',
    marginBottom: Space.xs },
  eventTitle: {
    fontSize: TypographyV2.screenTitle.size,
    fontFamily: TypographyV2.screenTitle.fontFamily,
    letterSpacing: TypographyV2.screenTitle.letterSpacing,
    lineHeight: TypographyV2.screenTitle.lineHeight },
  section: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: Space.md,
    marginTop: Space.md,
    paddingBottom: Space.xs },
  sectionTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    letterSpacing: TypographyV2.sectionTitle.letterSpacing,
    marginBottom: Space.xs },
  body: {
    fontSize: TypographyV2.bodyCopy.size,
    fontFamily: TypographyV2.bodyCopy.fontFamily,
    letterSpacing: TypographyV2.bodyCopy.letterSpacing,
    lineHeight: TypographyV2.bodyCopy.lineHeight },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.xs,
    gap: Space.sm },
  rowLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  rowValue: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing,
    textAlign: 'right',
    flexShrink: 1,
    fontVariant: ['tabular-nums'] },
  explainerNote: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    marginTop: Space.xs },
  statusChip: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xxs,
    borderRadius: Radius.sm,
    alignSelf: 'center' },
  statusChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing },
  meterTrack: {
    height: 6,
    borderRadius: Radius.full,
    overflow: 'hidden',
    marginTop: Space.xs,
    marginBottom: Space.xs },
  meterFill: {
    height: '100%',
    borderRadius: Radius.full },
  tally: {
    marginTop: Space.sm,
    gap: Space.xxs },
  tallyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.xxs },
  tallyLabel: {
    width: 56,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  tallyBar: {
    flex: 1,
    height: 6,
    borderRadius: Radius.full,
    overflow: 'hidden' },
  tallyFill: {
    height: '100%',
    borderRadius: Radius.full },
  tallyPct: {
    width: 44,
    textAlign: 'right',
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.numericMeta.fontFamily,
    letterSpacing: TypographyV2.numericMeta.letterSpacing,
    fontVariant: ['tabular-nums'] },
  tallyTotal: {
    marginTop: Space.xs,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'] },
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderRadius: Radius.md,
    paddingHorizontal: Space.smMd,
    paddingVertical: Space.sm,
    marginTop: Space.sm },
  noteText: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  voteError: {
    marginTop: Space.sm,
    gap: Space.sm,
    alignItems: 'flex-start' },
  errorText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  docRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    minHeight: Control.row },
  docTitle: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  dockRow: {
    flexDirection: 'row',
    gap: Space.sm,
    flex: 1 } });
}
