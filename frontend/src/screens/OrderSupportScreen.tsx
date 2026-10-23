import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useToast } from '../context/ToastContext';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke } from '../theme/designTokens';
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
import { requestReturn, type ReturnRequestReason } from '../services/returnsApi';
import { validateRequestedRefundAmount } from '../utils/returnCase';
import { filterSupportTopics, SUPPORT_TOPIC_RULES, type SupportTopicRule } from '../utils/supportTopics';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { normaliseOrderStatus } from '../components/orders/orderCapabilities';
import { CachedImage } from '../components/CachedImage';
import { getListingCoverUri } from '../utils/media';
import { useSupportEvidenceFiles } from '../hooks/support/useSupportEvidenceFiles';
import { SupportEvidenceFileList } from '../components/support/SupportEvidenceFileList';
import { parseApiError, ApiRequestError } from '../lib/apiClient';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { IoniconsGlyphName } from '../theme/iconTokens';


type Props = NativeStackScreenProps<RootStackParamList, 'OrderSupport'>;

interface SupportTopic extends SupportTopicRule {
  icon: IoniconsGlyphName;
}

const TOPIC_ICONS: Record<string, IoniconsGlyphName> = {
  not_received: 'car-outline',
  not_as_described: 'alert-circle-outline',
  damaged: 'bandage-outline',
  wrong_item: 'shuffle-outline',
  return: 'return-down-back-outline',
  payment_issue: 'card-outline',
  other: 'chatbubble-outline',
};

const ALL_SUPPORT_TOPICS: SupportTopic[] = SUPPORT_TOPIC_RULES.map((rule) => ({
  ...rule,
  icon: TOPIC_ICONS[rule.id] ?? 'chatbubble-outline',
}));

/**
 * Localised display copy keyed by topic id. The canonical English `label`
 * stays on the rule and is what gets stored on the ticket — these keys only
 * drive what the picker renders.
 */
const TOPIC_LABEL_KEY: Record<string, string> = {
  not_received: 'orderSupport.topicNotReceived',
  not_as_described: 'orderSupport.topicNotAsDescribed',
  damaged: 'orderSupport.topicDamaged',
  wrong_item: 'orderSupport.topicWrongItem',
  return: 'orderSupport.topicReturn',
  payment_issue: 'orderSupport.topicPayment',
  other: 'orderSupport.topicOther' };

const TOPIC_DESC_KEY: Record<string, string> = {
  not_received: 'orderSupport.topicNotReceivedDesc',
  not_as_described: 'orderSupport.topicNotAsDescribedDesc',
  damaged: 'orderSupport.topicDamagedDesc',
  wrong_item: 'orderSupport.topicWrongItemDesc',
  return: 'orderSupport.topicReturnDesc',
  payment_issue: 'orderSupport.topicPaymentDesc',
  other: 'orderSupport.topicOtherDesc' };

/**
 * Reason-specific evidence guidance.
 * The report (§11.4) requires that we only ask for evidence needed by the
 * chosen reason — no accusatory photo theatre for change-of-mind returns.
 */
const EVIDENCE_GUIDANCE: Record<string, { needsPhotos: boolean; hintKey: string | null }> = {
  not_received: { needsPhotos: false, hintKey: null },
  not_as_described: { needsPhotos: true, hintKey: 'orderSupport.evidenceHintDiscrepancy' },
  damaged: { needsPhotos: true, hintKey: 'orderSupport.evidenceHintDamage' },
  wrong_item: { needsPhotos: true, hintKey: 'orderSupport.evidenceHintWrongItem' },
  return: { needsPhotos: false, hintKey: null },
  payment_issue: { needsPhotos: false, hintKey: null },
  other: { needsPhotos: false, hintKey: 'orderSupport.evidenceHintOptional' } };

/**
 * Per-topic "what happens next" body — process descriptions only, never a
 * response-time commitment (the backend does not publish one for tickets).
 */
const GUIDANCE_KEY: Record<string, string> = {
  not_received: 'orderSupport.guidanceNotReceived',
  not_as_described: 'orderSupport.guidanceNotAsDescribed',
  damaged: 'orderSupport.guidanceDamaged',
  wrong_item: 'orderSupport.guidanceWrongItem',
  return: 'orderSupport.guidanceReturn',
  payment_issue: 'orderSupport.guidancePayment',
  other: 'orderSupport.guidanceOther' };

/**
 * One-line outcome preview shown as a final confirmation right before the
 * submit button. Reduces uncertainty about what happens next.
 */
const OUTCOME_KEY: Record<string, string> = {
  not_received: 'orderSupport.outcomeNotReceived',
  not_as_described: 'orderSupport.outcomeNotAsDescribed',
  damaged: 'orderSupport.outcomeDamaged',
  wrong_item: 'orderSupport.outcomeWrongItem',
  return: 'orderSupport.outcomeReturn',
  payment_issue: 'orderSupport.outcomePayment',
  other: 'orderSupport.outcomeOther' };

export default function OrderSupportScreen({ navigation, route }: Props) {
  const { orderId, categoryId } = route.params ?? {};
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('support');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { show } = useToast();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const viewerId = useStore((state) => state.currentUser?.id ?? null);

  // Whitelist the deep-linked category — an arbitrary param value must not
  // preselect a topic that isn't in the picker.
  const [selectedTopic, setSelectedTopic] = useState<string | null>(
    categoryId && ALL_SUPPORT_TOPICS.some((topic) => topic.id === categoryId)
      ? categoryId
      : null
  );
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [submittedTicketId, setSubmittedTicketId] = useState<string | null>(null);
  // True when the return request hit 409: a case was already open, so this
  // submission did NOT start a new one — the confirmation must say so.
  const [returnAlreadyOpen, setReturnAlreadyOpen] = useState(false);
  const [order, setOrder] = React.useState<CommerceOrder | null>(null);
  // Typed evidence file list — per-file uploading/uploaded/failed state with
  // server file ids (eBay AfterSalesFileListUploader parity, docs 121 D15).
  // The ticket contract accepts at most 5 evidence URLs; this surface keeps
  // the established 3-file product cap.
  const evidence = useSupportEvidenceFiles({
    maxFiles: 3,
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
  const getSupportTicketsForOrder = useStore((state) => state.getSupportTicketsForOrder);
  const loadSupportTicketsForOrderFromApi = useStore((state) => state.loadSupportTicketsForOrderFromApi);

  React.useEffect(() => {
    let cancelled = false;
    const fetchOrder = async () => {
      try {
        const fetched = await getOrder(orderId);
        if (!cancelled) setOrder(fetched);
      } catch {
        // Order context unavailable; support form still usable
      }
    };
    void fetchOrder();
    void loadSupportTicketsForOrderFromApi(orderId);
    return () => { cancelled = true; };
  }, [orderId, loadSupportTicketsForOrderFromApi]);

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

  const existingTickets = getSupportTicketsForOrder(orderId);
  const openTicket = existingTickets.find((t) => t.status === 'open');

  const orderStatus = normaliseOrderStatus(order?.status ?? 'unknown');
  // Role gating: buyer-claim topics are meaningless (and dishonest) when
  // filed by the seller on the same order.
  const viewerIsBuyer = order ? order.buyerId === viewerId : false;
  const availableTopics = filterSupportTopics(ALL_SUPPORT_TOPICS, {
    orderStatus,
    viewerIsBuyer,
    orderLoaded: order != null,
    deliveredAt: order?.deliveredAt ?? null,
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
  const returnRequestIncomplete = selectedTopic === 'return' && returnReason === null;
  const canSubmit = selectedTopic && details.trim().length > 10 && !returnRequestIncomplete
    && !isSubmitting && !isSubmitted && !evidence.isUploading && !evidence.hasFailedFiles;

  // Reason-specific evidence: only show the photo section when the chosen
  // reason actually needs it (or allows it as optional for "other").
  const evidenceConfig = selectedTopic ? EVIDENCE_GUIDANCE[selectedTopic] : null;
  const showEvidence = !!(evidenceConfig && (evidenceConfig.needsPhotos || selectedTopic === 'other'));


  const handleSubmit = useCallback(async () => {
    if (!canSubmit) return;
    haptic.medium();

    // Refund amount validation for the return topic — checked against the
    // paid order total before anything is submitted. When the order hasn't
    // loaded, fall back to parse-only validation; the server enforces the
    // bound regardless.
    let requestedAmountGbp: number | undefined;
    if (selectedTopic === 'return') {
      if (order) {
        const result = validateRequestedRefundAmount(refundAmountText, order.totalGbp);
        if (result.error) {
          setRefundAmountError(
            result.error === 'exceeds_total'
              ? t('orderSupport.refundAmountExceeds', {
                  amount: formatFromFiat(order.totalGbp, 'GBP', { displayMode: 'fiat' }) })
              : result.error === 'required'
                ? t('orderSupport.refundAmountRequired')
                : t('orderSupport.refundAmountInvalid')
          );
          haptic.light();
          return;
        }
        requestedAmountGbp = result.amountGbp ?? undefined;
      } else {
        const parsed = validateRequestedRefundAmount(refundAmountText, Number.MAX_SAFE_INTEGER);
        if (parsed.error && parsed.error !== 'exceeds_total') {
          setRefundAmountError(
            parsed.error === 'required'
              ? t('orderSupport.refundAmountRequired')
              : t('orderSupport.refundAmountInvalid')
          );
          haptic.light();
          return;
        }
        requestedAmountGbp = parsed.amountGbp ?? undefined;
      }
    }

    setIsSubmitting(true);

    try {
      const topic = ALL_SUPPORT_TOPICS.find((tp) => tp.id === selectedTopic)!;

      // A return request opens a real return case — the authoritative record
      // the seller and platform act on — before the support ticket that
      // tracks the conversation. A 409 means a case already exists for this
      // order; that is a valid state, so the ticket still proceeds.
      let existingReturn = false;
      if (selectedTopic === 'return') {
        if (returnReason === null) {
          // canSubmit already refuses this submission. The guard stays because a case is
          // never opened with a reason invented here: the category is chosen or nothing
          // is sent at all.
          setIsSubmitting(false);
          haptic.light();
          return;
        }
        try {
          await requestReturn(orderId, {
            // The category the buyer chose, not a word this screen invented. The route
            // validates it before it touches the order row, and the buyer's own account
            // travels beside it in description — which is what the case is decided on.
            reason: returnReason,
            description: details.trim(),
            evidenceMediaUrls: evidence.uploadedUrls.length > 0 ? evidence.uploadedUrls : undefined,
            requestedAmountGbp });
        } catch (returnError) {
          const alreadyOpen =
            returnError instanceof ApiRequestError && returnError.status === 409;
          if (!alreadyOpen) throw returnError;
          existingReturn = true;
        }
      }

      const ticketDetails =
        selectedTopic === 'return' && requestedAmountGbp !== undefined
          ? `${details.trim()}\n\nRequested refund: £${requestedAmountGbp.toFixed(2)}`
          : details.trim();

      const ticketId = await createSupportTicketOnApi({
        orderId,
        topicId: topic.id,
        topicLabel: topic.label,
        details: ticketDetails,
        evidenceMediaUrls: evidence.uploadedUrls.length > 0 ? evidence.uploadedUrls : undefined });

      setIsSubmitting(false);
      setIsSubmitted(true);
      setReturnAlreadyOpen(existingReturn);
      setSubmittedTicketId(ticketId);
      show(t('orderSupport.submittedToast'), 'success');
    } catch (err) {
      setIsSubmitting(false);
      const parsed = parseApiError(err);
      show(parsed.message, 'error');
    }
  }, [canSubmit, returnReason, haptic, createSupportTicketOnApi, orderId, selectedTopic, details, evidence.uploadedUrls, show, order, refundAmountText, formatFromFiat, t]);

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
          {/* Order Context — flat section, no card chrome */}
          {order && (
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
                  <Text style={styles.orderStatus}>{order.status.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}</Text>
                </View>
              </View>
            </View>
          )}

          {/* Existing Open Ticket — flat section */}
          {openTicket && !isSubmitted && (
            <View style={styles.existingTicketCard}>
              <View style={styles.existingTicketRow}>
                <AppIcon name="help-circle-outline" size="md" color="brand" />
                <View style={{ flex: 1, marginLeft: Space.smMd }}>
                  <Text style={styles.existingTicketLabel}>{t('orderSupport.openTicketTitle')}</Text>
                  <Caption color={colors.textMuted}>{openTicket.topicLabel}</Caption>
                </View>
              </View>
              <AppButton
                title={t('orderSupport.viewTicket')}
                variant="secondary"
                size="sm"
                onPress={() => navigation.navigate('SupportTicketDetail', { ticketId: openTicket.id })}
              />
            </View>
          )}

          <View>
            <View style={styles.topicsCard}>
              {availableTopics.map((topic, index) => {
                const isActive = selectedTopic === topic.id;
                const isLast = index === availableTopics.length - 1;
                return (
                  <AnimatedPressable
                    key={topic.id}
                    onPress={() => {
                      haptic.light();
                      setSelectedTopic(topic.id);
                    }}
                    activeOpacity={0.7}
                    scaleValue={0.99}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isActive }}
                    accessibilityLabel={t(TOPIC_LABEL_KEY[topic.id] ?? 'orderSupport.topicOther')}
                  >
                    <View style={[styles.topicRow, !isLast && styles.topicRowSeparator, isActive && styles.topicRowActive]}>
                      <View style={styles.topicText}>
                        <Text style={[styles.topicLabel, isActive && styles.topicLabelActive]}>
                          {t(TOPIC_LABEL_KEY[topic.id] ?? 'orderSupport.topicOther')}
                        </Text>
                        <Caption
                          color={isActive ? colors.brand : colors.textMuted}
                          numberOfLines={2}
                        >
                          {t(TOPIC_DESC_KEY[topic.id] ?? 'orderSupport.topicOtherDesc')}
                        </Caption>
                      </View>
                      {isActive && (
                        <AppIcon name="checkmark" size="md" color="brand" />
                      )}
                    </View>
                  </AnimatedPressable>
                );
              })}
            </View>
          </View>

          {/* What happens next — contextual guidance after topic selection */}
          {selectedTopic && !isSubmitted && (() => {
            const topic = ALL_SUPPORT_TOPICS.find((tp) => tp.id === selectedTopic);
            if (!topic) return null;
            // Mirrors the escrow truth used across the order surfaces:
            // funds are held from payment capture until delivery is
            // confirmed or the case resolves — which includes the
            // inspection window ('delivered') and carrier-failure states
            // where the parcel stopped moving but the money is still in
            // flight ('delivery failed'/'returned').
            const isEscrowHeld =
              orderStatus === 'paid' || orderStatus === 'shipped'
              || orderStatus === 'in transit' || orderStatus === 'out for delivery'
              || orderStatus === 'delivered'
              || orderStatus === 'delivery failed' || orderStatus === 'returned';
            return (
              <View>
                <View style={styles.guidanceCard}>
                  <View style={styles.guidanceHeader}>
                    <AppIcon name="information-circle-outline" size="sm" color="brand" />
                    <Text style={styles.guidanceTitle}>{t('orderSupport.whatHappensNext')}</Text>
                  </View>
                  <Text style={styles.guidanceBody}>
                    {t(GUIDANCE_KEY[topic.id] ?? 'orderSupport.guidanceOther')}
                  </Text>
                  {isEscrowHeld && (
                    <View style={styles.escrowNoticeRow}>
                      <AppIcon name="lock-closed" size="micro" color="successText" />
                      <Text style={styles.escrowNoticeText}>
                        {t('orderSupport.escrowHeld')}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            );
          })()}

          {/* Why the return was opened, asked before anything that describes it. The
              category is what the record carries and what the seller is told; the
              buyer's own account of what happened is the description below. Both are
              facts and neither stands in for the other. */}
          {!isSubmitted && selectedTopic === 'return' && (
            <ReturnReasonChoice question={t('orderSupport.returnReason')} selected={returnReason} onSelect={setReturnReason} />
          )}

          <View>
            <View style={styles.detailsCard}>
              <AppInput
                value={details}
                onChangeText={setDetails}
                placeholder={t('orderSupport.detailsPlaceholder')}
                multiline
                maxLength={800}
                inputContainerStyle={styles.textArea}
                accessibilityLabel={t('orderSupport.detailsA11y')}
              />
              <Text style={styles.charCount}>{details.length}/800</Text>
            </View>
          </View>

          {/* Refund amount — partial refund request, return topic only.
              Prefilled with the paid total; validated against it. */}
          {!isSubmitted && selectedTopic === 'return' && (
            <View>
              <Meta color={colors.textMuted} style={styles.sectionLabel}>
                {t('orderSupport.refundAmount')}
              </Meta>
              <View style={styles.detailsCard}>
                <AppInput
                  value={refundAmountText}
                  onChangeText={(text) => {
                    setRefundAmountText(text);
                    setRefundAmountError(null);
                  }}
                  placeholder="0.00"
                  keyboardType="decimal-pad"
                  prefix={<Text style={styles.currencyPrefix}>£</Text>}
                  errorText={refundAmountError ?? undefined}
                  helperText={
                    order
                      ? t('orderSupport.refundAmountPaid', {
                          amount: formatFromFiat(order.totalGbp, 'GBP', { displayMode: 'fiat' }) })
                      : t('orderSupport.refundAmountFallback')
                  }
                  accessibilityLabel={t('orderSupport.refundAmountA11y')}
                />
              </View>
            </View>
          )}

          {/* Evidence upload — reason-specific. Hidden entirely for reasons
              that don't need photos (no accusatory photo theatre). */}
          {!isSubmitted && showEvidence && evidenceConfig && (
            <View>
              <Meta color={colors.textMuted} style={styles.sectionLabel}>
                {evidenceConfig.needsPhotos
                  ? t('orderSupport.evidence')
                  : t('orderSupport.evidenceOptional')}
              </Meta>
              <View style={styles.evidenceCard}>
                {evidenceConfig.hintKey ? (
                  <Text style={styles.evidenceHint}>{t(evidenceConfig.hintKey)}</Text>
                ) : null}
                <SupportEvidenceFileList
                  files={evidence.files}
                  maxFiles={3}
                  canAdd={evidence.canAdd}
                  onAddPhotos={evidence.pickPhotos}
                  onAddDocument={evidence.pickDocument}
                  onRetry={evidence.retryFile}
                  onRemove={evidence.removeFile}
                />
              </View>
            </View>
          )}

          {isSubmitted && submittedTicketId && (
            <View style={styles.timeline}>
              <View style={styles.timelineStep}>
                <View style={styles.timelineMarker}>
                  <View style={styles.timelineCheck}>
                    <AppIcon name="checkmark" size="sm" color="surface" />
                  </View>
                </View>
                <View style={styles.timelineStepContent}>
                  <Text style={styles.timelineStepTitle}>{t('orderSupport.submittedTitle')}</Text>
                  <Caption color={colors.textSecondary} style={styles.timelineStepSub}>
                    {t('orderSupport.submittedTicket', {
                      id: submittedTicketId.slice(-8).toUpperCase() })}
                  </Caption>
                  <Caption color={colors.textMuted} style={styles.timelineStepSub}>
                    {t('orderSupport.submittedNote')}
                  </Caption>
                </View>
              </View>

              {/* The seller-response window only exists on a return case —
                  SELLER_RESPONSE_WINDOW_HOURS (72h) is enforced server-side
                  in the returns route. Other topics go straight to support,
                  so no fabricated next-step theatre is rendered for them. */}
              {selectedTopic === 'return' && (
                <>
                  <View style={styles.timelineConnector} />

                  <View style={styles.timelineStep}>
                    <View style={styles.timelineMarker}>
                      <View style={styles.timelineDot} />
                    </View>
                    <View style={styles.timelineStepContent}>
                      <Text style={styles.timelineStepLabel}>
                        {t(returnAlreadyOpen ? 'orderSupport.existingReturnTitle' : 'orderSupport.sellerResponseTitle')}
                      </Text>
                      <Caption color={colors.textMuted} style={styles.timelineStepSub}>
                        {t(returnAlreadyOpen ? 'orderSupport.existingReturnBody' : 'orderSupport.sellerResponseBody')}
                      </Caption>
                    </View>
                  </View>
                </>
              )}

              <View style={styles.timelineActions}>
                {returnAlreadyOpen ? (
                  <AppButton
                    title={t('orderSupport.viewReturn')}
                    variant="primary"
                    size="md"
                    onPress={() => navigation.navigate('OrderDetail', { orderId })}
                  />
                ) : null}
                <AppButton
                  title={t('orderSupport.viewCaseDetails')}
                  variant="secondary"
                  size="md"
                  onPress={() => navigation.navigate('SupportTicketDetail', { ticketId: submittedTicketId })}
                />
              </View>
            </View>
          )}

          {!isSubmitted && selectedTopic && (
            <View style={styles.outcomePreview}>
              <Caption color={colors.textMuted} style={styles.outcomePreviewText}>
                {t(OUTCOME_KEY[selectedTopic] ?? 'orderSupport.outcomeOther')}
              </Caption>
            </View>
          )}

        <View style={styles.footer}>
          {isSubmitted ? (
            <AppButton
              title={t('orderSupport.done')}
              onPress={() => navigation.goBack()}
              variant="primary"
              size="lg"
              hapticFeedback="medium"
              accessibilityLabel={t('orderSupport.doneA11y')}
            />
          ) : (
            <AppButton
              title={isSubmitting ? t('orderSupport.submitting') : t('orderSupport.submit')}
              onPress={handleSubmit}
              disabled={!canSubmit}
              variant="primary"
              size="lg"
              style={[!canSubmit && styles.btnDisabled]}
              hapticFeedback="medium"
              accessibilityLabel={t('orderSupport.submit')}
            />
          )}
        </View>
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
    paddingBottom: Space.xl,
    gap: Space.lg },
  sectionLabel: {
    marginLeft: Space.sm,
    marginBottom: Space.sm },
  topicsCard: {
    overflow: 'hidden' },
  guidanceCard: {
    marginTop: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    gap: Space.xs + 2 },
  guidanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2 },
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
    gap: Space.xs / 2 + 1,
    marginTop: Space.xs / 2 },
  escrowNoticeText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.successText },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smMd,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    minHeight: 44 },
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
    marginBottom: Space.xs / 2 },
  topicLabelActive: {
    color: colors.brand },
  detailsCard: {
    padding: Space.md },
  currencyPrefix: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    marginRight: Space.xs },
  textArea: {
    minHeight: Space.xxl + Space.xxl + Space.xxl + Space.xxl + Space.xxl + 4,
    textAlignVertical: 'top' },
  charCount: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'right',
    marginTop: Space.xs },
  evidenceHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary,
    lineHeight: TypographyV2.meta.lineHeight,
    marginBottom: Space.sm },
  outcomePreview: {
    paddingHorizontal: Space.sm },
  outcomePreviewText: {
    lineHeight: TypographyV2.meta.lineHeight + 2 },
  footer: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border },
  btnDisabled: {
    opacity: 0.45 },
  timeline: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.sm },
  timelineStep: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm },
  timelineMarker: {
    width: 28,
    alignItems: 'center' },
  timelineCheck: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    backgroundColor: colors.success,
    justifyContent: 'center',
    alignItems: 'center' },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: Radius.full,
    backgroundColor: colors.border,
    marginTop: Space.sm },
  timelineStepContent: {
    flex: 1,
    paddingTop: Space.xs / 2 },
  timelineStepTitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    marginBottom: Space.xs / 2 },
  timelineStepLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textSecondary,
    marginBottom: Space.xs / 2 },
  timelineStepSub: {
    lineHeight: TypographyV2.meta.lineHeight + 2 },
  timelineConnector: {
    marginLeft: Space.md,
    width: StyleSheet.hairlineWidth,
    height: Space.md,
    backgroundColor: colors.border },
  timelineActions: {
    marginTop: Space.lg,
    flexDirection: 'row',
    gap: Space.sm },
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
    gap: Space.xs / 2 },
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
    alignItems: 'center' },
  existingTicketLabel: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  evidenceCard: {
    padding: Space.md },
 });
}