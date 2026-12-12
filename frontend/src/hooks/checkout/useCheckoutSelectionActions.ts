import { useState, useCallback, useEffect, useRef, type MutableRefObject } from 'react';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../../navigation/types';
import { useNotifications } from '../useNotifications';
import {
  listUserPaymentMethods,
  type CommercePaymentMethod,
  type ShippingQuoteItem,
} from '../../services/commerceApi';
import { haptics } from '../../utils/haptics';
import {
  isSelectableShippingQuote,
  toPostageOptionFromQuote,
  type CheckoutPostageOption,
} from '../../utils/checkoutFlow';
import { namespaceT } from '../../i18n/i18n';

// The store's SavedAddress/SavedPaymentMethod shapes are not exported —
// structural mirrors of the fields these actions read or write.
type SavedAddressInput = {
  id?: number;
  name: string;
};

type SavePaymentMethodInput = {
  id?: number;
  type: 'card' | 'bank_account' | 'apple_pay' | 'google_pay';
  label: string;
  details?: string;
  isDefault?: boolean;
};

export interface UseCheckoutSelectionActionsOptions {
  userId: string | undefined;
  /** Changes when the mounted checkout screen is reused for another target. */
  checkoutContextKey?: string;
  /** Presence of a saved address decides the AddressForm mode. */
  savedAddress: SavedAddressInput | null;
  /** Called only when address navigation will proceed, after any stale-order
   * cancellation succeeds. */
  onAddressEditStart?: () => void;
  savedPaymentMethodId: number | undefined;
  canChangePostage: boolean;
  allowCardPayments: boolean;
  hasCapabilities: boolean;
  paymentMethodsCount: number;
  /** From useCheckoutPaymentFlow — a non-null ref means an order may need
   *  cancelling before checkout details are allowed to change. */
  createdOrderIdRef: MutableRefObject<string | null>;
  cancelStaleOrder: () => Promise<boolean>;
  savePaymentMethod: (paymentMethod: SavePaymentMethodInput) => void;
  setBackendPaymentMethods: (methods: CommercePaymentMethod[]) => void;
  setPaymentError: (message: string) => void;
  setHasAttemptedPay: (value: boolean) => void;
  setPaymentSelectorVisible: (value: boolean) => void;
  setAddCardSheetVisible: (value: boolean) => void;
  /** Opens the per-option delivery selector sheet (checkout-owned). */
  setDeliverySelectorVisible: (value: boolean) => void;
  /** Applies a picked shipping quote as the active postage option. */
  setPostageOption: (option: CheckoutPostageOption) => void;
  /** The currently applied quote — re-selecting it is a no-op. */
  selectedQuoteId: string | null;
  shippingQuotes: readonly ShippingQuoteItem[];
  interactionLocked?: boolean;
}

/**
 * useCheckoutSelectionActions — the "change a checkout detail" handlers.
 * Each follows the same contract: clear inline validation, cancel any
 * stale in-flight order, then navigate or open a sheet. Payment and
 * address selection can mutate the order signature, so the stale-order
 * cancellation must succeed before the change is committed.
 */
export function useCheckoutSelectionActions({
  userId,
  checkoutContextKey,
  savedAddress,
  onAddressEditStart,
  savedPaymentMethodId,
  canChangePostage,
  allowCardPayments,
  hasCapabilities,
  paymentMethodsCount,
  createdOrderIdRef,
  cancelStaleOrder,
  savePaymentMethod,
  setBackendPaymentMethods,
  setPaymentError,
  setHasAttemptedPay,
  setPaymentSelectorVisible,
  setAddCardSheetVisible,
  setDeliverySelectorVisible,
  setPostageOption,
  selectedQuoteId,
  shippingQuotes,
  interactionLocked = false,
}: UseCheckoutSelectionActionsOptions) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showError, showInfo } = useNotifications();
  const [isSelectingPayment, setIsSelectingPayment] = useState(false);
  const [isSelectingDelivery, setIsSelectingDelivery] = useState(false);
  const paymentPendingRef = useRef(false);
  const pendingPaymentSelectionRef = useRef<{
    method: CommercePaymentMethod;
    context: string | undefined;
  } | null>(null);
  const deliveryPendingRef = useRef(false);
  const latestQuotesRef = useRef(shippingQuotes);
  const mountedRef = useRef(true);
  const checkoutContextRef = useRef(checkoutContextKey);
  checkoutContextRef.current = checkoutContextKey;
  const currentActionsRef = useRef({
    savedPaymentMethodId,
    cancelStaleOrder,
    savePaymentMethod,
    setPaymentSelectorVisible,
  });
  currentActionsRef.current = {
    savedPaymentMethodId,
    cancelStaleOrder,
    savePaymentMethod,
    setPaymentSelectorVisible,
  };
  useEffect(() => { latestQuotesRef.current = shippingQuotes; }, [shippingQuotes]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // --- Address selection change ---
  const handleAddressPress = useCallback(async () => {
    const selectionContext = checkoutContextKey;
    haptics.tap();
    setHasAttemptedPay(false);

    if (createdOrderIdRef.current) {
      const cancelled = await cancelStaleOrder();
      if (!cancelled || !mountedRef.current || checkoutContextRef.current !== selectionContext) {
        return;
      }
    }
    if (!mountedRef.current || checkoutContextRef.current !== selectionContext) return;

    onAddressEditStart?.();
    navigation.navigate('AddressForm', {
      mode: savedAddress ? 'edit' : 'add',
      source: 'checkout',
    });
  }, [checkoutContextKey, createdOrderIdRef, cancelStaleOrder, navigation, savedAddress, setHasAttemptedPay, onAddressEditStart]);

  // --- Payment selection change ---
  const handleSelectPaymentMethod = useCallback(async (
    method: CommercePaymentMethod
  ) => {
    const selectionContext = checkoutContextKey;
    // A payment-method sheet can deliver another tap before React commits
    // the disabled state. Serialize the cancellations and keep the latest
    // choice, including when React reuses this screen for another checkout.
    if (paymentPendingRef.current) {
      pendingPaymentSelectionRef.current = { method, context: selectionContext };
      return;
    }

    if (method.id === savedPaymentMethodId) {
      setPaymentSelectorVisible(false);
      return;
    }

    paymentPendingRef.current = true;
    pendingPaymentSelectionRef.current = { method, context: selectionContext };
    if (createdOrderIdRef.current) setIsSelectingPayment(true);
    try {
      let selection: { method: CommercePaymentMethod; context: string | undefined } | null =
        pendingPaymentSelectionRef.current;
      while (selection && mountedRef.current) {
        pendingPaymentSelectionRef.current = null;
        if (checkoutContextRef.current !== selection.context) {
          selection = pendingPaymentSelectionRef.current;
          continue;
        }

        if (createdOrderIdRef.current) {
          let cancelled = false;
          try {
            cancelled = await currentActionsRef.current.cancelStaleOrder();
          } catch {
            // An old checkout's cancellation can fail while a newer checkout
            // is queued. Keep the old choice blocked, then process the newer
            // context independently below.
          }
          if (!cancelled || !mountedRef.current) {
            selection = pendingPaymentSelectionRef.current;
            continue;
          }
        }

        if (checkoutContextRef.current !== selection.context) {
          selection = pendingPaymentSelectionRef.current;
          continue;
        }

        const newerSelection = pendingPaymentSelectionRef.current;
        if (newerSelection) {
          selection = newerSelection;
          continue;
        }

        const selected = selection.method;
        const actions = currentActionsRef.current;
        if (selected.id === actions.savedPaymentMethodId) {
          actions.setPaymentSelectorVisible(false);
        } else {
          actions.savePaymentMethod({
            id: selected.id,
            type: selected.type,
            label: selected.label,
            details: selected.details ?? undefined,
            isDefault: selected.isDefault,
          });
          actions.setPaymentSelectorVisible(false);
        }
        selection = null;
      }
    } finally {
      paymentPendingRef.current = false;
      pendingPaymentSelectionRef.current = null;
      if (mountedRef.current) setIsSelectingPayment(false);
    }
  }, [checkoutContextKey, savedPaymentMethodId, createdOrderIdRef, setPaymentSelectorVisible]);

  // --- Add-card success handler ---
  const handleAddCardSuccess = useCallback(async () => {
    if (!userId) return;

    try {
      const methods = await listUserPaymentMethods(userId);
      setBackendPaymentMethods(methods);

      const preferred = methods.find((pm) => pm.isDefault) ?? methods[0];

      if (preferred) {
        if (preferred.id !== savedPaymentMethodId) {
          if (createdOrderIdRef.current) {
            const cancelled = await cancelStaleOrder();
            if (!cancelled) {
              showInfo(
                namespaceT('commerce')('checkout.error.cannotChangeSelectionTitle'),
                namespaceT('commerce')('checkout.error.cannotChangeSelectionBody')
              );
              return;
            }
          }

          savePaymentMethod({
            id: preferred.id,
            type: preferred.type,
            label: preferred.label,
            details: preferred.details ?? undefined,
            isDefault: preferred.isDefault,
          });
        }
      }
    } catch {
      setPaymentError(namespaceT('commerce')('checkout.paymentRefreshAfterAddError'));
    }
  }, [userId, savedPaymentMethodId, createdOrderIdRef, cancelStaleOrder, savePaymentMethod, setBackendPaymentMethods, setPaymentError, showInfo]);

  // --- Payment method change press ---
  const handlePaymentPress = useCallback(() => {
    haptics.tap();
    setHasAttemptedPay(false);
    if (!allowCardPayments && hasCapabilities) {
      showError(
        namespaceT('commerce')('checkout.error.cardsUnavailableTitle'),
        namespaceT('commerce')('checkout.error.cardsUnavailableBody')
      );
      navigation.navigate('Payments');
      return;
    }
    if (paymentMethodsCount > 1) {
      setPaymentSelectorVisible(true);
    } else {
      setAddCardSheetVisible(true);
    }
  }, [allowCardPayments, hasCapabilities, paymentMethodsCount, showError, navigation, setHasAttemptedPay, setPaymentSelectorVisible, setAddCardSheetVisible]);

  // --- Delivery selection change ---
  // Opens the per-option shipping sheet (speeds/carriers with real prices
  // from the persisted server quotes). The previous behaviour navigated to
  // the Postage screen, which is the seller's preferences surface — not a
  // buyer-facing checkout picker.
  const handleDeliveryPress = useCallback(() => {
    if (!canChangePostage || interactionLocked || deliveryPendingRef.current) return;

    haptics.tap();
    setHasAttemptedPay(false);
    // Opening the sheet alone changes nothing about the order signature —
    // a created order is only cancelled when the selection actually
    // changes (see handleSelectDeliveryOption).
    setDeliverySelectorVisible(true);
  }, [canChangePostage, interactionLocked, setHasAttemptedPay, setDeliverySelectorVisible]);

  // --- Shipping option select ---
  // Each quote is already persisted server-side with its own quoteId, so
  // applying the selection is a pure state change — the order payload picks
  // it up at pay time (the signature changes and any stale order is
  // re-created by the payment flow).
  const handleSelectDeliveryOption = useCallback(async (quote: ShippingQuoteItem) => {
    const selectionContext = checkoutContextKey;
    const isSameCheckout = () => checkoutContextRef.current === selectionContext;
    if (interactionLocked || deliveryPendingRef.current || !quote.quoteId?.trim()) return;
    const available = latestQuotesRef.current.find(candidate =>
      candidate.quoteId === quote.quoteId && isSelectableShippingQuote(candidate));
    if (!available) {
      showInfo(
        namespaceT('commerce')('checkout.error.deliveryChangedTitle'),
        namespaceT('commerce')('checkout.error.deliveryChangedBody')
      );
      return;
    }
    haptics.tap();
    setHasAttemptedPay(false);
    if (quote.quoteId === selectedQuoteId) {
      setDeliverySelectorVisible(false);
      return;
    }

    deliveryPendingRef.current = true;
    setIsSelectingDelivery(true);
    try {
      if (createdOrderIdRef.current) {
        const cancelled = await cancelStaleOrder();
        if (!cancelled || !mountedRef.current || !isSameCheckout()) return;
      }
      if (!mountedRef.current || !isSameCheckout()) return;
      const currentQuote = latestQuotesRef.current.find(candidate =>
        candidate.quoteId === quote.quoteId && isSelectableShippingQuote(candidate));
      if (!currentQuote) {
        showInfo(
          namespaceT('commerce')('checkout.error.deliveryChangedTitle'),
          namespaceT('commerce')('checkout.error.deliveryChangedBody')
        );
        return;
      }
      setPostageOption(toPostageOptionFromQuote(currentQuote));
      setDeliverySelectorVisible(false);
    } catch {
      if (mountedRef.current && isSameCheckout()) {
        showError(
          namespaceT('commerce')('checkout.error.deliveryChangeFailedTitle'),
          namespaceT('commerce')('checkout.error.deliveryChangeFailedBody')
        );
      }
    } finally {
      deliveryPendingRef.current = false;
      if (mountedRef.current) setIsSelectingDelivery(false);
    }
  }, [checkoutContextKey, interactionLocked, selectedQuoteId, createdOrderIdRef, cancelStaleOrder, setHasAttemptedPay, setPostageOption, setDeliverySelectorVisible, showError, showInfo]);

  return {
    isSelectingPayment,
    isSelectingDelivery,
    handleAddressPress,
    handleSelectPaymentMethod,
    handleAddCardSuccess,
    handlePaymentPress,
    handleDeliveryPress,
    handleSelectDeliveryOption,
  };
}
