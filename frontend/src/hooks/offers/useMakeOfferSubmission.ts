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
import type { ListingApiItem } from '../../services/listingsApi';
import { useFormattedPrice } from '../useFormattedPrice';
import { useConnectivity } from '../useConnectivity';
import { useCurrencyContext } from '../../context/CurrencyContext';
import { useToast } from '../../context/ToastContext';
import {
  convertGbpToDisplayAmount,
  sanitizeDecimalInput } from '../../utils/currencyAuthoringFlows';
import { formatShortDate } from '../../utils/dateFormat';
import {
  counterListingOfferOnApi,
  createListingOfferOnApi,
  fetchOfferQuote,
  lookupOfferByIdempotencyKey,
  offerBelowFloorFromError,
  sellerAwayFromError,
  type ListingOffer,
  type SellerPauseFacts } from '../../services/listingOffersApi';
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
  /** The fetched listing detail — the source of the offer floor seed and of the
   *  counterparty id the create/counter call and the conversation resolution both need. */
  listing: ListingApiItem | null;
  /** The pause the counterparty's own record states (GET /sellers/:id — holidayMode,
   *  holidayModeUntil, awayMessage), or null when nothing says they are away. Applied to a
   *  new offer only, the same boundary `isOfferBelowFloor` uses: opening an offer asks the
   *  listing's seller to answer, and an away seller cannot. A buyer's counter is left to the
   *  server's own answer, which refuses a buyer-authored counter against an away seller and
   *  allows one authored by that seller (listingOffers.ts:777-793). */
  sellerPause: SellerPauseFacts | null;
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
  /** A server-confirmed offer; when present, only chat/history recovery remains available. */
  confirmedOffer: ListingOffer | null;
  chatResolutionFailed: boolean;
  retryConfirmedOfferChat: () => Promise<void>;
  isRetryingConfirmedOfferChat: boolean;
  /** Seller-declared offer floor in GBP — null when the listing has none. */
  offerFloorGbp: number | null;
  /** True when the entered amount is under the floor — the composer shows
   *  the floor + Message seller path instead of a doomed submit. */
  isOfferBelowFloor: boolean;
  /** What the app can state, from a server record, about the party who would have to
   *  answer this offer being away: their published return instant and their own away
   *  message when they wrote one. Null when nothing says they are away. It comes from
   *  the counterparty's own record for a new offer, and from the server's own 409
   *  SELLER_AWAY answer after a refused submit on either path. The offer surface renders
   *  it beside the counterparty's name; nothing here is inferred from silence. */
  sellerPauseStated: SellerPauseFacts | null;
  /** The same fact as the sentence the app uses for a paused seller everywhere else — the
   *  seller's own published message when they wrote one, otherwise the shared away copy
   *  with their published return date. Null when no record says they are away. */
  sellerPauseLine: string | null;
  /** True when submitting here would only be refused: a new offer toward a recorded-paused
   *  seller. Mirrors isOfferBelowFloor's boundary — a buyer-authored counter against an
   *  away seller is also refused server-side, but only the server can tell whether the
   *  counter's author is the away seller themselves, which it allows. */
  isOfferBlockedBySellerPause: boolean;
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
    sellerPause,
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
  const [confirmedOffer, setConfirmedOffer] = useState<ListingOffer | null>(null);
  const confirmedOfferRef = useRef<ListingOffer | null>(null);
  const [chatResolutionFailed, setChatResolutionFailed] = useState(false);
  const [isRetryingConfirmedOfferChat, setIsRetryingConfirmedOfferChat] = useState(false);
  const retryConfirmedOfferChatRef = useRef(false);
  const confirmedOfferChatRef = useRef<{
    sellerId: string;
    focusQuery: string;
    payload: { offerId: string; price: number; originalPrice: number; expiresAt: string; counterRound: number };
  } | null>(null);
  const idempotencyKeyRef = useRef<string | null>(null);
  // Hard re-entrancy guard — isSubmitting state is async and the confirm
  // button can be double-tapped inside a single frame.
  const submittingRef = useRef(false);
  const { reconcile } = useUnknownOutcomeReconciliation();
  // Latest server-quoted offer floor (GBP). Refreshed by the debounced
  // offer-quote read while the buyer types; the listing payload's
  // offerFloorGbp is the seed. The floor itself is server-owned.
  const [quotedFloorGbp, setQuotedFloorGbp] = useState<number | null>(null);
  // The server's own answer, kept after a refused submit: what it said about the party
  // who would have to answer being away. Held in state because the refusal is an event,
  // and the composer must keep stating it rather than let it scroll away as a toast.
  const [refusedPause, setRefusedPause] = useState<SellerPauseFacts | null>(null);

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

  // What may be said about the counterparty being away, and where it came from.
  // A new offer asks the listing's seller to answer, so their recorded pause
  // (GET /sellers/:id → holidayMode, from lib/sellerAway's effective-away definition)
  // blocks it before it is written. A counter is left to the server's own answer:
  // POST /offers/:id/counter refuses a buyer-authored counter against an away seller and
  // allows one authored by that seller (listingOffers.ts:777-793), and this screen cannot
  // tell which of the two it is. Either way, what the app states is what a server said.
  const statedPause = isCounterOffer ? null : sellerPause;
  const sellerPauseStated = statedPause ?? refusedPause;
  const isOfferBlockedBySellerPause = !isCounterOffer && sellerPauseStated != null;

  /** The pause in the buyer's language, in the app's one wording for it. A seller's own
   *  published message wins over generated copy — the same precedence the item detail's
   *  trust dossier uses (components/commerce/detail/CommerceTrustDossier.tsx:57-67) — and a
   *  published return date is the only reason a date appears. */
  const describeSellerPause = useCallback((pause: SellerPauseFacts): string => {
    if (pause.awayMessage) return pause.awayMessage;
    if (pause.awayUntil) {
      return t('common:awayMode.dossierPausedWithDate', { date: formatShortDate(pause.awayUntil) });
    }
    return t('common:awayMode.dossierPausedNoDate');
  }, [t]);

  // One composition of the pause sentence for the whole surface: the row that names the
  // counterparty and the block that reports a refused send say the same thing in the same
  // words, because they are the same fact from the same record.
  const sellerPauseLine = sellerPauseStated ? describeSellerPause(sellerPauseStated) : null;

  const handleOfferChange = (value: string) => {
    if (confirmedOfferRef.current) return;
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
    if (confirmedOfferRef.current) return;
    // Below the seller's floor the submit would be a 422 — the composer
    // shows the honest floor + Message seller CTA instead of advancing to
    // a doomed review step.
    if (isOfferBelowFloor) return;
    // The same shape for a recorded pause: the submit would be a 409 SELLER_AWAY, and the
    // composer already names the counterparty as away beside their name.
    if (isOfferBlockedBySellerPause) return;
    const validationError = validateOffer();
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }
    haptics.tap();
    setErrorMsg('');
    setShowReview(true);
  }, [isOfferBelowFloor, isOfferBlockedBySellerPause, validateOffer, haptics]);

  // Resolve a real DM conversation via the backend before navigating to Chat.
  // Replaces fabricated IDs like `offer_${sellerId}_${itemId}`.
  // When the flow was launched from inside a conversation (counter-offers
  // from Chat or Offers carry route.params.conversationId) we go straight
  // back to it — creating a DM to listing.sellerId would self-DM a seller
  // who is countering their own received offer.
  const resolveAndOpenOfferConversation = useCallback(async (
    sellerId: string,
    focusQuery: string,
    offerPayload?: {
      offerId: string;
      price: number;
      originalPrice: number;
      expiresAt: string;
      counterRound: number;
    },
  ): Promise<boolean> => {
    try {
      if (routeConversationId) {
        if (!isMountedRef.current) return false;
        navigation.navigate('Chat', {
          conversationId: routeConversationId,
          focusQuery,
          offerPayload,
        });
        return true;
      }
      const conversation = await createDmConversationOnApi({
        recipientUserId: sellerId,
        itemId,
      });
      if (!isMountedRef.current) return false;
      upsertConversation(conversation);
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        focusQuery,
        partnerUserId: sellerId,
        offerPayload,
      });
      return true;
    } catch {
      if (isMountedRef.current) {
        show(
          offerPayload
            ? t('offers:make.toast.offerPlacedChatFailed')
            : t('offers:make.error.couldNotOpenChat'),
          offerPayload ? 'info' : 'error',
        );
      }
      return false;
    }
  }, [itemId, routeConversationId, navigation, upsertConversation, show, t, isMountedRef]);

  const openConfirmedOfferChat = useCallback(async (offer: ListingOffer) => {
    const offerText = isCounterOffer
      ? t('offers:make.chat.counterOfferText', {
          amount: formatFromFiat(offer.offerPriceGbp, 'GBP'),
          previousAmount: formatFromFiat(previousOffer ?? 0, 'GBP'),
          hours: expiryHours,
        })
      : t('offers:make.chat.offerText', {
          amount: formatFromFiat(offer.offerPriceGbp, 'GBP'),
          title,
          hours: expiryHours,
        });
    const offerPayload = {
      offerId: offer.id,
      price: offer.offerPriceGbp,
      originalPrice: offer.originalPriceGbp,
      expiresAt: offer.expiresAt,
      counterRound: offer.counterRound,
    };
    confirmedOfferChatRef.current = {
      sellerId: offer.sellerId,
      focusQuery: offerText,
      payload: offerPayload,
    };
    confirmedOfferRef.current = offer;
    setConfirmedOffer(offer);
    setChatResolutionFailed(false);
    setErrorMsg('');
    setShowReview(false);
    setRefusedPause(null);
    void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(itemId) });
    track('offer_submitted', { item_id: itemId, offer_amount: offer.offerPriceGbp });

    retryConfirmedOfferChatRef.current = true;
    setIsRetryingConfirmedOfferChat(true);
    try {
      const opened = await resolveAndOpenOfferConversation(
        offer.sellerId,
        offerText,
        offerPayload,
      );
      if (!isMountedRef.current) return;
      setChatResolutionFailed(!opened);
      if (opened) show(t('offers:make.toast.openingChat'), 'info');
    } finally {
      retryConfirmedOfferChatRef.current = false;
      if (isMountedRef.current) setIsRetryingConfirmedOfferChat(false);
    }
  }, [
    expiryHours,
    formatFromFiat,
    isCounterOffer,
    isMountedRef,
    itemId,
    previousOffer,
    queryClient,
    resolveAndOpenOfferConversation,
    show,
    t,
    title,
  ]);

  const retryConfirmedOfferChat = useCallback(async () => {
    const confirmed = confirmedOfferChatRef.current;
    if (!confirmed || !confirmedOfferRef.current || retryConfirmedOfferChatRef.current) return;
    retryConfirmedOfferChatRef.current = true;
    setIsRetryingConfirmedOfferChat(true);
    setChatResolutionFailed(false);
    try {
      const opened = await resolveAndOpenOfferConversation(
        confirmed.sellerId,
        confirmed.focusQuery,
        confirmed.payload,
      );
      if (!isMountedRef.current) return;
      setChatResolutionFailed(!opened);
      if (opened) show(t('offers:make.toast.openingChat'), 'info');
    } finally {
      retryConfirmedOfferChatRef.current = false;
      if (isMountedRef.current) setIsRetryingConfirmedOfferChat(false);
    }
  }, [isMountedRef, resolveAndOpenOfferConversation, show, t]);

  const handleSendOffer = async () => {
    // Re-entrancy: a double-tap inside one frame or a retry while the
    // reconciliation poll is still running must not submit twice.
    if (submittingRef.current || confirmedOfferRef.current) return;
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

      // This screen is now a receipt. It cannot submit or edit another offer
      // under the idempotency key that produced this confirmed record.
      await openConfirmedOfferChat(offer);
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
      // The counterparty is away, and the server said so with the reason attached: the
      // published return instant and the message the seller left in their place. Adopt
      // what it said rather than describe the failure generically — "Couldn't send your
      // offer. Try again." invites a retry of something that will be refused again, and
      // §11 forbids a failure with no recovery. Like a refused floor, this is a
      // deterministic rejection: the idempotency key is regenerated so an edited retry
      // cannot meet IDEMPOTENCY_PAYLOAD_MISMATCH.
      const refusedPauseResult = sellerAwayFromError(err);
      if (refusedPauseResult) {
        setRefusedPause(refusedPauseResult);
        idempotencyKeyRef.current = null;
        setShowReview(false);
        setErrorMsg(describeSellerPause(refusedPauseResult));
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
          onAcknowledged: openConfirmedOfferChat,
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
    if (confirmedOfferRef.current) return;
    const gbpAmount = price * percentage;
    const displayAmount = convertGbpToDisplayAmount(gbpAmount, currencyCode, fxRates);
    setOfferPrice((Number.isFinite(displayAmount) ? displayAmount : gbpAmount).toFixed(2));
    if (errorMsg) setErrorMsg('');
    haptics.tap();
  };

  const handleMessageSeller = useCallback(async () => {
    if (!listing?.sellerId) return;
    const conversationOpened = await resolveAndOpenOfferConversation(listing.sellerId, title);
    if (conversationOpened) show(t('offers:make.toast.openingSellerChat'), 'info');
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
    confirmedOffer,
    chatResolutionFailed,
    retryConfirmedOfferChat,
    isRetryingConfirmedOfferChat,
    offerFloorGbp,
    isOfferBelowFloor,
    sellerPauseStated,
    sellerPauseLine,
    isOfferBlockedBySellerPause };
}
