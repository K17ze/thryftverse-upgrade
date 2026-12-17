/**
 * Listing-offer wire contracts — the server-authoritative offer lifecycle.
 *
 * Source of truth: backend/api/src/routes/listingOffers.ts (`mapRow` is the
 * single serializer every offer response is built by; `toIsoUtc` normalises
 * every timestamp to ISO-8601 before it leaves the process). GBP amounts are
 * major-unit numbers, never minor-unit strings.
 *
 * Type-only module: consumers use `import type`. There is no runtime parser —
 * the offer routes emit plain JSON and clients normalise dates at their own
 * boundary (mobile `normalizeOffer`, web mappers).
 */

/** `listing_offers.status` as the read path reports it — a `pending` row past
 *  its deadline reports 'expired' (lazy expiry projected by the same
 *  statement that selected the row). */
export type ListingOfferStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'expired'
  | 'cancelled'
  | 'countered';

/** `listing_checkout_reservations.status`, exactly as the table declares it
 *  (db/migrations/067_backend_workflow_closure.sql). */
export type CheckoutReservationStatus =
  | 'active'
  | 'converted'
  | 'expired'
  | 'cancelled';

/** The checkout hold an accepted offer owns. An offer that never placed an
 *  order owns none — that is stated as null in all three fields, which is a
 *  different fact from "the hold is live" (why `reservationExpired` is null
 *  rather than false when there is no hold to answer about). Only the two
 *  offers LIST reads join the reservation; every other offer response omits
 *  the fields entirely (see {@link WireListingOffer}). */
export interface CheckoutHoldFacts {
  /** The status the reservation table holds, not a client inference. */
  reservationStatus: CheckoutReservationStatus | null;
  /** When the hold ends, ISO-8601, authored and judged by the database clock. */
  reservationExpiresAt: string | null;
  /** Postgres's answer to "has this hold's deadline passed", computed in the
   *  same statement that read the offer. Null when there is no reservation. */
  reservationExpired: boolean | null;
}

/** One offer row as every offer route serialises it (`mapRow`). */
export interface ListingOffer extends CheckoutHoldFacts {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  offerPriceGbp: number;
  originalPriceGbp: number;
  counterRound: number;
  status: ListingOfferStatus;
  expiresAt: string;
  acceptedAt: string | null;
  declinedAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  conversationId: string | null;
  parentOfferId: string | null;
  /** Server-authored metadata. `metadata.source` is the private-offer
   *  discriminator: `'offer_to_likers'` marks the seller's fan-out to
   *  wishlist likers, `'private_offer'` a seller-authored send targeted at
   *  one conversation participant — both are the seller's private offer, and
   *  both name the row as such on every surface. Buyer-authored rows carry
   *  the composer's own discriminator (`'initial'`, `'detail_sheet'`) or
   *  none. `metadata.offerMessage` is the optional note the round's author
   *  wrote alongside it (eBay "add a message" parity); it is null/absent
   *  when no note was attached. */
  metadata: Record<string, unknown>;
  offeredByUserId: string;
  /** The order this offer is bound to once accepted — lets offer surfaces
   *  deep-link to order detail. Null until acceptance creates the order. */
  orderId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** An offer payload from a route that does NOT join the checkout
 *  reservation — the hold fields are absent there, and clients turn
 *  "absent" into null rather than a guess. */
export type WireListingOffer = Omit<
  ListingOffer,
  keyof CheckoutHoldFacts
> &
  Partial<CheckoutHoldFacts>;

/** The status filter vocabulary the offers LIST reads accept: the six
 *  persisted statuses plus `closed` — the family filter for every row that
 *  is not live-pending (the terminal statuses, plus pending rows past their
 *  deadline, which the read path renders as 'expired'). */
export type OfferListStatusFilter = ListingOfferStatus | 'closed';

/** A page of offers plus the instant the backend evaluated their liveness
 *  at. `serverNow` anchors every countdown — each `status` was computed
 *  against the database clock at that instant (`expired_now` is projected
 *  by the same statement that selected the rows). Null only when the page
 *  carried no rows.
 *
 *  `hasMore`/`nextCursor` belong to the paging read (GET /users/me/offers,
 *  keyset on (updated_at, id)): `hasMore` is the server's LIMIT+1 probe
 *  answer, and `nextCursor` names the last row the page carried — present
 *  only when `hasMore`. Reads that do not page omit both. */
export interface OfferListPage {
  offers: ListingOffer[];
  serverNow: string | null;
  hasMore?: boolean;
  nextCursor?: string | null;
}

/** The checkout an accepted offer created (`POST /offers/:id/accept`).
 *  `expiresAt` is ISO-8601 on both accept paths; `reservationStatus` and
 *  `expiresAt` are the reservation table's own values. A
 *  `reservationStatus: 'converted'` hold means checkout completed — the
 *  hold became the order. */
export interface AcceptedOfferCheckout {
  orderId: string;
  reservationId: string;
  reservationStatus: CheckoutReservationStatus;
  expiresAt: string | null;
  subtotalGbp?: number;
  platformChargeGbp?: number;
  totalGbp?: number;
}

export interface AcceptListingOfferResult {
  status: 'accepted';
  idempotentReplay: boolean;
  checkout: AcceptedOfferCheckout;
}

/** Advisory pre-submit floor check (`GET /listings/:id/offer-quote`). The
 *  floor itself is always server-computed — this quote only shapes the
 *  composer before submit; a stale quote still loses to the 422
 *  OFFER_BELOW_FLOOR rejection. */
export interface OfferQuote {
  /** Whether an offer at this amount would be accepted into review. */
  accepted: boolean;
  /** 'below_floor' | 'listing_unavailable' — absent on acceptance. */
  reason?: string;
  /** The computed floor in GBP — emitted whenever the listing has one. */
  floorPriceGbp?: number;
  /** True when the honest next step is messaging the seller. */
  messageSeller?: boolean;
}

/** `POST /listings/:id/offers` request body. */
export interface CreateListingOfferInput {
  listingId: string;
  offerPriceGbp: number;
  expiryHours?: number;
  conversationId?: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
  /** The optional note the author writes alongside this opening offer. The
   *  server stores it as `metadata.offerMessage` and every offer read returns
   *  it there. Omit it (or send an empty string) to attach no note. The server
   *  caps it at 500 trimmed characters and rejects a longer one. */
  message?: string;
  /** Seller-authored targeting: when present the caller must be the listing's
   *  seller, and the offer is authored TO this user — one private-offer row
   *  (`offered_by_user_id` = seller, `buyer_id` = the target,
   *  `metadata.source = 'private_offer'`) that reuses the offer-to-likers
   *  fan-out's row semantics and the whole lifecycle. The server gates it to
   *  conversation participants (a DM must exist between the two; a supplied
   *  `conversationId` must be that thread), refuses to clobber a target that
   *  already holds a live pending offer on the listing (409
   *  OFFER_ALREADY_PENDING), and never floor-checks the seller's own price.
   *  Omit it for every buyer-authored create. */
  targetUserId?: string;
}

/** `POST /offers/:id/counter` request body. */
export interface CounterListingOfferInput {
  offerPriceGbp: number;
  expiryHours?: number;
  conversationId?: string;
  idempotencyKey: string;
  /** The optional note the author writes alongside this counter. Stored and
   *  returned exactly as {@link CreateListingOfferInput.message}. */
  message?: string;
}

/** Seller-authored fan-out (`POST /listings/:id/offers-to-likers`). The
 *  batch is idempotent on `idempotencyKey` — a retried submit reports the
 *  prior fan-out instead of double-sending. */
export interface SendOfferToLikersInput {
  listingId: string;
  /** Target price in GBP. The server also accepts discountPercent alone. */
  offerPriceGbp: number;
  discountPercent?: number;
  expiryHours?: number;
  includeFreeShipping?: boolean;
  message?: string;
  maxRecipients?: number;
  idempotencyKey: string;
}

export interface OfferToLikersResult {
  batchKey: string;
  /** Total wishlist likers on the listing (excluding the seller). */
  likerCount: number;
  /** Offers actually created in this batch. */
  created: number;
  /** Likers not offered — already negotiating, or beyond the batch cap. */
  skipped: number;
  idempotent: boolean;
}

/** What any source in this app knows about a party being away: the
 *  published return instant if there is one, and the away message the
 *  party wrote if they wrote one. Both are server-stated (GET /sellers/:id
 *  and the 409 SELLER_AWAY body); nothing here is inferred. */
export interface SellerPauseFacts {
  awayUntil: string | null;
  awayMessage: string | null;
}
