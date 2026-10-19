import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction } from 'react';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../../platform/server/queryKeys';
import { RootStackParamList } from '../../navigation/types';
import { useFormattedPrice } from '../useFormattedPrice';
import { useConnectivity } from '../useConnectivity';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { useToast } from '../../context/ToastContext';
import {
  convertGbpToDisplayAmount,
  sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import {
  counterListingOfferOnApi,
  createListingOfferOnApi,
  fetchOfferQuote,
  lookupOfferByIdempotencyKey,
  offerBelowFloorFromError,
  type ListingOffer } from '../../services/listingOffersApi';
import { haptics } from '../../utils/haptics';
import { createStableId } from '../../utils/createStableId';
import { useUnknownOutcomeReconciliation } from '../useUnknownOutcomeReconciliation';
import { track } from '../../analytics';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { useStore } from '../../store/useStore';
import { createDmConversationOnApi } from '../../services/chatApi';

export interface UseMakeOfferSubmissionParams {
  navigation: NativeStackScreenProps<RootStackParamList, 'MakeOffer'>['navigation'];
  itemId: string;
  /** Live GBP listing price (fetched); falls back to the route param. */
  price: number;
  title: string;
  isCounterOffer: boolean;
  previousOffer: number | undefined;
  counterRound: number;
  parentOfferId: string | undefined;
  routeConversationId: string | undefined;
  listing: any;
  isMountedRef: MutableRefObject<boolean>;
  numericOffer: number;
  numericOfferGbp: number;
  setOfferPrice: Dispatch<SetStateAction<string>>;
}

export interface MakeOfferSubmissionResult {
  errorMsg: string;
  setErrorMsg: Dispatch<SetStateAction<string>>;
  isSubmitting: boolean;
  showReview: boolean;
  setShowReview: Dispatch<SetStateAction<boolean>>;
  expiryHours: number;
  setExpiryHours: Dispatch<SetStateAction<number>>;
  handleOfferChange: (value: string) => void;
  applyQuickOffer: (percentage: number) => void;
  handleReviewOffer: () => void;
  handleSendOffer: () => Promise<void>;
  handleMessageSeller: () => Promise<void>;
  /** Seller-declared offer floor in GBP — null when the listing has none. */
  offerFloorGbp: number | null;
  /** True when the entered amount is under the floor — the composer shows
   *  the floor + Message seller path instead of a doomed submit. */
  isOfferBelowFloor: boolean;
}

/**
 * Submission logic for MakeOfferScreen: amount validation, the review
 * step, idempotent create/counter with unknown-outcome reconciliation,
 * and the conversation resolution that returns to an existing thread
 * (route.params.conversationId) instead of opening a self-DM.
 */
export function useMakeOfferSubmission(params: UseMakeOfferSubmissionParams): MakeOfferSubmissionResult {
  const {
    navigation,
    itemId,
    price,
    title,
    isCounterOffer,
    previousOffer,
    counterRound,
    parentOfferId,
    routeConversationId,
    listing,
    isMountedRef,
    numericOffer,
    numericOfferGbp,
    setOfferPrice } = params;
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const { show } = useToast();
  const queryClient = useQueryClient();
  const upsertConversation = useStore((state) => state.upsertConversation);
  const { isOffline } = useConnectivity();
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [expiryHours, setExpiryHours] = useState(48);
  const [showReview, setShowReview] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  // Hard re-entrancy guard — isSubmitting state is async and the confirm
  // button can be double-tapped inside a single frame.
  const submittingRef = useRef(false);
  const { reconcile } = useUnknownOutcomeReconciliation();
  // Latest server-quoted offer floor (GBP). Refreshed by the debounced
  // offer-quote read while the buyer types; the listing payload's
  // offerFloorGbp is the seed. The floor itself is server-owned.
  const [quotedFloorGbp, setQuotedFloorGbp] = useState<number | null>(null);

  // Advisory price-quote check — debounced on the entered GBP amount.
  // The floor governs OPENING offers only: counter rounds negotiate
  // against the live thread, not the seller's initial-listing floor, so
  // the quote is skipped for counters. Failures are silent — the submit
  // path enforces the floor authoritatively (OFFER_BELOW_FLOOR).
  useEffect(() => {
    if (isCounterOffer || !itemId) return;
    if (!Number.isFinite(numericOfferGbp) || numericOfferGbp <= 0) return;
    const timer = setTimeout(() => {
      fetchOfferQuote(itemId, numericOfferGbp)
        .then((quote) => {
          if (!isMountedRef.current) return;
          setQuotedFloorGbp(
            typeof quote.floorPriceGbp === 'number' ? quote.floorPriceGbp : null,
          );
        })
        .catch(() => {});
    }, 350);
    return () => clearTimeout(timer);
  }, [itemId, numericOfferGbp, isCounterOffer, isMountedRef]);

  // Quote wins when present (fresher than the listing snapshot); the
  // detail payload's offerFloorGbp covers the pre-quote window.
  const offerFloorGbp = quotedFloorGbp
    ?? (typeof listing?.offerFloorGbp === 'number'
      && Number.isFinite(listing.offerFloorGbp)
      && listing.offerFloorGbp > 0
      ? listing.offerFloorGbp
      : null);
  const isOfferBelowFloor =
    !isCounterOffer && offerFloorGbp != null && numericOfferGbp > 0 && numericOfferGbp < offerFloorGbp;

  const handleOfferChange = (value: string) => {
    setOfferPrice(sanitizeDecimalInput(value));
    if (errorMsg) setErrorMsg('');
  };

  // Validation only — used by the "Review offer" button to advance to
  // the confirmation step without submitting.
  const validateOffer = useCallback((): string | null => {
    if (!numericOffer || !Number.isFinite(numericOfferGbp) || numericOfferGbp <= 0) {
      return t('offers:make.error.invalidAmount');
    }
    if (numericOfferGbp > price * 2) {
      return t('offers:make.error.tooHigh');
    }
    // Server counter cap is round 10 (POST /offers/:id/counter → 409 past
    // it) — fail here with an honest message instead of a dead submission.
    if (isCounterOffer && counterRound + 1 > 10) {
      return t('offers:make.error.counterDepthExceeded');
    }
    if (!listing?.sellerId) {
      return t('offers:make.error.couldNotLoadSeller');
    }
    return null;
  }, [numericOffer, numericOfferGbp, price, listing, formatFromFiat, isCounterOffer, counterRound, t]);

  const handleReviewOffer = useCallback(() => {
    // Below the seller's floor the submit would be a 422 — the composer
    // shows the honest floor + Message seller CTA instead of advancing to
    // a doomed review step.
    if (isOfferBelowFloor) return;
    const validationError = validateOffer();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    haptics.tap();
    setErrorMsg('');
    setShowReview(true);
  }, [isOfferBelowFloor, validateOffer, haptics]);

  // Resolve a real DM conversation via the backend before navigating to Chat.
  // Replaces fabricated IDs like `offer_${sellerId}_${itemId}`.
  // When the flow was launched from inside a conversation (counter-offers
  // from Chat or Offers carry route.params.conversationId) we go straight
  // back to it — creating a DM to listing.sellerId would self-DM a seller
  // who is countering their own received offer.
  const resolveAndOpenOfferConversation = useCallback(async (
    sellerId: string,
    focusQuery: string,
    offerPayload?: any,
  ) => {
    if (routeConversationId) {
      navigation.navigate('Chat', {
        conversationId: routeConversationId,
        focusQuery,
        offerPayload,
      });
      return;
    }
    try {
      const conversation = await createDmConversationOnApi({
        recipientUserId: sellerId,
        itemId,
      });
      upsertConversation(conversation);
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        focusQuery,
        partnerUserId: sellerId,
        offerPayload,
      });
    } catch {
      show(t('offers:make.error.couldNotOpenChat'), 'error');
    }
  }, [itemId, routeConversationId, navigation, upsertConversation, show, t]);

  const handleSendOffer = async () => {
    // Re-entrancy: a double-tap inside one frame or a retry while the
    // reconciliation poll is still running must not submit twice.
    if (submittingRef.current) return;
    // Below-floor offers are routed to messaging, never submitted —
    // the catch-path OFFER_BELOW_FLOOR handler below stays as the
    // authoritative backstop for a floor that moved mid-compose.
    if (isOfferBelowFloor) {
      setShowReview(false);
      return;
    }
    // The review step already validated, but re-check defensively.
    const validationError = validateOffer();
    if (validationError) {
      setErrorMsg(validationError);
      setShowReview(false);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      // Persist the offer server-side so expiry, accept/decline and counter
      // chains are authoritative across devices. The server computes
      // expires_at — the frontend only suggests an expiryHours window.
      if (!idempotencyKeyRef.current) {
        idempotencyKeyRef.current = createStableId(isCounterOffer ? 'counter' : 'offer');
      }
      if (isCounterOffer && !parentOfferId) {
        throw new Error(t('offers:make.error.originalOfferUnavailable'));
      }
      const offer = isCounterOffer
        ? await counterListingOfferOnApi(parentOfferId!, {
          offerPriceGbp: numericOfferGbp,
          expiryHours,
          conversationId: routeConversationId,
          idempotencyKey: idempotencyKeyRef.current })
        : await createListingOfferOnApi({
          listingId: itemId,
          offerPriceGbp: numericOfferGbp,
          expiryHours,
          conversationId: routeConversationId,
          idempotencyKey: idempotencyKeyRef.current,
          metadata: {
            originalPriceGbp: price,
            source: 'initial' } });

      // The listing's active-offer count changed — mark its cached detail
      // stale so the item-detail social-proof line and manage-listing
      // metrics refetch rather than serving the pre-offer count.
      void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });

      track('offer_submitted', { item_id: itemId, offer_amount: numericOfferGbp });

      const offerText = isCounterOffer
        ? t('offers:make.chat.counterOfferText', { amount: formatFromFiat(numericOfferGbp, 'GBP'), previousAmount: formatFromFiat(previousOffer ?? 0, 'GBP'), hours: expiryHours })
        : t('offers:make.chat.offerText', { amount: formatFromFiat(numericOfferGbp, 'GBP'), title, hours: expiryHours });

      await resolveAndOpenOfferConversation(
        listing.sellerId,
        offerText,
        {
          offerId: offer.id,
          price: numericOfferGbp,
          originalPrice: price,
          expiresAt: offer.expiresAt,
          counterRound: offer.counterRound,
        },
      );
      show(t('offers:make.toast.openingChat'), 'info');
    } catch (err) {
      // Seller's floor moved between the last quote and this submit (or
      // the quote never ran). Adopt the server's floor so the composer
      // shows the real minimum + Message seller path — this is a routing
      // signal, not an error with a retry. Deterministic rejection:
      // regenerate the idempotency key so an edited retry does not hit
      // IDEMPOTENCY_PAYLOAD_MISMATCH.
      const belowFloor = offerBelowFloorFromError(err);
      if (belowFloor) {
        if (belowFloor.floorPriceGbp != null) {
          setQuotedFloorGbp(belowFloor.floorPriceGbp);
        }
        idempotencyKeyRef.current = null;
        setShowReview(false);
        // The floor notice in the price section carries the real minimum
        // when the server sent it; a bare OFFER_BELOW_FLOOR falls back to
        // honest copy rather than a dead "Retry" block.
        setErrorMsg(
          belowFloor.floorPriceGbp != null ? '' : t('offers:make.error.belowFloor'),
        );
        return;
      }
      const isNetworkError = isOffline || (err instanceof Error && /network|fetch|timeout/i.test(err.message));

      if (isNetworkError && idempotencyKeyRef.current) {
        // Lost response during offer submission — the server may have
        // committed. Poll for the authoritative status instead of telling
        // the user the offer failed (which invites an unsafe retry).
        setErrorMsg(t('offers:make.error.checking'));
        const idempotencyKey = idempotencyKeyRef.current;
        const result = await reconcile<ListingOffer>({
          lookup: () => lookupOfferByIdempotencyKey(idempotencyKey),
          onAcknowledged: async (offer) => {
            idempotencyKeyRef.current = null;
            void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
            const offerText = isCounterOffer
              ? t('offers:make.chat.counterOfferText', { amount: formatFromFiat(numericOfferGbp, 'GBP'), previousAmount: formatFromFiat(previousOffer ?? 0, 'GBP'), hours: expiryHours })
              : t('offers:make.chat.offerText', { amount: formatFromFiat(numericOfferGbp, 'GBP'), title, hours: expiryHours });
            await resolveAndOpenOfferConversation(
              listing.sellerId,
              offerText,
              {
                offerId: offer.id,
                price: numericOfferGbp,
                originalPrice: price,
                expiresAt: offer.expiresAt,
                counterRound: offer.counterRound,
              },
            );
            show(t('offers:make.toast.openingChat') as string, 'info');
          },
          onSafeToRetry: () => {
            idempotencyKeyRef.current = null;
            setErrorMsg('');
            show(t('offers:make.error.noOfferCreated'), 'info');
          },
          onUnresolved: () => {
            setErrorMsg(t('offers:make.error.checkHistory'));
          },
          shouldContinue: () => isMountedRef.current });
        if (result.outcome === 'acknowledged' || result.outcome === 'safe_to_retry' || result.outcome === 'unresolved') {
          return;
        }
      }

      const message = isNetworkError
        ? t('offers:make.error.offline')
        : err instanceof Error ? err.message : t('offers:make.error.couldNotSubmit');
      setErrorMsg(message);
      // Deterministic failure (4xx, validation, conflict): the key's hash
      // no longer represents intent — regenerate so a retry after editing
      // the amount doesn't hit IDEMPOTENCY_PAYLOAD_MISMATCH. Network
      // failures keep the key so a resend reconciles as the same offer.
      if (!isNetworkError) {
        idempotencyKeyRef.current = null;
      }
      // Stay on review step so the user can retry without re-entering details.
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const applyQuickOffer = (percentage: number) => {
    const gbpAmount = price * percentage;
    const displayAmount = convertGbpToDisplayAmount(gbpAmount, currencyCode, fxRates);
    setOfferPrice((Number.isFinite(displayAmount) ? displayAmount : gbpAmount).toFixed(2));
    if (errorMsg) setErrorMsg('');
    haptics.tap();
  };

  const handleMessageSeller = useCallback(async () => {
    if (!listing?.sellerId) return;
    await resolveAndOpenOfferConversation(listing.sellerId, title);
    show(t('offers:make.toast.openingSellerChat'), 'info');
  }, [itemId, navigation, listing?.sellerId, show, title, resolveAndOpenOfferConversation, t]);

  return {
    errorMsg,
    setErrorMsg,
    isSubmitting,
    showReview,
    setShowReview,
    expiryHours,
    setExpiryHours,
    handleOfferChange,
    applyQuickOffer,
    handleReviewOffer,
    handleSendOffer,
    handleMessageSeller,
    offerFloorGbp,
    isOfferBelowFloor };
}
