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
  fetchOfferQuote,
  offerBelowFloorFromError,
  sellerAwayFromError,
  type ListingOffer,
  type SellerPauseFacts } from '../../services/listingOffersApi';
import { haptics } from '../../utils/haptics';
import { getAccountScope, isAccountScopeCurrent } from '../../lib/accountScope';
import type { OfferAttemptResult } from '../../services/listingOfferAttempt';
import { useListingOfferAttempt } from './useListingOfferAttempt';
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
  /** Seller-authored targeting: the buyer this private offer is composed for.
   *  Present when the listing's own seller composes an offer from their chat
   *  with that buyer. The buyer-side gates this hook otherwise enforces do
   *  not apply to a seller's own price move — the floor advisory is skipped
   *  (the seller's floor never binds their own send, the server's rule), the
   *  accepts-offers opt-out is an inbound gate, and holiday mode exempts the
   *  author (they are demonstrably active in the app). */
  targetUserId?: string;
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
  recovery: {
    amountGbp: number;
    expiryHours: number;
    busy: boolean;
    offline: boolean;
    mayRetry: boolean;
    retryAllowed: boolean;
    checkFailed: boolean;
    onCheck: () => void;
    onRetry: () => void;
  } | null;
  showReview: boolean;
  setShowReview: Dispatch<SetStateAction<boolean>>;
  expiryHours: number;
  setExpiryHours: Dispatch<SetStateAction<number>>;
  /** The optional note the author is composing with this offer. Sent with the
   *  create/counter call and stored by the server as `metadata.offerMessage`. */
  message: string;
  setMessage: Dispatch<SetStateAction<string>>;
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
    targetUserId,
    listing,
    sellerPause,
    isMountedRef,
    numericOffer,
    numericOfferGbp,
    setOfferPrice } = params;
  // Seller-authored private offer: the listing's own seller composing to one
  // conversation participant. Flips the buyer-side gates below off — the
  // server enforces the same boundaries authoritatively.
  const isSellerAuthored = Boolean(targetUserId);
  const { t } = useAppTranslation('offers');
  const { formatFromFiat } = useFormattedPrice();
  const { currencyCode, fxRates } = useCurrencyContext();
  const { show } = useToast();
  const queryClient = useQueryClient();
  const upsertConversation = useStore((state) => state.upsertConversation);
  const { isOffline } = useConnectivity();
  const [errorMsg, setErrorMsg] = useState('');
  const attempt = useListingOfferAttempt(
    isCounterOffer && !parentOfferId ? '' : itemId,
    isCounterOffer ? parentOfferId : undefined,
    targetUserId,
  );
  const ownerId = getAccountScope().ownerId;
  const isSubmitting = attempt.isWorking;
  const [expiryHours, setExpiryHours] = useState(48);
  const [message, setMessage] = useState('');
  const [showReview, setShowReview] = useState(false);
  const [confirmedOffer, setConfirmedOffer] = useState<ListingOffer | null>(null);
  const confirmedOfferRef = useRef<ListingOffer | null>(null);
  const [chatResolutionFailed, setChatResolutionFailed] = useState(false);
  const [isRetryingConfirmedOfferChat, setIsRetryingConfirmedOfferChat] = useState(false);
  const retryConfirmedOfferChatRef = useRef(false);
  const confirmedOfferChatRef = useRef<{
    sellerId: string;
    focusQuery: string;
    conversationId: string | null;
    payload: { offerId: string; price: number; originalPrice: number; expiresAt: string; counterRound: number };
  } | null>(null);
  useEffect(() => {
    confirmedOfferRef.current = null;
    confirmedOfferChatRef.current = null;
    setConfirmedOffer(null);
    setChatResolutionFailed(false);
    setIsRetryingConfirmedOfferChat(false);
    setErrorMsg('');
    setMessage('');
    setShowReview(false);
  }, [ownerId, itemId, parentOfferId]);
  // Latest server-quoted offer floor (GBP). Refreshed by the debounced
  // offer-quote read while the buyer types; the listing payload's
  // offerFloorGbp is the seed. The floor itself is server-owned.
  const [quotedFloorGbp, setQuotedFloorGbp] = useState<number | null>(null);
  // The server's own answer, kept after a refused submit: what it said about the party
  // who would have to answer being away. Held in state because the refusal is an event,
  // and the composer must keep stating it rather than let it scroll away as a toast.
  const [refusedPause, setRefusedPause] = useState<SellerPauseFacts | null>(null);

  // Advisory price-quote check — debounced on the entered GBP amount.
  // The floor governs OPENING buyer offers only: counter rounds negotiate
  // against the live thread, not the seller's initial-listing floor, so the
  // quote is skipped for counters — and a seller-authored private offer is
  // the seller's own price move, which the server never floor-checks, so
  // there is no floor to advise on. Failures are silent — the submit path
  // enforces the floor authoritatively (OFFER_BELOW_FLOOR).
  useEffect(() => {
    if (isCounterOffer || isSellerAuthored || !itemId) return;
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
  }, [itemId, numericOfferGbp, isCounterOffer, isSellerAuthored, isMountedRef]);

  // Quote wins when present (fresher than the listing snapshot); the
  // detail payload's offerFloorGbp covers the pre-quote window. A
  // seller-authored private offer is never floor-gated — the seller's own
  // floor does not bind their own price move (the server's rule) — so the
  // floor facts stay null for that mode.
  const offerFloorGbp = isSellerAuthored
    ? null
    : quotedFloorGbp
      ?? (typeof listing?.offerFloorGbp === 'number'
        && Number.isFinite(listing.offerFloorGbp)
        && listing.offerFloorGbp > 0
        ? listing.offerFloorGbp
        : null);
  const isOfferBelowFloor =
    !isCounterOffer && !isSellerAuthored
    && offerFloorGbp != null && numericOfferGbp > 0 && numericOfferGbp < offerFloorGbp;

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
    if (confirmedOfferRef.current || attempt.pending || attempt.isWorking) return;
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
  }, [isOfferBelowFloor, isOfferBlockedBySellerPause, validateOffer, attempt.pending, attempt.isWorking, haptics]);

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
    receiptConversationId?: string | null,
  ): Promise<boolean> => {
    const scope = getAccountScope();
    try {
      const conversationId = receiptConversationId === undefined ? routeConversationId : receiptConversationId;
      if (conversationId) {
        if (!isMountedRef.current || !isAccountScopeCurrent(scope)) return false;
        navigation.navigate('Chat', {
          conversationId,
          focusQuery,
          offerPayload,
        });
        return true;
      }
      const conversation = await createDmConversationOnApi({
        recipientUserId: sellerId,
        itemId,
      });
      if (!isMountedRef.current || !isAccountScopeCurrent(scope)) return false;
      upsertConversation(conversation);
      navigation.navigate('Chat', {
        conversationId: conversation.id,
        focusQuery,
        partnerUserId: sellerId,
        offerPayload,
      });
      return true;
    } catch {
      if (isMountedRef.current && isAccountScopeCurrent(scope)) {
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

  const openConfirmedOfferChat = useCallback(async (offer: ListingOffer, receiptExpiryHours: number) => {
    const scope = getAccountScope();
    const partnerId = scope.ownerId === offer.sellerId ? offer.buyerId : offer.sellerId;
    const offerText = isCounterOffer
      ? t('offers:make.chat.counterOfferText', {
          amount: formatFromFiat(offer.offerPriceGbp, 'GBP'),
          previousAmount: formatFromFiat(previousOffer ?? 0, 'GBP'),
          hours: receiptExpiryHours,
        })
      : t('offers:make.chat.offerText', {
          amount: formatFromFiat(offer.offerPriceGbp, 'GBP'),
          title,
          hours: receiptExpiryHours,
        });
    const offerPayload = {
      offerId: offer.id,
      price: offer.offerPriceGbp,
      originalPrice: offer.originalPriceGbp,
      expiresAt: offer.expiresAt,
      counterRound: offer.counterRound,
    };
    confirmedOfferChatRef.current = {
      sellerId: partnerId,
      focusQuery: offerText,
      conversationId: offer.conversationId,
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
        partnerId,
        offerText,
        offerPayload,
        offer.conversationId,
      );
      if (!isMountedRef.current || !isAccountScopeCurrent(scope)) return;
      setChatResolutionFailed(!opened);
      if (opened) show(t('offers:make.toast.openingChat'), 'info');
    } finally {
      retryConfirmedOfferChatRef.current = false;
      if (isMountedRef.current) setIsRetryingConfirmedOfferChat(false);
    }
  }, [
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
    const scope = getAccountScope();
    if (confirmedOfferRef.current.offeredByUserId !== scope.ownerId) return;
    retryConfirmedOfferChatRef.current = true;
    setIsRetryingConfirmedOfferChat(true);
    setChatResolutionFailed(false);
    try {
      const opened = await resolveAndOpenOfferConversation(
        confirmed.sellerId,
        confirmed.focusQuery,
        confirmed.payload,
        confirmed.conversationId,
      );
      if (!isMountedRef.current || !isAccountScopeCurrent(scope)) return;
      setChatResolutionFailed(!opened);
      if (opened) show(t('offers:make.toast.openingChat'), 'info');
    } finally {
      retryConfirmedOfferChatRef.current = false;
      if (isMountedRef.current) setIsRetryingConfirmedOfferChat(false);
    }
  }, [isMountedRef, resolveAndOpenOfferConversation, show, t]);

  const presentResult = async (result: OfferAttemptResult | undefined) => {
    if (!result || !isMountedRef.current) return;
    if (result.status === 'confirmed') {
      const openingChat = openConfirmedOfferChat(result.offer, result.expiryHours);
      attempt.acknowledge(result);
      await openingChat;
      return;
    }
    if (result.status === 'store_unavailable') {
      setErrorMsg(t('make.recovery.unavailable', {
        defaultValue: 'Offer recovery is unavailable. Check your offers before trying again.',
      }));
      return;
    }
    if (result.status !== 'rejected') return;
    const belowFloor = offerBelowFloorFromError(result.error);
    if (belowFloor) {
      if (belowFloor.floorPriceGbp != null) setQuotedFloorGbp(belowFloor.floorPriceGbp);
      setShowReview(false);
      setErrorMsg(belowFloor.floorPriceGbp == null ? t('offers:make.error.belowFloor') : '');
      return;
    }
    const away = sellerAwayFromError(result.error);
    if (away) {
      setRefusedPause(away);
      setShowReview(false);
      setErrorMsg(describeSellerPause(away));
      return;
    }
    setErrorMsg(t(isOffline ? 'offers:make.error.offline' : 'offers:make.error.couldNotSubmit'));
  };

  const handleSendOffer = async () => {
    if (confirmedOfferRef.current || attempt.pending || attempt.isWorking) return;
    if (isOfferBelowFloor || isOfferBlockedBySellerPause) {
      setShowReview(false);
      return;
    }
    const error = validateOffer() || (isCounterOffer && !parentOfferId
      ? t('offers:make.error.originalOfferUnavailable') : null);
    if (error) {
      setErrorMsg(error);
      setShowReview(false);
      return;
    }
    setErrorMsg('');
    await presentResult(await attempt.submit({
      offerPriceGbp: numericOfferGbp,
      expiryHours,
      conversationId: routeConversationId,
      // The composer's source discriminator is the buyer surface's fact; the
      // seller-authored row's private-offer discriminator is server-stamped,
      // so a targeted send carries no client metadata source.
      source: isCounterOffer || isSellerAuthored ? undefined : 'initial',
      originalPriceGbp: price,
      // An empty/whitespace note is not sent — the server's min(1) rule would
      // otherwise reject it, and "no note" is a different fact from "an empty
      // note". Trimmed to what the author actually wrote.
      message: message.trim() || undefined,
      targetUserId,
    }));
  };

  const listingClosed = listing?.status != null && listing.status !== 'unknown' && listing.status !== 'active';
  // A seller-authored private offer is not gated by the listing's inbound
  // accepts-offers opt-out (it gates offers RECEIVED, not the seller's own
  // send — the server's rule), so only the closed-listing condition binds it.
  const canRetryOffer = !listingClosed && (isCounterOffer
    ? !sellerPause || listing?.sellerId === ownerId
    : isSellerAuthored
      ? true
      : listing?.acceptsOffers !== false && !isOfferBlockedBySellerPause);
  const recovery = attempt.pending ? {
    amountGbp: attempt.pending.offerPriceGbp,
    expiryHours: attempt.pending.expiryHours,
    busy: attempt.isWorking,
    offline: isOffline,
    mayRetry: attempt.mayRetry,
    retryAllowed: canRetryOffer,
    checkFailed: attempt.checkFailed,
    onCheck: () => { void attempt.check()?.then(presentResult); },
    onRetry: () => { if (canRetryOffer) void attempt.retry()?.then(presentResult); },
  } : null;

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
    recovery,
    showReview,
    setShowReview,
    expiryHours,
    setExpiryHours,
    message,
    setMessage,
    handleOfferChange,
    applyQuickOffer,
    handleReviewOffer,
    handleSendOffer,
    handleMessageSeller,
    confirmedOffer: confirmedOffer?.offeredByUserId === ownerId ? confirmedOffer : null,
    chatResolutionFailed,
    retryConfirmedOfferChat,
    isRetryingConfirmedOfferChat,
    offerFloorGbp,
    isOfferBelowFloor,
    sellerPauseStated,
    sellerPauseLine,
    isOfferBlockedBySellerPause };
}
