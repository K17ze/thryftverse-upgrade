/**
 * Domain outbox drain handler.
 *
 * Extracted verbatim from `src/index.ts` (`processDomainOutboxBatch` and its
 * internal `processDomainOutboxEvent`). Claims a batch of pending domain
 * outbox events and delivers them (notifications + realtime fan-out).
 */
import { z } from 'zod';
import { db } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { publishRealtimeEvent } from '../../lib/realtime.js';
import {
  type DomainOutboxEvent,
  appendDomainEvent,
  claimDomainOutboxBatch,
  completeDomainOutboxEvent,
  failDomainOutboxEvent,
} from '../../lib/domainOutbox.js';
import { evaluatePriceAlertsForListing } from '../../routes/priceAlerts.js';
import { describeReturnCaseNotice, type ReturnCaseStatus } from '../../routes/returns.js';
import { resyncSmartSellPoliciesForListing } from '../../routes/smartSellPolicy.js';
import { formatGbpAmount } from '../../lib/workerHelpers.js';
import { queueUserNotification } from '../../lib/workerRuntime.js';
import { emitOfferChatCard, syncOfferChatCardStatus } from '../../lib/offerChatCards.js';

export type OutboxDrainHandlerDeps = {
  /** Uses shared db singleton + worker runtime helpers. */
};

/**
 * Resolve the notification deep link for an offer lifecycle event.
 *
 * The Offers surface is the actionable home for every offer lifecycle
 * event: when the offer is linked to a chat conversation the thread is the
 * truthful surface (the listing context bar renders live offer state
 * there); when there is no conversation — every offer-to-likers fan-out
 * row, and any offer made outside a thread — the destination is the Offers
 * list, scoped to the listing and opened on the segment that actually
 * contains the row for the recipient. Landing a "the seller sent you a
 * private offer" notification on a product page with no offer affordance
 * dead-ends the buyer's journey; the segment is keyed on authorship so the
 * recipient lands where the row lives (their own send, or their inbox).
 */
export function offerNotificationRoute(input: {
  conversationId: string | null | undefined;
  /** The user this notification is for — the destination is resolved for them. */
  recipientUserId: string;
  /** The other participant — the Chat destination's partner. */
  counterpartyUserId: string;
  listingId: string;
  /** Who authored the offer this event is about (buyer for ordinary offers,
   *  seller for counters and the offer-to-likers fan-out). Decides which
   *  Offers segment contains the row for the recipient. */
  offeredByUserId: string;
}): Record<string, unknown> {
  if (input.conversationId) {
    return {
      screen: 'Chat',
      params: { conversationId: input.conversationId, partnerUserId: input.counterpartyUserId },
    };
  }
  const authoredByRecipient = input.offeredByUserId === input.recipientUserId;
  return {
    screen: 'Offers',
    params: {
      listingId: input.listingId,
      segment: authoredByRecipient ? 'sent' : 'received',
    },
  };
}

/**
 * Resolve who an `offer.cancelled` notification goes to and what it says —
 * the attribution matrix, extracted from the drain branch so it is testable
 * without the worker runtime (the same seam `offerNotificationRoute`
 * established).
 *
 * The actor fields decide everything:
 *  - `cancelledByUserId` — buyer-initiated cancels (the cancel route, and
 *    the create route's superseded-cancel path) notify the SELLER; the
 *    copy names the buyer as the actor. Seller/system cancels (listing
 *    delete / mark-sold, reprice) notify the buyer.
 *  - `offeredByUserId` (+ `source`) — who authored the ended row, and
 *    whether it was the seller's private offer. A seller-authored row is
 *    never called the buyer's offer, and a fan-out/private row is never
 *    called a counter-offer.
 *  - `cancellationReason` — the seller-cancel copy distinguishes a reprice
 *    and a delisted listing from a plain seller withdrawal.
 */
export function resolveOfferCancelledNotice(payload: {
  buyerId: string;
  sellerId: string;
  offerPriceGbp: number;
  offeredByUserId?: string;
  source?: string;
  cancelledByUserId?: string | null;
  cancellationReason?: string;
}): { recipientUserId: string; body: string } {
  const cancelledByBuyer = payload.cancelledByUserId === payload.buyerId;
  const authorIsBuyer = (payload.offeredByUserId ?? payload.buyerId) === payload.buyerId;
  // A fan-out or conversation-targeted row is the seller's private offer —
  // never a counter-offer.
  const sellerMoveNoun = isPrivateOfferSource(payload.source) ? 'private offer' : 'counter-offer';
  const cancelledRecipient = cancelledByBuyer ? payload.sellerId : payload.buyerId;
  const cancelledBody = cancelledByBuyer
    ? (authorIsBuyer
      ? `The buyer withdrew their ${formatGbpAmount(payload.offerPriceGbp)} offer.`
      : `The buyer declined your ${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun}.`)
    : (authorIsBuyer
      ? (payload.cancellationReason === 'listing_terms_changed'
        ? `Your ${formatGbpAmount(payload.offerPriceGbp)} offer was cancelled — the listing's price changed. You can send a new offer on the updated terms.`
        : payload.cancellationReason === 'listing_unavailable'
          ? `Your ${formatGbpAmount(payload.offerPriceGbp)} offer was cancelled — the listing is no longer available.`
          : `Your ${formatGbpAmount(payload.offerPriceGbp)} offer was cancelled by the seller.`)
      : (payload.cancellationReason === 'listing_terms_changed'
        ? `The seller's ${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun} was withdrawn — the listing's price changed.`
        : `The seller withdrew their ${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun}.`));
  return { recipientUserId: cancelledRecipient, body: cancelledBody };
}

/**
 * Resolve the `offer.accepted` notification copy for both participants —
 * the accepted-family counterpart to `resolveOfferCancelledNotice`, on the
 * same authorship seam.
 *
 * The buyer's copy may only claim the offer as theirs when the buyer
 * AUTHORED it. On a seller-authored row (private offer, offer-to-likers
 * fan-out, or a seller counter) the buyer is the one who ACCEPTED — telling
 * them "Your offer was accepted" attributes the proposal to the wrong party
 * on a money-adjacent surface. The seller-authored copy names the seller's
 * offer with the same noun grammar the cancel family uses ('private offer'
 * vs 'counter-offer'); the pre-change fallback (`offeredByUserId` missing)
 * keeps the original copy because every pre-change row was buyer-authored.
 *
 * The seller's copy is agency-neutral ("the buyer completes checkout") and
 * stays true for both authorship directions — it names no offer owner.
 */
export function resolveOfferAcceptedNotice(input: {
  buyerId: string;
  sellerId: string;
  /** The accepted offer's price — `subtotalGbp` on the event. */
  subtotalGbp: number;
  /** Who authored the accepted offer. Missing on pre-change events, all of
   *  which were buyer-authored. */
  offeredByUserId?: string;
  /** The private-offer discriminator ('offer_to_likers' | 'private_offer'). */
  source?: string;
}): { buyerBody: string; sellerBody: string } {
  const authorIsBuyer = (input.offeredByUserId ?? input.buyerId) === input.buyerId;
  const buyerBody = authorIsBuyer
    ? 'Your offer was accepted. Complete checkout before the reservation expires.'
    : (isPrivateOfferSource(input.source)
      ? `You accepted the seller's ${formatGbpAmount(input.subtotalGbp)} private offer. Complete checkout before the reservation expires.`
      : `You accepted the seller's ${formatGbpAmount(input.subtotalGbp)} counter-offer. Complete checkout before the reservation expires.`);
  const sellerBody = 'The item is reserved while the buyer completes checkout.';
  return { buyerBody, sellerBody };
}

const offerLifecyclePayloadSchema = z.object({
  offerId: z.string().min(2),
  listingId: z.string().min(2),
  buyerId: z.string().min(2),
  sellerId: z.string().min(2),
  offerPriceGbp: z.number().nonnegative(),
  conversationId: z.string().nullable().optional(),
  // Who authored the pending offer that this event ended — buyer for the
  // initial offer and buyer counters, seller for seller counters. Missing
  // on pre-change events; those were all buyer-authored.
  offeredByUserId: z.string().min(2).optional(),
  // The private-offer discriminator offer.created carries on seller-authored
  // rows — 'offer_to_likers' for the fan-out, 'private_offer' for a
  // conversation-targeted send; additive on the terminal events so the copy
  // can tell a seller's private offer from a counter-offer. Missing on
  // pre-change events and on ordinary offers.
  source: z.string().optional(),
  // Who performed the cancellation on offer.cancelled — buyer (cancel
  // route) vs seller/system (listing delete, mark-sold). Legacy events
  // lack it; they predate seller-side cancellation visibility.
  cancelledByUserId: z.string().min(2).nullable().optional(),
  cancellationReason: z.string().optional(),
});

/**
 * Is this event about a seller-authored private offer? Both discriminators
 * name the same fact — the seller's own price proposal to a specific buyer:
 * 'offer_to_likers' (the wishlist fan-out) and 'private_offer' (a
 * conversation-targeted send). Every terminal-copy branch names both with
 * the "private offer" noun; calling either a counter-offer is false.
 */
function isPrivateOfferSource(source: string | undefined): boolean {
  return source === 'offer_to_likers' || source === 'private_offer';
}

/**
 * Offer lifecycle events are participant-private — buyer identity, amounts,
 * and order/reservation ids must never land on a public listing topic.
 * `listing:{id}` subscriptions aren't authorized anyway, so those publishes
 * were dead writes; `chat.user:{id}` reaches exactly the two participants
 * and lets the Offers screen refresh in realtime.
 */
function publishOfferEventToParticipants(input: {
  type: string;
  buyerId: string;
  sellerId: string;
  payload: Record<string, unknown>;
}): void {
  for (const userId of [input.buyerId, input.sellerId]) {
    publishRealtimeEvent({
      topic: `chat.user:${userId}`,
      type: input.type,
      payload: input.payload,
    });
  }
}

async function processDomainOutboxEvent(event: DomainOutboxEvent): Promise<void> {
  if (event.eventType === 'listing.price_changed') {
    const payload = z.object({
      listingId: z.string().min(2),
      priceEventId: z.number().int().positive(),
      previousPriceGbp: z.number().nonnegative(),
      newPriceGbp: z.number().nonnegative(),
    }).parse(event.payload);
    await evaluatePriceAlertsForListing({
      db,
      listingId: payload.listingId,
      priceEventId: payload.priceEventId,
      previousPriceGbp: payload.previousPriceGbp,
      newPriceGbp: payload.newPriceGbp,
      queueNotification: queueUserNotification,
    });

    // R35 — material-change invalidation. Every pending offer on the
    // listing was negotiated against the previous price, so a reprice
    // invalidates them all. They are cancelled inside one transaction and
    // each emits the same `offer.cancelled` domain event the lifecycle
    // already drains (notification + participant realtime + in-thread card
    // flip) — no parallel fan-out path. `cancellationReason` is
    // 'listing_terms_changed', distinct from 'listing_unavailable': the
    // listing is still on sale and the buyer may re-offer on the new terms.
    // The deduplication key matches the command service's cancel key, so
    // an offer already cancelled by a terminal transition cannot emit a
    // second event — and this UPDATE only touches 'pending' rows anyway.
    const offerClient = await db.connect();
    try {
      await offerClient.query('BEGIN');
      const cancelledOffers = await offerClient.query<{
        id: string;
        buyer_id: string;
        seller_id: string;
        offer_price_gbp: string;
        conversation_id: string | null;
        offered_by_user_id: string | null;
        /** The fan-out discriminator ('offer_to_likers'); null on ordinary
         *  offers and counters. */
        source: string | null;
      }>(
        `UPDATE listing_offers
            SET status = 'cancelled',
                cancelled_at = NOW(),
                updated_at = NOW()
          WHERE listing_id = $1
            AND status = 'pending'
          RETURNING id, buyer_id, seller_id, offer_price_gbp::text,
                    conversation_id, offered_by_user_id,
                    metadata->>'source' AS source`,
        [payload.listingId],
      );
      for (const cancelledOffer of cancelledOffers.rows) {
        await appendDomainEvent(offerClient, {
          aggregateType: 'offer',
          aggregateId: cancelledOffer.id,
          eventType: 'offer.cancelled',
          actorId: event.actorId,
          correlationId: event.correlationId,
          causationId: event.id,
          deduplicationKey: `offer.cancelled:${cancelledOffer.id}`,
          payload: {
            offerId: cancelledOffer.id,
            listingId: payload.listingId,
            buyerId: cancelledOffer.buyer_id,
            sellerId: cancelledOffer.seller_id,
            offerPriceGbp: Number(cancelledOffer.offer_price_gbp),
            conversationId: cancelledOffer.conversation_id,
            offeredByUserId:
              cancelledOffer.offered_by_user_id ?? cancelledOffer.buyer_id,
            // Additive: the fan-out discriminator so the reprice-cancel copy
            // says "private offer" — not "counter-offer" — for a seller's
            // offer-to-likers row.
            source: cancelledOffer.source ?? undefined,
            // The price change is a seller-authored mutation — attribute
            // the cancellation to the actor so the drain notifies the
            // counterparty (the buyer), not the seller who acted.
            cancelledByUserId: event.actorId ?? cancelledOffer.seller_id,
            cancellationReason: 'listing_terms_changed',
          },
        });
      }
      // A reprice re-anchors the listing's Smart Sell policy in the same
      // transaction: `listing_price_gbp` drives the gradual counter's
      // round-1 anchor and the PATCH floor guard, and a stale snapshot lets
      // automation counter above the new price. A floor the new price
      // breaks pauses the policy (fail-closed) — logged, never silent.
      const policyResync = await resyncSmartSellPoliciesForListing(
        offerClient,
        payload.listingId,
        payload.newPriceGbp,
      );
      if (policyResync.paused.length > 0) {
        logger.warn(
          {
            listingId: payload.listingId,
            newPriceGbp: payload.newPriceGbp,
            paused: policyResync.paused,
          },
          'Smart Sell policy paused — floor no longer fits the repriced listing',
        );
      }
      await offerClient.query('COMMIT');
    } catch (error) {
      try {
        await offerClient.query('ROLLBACK');
      } catch {
        // ignore rollback failure — the connection is reset on release
      }
      throw error;
    } finally {
      offerClient.release();
    }
    return;
  }

  if (event.eventType === 'offer.accepted') {
    const payload = z.object({
      offerId: z.string().min(2),
      listingId: z.string().min(2),
      orderId: z.string().min(2),
      reservationId: z.string().min(2),
      buyerId: z.string().min(2),
      sellerId: z.string().min(2),
      subtotalGbp: z.number().positive(),
      platformChargeGbp: z.number().nonnegative(),
      totalGbp: z.number().positive(),
      reservationExpiresAt: z.string().datetime(),
      // Authorship of the accepted offer (additive): buyer for ordinary
      // offers and buyer counters, seller for seller counters and the
      // private-offer family. Missing on pre-change events, which were all
      // buyer-authored — the copy resolves accordingly.
      offeredByUserId: z.string().min(2).optional(),
      source: z.string().optional(),
    }).parse(event.payload);

    const acceptedNotice = resolveOfferAcceptedNotice({
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      subtotalGbp: payload.subtotalGbp,
      offeredByUserId: payload.offeredByUserId,
      source: payload.source,
    });
    await queueUserNotification({
      userId: payload.buyerId,
      title: 'Offer accepted',
      body: acceptedNotice.buyerBody,
      eventType: 'offer_accepted',
      payload: {
        event: 'offer_accepted',
        offerId: payload.offerId,
        listingId: payload.listingId,
        orderId: payload.orderId,
        reservationId: payload.reservationId,
        expiresAt: payload.reservationExpiresAt,
      },
      route: { screen: 'OrderDetail', params: { orderId: payload.orderId } },
      idempotencyKey: `offer_accepted_buyer_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    await queueUserNotification({
      userId: payload.sellerId,
      title: 'Offer accepted',
      body: acceptedNotice.sellerBody,
      eventType: 'offer_accepted',
      payload: {
        event: 'offer_accepted',
        offerId: payload.offerId,
        listingId: payload.listingId,
        orderId: payload.orderId,
        reservationId: payload.reservationId,
        expiresAt: payload.reservationExpiresAt,
      },
      route: { screen: 'OrderDetail', params: { orderId: payload.orderId } },
      idempotencyKey: `offer_accepted_seller_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.accepted',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload: {
        offerId: payload.offerId,
        listingId: payload.listingId,
        orderId: payload.orderId,
        reservationId: payload.reservationId,
        reservationExpiresAt: payload.reservationExpiresAt,
      },
    });
    // Flip the in-thread offer card to 'accepted' on both devices.
    await syncOfferChatCardStatus({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType === 'offer.countered') {
    const payload = z.object({
      offerId: z.string().min(2),
      parentOfferId: z.string().min(2),
      listingId: z.string().min(2),
      buyerId: z.string().min(2),
      sellerId: z.string().min(2),
      offeredByUserId: z.string().min(2),
      counterRound: z.number().int().positive(),
      offerPriceGbp: z.number().positive(),
      expiresAt: z.string().datetime(),
      conversationId: z.string().nullable().optional(),
    }).parse(event.payload);
    const recipientId = payload.offeredByUserId === payload.buyerId
      ? payload.sellerId
      : payload.buyerId;
    await queueUserNotification({
      userId: recipientId,
      title: 'New counter-offer',
      body: `${formatGbpAmount(payload.offerPriceGbp)} · round ${payload.counterRound}`,
      eventType: 'offer_countered',
      payload: {
        event: 'offer_countered',
        offerId: payload.offerId,
        parentOfferId: payload.parentOfferId,
        listingId: payload.listingId,
        expiresAt: payload.expiresAt,
      },
      route: offerNotificationRoute({
        conversationId: payload.conversationId,
        recipientUserId: recipientId,
        counterpartyUserId: payload.offeredByUserId,
        listingId: payload.listingId,
        offeredByUserId: payload.offeredByUserId,
      }),
      idempotencyKey: `offer_countered_${payload.offerId}_${recipientId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.countered',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload,
    });
    // In-thread offer card for the new counter, authored by the countering
    // party; the parent offer's card flips to 'countered' on both devices.
    await emitOfferChatCard({ offerId: payload.offerId, log: logger });
    await syncOfferChatCardStatus({ offerId: payload.parentOfferId, log: logger });
    return;
  }

  if (event.eventType === 'offer.created') {
    const payload = z.object({
      offerId: z.string().min(2),
      listingId: z.string().min(2),
      buyerId: z.string().min(2),
      sellerId: z.string().min(2),
      amountGbp: z.number().positive(),
      expiresAt: z.string().datetime(),
      counterRound: z.number().int().nonnegative(),
      conversationId: z.string().nullable().optional(),
      // Who authored the offer — buyer for ordinary offers, seller for
      // offer-to-likers fan-out. Missing on pre-change events; those were
      // all buyer-authored.
      offeredByUserId: z.string().min(2).optional(),
      source: z.string().optional(),
    }).parse(event.payload);
    // Buyer-authored offers notify the seller; seller-authored targeted
    // offers (offer-to-likers) notify the buyer — the liker is the one who
    // must respond, and telling the seller "you got an offer" about their
    // own send would be false.
    const sellerAuthored = payload.offeredByUserId === payload.sellerId;
    const recipientId = sellerAuthored ? payload.buyerId : payload.sellerId;
    await queueUserNotification({
      userId: recipientId,
      title: sellerAuthored ? 'Private offer' : 'New offer',
      body: sellerAuthored
        ? `The seller sent you a private offer: ${formatGbpAmount(payload.amountGbp)}.`
        : `${formatGbpAmount(payload.amountGbp)} offered on your listing.`,
      eventType: 'offer_created',
      actorUserId: sellerAuthored ? payload.sellerId : payload.buyerId,
      payload: {
        event: 'offer_created',
        offerId: payload.offerId,
        listingId: payload.listingId,
        buyerId: payload.buyerId,
        amountGbp: payload.amountGbp,
        expiresAt: payload.expiresAt,
      },
      route: offerNotificationRoute({
        conversationId: payload.conversationId,
        recipientUserId: recipientId,
        counterpartyUserId: sellerAuthored ? payload.sellerId : payload.buyerId,
        listingId: payload.listingId,
        // Pre-change events predate the discriminator and were all
        // buyer-authored — the same default the author checks use.
        offeredByUserId: payload.offeredByUserId ?? payload.buyerId,
      }),
      // Buyer-authored keys keep the historical `..._seller_` shape so
      // in-flight dedup is unchanged; seller-authored fan-out keys name the
      // buyer recipient.
      idempotencyKey: `offer_created_${sellerAuthored ? 'buyer' : 'seller'}_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.created',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload: {
        offerId: payload.offerId,
        listingId: payload.listingId,
        buyerId: payload.buyerId,
        amountGbp: payload.amountGbp,
        expiresAt: payload.expiresAt,
      },
    });
    // In-thread offer card: the offer is a durable entity — persist it as a
    // real chat message (not a sender-local echo) so the recipient's card
    // renders with live Accept/Pass/Counter actions.
    await emitOfferChatCard({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType === 'offer.declined') {
    const payload = offerLifecyclePayloadSchema.parse(event.payload);
    // Only the seller may decline — notify the buyer (the counterparty).
    // When the pending offer was the seller's own move, the decline is
    // effectively a withdrawal: copy must not claim it was the buyer's
    // offer — and a fan-out row is a private offer, never a counter-offer.
    const authorIsBuyer = (payload.offeredByUserId ?? payload.buyerId) === payload.buyerId;
    const sellerMoveNoun = isPrivateOfferSource(payload.source) ? 'private offer' : 'counter-offer';
    await queueUserNotification({
      userId: payload.buyerId,
      title: 'Offer declined',
      body: authorIsBuyer
        ? `Your ${formatGbpAmount(payload.offerPriceGbp)} offer was declined by the seller.`
        : `The seller withdrew their ${formatGbpAmount(payload.offerPriceGbp)} ${sellerMoveNoun}.`,
      eventType: 'offer_declined',
      actorUserId: payload.sellerId,
      payload: {
        event: 'offer_declined',
        offerId: payload.offerId,
        listingId: payload.listingId,
      },
      route: offerNotificationRoute({
        conversationId: payload.conversationId,
        recipientUserId: payload.buyerId,
        counterpartyUserId: payload.sellerId,
        listingId: payload.listingId,
        offeredByUserId: payload.offeredByUserId ?? payload.buyerId,
      }),
      idempotencyKey: `offer_declined_buyer_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.declined',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload,
    });
    // Flip the in-thread offer card to 'declined' on both devices.
    await syncOfferChatCardStatus({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType === 'offer.sibling_declined') {
    const payload = offerLifecyclePayloadSchema.extend({
      acceptedOfferId: z.string().min(2),
      orderId: z.string().min(2),
    }).parse(event.payload);
    // Notify the AUTHOR of the losing offer — after counters, that can be
    // the seller whose counter was pending when a different offer won, or
    // the seller whose fan-out private offer lost to a different buyer.
    const siblingAuthorId = payload.offeredByUserId ?? payload.buyerId;
    const siblingAuthorIsBuyer = siblingAuthorId === payload.buyerId;
    const siblingMoveNoun = isPrivateOfferSource(payload.source) ? 'private offer' : 'counter-offer';
    await queueUserNotification({
      userId: siblingAuthorId,
      title: 'Offer declined',
      body: siblingAuthorIsBuyer
        ? 'Another offer on this item was accepted, so your offer was declined.'
        : `Your ${siblingMoveNoun} was declined — another offer on this item was accepted.`,
      eventType: 'offer_declined',
      actorUserId: payload.sellerId,
      payload: {
        event: 'offer_declined',
        offerId: payload.offerId,
        listingId: payload.listingId,
        acceptedOfferId: payload.acceptedOfferId,
        orderId: payload.orderId,
      },
      route: offerNotificationRoute({
        conversationId: payload.conversationId,
        recipientUserId: siblingAuthorId,
        counterpartyUserId: siblingAuthorIsBuyer ? payload.sellerId : payload.buyerId,
        listingId: payload.listingId,
        offeredByUserId: siblingAuthorId,
      }),
      idempotencyKey: `offer_sibling_declined_${siblingAuthorId}_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.sibling_declined',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload,
    });
    // Flip the losing offer's in-thread card to 'declined' on both devices.
    await syncOfferChatCardStatus({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType === 'offer.expired') {
    const payload = offerLifecyclePayloadSchema.extend({
      expiresAt: z.string().datetime(),
    }).parse(event.payload);
    // Expiry has no actor — notify the AUTHOR of the lapsed offer. After
    // counters that can be the seller; telling the buyer "your offer
    // expired" about the seller's counter is false — and a fan-out row is
    // the seller's private offer, never a counter-offer.
    const expiredAuthorId = payload.offeredByUserId ?? payload.buyerId;
    const expiredAuthorIsBuyer = expiredAuthorId === payload.buyerId;
    const expiredMoveNoun = isPrivateOfferSource(payload.source) ? 'private offer' : 'counter-offer';
    await queueUserNotification({
      userId: expiredAuthorId,
      title: 'Offer expired',
      body: expiredAuthorIsBuyer
        ? `Your ${formatGbpAmount(payload.offerPriceGbp)} offer expired without a response.`
        : `Your ${formatGbpAmount(payload.offerPriceGbp)} ${expiredMoveNoun} expired without a response.`,
      eventType: 'offer_expired',
      payload: {
        event: 'offer_expired',
        offerId: payload.offerId,
        listingId: payload.listingId,
        expiresAt: payload.expiresAt,
      },
      route: offerNotificationRoute({
        conversationId: payload.conversationId,
        recipientUserId: expiredAuthorId,
        counterpartyUserId: expiredAuthorIsBuyer ? payload.sellerId : payload.buyerId,
        listingId: payload.listingId,
        offeredByUserId: expiredAuthorId,
      }),
      idempotencyKey: `offer_expired_${expiredAuthorId}_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.expired',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload,
    });
    // Flip the in-thread offer card to 'expired' on both devices.
    await syncOfferChatCardStatus({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType === 'offer.cancelled') {
    const payload = offerLifecyclePayloadSchema.parse(event.payload);
    // Notify the party who did NOT act, with copy that names the actor.
    // Buyer-initiated cancels (the cancel route, and the create route's
    // superseded-cancel path) must reach the SELLER — previously the buyer
    // got a self-notification and the seller heard nothing. Seller/system
    // cancels (listing delete / mark-sold, reprice) reach the buyer.
    const { recipientUserId: cancelledRecipient, body: cancelledBody } =
      resolveOfferCancelledNotice(payload);
    const cancelledByBuyer = payload.cancelledByUserId === payload.buyerId;
    await queueUserNotification({
      userId: cancelledRecipient,
      title: 'Offer cancelled',
      body: cancelledBody,
      eventType: 'offer_cancelled',
      actorUserId: payload.cancelledByUserId ?? undefined,
      payload: {
        event: 'offer_cancelled',
        offerId: payload.offerId,
        listingId: payload.listingId,
      },
      route: offerNotificationRoute({
        conversationId: payload.conversationId,
        recipientUserId: cancelledRecipient,
        counterpartyUserId: cancelledByBuyer ? payload.buyerId : payload.sellerId,
        listingId: payload.listingId,
        offeredByUserId: payload.offeredByUserId ?? payload.buyerId,
      }),
      idempotencyKey: `offer_cancelled_${cancelledRecipient}_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.cancelled',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload,
    });
    // Flip the in-thread offer card to 'cancelled' on both devices.
    await syncOfferChatCardStatus({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType === 'offer.checkout_expired') {
    // An accepted offer's checkout reservation lapsed (or the bound order
    // was cancelled before payment): the deal is dead and the listing is
    // back on sale. Both parties must hear about it — previously the
    // reconcile trigger flipped the offer silently, leaving a stale
    // 'accepted' card in the thread and no notification either way.
    const payload = z.object({
      offerId: z.string().min(2),
      listingId: z.string().min(2),
      orderId: z.string().min(2),
      buyerId: z.string().min(2),
      sellerId: z.string().min(2),
    }).parse(event.payload);
    await queueUserNotification({
      userId: payload.buyerId,
      title: 'Checkout window expired',
      body: 'Your accepted offer lapsed because checkout was not completed in time.',
      eventType: 'offer_expired',
      payload: {
        event: 'offer_checkout_expired',
        offerId: payload.offerId,
        listingId: payload.listingId,
        orderId: payload.orderId,
      },
      route: { screen: 'Offers', params: {} },
      idempotencyKey: `offer_checkout_expired_buyer_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    await queueUserNotification({
      userId: payload.sellerId,
      title: 'Reservation expired',
      body: 'The buyer did not complete checkout. Your listing is back on sale.',
      eventType: 'offer_expired',
      payload: {
        event: 'offer_checkout_expired',
        offerId: payload.offerId,
        listingId: payload.listingId,
        orderId: payload.orderId,
      },
      route: { screen: 'Offers', params: {} },
      idempotencyKey: `offer_checkout_expired_seller_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'offer.checkout_expired',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload,
    });
    // Flip the in-thread offer card off 'accepted' on both devices.
    await syncOfferChatCardStatus({ offerId: payload.offerId, log: logger });
    return;
  }

  if (event.eventType.startsWith('smart_sell_decision.')) {
    // A Smart Sell policy decided on the seller's behalf. The counterparty
    // was already notified by the offer.* lifecycle event emitted alongside
    // (offer.accepted / offer.countered) — this notification is for the
    // SELLER, who must know their automation acted. Without this branch the
    // events dead-lettered and Smart Sell was silent.
    const payload = z.object({
      decisionId: z.string().min(2),
      offerId: z.string().min(2),
      listingId: z.string().min(2),
      buyerId: z.string().min(2),
      sellerId: z.string().min(2),
      decision: z.enum(['accept', 'counter', 'decline', 'escalate']),
      reason: z.string(),
      offerPriceGbp: z.number().positive(),
      counterPriceGbp: z.number().positive().nullable(),
      orderId: z.string().min(2).nullable().optional(),
      conversationId: z.string().nullable().optional(),
    }).parse(event.payload);
    const body = {
      accept: `Smart Sell accepted an offer of ${formatGbpAmount(payload.offerPriceGbp)} — the item is reserved while the buyer checks out.`,
      counter: `Smart Sell countered at ${formatGbpAmount(payload.counterPriceGbp ?? payload.offerPriceGbp)} on your behalf.`,
      escalate: `An offer of ${formatGbpAmount(payload.offerPriceGbp)} is below your floor and needs your response.`,
      decline: `Smart Sell declined an offer of ${formatGbpAmount(payload.offerPriceGbp)}.`,
    }[payload.decision];
    await queueUserNotification({
      userId: payload.sellerId,
      title: 'Smart Sell',
      body,
      eventType: 'smart_sell_decision',
      payload: {
        event: 'smart_sell_decision',
        decisionId: payload.decisionId,
        offerId: payload.offerId,
        listingId: payload.listingId,
        decision: payload.decision,
        orderId: payload.orderId ?? null,
      },
      route: payload.orderId
        ? { screen: 'OrderDetail', params: { orderId: payload.orderId } }
        : offerNotificationRoute({
            conversationId: payload.conversationId,
            recipientUserId: payload.sellerId,
            counterpartyUserId: payload.buyerId,
            listingId: payload.listingId,
            // Smart Sell only ever evaluates offers made TO the seller —
            // the evaluation trigger fires solely from the buyer-authored
            // create route — so the offer this decision acted on is in the
            // seller's received segment.
            offeredByUserId: payload.buyerId,
          }),
      idempotencyKey: `smart_sell_decision_seller_${payload.decisionId}`,
      metadata: { outboxEventId: event.id },
    });
    return;
  }

  if (event.eventType === 'order.created') {
    const payload = z.object({
      orderId: z.string().min(2),
      listingId: z.string().min(2),
      reservationId: z.string().min(2),
      buyerId: z.string().min(2),
      sellerId: z.string().min(2),
      source: z.literal('direct'),
      expiresAt: z.string().datetime(),
      totalGbp: z.number().positive(),
    }).parse(event.payload);
    await queueUserNotification({
      userId: payload.sellerId,
      title: 'Item reserved',
      body: 'A buyer has started checkout. The listing is temporarily reserved.',
      eventType: 'order_created',
      payload: {
        event: 'order_created',
        orderId: payload.orderId,
        listingId: payload.listingId,
        reservationId: payload.reservationId,
        expiresAt: payload.expiresAt,
      },
      route: { screen: 'OrderDetail', params: { orderId: payload.orderId } },
      idempotencyKey: `order_created_seller_${payload.orderId}`,
      metadata: { outboxEventId: event.id },
    });
    publishOfferEventToParticipants({
      type: 'listing.reserved',
      buyerId: payload.buyerId,
      sellerId: payload.sellerId,
      payload: {
        orderId: payload.orderId,
        listingId: payload.listingId,
        reservationId: payload.reservationId,
        expiresAt: payload.expiresAt,
      },
    });
    return;
  }

  if (event.eventType === 'payment.failed') {
    const payload = z.object({
      intentId: z.string().min(2),
      orderId: z.string().min(2),
      buyerId: z.string().min(2),
      status: z.enum(['failed', 'cancelled']),
      failureCode: z.string().nullable().optional(),
    }).parse(event.payload);
    await queueUserNotification({
      userId: payload.buyerId,
      title: payload.status === 'failed' ? 'Payment failed' : 'Payment cancelled',
      body: 'The reservation was released and no completed payment was recorded. A temporary bank authorization may still take time to disappear.',
      eventType: 'payment_failed',
      payload: {
        event: 'payment_failed',
        intentId: payload.intentId,
        orderId: payload.orderId,
        status: payload.status,
        failureCode: payload.failureCode ?? null,
      },
      route: { screen: 'OrderDetail', params: { orderId: payload.orderId } },
      idempotencyKey: `payment_failed_${payload.intentId}`,
      metadata: { outboxEventId: event.id },
    });
    return;
  }

  if (event.eventType === 'content.published') {
    const payload = z.object({
      documentId: z.string().min(2),
      revisionId: z.string().min(2),
      revisionNumber: z.number().int().positive(),
      creatorId: z.string().min(2),
      contentType: z.enum(['look', 'poster', 'story']),
      publishedAt: z.string().datetime(),
    }).parse(event.payload);

    // Content publishes are lifecycle events, not engagement metrics.
    // A publish is not a view/like/save — recording it as an analytics event
    // would inflate engagement counts. The publish itself is tracked via the
    // content tables and the outbox; no analytics event is inserted here.
    logger.info(
      {
        documentId: payload.documentId,
        revisionId: payload.revisionId,
        revisionNumber: payload.revisionNumber,
        creatorId: payload.creatorId,
        contentType: payload.contentType,
        publishedAt: payload.publishedAt,
        outboxEventId: event.id,
      },
      'Content published — no analytics event recorded (lifecycle, not engagement)',
    );
    return;
  }

  if (event.eventType === 'order.fulfilled') {
    const payload = z.object({
      orderId: z.string().min(2),
      sellerId: z.string().min(2),
      listingId: z.string().min(2),
      subtotalGbp: z.number().nonnegative(),
      deliveredAt: z.string().datetime(),
    }).parse(event.payload);

    // Resolve the listing's seller as the creator (not all sellers are
    // creators). The commission and earning entry must be attributed to the
    // actual content owner, not whoever fulfilled the order.
    const listingResult = await db.query<{ seller_id: string }>(
      `SELECT seller_id FROM listings WHERE id = $1 LIMIT 1`,
      [payload.listingId],
    );
    const creatorId = listingResult.rows[0]?.seller_id ?? payload.sellerId;

    // Create an immutable 'earned' entry in the creator earnings ledger.
    // The commission rate is resolved from the active commission_agreements
    // row at fulfillment time. If no agreement exists, the default 10% rate
    // is used (matching the commission_agreements default).
    //
    // The entry starts as 'pending' and becomes 'available' after the
    // buyer-protection window (30 days from delivery). The balance is
    // always a projection over ledger entries — never a mutable total.
    const agreementResult = await db.query<{ id: string; rate: string }>(
      `SELECT id, rate::text FROM commission_agreements
       WHERE creator_id = $1
         AND effective_from <= $2
         AND (effective_to IS NULL OR effective_to > $2)
       ORDER BY effective_from DESC
       LIMIT 1`,
      [creatorId, payload.deliveredAt],
    );

    const rate = agreementResult.rows[0]
      ? parseFloat(agreementResult.rows[0].rate)
      : 0.10;
    const agreementVersion = agreementResult.rows[0]?.id ?? 'default-v1';

    // Amount in minor units (pence). Commission is on gross sale.
    // Use integer-safe math: convert to minor units first, then apply the
    // rate, to avoid floating-point rounding errors on monetary values.
    const subtotalMinor = Math.round(payload.subtotalGbp * 100);
    const amountMinor = Math.round(subtotalMinor * rate);

    const entryId = `ern_${payload.orderId}_${creatorId}`;
    const availableAt = new Date(payload.deliveredAt);
    availableAt.setDate(availableAt.getDate() + 30);

    // ── Attribution: last-touch model ──────────────────────────────
    // Find the most recent content engagement touchpoint for this viewer
    // before the order was placed. This is a simple last-touch attribution:
    // the last content the viewer interacted with before purchasing gets
    // 100% of the credit. Multi-touch and data-driven models can be added
    // later by inserting multiple attribution_decisions with fractional
    // credit_ratio values.
    //
    // We look for view/like/save events in the 24h before the order that
    // reference content by this creator. The touchpoint is recorded in
    // attribution_touchpoints, and an attribution_decision links the
    // earning entry to the touchpoint.
    const attributionWindowStart = new Date(payload.deliveredAt);
    attributionWindowStart.setHours(attributionWindowStart.getHours() - 24);

    const touchpointResult = await db.query<{
      id: string;
      content_id: string;
      content_type: string;
      occurred_at: Date;
    }>(
      `SELECT id, content_id, content_type, occurred_at
       FROM creator_analytics_events_v2
       WHERE creator_id = $1
         AND event_type IN ('view', 'like', 'save', 'product_click')
         AND occurred_at >= $2
         AND occurred_at < $3
       ORDER BY occurred_at DESC
       LIMIT 1`,
      [creatorId, attributionWindowStart.toISOString(), payload.deliveredAt],
    );

    let attributionDecisionId: string | null = null;
    const touchpoint = touchpointResult.rows[0];
    if (touchpoint) {
      // Record the touchpoint in the attribution table
      const touchpointId = `tp_${payload.orderId}_${creatorId}`;
      await db.query(
        `INSERT INTO attribution_touchpoints (
            id, viewer_key, session_id, creator_id, content_id, content_type,
            listing_id, surface, occurred_at
          )
          VALUES ($1, $2, NULL, $3, $4, $5, $6, NULL, $7)
          ON CONFLICT (id) DO NOTHING`,
        [
          touchpointId,
          `order_${payload.orderId}`,
          creatorId,
          touchpoint.content_id,
          touchpoint.content_type,
          payload.listingId,
          touchpoint.occurred_at,
        ],
      );

      // Create the attribution decision — last-touch, 100% credit
      attributionDecisionId = `attr_${payload.orderId}_${creatorId}`;
      await db.query(
        `INSERT INTO attribution_decisions (
            id, order_item_id, model_version, creator_id,
            touchpoint_id, credit_ratio, decided_at
          )
          VALUES ($1, $2, $3, $4, $5, 1.0, NOW())
          ON CONFLICT (id) DO NOTHING`,
        [
          attributionDecisionId,
          payload.orderId,
          'last-touch-v1',
          creatorId,
          touchpointId,
        ],
      );
    }

    await db.query(
      `INSERT INTO creator_earning_entries (
         id, creator_id, order_item_id, attribution_decision_id,
         agreement_version, entry_type, amount_minor, currency,
         status, available_at, related_order_id, description
       )
       VALUES ($1, $2, NULL, $3, $4, 'earned', $5, 'GBP',
               'pending', $6, $7, $8)
       ON CONFLICT (id) DO NOTHING`,
      [
        entryId,
        creatorId,
        attributionDecisionId,
        agreementVersion,
        amountMinor,
        availableAt.toISOString(),
        payload.orderId,
        `Commission on order ${payload.orderId}`,
      ],
    );
    return;
  }

  if (event.eventType === 'order.refunded') {
    const payload = z.object({
      orderId: z.string().min(2),
      refundExecutionId: z.string().min(2),
      refundAmountGbp: z.number().nonnegative(),
      orderTotalGbp: z.number().positive(),
      cumulativeRefundedGbp: z.number().nonnegative(),
      refundedAt: z.string().datetime(),
    }).parse(event.payload);

    // Find the earning this refund claws back. Resolve it by the order it was
    // earned on rather than by a rebuilt `ern_<order>_<seller>` id: the
    // earning above is attributed to the listing's content owner, which is not
    // always the order's seller, and a rebuilt id would silently miss exactly
    // the sales the ledger was written to credit.
    const originalResult = await db.query<{
      id: string;
      creator_id: string;
      agreement_version: string;
      amount_minor: string;
      currency: string;
      status: string;
      available_at: string | null;
    }>(
      `SELECT id, creator_id, agreement_version, amount_minor::text, currency, status,
              available_at::text
         FROM creator_earning_entries
        WHERE related_order_id = $1 AND entry_type = 'earned'
        ORDER BY created_at ASC
        LIMIT 1`,
      [payload.orderId],
    );
    const original = originalResult.rows[0];

    if (!original) {
      // Nothing was ever earned for this order: a refund before fulfilment
      // (the earning is created by order.fulfilled), or a sale from before the
      // earnings ledger existed. There is no commission to take back, and
      // writing one anyway would put money into the ledger that never was.
      logger.info(
        {
          orderId: payload.orderId,
          refundExecutionId: payload.refundExecutionId,
          refundAmountGbp: payload.refundAmountGbp,
          outboxEventId: event.id,
        },
        'Refund settled with no earning entry on the order — no clawback recorded',
      );
      return;
    }

    const originalMinor = Math.abs(Number(original.amount_minor));
    const orderMinor = Math.round(payload.orderTotalGbp * 100);
    const settledMinor = Math.round(payload.cumulativeRefundedGbp * 100);

    // How much of the sale the refunds have undone, applied to the commission
    // that sale produced. Measured against the settled total the refund-card
    // decision uses (routes/refunds.ts), not against this one execution - so a
    // second part refund extends the clawback instead of replacing it. Capped
    // at the commission itself: a fully refunded order takes back the whole
    // earning, never more than was earned.
    const targetMinor = orderMinor > 0
      ? Math.min(originalMinor, Math.round((originalMinor * settledMinor) / orderMinor))
      : originalMinor;

    const reversedResult = await db.query<{ reversed_minor: string }>(
      `SELECT COALESCE(SUM(-amount_minor), 0)::text AS reversed_minor
         FROM creator_earning_entries
        WHERE reversed_entry_id = $1 AND amount_minor < 0`,
      [original.id],
    );
    const alreadyMinor = Math.max(0, Number(reversedResult.rows[0]?.reversed_minor ?? 0));
    const deltaMinor = targetMinor - alreadyMinor;

    if (deltaMinor > 0) {
      // The offsetting leg carries the status of the entry it offsets - the same
      // convention the payout path uses, where a negative 'payout' row sits in
      // the bucket whose sources it drained (routes/creatorAnalytics.ts:1141-1188).
      // Keeping the two rows in the same status is what makes the projection
      // net: a reversal parked in a different status would leave 'available'
      // still holding the full commission, and the payout request - which sums
      // that status - would pay money the buyer already got back.
      // Keyed to the refund execution: a second partial refund on the same
      // order is a second settlement with its own clawback, and a retried
      // event cannot record the same one twice.
      await db.query(
        `INSERT INTO creator_earning_entries (
           id, creator_id, agreement_version, entry_type, amount_minor,
           currency, status, reversed_entry_id, related_order_id, related_refund_id,
           description, created_at, available_at
         )
         VALUES ($1, $2, $3, 'refund_reversal', $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO NOTHING`,
        [
          `rev_${payload.refundExecutionId}`,
          original.creator_id,
          original.agreement_version,
          -deltaMinor,
          original.currency,
          original.status,
          original.id,
          payload.orderId,
          payload.refundExecutionId,
          `Refund reversal for order ${payload.orderId}`,
          payload.refundedAt,
          // The date the offsetting money itself becomes payable (migration
          // 202:129 indexes the ledger by creator, status, available_at). A
          // reversal that becomes usable on a different date from the earning
          // it offsets would net against the wrong figure for a period.
          original.available_at,
        ],
      );
    }

    // When the last of the commission has been taken back, the earning and the
    // legs that took it move to 'reversed' together - one statement, same
    // shape the payout settlement uses (lib/creatorPayoutSettlement.ts:50-64).
    // Left in the source status they would net to a negative bucket; left
    // apart, a fully refunded sale would still offer its commission for
    // payout. A part-refunded order keeps the rest of its commission where it
    // is, with each refund visible as its own leg beside it.
    if (alreadyMinor + deltaMinor >= originalMinor) {
      await db.query(
        `UPDATE creator_earning_entries
            SET status = 'reversed'
          WHERE (id = $1 OR (reversed_entry_id = $1 AND amount_minor < 0))
            AND status <> 'reversed'`,
        [original.id],
      );
    }
    return;
  }

  // A return case moved. The routes write one event per timeline row
  // (routes/returns.ts recordTransition), inside the transaction that moved
  // the case; describeReturnCaseNotice decides who is waiting on the move and
  // what they are told. Recipients are read from the case row, never from the
  // payload, so a notice can only ever reach the case's own buyer and seller.
  if (event.eventType === 'return_case.transitioned') {
    const payload = z.object({
      returnCaseId: z.string().min(2),
      transitionId: z.string().min(2),
      fromStatus: z.string().nullable(),
      toStatus: z.string().min(2),
      actorId: z.string().min(1),
      actorRole: z.string().min(1),
      remedy: z.string().nullable().optional(),
      amountGbp: z.number().nullable().optional(),
      // Present on every transitioned event, non-null only where attachments changed.
      evidenceAdded: z.number().int().min(0).nullable().optional(),
      evidenceRemoved: z.number().int().min(0).nullable().optional(),
    }).parse(event.payload);

    const notice = describeReturnCaseNotice({
      fromStatus: payload.fromStatus as ReturnCaseStatus | null,
      toStatus: payload.toStatus as ReturnCaseStatus,
      actorRole: payload.actorRole,
      remedy: payload.remedy ?? null,
      amountGbp: payload.amountGbp ?? null,
      evidenceChange: payload.evidenceAdded == null && payload.evidenceRemoved == null
        ? null
        : { added: payload.evidenceAdded ?? 0, removed: payload.evidenceRemoved ?? 0 },
    });
    if (!notice) return;

    const caseResult = await db.query<{ order_id: string; buyer_id: string; seller_id: string }>(
      `SELECT order_id, buyer_id, seller_id FROM return_cases WHERE id = $1 LIMIT 1`,
      [payload.returnCaseId],
    );
    const returnCase = caseResult.rows[0];
    // A case that no longer exists has nobody left to tell; completing the
    // event is correct, dead-lettering it would only page someone.
    if (!returnCase) return;

    const recipients = new Set<string>();
    if (notice.audience !== 'seller') recipients.add(returnCase.buyer_id);
    if (notice.audience !== 'buyer') recipients.add(returnCase.seller_id);
    // Whoever made the move is never told about it, whatever role they acted in.
    recipients.delete(payload.actorId);

    for (const userId of recipients) {
      const delivery = {
        userId,
        title: notice.title,
        body: notice.body,
        actorUserId: payload.actorId,
        payload: {
          event: notice.eventType,
          kind: 'return_case',
          returnCaseId: payload.returnCaseId,
          orderId: returnCase.order_id,
          status: payload.toStatus,
          requiresAction: notice.requiresAction,
        },
        // The return case is read and acted on from the order it belongs to
        // (OrderDetail loads it through GET /orders/:orderId/return-case).
        route: { screen: 'OrderDetail', params: { orderId: returnCase.order_id } },
        idempotencyKey: `return_case_${payload.transitionId}_${userId}`,
        metadata: { outboxEventId: event.id, source: 'return_case' },
      };
      // Two literal emits rather than one with a computed type: the
      // notification contract audits every emit site by its eventType literal
      // (__tests__/notificationContract.test.ts), and a computed type would be
      // invisible to it.
      if (notice.eventType === 'resolution_opened') {
        await queueUserNotification({ ...delivery, eventType: 'resolution_opened' });
      } else {
        await queueUserNotification({ ...delivery, eventType: 'resolution_status_changed' });
      }
    }
    publishRealtimeEvent({
      topic: `order:${returnCase.order_id}`,
      type: 'return_case.transitioned',
      payload: {
        returnCaseId: payload.returnCaseId,
        orderId: returnCase.order_id,
        fromStatus: payload.fromStatus,
        toStatus: payload.toStatus,
      },
    });
    return;
  }

  if (event.eventType === 'order.dispatch_extension_proposed') {
    const payload = z.object({
      orderId: z.string().min(2),
      extensionId: z.string().min(2),
      days: z.number().int().positive(),
      proposedShipBy: z.string().datetime(),
      buyerId: z.string().min(2),
    }).parse(event.payload);
    await queueUserNotification({
      userId: payload.buyerId,
      title: 'Dispatch extension requested',
      body: `Seller asked for ${payload.days} more day${payload.days === 1 ? '' : 's'} to dispatch your order. Review and respond.`,
      eventType: 'dispatch_extension_proposed',
      payload: {
        event: 'dispatch_extension_proposed',
        orderId: payload.orderId,
        extensionId: payload.extensionId,
        days: payload.days,
        proposedShipBy: payload.proposedShipBy,
      },
      route: { screen: 'OrderDetail', params: { orderId: payload.orderId } },
      idempotencyKey: `dispatch_extension_proposed_${payload.extensionId}`,
      metadata: { outboxEventId: event.id },
    });
    publishRealtimeEvent({
      topic: `order:${payload.orderId}`,
      type: 'order.dispatch_extension_proposed',
      payload,
    });
    return;
  }

  if (event.eventType === 'order.dispatch_extension_responded') {
    const payload = z.object({
      orderId: z.string().min(2),
      extensionId: z.string().min(2),
      accepted: z.boolean(),
      proposedShipBy: z.string().datetime(),
      sellerId: z.string().min(2),
    }).parse(event.payload);
    await queueUserNotification({
      userId: payload.sellerId,
      title: payload.accepted ? 'Dispatch extension accepted' : 'Dispatch extension declined',
      body: payload.accepted
        ? 'The buyer accepted your dispatch extension. The new ship-by date is now in effect.'
        : 'The buyer declined your dispatch extension. The original ship-by date still applies.',
      eventType: 'dispatch_extension_responded',
      payload: {
        event: 'dispatch_extension_responded',
        orderId: payload.orderId,
        extensionId: payload.extensionId,
        accepted: payload.accepted,
        proposedShipBy: payload.proposedShipBy,
      },
      route: { screen: 'OrderDetail', params: { orderId: payload.orderId } },
      idempotencyKey: `dispatch_extension_responded_${payload.extensionId}`,
      metadata: { outboxEventId: event.id },
    });
    publishRealtimeEvent({
      topic: `order:${payload.orderId}`,
      type: 'order.dispatch_extension_responded',
      payload,
    });
    return;
  }

  // Co-Own price alert crossing — emitted by the alert evaluator worker.
  // Without this branch the event dead-letters after 10 retries and the
  // user is never notified.
  if (event.eventType === 'coown_price_alert_triggered') {
    const payload = z.object({
      alertId: z.string().min(2),
      // SEP20-FIN-12: which activation fired — scopes notification dedup.
      activationSeq: z.number().int().positive().optional(),
      userId: z.string().min(2),
      assetId: z.string().min(2),
      condition: z.enum(['above', 'below']),
      triggerPriceGbpMinor: z.number().nonnegative(),
      currentPriceGbpMinor: z.number().nonnegative(),
      // SEP20-FIN-11: appraisal/reference-mark alerts legitimately carry
      // tradeId: null — the old non-nullable schema rejected the event
      // before delivery and the alert was already marked triggered, so
      // retries never notified.
      tradeId: z.string().nullable().optional(),
      markSource: z.enum(['trade', 'reference']).optional(),
    }).parse(event.payload);

    const direction = payload.condition === 'above' ? 'rose above' : 'fell below';
    // Disclose mark provenance: a settled-trade mark and an appraisal/
    // reference mark are not the same evidence and the copy must not
    // pretend they are.
    const markBasis =
      payload.markSource === 'reference'
        ? 'reference/appraisal price'
        : 'last settled trade';
    await queueUserNotification({
      userId: payload.userId,
      title: 'Price alert triggered',
      body: `A co-own asset you watch ${direction} ${formatGbpAmount(payload.triggerPriceGbpMinor / 100)} — now at ${formatGbpAmount(payload.currentPriceGbpMinor / 100)} (${markBasis}).`,
      eventType: 'coown_price_alert_triggered',
      payload: {
        event: 'coown_price_alert_triggered',
        alertId: payload.alertId,
        activationSeq: payload.activationSeq ?? null,
        assetId: payload.assetId,
        condition: payload.condition,
        triggerPriceGbpMinor: payload.triggerPriceGbpMinor,
        currentPriceGbpMinor: payload.currentPriceGbpMinor,
        tradeId: payload.tradeId ?? null,
        markSource: payload.markSource ?? null,
      },
      route: { screen: 'AssetDetail', params: { assetId: payload.assetId } },
      // Exactly-once per ACTIVATION: a re-armed alert (higher
      // activationSeq) must produce a second delivered notification, while
      // outbox replays of the same trigger still dedup. Legacy events
      // without activationSeq keep the lifetime key so they cannot
      // double-notify against an already-delivered row.
      idempotencyKey: payload.activationSeq != null
        ? `coown_price_alert_notif_${payload.alertId}_${payload.activationSeq}`
        : `coown_price_alert_notif_${payload.alertId}`,
      metadata: { outboxEventId: event.id },
    });
    return;
  }

  // Co-Own DRIP receipt — emitted by the DRIP execution worker after a
  // distribution resolves to reinvested / retained_cash / reinvest_failed.
  if (event.eventType === 'coown_drip_receipt') {
    const payload = z.object({
      distributionId: z.string().min(2),
      userId: z.string().min(2),
      assetId: z.string().min(2),
      outcome: z.enum(['reinvested', 'retained_cash', 'reinvest_failed']),
      tradeId: z.string().nullable().optional(),
      units: z.number().int().nonnegative().optional(),
      unitPriceGbp: z.number().nonnegative().optional(),
      notionalGbp: z.number().nonnegative().optional(),
      amountGbpMinor: z.number().nonnegative().optional(),
      cause: z.string().optional(),
      // SEP20-FIN-14: ledger evidence the worker observed when it decided
      // not to reinvest — lets the copy state the true state.
      spendableUnits: z.number().int().nonnegative().optional(),
      requiredUnits: z.number().int().nonnegative().optional(),
    }).parse(event.payload);

    const title =
      payload.outcome === 'reinvested'
        ? 'Distribution reinvested'
        : payload.outcome === 'retained_cash'
          ? 'Distribution not reinvested'
          : 'Reinvestment could not complete';
    // SEP20-FIN-14: 'retained_cash' means the reinvestment was skipped —
    // the worker verified the spendable balance was short and bought no
    // units. It did NOT verify a cash credit landed anywhere, so the copy
    // must not claim "paid as cash" or "stays in your balance as cash".
    const body =
      payload.outcome === 'reinvested'
        ? `Your distribution bought ${payload.units ?? 0} unit${payload.units === 1 ? '' : 's'}${payload.unitPriceGbp ? ` at ${formatGbpAmount(payload.unitPriceGbp)}` : ''}.`
        : payload.outcome === 'retained_cash'
          ? 'Automatic reinvestment was skipped because your available 1ZE balance was too low at the time it ran. No units were purchased — any cash already in your balance is unchanged.'
          : 'Automatic reinvestment failed. Your distribution was not reinvested — you can reinvest manually.';

    await queueUserNotification({
      userId: payload.userId,
      title,
      body,
      eventType: 'coown_drip_receipt',
      payload: {
        event: 'coown_drip_receipt',
        distributionId: payload.distributionId,
        assetId: payload.assetId,
        outcome: payload.outcome,
        tradeId: payload.tradeId ?? null,
        cause: payload.cause ?? null,
        spendableUnits: payload.spendableUnits ?? null,
        requiredUnits: payload.requiredUnits ?? null,
      },
      route: { screen: 'AssetDetail', params: { assetId: payload.assetId } },
      idempotencyKey: `coown_drip_receipt_${payload.distributionId}`,
      metadata: { outboxEventId: event.id },
    });
    return;
  }

  // ── Co-Own order lifecycle (parity C2) ──────────────────────────────
  // Emitted by the order place/cancel paths (coOwn.ts) and the expiry
  // sweep (coOwnOrderExpiryHandler.ts). Every variant notifies the order
  // owner — payload.userId, with actorId as the fallback for the sweep's
  // original payload shape which predates the userId field.
  if (event.eventType.startsWith('coown.order.')) {
    const payload = z.object({
      assetId: z.string().min(2),
      orderId: z.union([z.string(), z.number()]),
      userId: z.string().min(2).optional(),
      side: z.enum(['buy', 'sell']).optional(),
      filledUnits: z.number().int().nonnegative().optional(),
      totalFilledUnits: z.number().int().nonnegative().optional(),
      remainingUnits: z.number().int().nonnegative().optional(),
      cancelledUnits: z.number().int().nonnegative().optional(),
      expiredQuantity: z.number().int().nonnegative().optional(),
      unitPriceGbp: z.number().nonnegative().optional(),
      notionalGbp: z.number().nonnegative().optional(),
      reason: z.string().nullable().optional(),
    }).parse(event.payload);

    const notifyUserId = payload.userId ?? event.actorId;
    if (!notifyUserId) return; // No deliverable target — complete, don't retry.

    const orderIdText = String(payload.orderId);
    const sideWord = payload.side === 'sell' ? 'sell' : 'buy';
    const unitWord = (n: number) => `${n} unit${n === 1 ? '' : 's'}`;

    let title: string;
    let body: string;
    let idemSuffix: string;
    switch (event.eventType) {
      case 'coown.order.filled':
        title = 'Order filled';
        body = `Your ${sideWord} order filled ${unitWord(payload.filledUnits ?? payload.totalFilledUnits ?? 0)}` +
          `${payload.notionalGbp ? ` for ${formatGbpAmount(payload.notionalGbp)}` : ''}.`;
        idemSuffix = 'filled';
        break;
      case 'coown.order.partially_filled':
        title = 'Order partially filled';
        body = `Your ${sideWord} order partially filled — ${unitWord(payload.filledUnits ?? 0)} executed, ` +
          `${unitWord(payload.remainingUnits ?? 0)} still resting.`;
        idemSuffix = 'partial';
        break;
      case 'coown.order.cancelled':
        title = 'Order cancelled';
        body = `Your ${sideWord} order was cancelled — ${unitWord(payload.cancelledUnits ?? payload.remainingUnits ?? 0)} released back to your balance.`;
        idemSuffix = 'cancelled';
        break;
      case 'coown.order.expired':
        title = 'Order expired';
        body = `Your ${sideWord} order expired — ${unitWord(payload.expiredQuantity ?? payload.remainingUnits ?? 0)} released back to your balance.`;
        idemSuffix = 'expired';
        break;
      case 'coown.order.rejected':
        title = 'Order rejected';
        body = 'Your order was rejected — the market moved past your protection price, so nothing was filled.';
        idemSuffix = 'rejected';
        break;
      default:
        throw new Error(`Unsupported co-own order event: ${event.eventType}`);
    }

    const orderNotification = {
      userId: notifyUserId,
      title,
      body,
      payload: {
        event: event.eventType,
        assetId: payload.assetId,
        orderId: payload.orderId,
        side: payload.side ?? null,
        filledUnits: payload.filledUnits ?? null,
        remainingUnits: payload.remainingUnits ?? null,
        reason: payload.reason ?? null,
      },
      route: { screen: 'AssetDetail', params: { assetId: payload.assetId } },
      // One notification per terminal/first-partial state per order — the
      // emitter dedup keys use the same strings, so outbox replays and
      // drain retries can never double-deliver.
      idempotencyKey: `coown_order_${idemSuffix}_${orderIdText}`,
      metadata: { outboxEventId: event.id },
    };
    if (event.eventType === 'coown.order.filled') {
      await queueUserNotification({ ...orderNotification, eventType: 'coown_order_filled' });
    } else if (event.eventType === 'coown.order.partially_filled') {
      await queueUserNotification({ ...orderNotification, eventType: 'coown_order_partially_filled' });
    } else if (event.eventType === 'coown.order.cancelled') {
      await queueUserNotification({ ...orderNotification, eventType: 'coown_order_cancelled' });
    } else if (event.eventType === 'coown.order.expired') {
      await queueUserNotification({ ...orderNotification, eventType: 'coown_order_expired' });
    } else {
      await queueUserNotification({ ...orderNotification, eventType: 'coown_order_rejected' });
    }
    return;
  }

  // ── Co-Own syndicate lifecycle (parity C1/C11) ──────────────────────
  // funded / executed / dissolved fan out to every pool member; the
  // per-member idempotency key makes the fan-out exactly-once per member.
  if (
    event.eventType === 'coown.syndicate.funded' ||
    event.eventType === 'coown.syndicate.executed' ||
    event.eventType === 'coown.syndicate.dissolved'
  ) {
    const payload = z.object({
      syndicateId: z.string().min(2),
      assetId: z.string().min(2),
      name: z.string().optional(),
      reason: z.string().optional(),
      executionDeadline: z.string().nullable().optional(),
      allocations: z.array(z.object({
        userId: z.string().min(2),
        units: z.number().int().nonnegative(),
      })).optional(),
      refunds: z.array(z.object({
        userId: z.string().min(2),
        amountGbp: z.number().nonnegative(),
        units: z.number().int().nonnegative(),
      })).optional(),
    }).parse(event.payload);

    const memberRows = await db.query<{ user_id: string }>(
      `SELECT user_id FROM coown_syndicate_members WHERE syndicate_id = $1`,
      [payload.syndicateId],
    );
    const allocationByUser = new Map(
      (payload.allocations ?? []).map((a) => [a.userId, a.units] as const),
    );
    const refundByUser = new Map(
      (payload.refunds ?? []).map((r) => [r.userId, r] as const),
    );
    const poolName = payload.name ? ` "${payload.name}"` : '';

    for (const member of memberRows.rows) {
      let title: string;
      let body: string;
      if (event.eventType === 'coown.syndicate.funded') {
        title = 'Pool fully funded';
        body = `The co-own pool${poolName} reached its funding target — the organizer can now execute the pooled buy.` +
          (payload.executionDeadline
            ? ` If it isn't executed by ${new Date(payload.executionDeadline).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, every commitment is refunded automatically.`
            : '');
      } else if (event.eventType === 'coown.syndicate.executed') {
        const units = allocationByUser.get(member.user_id) ?? 0;
        title = 'Pooled buy executed';
        body = units > 0
          ? `The co-own pool${poolName} executed its pooled buy — you received ${units} unit${units === 1 ? '' : 's'} of the asset.`
          : `The co-own pool${poolName} executed its pooled buy — units were allocated pro-rata to members.`;
      } else {
        const refund = refundByUser.get(member.user_id);
        title = 'Pool dissolved — commitment refunded';
        body = refund && refund.amountGbp > 0
          ? `The co-own pool${poolName} was dissolved (${payload.reason === 'deadline' ? 'deadline reached' : 'closed by the organizer'}) — your commitment of ${formatGbpAmount(refund.amountGbp)} was returned to your balance.`
          : `The co-own pool${poolName} was dissolved — any commitment you held was returned to your balance.`;
      }

      const syndicateNotification = {
        userId: member.user_id,
        title,
        body,
        payload: {
          event: event.eventType,
          syndicateId: payload.syndicateId,
          assetId: payload.assetId,
          allocatedUnits: allocationByUser.get(member.user_id) ?? null,
          refundedAmountGbp: refundByUser.get(member.user_id)?.amountGbp ?? null,
        },
        route: { screen: 'CoOwnHub' },
        idempotencyKey: `coown_syn_${event.eventType === 'coown.syndicate.funded' ? 'funded' : event.eventType === 'coown.syndicate.executed' ? 'executed' : 'dissolved'}_${payload.syndicateId}_${member.user_id}`,
        metadata: { outboxEventId: event.id },
      };
      if (event.eventType === 'coown.syndicate.funded') {
        await queueUserNotification({ ...syndicateNotification, eventType: 'coown_syndicate_funded' });
      } else if (event.eventType === 'coown.syndicate.executed') {
        await queueUserNotification({ ...syndicateNotification, eventType: 'coown_syndicate_executed' });
      } else {
        await queueUserNotification({ ...syndicateNotification, eventType: 'coown_syndicate_dissolved' });
      }
    }
    return;
  }

  // ── Co-Own buyout lifecycle (parity C6) ─────────────────────────────
  // opened fans out to current holders (excluding the bidder); expired and
  // settled notify the bidder.
  if (
    event.eventType === 'coown.buyout.opened' ||
    event.eventType === 'coown.buyout.expired' ||
    event.eventType === 'coown.buyout.settled'
  ) {
    const payload = z.object({
      offerId: z.string().min(2),
      assetId: z.string().min(2),
      bidderUserId: z.string().min(2),
      acceptedUnits: z.number().int().nonnegative().optional(),
      targetUnits: z.number().int().nonnegative().optional(),
      offerPriceGbp: z.number().nonnegative().optional(),
    }).parse(event.payload);

    const assetRow = await db.query<{ title: string }>(
      `SELECT title FROM coOwn_assets WHERE id = $1 LIMIT 1`,
      [payload.assetId],
    );
    const assetTitle = assetRow.rows[0]?.title ?? 'a co-own asset';

    if (event.eventType === 'coown.buyout.opened') {
      const holderRows = await db.query<{ user_id: string }>(
        `SELECT user_id FROM coOwn_holdings
         WHERE asset_id = $1 AND units_owned > 0 AND user_id <> $2`,
        [payload.assetId, payload.bidderUserId],
      );
      for (const holder of holderRows.rows) {
        await queueUserNotification({
          userId: holder.user_id,
          title: 'Buyout offer on your asset',
          body: `Someone offered ${payload.offerPriceGbp ? `${formatGbpAmount(payload.offerPriceGbp)} per unit` : 'a buyout price'} for up to ${payload.targetUnits ?? '?'} units of ${assetTitle}. You can accept from the asset page before it expires.`,
          eventType: 'coown_buyout_opened',
          payload: {
            event: 'coown.buyout.opened',
            offerId: payload.offerId,
            assetId: payload.assetId,
            offerPriceGbp: payload.offerPriceGbp ?? null,
            targetUnits: payload.targetUnits ?? null,
          },
          route: { screen: 'AssetDetail', params: { assetId: payload.assetId } },
          idempotencyKey: `coown_buyout_opened_${payload.offerId}_${holder.user_id}`,
          metadata: { outboxEventId: event.id },
        });
      }
      return;
    }

    // expired / settled → notify the bidder.
    const isSettled = event.eventType === 'coown.buyout.settled';
    const buyoutNotification = {
      userId: payload.bidderUserId,
      title: isSettled ? 'Buyout offer fully accepted' : 'Buyout offer expired',
      body: isSettled
        ? `Your buyout offer on ${assetTitle} was fully accepted — the units are being transferred to you.`
        : `Your buyout offer on ${assetTitle} expired${payload.acceptedUnits ? ` after ${payload.acceptedUnits} of ${payload.targetUnits ?? '?'} units were accepted` : ' with no acceptances'}.`,
      payload: {
        event: event.eventType,
        offerId: payload.offerId,
        assetId: payload.assetId,
        acceptedUnits: payload.acceptedUnits ?? null,
        targetUnits: payload.targetUnits ?? null,
      },
      route: { screen: 'AssetDetail', params: { assetId: payload.assetId } },
      idempotencyKey: `coown_buyout_${isSettled ? 'settled' : 'expired'}_${payload.offerId}`,
      metadata: { outboxEventId: event.id },
    };
    if (isSettled) {
      await queueUserNotification({ ...buyoutNotification, eventType: 'coown_buyout_settled' });
    } else {
      await queueUserNotification({ ...buyoutNotification, eventType: 'coown_buyout_expired' });
    }
    return;
  }

  throw new Error(`Unsupported domain outbox event: ${event.eventType}`);
}

export async function processDomainOutboxBatch(): Promise<number> {
  const events = await claimDomainOutboxBatch(db, 50);
  for (const event of events) {
    try {
      await processDomainOutboxEvent(event);
      await completeDomainOutboxEvent(db, event.id);
    } catch (error) {
      await failDomainOutboxEvent(db, event.id, error);
      logger.error(
        { err: error, outboxEventId: event.id, eventType: event.eventType },
        'Domain outbox delivery failed',
      );
    }
  }
  return events.length;
}
