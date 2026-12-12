import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Control, HitSlop, Space, Radius, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { KeyboardAwareScrollView } from '../platform/keyboard/KeyboardProvider';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { AppButton } from '../components/ui/AppButton';
import { ReturnReasonChoice } from '../components/returns/ReturnReasonChoice';
import { AppInput } from '../components/ui/AppInput';
import { useHaptic } from '../hooks/useHaptic';
import { Caption, Meta } from '../components/ui/Text';
import { CommerceOrder, getOrder } from '../services/commerceApi';
import { getOrderReturnCase, requestReturn, type ReturnRequestReason } from '../services/returnsApi';
import { listSupportTicketsForOrder } from '../services/supportApi';
import { validateRequestedRefundAmount } from '../utils/returnCase';
import { filterSupportTopics, SUPPORT_TOPIC_RULES, type SupportTopicRule } from '../utils/supportTopics';
import { humaniseStatus, normaliseOrderStatus } from '../components/orders/orderCapabilities';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { useSupportEvidenceFiles } from '../hooks/support/useSupportEvidenceFiles';
import {
  ORDER_SUPPORT_EVIDENCE_SLOTS,
  OrderSupportEvidenceSection,
} from '../components/support/OrderSupportEvidenceSection';
import { ApiRequestError, parseApiError } from '../lib/apiClient';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { IoniconsGlyphName } from '../theme/iconTokens';
import { createStableId } from '../utils/createStableId';
import { formatFiatAmount } from '../utils/currency';
import { formatDeadlineDateTime } from '../utils/dateFormat';
import { resolveEscrowReleaseState } from '../utils/orderDetailLogic';
import { orderSupportTopicLabelKey } from '../utils/orderSupportTopicCopy';
import {
  submitOrderSupportAttempt,
  type ConfirmedOrderReturn,
  type OrderSupportAttempt,
  type OrderSupportResult,
} from '../utils/orderSupportSubmission';


type Props = NativeStackScreenProps<RootStackParamList, 'OrderSupport'>;

interface SupportTopic extends SupportTopicRule {
  icon: IoniconsGlyphName;
}

const TOPIC_ICONS: Record<string, IoniconsGlyphName> = {
  not_received: 'car-outline',
  not_as_described: 'alert-circle-outline',
  damaged: 'bandage-outline',
  wrong_item: 'shuffle-outline',
  counterfeit: 'shield-checkmark-outline',
  parcel_issue: 'cube-outline',
  missing_contents: 'file-tray-outline',
  carrier_not_scanned: 'scan-outline',
  delivery_delayed: 'time-outline',
  parcel_not_found: 'search-outline',
  item_problem: 'alert-circle-outline',
  return: 'return-down-back-outline',
  payment_issue: 'card-outline',
  other: 'chatbubble-outline',
};

const ALL_SUPPORT_TOPICS: SupportTopic[] = SUPPORT_TOPIC_RULES.map((rule) => ({
  ...rule,
  icon: TOPIC_ICONS[rule.id] ?? 'chatbubble-outline',
}));

const TOPIC_DESC_KEY: Record<string, string> = {
  not_received: 'orderSupport.topicNotReceivedDesc',
  not_as_described: 'orderSupport.topicNotAsDescribedDesc',
  damaged: 'orderSupport.topicDamagedDesc',
  wrong_item: 'orderSupport.topicWrongItemDesc',
  counterfeit: 'orders:issue.counterfeit.desc',
  parcel_issue: 'orders:issue.parcelIssue.desc',
  missing_contents: 'orders:issue.missingContents.desc',
  carrier_not_scanned: 'orders:issue.carrierNotScanned.desc',
  delivery_delayed: 'orders:issue.deliveryDelayed.desc',
  parcel_not_found: 'orders:issue.parcelNotFound.desc',
  item_problem: 'orders:issue.itemProblem.desc',
  return: 'orderSupport.topicReturnDesc',
  payment_issue: 'orderSupport.topicPaymentDesc',
  other: 'orderSupport.topicOtherDesc' };

/**
 * Per-topic "what happens next" body — process descriptions only, never a
 * response-time commitment (the backend does not publish one for tickets).
 */
const GUIDANCE_KEY: Record<string, string> = {
  not_received: 'orderSupport.guidanceNotReceived',
  not_as_described: 'orderSupport.guidanceNotAsDescribed',
  damaged: 'orderSupport.guidanceDamaged',
  wrong_item: 'orderSupport.guidanceWrongItem',
  counterfeit: 'orderSupport.guidanceNotAsDescribed',
  parcel_issue: 'orderSupport.guidanceDamaged',
  missing_contents: 'orderSupport.guidanceWrongItem',
  carrier_not_scanned: 'orderSupport.guidanceNotReceived',
  delivery_delayed: 'orderSupport.guidanceNotReceived',
  parcel_not_found: 'orderSupport.guidanceNotReceived',
  return: 'orderSupport.guidanceReturn',
  payment_issue: 'orderSupport.guidancePayment',
  other: 'orderSupport.guidanceOther' };

export default function OrderSupportScreen(props: Props) {
  const viewerId = useStore((state) => state.currentUser?.id ?? null);
  return <OrderSupportContent key={JSON.stringify([viewerId, props.route.params?.orderId])} {...props} viewerId={viewerId} />;
}

function OrderSupportContent({ navigation, route, viewerId }: Props & { viewerId: string | null }) {
  const { orderId, categoryId } = route.params ?? {};
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();

  // Whitelist the deep-linked category — an arbitrary param value must not
  // preselect a topic that isn't in the picker.
  const [selectedTopic, setSelectedTopic] = useState<string | null>(
    categoryId && ALL_SUPPORT_TOPICS.some((topic) => topic.id === categoryId)
      ? categoryId
      : null
  );
  const [topicPickerOpen, setTopicPickerOpen] = useState(false);
  const [details, setDetails] = useState('');
  const [activeAttempt, setActiveAttempt] = useState<OrderSupportAttempt | null>(null);
  const [submission, setSubmission] = useState<OrderSupportResult | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [returnOnFile, setReturnOnFile] = useState<ConfirmedOrderReturn | null>(null);
  const [orderLoad, setOrderLoad] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [orderReload, setOrderReload] = useState(0);
  const busy = useRef(false);
  const mounted = useRef(false);
  const [order, setOrder] = React.useState<CommerceOrder | null>(null);
  // Typed evidence file list — per-file uploading/uploaded/failed state with
  // server file ids (eBay AfterSalesFileListUploader parity, docs 121 D15).
  // The ticket contract accepts at most 5 evidence URLs; this surface keeps the
  // established 3-file product cap, and the cap is the same constant the evidence
  // section reports against.
  const evidence = useSupportEvidenceFiles({
    maxFiles: ORDER_SUPPORT_EVIDENCE_SLOTS,
    show,
    haptic: { light: haptic.light },
  });
  // The reason a return is opened is a category the record has to carry, not a
  // sentence. This screen is the only surface in the app that opens a return, and it
  // used to send the literal string 'return' as the reason for every case it opened,
  // while the merchant dashboard sent a category id from the picker its buyers already
  // use. The list is the server's (RETURN_REQUEST_REASONS, validated by z.enum in
  // backend src/routes/returns.ts); RETURN_REQUEST_OPTIONS is this client's rendering
  // mirror of it, and nothing is preselected: an unanswered question is not an answer.
  const [returnReason, setReturnReason] = useState<ReturnRequestReason | null>(null);
  // Partial refund request — only shown for the 'return' topic. Prefilled
  // with the order total; the buyer can lower it for a partial refund.
  const [refundAmountText, setRefundAmountText] = useState('');
  const [refundAmountError, setRefundAmountError] = useState<string | null>(null);
  const refundPrefillKey = React.useRef<string | null>(null);

  const createSupportTicketOnApi = useStore((state) => state.createSupportTicketOnApi);
  const supportTickets = useStore((state) => state.supportTickets);
  const loadSupportTicketsForOrderFromApi = useStore((state) => state.loadSupportTicketsForOrderFromApi);

  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    setOrderLoad('loading');
    const fetchOrder = async () => {
      try {
        const fetched = await getOrder(orderId);
        if (cancelled) return;
        setOrder(fetched);
        setOrderLoad('ready');
      } catch {
        if (!cancelled) setOrderLoad('failed');
      }
    };
    void fetchOrder();
    void loadSupportTicketsForOrderFromApi(orderId).catch(() => {});
    return () => { cancelled = true; };
  }, [orderId, orderReload, loadSupportTicketsForOrderFromApi]);

  React.useEffect(() => {
    let cancelled = false;
    void getOrderReturnCase(orderId).then((record) => {
      const item = record?.returnCase;
      if (!cancelled && item?.orderId === orderId && item.status !== 'closed') {
        setReturnOnFile((previous) => previous ?? { id: item.id, stepInEligibleAt: item.stepInEligibleAt });
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [orderId, orderReload]);

  // Prefill the refund amount with the paid total when the buyer picks the
  // return topic. Keyed so it fires once per topic+order selection and never
  // clobbers an amount the buyer already typed.
  React.useEffect(() => {
    if (selectedTopic !== 'return' || !order) return;
    const key = `${selectedTopic}:${order.id}`;
    if (refundPrefillKey.current === key) return;
    refundPrefillKey.current = key;
    setRefundAmountText(order.totalGbp.toFixed(2));
    setRefundAmountError(null);
  }, [selectedTopic, order]);

  const openTicket = supportTickets.find((ticket) => ticket.orderId === orderId && ticket.status === 'open');

  const orderStatus = normaliseOrderStatus(order?.status ?? 'unknown');
  // Role gating: buyer-claim topics are meaningless (and dishonest) when
  // filed by the seller on the same order.
  const viewerIsBuyer = order ? order.buyerId === viewerId : false;
  const availableTopics = filterSupportTopics(ALL_SUPPORT_TOPICS, {
    orderStatus,
    viewerIsBuyer,
    orderLoaded: order != null,
    deliveredAt: order?.deliveredAt ?? null,
    contextualTopicId: categoryId,
  });

  // A preselected topic that turns out ineligible (wrong role, wrong status,
  // expired window) must not survive the order load — reset it.
  React.useEffect(() => {
    if (!order || !selectedTopic) return;
    if (!availableTopics.some((topic) => topic.id === selectedTopic)) {
      setSelectedTopic(null);
    }
  }, [order, selectedTopic, availableTopics]);

  // In-flight uploads block submit (the URL isn't verified yet) and failed
  // rows block it too — the user must retry or detach the file explicitly;
  // silently submitting without their chosen evidence is the dishonest path.
  // A return with no stated reason is a case nobody can tell anything about, and the
  // route would refuse it: the reason is validated before the order row is even locked.
  // A submit control that could only produce that rejection is the §11 defect, so the
  // reason is part of what makes the form submittable.
  const returnRequestIncomplete = selectedTopic === 'return' && !returnOnFile && returnReason === null;
  const canSubmit = availableTopics.some((topic) => topic.id === selectedTopic) &&
    details.trim().length > 10 && !returnRequestIncomplete && !activeAttempt && !submission &&
    !evidence.isUploading && !evidence.hasFailedFiles;

  // What a claim needs as evidence is decided by components/support/OrderSupportEvidenceSection
  // from the reason a return is opened under, or from a ticket topic's own guidance. It is
  // not decided here: this screen used to hold a map keyed by topic that said a return needed
  // no photographs while showing a picker for the same claim filed as a complaint, and the
  // control that fills a case's evidence was therefore never rendered for a return.


  const currentScope = useCallback(
    () => mounted.current && useStore.getState().currentUser?.id === viewerId,
    [viewerId],
  );

  const runAttempt = useCallback(async (attempt: OrderSupportAttempt, checkReturnFirst = false) => {
    if (busy.current || !currentScope()) return;
    busy.current = true;
    setSubmission(null);
    setFormError(null);
    setActiveAttempt(attempt);

    try {
      const result = await submitOrderSupportAttempt(attempt, {
        requestReturn,
        readReturn: getOrderReturnCase,
        createTicket: (draft, key) => {
          if (!currentScope()) return Promise.reject(new ApiRequestError('Order form closed', 409));
          return createSupportTicketOnApi(draft, key);
        },
        readTickets: listSupportTicketsForOrder,
      }, {
        checkReturnFirst,
        onReturnConfirmed: (confirmed) => {
          if (currentScope()) {
            setActiveAttempt(confirmed);
            setReturnOnFile(confirmed.confirmedReturn ?? null);
          }
        },
      });

      if (!currentScope()) return;
      if (result.kind === 'rejected' && !result.attempt.confirmedReturn) {
        setFormError(parseApiError(result.error, t('help.loadError')).message);
        return;
      }
      setSubmission(result);
      if (result.kind === 'complete') {
        void loadSupportTicketsForOrderFromApi(attempt.ticket.orderId).catch(() => {});
        show(t('orderSupport.submittedToast'), 'success');
      }
    } finally {
      busy.current = false;
      if (currentScope()) setActiveAttempt(null);
    }
  }, [createSupportTicketOnApi, currentScope, loadSupportTicketsForOrderFromApi, show, t]);

  const handleSubmit = () => {
    if (!canSubmit || busy.current || !orderId || !viewerId) return;
    const topic = availableTopics.find((candidate) => candidate.id === selectedTopic);
    if (!topic) return;

    const description = details.trim();
    const evidenceMediaUrls = evidence.uploadedUrls.length > 0 ? [...evidence.uploadedUrls] : undefined;
    const confirmedReturn = topic.id === 'return' ? returnOnFile ?? undefined : undefined;
    let returnInput: OrderSupportAttempt['returnInput'];
    let ticketDetails = description;

    if (topic.id === 'return' && !confirmedReturn) {
      if (!returnReason || !order) return;
      const result = validateRequestedRefundAmount(refundAmountText, order.totalGbp);
      if (result.error) {
        setRefundAmountError(
          result.error === 'exceeds_total'
            ? t('orderSupport.refundAmountExceeds', { amount: formatFiatAmount(order.totalGbp, 'GBP') })
            : t(result.error === 'required' ? 'orderSupport.refundAmountRequired' : 'orderSupport.refundAmountInvalid'),
        );
        haptic.light();
        return;
      }
      const requestedAmountGbp = result.amountGbp ?? undefined;
      returnInput = { reason: returnReason, description, evidenceMediaUrls, requestedAmountGbp };
      if (requestedAmountGbp !== undefined) {
        const requested = t('orderSupport.requestedRefund', { amount: formatFiatAmount(requestedAmountGbp, 'GBP') });
        ticketDetails = `${description}\n\n${requested}`;
      }
    }

    void runAttempt({
      ticket: { orderId, topicId: topic.id, topicLabel: topic.label, details: ticketDetails, evidenceMediaUrls },
      idempotencyKey: createStableId(),
      confirmedReturn,
      returnInput,
    });
  };

  const showForm = !submission && !activeAttempt;
  const activeReturn = showForm ? returnOnFile : submission?.attempt.confirmedReturn ?? activeAttempt?.confirmedReturn;
  const requiresNewReturn = selectedTopic === 'return' && !returnOnFile;
  const stepInAt = activeReturn?.stepInEligibleAt;
  const openReturn = (reference: ConfirmedOrderReturn) => {
    navigation.navigate('OrderDetail', { orderId, returnCaseId: reference.id });
  };
  const openSupportTicket = (ticketId: string) => {
    navigation.navigate('SupportTicketDetail', { ticketId });
  };
  const resume = () => {
    if (!submission || submission.kind === 'complete') return;
    void runAttempt(submission.attempt, submission.kind === 'unconfirmed' && submission.stage === 'return');
  };
  const editDetails = () => {
    setSubmission(null);
    setFormError(null);
  };
  const topic = availableTopics.find((candidate) => candidate.id === selectedTopic);
  const openTicketTopicKey = openTicket && orderSupportTopicLabelKey(openTicket.topicId);
  const projection = order?.moneyProjection;
  const escrowOnFile = !!projection && (
    projection.escrowState === 'awaiting_delivery' ||
    projection.escrowState === 'release_not_scheduled' ||
    projection.escrowState === 'protection_window'
  ) && resolveEscrowReleaseState(projection) !== null;

  return (
    <FlagshipScreen
      header={<FlagshipHeader title={t('header.orderSupport')} onBack={() => navigation.goBack()} />}
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <KeyboardAwareScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
      >
        {order ? (
          <View style={styles.orderCard}>
            <View style={styles.orderRow}>
              {order.listingImageUrl && (
                <CachedImage
                  uri={getListingCoverUri([order.listingImageUrl], '')}
                  style={styles.orderThumb}
                  contentFit="cover"
                />
              )}
              <View style={styles.orderInfo}>
                <Text style={styles.orderTitle} numberOfLines={2}>{order.listingTitle}</Text>
                <Text style={styles.orderMeta}>Order #{orderId.slice(-8).toUpperCase()}</Text>
                <Text style={styles.orderStatus}>{humaniseStatus(order.status)}</Text>
              </View>
            </View>
          </View>
        ) : (
          <View style={styles.contextState}>
            <Caption color={colors.textSecondary} accessibilityLiveRegion="polite">
              {orderLoad === 'failed' ? t('orderSupport.orderContextUnavailable') : t('common:states.loading')}
            </Caption>
            {orderLoad === 'failed' && (
              <AppButton
                title={t('help.retry')}
                variant="ghost"
                onPress={() => setOrderReload((value) => value + 1)}
              />
            )}
          </View>
        )}

        {activeReturn && (
          <View style={styles.returnSummary}>
            <AppIcon name="return-down-back-outline" size="standard" color="textPrimary" decorative />
            <View style={styles.orderInfo}>
              <Text style={styles.resultTitle} accessibilityRole="header">{t('orderSupport.returnOnFile')}</Text>
              <Caption color={colors.textSecondary}>{t('orderSupport.returnTrackBody')}</Caption>
              {stepInAt && Number.isFinite(Date.parse(stepInAt)) && (
                <Caption color={colors.textMuted}>
                  {t('orderSupport.escalationAvailableFrom', { date: formatDeadlineDateTime(stepInAt) })}
                </Caption>
              )}
              <AppButton
                title={t('orderSupport.viewReturn')}
                variant={submission?.kind === 'complete' ? 'primary' : 'secondary'}
                onPress={() => openReturn(activeReturn)}
              />
            </View>
          </View>
        )}

        {showForm ? (
          <>
            {openTicket && (
              <View style={styles.existingTicketCard}>
                <View style={styles.existingTicketRow}>
                  <AppIcon concept="help" size="md" color="brand" decorative />
                  <View style={styles.orderInfo}>
                    <Text style={styles.existingTicketLabel}>{t('orderSupport.openTicketTitle')}</Text>
                    <Caption color={colors.textMuted}>{openTicketTopicKey ? t(openTicketTopicKey) : openTicket.topicLabel}</Caption>
                  </View>
                </View>
                <AppButton
                  title={t('orderSupport.viewTicket')}
                  variant="secondary"
                  size="sm"
                  onPress={() => openSupportTicket(openTicket.id)}
                />
              </View>
            )}

            {topic && !topicPickerOpen ? (
              <AnimatedPressable
                style={[styles.topicRow, styles.topicRowSeparator]}
                onPress={() => setTopicPickerOpen(true)}
                hapticFeedback="selection"
                // The topic row declares its own `Control.row` box, so the clearance is computed
                // from that box rather than written as a zero.
                hitSlop={HitSlop.around(Control.row)}
                accessibilityRole="button"
                accessibilityState={{ expanded: false }}
                accessibilityLabel={t(orderSupportTopicLabelKey(topic.id) ?? 'orderSupport.topicOther')}
                accessibilityHint={t('orders:issueSelector.subtitle')}
              >
                <AppIcon name={topic.icon} size="standard" color="textPrimary" decorative />
                <Text style={[styles.topicLabel, styles.topicText]}>
                  {t(orderSupportTopicLabelKey(topic.id) ?? 'orderSupport.topicOther')}
                </Text>
                <Text style={styles.topicChange}>{t('commerce:checkout.change')}</Text>
              </AnimatedPressable>
            ) : (
            <View style={styles.topicsCard} accessibilityRole="radiogroup">
              {availableTopics.map((item, index) => {
                const selected = selectedTopic === item.id;
                const label = t(orderSupportTopicLabelKey(item.id) ?? 'orderSupport.topicOther');
                const description = t(TOPIC_DESC_KEY[item.id] ?? 'orderSupport.topicOtherDesc');
                return (
                  <AnimatedPressable
                    key={item.id}
                    style={[
                      styles.topicRow,
                      index < availableTopics.length - 1 && styles.topicRowSeparator,
                      selected && styles.topicRowActive,
                    ]}
                    onPress={() => {
                      setSelectedTopic(item.id);
                      setTopicPickerOpen(false);
                      setFormError(null);
                    }}
                    hapticFeedback="selection"
                    hitSlop={HitSlop.around(Control.row)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={label}
                    accessibilityHint={description}
                  >
                    <AppIcon name={item.icon} size="standard" color={selected ? 'brand' : 'textMuted'} decorative />
                    <View style={styles.topicText}>
                      <Text style={styles.topicLabel}>{label}</Text>
                      <Text style={styles.topicDesc}>{description}</Text>
                    </View>
                    <AppIcon
                      name={selected ? 'radio-button-on' : 'radio-button-off'}
                      size="sm"
                      color={selected ? 'brand' : 'textMuted'}
                      decorative
                    />
                  </AnimatedPressable>
                );
              })}
            </View>
            )}

            {topic && !(topic.id === 'return' && returnOnFile) && (
              <View style={styles.guidanceCard}>
                <View style={styles.guidanceHeader}>
                  <AppIcon concept="info" size="sm" color="brand" decorative />
                  <Text style={styles.guidanceTitle}>{t('orderSupport.whatHappensNext')}</Text>
                </View>
                <Text style={styles.guidanceBody}>{t(GUIDANCE_KEY[topic.id] ?? 'orderSupport.guidanceOther')}</Text>
                {escrowOnFile && (
                  <View style={styles.escrowNoticeRow}>
                    <AppIcon name="lock-closed" size="micro" color="successText" decorative />
                    <Text style={styles.escrowNoticeText}>{t('commerce:order.escrowTitle')}</Text>
                  </View>
                )}
              </View>
            )}

            {requiresNewReturn && (
              <ReturnReasonChoice question={t('orderSupport.returnReason')} selected={returnReason} onSelect={setReturnReason} />
            )}
            <View style={styles.detailsCard}>
              <AppInput
                value={details}
                onChangeText={(value) => {
                  setDetails(value);
                  setFormError(null);
                }}
                placeholder={t('orderSupport.detailsPlaceholder')}
                multiline
                maxLength={800}
                minRows={4}
        maxRows={8}
                accessibilityLabel={t('orderSupport.detailsA11y')}
              />
              <Text style={styles.charCount}>{details.length}/800</Text>
            </View>

            {requiresNewReturn && (
              <View>
                <Meta color={colors.textMuted} style={styles.sectionLabel}>{t('orderSupport.refundAmount')}</Meta>
                <View style={styles.detailsCard}>
                  <AppInput
                    value={refundAmountText}
                    onChangeText={(text) => {
                      setRefundAmountText(text);
                      setRefundAmountError(null);
                      setFormError(null);
                    }}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                    prefix={<Text style={styles.currencyPrefix}>£</Text>}
                    errorText={refundAmountError ?? undefined}
                    helperText={order
                      ? t('orderSupport.refundAmountPaid', { amount: formatFiatAmount(order.totalGbp, 'GBP') })
                      : t('orderSupport.refundAmountFallback')}
                    accessibilityLabel={t('orderSupport.refundAmountA11y')}
                  />
                </View>
              </View>
            )}

            <OrderSupportEvidenceSection topic={selectedTopic} returnReason={returnReason} evidence={evidence} />
            {formError && <Text style={styles.formError} accessibilityRole="alert">{formError}</Text>}
            <View style={styles.footer}>
              <AppButton
                title={t('orderSupport.submit')}
                variant="primary"
                size="lg"
                disabled={!canSubmit}
                onPress={handleSubmit}
                accessibilityLabel={t('orderSupport.submit')}
              />
            </View>
          </>
        ) : (
          <View style={styles.resultSection} accessibilityLiveRegion="polite">
            {activeAttempt && (
              <AppButton title={t('orderSupport.submitting')} loading disabled />
            )}
            {submission?.kind === 'complete' && (
              <>
                <Text style={styles.resultTitle} accessibilityRole="header">{t('orderSupport.submittedTitle')}</Text>
                <Caption color={colors.textSecondary}>
                  {t('orderSupport.submittedTicket', { id: submission.ticketId.slice(-8).toUpperCase() })}
                </Caption>
                <AppButton
                  title={t('orderSupport.viewTicket')}
                  variant={activeReturn ? 'secondary' : 'primary'}
                  onPress={() => openSupportTicket(submission.ticketId)}
                />
                <AppButton title={t('orderSupport.done')} variant="ghost" onPress={() => navigation.goBack()} />
              </>
            )}
            {submission?.kind === 'unconfirmed' && (
              <View style={styles.unconfirmedOutcome}>
                <View style={styles.unconfirmedMessage}>
                  <AppIcon concept="clock" size="standard" color="warningText" decorative />
                  <View style={styles.orderInfo}>
                    <Text style={styles.resultTitle} accessibilityRole="header">
                      {t(submission.stage === 'return' ? 'orderSupport.returnUnconfirmedTitle' : 'orderSupport.ticketUnconfirmedTitle')}
                    </Text>
                    <Caption color={colors.textSecondary}>
                      {t(submission.stage === 'return' ? 'orderSupport.returnUnconfirmedBody' : 'orderSupport.ticketUnconfirmedBody')}
                    </Caption>
                  </View>
                </View>
                <AppButton title={t(submission.stage === 'return' ? 'orderSupport.retryReturn' : 'orderSupport.retryTicket')} onPress={resume} />
              </View>
            )}
            {submission?.kind === 'blocked' && (
              <>
                <Text style={styles.resultTitle} accessibilityRole="header">{t('orderSupport.openTicketTitle')}</Text>
                <Caption color={colors.textSecondary}>{t('orderSupport.ticketBlockedBody')}</Caption>
                {submission.ticketId && (
                  <AppButton title={t('orderSupport.viewTicket')} onPress={() => openSupportTicket(submission.ticketId!)} />
                )}
                <AppButton title={t('orderSupport.retryTicket')} variant={submission.ticketId ? 'secondary' : 'primary'} onPress={resume} />
              </>
            )}
            {submission?.kind === 'return-on-file' && (
              <AppButton title={t('orderSupport.editDetails')} variant="secondary" onPress={editDetails} />
            )}
            {submission?.kind === 'rejected' && (
              <>
                <Text style={styles.resultTitle} accessibilityRole="header">{t('orderSupport.ticketRejectedTitle')}</Text>
                <Text style={styles.formError} accessibilityRole="alert">{parseApiError(submission.error, t('help.loadError')).message}</Text>
                <AppButton title={t('orderSupport.editDetails')} onPress={editDetails} />
              </>
            )}
          </View>
        )}
      </KeyboardAwareScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  content: {
    flex: 1 },
  scrollContent: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
    paddingBottom: ChromeGeometry.screenBottomInset,
    gap: Space.lg },
  sectionLabel: {
    marginLeft: Space.sm,
    marginBottom: Space.sm },
  topicsCard: {
    overflow: 'hidden' },
  guidanceCard: {
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.smPlus,
    gap: Space.xsSm },
  guidanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm },
  guidanceTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  guidanceBody: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight },
  escrowNoticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    marginTop: Space.xxs },
  escrowNoticeText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.successText },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.sm,
    minHeight: Control.row },
  topicRowSeparator: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  topicRowActive: {
    backgroundColor: colors.brandSubtle },
  topicText: {
    flex: 1 },
  topicLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    letterSpacing: TypographyV2.body.letterSpacing,
    marginBottom: Space.xxs },
  topicDesc: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  topicChange: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.brand },
  detailsCard: {
    padding: Space.md },
  currencyPrefix: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    marginRight: Space.xs },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Space.xs },
  footer: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  returnSummary: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingBottom: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  resultSection: {
    gap: Space.sm,
    paddingBottom: Space.md },
  unconfirmedOutcome: {
    gap: Space.md,
    paddingVertical: Space.sm },
  unconfirmedMessage: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm },
  resultTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    lineHeight: TypographyV2.sectionTitle.lineHeight,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary },
  contextState: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: Space.sm },
  formError: {
    fontSize: TypographyV2.body.size,
    lineHeight: TypographyV2.body.lineHeight,
    color: colors.dangerText },
  orderCard: {
    padding: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  orderThumb: {
    width: Space.xl + Space.xl - 4,
    height: Space.xl + Space.xl - 4,
    borderRadius: Radius.md },
  orderInfo: {
    flex: 1,
    gap: Space.xxs },
  orderTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  orderMeta: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  orderStatus: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.brand,
    textTransform: 'capitalize' },
  existingTicketCard: {
    padding: Space.md,
    gap: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  existingTicketRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm },
  existingTicketLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
 });
}
