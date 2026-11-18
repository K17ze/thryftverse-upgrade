import React, { useMemo, useCallback, useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Control, LetterSpacing } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader, FlagshipState } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { AppInput } from '../components/ui/AppInput';
import { useHaptic } from '../hooks/useHaptic';
import { AppStatusPill, type AppStatusTone } from '../components/ui/AppStatusPill';
import { Meta, Caption } from '../components/ui/Text';
import type {
  SupportCase,
  SupportCaseEvent,
  CaseOperationalState,
  CaseResolutionDisposition } from '../contracts/support';
import { getSupportCase, sendSupportCaseMessage, appealSupportCase, acceptCaseResolution } from '../services/supportConversationApi';
import { parseApiError } from '../lib/apiClient';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';

type Props = NativeStackScreenProps<RootStackParamList, 'SupportCaseDetail'>;

type IoniconName = keyof typeof Ionicons.glyphMap;

// ============================================================================
// STATE MAPPING — CaseOperationalState → display label + pill tone + icon
// ============================================================================
interface StateDisplay {
  labelKey: string;
  tone: AppStatusTone;
  icon: IoniconName;
}

const STATE_DISPLAY: Record<CaseOperationalState, StateDisplay> = {
  new: { labelKey: 'state.new', tone: 'pending', icon: 'time-outline' },
  triaged: { labelKey: 'state.triaged', tone: 'pending', icon: 'time-outline' },
  awaiting_customer: { labelKey: 'state.awaitingCustomer', tone: 'warning', icon: 'alert-circle-outline' },
  queued: { labelKey: 'state.queued', tone: 'pending', icon: 'hourglass-outline' },
  in_review: { labelKey: 'state.inReview', tone: 'pending', icon: 'search-outline' },
  awaiting_external: { labelKey: 'state.awaitingExternal', tone: 'pending', icon: 'globe-outline' },
  resolved: { labelKey: 'state.resolved', tone: 'success', icon: 'checkmark-circle-outline' },
  closed: { labelKey: 'state.closed', tone: 'neutral', icon: 'lock-closed-outline' } };

// ============================================================================
// RESOLUTION DISPOSITION MAPPING
// ============================================================================
const DISPOSITION_KEYS: Record<CaseResolutionDisposition, string> = {
  information_provided: 'disposition.information_provided',
  customer_withdrew: 'disposition.customer_withdrew',
  seller_resolved: 'disposition.seller_resolved',
  refund_approved: 'disposition.refund_approved',
  refund_denied: 'disposition.refund_denied',
  return_approved: 'disposition.return_approved',
  not_eligible: 'disposition.not_eligible',
  no_violation: 'disposition.no_violation',
  violation_actioned: 'disposition.violation_actioned',
  duplicate: 'disposition.duplicate',
  merged: 'disposition.merged',
  external_dispute: 'disposition.external_dispute',
  unable_to_resolve: 'disposition.unable_to_resolve' };

// ============================================================================
// PRIORITY MAPPING — subtle indicator, not decorative
// ============================================================================
interface PriorityDisplay {
  labelKey: string;
  color: 'dangerText' | 'warningText' | 'textSecondary' | 'textMuted';
}

const PRIORITY_DISPLAY: Record<SupportCase['priority'], PriorityDisplay> = {
  urgent: { labelKey: 'priority.urgent', color: 'dangerText' },
  high: { labelKey: 'priority.high', color: 'warningText' },
  normal: { labelKey: 'priority.normal', color: 'textSecondary' },
  low: { labelKey: 'priority.low', color: 'textMuted' } };

type TranslateFn = ReturnType<typeof useAppTranslation>['t'];

// ============================================================================
// ACTOR ROLE MAPPING — attribution is real; unknown roles fall back to the
// pretty-printed backend value, never an invented label.
// ============================================================================
function actorRoleLabel(role: string, t: TranslateFn): string {
  switch (role) {
    case 'customer':
      return t('actor.customer');
    case 'agent_ai':
      return t('actor.agentAi');
    case 'agent_human':
      return t('actor.agentHuman');
    case 'system':
      return t('actor.system');
    default:
      return role.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

// ============================================================================
// EVENT LABEL + PAYLOAD SUMMARY
// ============================================================================
interface EventRender {
  label: string;
  summary: string | null;
}

function renderEvent(event: SupportCaseEvent, t: TranslateFn): EventRender {
  const p = event.payload;
  const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
  const dispositionLabel = (raw: string | null): string | null => {
    if (!raw) return null;
    const key = DISPOSITION_KEYS[raw as CaseResolutionDisposition];
    // Unknown disposition — surface the real backend value rather than hide it.
    return key ? t(key) : raw;
  };

  switch (event.eventType) {
    case 'case_created': {
      const issueType = str(p.issueType);
      return {
        label: t('event.case_created'),
        summary: issueType ? t('case.eventIssue', { type: issueType }) : null };
    }
    case 'evidence_received': {
      const count = typeof p.count === 'number' ? p.count : null;
      return {
        label: t('event.evidence_received'),
        summary: count != null ? t('case.eventEvidenceCount', { count }) : null };
    }
    case 'assigned': {
      const team = str(p.team) ?? str(p.assignedTeam);
      const operator = str(p.operatorName) ?? str(p.assignedOperatorName);
      const target = team && operator ? `${team} · ${operator}` : team ?? operator;
      return {
        label: t('event.assigned'),
        summary: target ? t('case.eventAssignedTo', { target }) : null };
    }
    case 'additional_information_requested': {
      const question = str(p.question) ?? str(p.detail);
      return { label: t('event.additional_information_requested'), summary: question };
    }
    case 'external_update': {
      const detail = str(p.detail) ?? str(p.statusDetail) ?? str(p.summary);
      return { label: t('event.external_update'), summary: detail };
    }
    case 'decision_made': {
      const dispositionRaw = str(p.disposition);
      const reason = str(p.reason) ?? str(p.rationale);
      const summary = [dispositionLabel(dispositionRaw), reason].filter(Boolean).join(' — ') || null;
      return { label: t('event.decision_made'), summary };
    }
    case 'customer_notified': {
      const subject = str(p.subject) ?? str(p.channel);
      return { label: t('event.customer_notified'), summary: subject };
    }
    case 'appeal_requested': {
      const reason = str(p.reason);
      return { label: t('event.appeal_requested'), summary: reason };
    }
    case 'case_resolved': {
      return { label: t('event.case_resolved'), summary: dispositionLabel(str(p.disposition)) };
    }
    case 'case_closed': {
      return { label: t('event.case_closed'), summary: dispositionLabel(str(p.disposition)) };
    }
    case 'customer_message': {
      const body = str(p.body) ?? str(p.message);
      return { label: t('case.eventInfoAdded'), summary: body };
    }
    default: {
      const detail = str(p.detail) ?? str(p.summary);
      return {
        label: event.eventType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        summary: detail };
    }
  }
}

// ============================================================================
// CONTEXT LINKS — derived from event payloads (data-driven, not fabricated)
// ============================================================================
type ContextLinkKind = 'order' | 'listing' | 'payout';
interface ContextLink {
  kind: ContextLinkKind;
  id: string;
}

function extractContextLinks(events: SupportCaseEvent[]): ContextLink[] {
  const links: ContextLink[] = [];
  const seen = new Set<string>();
  for (const e of events) {
    const p = e.payload;
    const orderId = typeof p.orderId === 'string' ? p.orderId : null;
    const listingId = typeof p.listingId === 'string' ? p.listingId : null;
    const payoutId = typeof p.payoutId === 'string' ? p.payoutId : null;
    if (orderId && !seen.has(`order:${orderId}`)) {
      seen.add(`order:${orderId}`);
      links.push({ kind: 'order', id: orderId });
    }
    if (listingId && !seen.has(`listing:${listingId}`)) {
      seen.add(`listing:${listingId}`);
      links.push({ kind: 'listing', id: listingId });
    }
    if (payoutId && !seen.has(`payout:${payoutId}`)) {
      seen.add(`payout:${payoutId}`);
      links.push({ kind: 'payout', id: payoutId });
    }
  }
  return links;
}

function contextLinkLabel(kind: ContextLinkKind, t: TranslateFn): string {
  switch (kind) {
    case 'order':
      return t('case.contextOrder');
    case 'listing':
      return t('case.contextListing');
    case 'payout':
      return t('case.contextPayout');
  }
}

function contextLinkIcon(kind: ContextLinkKind): IoniconName {
  switch (kind) {
    case 'order':
      return 'bag-handle-outline';
    case 'listing':
      return 'document-text-outline';
    case 'payout':
      return 'card-outline';
  }
}

function contextLinkRoute(kind: ContextLinkKind, id: string): { name: keyof RootStackParamList; params: Record<string, unknown> } | null {
  switch (kind) {
    case 'order':
      return { name: 'OrderDetail', params: { orderId: id } };
    case 'listing':
      return { name: 'ItemDetail', params: { itemId: id } };
    case 'payout':
      return null;
  }
}

// ============================================================================
// TIMESTAMP FORMATTING
// ============================================================================
function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit' });
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric' });
}

// ============================================================================
// COMPONENT
// ============================================================================
export default function SupportCaseDetailScreen({ navigation, route }: Props) {
  const { caseId } = route.params ?? {};
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();

  const [caseRecord, setCaseRecord] = useState<SupportCase | null>(null);
  const [events, setEvents] = useState<SupportCaseEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [appealing, setAppealing] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });
  const inputRef = useRef<React.ComponentRef<typeof AppInput>>(null);

  // ── Load case + events ──────────────────────────────────────────────────
  const loadCase = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await getSupportCase(caseId);
      setCaseRecord(res.case);
      setEvents(res.events);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [caseId]);

  useEffect(() => {
    void loadCase();
  }, [loadCase]);

  // ── Derived data ─────────────────────────────────────────────────────────
  const publicEvents = useMemo(
    () => events.filter((e) => e.isPublic).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    [events]
  );

  const contextLinks = useMemo(() => extractContextLinks(events), [events]);

  const hasAppealed = useMemo(
    () => events.some((e) => e.eventType === 'appeal_requested'),
    [events]
  );

  const canAppeal = useMemo(() => {
    if (!caseRecord) return false;
    const isFinalState = caseRecord.operationalState === 'resolved' || caseRecord.operationalState === 'closed';
    return isFinalState && !hasAppealed;
  }, [caseRecord, hasAppealed]);

  // Accept-resolution is narrower than appeal: it only exists while a
  // decision is on the table — a disposition recorded, state resolved,
  // and no appeal already filed.
  const canAcceptResolution = useMemo(() => {
    if (!caseRecord) return false;
    return (
      caseRecord.resolutionDisposition != null &&
      caseRecord.operationalState === 'resolved' &&
      !hasAppealed
    );
  }, [caseRecord, hasAppealed]);

  const canSendMessage = useMemo(() => {
    if (!caseRecord) return false;
    return caseRecord.operationalState !== 'closed';
  }, [caseRecord]);

  const stateDisplay = caseRecord ? STATE_DISPLAY[caseRecord.operationalState] : null;
  const priorityDisplay = caseRecord ? PRIORITY_DISPLAY[caseRecord.priority] : null;
  const priorityColor = priorityDisplay ? colors[priorityDisplay.color] : colors.textMuted;

  // ── Handlers ─────────────────────────────────────────────────────────────
  const handleSendMessage = useCallback(async () => {
    const trimmed = messageText.trim();
    if (!trimmed || !caseRecord || sendingMessage) return;
    setSendingMessage(true);
    haptic.medium();
    try {
      const event = await sendSupportCaseMessage(caseRecord.id, trimmed);
      setEvents((prev) => [...prev, event]);
      setMessageText('');
      show(t('case.sentToast'), 'success');
    } catch {
      show(t('case.sendError'), 'error');
    } finally {
      setSendingMessage(false);
    }
  }, [messageText, caseRecord, sendingMessage, haptic, show, t]);

  const handleAppeal = useCallback(() => {
    if (!caseRecord || appealing) return;
    haptic.heavy();
    setConfirmSheet({
      visible: true,
      title: t('case.appealTitle'),
      message: t('case.appealBody'),
      confirmLabel: t('case.appealConfirm'),
      onConfirm: async () => {
        if (!caseRecord) return;
        setAppealing(true);
        try {
          const event = await appealSupportCase(caseRecord.id, t('case.appealReason'));
          setEvents((prev) => [...prev, event]);
          // The appeal reopens the case server-side (it leaves the terminal
          // state and re-enters the ops queue), so re-read rather than keep
          // rendering the case as Closed with its message input hidden.
          void loadCase();
          show(t('case.appealToast'), 'success');
        } catch {
          show(t('case.appealError'), 'error');
        } finally {
          setAppealing(false);
        }
      } });
  }, [caseRecord, appealing, haptic, show, setConfirmSheet, t, loadCase]);

  const handleAcceptResolution = useCallback(() => {
    if (!caseRecord || accepting) return;
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('case.acceptTitle'),
      message: t('case.acceptBody'),
      confirmLabel: t('case.acceptConfirm'),
      onConfirm: async () => {
        if (!caseRecord) return;
        setAccepting(true);
        try {
          await acceptCaseResolution(caseRecord.id);
          setCaseRecord((prev) => (prev ? { ...prev, operationalState: 'closed' } : prev));
          show(t('case.acceptToast'), 'success');
        } catch (error) {
          const parsed = parseApiError(error);
          if (parsed.status === 409 && parsed.code === 'CASE_CLOSED') {
            // Already closed elsewhere — converge to the server's truth, and say what the
            // server says rather than reporting an acceptance this press did not perform.
            setCaseRecord((prev) => (prev ? { ...prev, operationalState: 'closed' } : prev));
            show(t('case.acceptAlreadyClosed'), 'info');
          } else if (parsed.status === 409 && parsed.code === 'CASE_NOT_RESOLVED') {
            // The decision changed under us — refetch, don't fake-closed.
            void loadCase();
            show(t('case.acceptNotResolved'), 'info');
          } else {
            show(t('case.acceptError'), 'error');
          }
        } finally {
          setAccepting(false);
        }
      } });
  }, [caseRecord, accepting, haptic, show, setConfirmSheet, loadCase, t]);

  const handleContextLinkPress = useCallback(
    (link: ContextLink) => {
      const route = contextLinkRoute(link.kind, link.id);
      if (!route) {
        haptic.light();
        show(t('case.contextUnavailable', { kind: contextLinkLabel(link.kind, t) }), 'info');
        return;
      }
      haptic.light();
      navigation.navigate(route.name as 'OrderDetail', route.params as { orderId: string });
    },
    [navigation, haptic, show, t]
  );

  // ── Loading state ────────────────────────────────────────────────────────
  if (loading) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('header.case')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState variant="loading" title={t('case.loadingTitle')} subtitle={t('case.loadingSub')} />
      </FlagshipScreen>
    );
  }

  // ── Error state ──────────────────────────────────────────────────────────
  if (error) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('header.case')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState
          variant="error"
          title={t('case.errorTitle')}
          subtitle={t('case.errorSub')}
          actionLabel={t('case.retry')}
          onAction={loadCase}
        />
      </FlagshipScreen>
    );
  }

  // ── Not-found state ──────────────────────────────────────────────────────
  if (!caseRecord) {
    return (
      <FlagshipScreen
        scrollEnabled={false}
        header={<FlagshipHeader title={t('header.case')} onBack={() => navigation.goBack()} />}
      >
        <FlagshipState
          variant="unavailable"
          title={t('case.notFound')}
          subtitle={t('case.notFoundSub')}
          actionLabel={t('case.goBack')}
          onAction={() => navigation.goBack()}
        />
      </FlagshipScreen>
    );
  }

  const createdDate = formatDate(caseRecord.createdAt);
  const updatedDate = formatDate(caseRecord.updatedAt);

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('header.case')} onBack={() => navigation.goBack()} />}
      contentStyle={styles.content}
    >
      {/* ── Case identity — flat canvas, no card ─────────────────────────── */}
      <View style={styles.identityBlock}>
        <View style={styles.identityRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.issueType}>{caseRecord.issueType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</Text>
            <Caption color={colors.textMuted} style={styles.caseId}>
              {t('case.caseId', { id: caseRecord.id.slice(-8).toUpperCase() })}
            </Caption>
          </View>
          {stateDisplay && (
            <AppStatusPill
              variant="block"
              tone={stateDisplay.tone}
              label={t(stateDisplay.labelKey)}
              icon={stateDisplay.icon}
            />
          )}
        </View>

        {/* Meta row — priority + dates, hairline separator */}
        <View style={styles.metaRow}>
          {priorityDisplay && (
            <View style={styles.metaItem}>
              <View style={styles.priorityValueRow}>
                <View style={[styles.priorityDot, { backgroundColor: priorityColor }]} />
                <Text style={[styles.metaValue, { color: priorityColor }]}>{t(priorityDisplay.labelKey)}</Text>
              </View>
            </View>
          )}
          <View style={styles.metaItem}>
            <Text style={styles.metaValue}>{createdDate}</Text>
          </View>
          {createdDate !== updatedDate && (
            <View style={styles.metaItem}>
              <Text style={styles.metaValue}>{updatedDate}</Text>
            </View>
          )}
        </View>
      </View>

      {/* ── Requested outcome — flat text block, hairline separator ─────── */}
      {caseRecord.requestedOutcome && (
        <View style={styles.section}>
          <Text style={styles.outcomeText}>{caseRecord.requestedOutcome}</Text>
        </View>
      )}

      {/* ── Resolution disposition — flat text block ─────────────────────── */}
      {caseRecord.resolutionDisposition && (
        <View style={styles.section}>
          <Text style={styles.outcomeText}>
            {/* Unknown disposition → surface the raw backend value. */}
            {DISPOSITION_KEYS[caseRecord.resolutionDisposition]
              ? t(DISPOSITION_KEYS[caseRecord.resolutionDisposition])
              : caseRecord.resolutionDisposition.replace(/_/g, ' ')}
          </Text>
        </View>
      )}

      {/* ── Related context — flat rows with hairline separators ─────────── */}
      {contextLinks.length > 0 && (
        <View style={styles.section}>
          <View style={styles.contextList}>
            {contextLinks.map((link, index) => (
              <React.Fragment key={`${link.kind}:${link.id}`}>
                <AnimatedPressable
                  style={styles.contextRow}
                  onPress={() => handleContextLinkPress(link)}
                  activeOpacity={0.7}
                  scaleValue={0.98}
                  hapticFeedback="light"
                  accessibilityRole="button"
                  accessibilityLabel={`${contextLinkLabel(link.kind, t)} ${link.id.slice(-8).toUpperCase()}`}
                >
                  <AppIcon name={contextLinkIcon(link.kind)} size="sm" color="textSecondary" decorative />
                  <Text style={styles.contextLabel}>{contextLinkLabel(link.kind, t)}</Text>
                  <Text style={styles.contextId}>#{link.id.slice(-8).toUpperCase()}</Text>
                  <AppIcon name="chevron-forward" size="sm" color="textMuted" decorative />
                </AnimatedPressable>
                {index < contextLinks.length - 1 && <View style={styles.hairline} />}
              </React.Fragment>
            ))}
          </View>
        </View>
      )}

      {/* ── Timeline — vertical line with dots, flat (no card) ───────────── */}
      <View style={styles.section}>
        {publicEvents.length === 0 ? (
          <Text style={styles.emptyTimelineText}>{t('case.emptyTimeline')}</Text>
        ) : (
          <View style={styles.timeline}>
            {publicEvents.map((event, index) => {
              const rendered = renderEvent(event, t);
              const isLast = index === publicEvents.length - 1;
              const isCustomer = event.actorRole === 'customer';
              return (
                <View key={event.id} style={styles.timelineRow}>
                  <View style={styles.timelineRail}>
                    <View style={[styles.timelineDot, isCustomer && styles.timelineDotCustomer]} />
                    {!isLast && <View style={styles.timelineLine} />}
                  </View>
                  <View style={styles.timelineContent}>
                    <Text style={styles.timelineLabel}>{rendered.label}</Text>
                    {rendered.summary && (
                      <Text style={styles.timelineSummary} numberOfLines={3}>{rendered.summary}</Text>
                    )}
                    <View style={styles.timelineMeta}>
                      <Text style={styles.timelineActor}>{actorRoleLabel(event.actorRole, t)}</Text>
                      <Text style={styles.timelineTime}>{formatTimestamp(event.createdAt)}</Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </View>

      {/* ── Decision actions — accept closes the case; appeal contests it ── */}
      {(canAcceptResolution || canAppeal) && (
        <View style={styles.section}>
          {canAcceptResolution && (
            <AppButton
              title={t('case.acceptAction')}
              variant="primary"
              size="lg"
              icon={<AppIcon name="checkmark-circle-outline" size="sm" color="background" decorative />}
              onPress={handleAcceptResolution}
              loading={accepting}
              disabled={accepting || appealing}
              hapticFeedback="medium"
              accessibilityLabel={t('case.acceptA11y')}
              accessibilityHint={t('case.acceptHint')}
              style={styles.fullWidth}
            />
          )}
          {canAppeal && (
            <AppButton
              title={t('case.appealAction')}
              variant="secondary"
              size="lg"
              icon={<AppIcon name="arrow-undo-circle-outline" size="sm" color="textPrimary" decorative />}
              onPress={handleAppeal}
              loading={appealing}
              disabled={appealing || accepting}
              hapticFeedback="heavy"
              accessibilityLabel={t('case.appealA11y')}
              accessibilityHint={t('case.appealHint')}
              style={styles.fullWidth}
            />
          )}
        </View>
      )}

      {/* ── Message input — add information to the case ───────────────────── */}
      {canSendMessage && (
        <View style={styles.messageSection}>
          <Meta color={colors.textMuted} style={styles.sectionLabel}>{t('case.addInformation')}</Meta>
          <AppInput
            ref={inputRef}
            value={messageText}
            onChangeText={setMessageText}
            placeholder={t('case.messagePlaceholder')}
            multiline
            appearance="filled"
            inputStyle={styles.messageInput}
            inputContainerStyle={styles.messageInputContainer}
          />
          <AppButton
            title={t('case.send')}
            variant="primary"
            size="md"
            onPress={handleSendMessage}
            loading={sendingMessage}
            disabled={!messageText.trim() || sendingMessage}
            hapticFeedback="medium"
            accessibilityLabel={t('case.sendA11y')}
            accessibilityHint={t('case.sendHint')}
            style={styles.sendBtn}
          />
        </View>
      )}

      {/* ── Closed notice — when no message input is available ────────────── */}
      {/* Two closed states, two truths. The appeal control above is this screen's sanctioned
          reopen path — backend/api/src/routes/support.ts:640-673 moves a closed case back to
          'queued' and re-arms the response clock — so a closed case that can still be
          appealed names the control that is actually on the screen. Where no appeal is
          available, contacting support is the only way back, and the notice says that. */}
      {!canSendMessage && (
        <View style={styles.closedNotice}>
          <AppIcon name="lock-closed-outline" size="sm" color="textMuted" decorative />
          <Text style={styles.closedNoticeText}>
            {canAppeal ? t('case.closedNoticeAppealable') : t('case.closedNotice')}
          </Text>
        </View>
      )}

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('case.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />
    </FlagshipScreen>
  );
}

// ============================================================================
// STYLES
// ============================================================================
function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    content: {
      paddingHorizontal: Space.md,
      paddingTop: Space.md,
      gap: Space.lg,
      paddingBottom: Space.xxl },

    // ── Identity ──
    identityBlock: {
      gap: Space.md },
    identityRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.md },
    issueType: {
      fontSize: TypographyV2.sectionTitle.size,
      lineHeight: TypographyV2.sectionTitle.lineHeight,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing,
      color: colors.textPrimary },
    caseId: {
      marginTop: Space.xxs,
      letterSpacing: TypographyV2.meta.letterSpacing },
    metaRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: Space.lg,
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.border,
      paddingTop: Space.md },
    metaItem: {
      gap: Space.xxs },
    metaValue: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    priorityValueRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs },
    priorityDot: {
      width: 6,
      height: 6,
      borderRadius: Radius.full },

    // ── Sections ──
    section: {
      gap: Space.sm },
    sectionLabel: {
      letterSpacing: LetterSpacing.normal },
    outcomeText: {
      fontSize: TypographyV2.body.size,
      lineHeight: TypographyV2.body.lineHeight + 4,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },

    // ── Context links ──
    contextList: {
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.border },
    contextRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.md },
    contextLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary },
    contextId: {
      flex: 1,
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textSecondary },
    hairline: {
      height: Stroke.hairline,
      backgroundColor: colors.border },

    // ── Timeline ──
    timeline: {
      paddingTop: Space.xs },
    timelineRow: {
      flexDirection: 'row',
      gap: Space.md },
    timelineRail: {
      width: 12,
      alignItems: 'center' },
    timelineDot: {
      width: 8,
      height: 8,
      borderRadius: Radius.full,
      backgroundColor: colors.brand,
      marginTop: Space.xs },
    timelineDotCustomer: {
      backgroundColor: colors.textPrimary },
    timelineLine: {
      width: Stroke.standard,
      flex: 1,
      backgroundColor: colors.border,
      marginTop: Space.xxs,
      minHeight: Space.lg },
    timelineContent: {
      flex: 1,
      paddingBottom: Space.lg },
    timelineLabel: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.body.letterSpacing },
    timelineSummary: {
      fontSize: TypographyV2.bodyCopy.size,
      lineHeight: TypographyV2.bodyCopy.lineHeight,
      fontFamily: TypographyV2.bodyCopy.fontFamily,
      color: colors.textSecondary,
      marginTop: Space.xxs },
    timelineMeta: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.xs,
      marginTop: Space.xs },
    timelineActor: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    timelineTime: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.meta.fontFamily,
      color: colors.textMuted },
    emptyTimelineText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted,
      paddingVertical: Space.md },

    // ── Actions ──
    fullWidth: {
      width: '100%' },

    // ── Message input ──
    messageSection: {
      gap: Space.sm },
    messageInputContainer: {
      minHeight: 72,
      alignItems: 'flex-start' },
    messageInput: {
      paddingVertical: Space.sm },
    sendBtn: {
      alignSelf: 'flex-start' },

    // ── Closed notice ──
    closedNotice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.md,
      borderTopWidth: Stroke.hairline,
      borderTopColor: colors.border },
    closedNoticeText: {
      flex: 1,
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.body.fontFamily,
      color: colors.textMuted } });
}
