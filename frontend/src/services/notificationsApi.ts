import { fetchJson } from '../lib/apiClient';
import type {
  ListNotificationDevicesResponse,
  NotificationActorRef,
  NotificationAttentionLevel,
  NotificationDevice,
  NotificationEvent,
  NotificationEventType,
  NotificationEventV2,
  NotificationEventsResponse,
  NotificationObjectRef,
  NotificationPreferencesResponse,
  NotificationPreferencesUpdate,
  NotificationPreviewPolicy,
  NotificationPriority,
  NotificationQuietHoursPatch,
  NotificationRoute,
  NotificationRouteAction,
  NotificationSemanticRole,
  NotificationUnreadCountResponse,
  PushPlatform,
  PushProvider,
  RegisterNotificationDeviceInput,
  RegisterNotificationDeviceResponse,
} from '../../../packages/contracts/notifications';

// The notification wire contract lives in packages/contracts/notifications —
// re-exported here so existing imports keep working while the canonical
// types are the single source of truth (backend routes/notifications.ts +
// lib/notificationEventRegistry.ts).
export type {
  ListNotificationDevicesResponse,
  NotificationActorRef,
  NotificationAttentionLevel,
  NotificationDevice,
  ListedNotificationDevice,
  NotificationEvent,
  NotificationEventType,
  NotificationEventV2,
  NotificationEventsResponse,
  NotificationObjectRef,
  NotificationPreferencesResponse,
  NotificationPreferencesUpdate,
  NotificationPreviewPolicy,
  NotificationPriority,
  NotificationQuietHoursPatch,
  NotificationRoute,
  NotificationRouteAction,
  NotificationSemanticRole,
  NotificationUnreadCountResponse,
  PushPlatform,
  PushProvider,
  RegisterNotificationDeviceInput,
  RegisterNotificationDeviceResponse,
} from '../../../packages/contracts/notifications';

/**
 * Route-contract inline action (RN-report G2). A notification route may carry
 * `actions[]` describing verbs the recipient can take without opening the
 * destination first. Two honest kinds exist:
 *
 * - `navigate` (default): deep-link — optionally to a different target than
 *   the row's primary route (e.g. a bid sheet rather than the auction page).
 * - `dispatch_extension_respond`: a real mutation — POST
 *   /orders/:id/dispatch-extension/respond with accept true/false. Only
 *   emitted for dispatch_extension_proposed events whose payload carries
 *   orderId + extensionId.
 *
 * Anything else is deliberately absent: offer accept/decline lives in the
 * offer chat card (it can counter-offer), and dispatch needs the fulfilment
 * form — those stay navigation actions, never fabricated inline mutations.
 */

interface NotificationEventRegistryEntry {
  semanticRole: NotificationSemanticRole;
  attention: NotificationAttentionLevel;
  requiresAction: boolean;
  aggregationTemplate: (payload: Record<string, unknown>) => string | null;
  objectExtractor: (payload: Record<string, unknown>) => NotificationObjectRef | undefined;
}

function payloadString(payload: Record<string, unknown>, key: string): string | undefined {
  const v = payload[key];
  return typeof v === 'string' && v.trim() ? v : undefined;
}

function payloadNumber(payload: Record<string, unknown>, key: string): number | undefined {
  const v = payload[key];
  return typeof v === 'number' ? v : undefined;
}

/** Extract a listing object reference from common payload shapes. */
function listingObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const listingId = payloadString(payload, 'listingId');
  if (listingId) {
    return {
      type: 'listing',
      id: listingId,
      label: payloadString(payload, 'listingTitle') ?? payloadString(payload, 'itemTitle'),
      imageUrl: payloadString(payload, 'listingImageUrl') ?? payloadString(payload, 'imageUrl'),
    };
  }
  return undefined;
}

/** Extract an order object reference from common payload shapes. */
function orderObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const orderId = payloadString(payload, 'orderId');
  if (orderId) {
    return {
      type: 'order',
      id: orderId,
      label: payloadString(payload, 'orderNumber') ?? payloadString(payload, 'orderLabel'),
      imageUrl: payloadString(payload, 'itemImageUrl'),
    };
  }
  return undefined;
}

/** Extract an auction object reference from common payload shapes. */
function auctionObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const auctionId = payloadString(payload, 'auctionId');
  if (auctionId) {
    return {
      type: 'auction',
      id: auctionId,
      label: payloadString(payload, 'auctionTitle') ?? payloadString(payload, 'itemTitle'),
      imageUrl: payloadString(payload, 'auctionImageUrl') ?? payloadString(payload, 'imageUrl'),
    };
  }
  return undefined;
}

/** Extract a look object reference from common payload shapes. */
function lookObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const lookId = payloadString(payload, 'lookId');
  if (lookId) {
    return {
      type: 'look',
      id: lookId,
      label: payloadString(payload, 'lookTitle'),
      // 'lookImage' is the key the look-comment emitter (and the backend
      // registry's getLookObject) write; 'lookImageUrl' is the older shape.
      imageUrl: payloadString(payload, 'lookImage') ?? payloadString(payload, 'lookImageUrl'),
    };
  }
  // Fall back to listing if the payload only carries a listingId (legacy).
  return listingObjectExtractor(payload);
}

/** Extract a conversation object reference from common payload shapes. */
function conversationObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const conversationId = payloadString(payload, 'conversationId');
  if (conversationId) {
    return {
      type: 'conversation',
      id: conversationId,
      label: payloadString(payload, 'conversationLabel'),
    };
  }
  return undefined;
}

/** Extract a wallet object reference from common payload shapes. */
function walletObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  // Wallet events don't always carry an id; use a sentinel so the row can
  // still present a structured object type.
  const hasWallet = payloadString(payload, 'payoutId') || payloadString(payload, 'refundId') || payloadString(payload, 'walletId');
  if (hasWallet) {
    return {
      type: 'wallet',
      id: (payloadString(payload, 'payoutId') ?? payloadString(payload, 'refundId') ?? payloadString(payload, 'walletId'))!,
      label: payloadString(payload, 'amountLabel'),
    };
  }
  return undefined;
}

/** Extract a poster object reference from common payload shapes. */
function posterObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const posterId = payloadString(payload, 'posterId');
  if (posterId) {
    return {
      type: 'poster',
      id: posterId,
      label: payloadString(payload, 'posterTitle'),
      imageUrl: payloadString(payload, 'posterImageUrl'),
    };
  }
  return undefined;
}

/** Extract a live-session object reference (mirrors backend getLiveSessionObject). */
function liveSessionObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const sessionId = payloadString(payload, 'sessionId') ?? payloadString(payload, 'roomId');
  if (sessionId) {
    return {
      type: 'live_session',
      id: sessionId,
      label: payloadString(payload, 'sessionTitle') ?? payloadString(payload, 'title'),
      imageUrl: payloadString(payload, 'thumbnailUrl') ?? payloadString(payload, 'hostAvatarUrl'),
    };
  }
  return undefined;
}

/** Extract a creator-document object reference (scheduled publication events). */
function documentObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const documentId = payloadString(payload, 'documentId');
  if (documentId) {
    return {
      type: 'poster',
      id: documentId,
      label: payloadString(payload, 'documentTitle') ?? payloadString(payload, 'title'),
    };
  }
  return undefined;
}

/** Extract a support-case reference as a conversation object. */
function supportCaseObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const caseId = payloadString(payload, 'caseId');
  if (caseId) {
    return {
      type: 'conversation',
      id: caseId,
      label: payloadString(payload, 'caseSubject') ?? payloadString(payload, 'subject'),
    };
  }
  return undefined;
}

/** Extract a review reference — routed to the order, keyed by review id. */
function reviewObjectExtractor(payload: Record<string, unknown>): NotificationObjectRef | undefined {
  const reviewId = payloadString(payload, 'reviewId');
  if (reviewId) {
    return {
      type: 'order',
      id: payloadString(payload, 'orderId') ?? reviewId,
      label: payloadString(payload, 'orderShortId') ?? payloadString(payload, 'listingTitle'),
    };
  }
  return listingObjectExtractor(payload);
}

/** No aggregation — each event stands alone. */
/**
 * Look-comment aggregation: one key per (look, commenter) — mirrors the
 * backend registry's lookCommentAggregation and the emitter's windowed
 * per-(look, actor) idempotency key. The payload carries actorUserId.
 */
function lookCommentAggregation(payload: Record<string, unknown>): string | null {
  const lookId = payloadString(payload, 'lookId');
  const actorId = payloadString(payload, 'actorUserId');
  if (!lookId || !actorId) return null;
  return `look:${lookId}:actor:${actorId}`;
}

function noAggregation(): null {
  return null;
}

/** Aggregate by listing id within a semantic role. */
function listingAggregation(payload: Record<string, unknown>): string | null {
  const listingId = payloadString(payload, 'listingId');
  return listingId ?? null;
}

/** Aggregate by auction id within a semantic role. */
function auctionAggregation(payload: Record<string, unknown>): string | null {
  const auctionId = payloadString(payload, 'auctionId');
  return auctionId ?? null;
}

/** Aggregate by order id within a semantic role. */
function orderAggregation(payload: Record<string, unknown>): string | null {
  const orderId = payloadString(payload, 'orderId');
  return orderId ?? null;
}

/** Aggregate by look id within a semantic role. */
function lookAggregation(payload: Record<string, unknown>): string | null {
  const lookId = payloadString(payload, 'lookId');
  return lookId ?? null;
}

/** Aggregate by conversation id within a semantic role. */
function conversationAggregation(payload: Record<string, unknown>): string | null {
  const conversationId = payloadString(payload, 'conversationId');
  return conversationId ?? null;
}

/** Aggregate by offer id within a semantic role. */
function offerAggregation(payload: Record<string, unknown>): string | null {
  const offerId = payloadString(payload, 'offerId');
  return offerId ?? null;
}

/** Aggregate by support case id. */
function caseAggregation(payload: Record<string, unknown>): string | null {
  const caseId = payloadString(payload, 'caseId');
  return caseId ?? null;
}

/** Aggregate by creator document id (scheduled publication events). */
function documentAggregation(payload: Record<string, unknown>): string | null {
  const documentId = payloadString(payload, 'documentId');
  return documentId ?? null;
}

/** Aggregate by live session id (mirrors backend liveSessionAggregation). */
function liveSessionAggregation(payload: Record<string, unknown>): string | null {
  const sessionId = payloadString(payload, 'sessionId') ?? payloadString(payload, 'roomId');
  return sessionId ?? null;
}

/** Aggregate by review id. */
function reviewAggregation(payload: Record<string, unknown>): string | null {
  const reviewId = payloadString(payload, 'reviewId');
  return reviewId ?? null;
}

/** Co-own asset-scoped events aggregate per asset — mirrors the backend `coown:<assetId>` key. */
function coownAssetAggregation(payload: Record<string, unknown>): string | null {
  const id = payloadString(payload, 'assetId');
  return id ? `coown:${id}` : null;
}

/** Co-own syndicate lifecycle events aggregate per syndicate — mirrors the backend `coown_syndicate:<id>` key. */
function coownSyndicateAggregation(payload: Record<string, unknown>): string | null {
  const id = payloadString(payload, 'syndicateId');
  return id ? `coown_syndicate:${id}` : null;
}

/**
 * Notification Event Registry — the single source of truth for semantic
 * role, attention level, action requirement, aggregation key, and object
 * reference extraction. Category is NEVER derived from title/body text.
 */
export const NotificationEventRegistry: Record<NotificationEventType, NotificationEventRegistryEntry> = {
  order_created: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_paid: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_cancelled: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_dispatched: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_in_transit: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_out_for_delivery: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_delivered: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_refunded: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_dispatch_sla_breach: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  // Carrier-reported parcel failures while escrow is held — 'important'
  // rather than 'action': the buyer cannot fix it, but silence would read
  // as "still on the way". Mirrors the backend registry.
  order_delivery_failed: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_parcel_lost: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_parcel_damaged: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  // VerificationRecord lifecycle — a verdict lands on the party-visible QC
  // report; decision_required opens the buyer's 72h decision window, which
  // is why it is the one action-gated verification event (mirrors backend).
  order_verification_verdict: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_verification_decision_required: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_verification_sla_breached: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  order_verification_refund_initiated: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  resolution_opened: {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: (payload) => {
      const ticketId = payloadString(payload, 'ticketId');
      if (ticketId) {
        return { type: 'conversation', id: ticketId, label: payloadString(payload, 'ticketSubject') };
      }
      return undefined;
    },
  },
  resolution_status_changed: {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: (payload) => {
      const ticketId = payloadString(payload, 'ticketId');
      if (ticketId) {
        return { type: 'conversation', id: ticketId, label: payloadString(payload, 'ticketSubject') };
      }
      return undefined;
    },
  },
  review_received: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: listingObjectExtractor,
  },
  chat_message: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: conversationAggregation,
    objectExtractor: conversationObjectExtractor,
  },
  payout_processed: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: walletObjectExtractor,
  },
  refund_completed: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: walletObjectExtractor,
  },
  auction_outbid: {
    semanticRole: 'auction',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  auction_won: {
    semanticRole: 'auction',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  auction_ending_soon: {
    semanticRole: 'auction',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // Offer lifecycle — emitted by the domain outbox drain (offer.* events).
  // Created/countered/accepted all demand a response (accept/decline, or
  // complete checkout before the reservation expires); the terminal states
  // are informational only. Mirrored from the backend registry.
  offer_created: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  offer_countered: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  offer_accepted: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: offerAggregation,
    objectExtractor: orderObjectExtractor,
  },
  offer_declined: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  offer_expired: {
    semanticRole: 'commerce',
    // Mirrors backend 'info': an expired offer is informational — the
    // seller cannot act on it after the deadline.
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  offer_cancelled: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // Smart Sell automation acted on the seller's behalf (auto-accept or
  // auto-counter) — the seller must see that their policy fired.
  smart_sell_decision: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // The seller shared one of their coupons with a listing's likers — a perk,
  // not a demand: the recipient may use the code but owes no response
  // (mirrors the backend registry: commerce / important / no action).
  coupon_blast: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // A new bid landed on the seller's auction — informational demand signal
  // for the seller (mirrors backend 'info'; nothing to act on).
  auction_bid: {
    semanticRole: 'auction',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // An absentee commitment landed on a scheduled lot — seller-facing demand
  // signal, nothing to act on (mirrors the backend registry).
  auction_prebid: {
    semanticRole: 'auction',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // A bid left the ledger (bidder retraction, seller bid-cancel, or a
  // newly-exposed leader being told) — informational, no action owed.
  auction_bid_retracted: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // Terminal/seller-side auction lifecycle — mirrored from the backend
  // registry (all informational: no actionable CTA on a dead or settled
  // auction). Previously absent from the union → these events fell back to
  // 'generic' and never surfaced under the auction filter.
  auction_cancelled: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  auction_reserve_not_met: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  auction_sold_awaiting_payment: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  auction_payment_expired: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  auction_sold: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // G-05: a scheduled lot's starts_at passed — "Notify me" watchers are told
  // it is open for bidding. Actionable: the whole point is to bid now.
  // Mirrors the backend registry.
  auction_started: {
    semanticRole: 'auction',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // G-04: the auction sold and this bidder did not win — informational,
  // the result is final once the winner's payment lands.
  auction_lost: {
    semanticRole: 'auction',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: auctionObjectExtractor,
  },
  // Seller responded to a review / moderation action taken on a review.
  review_response_received: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: reviewAggregation,
    objectExtractor: reviewObjectExtractor,
  },
  review_moderated: {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: reviewAggregation,
    objectExtractor: reviewObjectExtractor,
  },
  // Payment capture failed — reservation released, no charge completed.
  payment_failed: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  // Dispatch extension lifecycle — proposed demands a buyer response;
  // responded is the seller-facing outcome.
  dispatch_extension_proposed: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  dispatch_extension_responded: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  // A buyer opened an item-not-received case against the seller's order. The
  // backend registers it as an order event and routes it to OrderDetail
  // because the seller's surface is the order itself — no seller case inbox
  // exists (backend routes/support.ts). The mirror has to carry the same
  // semantics or a cached row resolves through 'generic': system role,
  // informational, no action owed, and absent from the Orders filter — the
  // one response the seller owes disappears from the app.
  support_case_opened: {
    semanticRole: 'commerce',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: orderObjectExtractor,
  },
  // Creator scheduled-publication lifecycle — success is informational;
  // blocked/failed require the creator to intervene (publish manually).
  scheduled_publication_success: {
    semanticRole: 'system',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: documentAggregation,
    objectExtractor: documentObjectExtractor,
  },
  scheduled_publication_blocked: {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: documentAggregation,
    objectExtractor: documentObjectExtractor,
  },
  scheduled_publication_failed: {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: documentAggregation,
    objectExtractor: documentObjectExtractor,
  },
  // Seller listing-lifecycle notices (auto-relist + scheduled sweep) —
  // mirror the backend registry entries 1:1.
  listing_auto_relisted: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: listingObjectExtractor,
  },
  listing_scheduled_activated: {
    semanticRole: 'system',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: listingObjectExtractor,
  },
  listing_scheduled_held: {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: listingObjectExtractor,
  },
  listing_scheduled_blocked: {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // Operator support case events — 'support_case' routes resolve to
  // SupportCaseDetail. information_requested demands a customer reply.
  'support.operator_reply': {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: caseAggregation,
    objectExtractor: supportCaseObjectExtractor,
  },
  'support.information_requested': {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: caseAggregation,
    objectExtractor: supportCaseObjectExtractor,
  },
  'support.case_resolved': {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: caseAggregation,
    objectExtractor: supportCaseObjectExtractor,
  },
  'support.appeal_requested': {
    semanticRole: 'system',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: caseAggregation,
    objectExtractor: supportCaseObjectExtractor,
  },
  'support.resolution_accepted': {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: caseAggregation,
    objectExtractor: supportCaseObjectExtractor,
  },
  new_follower: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: (payload) => {
      const followerId = payloadString(payload, 'followerId') ?? payloadString(payload, 'actorUserId');
      if (followerId) {
        return { type: 'poster', id: followerId, label: payloadString(payload, 'followerUsername') };
      }
      return undefined;
    },
  },
  // Look-comment engagement — emitted by POST /looks/:lookId/comments.
  // Mirrors the backend registry 1:1 (social / info / no action; the burst
  // guard is the emitter's windowed idempotency key, the template merges
  // survivors across windows).
  look_commented: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: lookCommentAggregation,
    objectExtractor: lookObjectExtractor,
  },
  look_comment_replyed: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: lookCommentAggregation,
    objectExtractor: lookObjectExtractor,
  },
  // The follow endpoint emits 'follow_received' — same semantics as
  // new_follower (kept for the registry-declared type name).
  follow_received: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: (payload) => {
      const followerId = payloadString(payload, 'followerId') ?? payloadString(payload, 'actorUserId');
      if (followerId) {
        return { type: 'poster', id: followerId, label: payloadString(payload, 'followerUsername') };
      }
      return undefined;
    },
  },
  // Saved-search match — a listing matching a saved query surfaced. Commerce
  // role like price_drop; rides the wishlist push category server-side.
  saved_search_match: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // A relisted item a buyer previously asked about — mirrors the backend
  // registry entry 1:1. 'important': the recipient explicitly signalled
  // interest, so silence would have read as "still gone".
  interest_relisted: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // "In Search Of" — a seller answered the recipient's wanted-item request.
  // Mirrors the backend registry entry 1:1. Targeted demand feedback:
  // 'important' because the recipient explicitly posted the request; the
  // seller's listing is the object, so it routes to the PDP exactly like
  // interest_relisted routes to its clone.
  wanted_item_response: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: listingObjectExtractor,
  },
  // Demand push — a new "In Search Of" request whose brand exactly matches
  // the recipient's active stock. Mirrors the backend registry entry 1:1.
  // 'info': an opportunity, not a committed transaction; the wanted-item
  // board is the destination, not a listing — hence no listing object.
  wanted_item_match: {
    semanticRole: 'commerce',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  // A followed seller's live session started — social role, 'important'
  // because a live show is ephemeral (mirrors the backend registry).
  live_started: {
    semanticRole: 'social',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: liveSessionAggregation,
    objectExtractor: liveSessionObjectExtractor,
  },
  // A live-lot bid displaced the recipient — the re-bid window is the live
  // lot's countdown, so it stays action-gated like auction_outbid and
  // aggregates per session (a busy show outbids fast). Mirrors backend.
  live_outbid: {
    semanticRole: 'auction',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: liveSessionAggregation,
    objectExtractor: liveSessionObjectExtractor,
  },
  price_drop: {
    semanticRole: 'commerce',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: listingObjectExtractor,
  },
  new_listing_from_followed_seller: {
    semanticRole: 'social',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: listingObjectExtractor,
  },
  generic: {
    semanticRole: 'system',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: (payload) => {
      // Try the most common shapes for generic events.
      return (
        listingObjectExtractor(payload) ??
        orderObjectExtractor(payload) ??
        auctionObjectExtractor(payload) ??
        lookObjectExtractor(payload) ??
        posterObjectExtractor(payload) ??
        conversationObjectExtractor(payload) ??
        walletObjectExtractor(payload)
      );
    },
  },
  // Co-own lifecycle — buyout accepted; verification demand evidence
  // submitted. Financial-role, per-asset/demand aggregation; mirrors the
  // backend registry.
  coown_buyout_accepted: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = payloadString(payload, 'assetId');
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  // A unit holder demanded custodian evidence with a deadline — the seller
  // must respond, so it is the one action-gated co-own event (backend mirror).
  coown_verification_demanded: {
    semanticRole: 'financial',
    attention: 'action',
    requiresAction: true,
    aggregationTemplate: (payload) => {
      const id = payloadString(payload, 'demandId') ?? payloadString(payload, 'assetId');
      return id ? `coown_demand:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_verification_responded: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = payloadString(payload, 'demandId') ?? payloadString(payload, 'assetId');
      return id ? `coown_demand:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  // Co-own price alert triggered — the asset's mark crossed the user's
  // threshold. Per-asset aggregation; mirrors the backend registry.
  coown_price_alert_triggered: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = payloadString(payload, 'assetId');
      return id ? `coown_alert:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  // Co-own DRIP receipt — a settled distribution resolved to reinvested,
  // retained cash, or a failed reinvestment. Mirrors the backend registry.
  coown_drip_receipt: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = payloadString(payload, 'assetId');
      return id ? `coown_drip:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  // Co-own order lifecycle — fill/partial/cancel/expiry/reject receipts for
  // the order owner, delivered through the domain outbox drain. Mirrors the
  // backend registry (`coown:<assetId>` aggregation, no object ref).
  coown_order_filled: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  coown_order_partially_filled: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  coown_order_cancelled: {
    semanticRole: 'financial',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  coown_order_expired: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  coown_order_rejected: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  // Co-own syndicate lifecycle — pool funded / pooled buy executed /
  // dissolved-with-refund, fanned out to members by the outbox drain.
  coown_syndicate_funded: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownSyndicateAggregation,
    objectExtractor: () => undefined,
  },
  coown_syndicate_executed: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownSyndicateAggregation,
    objectExtractor: () => undefined,
  },
  coown_syndicate_dissolved: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownSyndicateAggregation,
    objectExtractor: () => undefined,
  },
  // Co-own buyout lifecycle — offer opened (holders, actionable), expired
  // and settled (bidder). Mirrors the backend registry.
  coown_buyout_opened: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: true,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  coown_buyout_expired: {
    semanticRole: 'financial',
    attention: 'info',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  coown_buyout_settled: {
    semanticRole: 'financial',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: coownAssetAggregation,
    objectExtractor: () => undefined,
  },
  ops_alert: {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const code = payloadString(payload, 'code');
      return code ? `ops:${code}` : null;
    },
    objectExtractor: () => undefined,
  },
  safety_outcome: {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: (payload) => payloadString(payload, 'caseId') ?? null,
    objectExtractor: () => undefined,
  },
  // Account security — emitted by backend lib/securityNotifications.ts at
  // the session-issue and password-change sites. System role (the account is
  // the subject), important attention (an unrecognized sign-in or a
  // credential rotation is never background traffic), no action owed — the
  // AccountSecurity surface carries any action. No aggregation, no object
  // ref: each event stands alone. Mirrors the backend registry.
  security_new_device_login: {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  security_password_changed: {
    semanticRole: 'system',
    attention: 'important',
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
};

const VALID_SEMANTIC_ROLES: ReadonlySet<string> = new Set<NotificationSemanticRole>([
  'social', 'commerce', 'auction', 'financial', 'system',
]);
const VALID_ATTENTION_LEVELS: ReadonlySet<string> = new Set<NotificationAttentionLevel>([
  'critical', 'action', 'important', 'info',
]);

/**
 * Upgrade a raw NotificationEvent to the V2 structured contract.
 *
 * The API already emits V2 semantic fields (server-side
 * upgradeNotificationEventV2). The server is authoritative, so wire values
 * win whenever they are present and valid — a backend that registers a
 * newer event type still renders correctly on an older client. The local
 * registry mirror is the fallback for payloads that predate the V2 fields
 * (cached/offline rows) and for `payload.event`-promoted events, where the
 * server computed semantics for 'generic' but the client resolves the
 * richer type.
 *
 * Category is NEVER derived from title/body text — changing English copy
 * must leave the category unchanged.
 */
export function upgradeToV2(event: NotificationEvent): NotificationEventV2 {
  // Some producers (chat fan-out) persist events without a registry eventType
  // — they arrive as 'generic' with the semantic type carried in
  // `payload.event`. When the payload type names a registry entry, resolve
  // against it so the row renders with the correct role/verb instead of a
  // generic system row.
  const payloadEventType = typeof event.payload?.event === 'string' ? event.payload.event : null;
  const promoted =
    event.eventType === 'generic' &&
    payloadEventType !== null &&
    payloadEventType in NotificationEventRegistry;
  const effectiveType: NotificationEventType = promoted
    ? (payloadEventType as NotificationEventType)
    : event.eventType;

  const registry = NotificationEventRegistry[effectiveType] ?? NotificationEventRegistry.generic;
  const rawAggregationKey = registry.aggregationTemplate(event.payload);
  const localObjectRef = registry.objectExtractor(event.payload);

  // Wire V2 fields — trusted only when no promotion applied (a promoted
  // event's wire semantics describe 'generic', not the resolved type).
  const wire = event;
  const useWire = !promoted;
  const semanticRole =
    useWire && typeof wire.semanticRole === 'string' && VALID_SEMANTIC_ROLES.has(wire.semanticRole)
      ? (wire.semanticRole as NotificationSemanticRole)
      : registry.semanticRole;
  const attention =
    useWire && typeof wire.attention === 'string' && VALID_ATTENTION_LEVELS.has(wire.attention)
      ? (wire.attention as NotificationAttentionLevel)
      : registry.attention;
  const requiresAction =
    useWire && typeof wire.requiresAction === 'boolean'
      ? wire.requiresAction
      : registry.requiresAction;
  const wireObjectRef =
    useWire &&
    wire.objectRef !== null &&
    typeof wire.objectRef === 'object' &&
    typeof (wire.objectRef as NotificationObjectRef).type === 'string' &&
    typeof (wire.objectRef as NotificationObjectRef).id === 'string'
      ? (wire.objectRef as NotificationObjectRef)
      : undefined;
  const objectRef = wireObjectRef ?? localObjectRef;
  const aggregationKey = rawAggregationKey
    ? `${effectiveType}:${rawAggregationKey}`
    : useWire && typeof wire.aggregationKey === 'string' && wire.aggregationKey
      ? wire.aggregationKey
      : null;

  return {
    ...event,
    eventType: effectiveType,
    semanticRole,
    requiresAction,
    attention,
    aggregationKey,
    objectRef,
    actorRef: event.actorUserId
      ? {
          userId: event.actorUserId,
          displayName: event.actorDisplayName || event.actorUsername || 'Someone',
          avatarUrl: event.actorAvatar ?? undefined,
        }
      : undefined,
  };
}

/** Read a numeric payload value safely (exposed for row presenters). */
export function readPayloadNumber(payload: Record<string, unknown>, key: string): number | undefined {
  return payloadNumber(payload, key);
}

/** Read a string payload value safely (exposed for row presenters). */
export function readPayloadString(payload: Record<string, unknown>, key: string): string | undefined {
  return payloadString(payload, key);
}

type ListNotificationEventsResponse = NotificationEventsResponse;

interface GetPreferencesResponse {
  ok: true;
  preferences: Record<string, boolean>;
  /** Server-persisted quiet hours — present when the backend supports it. */
  quietHours?: NotificationPreferencesResponse['quietHours'];
  /** Server-persisted push preview policy — 'full' | 'sender_only' | 'hidden'. */
  previewPolicy?: NotificationPreviewPolicy;
  /**
   * Server-persisted master pause — absent/true means notifications are
   * not paused. Persisted as the 'master' sentinel preference row and
   * enforced at push time by the worker runtime.
   */
  masterEnabled?: boolean;
}

export async function registerNotificationDevice(input: RegisterNotificationDeviceInput) {
  const payload = await fetchJson<RegisterNotificationDeviceResponse>('/notifications/devices/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: 'expo',
      ...input,
    }),
  });

  return payload.device;
}

export async function listNotificationDevices() {
  const payload = await fetchJson<ListNotificationDevicesResponse>('/notifications/devices');
  return payload.devices;
}

export async function deactivateNotificationDevice(deviceId: number): Promise<void> {
  await fetchJson<{ ok: true }>(`/notifications/devices/${deviceId}`, {
    method: 'DELETE',
  });
}

export interface ListNotificationEventsOptions {
  limit?: number;
  cursor?: string | null;
  /**
   * Restrict to these event types (sent as a comma-separated `eventType`
   * query param). Servers that don't implement the param ignore it — the
   * client-side filter pass is idempotent on an already-filtered page.
   */
  eventTypes?: NotificationEventType[];
  /** Restrict to unread events (`unread=true` query param). */
  unread?: boolean;
}

export interface ListNotificationEventsResult {
  items: NotificationEvent[];
  nextCursor: string | null;
  /** Server-computed totals, when the backend provides them. */
  unreadCount?: number;
  filterCounts?: Record<string, number>;
}

export async function listNotificationEvents(
  opts?: ListNotificationEventsOptions,
): Promise<ListNotificationEventsResult> {
  const limit = opts?.limit ?? 30;
  const params = [`limit=${limit}`];
  if (opts?.cursor) {
    params.push(`cursor=${encodeURIComponent(opts.cursor)}`);
  }
  if (opts?.eventTypes?.length) {
    params.push(`eventType=${encodeURIComponent(opts.eventTypes.join(','))}`);
  }
  if (opts?.unread) {
    params.push('unread=true');
  }
  const payload = await fetchJson<ListNotificationEventsResponse>(
    `/notifications/events?${params.join('&')}`
  );

  return {
    items: payload.items,
    nextCursor: payload.nextCursor,
    unreadCount: typeof payload.unreadCount === 'number' ? payload.unreadCount : undefined,
    filterCounts: payload.filterCounts && typeof payload.filterCounts === 'object'
      ? payload.filterCounts
      : undefined,
  };
}

/**
 * The unread-count split. `unreadCount` is the raw total every badge
 * propagation path maintains (realtime bump, mark-read decrement, feed
 * resync); `urgentCount` is its action-required subset — the feed's
 * Needs-attention classification — and `displayCount` is the badge-display
 * cap applied server-side. `urgentCount` is null when the backend predates
 * the split: urgency is unknown, not zero (fail-closed — a consumer must
 * not render "nothing urgent" from an absence).
 */
export type NotificationUnreadCounts = {
  unreadCount: number;
  urgentCount: number | null;
  displayCount: number;
};

export async function getUnreadCount(): Promise<NotificationUnreadCounts> {
  const payload = await fetchJson<NotificationUnreadCountResponse>('/notifications/unread-count');
  const unreadCount = typeof payload.unreadCount === 'number' ? payload.unreadCount : 0;
  return {
    unreadCount,
    urgentCount: typeof payload.urgentCount === 'number' ? payload.urgentCount : null,
    // A pre-split backend reports no capped value; the raw total is the
    // honest stand-in for the badge's display number.
    displayCount: typeof payload.displayCount === 'number' ? payload.displayCount : unreadCount,
  };
}

export async function markNotificationRead(eventId: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/notifications/events/${encodeURIComponent(eventId)}/read`, {
    method: 'POST',
  });
}

export async function markAllNotificationsRead(): Promise<void> {
  await fetchJson<{ ok: true }>('/notifications/read-all', {
    method: 'POST',
  });
}

export async function deleteNotificationEvent(eventId: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/notifications/events/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
  });
}

/**
 * Sends a real push through the server pipeline (queue → Expo → receipts)
 * so "test notification" actually exercises delivery, not just the local
 * scheduler. Returns the queued event id.
 */
export async function sendTestPushNotification(input: {
  title: string;
  body: string;
}): Promise<{ eventId: string }> {
  const payload = await fetchJson<{ ok: true; eventId: string; status: string }>(
    '/notifications/push/test',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return { eventId: payload.eventId };
}

/** Client-side preferences payload — the canonical update shape with
 *  `preferences` required (the GET always returns the full map). */
export type NotificationPreferencesPayload = NotificationPreferencesUpdate & {
  preferences: Record<string, boolean>;
  quietHours?: NotificationQuietHoursPatch;
  previewPolicy?: NotificationPreviewPolicy;
};

export async function getNotificationPreferences(): Promise<NotificationPreferencesPayload> {
  const payload = await fetchJson<GetPreferencesResponse>('/notifications/preferences');
  const quiet = payload.quietHours;
  const startHour = typeof quiet?.startHour === 'number' ? quiet.startHour
    : typeof quiet?.start === 'number' ? quiet.start
    : undefined;
  const endHour = typeof quiet?.endHour === 'number' ? quiet.endHour
    : typeof quiet?.end === 'number' ? quiet.end
    : undefined;
  return {
    preferences: payload.preferences,
    quietHours:
      quiet && typeof quiet.enabled === 'boolean' && startHour !== undefined && endHour !== undefined
        ? { enabled: quiet.enabled, startHour, endHour }
        : undefined,
    previewPolicy: payload.previewPolicy,
    masterEnabled: payload.masterEnabled,
  };
}

export async function updateNotificationPreferences(
  update: NotificationPreferencesPayload,
): Promise<void> {
  await fetchJson<{ ok: true }>('/notifications/preferences', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(update),
  });
}
