/**
 * Notification Event Registry — Phase 5 V2 Semantic Contract
 *
 * Maps each notification event type to structured semantic metadata:
 * - semanticRole: social/commerce/auction/financial/system
 * - attention: critical/action/important/info
 * - requiresAction: whether user action is needed
 * - aggregationTemplate: how to build a structured aggregation key
 * - objectExtractor: how to extract the object reference from payload
 *
 * This eliminates the need for frontend text-based category inference.
 * The frontend can use these structured fields directly instead of
 * parsing title/body prose.
 */

export type NotificationSemanticRole =
  | "social"
  | "commerce"
  | "auction"
  | "financial"
  | "system";

export type NotificationAttentionLevel =
  | "critical"
  | "action"
  | "important"
  | "info";

export interface NotificationEventMetadata {
  semanticRole: NotificationSemanticRole;
  attention: NotificationAttentionLevel;
  requiresAction: boolean;
  /** Builds a structured aggregation key from the event payload */
  aggregationTemplate: (payload: Record<string, unknown>) => string | null;
  /** Extracts the object reference from the payload */
  objectExtractor: (
    payload: Record<string, unknown>,
  ) => {
    type:
      | "listing"
      | "order"
      | "auction"
      | "look"
      | "poster"
      | "conversation"
      | "wallet"
      | "live_session";
    id: string;
    label?: string;
    imageUrl?: string;
  } | undefined;
}

// ── Helpers ────────────────────────────────────────────────────────────────

function getString(payload: Record<string, unknown>, key: string): string | null {
  const v = payload[key];
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

function getListingObject(payload: Record<string, unknown>) {
  const id = getString(payload, "listingId") ?? getString(payload, "itemId");
  if (!id) return undefined;
  return {
    type: "listing" as const,
    id,
    label: getString(payload, "listingTitle") ?? getString(payload, "itemTitle") ?? undefined,
    imageUrl: getString(payload, "listingImage") ?? getString(payload, "itemImage") ?? undefined,
  };
}

function getOrderObject(payload: Record<string, unknown>) {
  const id = getString(payload, "orderId");
  if (!id) return undefined;
  return {
    type: "order" as const,
    id,
    label: getString(payload, "orderShortId") ?? undefined,
    imageUrl: undefined,
  };
}

function getAuctionObject(payload: Record<string, unknown>) {
  const id = getString(payload, "auctionId");
  if (!id) return undefined;
  return {
    type: "auction" as const,
    id,
    label: getString(payload, "auctionTitle") ?? getString(payload, "listingTitle") ?? undefined,
    imageUrl: getString(payload, "listingImage") ?? undefined,
  };
}

function getWalletObject(payload: Record<string, unknown>) {
  const id = getString(payload, "payoutId") ?? getString(payload, "transactionId");
  if (!id) return undefined;
  return {
    type: "wallet" as const,
    id,
    label: undefined,
    imageUrl: undefined,
  };
}

function getConversationObject(payload: Record<string, unknown>) {
  const id = getString(payload, "conversationId") ?? getString(payload, "chatId");
  if (!id) return undefined;
  return {
    type: "conversation" as const,
    id,
    label: undefined,
    imageUrl: undefined,
  };
}

function listingAggregation(payload: Record<string, unknown>): string | null {
  const id = getString(payload, "listingId") ?? getString(payload, "itemId");
  return id ? `listing:${id}` : null;
}

function getLiveSessionObject(payload: Record<string, unknown>) {
  const id = getString(payload, "sessionId") ?? getString(payload, "roomId");
  if (!id) return undefined;
  return {
    type: "live_session" as const,
    id,
    label: getString(payload, "sessionTitle") ?? getString(payload, "title") ?? undefined,
    imageUrl:
      getString(payload, "thumbnailUrl") ??
      getString(payload, "hostAvatarUrl") ??
      undefined,
  };
}

function liveSessionAggregation(payload: Record<string, unknown>): string | null {
  const id = getString(payload, "sessionId") ?? getString(payload, "roomId");
  return id ? `live:${id}` : null;
}

function auctionAggregation(payload: Record<string, unknown>): string | null {
  const id = getString(payload, "auctionId");
  return id ? `auction:${id}` : null;
}

function orderAggregation(payload: Record<string, unknown>): string | null {
  const id = getString(payload, "orderId");
  return id ? `order:${id}` : null;
}

function offerAggregation(payload: Record<string, unknown>): string | null {
  const id = getString(payload, "offerId");
  return id ? `offer:${id}` : null;
}

function noAggregation(): string | null {
  return null;
}

function getLookObject(payload: Record<string, unknown>) {
  const id = getString(payload, "lookId");
  if (!id) return undefined;
  return {
    type: "look" as const,
    id,
    label: getString(payload, "lookTitle") ?? undefined,
    imageUrl: getString(payload, "lookImage") ?? undefined,
  };
}

/**
 * Look-comment aggregation: one key per (look, commenter). The emitter's
 * windowed idempotency key already collapses a burst to a single row at the
 * source; this key merges the rows that survive across windows (a new
 * comment in a later window from the same person on the same look) instead
 * of stacking a second row above the first.
 */
function lookCommentAggregation(payload: Record<string, unknown>): string | null {
  const lookId = getString(payload, "lookId");
  const actorId = getString(payload, "actorUserId");
  if (!lookId || !actorId) return null;
  return `look:${lookId}:actor:${actorId}`;
}

function getFollowerObject(payload: Record<string, unknown>) {
  const id = getString(payload, "followerId") ?? getString(payload, "actorUserId");
  if (!id) return undefined;
  return {
    type: "poster" as const,
    id,
    label: getString(payload, "followerUsername") ?? undefined,
    imageUrl: undefined,
  };
}

function getSupportCaseObject(payload: Record<string, unknown>) {
  // A support case surfaces through its conversation thread when one is
  // linked; otherwise the case id stands alone (no dedicated object type).
  const conversationId = getString(payload, "conversationId");
  if (conversationId) {
    return { type: "conversation" as const, id: conversationId, label: undefined, imageUrl: undefined };
  }
  const caseId = getString(payload, "caseId");
  if (!caseId) return undefined;
  return { type: "conversation" as const, id: caseId, label: undefined, imageUrl: undefined };
}

// ── Event Registry ─────────────────────────────────────────────────────────

export const NOTIFICATION_EVENT_REGISTRY: Record<string, NotificationEventMetadata> = {
  // Order events
  order_created: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_paid: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_cancelled: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_dispatched: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_in_transit: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_out_for_delivery: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_delivered: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_refunded: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_dispatch_sla_breach: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  // Carrier-reported parcel failures — emitted by
  // queueCommerceParcelSettlementNotifications when a parcel is reported
  // failed/lost/damaged while escrow is still held. 'important' rather than
  // 'action': the buyer cannot fix it, but silence would read as "still on
  // the way". Aggregates per order like the rest of the order family.
  order_delivery_failed: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_parcel_lost: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_parcel_damaged: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },

  // VerificationRecord lifecycle (O3 — verification_records). A verdict
  // lands on the party-visible QC report; differs_* opens the buyer's
  // 72h decision window, which is why decision_required is an action.
  order_verification_verdict: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_verification_decision_required: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_verification_sla_breached: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  order_verification_refund_initiated: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },

  // Resolution events
  resolution_opened: {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: () => null,
    objectExtractor: getOrderObject,
  },
  resolution_status_changed: {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: () => null,
    objectExtractor: getOrderObject,
  },

  // Review events
  review_received: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: getListingObject,
  },

  // Chat events
  chat_message: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "conversationId") ?? getString(payload, "chatId");
      return id ? `conversation:${id}` : null;
    },
    objectExtractor: getConversationObject,
  },

  // Payout/refund events
  payout_processed: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: () => null,
    objectExtractor: getWalletObject,
  },
  refund_completed: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },

  // Auction events
  auction_outbid: {
    semanticRole: "auction",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  auction_won: {
    semanticRole: "auction",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  auction_ending_soon: {
    semanticRole: "auction",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // An absentee commitment landed on a scheduled lot. Informational for
  // the seller — demand signal only, nothing to act on; the amount is
  // private and never carried in the notification payload.
  auction_prebid: {
    semanticRole: "auction",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // A new bid landed on the seller's auction. Informational for the seller —
  // previously emitted untyped ('generic'), which gated it under `news`.
  auction_bid: {
    semanticRole: "auction",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // Seller cancelled the auction. Bidders cannot act on a dead auction — no
  // "Bid again" CTA, so requiresAction stays false.
  auction_cancelled: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // Auction ended below reserve (or with no bids): seller is told the item
  // did not sell, bidders are told it ended unsold.
  auction_reserve_not_met: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // Item has a buyer (winner or second-chance offer) whose payment window is
  // running. Seller-facing heartbeat — the buyer carries the action.
  auction_sold_awaiting_payment: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // The winner's payment window lapsed — a second-chance offer went out or
  // the listing was relisted. Seller-facing outcome, no action required.
  auction_payment_expired: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // Terminal seller-facing sale state (payment confirmed / Buy Now complete).
  auction_sold: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // A bid left the ledger: bidder retraction (seller sees the board move)
  // or seller bid-cancel (the cancelled bidder is told). The same event
  // also reaches a newly-exposed leader — informational, no action owed.
  auction_bid_retracted: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // G-05: a scheduled lot's starts_at passed — the "Notify me" watchers
  // and participants who asked to hear are told it is open for bidding.
  // Actionable: the whole point is to bid now.
  auction_started: {
    semanticRole: "auction",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },
  // G-04: the auction sold and this bidder did not win. Informational —
  // the result is final once the winner's payment lands; there is no
  // bidder action to take on a closed lot.
  auction_lost: {
    semanticRole: "auction",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: auctionAggregation,
    objectExtractor: getAuctionObject,
  },

  // Offer lifecycle — emitted by the domain outbox drain. The recipient of
  // offer_created / offer_countered must respond, so they require action.
  offer_created: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  offer_countered: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  offer_accepted: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  offer_declined: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  offer_expired: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  offer_cancelled: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  // A seller shared one of their coupons with a listing's likers
  // (routes/sellerCoupons.ts coupon-blast, eBay SendCouponActivity grammar).
  // A perk, not a demand — the recipient may act (use the code) but owes no
  // response, so it reads 'important' with requiresAction false.
  coupon_blast: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },
  // A Smart Sell policy acted on the seller's behalf — the seller must be
  // told; `escalate` means a live offer needs their manual response.
  smart_sell_decision: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: offerAggregation,
    objectExtractor: getListingObject,
  },

  // Declared in the event-type list and push taxonomy but previously
  // unregistered — they fell back to generic semantics.
  price_drop: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: getListingObject,
  },
  // A relisted item a buyer previously asked about (listing_interest rows).
  // Targeted demand feedback — 'important' because the recipient explicitly
  // signalled interest; the clone listing is the object, so it routes to the
  // PDP like saved_search_match routes to its results.
  interest_relisted: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: getListingObject,
  },
  // A seller answered a buyer's "In Search Of" request with a listing they have
  // (wanted_item_responses). Targeted demand feedback — 'important' because the
  // buyer explicitly posted the request; the seller's listing is the object, so
  // it routes to the PDP exactly like interest_relisted routes to its clone.
  wanted_item_response: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: getListingObject,
  },
  // Demand push — a new "In Search Of" request whose brand exactly matches a
  // seller's active stock (wanted_items.brand = listings.brand, lowercased).
  // The seller-side mirror of wanted_item_response: the buyer's demand is
  // routed to the people who can actually fulfil it. 'info': it is an
  // opportunity, not a committed transaction; the wanted-item board is the
  // destination, not a listing.
  wanted_item_match: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    // No listing object — the notification routes to the wanted-item board,
    // not a PDP (the seller reviews the whole match there).
    objectExtractor: () => undefined,
  },
  new_follower: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: getFollowerObject,
  },

  // Look-comment engagement — emitted by POST /looks/:lookId/comments.
  // 'info': a comment is a conversation, not a demand — the reply lives on
  // the look surface. The burst guard is the emitter's windowed per-(look,
  // actor) idempotency key; this template merges the survivors across
  // windows. The payload carries actorUserId so the key can name them.
  look_commented: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: lookCommentAggregation,
    objectExtractor: getLookObject,
  },
  look_comment_replyed: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: lookCommentAggregation,
    objectExtractor: getLookObject,
  },

  // Checkout/payment outcome — the reservation was released after a failed
  // or cancelled payment.
  payment_failed: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },

  // Dispatch extension lifecycle. `proposed` REQUIRES the buyer to accept or
  // decline — that is the whole point of the notification.
  dispatch_extension_proposed: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },
  dispatch_extension_responded: {
    semanticRole: "commerce",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },

  // Buyer opened a support case against the order (e.g. item_not_received
  // via POST /orders/:orderId/cases). The seller must respond through the
  // order surface — there is no seller case inbox.
  support_case_opened: {
    semanticRole: "commerce",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: orderAggregation,
    objectExtractor: getOrderObject,
  },

  // Review lifecycle beyond review_received: seller responded to a review,
  // or a moderation action was taken on one.
  review_response_received: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  review_moderated: {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },

  // Creator scheduled-publication outcomes.
  scheduled_publication_success: {
    semanticRole: "system",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  scheduled_publication_blocked: {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  scheduled_publication_failed: {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },

  // Seller listing-lifecycle notices emitted by lib/listingClone.ts —
  // auto-relist outcomes and scheduled-publication sweep results.
  listing_auto_relisted: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  listing_scheduled_activated: {
    semanticRole: "system",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  listing_scheduled_held: {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },
  listing_scheduled_blocked: {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: noAggregation,
    objectExtractor: () => undefined,
  },

  // Operator support-case lifecycle — surfaced to the customer.
  "support.operator_reply": {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "caseId");
      return id ? `support:${id}` : null;
    },
    objectExtractor: getSupportCaseObject,
  },
  "support.information_requested": {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "caseId");
      return id ? `support:${id}` : null;
    },
    objectExtractor: getSupportCaseObject,
  },
  "support.case_resolved": {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "caseId");
      return id ? `support:${id}` : null;
    },
    objectExtractor: getSupportCaseObject,
  },
  "support.appeal_requested": {
    semanticRole: "system",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "caseId");
      return id ? `support:${id}` : null;
    },
    objectExtractor: getSupportCaseObject,
  },
  "support.resolution_accepted": {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "caseId");
      return id ? `support:${id}` : null;
    },
    objectExtractor: getSupportCaseObject,
  },

  // Co-own buyout accepted — the bidder's offer was (partially) accepted.
  coown_buyout_accepted: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own price alert triggered — the user set a crossing threshold and the
  // asset's last settled trade crossed it. Actionable for the alert owner.
  coown_price_alert_triggered: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown_alert:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own DRIP receipt — a settled distribution resolved to reinvested,
  // retained cash, or a failed reinvestment. Financial receipt the user is
  // owed regardless of outcome.
  coown_drip_receipt: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown_drip:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own verification demand issued — a unit holder requested evidence from
  // the custodian with a deadline. Actionable for the seller.
  coown_verification_demanded: {
    semanticRole: "financial",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "demandId") ?? getString(payload, "assetId");
      return id ? `coown_demand:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own verification demand responded — the custodian submitted evidence
  // against a buyer's verification request. Informational for the buyer.
  coown_verification_responded: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "demandId") ?? getString(payload, "assetId");
      return id ? `coown_demand:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own order lifecycle — fill/partial/cancel/expiry/reject receipts
  // for the order owner, delivered through the domain outbox drain.
  coown_order_filled: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_order_partially_filled: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_order_cancelled: {
    semanticRole: "financial",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_order_expired: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_order_rejected: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own syndicate lifecycle — pool funded / pooled buy executed /
  // dissolved-with-refund, fanned out to members by the outbox drain.
  coown_syndicate_funded: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "syndicateId");
      return id ? `coown_syndicate:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_syndicate_executed: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "syndicateId");
      return id ? `coown_syndicate:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_syndicate_dissolved: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "syndicateId");
      return id ? `coown_syndicate:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Co-own buyout lifecycle — offer opened (holders), expired and settled
  // (bidder), delivered through the domain outbox drain.
  coown_buyout_opened: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: true,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_buyout_expired: {
    semanticRole: "financial",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },
  coown_buyout_settled: {
    semanticRole: "financial",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "assetId");
      return id ? `coown:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Internal ops alert fanned out to admin recipients.
  ops_alert: {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const code = getString(payload, "code");
      return code ? `ops:${code}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Live shopping — a followed seller (or a session the user asked to be
  // reminded about) just went live. Social-role like
  // new_listing_from_followed_seller, but 'important' attention because a
  // live show is ephemeral — 'info' would undersell a time-boxed event.
  // Aggregation keys on the session so repeated starts collapse into one row.
  live_started: {
    semanticRole: "social",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: liveSessionAggregation,
    objectExtractor: getLiveSessionObject,
  },

  // A live-lot bid displaced the recipient — the previous leader on a
  // takeover, or the incoming bidder on an instant outbid. Auction-role
  // like auction_outbid with the same "act now" attention: the re-bid
  // window is the live lot's countdown, so requiresAction stays true.
  // Aggregates on the session (a busy show outbids fast — one row per
  // room, not one per bid).
  live_outbid: {
    semanticRole: "auction",
    attention: "action",
    requiresAction: true,
    aggregationTemplate: liveSessionAggregation,
    objectExtractor: getLiveSessionObject,
  },

  // A followed seller published a new listing — emitted by
  // lib/followedSellerNotifications.ts (notifyFollowersOfNewListing) on the
  // listing publish transitions (POST upsert / PATCH activation). Its
  // sibling below is emitted by routes/savedSearches.ts on the same
  // activation fan-out.
  new_listing_from_followed_seller: {
    semanticRole: "social",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: getListingObject,
  },
  saved_search_match: {
    semanticRole: "commerce",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: listingAggregation,
    objectExtractor: getListingObject,
  },

  // Generic fallback
  generic: {
    semanticRole: "system",
    attention: "info",
    requiresAction: false,
    aggregationTemplate: () => null,
    objectExtractor: () => undefined,
  },

  // Safety outcome — moderator has reviewed a user's report and recorded a
  // decision. No object reference (the report itself is the context).
  safety_outcome: {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: (payload) => {
      const id = getString(payload, "caseId");
      return id ? `safety:${id}` : null;
    },
    objectExtractor: () => undefined,
  },

  // Account security — emitted by lib/securityNotifications.ts at the
  // session-issue and password-change sites. 'system' role (the account is
  // the subject, not a marketplace object), 'important' attention (the owner
  // is owed the notice — an unrecognized sign-in or a credential rotation is
  // never background traffic), requiresAction false: the notice informs, the
  // AccountSecurity surface carries any action. No aggregation and no object
  // ref: each event stands alone and names no entity.
  security_new_device_login: {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: () => null,
    objectExtractor: () => undefined,
  },
  security_password_changed: {
    semanticRole: "system",
    attention: "important",
    requiresAction: false,
    aggregationTemplate: () => null,
    objectExtractor: () => undefined,
  },
};

const DEFAULT_METADATA = NOTIFICATION_EVENT_REGISTRY.generic;

/**
 * Server-side mirror of the frontend `FILTER_EVENT_TYPES` mapping
 * (frontend/src/components/notifications/notificationViewModels.ts).
 *
 * Drives the `filterCounts` payload on GET /notifications/events: a tab's
 * badge count must cover exactly the event types the corresponding
 * `eventType` filter would list, or badge and filtered list disagree.
 *
 * 'all' and 'unread' are handled structurally (total count / read_at IS
 * NULL), so only the type-bucketed filters appear here. Keep this in sync
 * with the frontend constant — drift shows up as badge counts that do not
 * match the filtered list.
 */
export const NOTIFICATION_FILTER_EVENT_TYPES: Record<
  string,
  readonly string[]
> = {
  order: [
    "order_created",
    "order_paid",
    "order_cancelled",
    "order_dispatched",
    "order_in_transit",
    "order_out_for_delivery",
    "order_delivered",
    "order_refunded",
    "order_dispatch_sla_breach",
    "order_delivery_failed",
    "order_parcel_lost",
    "order_parcel_damaged",
    "order_verification_verdict",
    "order_verification_decision_required",
    "order_verification_sla_breached",
    "order_verification_refund_initiated",
    "payout_processed",
    "refund_completed",
    "payment_failed",
    "dispatch_extension_proposed",
    "dispatch_extension_responded",
    // A buyer opened a case against the order. There is no seller case inbox —
    // the seller answers on the order — so this is an order event, and the
    // client FILTER_EVENT_TYPES.order bucket already lists it (badge/list
    // parity — RN-report G4).
    "support_case_opened",
    // Return/refund resolution lifecycle — emitted by routes/returns.ts for
    // both parties; order-scoped commerce, so it rides the order bucket.
    "resolution_opened",
    "resolution_status_changed",
    "offer_created",
    "offer_countered",
    "offer_accepted",
    "offer_declined",
    "offer_expired",
    "offer_cancelled",
    "smart_sell_decision",
    // Seller-shared coupon to a listing's likers — commerce bucket with the
    // offer family (server counts must match the client bucket query).
    "coupon_blast",
    // Co-own financial events — the frontend groups them under the commerce
    // bucket (no dedicated co-own filter exists). Mirror is intentional:
    // server filterCounts must count the same rows the client bucket query
    // returns.
    "coown_buyout_accepted",
    "coown_verification_demanded",
    "coown_verification_responded",
    "coown_price_alert_triggered",
    "coown_drip_receipt",
    "coown_order_filled",
    "coown_order_partially_filled",
    "coown_order_cancelled",
    "coown_order_expired",
    "coown_order_rejected",
    "coown_syndicate_funded",
    "coown_syndicate_executed",
    "coown_syndicate_dissolved",
    "coown_buyout_opened",
    "coown_buyout_expired",
    "coown_buyout_settled",
  ],
  new_item: [
    "new_listing_from_followed_seller",
    "saved_search_match",
    "interest_relisted",
    "wanted_item_response",
    "wanted_item_match",
    "live_started",
  ],
  review: ["review_received", "review_response_received", "review_moderated"],
  price: ["price_drop"],
  auction: [
    "auction_outbid",
    "auction_won",
    "auction_ending_soon",
    "auction_bid",
    "auction_prebid",
    "auction_bid_retracted",
    "auction_cancelled",
    "auction_reserve_not_met",
    "auction_sold_awaiting_payment",
    "auction_payment_expired",
    "auction_sold",
    "auction_started",
    "auction_lost",
    "live_outbid",
  ],
  // Direct-message traffic — chat_message plus the support.* thread family
  // (operator replies, information requests, resolutions, appeals). The
  // push layer already gates all of these under the 'messages' preference
  // (workerHelpers.mapEventToPushCategory); the feed filter mirrors it.
  messages: [
    "chat_message",
    "support.operator_reply",
    "support.information_requested",
    "support.case_resolved",
    "support.appeal_requested",
    "support.resolution_accepted",
  ],
  // Audience-growth events — follower notifications. 'follow_received' is a
  // client-union alias that is never emitted (emitters use 'new_follower'),
  // so it is deliberately absent here and from the client bucket.
  social: ["new_follower", "look_commented", "look_comment_replyed"],
  // Platform/account events — creator publication lifecycle, internal ops
  // alerts, safety outcomes, account security, and the 'generic' catch-all
  // (test pushes and any future type emitted without a narrower bucket).
  system: [
    "scheduled_publication_success",
    "scheduled_publication_blocked",
    "scheduled_publication_failed",
    "listing_auto_relisted",
    "listing_scheduled_activated",
    "listing_scheduled_held",
    "listing_scheduled_blocked",
    "ops_alert",
    "safety_outcome",
    // Account security — lib/securityNotifications.ts. Platform/account
    // events, so they ride the system bucket exactly like the publication
    // lifecycle above (badge/list parity with the client mirror).
    "security_new_device_login",
    "security_password_changed",
    "generic",
  ],
};

/**
 * Resolve notification event metadata from the event type.
 * Falls back to generic for unknown event types.
 */
export function resolveNotificationEventMetadata(
  eventType: string,
): NotificationEventMetadata {
  return NOTIFICATION_EVENT_REGISTRY[eventType] ?? DEFAULT_METADATA;
}

/**
 * Upgrade a notification event with V2 semantic fields.
 * Called by the GET /notifications/events endpoint to include
 * structured metadata in the response.
 */
export function upgradeNotificationEventV2<
  T extends { eventType: string; payload?: Record<string, unknown> | null },
>(event: T): T & {
  semanticRole: NotificationSemanticRole;
  attention: NotificationAttentionLevel;
  requiresAction: boolean;
  aggregationKey: string | null;
  objectRef: ReturnType<NotificationEventMetadata["objectExtractor"]>;
} {
  const metadata = resolveNotificationEventMetadata(event.eventType);
  const payload = event.payload ?? {};
  // The registry states what a type usually asks of its reader. A producer
  // that knows this particular event asks more - a return-case status change
  // that is an offer the buyer must accept or decline - says so with
  // payload.requiresAction = true, and the event is raised to an action. It can
  // only raise: a type registered as an action cannot be quietened by payload.
  const raisedToAction = payload.requiresAction === true && !metadata.requiresAction;
  return {
    ...event,
    semanticRole: metadata.semanticRole,
    attention: raisedToAction ? "action" : metadata.attention,
    requiresAction: metadata.requiresAction || raisedToAction,
    aggregationKey: metadata.aggregationTemplate(payload),
    objectRef: metadata.objectExtractor(payload),
  };
}
