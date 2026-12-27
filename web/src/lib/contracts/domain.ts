/**
 * Domain contracts — 1:1 port of frontend/src/domain/* for the web app.
 * Kept structurally identical so fixtures and live API payloads map cleanly.
 */

import type { CheckoutVerification, VerificationPath } from './verification';
import type { SellerPolicySnapshot, StorefrontPolicies } from '../api/services/storefront';
import type {
  DispatchExtension as CanonicalDispatchExtension,
  FulfilmentSnapshot as CanonicalFulfilmentSnapshot,
  OrderAuthenticationStatus as CanonicalOrderAuthenticationStatus,
  OrderSaleReceipt as CanonicalOrderSaleReceipt,
  SaleReceiptClipStatus as CanonicalSaleReceiptClipStatus,
  SaleReceiptTimelineEntry as CanonicalSaleReceiptTimelineEntry,
} from '../../../../packages/contracts/orders';
import type { ChatConversationType } from '../../../../packages/contracts/chat';
import { isOfferableListing } from '../../../../packages/domain/listingCapabilities';

export type ListingCondition =
  | 'New with tags'
  | 'New without tags'
  | 'Very good'
  | 'Good'
  | 'Satisfactory';

export interface ListingMediaDerivative {
  width: number;
  uri: string;
}

export interface ListingMediaRecord {
  kind: 'image' | 'video';
  uri: string;
  url?: string;
  /** Natural pixel dims of the stored asset (post-EXIF orientation) —
   *  the per-image CLS/art-direction contract `images: string[]` can't
   *  express. `null` means the pipeline hasn't measured it yet; consumers
   *  must never backfill a plausible-looking number. */
  width?: number | null;
  height?: number | null;
  blurhash?: string | null;
  lqip?: string | null;
  focalPoint?: { x: number; y: number } | null;
  poster?: string | null;
  derivatives?: ListingMediaDerivative[];
}

export interface ListingSeller {
  id: string;
  username: string | null;
  avatar: string | null;
  rating?: number | null;
  reviewCount?: number | null;
  /** Share of scored 4-5★ reviews, whole percent — null when the seller has
   *  no scored review (GET /listings/:id trimmed projection + /sellers/:id).
   *  Fail-closed: no value, no claim. */
  positiveFeedbackPct?: number | null;
  /** Three-way review decomposition over the same scored set — render only
   *  non-zero segments; the whole family is 0/null for an unrated seller. */
  positiveReviews?: number | null;
  neutralReviews?: number | null;
  negativeReviews?: number | null;
  location?: string | null;
  verified?: boolean | null;
  /** Fixture seller preference used by checkout demos. Live checkout reads
   *  this from the server trust summary instead of trusting listing payloads. */
  combinedPostage?: boolean;
  /** Mobile ListingDetailSeller parity — suppresses purchase CTAs while the
   *  seller is away (listingDetailContract.ts CommerceActionDock). */
  holidayMode?: boolean;
  reachState?: 'normal' | 'limited' | 'suspended' | null;
}

/** Returns terms the seller set on the listing — mirrors the mobile
 *  ReturnPolicy contract carried in the /listings/:id commerce block.
 *  `accepted === null` means "the server did not say" — render the honest
 *  fallback, not a fabricated policy. */
export interface ListingReturnPolicy {
  accepted: boolean | null;
  windowDays?: number | null;
  conditions?: string | null;
  /** Server-authored summary string — rendered verbatim when present. */
  summary?: string | null;
}

export interface Listing {
  id: string;
  title: string;
  brand: string | null;
  size: string | null;
  condition: ListingCondition;
  price: number;
  originalPrice?: number;
  priceWithProtection?: number;
  images: string[];
  media?: ListingMediaRecord[];
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  likes: number;
  views?: number;
  /** Seller-declared postage cost (migration 424) — GBP minor units.
   *  NULL/absent = undeclared: the tile states postage posture only,
   *  never a figure. 0 = the seller covers postage. Seller-stated, not a
   *  platform quote — the checkout quote remains the authority. */
  shippingCostMinor?: number | null;
  /** Active paid bump (migration 423) — server-stamped from the bump row;
   *  `bumpedUntil` is the ISO expiry. No row ⇒ both absent ⇒ no marker. */
  isBumped?: boolean;
  bumpedUntil?: string | null;
  promoted?: boolean;
  disclosure?: string | null;
  promotionId?: string | null;
  isSold?: boolean;
  /**
   * What `listings.status` can hold, plus the two input aliases the shared vocabulary resolves
   * (`reserved` → a completed sale, `removed` → deleted) and the client-side 'unknown' sentinel for a
   * claim the schema cannot hold. The spellings are not a free choice: `packages/domain/listingStatus`
   * declares them and pins them to the migration's CHECK constraint, and a status the schema has
   * retired must not stay a state a surface branches on.
   */
  status?:
    | 'draft'
    | 'active'
    | 'paused'
    | 'sold'
    | 'deleted'
    | 'risk_pending'
    | 'scheduled'
    | 'reserved'
    | 'removed'
    | 'unknown';
  /**
   * Which of migration 305's `pause_source` provenances is holding a paused listing — the field that
   * separates the seller's own pause from another buyer's checkout, a live auction, or a co-own asset.
   * The detail payload emits it (backend/api/src/index.ts:18933); a listing is unpaused with it
   * cleared. Without it a page can only say "unavailable", and the honest reading of a checkout hold
   * becomes "paused by the seller" — a statement about the wrong person.
   */
  holdSource?: 'seller' | 'checkout_reservation' | 'auction' | 'coown_asset' | null;
  sellerId: string;
  seller?: ListingSeller | null;
  category: string;
  subcategory?: string | null;
  description: string;
  createdAt?: string;
  /** Row's last-write timestamp (GET /listings/:id) — the optimistic
   *  concurrency token PATCH expects back as `expectedUpdatedAt`. */
  updatedAt?: string;
  /** The queued go-live instant (ISO-8601) — emitted by the detail and
   *  owner-listings endpoints for scheduled rows; null on every
   *  non-scheduled row. Scheduled rows render "Goes live …" and the
   *  Reschedule verb preselects from it. */
  scheduledAt?: string | null;
  auctionEndsAt?: string | null;
  /** Live-auction market state the list wire may project onto the row
   *  (the /auctions endpoints carry it; the /listings browse route emits
   *  `auctionEndsAt` only — bid fields stay absent there and tiles render
   *  nothing for them). Absent means "the wire didn't say", never 0. */
  bidCount?: number | null;
  currentBid?: number | null;
  /**
   * The seller's own decision about offers, as the wire spells `listings.accepts_offers` (migration
   * 378, NOT NULL DEFAULT true). The detail and search payloads emit it as `openToOffers`
   * (backend/api/src/index.ts:18968) and the offer route answers 409 OFFERS_DISABLED on it, so a page
   * that renders "Make an offer" without reading it is showing a control that can only produce an
   * error. Absent means the payload did not project the column, which is not a decision: read it
   * through `isOfferableListing`, never as a bare truthy check.
   */
  openToOffers?: boolean | null;
  /** Seller-declared offer floor — % of list price below which offers are
   *  rejected server-side (OFFER_BELOW_FLOOR). 0/null = no floor. The
   *  server-computed GBP floor rides beside it so clients never recompute. */
  minOfferPct?: number | null;
  offerFloorGbp?: number | null;
  shippingMethod?: string | null;
  shippingPayer?: string | null;
  /** Seller declared in-person collection (wire `shippingOptions.localPickup`,
   *  validated by lib/listingCommerceFields). Fail-closed: only a declared
   *  `true` carries the pickup line — absent stays undefined, never false. */
  localPickup?: boolean;
  /** The raw declared shipping contract (wire `shippingOptions` blob), as
   *  the serializer stated it. Retained so an edit that can no longer
   *  restate a contract it authored (payer switched away from seller-pays)
   *  can CLEAR the stale web-shaped declaration instead of leaving a
   *  `mode:'free'` row contradicting `shipping_payer` — while contracts the
   *  web composer never authored (mobile's `calculated` shape) are left
   *  untouched rather than destroyed. Unknown to display surfaces; this is
   *  the edit flow's stale-contract guard's read. */
  shippingOptions?: unknown;
  /** Delivery charge in GBP when the buyer pays postage — the live
   *  commerce block's `shippingPrice`. Absent (not zero) when unknown. */
  shippingPrice?: number | null;
  /** ISO date bounds for the estimated delivery window (commerce block). */
  estimatedDeliveryStart?: string | null;
  estimatedDeliveryEnd?: string | null;
  /** Seller-set returns terms (commerce block `returnPolicy`). */
  returnPolicy?: ListingReturnPolicy | null;
  /** Seller's dispatch SLA in days when the contract carries one —
   *  the PDP falls back to the platform default (lib/commerce/dispatch)
   *  when it doesn't. */
  dispatchSlaDays?: number | null;
  featured?: boolean | null;
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  /** Seller-declared sustainability labels, not platform-verified facts. */
  sustainabilityTags?: string[];
  /** Detail-payload engagement rollup (spec 04_DIRECT §5) — the PDP
   *  demand line reads these; absent means the server didn't project
   *  them, never "zero demand". */
  activeOfferCount?: number;
  collectionSaveCount?: number;
  questionCount?: number;
  /** Item-evidence columns emitted by GET /listings/:id. */
  materialComposition?: string | null;
  weightKg?: number | null;
  /** Seller-declared per-category specifics (listings.attributes JSONB,
   *  migration 328) — scalar values only; the PDP evidence ledger resolves
   *  keys like colour/measurements/provenance from this map. */
  attributes?: Record<string, string | number | boolean> | null;
  /** Seller-declared colour — the listings.attributes 'colour' value the
   *  backend projects into listings.colour (migration 418, lowercased).
   *  Null/absent means the row declares no colour; the colour facet and
   *  any tile chrome read only what the row states, never a text guess. */
  colour?: string | null;
  /** Seller-declared material — same projection, listings.material. */
  material?: string | null;
  /** Platform buyer-protection fee at the row's price — server-computed by
   *  lib/orderPricing.ts on the list wires (the same formula the PDP
   *  commerce block and checkout quote use). The tile's "incl. protection"
   *  figure reads this (or the commerce block's verifiable sum), never a
   *  client-side rate. Absent when the wire didn't project it. */
  buyerProtectionFeeGbp?: number | null;
  /** Real authentication pipeline state (commerce block) — 'verified'
   *  carries the badge label; 'in_progress' means a request is live;
   *  'eligible'/'not_offered' make no public claim. */
  authenticity?: {
    status: 'not_offered' | 'eligible' | 'in_progress' | 'verified';
    label?: string;
  } | null;
  /** Buyer-protection policy the commerce block declares for this item. */
  protectionPolicy?: {
    available: boolean;
    label?: string | null;
    summary?: string | null;
  } | null;
  /** Published shop text (commerce block `sellerPolicies`); never
   *  interpreted as eligibility or a delivery guarantee. */
  sellerPolicies?: StorefrontPolicies | null;
}

/** Production discovery-tile contract — mirrors contracts/DiscoveryListingSummary.ts. */
export interface DiscoverySellerSummary {
  id: string;
  username: string | null;
  avatar: string | null;
  verified?: boolean | null;
}

export interface DiscoveryListingSummary {
  id: string;
  title: string;
  brand: string | null;
  size: string | null;
  condition: ListingCondition | null;
  price: number | null;
  originalPrice?: number;
  priceWithProtection?: number;
  images: string[];
  media?: ListingMediaRecord[];
  mediaAspectRatio?: number | null;
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  likes: number | null;
  views?: number;
  /** Seller-declared postage cost (migration 424) — GBP minor units;
   *  absent/NULL = undeclared (posture-only caption, never a figure). */
  shippingCostMinor?: number | null;
  isBumped?: boolean;
  bumpedUntil?: string | null;
  promoted?: boolean;
  disclosure?: string | null;
  promotionId?: string | null;
  isSold?: boolean;
  status?: Listing['status'];
  sellerId: string;
  seller?: DiscoverySellerSummary | null;
  category: string;
  subcategory?: string | null;
  createdAt?: string;
  sustainabilityGrade?: 'A' | 'B' | 'C' | 'D' | null;
  /** Seller-declared sustainability labels, not platform-verified facts. */
  sustainabilityTags?: string[];
  shippingPayer?: string | null;
  shippingPrice?: number | null;
  /** Live-auction market state (pass-through of Listing's wire fields) —
   *  drives the tile's quiet `£X · N bids · Ends in h:mm` row. Any absent
   *  leg simply doesn't render; nothing is back-filled. */
  auctionEndsAt?: string | null;
  bidCount?: number | null;
  currentBid?: number | null;
  /** Resolved offerability — see `listingOpenToOffers`. `null` only when
   *  a row bypassed the mapper (hand-built summary literals); tiles gate
   *  on `=== true` so an unresolved row makes no offer claim. */
  openToOffers?: boolean | null;
  /** Demand counters (detail-payload engagement rollup) — the tile's
   *  demand row reads these before falling back to `likes`. Absent
   *  means the wire didn't project them, never "zero demand". */
  activeOfferCount?: number;
  collectionSaveCount?: number;
  authenticity?: {
    status: 'not_offered' | 'eligible' | 'in_progress' | 'verified';
    label?: string;
  } | null;
}

/**
 * Is this listing open to offers? The same question the offer routes answer with 409 OFFERS_DISABLED
 * and the native product page answers with `capabilities.canOffer`, resolved once in
 * packages/domain/listingCapabilities: buyable on its own terms, and not closed to offers by the
 * seller's own `accepts_offers` column.
 *
 * A facet count and a filter must use this exact predicate. Counting offerability by a list of status
 * words held here is how a count could advertise an offer the route would refuse — the worst kind of
 * control, one whose only possible outcome is an error.
 */
export function listingOpenToOffers(
  l: Pick<Listing, 'isSold' | 'status' | 'price' | 'sellerId'> & {
    openToOffers?: boolean | null;
    holdSource?: Listing['holdSource'];
  },
): boolean {
  return isOfferableListing(l);
}

export function mapListingToDiscoverySummary(source: Listing): DiscoveryListingSummary {
  return {
    id: source.id,
    title: source.title,
    brand: source.brand ?? null,
    size: source.size ?? null,
    condition: source.condition ?? null,
    price: source.price ?? null,
    originalPrice: source.originalPrice,
    // The commerce block's verifiable sum wins; the list wires' server-
    // computed fee (migration-418 wave) derives the same figure when the
    // summary was built from a list row. Both are server truth — the tile
    // never re-derives a rate.
    priceWithProtection:
      source.priceWithProtection ??
      (typeof source.buyerProtectionFeeGbp === 'number' && source.price != null
        ? source.price + source.buyerProtectionFeeGbp
        : undefined),
    images: source.images,
    media: source.media,
    mediaAspectRatio: source.mediaAspectRatio ?? null,
    mediaWidth: source.mediaWidth ?? null,
    mediaHeight: source.mediaHeight ?? null,
    likes: source.likes ?? null,
    views: source.views,
    shippingCostMinor: source.shippingCostMinor,
    isBumped: source.isBumped,
    bumpedUntil: source.bumpedUntil,
    promoted: source.promoted === true ? true : undefined,
    disclosure: source.promoted === true ? (source.disclosure ?? null) : undefined,
    promotionId: source.promoted === true ? (source.promotionId ?? null) : undefined,
    isSold: source.isSold,
    status: source.status,
    sellerId: source.sellerId,
    seller: source.seller
      ? {
          id: source.seller.id,
          username: source.seller.username,
          avatar: source.seller.avatar,
          verified: source.seller.verified ?? null,
        }
      : null,
    category: source.category,
    subcategory: source.subcategory ?? null,
    createdAt: source.createdAt,
    sustainabilityGrade: source.sustainabilityGrade ?? null,
    sustainabilityTags: Array.isArray(source.sustainabilityTags) ? source.sustainabilityTags.filter((tag):tag is string=>typeof tag==='string') : [],
    shippingPayer: source.shippingPayer ?? null,
    shippingPrice: source.shippingPrice ?? null,
    auctionEndsAt: source.auctionEndsAt ?? null,
    bidCount: source.bidCount ?? null,
    currentBid: source.currentBid ?? null,
    openToOffers: listingOpenToOffers(source),
    activeOfferCount: source.activeOfferCount,
    collectionSaveCount: source.collectionSaveCount,
    authenticity: source.authenticity ?? null,
  };
}

// ============================================================================
// DISCOVERY FEED UNITS — mirrors contracts/discoveryFeedUnit.ts
// ============================================================================

interface FeedUnitBase {
  id: string;
  span?: number;
}

export interface ListingFeedUnit extends FeedUnitBase {
  type: 'listing';
  listing: DiscoveryListingSummary;
}

export interface LookFeedUnit extends FeedUnitBase {
  type: 'look';
  lookId: string;
  coverImageUri: string;
  coverAspectRatio?: number | null;
  /** Natural pixel dims of the cover asset — see `Look.coverWidth`. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  creatorUsername?: string | null;
  creatorAvatarUri?: string | null;
  itemCount?: number | null;
}

export interface PosterFeedUnit extends FeedUnitBase {
  type: 'poster';
  storyId: string;
  coverUri: string;
  aspectRatio?: number | null;
  /** Natural pixel dims of the cover asset — see `Poster.coverWidth`. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  authorUsername?: string | null;
  authorAvatarUri?: string | null;
}

export interface MoodboardFeedUnit extends FeedUnitBase {
  type: 'moodboard';
  moodboardId: string;
  coverUri: string;
  aspectRatio?: number | null;
  /** Natural pixel dims of the cover asset — see `Moodboard.coverWidth`. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  title?: string | null;
  ownerUsername?: string | null;
}

export interface EditorialFeedUnit extends FeedUnitBase {
  type: 'editorial';
  mediaUri: string;
  aspectRatio?: number | null;
  /** Natural pixel dims of the media asset — null/absent means the source
   *  never measured it; the unit renders `aspectRatio` (the authored crop)
   *  or falls back honestly, it never fabricates geometry. */
  mediaWidth?: number | null;
  mediaHeight?: number | null;
  headline?: string | null;
  kicker?: string | null;
  href?: string | null;
}

export interface RecommendationBreakFeedUnit extends FeedUnitBase {
  type: 'recommendation_break';
  headline: string;
  listings: DiscoveryListingSummary[];
}

export type DiscoveryFeedUnit =
  | ListingFeedUnit
  | LookFeedUnit
  | PosterFeedUnit
  | MoodboardFeedUnit
  | EditorialFeedUnit
  | RecommendationBreakFeedUnit;

// ============================================================================
// USER / SOCIAL
// ============================================================================

export interface User {
  id: string;
  username: string;
  /** Display name distinct from the @handle — native ProfileHero leads
   *  with it; the handle stays the identity anchor. */
  displayName?: string;
  avatar: string;
  coverPhoto?: string;
  /** Cover video URL — native renders a muted loop in the profile hero. */
  coverVideo?: string;
  /** Member-since timestamp — drives the "Joined {date}" trust line. */
  createdAt?: string;
  rating: number;
  reviewCount: number;
  location: string;
  followers: number;
  following: number;
  isVerified: boolean;
  badges: string[];
  lastSeen: string;
  listingCount: number;
  bio?: string;
  website?: string;
  pronouns?: string;
  /** Free-form or preset gender string (PATCH /users/me `gender`). */
  gender?: string;
  /** AI-generated-content creator disclosure flag. */
  isAiCreator?: boolean;
  identityVerified?: boolean;
  sellerVerified?: boolean;
  trustLevel?: 'none' | 'email' | 'identity' | 'seller';
}

export interface Review {
  id: string;
  /** The user this review is about (the seller being rated). */
  userId: string;
  reviewerId: string;
  reviewerName: string;
  /** The reviewer's public handle — the /u/[username] link leg. Emitted
   *  by the wire but absent on rows persisted before it shipped. */
  reviewerUsername?: string | null;
  reviewerAvatar: string;
  rating: number;
  text: string;
  date: string;
  isAutomatic: boolean;
  /** Why the platform auto-generated the row (e.g. 'order_completed'). */
  autoReason?: string | null;
  /** Buyer-attached photo evidence (moderated URLs). */
  photoUrls?: string[];
  /** The seller's public response to the review, when they replied. */
  sellerResponse?: { text: string; createdAt: string } | null;
  /** The listing the reviewed order was for — context link on the row. */
  listing?: { id: string; title: string; imageUrl: string | null } | null;
}

// ============================================================================
// CHAT / INBOX
// ============================================================================

export interface MessageReaction {
  emoji: string;
  userIds: string[];
  count?: number;
  reactedByMe?: boolean;
}

/** A poll attached to a chat message — the backend embeds it on the
 *  message row (`chat_polls` joined at serialize time). `voteCounts` is
 *  the per-option tally; `myVotes` is the viewer's own option indexes.
 *  Anonymous polls never carry voter identity past this projection —
 *  the realtime broadcast strips it. */
export interface ChatPoll {
  id: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
  isAnonymous: boolean;
  closesAt?: string;
  voteCounts: number[];
  myVotes: number[];
}

export interface Message {
  id: string;
  senderId: string;
  text?: string;
  offerPrice?: number;
  originalPrice?: number;
  /** Id of the backing offer record — the handle the card needs to reach
   *  the real accept/decline/counter write path (mobile threads offerId
   *  through its offer messages). Absent on legacy fixture messages. */
  offerId?: string;
  offerStatus?: 'pending' | 'accepted' | 'declined' | 'countered' | 'expired' | 'cancelled';
  isSystem?: boolean;
  systemTitle?: string;
  timestamp: string;
  itemImage?: string;
  type?: 'text' | 'offer' | 'offer_declined' | 'purchase_status' | 'system' | 'commerce_state' | 'media' | 'listing_share' | 'voice' | 'document';
  sender?: 'me' | 'other' | 'system';
  listing?: {
    id: string;
    title: string;
    price: number;
    originalPrice?: number;
    images?: string[];
    image?: string;
    brand?: string | null;
    sellerId?: string | null;
    size?: string;
    condition?: string;
    sellerUsername?: string;
    isSold?: boolean;
    /** The seller's published standing, written with the card by the read path
     *  (backend/api/src/lib/listingChatCardFacts.ts): the average over published
     *  reviews and how many there are. Both belong together - a score with no
     *  reviews behind it states nothing - so neither is here when the record has
     *  no standing. Absent is never a zero. */
    sellerRating?: number | null;
    sellerReviewCount?: number;
  };
  mediaUri?: string;
  /** Media flavour for mediaUri — drives the 'Photo' / 'Video'
   *  preview grammar and bubble treatment (mirrors mobile mediaType). */
  mediaType?: 'image' | 'video';
  /** Poster still for video media — the mediaUri may be an HLS playlist
   *  no image loader can decode; bubbles render this instead. */
  posterUri?: string;
  /** Voice message receipt — duration in ms + optional waveform samples
   *  (0..1) the bubble renders as bars. Mirrors mobile voice fields. */
  voiceUri?: string;
  voiceDurationMs?: number;
  voiceWaveform?: number[];
  /** Document attachment — renders a document row, never an image bubble. */
  documentUri?: string;
  documentName?: string;
  documentMimeType?: string;
  /** Threaded reply preview — resolved by the caller from
   *  replyToMessageId against the loaded message set. */
  replyTo?: { senderName: string; text: string } | null;
  /** Display label for the sender in group threads — hydrated from
   *  participantProfiles (displayName ?? username). */
  senderLabel?: string;
  reactions?: MessageReaction[];
  /** Embedded poll — renders the poll block in place of the text body. */
  poll?: ChatPoll;
  replyToMessageId?: string;
  isEdited?: boolean;
  isDeleted?: boolean;
  readStatus?: 'sending' | 'sent' | 'delivered' | 'read';
}

export interface Conversation {
  id: string;
  participantId: string;
  participantName: string;
  participantAvatar: string;
  participantVerified?: boolean;
  lastMessage: string;
  lastMessageTime: string;
  unread: boolean;
  isOnline?: boolean;
  listing?: {
    id: string;
    title: string;
    price: number;
    image?: string;
    isSold?: boolean;
    /** Listing owner — resolves the quick-reply role seat. */
    sellerId?: string;
    /** The owner's published standing, read server-side from the same published-review
     *  rule the shared listing card in this thread uses. Both belong together: a score
     *  without its count is the half that carries no meaning (§36.3). Absent means the
     *  standing was not read — nothing renders. A null rating with no reviews means the
     *  same thing stated honestly: no one has said anything about this seller yet. */
    sellerRating?: number | null;
    sellerReviewCount?: number;
  };
  messages: Message[];
  isRequest?: boolean;
  /** Thread kind — absent on legacy fixtures means 'dm'. */
  type?: ConversationType;
  /** Group title (type === 'group'). */
  title?: string;
  /** Group description — renders as the dismissible info bar in-thread. */
  description?: string;
  /** Group photo — takes precedence over the member mosaic. */
  avatar?: string;
  /** Wide cover photo banner (group info surface). */
  coverPhoto?: string;
  /** All participant ids including the viewer ('me'). */
  participantIds?: string[];
  /** Lightweight member profiles — drives the mosaic, sender labels and
   *  member counts without a per-user fetch. */
  participantProfiles?: ConversationParticipant[];
  /** Server-derived unread count — renders as a count badge when > 1. */
  unreadCount?: number;
  /** Live per-viewer conversation state (notification mute). Local
   *  overrides in inboxPrefs take display precedence while a write is
   *  in flight; absent = not muted. */
  isMuted?: boolean;
  /** Live per-viewer archive flag — mirrors the backend conversation
   *  state so archived threads stay out of All across devices. */
  isArchived?: boolean;
  /** Per-viewer server pin state, projected from pinnedRank. */
  isPinned?: boolean;
}

// ============================================================================
// NOTIFICATIONS
// ============================================================================

/**
 * Richer notification contract — mirrors the mobile NotificationCard:
 * per-kind grammar, actor-aware leading visual, deep-link route and an
 * explicit read cursor (no client-side unread seeding).
 */
export type NotificationKind =
  | 'like'
  | 'offer'
  | 'price_drop'
  | 'follow'
  | 'order'
  | 'review'
  | 'new_item'
  | 'saved_search_match'
  | 'auction'
  | 'system';

export interface NotificationEntry {
  id: string;
  kind: NotificationKind;
  /** Full sentence — "dankdunksuk sent you a counter-offer on …". */
  text: string;
  /** Compact relative-time label ('2m', 'Yesterday', '3d', '2w'). */
  time: string;
  /** Leading visual — actor avatar or item thumbnail. */
  image?: string;
  /** True when the leading visual is an actor avatar (follows, reviews). */
  isActor?: boolean;
  /** Deep link — item, order, profile or surface route. */
  href?: string;
  /** Explicit read cursor — fixtures carry it honestly. */
  unread?: boolean;
  /** Actor id from the wire — powers the in-row Follow back on follow
   *  rows, no directory lookup. */
  actorUserId?: string;
  /** Actor handle — the wire's web-resolvable username (/u/* target). */
  actorUsername?: string;
  /** Actor display name — leads the "X and N others…" grouped copy
   *  (native actorDisplayName || actorUsername). */
  actorDisplayName?: string;
  /** Event timestamp — powers the 24h aggregation window. */
  createdAt?: string;
  /** V2 aggregation key from the wire (e.g. "listing:l5") — events
   *  sharing it collapse into one card within the window. */
  aggregationKey?: string;
  /** V2 structured object reference — the grouped sentence's object
   *  label and the entity behind the fallback group key. */
  objectRef?: {
    type: string;
    id: string;
    label?: string;
    imageUrl?: string;
  };
  /** Member event ids behind an aggregated card — mark-read/dismiss fan
   *  out to these; the synthetic `agg:` id is a render key, not a
   *  server-resolvable event id. */
  aggregatedIds?: string[];
  /** Members that were unread when the card was built — mark-read fans
   *  out to these only; already-read members 404 server-side. */
  aggregatedUnreadIds?: string[];
  /** Group size behind an aggregated card — drives the "+N" badge. */
  aggregatedCount?: number;
  /** saved_search_match events carry the subscription they matched —
   *  saved-search surfaces count unread matches per search from it. */
  savedSearchId?: string;
}

// ============================================================================
// COMMERCE
// ============================================================================

export interface Address {
  id: string;
  name: string;
  street: string;
  city: string;
  postcode: string;
  isDefault: boolean;
}

export interface PaymentMethod {
  id: string;
  type: 'card' | 'bank_account';
  last4: string;
  brand?: 'visa' | 'mastercard' | 'amex';
  bankName?: string;
  expiry?: string;
  isDefault: boolean;
}

export interface Order {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  status: 'pending' | 'shipped' | 'delivered' | 'cancelled';
  totalPrice: number;
  trackingNumber?: string;
  createdAt: string;
}

export interface Transaction {
  id: string;
  type: 'sale' | 'purchase' | 'withdrawal' | 'refund';
  amount: number;
  status: 'completed' | 'pending';
  date: string;
  description: string;
}

// ============================================================================
// ORDER WORKFLOW — port of the mobile order vocabulary
// (frontend/src/components/orders/orderCapabilities.ts + commerceApi
// contracts). The base Order.status union stays narrow for legacy surfaces;
// CommerceOrder carries the full server vocabulary the capability resolver
// understands ('created' | 'paid' | 'shipped' | 'in transit' | ...).
// ============================================================================

/**
 * Full order status vocabulary — mirrors the backend/mobile states. Web
 * fixture orders may still carry the legacy 'pending' (alias of 'paid').
 */
export type OrderWorkflowStatus =
  | 'created'
  | 'paid'
  | 'pending' // legacy web fixture vocabulary — treated as 'paid'
  | 'processing'
  | 'preparing'
  | 'shipped'
  | 'in transit'
  | 'out for delivery'
  | 'delivered'
  | 'completed'
  | 'cancelled'
  | 'refunded'
  | 'refunding'
  | 'delivery failed'
  | 'returned';

/**
 * Immutable purchased-shipping snapshot — survives the seller's later
 * shipping-settings changes (mobile P0.2). The seller's dispatch flow shows
 * the exact service the buyer paid for.
 *
 * Canonical wire shape — packages/contracts/orders FulfilmentSnapshot.
 */
export type FulfilmentSnapshot = CanonicalFulfilmentSnapshot;

/**
 * Seller-proposed dispatch extension — only 'pending' extensions surface on
 * the order payload; accepted/declined ones are folded into shipByDate.
 *
 * Canonical wire shape — packages/contracts/orders DispatchExtension.
 */
export type DispatchExtension = CanonicalDispatchExtension;

/** One carrier-scan event on the parcel trail — authored evidence, not a
 *  fabricated promise. `tone` marks failure/exception events. */
export interface OrderTrackingEvent {
  id: string;
  at: string;
  label: string;
  detail?: string | null;
  location?: string | null;
  tone?: 'normal' | 'warning' | 'danger';
}

/** Canonical pipeline vocabulary — packages/contracts/orders
 *  OrderAuthenticationStatus. */
export type OrderAuthenticationStatus = CanonicalOrderAuthenticationStatus;

export interface OrderAuthenticationBadge {
  type: 'AI_VERIFIED' | 'EXPERT_VERIFIED' | 'LAB_CERTIFIED' | string;
  method: string;
  certificateId: string;
}

/** Live verification-pipeline record — mirrors mobile OrderAuthentication. */
export interface OrderAuthentication {
  orderId: string;
  status: OrderAuthenticationStatus;
  badge?: OrderAuthenticationBadge | null;
  updatedAt?: string;
}

// ── Live sale receipt (W28-A) ─────────────────────────────────────────────
// Party-gated sale-moment receipt for orders won during a live show —
// mirrors GET /orders/:id/sale-receipt. `receipt: null` on the wire means
// the order was not a live sale (honest absence, not an error).

/** Clip verdicts the API emits — each non-'available' state is an honest
 *  reason, never a fabricated clip. Canonical — packages/contracts/orders
 *  SaleReceiptClipStatus. */
export type SaleReceiptClipStatus = CanonicalSaleReceiptClipStatus;

/** One sanitized sale-moment entry — 'bid' rows come from the bid ledger,
 *  'lot.*' rows from the lot event log. Canonical — packages/contracts/orders
 *  SaleReceiptTimelineEntry. */
export type SaleReceiptTimelineEntry = CanonicalSaleReceiptTimelineEntry;

/** Canonical wire shape — packages/contracts/orders OrderSaleReceipt —
 *  plus the client-only `isPreview` fixture marker. */
export interface OrderSaleReceipt extends CanonicalOrderSaleReceipt {
  /** Client-side marker set only by fixture mode — the simulated receipt is
   *  always labelled as preview in the UI, never passed off as a clip. */
  isPreview?: boolean;
}

export type ReturnRemedy =
  | 'full_refund'
  | 'partial_refund'
  | 'replacement'
  | 'repair'
  | 'reject';

export type ReturnCaseStatus =
  | 'requested'
  | 'evidence_review'
  | 'approved'
  | 'rejected'
  | 'reverse_shipped'
  | 'received'
  | 'inspected'
  | 'remedy_proposed'
  | 'remedy_accepted'
  | 'appealed'
  | 'refund_confirmed'
  | 'closed';

/**
 * One attachment a return case's record holds, mirrors the mobile
 * returnsApi.ReturnCaseEvidenceItem and the backend's `return_case_evidence` rows
 * (backend routes/returns.ts, returnCaseEvidenceItemsSql; the per-attachment table
 * is 381_return_case_evidence_identity.sql). `id` is the identity the record issued
 * for the attachment and the value a removal is addressed to; `addedAt` is the
 * server's recorded time. Ordered as the record lists them.
 */
export interface ReturnCaseEvidenceItem {
  id: string;
  mediaUrl: string;
  addedAt: string;
}

/** Structured return/refund case attached to an order — mirrors the mobile
 *  returnsApi state machine. Only legal transitions render as actions. */
export interface ReturnCase {
  id: string;
  orderId: string;
  status: ReturnCaseStatus;
  reasonCategory: string;
  reasonLabel: string;
  /** What the buyer attached to the case — mirrors returnsApi `evidence`, one entry
   *  per attachment. This used to be a flat list of addresses, which could not name
   *  one of them. Absent when nothing was attached. */
  evidence?: ReturnCaseEvidenceItem[];
  /** Null = full refund requested. */
  requestedAmountGbp: number | null;
  proposedRemedy?: ReturnRemedy | null;
  remedyAmountGbp?: number | null;
  remedyNotes?: string | null;
  returnCarrier?: string | null;
  returnTrackingNumber?: string | null;
  returnLabelUrl?: string | null;
  /** The seller's declared return destination (migration 436), as this case
   *  read carries it. Null when the seller declared none or the read did not
   *  carry it — the surface says nothing about a null, never invents one
   *  (mirrors the mobile card's Return-to block). */
  sellerReturnAddress?: {
    name: string;
    street: string;
    city: string;
    postcode: string;
  } | null;
  /** Server-computed moment the buyer may ask Thryft to step in. */
  stepInEligibleAt?: string | null;
  appealedAt?: string | null;
  createdAt: string;
}

/**
 * Order record with the full workflow vocabulary and the server-derived
 * logistics fields the capability model consumes. Base Order stays
 * untouched — richer records widen status to string.
 */
export interface CommerceOrder extends Omit<Order, 'status'> {
  status: OrderWorkflowStatus | string;
  /** Server-stamped dispatch + delivery timestamps (ISO). */
  shippedAt?: string | null;
  deliveredAt?: string | null;
  /** Server-computed ship-by deadline (already folds accepted extensions). */
  shipByDate?: string | null;
  /** Server-derived estimated delivery (ISO). */
  estimatedDeliveryAt?: string | null;
  /** Server-derived escrow release estimate (ISO). */
  estimatedReleaseAt?: string | null;
  /** Server-derived inspection-window deadline for the buyer (ISO). */
  inspectionDeadlineAt?: string | null;
  /** Durable flag — the buyer paid for physical verification at checkout. */
  verificationRequested?: boolean;
  /**
   * O3 VerificationRecord linkage (migration 355) — the produced QC
   * artefact on this order and which trust path produced it
   * ('remote_check' = verify-then-dispatch on evidence; 'pre_verified' =
   * the listing carried a live record at checkout). Detail reads emit
   * these once the backend projects them; absent on pre-migration rows.
   */
  verificationRecordId?: string | null;
  verificationPath?: VerificationPath | null;
  /**
   * The server-published verification rule block on checkout-capable
   * order payloads — {requested, autoIncluded, thresholdGbp,
   * slaBusinessDays}. The client renders from it verbatim; absent means
   * the backend doesn't project the rule, never a client re-derivation.
   */
  verification?: CheckoutVerification | null;
  /**
   * Checkout instrument refs stamped on the order (detail read only —
   * GET /orders/:id emits them, the list projection omits them). The
   * order-bound checkout resume hydrates its selections from these, the
   * same fields the native CommerceOrder carries.
   */
  addressId?: number | null;
  paymentMethodId?: number | null;
  /** Carrier id the bound shipping quote charged — detail read only. */
  shippingCarrierId?: string | null;
  /** The buyer's delivery instruction for this order (migration 431, round
   *  4) — stated by the order itself; both parties read it. Null/absent on
   *  orders that carry none (the normal pre-migration state): the surfaces
   *  state nothing, never an empty note (§11). */
  deliveryNote?: string | null;
  dispatchExtension?: DispatchExtension | null;
  fulfilmentSnapshot?: FulfilmentSnapshot | null;
  /** Frozen quote-time shop policies (commerceApi.ts CommerceOrder) —
   *  absent on orders placed before the snapshot contract existed. */
  sellerPolicySnapshot?: SellerPolicySnapshot | null;
  /**
   * Wire fee split (GBP) — GET /orders/:id carries the real charge lines.
   * Present on live reads; fixture orders derive the same split from the
   * catalogue inside commerceOrderDetailFor instead.
   */
  subtotalGbp?: number;
  postageFeeGbp?: number;
  buyerProtectionFeeGbp?: number;
  /**
   * W26-B bundle discount (migration 346): the seller-funded amount off
   * the item subtotal and the percent that priced it. subtotalGbp is the
   * NET amount — the gross list price is listSubtotalGbp. Absent/zero on
   * orders written before the discount existed.
   */
  bundleDiscountGbp?: number;
  bundleDiscountPct?: number;
  listSubtotalGbp?: number;
  /**
   * Coupon money line (migrations 428/429): the buyer-applied seller coupon —
   * the deduction the order actually carried and the code snapshot taken at
   * creation (the receipt stays honest after the seller deletes the coupon
   * row). Absent/zero on orders written before coupons existed.
   */
  couponDiscountGbp?: number;
  couponCode?: string | null;
  /**
   * W30-A postage model v2 (migration 354): the server-persisted
   * classification of postageFeeGbp and the frozen group breakdown from
   * quote_snapshot.postage — the audit a receipt reads to name WHY a line
   * was free ("seller_covered") or shared ("combined_*"). null on orders
   * written before postage model v2.
   */
  postageModel?: 'per_item' | 'seller_covered' | 'combined_payer' | 'combined_member';
  postage?: {
    model: 'per_item' | 'seller_covered' | 'combined_payer' | 'combined_member';
    /** The listing's shipping_payer frozen at write — 'seller' lines
     *  bill the buyer £0 regardless of carrier label price. */
    shippingPayer: 'buyer' | 'seller' | null;
    /** The line's single-item buyer postage (0 when seller-covered). */
    itemPostageGbp: number;
    /** Combined-group facts — present on combined_* models only. */
    groupListingIds?: string[];
    groupPostageGbp?: number;
    payerListingId?: string | null;
  } | null;
  /** The carrier/service the parcel actually shipped with. */
  shippingProvider?: string | null;
  /** ISO timestamp the buyer's payment captured — anchors the paid
   *  milestone and the dispatch SLA clock. */
  paidAt?: string | null;
  /**
   * Server-computed escrow projection (GET /orders/:id): the scheduled
   * auto-release and the settled release timestamp (null until released).
   */
  moneyProjection?: {
    estimatedReleaseAt: string | null;
    releasedAt: string | null;
  } | null;
  /** Actual escrow-release instant — mirrors moneyProjection.releasedAt. */
  releasedAt?: string | null;
  /**
   * Recorded seller SLA defect (migration 284) — the platform's
   * auto-feedback sweep flagged the order past its effective ship-by. A
   * platform notice, never buyer-authored feedback.
   */
  slaBreach?: {
    breachType: string;
    shipBy: string;
    detectedAt: string;
  } | null;
  /** Hosted carrier label artifact — present once the label path ran. */
  shippingLabelUrl?: string | null;
  /**
   * Checkout-reservation deadline (ISO) — a 'created' order holds the
   * listing until this instant; the listing returns to sale after it.
   * Emitted by the checkout responses; absent on older rows.
   */
  checkoutExpiresAt?: string | null;
  /**
   * The buyer-silence horizon the auto-feedback sweep records at (ISO-8601)
   * — the same anchor + window + no-review guard the sweep evaluates
   * (backend lib/autoFeedback.ts). The review-defer disclosure renders this
   * date; a client must never compute one from deliveredAt. Null when the
   * order cannot earn the projection: not a reviewable status, a review row
   * already exists, or no anchor timestamp. Emitted by both the list and
   * detail reads.
   */
  autoFeedbackAt?: string | null;
  /**
   * Server-computed review flag — TRUE only when a buyer-authored review
   * exists (platform auto-feedback rows don't set it). Emitted on the
   * orders LIST read; the detail endpoint omits it — detail surfaces read
   * the verdict from GET /orders/:id/review instead.
   */
  hasReview?: boolean;
  /**
   * Server-computed open-resolution flag — an open protection ticket or
   * non-closed return case. Emitted on both the list and detail reads so
   * the capability model never depends on a separately-fetched ticket
   * store that may lag.
   */
  hasOpenResolution?: boolean;
}

// ============================================================================
// CONTENT ENTITIES
// ============================================================================

export interface Look {
  id: string;
  creatorId: string;
  coverImageUri: string;
  /** Stable published media asset ID when the API exposes provenance data. */
  mediaAssetId?: string | null;
  coverAspectRatio?: number | null;
  /** Natural pixel dims of the cover file — the per-image CLS and
   *  art-direction signal. `coverAspectRatio` stays the authored crop when
   *  both exist; `null` means the source never measured the file, which
   *  consumers must surface honestly rather than invent a number for. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  title?: string | null;
  itemIds: string[];
  likeCount?: number | null;
  /** Viewer edges from the authenticated look read; absent means unknown. */
  likedByViewer?: boolean | null;
  savedByViewer?: boolean | null;
  createdAt?: string;
  /** Creator identity — joined on the feed read so discovery tiles can
   *  carry "shop this person" without a per-row profile fetch. */
  creatorUsername?: string | null;
  creatorAvatar?: string | null;
}

export interface Poster {
  id: string;
  authorId: string;
  coverUri: string;
  aspectRatio?: number | null;
  /** Natural pixel dims of the cover file — same contract as
   *  `Look.coverWidth`: authored `aspectRatio` wins when both exist. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  caption?: string | null;
  createdAt?: string;
  /** Author identity — joined on the feed read. */
  authorUsername?: string | null;
  authorAvatar?: string | null;
}

export interface Moodboard {
  id: string;
  ownerId: string;
  title: string;
  description?: string | null;
  coverUri: string;
  /** Curator display name + avatar — populated by the live API. */
  curator?: string | null;
  curatorAvatar?: string | null;
  isPublic?: boolean;
  /** Real item image URIs (up to 4) for collage thumbs. */
  thumbs?: string[];
  aspectRatio?: number | null;
  /** Natural pixel dims of the cover file — same contract as
   *  `Look.coverWidth`: authored `aspectRatio` wins when both exist. */
  coverWidth?: number | null;
  coverHeight?: number | null;
  itemCount?: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface Category {
  slug: string;
  name: string;
  image?: string;
  subcategories?: { slug: string; name: string }[];
}

// ============================================================================
// PDP EVIDENCE — public Q&A, editorial collections, size guides
// ============================================================================

/** Seller answer on a public listing question. Mirrors the mobile
 *  ListingQuestion.answer contract — only the seller can answer. */
export interface ListingQuestionAnswer {
  text: string;
  responderName: string;
  createdAt?: string;
  /** Author-visible quarantine marker — a held answer shows the text with a
   *  "held for review" note rather than pretending it's live. */
  moderationState?: 'published' | 'pending_review' | null;
}

/** A buyer question thread on a listing. createdAt stays optional — an
 *  unparseable/missing timestamp omits the time line rather than
 *  fabricating "just now" (mobile P3 honesty nit). */
export interface ListingQuestion {
  id: string;
  listingId: string;
  askerId?: string;
  askerName: string;
  askerAvatar?: string;
  text: string;
  createdAt?: string;
  /** Author-visible quarantine marker — 'pending_review' rows only appear
   *  to their author (backend filters them out of the public feed). */
  moderationState?: 'published' | 'pending_review' | null;
  answer?: ListingQuestionAnswer | null;
}

/** Editorial metadata for a curated collection featured on the PDP.
 *  Contents stay owned by the collection itself — this is rail chrome only. */
export interface CuratedCollectionMeta {
  /** Collection id — must resolve on /collection/[id]. */
  id: string;
  subtitle: string;
  coverImageUri: string;
}

export interface SizeGuideRow {
  size: string;
  measurements: Record<string, string>;
}

/** Standard retail measurement table per category — a buyer reference
 *  chart, not listing data (mirrors mobile SIZE_GUIDES). */
export interface SizeGuide {
  key: string;
  title: string;
  columns: string[];
  rows: SizeGuideRow[];
}

// ============================================================================
// GROUP CONVERSATIONS — mirrors mobile domain/conversation.ts
// ============================================================================

/** Canonical thread-kind vocabulary — packages/contracts/chat
 *  ChatConversationType ('dm' | 'group'). */
export type ConversationType = ChatConversationType;

/** Lightweight member record on a conversation — displayName falls back to
 *  username; identityVerified drives the verified badge, not email. */
export interface ConversationParticipant {
  id: string;
  username: string;
  displayName?: string | null;
  avatar?: string | null;
  identityVerified?: boolean;
}

/** Input for creating a thread — memberIds excludes the viewer (added by
 *  the creator). One member = DM; two or more = group (requires title). */
export interface NewConversationInput {
  memberIds: string[];
  title?: string;
  description?: string;
  /** Marketplace context — the listing the thread is about. The backend
   *  binds it into conversation context so the thread renders the item
   *  bar (POST /chat/dm + /chat/groups accept it). */
  itemId?: string;
}
