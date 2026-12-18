'use client';

/**
 * useChatOffers — the real offer write path behind the in-thread offer
 * cards, the same one /offers uses:
 *
 *  - `useChatOffers` returns the viewer's offers normalised to the
 *    CommerceOffer shape (live /users/me/offers, fixture OFFERS module).
 *  - `offerForMessage` resolves the record behind an offer message —
 *    `message.offerId` when the payload threads it, else the standing
 *    offer on the thread's listing (fixture messages mint no offerId).
 *  - `useChatOfferActions` runs the mutations: accept goes through
 *    acceptOffer so the recorded order exists before the card can claim
 *    success, decline/cancel/counter post respondToOffer live or mutate
 *    the fixture store. A failed write toasts and changes nothing.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient, type UseQueryOptions } from '@tanstack/react-query';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as commerceService from '@/lib/api/services/commerce';
import {
  OFFERS,
  counterOffer,
  recordSentOffer,
  type CommerceOffer,
} from '@/lib/data/fixtures-commerce';
import { acceptOffer, type OfferWithOrder } from '@/lib/commerce/offerAcceptance';
import { useSession } from '@/lib/session/SessionProvider';
import { useToast } from '@/components/ui/Toast';
import {
  readOfferMessage,
  type OfferRowAction,
} from '@/components/orders/OfferRow';
import { formatPrice } from '@/lib/utils/format';
import type { Conversation, Listing, Message } from '@/lib/contracts/domain';

/** 'pending' | 'countered' — the standing-offer states actions attach to. */
const isLiveStatus = (s: CommerceOffer['status']) =>
  s === 'pending' || s === 'countered';

/** The chat pipeline's offers read — ONE cache entry ('offers') carrying
 *  the rows AND the page's own `serverNow` stamp: the instant the backend
 *  evaluated every row's liveness at. fetchOffers already returns the
 *  stamp; the thread used to drop it, which left the offer cards'
 *  countdown on the bare device clock — a fast handset retires a live
 *  offer, a slow one offers a move the server answers 410. */
async function fetchChatOffersPage(): Promise<{
  offers: OfferWithOrder[];
  serverNow: string | null;
}> {
  if (DATA_MODE === 'live') {
    const page = await commerceService.fetchOffers();
    return {
      offers: page.offers.map((o): OfferWithOrder => {
        // The author's attached note (metadata.offerMessage) — the
        // trim/blank rule applied here so the card renders a fact,
        // never re-derives one.
        const note = readOfferMessage(o.metadata);
        return {
          id: o.id,
          listingId: o.listingId,
          buyerId: o.buyerId,
          sellerId: o.sellerId,
          amount: o.offerPriceGbp,
          originalPrice: o.originalPriceGbp ?? o.offerPriceGbp,
          status: o.status,
          offeredByUserId: o.offeredByUserId,
          counterRound: o.counterRound,
          createdAt: o.createdAt,
          updatedAt: o.updatedAt ?? o.createdAt,
          expiresAt: o.expiresAt,
          ...(o.orderId ? { orderId: o.orderId } : {}),
          ...(note ? { message: note } : {}),
        };
      }),
      serverNow: page.serverNow,
    };
  }
  return { offers: [...OFFERS], serverNow: null };
}

/** Shared observer config — the rows and the expiry clock observe this one
 *  entry, so a single fetch serves both (react-query dedupes by key). */
const chatOffersQuery: UseQueryOptions<{
  offers: OfferWithOrder[];
  serverNow: string | null;
}> = {
  queryKey: ['offers'],
  queryFn: fetchChatOffersPage,
  // The 15s conversation poll can't see another party's counter — the
  // offer list tracks on its own cadence in live mode.
  refetchInterval: DATA_MODE === 'live' ? 15_000 : false,
};

/** The viewer's offers in both directions — the /offers read contract. */
export function useChatOffers() {
  return useQuery({
    ...chatOffersQuery,
    select: (page) => page.offers,
  });
}

/**
 * The anchored liveness clock for in-thread offer cards — Date.now()
 * corrected by the offers page's own `serverNow` stamp minus the receipt
 * instant (the auctions / offers boards' serverSkewMs discipline): a
 * handset clock alone must not decide what a row means. No stamp
 * (fixture rows, an empty page, pre-response) → skew 0 — the device
 * clock stands; honest degradation, never a fabricated time. Observes
 * the same ['offers'] entry as useChatOffers, so the skew re-anchors on
 * every 15s poll.
 */
export function useChatOfferClockMs(): number {
  const { data, dataUpdatedAt } = useQuery(chatOffersQuery);
  const skewRef = useRef(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const parsed = data?.serverNow ? Date.parse(data.serverNow) : NaN;
    const skew =
      Number.isFinite(parsed) && dataUpdatedAt ? parsed - dataUpdatedAt : 0;
    skewRef.current = Number.isFinite(skew) ? skew : 0;
    setNowMs(Date.now() + skewRef.current);
  }, [data, dataUpdatedAt]);
  useEffect(() => {
    const id = setInterval(
      () => setNowMs(Date.now() + skewRef.current),
      30_000,
    );
    return () => clearInterval(id);
  }, []);
  return nowMs;
}

/**
 * How the standing record behind an offer card was resolved. 'offerId'
 * means the message payload named its own offer — the card IS that
 * offer. 'listing' means the legacy fallback fired: the card shows the
 * standing offer on the thread's listing, which may be a different
 * (newer) move than the message that carries the card — the UI labels
 * it as the standing offer rather than the message's own.
 */
export type OfferResolutionVia = 'offerId' | 'listing' | null;

export interface OfferResolution {
  offer?: OfferWithOrder;
  via: OfferResolutionVia;
}

/**
 * Resolve the standing offer an offer message refers to, keeping the
 * provenance so the card can label a listing-fallback honestly. offerId
 * wins; legacy messages (fixtures mint none, older live payloads) match
 * the thread's listing, preferring the live record over history.
 * Unresolvable cards render status only — no fabricated action surface.
 */
export function offerResolutionForMessage(
  m: Message,
  threadListingId: string | null | undefined,
  offers: OfferWithOrder[] | undefined,
): OfferResolution {
  if (!offers?.length) return { offer: undefined, via: null };
  if (m.offerId) {
    const found = offers.find((o) => o.id === m.offerId);
    return { offer: found, via: found ? 'offerId' : null };
  }
  const listingId = m.listing?.id ?? threadListingId ?? undefined;
  if (!listingId) return { offer: undefined, via: null };
  const candidates = offers.filter((o) => o.listingId === listingId);
  if (!candidates.length) return { offer: undefined, via: null };
  return {
    offer: candidates.sort(
      (a, b) =>
        Number(isLiveStatus(b.status)) - Number(isLiveStatus(a.status)) ||
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
    )[0],
    via: 'listing',
  };
}

/** The record behind an offer message (provenance-free view). */
export function offerForMessage(
  m: Message,
  conversation: Conversation | null | undefined,
  offers: OfferWithOrder[] | undefined,
): OfferWithOrder | undefined {
  return offerResolutionForMessage(m, conversation?.listing?.id, offers).offer;
}

/**
 * Offer mutations for the thread surface. `respond` covers the direct
 * actions (accept / decline / cancel); counter amounts go through
 * `sendCounter` from the caller's OfferSheet. Success copy mirrors
 * /offers; failures toast and leave the standing state untouched.
 */
export function useChatOfferActions(conversationId: string) {
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useSession();
  // No 'me' fallback — a viewer without a session writes nothing. The
  // chat panel walls guests before any action surface renders.
  const viewerId = user?.id;

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ['offers'] });
    void qc.invalidateQueries({ queryKey: ['conversation', conversationId] });
    void qc.invalidateQueries({ queryKey: ['conversations'] });
  }, [qc, conversationId]);

  /** One idempotency key per listing per send session — a retry after a
   *  dropped response replays the same key so the server's unique
   *  constraint dedupes instead of double-creating; makeOffer also
   *  reconciles unknown outcomes via lookup-by-key before surfacing a
   *  failure. Keyed by listing — one thread can carry several. Entries
   *  clear once a send is confirmed. */
  const offerKeysRef = useRef(new Map<string, string>());

  const respond = useCallback(
    (offer: OfferWithOrder, action: Exclude<OfferRowAction, 'counter'>) => {
      if (!viewerId) return;
      const ownMove = offer.offeredByUserId === viewerId;
      if (action === 'accept') {
        // The money move — the recorded order id must exist before the
        // card reports success, same contract as the /offers accept.
        void acceptOffer(offer, viewerId)
          .then(({ orderId }) => {
            // An accepted offer sells the listing — the same coupled
            // families /offers invalidates: the PDP detail, discovery
            // lists, feed, the seller's own inventory, and the
            // standing-offer read on that listing.
            void qc.invalidateQueries({ queryKey: ['orders'] });
            void qc.invalidateQueries({ queryKey: ['listing', offer.listingId] });
            void qc.invalidateQueries({ queryKey: ['listings'] });
            void qc.invalidateQueries({ queryKey: ['feed'] });
            void qc.invalidateQueries({ queryKey: ['my-listings'] });
            void qc.invalidateQueries({
              queryKey: ['listing-offer', offer.listingId],
            });
            refresh();
            toast.show(`Offer accepted — ${formatPrice(offer.amount)} agreed`, 'success');
            router.push(`/orders/${orderId}`);
          })
          .catch(() => toast.show('Could not accept the offer — try again.', 'error'));
        return;
      }
      // decline | cancel — resolveOfferActions already restricted the verb
      // to the legal role: sellers decline, buyers cancel, and retracting
      // your own standing move lands as a withdrawal either way.
      const label = ownMove
        ? 'Offer withdrawn'
        : action === 'cancel'
          ? 'Offer cancelled'
          : 'Offer declined';
      if (DATA_MODE === 'live') {
        void commerceService
          .respondToOffer(offer.id, action)
          .then(() => {
            refresh();
            toast.show(label, 'info');
          })
          .catch(() => toast.show('Could not update the offer — try again.', 'error'));
        return;
      }
      offer.status = action === 'cancel' || ownMove ? 'cancelled' : 'declined';
      offer.updatedAt = new Date().toISOString();
      refresh();
      toast.show(label, 'info');
    },
    [qc, router, toast, viewerId, refresh],
  );

  const sendCounter = useCallback(
    (offer: OfferWithOrder, amount: number, expiryHours = 48, message?: string) => {
      if (!viewerId) return;
      if (DATA_MODE === 'live') {
        void commerceService
          .respondToOffer(offer.id, 'counter', {
            counterPriceGbp: amount,
            conversationId,
            expiryHours,
            ...(message ? { message } : {}),
          })
          .then(() => {
            refresh();
            toast.show(`Counter sent — ${formatPrice(amount)}`, 'success');
          })
          .catch(() => toast.show('Could not send the counter — try again.', 'error'));
        return;
      }
      counterOffer(offer, amount, viewerId, expiryHours, message);
      refresh();
      toast.show(`Counter sent — ${formatPrice(amount)}`, 'success');
    },
    [toast, viewerId, refresh, conversationId],
  );

  /**
   * Fresh offer on a listing shared into the thread — the buyer-seat
   * "Make offer" path off a listing_share card. Same write the PDP dock
   * runs (POST /listings/:id/offers); conversationId threads it so the
   * created offer lands as a message in this conversation.
   */
  const sendNewOffer = useCallback(
    (listing: Listing, amount: number, expiryHours = 48, message?: string) => {
      if (!viewerId) return;
      if (DATA_MODE === 'live') {
        // The offer only reads as sent once the backend confirms — via
        // the create response or the lookup-by-key recovery inside
        // makeOffer when the response was lost mid-flight.
        let key = offerKeysRef.current.get(listing.id);
        if (!key) {
          key = commerceService.newOfferIdempotencyKey();
          offerKeysRef.current.set(listing.id, key);
        }
        void commerceService
          .makeOffer(listing.id, amount, {
            originalPriceGbp: listing.price,
            expiryHours,
            conversationId,
            idempotencyKey: key,
            ...(message ? { message } : {}),
          })
          .then(() => {
            offerKeysRef.current.delete(listing.id);
            refresh();
            toast.show(`Offer sent — ${formatPrice(amount)}`, 'success');
          })
          .catch((error) =>
            toast.show(
              parseApiError(error, 'Could not send the offer — try again.').message,
              'error',
            ),
          );
        return;
      }
      recordSentOffer(listing, amount, expiryHours, conversationId, message);
      refresh();
      toast.show(`Offer sent — ${formatPrice(amount)}`, 'success');
    },
    [toast, viewerId, refresh, conversationId],
  );

  return { respond, sendCounter, sendNewOffer, viewerId };
}
