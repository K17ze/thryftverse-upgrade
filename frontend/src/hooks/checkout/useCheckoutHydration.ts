import { useState, useCallback, useEffect, useRef } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  getOrder,
  getShippingQuote,
  listUserAddresses,
  listUserPaymentMethods,
  type CommerceAddress,
  type CommerceOrder,
  type CommercePaymentMethod,
  type ShippingQuoteItem,
} from '../../services/commerceApi';
import type { CheckoutReviewTree } from '../../../../packages/contracts/checkoutReview';
import {
  getUserCountryCapabilities,
  type UserCountryCapabilities,
} from '../../services/capabilitiesApi';
import {
  type CheckoutPostageOption,
  defaultPostageOption,
  unavailableRegionPostageOption,
  toEtaLabel,
  toPostageOptionFromQuote,
  selectRefreshedShippingQuote,
  buildShippingQuoteDestinationKey,
} from '../../utils/checkoutFlow';
import { useCheckoutCapabilities } from './useCheckoutCapabilities';
import { namespaceT } from '../../i18n/i18n';
import type { Listing } from '../../domain';
import { resolveCheckoutSubtotalGbp } from '../../utils/checkoutFlow';

// Store's SavedAddress/SavedPaymentMethod shapes are not exported — these
// structural types mirror the exact fields hydrateCheckout writes back.
type SaveAddressInput = {
  id?: number;
  name: string;
  streetAddress: string;
  apartment?: string;
  city: string;
  region?: string;
  postalCode: string;
  countryCode: string;
  country: string;
  isDefault?: boolean;
};

type SavePaymentMethodInput = {
  id?: number;
  type: 'card' | 'bank_account' | 'apple_pay' | 'google_pay';
  label: string;
  details?: string;
  isDefault?: boolean;
};

export interface UseCheckoutHydrationOptions {
  itemId?: string;
  /**
   * Order-bound checkout: when set, an existing order (e.g. created by an
   * accepted offer) is fetched and used as the source of truth for listing
   * id and totals — the listing itself may be paused and not buyer-visible.
   */
  orderId?: string;
  item: Listing | undefined;
  /** Selected units for listing-bound shipping value. */
  quantity?: number;
  /** Bundle pricing remains server-authoritative before an order exists. */
  bundleListingIds?: readonly string[];
  userId: string | undefined;
  savedAddressId: number | undefined;
  savedAddressPostcode: string | undefined;
  /** After the buyer opens address edit in a resumed-order checkout, honor
   *  the newly saved address instead of restoring the order's old address. */
  preferSavedAddressForOrder?: boolean;
  savedPaymentMethodId: number | undefined;
  saveAddress: (address: SaveAddressInput) => void;
  clearSavedAddress: () => void;
  savePaymentMethod: (paymentMethod: SavePaymentMethodInput) => void;
  clearSavedPaymentMethod: () => void;
}

/**
 * useCheckoutHydration — owns the checkout data-loading pipeline: the
 * parallel address/payment/capability fetch, the shipping quote that
 * follows it, the backend lists, the derived postage option, and the
 * focus-based refresh lifecycle. Selection state (the saved address /
 * payment method in the store) stays with the caller; this hook writes
 * back through the provided store actions.
 */
export function useCheckoutHydration({
  itemId,
  orderId,
  item,
  quantity,
  bundleListingIds,
  userId,
  savedAddressId,
  savedAddressPostcode,
  preferSavedAddressForOrder = false,
  savedPaymentMethodId,
  saveAddress,
  clearSavedAddress,
  savePaymentMethod,
  clearSavedPaymentMethod,
}: UseCheckoutHydrationOptions) {
  const {
    checkoutCapabilities,
    setCheckoutCapabilities,
    capabilityError,
    setCapabilityError,
  } = useCheckoutCapabilities(itemId ?? '');
  const [isHydrating, setIsHydrating] = useState(false);
  // Order-bound checkout state — populated only when `orderId` is passed.
  const [boundOrder, setBoundOrder] = useState<CommerceOrder | null>(null);
  const [boundOrderLoadFailed, setBoundOrderLoadFailed] = useState(false);
  const [boundOrderNotPayable, setBoundOrderNotPayable] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [backendAddresses, setBackendAddresses] = useState<CommerceAddress[]>([]);
  const [backendPaymentMethods, setBackendPaymentMethods] = useState<CommercePaymentMethod[]>([]);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [shippingError, setShippingError] = useState<string | null>(null);
  const [postageOption, setPostageOption] = useState<CheckoutPostageOption>(defaultPostageOption());
  // Every persisted quote returned by /shipping/quote — each carries its own
  // quoteId and can be sent to POST /orders directly. The delivery selector
  // renders these; the recommended quote pre-selects postageOption.
  const [shippingQuotes, setShippingQuotes] = useState<ShippingQuoteItem[]>([]);
  // Shipping quotes are scoped to the destination used to request them.
  // Keep that identity alongside the data so an old quote cannot enable Pay
  // after the buyer changes address while hydration is in flight.
  const [shippingQuoteDestinationKey, setShippingQuoteDestinationKey] = useState<string | null>(null);
  // D2 v1 — the server-composed review-section tree (POST /shipping/quote
  // `reviewTree`, behind the backend's default-off flag) plus the quoteId of
  // the recommended quote it was composed from. The screen applies the tree
  // only when the buyer's selected quote IS that quote — a tree describing a
  // different carrier must never override the row's own facts.
  const [reviewTree, setReviewTree] = useState<CheckoutReviewTree | null>(null);
  const [reviewTreeQuoteId, setReviewTreeQuoteId] = useState<string | null>(null);

  const requestGeneration = useRef(0);
  const refreshGeneration = useRef(0);
  const contextRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; requestGeneration.current += 1; };
  }, []);

  // --- Hydration ---
  const hydrateCheckout = useCallback(async () => {
    const generation = ++requestGeneration.current;
    const isCurrent = () => mountedRef.current && requestGeneration.current === generation;
    const context = JSON.stringify([userId, orderId, item?.id ?? itemId, quantity ?? 1, bundleListingIds ?? []]);
    if (contextRef.current !== context) {
      contextRef.current = context;
      setBoundOrder(null);
      setBoundOrderLoadFailed(false);
      setBoundOrderNotPayable(false);
      setBackendAddresses([]);
      setBackendPaymentMethods([]);
      setShippingQuotes([]);
      setShippingQuoteDestinationKey(null);
      setPostageOption(defaultPostageOption());
      setCheckoutCapabilities(null);
      setReviewTree(null);
      setReviewTreeQuoteId(null);
    }
    if (!userId || (!orderId && !item)) { setIsHydrating(false); return; }

    setIsHydrating(true);
    setAddressError(null);
    setPaymentError(null);
    setCapabilityError(null);
    setShippingError(null);
    // Do not let a prior destination's persisted quote survive a refresh
    // that fails early (for example, an inaccessible resumed order).
    setShippingQuotes([]);
    setShippingQuoteDestinationKey(null);
    setReviewTree(null);
    setReviewTreeQuoteId(null);

    try {
      // Order-bound branch — fetch the authoritative order first. The listing
      // is paused by offer-acceptance (buyer gets 403 on /listings/:id), so
      // nothing about this checkout may be derived from the listing.
      let boundOrderRow: CommerceOrder | null = null;
      if (orderId) {
        try {
          boundOrderRow = await getOrder(orderId);
          if (!isCurrent()) return;
          setBoundOrder(boundOrderRow);
          setBoundOrderLoadFailed(false);
        } catch {
          if (!isCurrent()) return;
          setBoundOrder(null);
          setBoundOrderLoadFailed(true);
          return;
        }
        // Only 'created' orders can still be paid; anything else (paid,
        // cancelled, shipped…) is a dead end the screen must surface.
        const payable = boundOrderRow.status === 'created';
        setBoundOrderNotPayable(!payable);
        if (!payable) return;
      }

      // The order's stored listing/totals win over the param listing — never
      // fabricate prices from the listing when an orderId is given.
      const quoteListingId = boundOrderRow?.listingId ?? item?.id;
      const declaredValueGbp = resolveCheckoutSubtotalGbp({
        boundOrderSubtotalGbp: boundOrderRow?.subtotalGbp,
        unitPriceGbp: item?.price,
        quantity,
        isBundle: (bundleListingIds?.length ?? 0) > 1 || (boundOrderRow?.bundleListingIds?.length ?? 0) > 1,
      });
      // Resume fidelity: an already-bound order carries the buyer's earlier
      // address/payment selections — prefer them over store defaults.
      const preferredAddressId = orderId && !preferSavedAddressForOrder
        ? boundOrderRow?.addressId ?? savedAddressId
        : savedAddressId;
      const preferredPaymentMethodId = boundOrderRow?.paymentMethodId ?? savedPaymentMethodId;

      const [
        addressResult,
        paymentResult,
        capabilityResult,
      ] = await Promise.allSettled([
        listUserAddresses(userId),
        listUserPaymentMethods(userId),
        getUserCountryCapabilities(userId),
      ]);

      if (!isCurrent()) return;

      // --- Address result ---
      let quoteAddressId: number | undefined;
      let quotePostcode: string | undefined;
      if (addressResult.status === 'fulfilled') {
        const addresses = addressResult.value;
        setBackendAddresses(addresses);

        if (addresses.length > 0) {
          const matchingAddr = preferredAddressId
            ? addresses.find((a) => a.id === preferredAddressId)
            : null;
          const preferred = matchingAddr ?? addresses.find((a) => a.isDefault) ?? addresses[0];
          quoteAddressId = preferred.id;
          quotePostcode = preferred.postalCode;
          saveAddress({
            id: preferred.id,
            name: preferred.name,
            streetAddress: preferred.streetAddress,
            apartment: preferred.apartment,
            city: preferred.city,
            region: preferred.region,
            postalCode: preferred.postalCode,
            countryCode: preferred.countryCode,
            country: preferred.country,
            isDefault: preferred.isDefault,
          });
        } else {
          // Backend has no addresses
          if (savedAddressId) {
            clearSavedAddress();
          }
          // Local-only address without ID is retained; Pay stays disabled
        }
      } else {
        // Address request failed — preserve existing local address
        quoteAddressId = preferredAddressId;
        quotePostcode = preferredAddressId === savedAddressId ? savedAddressPostcode : undefined;
        setAddressError(namespaceT('commerce')('checkout.addressRefreshError'));
      }

      // --- Payment result ---
      let paymentMethods: CommercePaymentMethod[] = [];
      if (paymentResult.status === 'fulfilled') {
        paymentMethods = paymentResult.value;
        setBackendPaymentMethods(paymentMethods);

        if (paymentMethods.length > 0) {
          const matchingPm = preferredPaymentMethodId
            ? paymentMethods.find((pm) => pm.id === preferredPaymentMethodId)
            : null;
          const preferredPm = matchingPm ?? paymentMethods.find((pm) => pm.isDefault) ?? paymentMethods[0];
          savePaymentMethod({
            id: preferredPm.id,
            type: preferredPm.type,
            label: preferredPm.label,
            details: preferredPm.details ?? undefined,
            isDefault: preferredPm.isDefault,
          });
        } else {
          // Backend has no payment methods
          if (savedPaymentMethodId) {
            clearSavedPaymentMethod();
          }
        }
      } else {
        // Payment request failed — preserve existing selected payment method
        setPaymentError(namespaceT('commerce')('checkout.paymentRefreshError'));
      }

      // --- Capability result ---
      let capabilities: UserCountryCapabilities | null = null;
      if (capabilityResult.status === 'fulfilled') {
        capabilities = capabilityResult.value;
        if (capabilities) {
          setCheckoutCapabilities(capabilities);
        } else {
          setCapabilityError(namespaceT('commerce')('checkout.capabilityVerifyError'));
        }
      } else {
        setCapabilityError(namespaceT('commerce')('checkout.capabilityVerifyError'));
      }

      // --- Shipping quote ---
      if (capabilities) {
        const primaryCarrier = capabilities.postage.carriers[0];
        if (!primaryCarrier) {
          setPostageOption(unavailableRegionPostageOption());
          setShippingQuotes([]);
          setShippingQuoteDestinationKey(null);
          setReviewTree(null);
          setReviewTreeQuoteId(null);
          setShippingError(namespaceT('commerce')('checkout.shippingNotAvailable'));
        } else {
          const fallbackOption: CheckoutPostageOption = {
            quoteId: null,
            carrierId: primaryCarrier.id,
            label: primaryCarrier.label,
            etaLabel: toEtaLabel(primaryCarrier),
            priceFromGbp: primaryCarrier.priceFromGbp,
            liveQuote: false,
            tracking: primaryCarrier.tracking,
          };

          if (quoteListingId && quoteAddressId) {
            const requestDestinationKey = buildShippingQuoteDestinationKey({
              buyerId: userId,
              listingId: quoteListingId,
              addressId: quoteAddressId,
              postcode: quotePostcode,
              declaredValueGbp,
            });
            try {
              const quoteResponse = await getShippingQuote({
                buyerId: userId,
                listingId: quoteListingId,
                addressId: quoteAddressId,
                destinationPostcode: quotePostcode,
                preferredCarrierId: primaryCarrier.id,
                declaredValueGbp,
              });

              if (!isCurrent()) return;

              // Keep the full quotes list — each entry is a persisted,
              // order-ready shipping option (quoteId + carrierId).
              const quotes = quoteResponse.quotes ?? [];
              setShippingQuotes(quotes);
              setShippingQuoteDestinationKey(requestDestinationKey);

              // D2 v1 — the additive review-section tree, when the backend
              // flag emitted one. Correlated to the recommended quote it was
              // composed from; the screen applies it only while the buyer's
              // selected quote is that same quote.
              setReviewTree(quoteResponse.reviewTree ?? null);
              setReviewTreeQuoteId(quoteResponse.recommendedQuote?.quoteId ?? null);

              // Quote IDs rotate on refresh. Retain an unambiguous carrier
              // choice while adopting the fresh price, ETA and policy snapshot.
              setPostageOption((current) => {
                const selectedQuote = selectRefreshedShippingQuote(current, quotes, quoteResponse.recommendedQuote);
                return selectedQuote ? toPostageOptionFromQuote(selectedQuote) : fallbackOption;
              });
            } catch {
              if (!isCurrent()) return;
              setShippingQuotes([]);
              setShippingQuoteDestinationKey(null);
              setReviewTree(null);
              setReviewTreeQuoteId(null);
              setPostageOption(fallbackOption);
              setShippingError(namespaceT('commerce')('checkout.shippingQuoteStale'));
            }
          } else {
            setShippingQuotes([]);
            setShippingQuoteDestinationKey(null);
            setReviewTree(null);
            setReviewTreeQuoteId(null);
            setPostageOption(fallbackOption);
          }
        }
      } else {
        setCheckoutCapabilities(null);
        setShippingQuotes([]);
        setShippingQuoteDestinationKey(null);
        setReviewTree(null);
        setReviewTreeQuoteId(null);
        setPostageOption(defaultPostageOption());
      }
    } catch {
      if (!isCurrent()) return;
      setShippingQuotes([]);
      setShippingQuoteDestinationKey(null);
      setReviewTree(null);
      setReviewTreeQuoteId(null);
      setPostageOption(defaultPostageOption());
      setShippingError(namespaceT('commerce')('checkout.checkoutRefreshError'));
    } finally {
      if (isCurrent()) setIsHydrating(false);
    }
  }, [userId, orderId, itemId, item, quantity, bundleListingIds, savedAddressId, savedAddressPostcode, preferSavedAddressForOrder, saveAddress, clearSavedAddress, savePaymentMethod, clearSavedPaymentMethod, savedPaymentMethodId, setCheckoutCapabilities, setCapabilityError]);

  // Single focus-based hydration — no duplicate mount effect
  useFocusEffect(
    useCallback(() => {
      void hydrateCheckout();
      return () => { requestGeneration.current += 1; };
    }, [hydrateCheckout])
  );

  const handleRefreshCheckout = useCallback(async () => {
    const generation = ++refreshGeneration.current;
    setIsRefreshing(true);
    try {
      await hydrateCheckout();
    } finally {
      if (mountedRef.current && refreshGeneration.current === generation) setIsRefreshing(false);
    }
  }, [hydrateCheckout]);

  return {
    isHydrating,
    isRefreshing,
    boundOrder,
    /** Replaces the bound-order state with a freshly fetched/created
     *  server order. Used by the payment flow when the server reprices an
     *  order mid-checkout (bundle reprice, combined-postage change, stale
     *  listing price) so the displayed totals realign to the order's
     *  authoritative values instead of the client-side estimate. For
     *  listing checkout (no bound order yet) it adopts the created order
     *  as the totals source of truth. */
    applyServerOrder: setBoundOrder,
    boundOrderLoadFailed,
    boundOrderNotPayable,
    backendAddresses,
    backendPaymentMethods,
    setBackendPaymentMethods,
    addressError,
    paymentError,
    setPaymentError,
    shippingError,
    capabilityError,
    checkoutCapabilities,
    postageOption,
    setPostageOption,
    shippingQuotes,
    shippingQuoteDestinationKey,
    /** D2 v1 — the server-composed review-section tree from the latest quote
     *  response (null when the backend flag is off or the quote failed). */
    reviewTree,
    /** The quoteId the reviewTree was composed from — the screen applies the
     *  tree only while the selected quote is this one. */
    reviewTreeQuoteId,
    hydrateCheckout,
    handleRefreshCheckout,
  };
}
