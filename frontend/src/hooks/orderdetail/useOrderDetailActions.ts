import { useState, useCallback, useMemo } from 'react';
import type { MutableRefObject, RefObject, Dispatch, SetStateAction } from 'react';
import { Linking, ScrollView } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useToast } from '../../context/ToastContext';
import { useStore } from '../../store/useStore';
import { haptics } from '../../utils/haptics';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { createDmConversationOnApi } from '../../services/chatApi';
import { respondDispatchExtension } from '../../services/commerceApi';
import type { CommerceOrder } from '../../services/commerceApi';
import type { OrderMutation } from '../useOrderDetail';
import { isMutationOutcomeUnknown, parseApiError } from '../../lib/apiClient';
import { useConnectivity } from '../useConnectivity';
import type { OrderCapability, DispatchExtension } from '../../components/orders/orderCapabilities';
import type { CounterpartyInfo } from '../../components/orders/OrderCounterpartySection';
import type { OrderActionConfig } from '../../components/orders/OrderActionFooter';
import type { OrderActionItem } from '../../components/orders/OrderActionsSheet';
import type { IssueCategory } from '../../components/orders/IssueCategorySelector';
import type { SupportTicket } from '../../store/useStore';
import type { OrderDetailConfirmSheetState } from './useOrderDetailSheets';

export interface UseOrderDetailActionsParams {
  orderId: string;
  backendOrder: CommerceOrder | null;
  isBuyer: boolean;
  isKnown: boolean;
  capabilities: OrderCapability | null;
  counterparty: CounterpartyInfo | null;
  openTicket: SupportTicket | undefined;
  carrierTrackingUrl: string | null;
  pendingExtension: DispatchExtension | null;
  normalisedStatus: string;
  orderMutation: OrderMutation;
  mutationLocked: boolean;
  isMountedRef: MutableRefObject<boolean>;
  refreshOrder: (isManual?: boolean) => Promise<CommerceOrder | null | undefined>;
  handleCancel: () => Promise<void>;
  handleDeliver: () => Promise<void>;
  scrollViewRef: RefObject<ScrollView | null>;
  timelineYRef: MutableRefObject<number>;
  openReviewPrompt: () => void;
  setIssueSelectorVisible: Dispatch<SetStateAction<boolean>>;
  setConfirmSheet: Dispatch<SetStateAction<OrderDetailConfirmSheetState>>;
}

export interface UseOrderDetailActionsResult {
  resolveAndOpenConversation: (
    recipientUserId: string,
    itemId: string | undefined,
    focusQuery?: string,
  ) => Promise<void>;
  handleTrackOnCarrierSite: () => Promise<void>;
  handleIssueCategorySelect: (category: IssueCategory) => void;
  isRespondingExtension: boolean;
  handleRespondExtension: (accept: boolean) => Promise<void>;
  handleCopyTracking: (trackingNumber: string) => Promise<void>;
  handleOpenShippingLabel: (url: string) => Promise<void>;
  handleManualRefresh: () => void;
  footerActions: { primary?: OrderActionConfig; secondary?: OrderActionConfig };
  overflowActions: OrderActionItem[];
}

/**
 * Interaction handlers for OrderDetailScreen: DM conversation resolution,
 * carrier-site tracking, clipboard copy, shipping label, manual refresh,
 * dispatch-extension accept/decline, and the footer/overflow action
 * configs built from the canonical capability resolver.
 *
 * All logic relocated verbatim from OrderDetailScreen.
 */
export function useOrderDetailActions({
  orderId,
  backendOrder,
  isBuyer,
  isKnown,
  capabilities,
  counterparty,
  openTicket,
  carrierTrackingUrl,
  pendingExtension,
  normalisedStatus,
  orderMutation,
  mutationLocked,
  isMountedRef,
  refreshOrder,
  handleCancel,
  handleDeliver,
  scrollViewRef,
  timelineYRef,
  openReviewPrompt,
  setIssueSelectorVisible,
  setConfirmSheet }: UseOrderDetailActionsParams): UseOrderDetailActionsResult {
  const navigation = useNavigation<any>();
  const { t } = useAppTranslation('orders');
  const { show } = useToast();
  const upsertConversation = useStore((state) => state.upsertConversation);

  // Resolve a real DM conversation via the backend before navigating to Chat.
  // Replaces fabricated IDs like `${counterparty.id}_${listingId}`.
  const resolveAndOpenConversation = useCallback(async (
    recipientUserId: string,
    itemId: string | undefined,
    focusQuery?: string,
  ) => {
    try {
      const conversation = await createDmConversationOnApi({
        recipientUserId,
        itemId,
      });
      upsertConversation(conversation);
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        focusQuery,
        partnerUserId: recipientUserId,
        itemId,
      });
    } catch {
      show(t('detail.toastConversationFailed'), 'error');
    }
  }, [navigation, upsertConversation, show, t]);

  const handleTrackOnCarrierSite = useCallback(async () => {
    if (!carrierTrackingUrl) return;
    haptics.tap();
    try {
      const supported = await Linking.canOpenURL(carrierTrackingUrl);
      if (!supported) {
        show(t('detail.toastUnableOpenCarrier'), 'error');
        return;
      }
      await Linking.openURL(carrierTrackingUrl);
    } catch {
      show(t('detail.toastUnableOpenCarrier'), 'error');
    }
  }, [carrierTrackingUrl, show, t]);

  // --- Issue category selection ---
  // Opens an in-screen category selector so the buyer picks a specific
  // issue type before navigating to support. The selected category is
  // passed as an extra navigation param for the support screen to consume.
  const handleIssueCategorySelect = useCallback((category: IssueCategory) => {
    setIssueSelectorVisible(false);
    haptics.tap();
    if (category.id === 'track_return') {
      navigation.navigate('MyReturns');
      return;
    }
    navigation.navigate('OrderSupport', {
      orderId,
      categoryId: category.id,
      categoryLabel: category.label });
  }, [navigation, orderId, setIssueSelectorVisible]);

  const [isRespondingExtension, setIsRespondingExtension] = useState(false);
  // The device's own answer about the wire — the input the unknown-outcome
  // classification reads (the wallet family threads it through identically).
  const { isOffline } = useConnectivity();

  const handleRespondExtension = useCallback(async (accept: boolean) => {
    if (isRespondingExtension || !pendingExtension) return;
    setIsRespondingExtension(true);
    haptics.tap();
    try {
      await respondDispatchExtension(orderId, accept, pendingExtension.id);
      show(
        accept
          ? t('detail.toastExtensionAccepted')
          : t('detail.toastExtensionDeclined'),
        accept ? 'success' : 'info'
      );
      // Refetch so the accepted shipByDate / cleared extension flows through.
      await refreshOrder(false);
    } catch (error) {
      const parsed = parseApiError(error);
      if (isMutationOutcomeUnknown(parsed, isOffline)) {
        // §37.7 — the response was lost after send. The accept/decline may
        // have committed and the SLA clock may already have moved: never an
        // error toast (a re-tap can only meet the route's status guard) and
        // never a success (no evidence yet). Replay sweep finding: the route
        // locks the order FOR UPDATE and reads the extension only while it
        // is 'pending', so a replay of a committed response 404s — it cannot
        // duplicate the response — and the read-back below, not a replay, is
        // what resolves the ambiguity. The responding state is held until
        // the read lands so the banner resolves to the committed deadline or
        // the still-open offer instead of offering a re-tap into that 404.
        show(t('detail.toastExtensionChecking'), 'info');
        await refreshOrder(false);
      } else {
        show(parsed.message, 'error');
      }
    } finally {
      if (isMountedRef.current) setIsRespondingExtension(false);
    }
  }, [isRespondingExtension, pendingExtension, orderId, show, refreshOrder, isMountedRef, t, isOffline]);

  // --- Build action footer from canonical capabilities ---
  const footerActions = useMemo((): { primary?: OrderActionConfig; secondary?: OrderActionConfig } => {
    if (!backendOrder || !isKnown || !capabilities) return {};

    const primary = capabilities.primaryAction;
    const secondary = capabilities.secondaryActions[0] ?? null;

    const buildAction = (action: typeof primary): OrderActionConfig | undefined => {
      if (!action) return undefined;
      switch (action) {
        case 'pay':
          return {
            label: t('detail.actionCompletePayment'),
            onPress: () => { haptics.heavyPress(); navigation.navigate('Checkout', { orderId }); },
            variant: 'primary',
            accessibilityLabel: t('detail.actionCompletePaymentA11y') };
        case 'dispatch':
          // Seller paid → guided fulfilment. NEVER a direct generic mark-shipped.
          return {
            label: t('detail.actionShipItem'),
            onPress: () => { haptics.heavyPress(); navigation.navigate('SellerFulfilment', { orderId }); },
            variant: 'primary',
            accessibilityLabel: t('detail.actionShipItemA11y') };
        case 'track_order':
          return {
            label: t('detail.actionTrackParcel'),
            onPress: () => {
              haptics.tap();
              if (carrierTrackingUrl) {
                handleTrackOnCarrierSite();
              } else {
                // Scroll to timeline — the tracking section is below.
                scrollViewRef.current?.scrollTo({ y: timelineYRef.current, animated: true });
              }
            },
            variant: 'primary',
            accessibilityLabel: t('detail.actionTrackParcelA11y') };
        case 'inspect':
          // Buyer delivered → check your item before confirming/reviewing.
          return {
            label: t('detail.actionCheckItem'),
            onPress: () => { haptics.tap(); openReviewPrompt(); },
            variant: 'primary',
            accessibilityLabel: t('detail.actionCheckItemA11y') };
        case 'leave_review':
          return {
            label: t('detail.actionLeaveReview'),
            onPress: () => { haptics.tap(); openReviewPrompt(); },
            variant: 'primary',
            accessibilityLabel: t('detail.actionLeaveReviewA11y') };
        case 'view_review':
          // The review itself is rendered by WriteReviewScreen's published
          // state — OrderReceipt shows the order summary, not the review.
          return {
            label: t('detail.actionViewReview'),
            onPress: () => { haptics.tap(); navigation.navigate('WriteReview', { orderId }); },
            variant: 'secondary',
            accessibilityLabel: t('detail.actionViewReviewA11y') };
        case 'confirm_delivery':
          // Demoted secondary — releases escrowed funds (high-consequence).
          return {
            label: t('detail.confirmReceipt'),
            onPress: () => {
              haptics.heavyPress();
              setConfirmSheet({
                visible: true,
                title: t('detail.actionConfirmReceiptTitle'),
                message: t('detail.actionConfirmReceiptBody'),
                confirmLabel: t('detail.confirmReceipt'),
                cancelLabel: t('detail.notYet'),
                // The sheet stays mounted with busy=true for the mutation's
                // duration, then dismisses on settle — the toast reports
                // the outcome either way.
                onConfirm: () => {
                  void handleDeliver().finally(() => {
                    setConfirmSheet((prev) => ({ ...prev, visible: false }));
                  });
                },
                variant: 'default' });
            },
            variant: 'secondary',
            loading: orderMutation === 'deliver',
            disabled: mutationLocked && orderMutation !== 'deliver',
            accessibilityLabel: t('detail.actionConfirmDeliveryA11y') };
        case 'cancel':
          return {
            label: t('detail.actionCancelOrder'),
            onPress: () => {
              haptics.heavyPress();
              setConfirmSheet({
                visible: true,
                title: t('detail.actionCancelOrderTitle'),
                message: isBuyer
                  ? t('detail.actionCancelOrderBodyBuyer')
                  : t('detail.actionCancelOrderBodySeller'),
                confirmLabel: t('detail.actionCancelOrder'),
                cancelLabel: t('detail.actionKeepOrder'),
                onConfirm: () => {
                  void handleCancel().finally(() => {
                    setConfirmSheet((prev) => ({ ...prev, visible: false }));
                  });
                },
                variant: 'danger' });
            },
            variant: 'destructive',
            loading: orderMutation === 'cancel',
            disabled: mutationLocked && orderMutation !== 'cancel',
            accessibilityLabel: t('detail.actionCancelOrder') };
        case 'report_issue':
          return {
            label: t('detail.actionReportIssue'),
            onPress: () => { haptics.tap(); setIssueSelectorVisible(true); },
            variant: 'secondary',
            accessibilityLabel: t('detail.actionReportIssueA11y') };
        case 'view_resolution':
          // Capabilities emit this on the server-derived hasOpenResolution
          // flag, which can lead the local ticket store by a frame — when
          // openTicket is absent there is no ID to hand SupportTicketDetail,
          // so fall back to the order support surface (it loads the ticket
          // itself) instead of pushing a dead-end detail with an empty ID.
          return {
            label: t('detail.actionViewResolution'),
            onPress: () => {
              haptics.tap();
              if (openTicket?.id) {
                navigation.navigate('SupportTicketDetail', { ticketId: openTicket.id });
              } else {
                navigation.navigate('OrderSupport', { orderId });
              }
            },
            variant: 'secondary',
            accessibilityLabel: t('detail.actionViewResolutionA11y') };
        case 'contact':
          if (!counterparty) return undefined;
          return {
            label: t('detail.actionMessageRole', { role: counterparty.role.toLowerCase() }),
            onPress: () => {
              haptics.tap();
              resolveAndOpenConversation(
                counterparty.id,
                backendOrder.listingId,
                counterparty.username,
              );
            },
            variant: 'secondary',
            accessibilityLabel: t('detail.actionMessageRole', { role: counterparty.role.toLowerCase() }) };
        case 'view_receipt':
          return {
            label: t('detail.actionViewReceipt'),
            onPress: () => { haptics.tap(); navigation.navigate('OrderReceipt', { orderId }); },
            variant: 'secondary',
            accessibilityLabel: t('detail.actionViewReceiptA11y') };
        default:
          return undefined;
      }
    };

    return {
      primary: buildAction(primary),
      secondary: buildAction(secondary) ?? undefined };
  }, [backendOrder, isKnown, capabilities, carrierTrackingUrl, handleTrackOnCarrierSite, handleDeliver, handleCancel, navigation, orderId, isBuyer, counterparty, openTicket, orderMutation, mutationLocked, openReviewPrompt, setIssueSelectorVisible, setConfirmSheet, resolveAndOpenConversation, scrollViewRef, timelineYRef, t]);

  // --- Copy tracking number ---
  const handleCopyTracking = useCallback(async (trackingNumber: string) => {
    haptics.tap();
    try {
      await Clipboard.setStringAsync(trackingNumber);
      show(t('detail.toastTrackingCopied'), 'success');
    } catch {
      show(t('detail.toastTrackingCopyFailed'), 'error');
    }
  }, [show, t]);

  // --- Open shipping label ---
  const handleOpenShippingLabel = useCallback(async (url: string) => {
    haptics.tap();
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        show(t('detail.toastUnableOpenShippingLabelUrl'), 'error');
        return;
      }
      await Linking.openURL(url);
    } catch {
      show(t('detail.toastUnableOpenShippingLabel'), 'error');
    }
  }, [show, t]);

  // --- Manual refresh ---
  const handleManualRefresh = useCallback(() => {
    haptics.tap();
    void refreshOrder(true);
  }, [refreshOrder]);

  // --- Build overflow actions ---
  const overflowActions = useMemo((): OrderActionItem[] => {
    const actions: OrderActionItem[] = [];

    actions.push({
      key: 'receipt',
      label: t('detail.actionViewReceipt'),
      icon: 'receipt-outline',
      onPress: () => navigation.navigate('OrderReceipt', { orderId }) });

    // Guided dispatch is now the primary footer action when the seller can
    // ship — do not duplicate it in overflow (audit finding #1/#9).

    if (counterparty) {
      actions.push({
        key: 'contact',
        label: t('detail.actionMessageRole', { role: counterparty.role.toLowerCase() }),
        icon: 'chatbubble-outline',
        onPress: () => resolveAndOpenConversation(
          counterparty.id,
          backendOrder?.listingId,
          counterparty.username,
        ) });
    }

    actions.push({
      key: 'support',
      label: t('detail.overflowGetHelp'),
      icon: 'help-circle-outline',
      onPress: () => navigation.navigate('OrderSupport', { orderId }) });

    if (isBuyer) {
      actions.push({
        key: 'buyer_protection',
        label: t('detail.overflowBuyerProtection'),
        icon: 'checkmark-circle-outline',
        onPress: () => navigation.navigate('BuyerProtection', { orderId }) });
    }


    if (openTicket) {
      actions.push({
        key: 'view_resolution',
        label: t('detail.actionViewResolution'),
        icon: 'folder-open-outline',
        onPress: () => navigation.navigate('SupportTicketDetail', { ticketId: openTicket.id }),
        variant: 'primary' });
    }

    if (isBuyer && (normalisedStatus === 'delivered' || normalisedStatus === 'completed')) {
      actions.push({
        key: 'review',
        label: t('detail.overflowWriteReview'),
        icon: 'star-outline',
        onPress: () => { haptics.tap(); openReviewPrompt(); },
        variant: 'primary' });
    }

    return actions;
  }, [navigation, orderId, counterparty, backendOrder, openTicket, isBuyer, normalisedStatus, resolveAndOpenConversation, openReviewPrompt, t]);

  return {
    resolveAndOpenConversation,
    handleTrackOnCarrierSite,
    handleIssueCategorySelect,
    isRespondingExtension,
    handleRespondExtension,
    handleCopyTracking,
    handleOpenShippingLabel,
    handleManualRefresh,
    footerActions,
    overflowActions,
  };
}
