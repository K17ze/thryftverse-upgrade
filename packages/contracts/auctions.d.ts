/**
 * Auction wire contracts — the marketplace's timed-sale surface: board,
 * detail, bid ledger, pre-bids, watchlist, my-bids, buy-now, winner
 * payment and the seller/winner lifecycle mutations.
 *
 * Source of truth (serializer → route):
 *  - backend/api/src/index.ts
 *      GET  /auctions/1ze-rates                          ~L22011
 *      GET  /auctions/home                               ~L39444  (row map ~L39552)
 *      GET  /auctions/facets                             ~L39812
 *      GET  /auctions                                    ~L39931  (row map ~L40191)
 *      POST /auctions                                    ~L40317  (echo ~L40382 replay / ~L40591 fresh)
 *      GET  /auctions/:auctionId/bids                    ~L40609
 *      POST /auctions/:auctionId/bids                    ~L40685  (echo ~L41189 stored / ~L41342 fresh)
 *      POST /auctions/:auctionId/bids/:bidId/retract     ~L41809  (echo ~L41788 via runAuctionBidRetraction ~L41401)
 *      POST /auctions/:auctionId/bids/:bidId/cancel      ~L41871  (same helper, seller actor)
 *      POST /auctions/:auctionId/prebids                 ~L41938  (echo ~L42259)
 *      DELETE /auctions/:auctionId/prebids/mine          ~L42348  (echo ~L42443)
 *      GET  /auctions/:auctionId/prebids                 ~L42455
 *      POST /auctions/:auctionId/buy-now                 ~L42516  (echo ~L42925 stored / ~L43030 fresh)
 *      GET  /auctions/:auctionId                          ~L43069  (auction ~L43332, bidActivity ~L43422)
 *      GET  /auctions/watchlist                           ~L43448  (row map ~L43570)
 *      POST /auctions/:auctionId/watch                     ~L43646
 *      DELETE /auctions/:auctionId/watch                   ~L43674
 *      GET  /users/me/auction-bids                        ~L43692  (row map ~L43821)
 *  - backend/api/src/routes/auctions.ts
 *      GET  /users/me/auction-bids/lookup-by-key/:key     ~L591    (echo ~L651)
 *      POST /auctions/:auctionId/cancel                   ~L678    (echo ~L823)
 *      POST /auctions/:auctionId/payment                  ~L880    (echoes ~L969/L1275/L1289/L1309/L1541/L1561/L1572)
 *      GET  /auctions/:auctionId/payment-status           ~L1589   (echo ~L1718)
 *      POST /auctions/:auctionId/second-chance/accept     ~L1748   (echo ~L1908)
 *      POST /auctions/:auctionId/second-chance/decline    ~L1931   (echo ~L2004)
 *      POST /auctions/:auctionId/accept-highest-bid       ~L2024   (echo ~L2148)
 *      POST /auctions/:auctionId/end-early                ~L2172   (echo ~L2431)
 *  - backend/api/src/routes/auctionBidTerms.ts
 *      GET  /auctions/:auctionId/bid-terms                ~L85     (echo ~L251)
 *
 * Vocabulary is owned by backend/api/src/lib/auctionClock.ts —
 * `lifecycle` is the canonical 9-state answer every surface computes
 * from the database clock; `status` is the raw auctions.status column
 * verbatim (open TEXT — the union lists the known values and the
 * `(string & {})` tail keeps an unexpected stored value assignable);
 * `terminalReason` is the same resolver's end-reason (null while the
 * run can still end).
 *
 * Money: every *Gbp field is a major-unit decimal number — never minor
 * units, never a scaled string. Times are ISO-8601; null is a stated
 * absence, never a fabricated epoch.
 *
 * Surface split (verified against the row mappers):
 *  - AuctionCardContract          — fields EVERY auction row emits
 *                                   (board, home, watchlist, detail).
 *  - AuctionListItemContract      — GET /auctions rows (adds reserve
 *                                   posture, settlement timestamps).
 *  - AuctionHomeItemContract      — GET /auctions/home mapRow rows —
 *                                   identical minus reserveStatus /
 *                                   reserveMet (the home projection
 *                                   does not select them).
 *  - AuctionWatchlistItemContract — GET /auctions/watchlist rows —
 *                                   card fields + watchedAt, isWatched
 *                                   literal true; no status/cancelledAt/
 *                                   settledAt/counts.
 *  - AuctionDetailContract        — GET /auctions/:id `auction` — the
 *                                   full projection incl. mediaItems,
 *                                   viewerPreBid, antiSniping, fulfilment.
 */

// ── Vocabulary ─────────────────────────────────────────────────────────

/** Canonical lifecycle — auctionClock.ts CanonicalLifecycle. The
 *  post-end members are real wire values: the sweep persists them into
 *  auctions.status and the resolver surfaces them verbatim. Distinct
 *  from the client's 3-phase display lifecycle ('upcoming'|'live'|
 *  'ended'), which is derived, never stored. */
export type AuctionLifecycleContract =
  | 'cancelled'
  | 'settled'
  | 'ended'
  | 'live'
  | 'upcoming'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered';

/** auctions.terminal_reason — the resolver's end-reason; null while the
 *  run can still end. Mirrors auctionClock.ts TerminalReason exactly:
 *  the post-end statuses double as reasons ('awaiting_payment',
 *  'second_chance_offered'), NOT the 'second_chance' /
 *  'seller_accepted_below_reserve' / 'seller_cancelled' spellings older
 *  client unions carried. */
export type AuctionTerminalReasonContract =
  | 'cancelled'
  | 'settled'
  | 'buy_now'
  | 'scheduled_end'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered'
  | null;

/** Raw auctions.status column — free TEXT on the wire. The union lists
 *  every value the backend is known to persist (create writes
 *  upcoming/live/ended; the sweep and lifecycle routes write the
 *  post-end and terminal states; cancel writes 'ended' + cancelled_at).
 *  The `(string & {})` tail keeps an unexpected stored value assignable
 *  rather than lying about the column being closed. */
export type AuctionStoredStatusContract =
  | 'upcoming'
  | 'live'
  | 'ended'
  | 'awaiting_payment'
  | 'reserve_not_met'
  | 'payment_expired'
  | 'second_chance_offered'
  | 'settled'
  | 'cancelled'
  | (string & {});

/** Per-viewer standing on the run — emitted on board/home/detail rows
 *  for every viewer (anonymous resolves 'not_participating'); the
 *  watchlist projection floors at 'watching'. */
export type AuctionViewerStateContract =
  | 'not_participating'
  | 'watching'
  | 'leading'
  | 'outbid'
  | 'won'
  | 'lost'
  | 'seller';

/** Reserve posture — 'not_set' reports met (the CTA is never gated by a
 *  phantom floor). The priceGbp figure is seller-only; everyone else
 *  receives null on reservePriceGbp while still getting this trio. */
export type AuctionReserveStatusContract = 'not_set' | 'met' | 'not_met';

/** Bidder-declared retraction reason — BID_RETRACTION_REASONS in
 *  backend/api/src/lib/auctionProxyBidding.ts (~L253). The seller bid-
 *  cancel route never accepts a client reason (stored value is always
 *  'seller_cancelled'). */
export type AuctionBidRetractionReasonContract =
  | 'wrong_amount'
  | 'description_changed'
  | 'seller_unreachable';

/** My-bids row state — the wire's own classification, coarser than the
 *  client MyBidStatus view model ('active' = placed, lead unresolved). */
export type AuctionBidStateContract = 'active' | 'leading' | 'outbid' | 'won' | 'lost';

/** Winner-pay status — 'unpaid' is only reported by the payment-status
 *  poll (proves no intent minted); the POST response never emits it. */
export type AuctionPaymentStatusContract = 'pending' | 'paid' | 'failed' | 'unpaid';

/** GET /auctions/home attention.reason — why the server picked the
 *  attention item; null when the pick is a market highlight. */
export type AuctionHomeAttentionReasonContract =
  | 'won_action'
  | 'outbid'
  | 'leading_ending'
  | 'leading'
  | 'watching_ending';

// ── Nested entity shapes ───────────────────────────────────────────────

/** Public seller card nested on every auction row. */
export interface AuctionSellerContract {
  id: string;
  /** 'unknown' fallback when the seller user row is gone. */
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
}

/** Per-auction anti-sniping close policy — detail `auction.antiSniping`
 *  and bid-terms `antiSniping` emit all four columns (nullable seconds/
 *  counts when unset). The create request accepts the same keys all-
 *  optional (schema defaults fill the rest). */
export interface AuctionAntiSnipingContract {
  enabled: boolean;
  windowSeconds: number | null;
  extensionSeconds: number | null;
  maxExtensions: number | null;
}

/** POST /auctions `antiSniping` member — every field optional; absent
 *  fields take the route's defaults. */
export interface AuctionAntiSnipingInputContract {
  enabled?: boolean;
  windowSeconds?: number;
  extensionSeconds?: number;
  maxExtensions?: number;
}

/** The caller's own pending pre-bid — projected to the bidder only
 *  (detail `viewerPreBid`, GET /prebids `viewerPreBid`). */
export interface AuctionViewerPreBidContract {
  id: number;
  amountGbp: number;
  maxBidGbp: number | null;
  createdAt: string;
}

/** Detail media ladder entry — the auction-scoped projection of
 *  listing media (mediaItems); `type` is the media kind
 *  ('image'|'video'), `order` the sort position. The fallback row the
 *  serializer pushes when a listing has no media rows carries nulls for
 *  every processing field and an empty derivatives array. */
export interface AuctionMediaDerivativeContract {
  variant: string;
  url: string;
  width: number | null;
  height: number | null;
  format: string;
  contentType: string;
}

export interface AuctionMediaItemContract {
  id: string;
  type: string;
  url: string;
  width: number | null;
  height: number | null;
  blurhash: string | null;
  focalX: number | null;
  focalY: number | null;
  posterUrl: string | null;
  posterVerifiedAt: string | null;
  order: number;
  lqip: string | null;
  derivatives: AuctionMediaDerivativeContract[];
}

/**
 * Cover-media derivative projection carried on auction card reads — the
 * placeholder grammar the discovery feed's tiles ship (blurhash / LQIP /
 * authored focal point / rendition ladder), scoped to the single media
 * row that owns the row's `imageUrl`. Resolved server-side through the
 * listing media projection (media_bindings → media_assets →
 * media_derivatives); every field is null/empty when the pipeline has not
 * produced it — never a fabricated stand-in.
 *
 * `coverMedia` is null on a row when no media row demonstrably owns the
 * imageUrl (legacy drift, listing without media rows): clients then
 * render the plain image exactly as before, with no placeholder.
 */
export interface AuctionCoverMediaContract {
  /** Media kind — a video cover's `imageUrl` is already its poster still;
   *  the rendition ladder is image-context only (the feed tile's rule). */
  kind: 'image' | 'video';
  /** Decodable BlurHash placeholder; null when not yet processed. */
  blurhash: string | null;
  /** 20px blurred-JPEG data URI placeholder; null when not yet processed. */
  lqip: string | null;
  /** Authored focal anchor in unit-interval coordinates; null when unset
   *  — clients fall back to their category heuristic, never a guess. */
  focalPoint: { x: number; y: number } | null;
  /** Responsive rendition ladder, ascending by variant width; empty
   *  until processing completes. */
  derivatives: AuctionMediaDerivativeContract[];
}

/** AML alert stub echoed on money-moving mutation responses — null
 *  when the assessment created no alert. */
export interface AuctionAmlAlertContract {
  alertId: string;
  status: string;
}

// ── Auction row projections ────────────────────────────────────────────

/** The universal auction row — every field the board list, home rails,
 *  watchlist and detail serializers all emit. `reservePriceGbp` is
 *  seller-only: the figure is null for every other viewer while the
 *  reserveStatus/reserveMet posture stays public on the richer rows. */
export interface AuctionCardContract {
  id: string;
  listingId: string;
  seller: AuctionSellerContract;
  title: string;
  imageUrl: string | null;
  brand: string | null;
  category: string | null;
  conditionLabel: string | null;
  startsAt: string;
  endsAt: string;
  startingBidGbp: number;
  currentBidGbp: number;
  /** Server-computed floor for the next bid — currentBid + the
   *  effective increment at the standing price. */
  minimumNextBidGbp: number;
  buyNowPriceGbp: number | null;
  reservePriceGbp: number | null;
  bidCount: number;
  lifecycle: AuctionLifecycleContract;
  terminalReason: AuctionTerminalReasonContract;
  viewerState: AuctionViewerStateContract;
  isWatched: boolean;
  /** Whether the lot has a winner at all — the public FACT every viewer
   *  gets. Sale-state presentation reads this; it never needs the
   *  identity beside it. */
  hasWinner: boolean;
  /** Winner identity — fail-closed projection: the raw id ONLY when the
   *  viewer is the winner or the seller, null for everyone else (the
   *  masked-ledger rule: a leaked id defeats the mask). `hasWinner`
   *  carries the fact for every other viewer. */
  winnerBidderId: string | null;
  createdAt: string;
}

/** GET /auctions row — the card plus the list-only projections:
 *  reserve posture, pending-commitment and watcher counts, the raw
 *  status column and the settlement timestamps. */
export interface AuctionListItemContract extends AuctionCardContract {
  reserveStatus: AuctionReserveStatusContract;
  reserveMet: boolean;
  /** Pending absentee commitments on a scheduled lot — count only;
   *  amounts never leave the wire. */
  preBidCount: number;
  watcherCount: number;
  /** Raw auctions.status verbatim — the post-end vocabulary
   *  ('awaiting_payment', 'reserve_not_met', 'payment_expired',
   *  'second_chance_offered') lives here; `lifecycle` collapses some of
   *  it for display. */
  status: AuctionStoredStatusContract;
  cancelledAt: string | null;
  settledAt: string | null;
  /** Cover-media placeholder grammar for `imageUrl` — null when no media
   *  row owns the URL (the card renders the plain image, as before). */
  coverMedia: AuctionCoverMediaContract | null;
}

/** GET /auctions/home mapRow — identical to the list row minus
 *  reserveStatus/reserveMet, which the home projection does not select.
 *  Every home rail (attention, closingSoon, live, upcoming,
 *  recentlyClosed, sellerAuctions, watchlist) emits this shape. */
export interface AuctionHomeItemContract extends AuctionCardContract {
  preBidCount: number;
  watcherCount: number;
  status: AuctionStoredStatusContract;
  cancelledAt: string | null;
  settledAt: string | null;
  /** Cover-media placeholder grammar for `imageUrl` — null when no media
   *  row owns the URL (the card renders the plain image, as before). */
  coverMedia: AuctionCoverMediaContract | null;
}

/** GET /auctions/watchlist row — card fields plus the watch metadata.
 *  Deliberately narrower than the board row: no status, settlement
 *  timestamps, or counts are projected on this surface. `isWatched` is
 *  the literal true — the route only lists watched auctions. */
export interface AuctionWatchlistItemContract extends AuctionCardContract {
  isWatched: true;
  watchedAt: string;
  /** Cover-media placeholder grammar for `imageUrl` — null when no media
   *  row owns the URL (the card renders the plain image, as before). */
  coverMedia: AuctionCoverMediaContract | null;
}

/** GET /auctions/:auctionId `auction` — the full detail projection.
 *  Everything the list row carries (reserve posture narrowed back to
 *  required — the detail always emits it) plus the listing payload,
 *  media ladder, viewer-private fields and anti-sniping policy. */
export interface AuctionDetailContract extends AuctionListItemContract {
  /** Canonical media array — empty until listing_media is populated;
   *  imageUrl remains as the compatibility field. */
  mediaItems: AuctionMediaItemContract[];
  mediaFrozenAt: string | null;
  description: string | null;
  /** The listing's own price — distinct from the auction's bid prices. */
  listingPriceGbp: number | null;
  /** Seller-configured bid-step floor (auctions.min_increment_gbp). */
  minIncrementGbp: number;
  /** True once ANY bid row ever existed (retracted included) — the
   *  buy-now route 409s BUY_NOW_WITHDRAWN from then on, even when a
   *  retraction returns bidCount to zero. */
  buyNowWithdrawn: boolean;
  viewerPreBid: AuctionViewerPreBidContract | null;
  /** Winner's payment deadline (ISO) while a win awaits payment. */
  paymentDeadlineAt: string | null;
  /** Second-chance recipient id — fail-closed projection: raw only for
   *  the named recipient and the seller, null for everyone else. The
   *  offer's existence reads off `status` + `paymentDeadlineAt`. */
  secondChanceOfferedTo: string | null;
  /** True when the second-chance offer names THIS viewer — the flag that
   *  lets clients branch on recipient-ness without carrying the id. */
  viewerIsSecondChanceRecipient: boolean;
  /** Payment-capture instant once the winner paid. */
  paidAt: string | null;
  /** Server-computed max the viewer has bid — null for non-bidders. */
  viewerHighestBid: number | null;
  /** The viewer's armed proxy ceiling — only while they hold the top
   *  row of a live run (second-price semantics); null otherwise. */
  viewerMaxBidGbp: number | null;
  /** Monotonic per-auction event sequence — realtime gap detection. */
  auctionSequence: number | null;
  extensionCount: number;
  antiSniping: AuctionAntiSnipingContract;
  /** Reserved fulfilment payload — emitted literally null until the
   *  auction is terminal and fulfilment data exists. */
  fulfilment: null;
  /** Platform-wide escrow/buyer-protection flag — true while the
   *  configured hold window is non-zero. */
  buyerProtection: boolean;
}

// ── Ledger / participation rows ────────────────────────────────────────

/** Bid-ledger row — shared by the detail `bidActivity` window (top 20,
 *  carries isViewer) and the standalone GET /:id/bids page (up to 200,
 *  no isViewer). `bidderUsername` is the masked handle — always a
 *  string ('u***'/'unknown' fallbacks), never null. `auctionId` is
 *  emitted by the /bids route; the detail window omits it (the auction
 *  id is the route param). `retractedReason` is projected only to the
 *  bidder and the seller — null for everyone else. `bidderId` is owner-only
 *  (the privacy projection nulls it for third parties; consumers compare it
 *  against the viewer id, where null resolves as "not you"). */
export interface AuctionBidActivityContract {
  id: number;
  auctionId?: string;
  bidderId: string | null;
  bidderUsername: string;
  amountGbp: number;
  createdAt: string;
  isAuto: boolean;
  isViewer?: boolean;
  retractedAt: string | null;
  retractedReason: string | null;
}

/** GET /users/me/auction-bids row — the caller's own bid plus the
 *  nested auction card (a slimmer projection than the board row: no
 *  seller block, no watch/participation fields). Both instants are
 *  present because the lifecycle this row reports is computed from both: a
 *  client given only `endsAt` cannot tell a lot that is closing from one
 *  that has not opened. The reserve posture is present for the same
 *  reason: this is the row on which a bidder decides whether to bid again,
 *  and a reader told they lead a lot cannot act on that without knowing
 *  whether the lot would sell. The seller's amount stays private. */
export interface AuctionMyBidContract {
  id: number;
  auctionId: string;
  amountGbp: number;
  createdAt: string;
  bidState: AuctionBidStateContract;
  auction: {
    id: string;
    title: string;
    imageUrl: string | null;
    currentBidGbp: number;
    bidCount: number;
    /** Reserve posture, same vocabulary as the board and detail rows. */
    reserveStatus: AuctionReserveStatusContract;
    reserveMet: boolean;
    lifecycle: AuctionLifecycleContract;
    terminalReason: AuctionTerminalReasonContract;
    /** Whether the lot has a winner — the public fact on this board. */
    hasWinner: boolean;
    /** Winner identity — raw only when the caller won (the board is the
     *  caller's own bids); a lost row reports the fact, not the id. */
    winnerBidderId: string | null;
    sellerId: string;
    /** 'unknown' fallback when the seller user row is gone. */
    sellerUsername: string;
    listingId: string;
    /** Raw auctions.status — answers paid/awaiting_payment without a
     *  per-row payment-status round trip. */
    status: AuctionStoredStatusContract;
    /** The bound order's capture instant — proof of payment. */
    paidAt: string | null;
    /** When bidding opens. The lifecycle above is derived from it, and a
     *  client that is not given it cannot repeat that derivation. */
    startsAt: string;
    endsAt: string;
    /** Cover-media placeholder grammar for `imageUrl` — null when no media
     *  row owns the URL (the row renders the plain image, as before). */
    coverMedia: AuctionCoverMediaContract | null;
  };
}

/** POST /auctions/:id/prebids `preBid` echo — the committed
 *  absentee-bid row (includes bidderId, unlike the state read). */
export interface AuctionPreBidContract {
  id: number;
  auctionId: string;
  bidderId: string;
  amountGbp: number;
  maxBidGbp: number | null;
  createdAt: string;
}

// ── Bid terms (routes/auctionBidTerms.ts) ──────────────────────────────

/** GET /auctions/:auctionId/bid-terms — the advisory terms projection
 *  the bid sheet renders from. The write routes recheck everything
 *  under the row lock; this read is display-honest, not authoritative. */
export interface AuctionBidTermsContract {
  ok: true;
  auction: {
    id: string;
    lifecycle: AuctionLifecycleContract;
    status: AuctionStoredStatusContract;
    startsAt: string;
    endsAt: string;
    currentBidGbp: number;
    /** The effective enforced step at the standing price — larger of
     *  the seller floor and the price-scaled tier. */
    minIncrementGbp: number;
    minimumNextBidGbp: number;
    bidCount: number;
  };
  reserve: {
    /** Seller-only figure — null for every other viewer (G-01). */
    priceGbp: number | null;
    met: boolean;
    status: AuctionReserveStatusContract;
  };
  antiSniping: AuctionAntiSnipingContract & {
    /** Anti-sniping extensions applied so far this run. */
    extensionsUsed: number;
  };
  retraction: {
    /** Policy constants in hours/minutes — client copy renders from
     *  these, never a locally assumed window. */
    closeWindowHours: number;
    recentBidMinutes: number;
    allowedReasons: AuctionBidRetractionReasonContract[];
    /** Null for anonymous viewers; authed viewers always get a row
     *  (participant:false + 'no_live_bids' when they hold none). */
    viewer: {
      participant: boolean;
      canRetract: boolean;
      reason: 'allowed' | 'window_closed' | 'auction_not_live' | 'no_live_bids';
      participationStartedAt: string | null;
      liveBidCount: number;
    } | null;
  };
  viewerRole: 'anonymous' | 'seller' | 'bidder' | 'spectator';
}

// ── Read envelopes ─────────────────────────────────────────────────────

/** GET /auctions page — opaque-cursor pagination; `serverNow` is the
 *  database clock at response time (countdown skew correction). */
export interface AuctionListPageContract {
  ok: true;
  items: AuctionListItemContract[];
  nextCursor: string | null;
  serverNow: string;
}

/** GET /auctions/watchlist page — cursor pagination, no serverNow. */
export interface AuctionWatchlistPageContract {
  ok: true;
  items: AuctionWatchlistItemContract[];
  nextCursor: string | null;
}

/** GET /auctions/:auctionId — the detail serve: the full auction
 *  projection, the top-20 bid-activity window and the server clock. */
export interface AuctionDetailResponseContract {
  ok: true;
  auction: AuctionDetailContract;
  bidActivity: AuctionBidActivityContract[];
  serverNow: string;
}

/** GET /auctions/:auctionId/bids page — the standalone ledger. `limit` is
 *  server-capped at 200; a lot whose history is longer than that continues
 *  through `nextCursor`, so a page is a page and not the whole ledger. No
 *  serverNow, no isViewer flag — the detail window is the richer read. */
export interface AuctionBidPageContract {
  ok: true;
  items: AuctionBidActivityContract[];
  /** Keyset continuation for the next (older) page — the opaque (created_at, id)
   *  pair the route's own ORDER BY walks. Null when this page is the end of the
   *  ledger. Opaque to clients by design: it is a cursor, not a filter. */
  nextCursor: string | null;
  /** Whether older rows exist beyond this page. Required because the route
   *  fetches one row beyond the page precisely to be able to answer it; a reader
   *  comparing page length against limit is guessing at the same fact. */
  hasMore: boolean;
}

/** GET /users/me/auction-bids page — the caller's own bids, newest
 *  first; status filter applied in SQL. No serverNow. */
export interface AuctionMyBidsPageContract {
  ok: true;
  items: AuctionMyBidContract[];
  nextCursor: string | null;
}

/** GET /auctions/:auctionId/prebids — the public pending count plus
 *  the caller's own commitment (null for anonymous/other bidders). */
export interface AuctionPreBidStateContract {
  ok: true;
  preBidCount: number;
  viewerPreBid: AuctionViewerPreBidContract | null;
  serverNow: string;
}

/** GET /auctions/home categoryWorlds entry — a category rail tile.
 *  `availableCount` is emitted only when the category count query
 *  returned >0 — the key is absent (undefined) otherwise. */
export interface AuctionCategoryWorldContract {
  categoryKey: string;
  displayName: string;
  representativeImageUrl: string | null;
  /** Cover-media placeholder grammar of the representative image — the
   *  projection of the rail item whose imageUrl it is. Null when no media
   *  row owns that URL (the tile renders the plain image, as before). */
  representativeCoverMedia: AuctionCoverMediaContract | null;
  availableCount?: number;
}

/** GET /auctions/home — the authored hub feed. `attention.item` is a
 *  home-item row (or null when the inventory is empty); `reason` is
 *  null for market-highlight picks. `sellerSummary` is absent entirely
 *  when the viewer has no seller rail. */
export interface AuctionHomeContract {
  ok: true;
  serverNow: string;
  attention: {
    item: AuctionHomeItemContract | null;
    reason: AuctionHomeAttentionReasonContract | null;
  };
  activity: {
    activeCount: number;
    needsAttentionCount: number;
    leadingCount: number;
    outbidCount: number;
    watchingCount: number;
    unresolvedWonCount: number;
  };
  closingSoon: AuctionHomeItemContract[];
  live: AuctionHomeItemContract[];
  upcoming: AuctionHomeItemContract[];
  categoryWorlds: AuctionCategoryWorldContract[];
  recentlyClosed: AuctionHomeItemContract[];
  sellerSummary?: {
    liveCount: number;
    scheduledCount: number;
    completedCount: number;
  };
  sellerAuctions: AuctionHomeItemContract[];
  watchlist: AuctionHomeItemContract[];
}

/** GET /auctions/facets — faceted-search counts. Each dimension ignores
 *  its own constraint; 'results' is the ended scope's wire name. */
export interface AuctionFacetsContract {
  ok: true;
  facets: {
    categories: { id: string; label: string; count: number }[];
    /** Full selectable price spectrum for the current constraints. */
    price: { min: number; max: number };
    statusCounts: { live: number; upcoming: number; results: number; watching: number };
  };
  serverNow: string;
}

/** GET /auctions/1ze-rates — the platform's internal 1ZE↔fiat display
 *  rates; settlementSupported is hardcoded true today. 503s (error
 *  envelope) when the pricing tables are absent. */
export interface AuctionOnezeRateEntryContract {
  rate: number;
  source: string;
  updatedAt: string;
  settlementSupported: boolean;
}

export interface AuctionOnezeRatesContract {
  ok: true;
  anchorCurrency: string;
  anchorValue: number;
  rates: Record<string, AuctionOnezeRateEntryContract>;
  source: string;
  updatedAt: string;
}

// ── Mutation echoes ────────────────────────────────────────────────────

/** POST /auctions echo — a fresh create returns this reduced row
 *  (201); an idempotent replay returns the same shape with
 *  idempotent:true. NOT the full market row — clients navigate on id
 *  and let the detail read resolve the true projection. */
export interface AuctionCreateResponseContract {
  ok: true;
  /** Always emitted — false on a fresh create, true on replay. */
  idempotent: boolean;
  auction: {
    id: string;
    listingId: string;
    sellerId: string;
    startsAt: string;
    endsAt: string;
    startingBidGbp: number;
    currentBidGbp: number;
    buyNowPriceGbp: number | null;
    bidCount: number;
    status: AuctionStoredStatusContract;
  };
}

/** POST /auctions/:id/bids echo — the committed ledger row (with the
 *  armed proxy ceiling when present) plus the POST-RESOLUTION auction
 *  state: proxy defence/advance can move currentBidGbp beyond the
 *  submitted amountGbp. `extended`/`extendedBySeconds` describe the
 *  anti-sniping close extension this bid triggered (null seconds when
 *  none). */
export interface AuctionBidPlacedResponseContract {
  ok: true;
  bid: {
    id: number;
    auctionId: string;
    bidderId: string;
    amountGbp: number;
    isProxy: boolean;
    maxBidGbp: number | null;
    createdAt: string;
  };
  auction: {
    id: string;
    currentBidGbp: number;
    bidCount: number;
    isBuyNow: false;
    endsAt: string;
    extended: boolean;
    extendedBySeconds: number | null;
    extensionCount: number;
  };
  aml: AuctionAmlAlertContract | null;
}

/** POST /auctions/:id/prebids echo — the committed absentee-bid row,
 *  the auction's schedule echo, the new public count and whether this
 *  write raised an existing commitment in place. */
export interface AuctionPreBidPlacedResponseContract {
  ok: true;
  preBid: AuctionPreBidContract;
  auction: { id: string; startsAt: string; endsAt: string };
  preBidCount: number;
  replaced: boolean;
  aml: AuctionAmlAlertContract | null;
}

/** POST /auctions/:id/buy-now echo — provisions the order server-side
 *  and ends the auction with the caller as winner. `orderId` is the
 *  fulfilment entry point (the order lands unpaid until winner-pay
 *  settles it). KNOWN DRIFT: the fresh return reports
 *  auction.status:'ended' while the stored idempotent replay reports
 *  'awaiting_payment' — both fit AuctionStoredStatusContract; clients
 *  must not branch on this echo's status. */
export interface AuctionBuyNowResponseContract {
  ok: true;
  isBuyNow: true;
  orderId: string;
  bid: {
    id: number;
    auctionId: string;
    bidderId: string;
    amountGbp: number;
    createdAt: string;
  };
  auction: {
    id: string;
    currentBidGbp: number;
    bidCount: number;
    isBuyNow: true;
    status: AuctionStoredStatusContract;
    winnerBidderId: string;
  };
  aml: AuctionAmlAlertContract | null;
}

/** POST .../bids/:bidId/retract and .../bids/:bidId/cancel echo — the
 *  post-retraction auction state so callers can patch before the
 *  refetch. The seller cancel path shares the helper; its stored
 *  retracted_reason is always 'seller_cancelled' (never client input). */
export interface AuctionRetractBidEchoContract {
  id: string;
  currentBidGbp: number;
  bidCount: number;
  minimumNextBidGbp: number;
}

export interface AuctionRetractBidResponseContract {
  ok: true;
  auction: AuctionRetractBidEchoContract;
}

/** POST /auctions/:id/cancel echo — seller cancellation. */
export interface AuctionCancelResponseContract {
  ok: true;
  auctionId: string;
  cancelledAt: string;
}

/** Shared winner-binding auction echo — second-chance accept,
 *  accept-highest-bid and end-early all return
 *  {id, status:'awaiting_payment', paymentDeadlineAt}; end-early adds
 *  the winner binding + hammer price. */
export interface AuctionAwaitingPaymentAuctionContract {
  id: string;
  status: 'awaiting_payment';
  paymentDeadlineAt: string;
  /** end-early only — the bound winner and hammer price. */
  winnerBidderId?: string;
  winningBidGbp?: number;
}

export interface AuctionAwaitingPaymentEchoContract {
  ok: true;
  auction: AuctionAwaitingPaymentAuctionContract;
}

/** POST /auctions/:id/second-chance/decline echo — where the offer
 *  chain advanced: relisted when no eligible bidder remained, else the
 *  (unchanged or renewed) deadline. `secondChanceOfferedTo` is always
 *  null — the decliner is not the next recipient, and an id here would
 *  be an enumeration channel to whoever is next in line; the recipient
 *  learns of the offer from their own notification. */
export interface AuctionSecondChanceDeclineContract {
  ok: true;
  auctionId: string;
  relisted: boolean;
  secondChanceOfferedTo: string | null;
  paymentDeadlineAt: string | null;
}

/** POST/DELETE /auctions/:id/watch echoes — isWatched mirrors the
 *  method (true on POST, false on DELETE). */
export interface AuctionWatchResponseContract {
  ok: true;
  isWatched: boolean;
}

/** DELETE /auctions/:id/prebids/mine echo — the remaining public
 *  count after the caller's commitment was withdrawn. */
export interface AuctionCancelPreBidContract {
  ok: true;
  preBidId: number;
  preBidCount: number;
}

/** GET /users/me/auction-bids/lookup-by-key/:key — the unknown-outcome
 *  reconciler read. 200 → acknowledged (the bid committed; includes
 *  the stored bid row and the post-resolution auction echo) or 200 →
 *  processing (no committed bid visible yet — the POST commits behind the
 *  auction FOR UPDATE lock and absence is never proof; keep the key and
 *  keep polling). The legacy 404 safe_to_retry is dead wire, tolerated
 *  for version skew. */
export interface AuctionBidLookupAcknowledgedContract {
  ok: true;
  status: 'acknowledged';
  bid: {
    id: number;
    auctionId: string;
    amountGbp: number;
    isProxy: boolean;
    maxBidGbp: number | null;
    retractedAt: string | null;
    retractedReason: string | null;
    createdAt: string;
  };
  auction: {
    endsAt: string;
    extensionCount: number;
    extended: boolean;
  };
}

export interface AuctionBidLookupSafeRetryContract {
  /** Legacy wire (pre-"absence is never proof"). The repaired backend
   *  never emits this; tolerated for version skew. */
  ok: false;
  status: 'safe_to_retry';
}

/** No committed bid is visible yet for this key — the bid POST may still
 *  be committing behind the auction row lock. The caller keeps its
 *  idempotency key and keeps polling. */
export interface AuctionBidLookupProcessingContract {
  ok: true;
  status: 'processing';
}

export type AuctionBidLookupResponseContract =
  | AuctionBidLookupAcknowledgedContract
  | AuctionBidLookupProcessingContract
  | AuctionBidLookupSafeRetryContract;

/** GET /users/me/auctions/lookup-by-key/:key — the seller's unknown-outcome
 *  reconciler read for POST /auctions. A launch that created a lot but lost its
 *  response is the one creation path in this app whose ambiguity had no way to
 *  be resolved without launching again: the route replays a same-key launch
 *  against `auctions.idempotency_key` (migration 045), which makes a retry
 *  safe, but a replay is only reached by launching again. This answers the
 *  question without launching again.
 *  200 → acknowledged (the lot exists — the same row the replay would return)
 *  or 200 → processing (no committed lot is visible yet — the launch commits
 *  its keyed row atomically with the listing pause, behind the listing FOR
 *  UPDATE lock a concurrent writer can hold past the client's timeout, so
 *  absence is never proof; keep the key and keep polling). The legacy 404
 *  safe_to_retry is dead wire, tolerated for version skew. */
export interface AuctionLaunchLookupAcknowledgedContract {
  ok: true;
  status: 'acknowledged';
  auction: {
    id: string;
    listingId: string;
    startsAt: string;
    endsAt: string;
    status: string;
    createdAt: string;
  };
}

export interface AuctionLaunchLookupSafeRetryContract {
  /** Legacy wire (pre-"absence is never proof"). The repaired backend
   *  never emits this; tolerated for version skew. */
  ok: false;
  status: 'safe_to_retry';
}

/** No committed lot is visible yet for this key — the launch POST may
 *  still be committing behind the listing row lock. The caller keeps its
 *  idempotency key and keeps polling. */
export interface AuctionLaunchLookupProcessingContract {
  ok: true;
  status: 'processing';
}

export type AuctionLaunchLookupResponseContract =
  | AuctionLaunchLookupAcknowledgedContract
  | AuctionLaunchLookupProcessingContract
  | AuctionLaunchLookupSafeRetryContract;

/** GET /users/me/auction-purchases/lookup-by-key/:key — the buyer's
 *  unknown-outcome reconciler read for POST /auctions/:id/buy-now. Buy Now is
 *  the app's one-click purchase, and it was the only auction money action with
 *  no reconciliation read: the sheet told bidders to check the result of a
 *  purchase and nothing in the app could check it. The route claims
 *  `buy_now:<key>` and stores its 201 body in the same transaction that
 *  creates the order and the payment hold, and the claim INSERT is inside that
 *  transaction, ahead of the auction FOR UPDATE lock — a still-running
 *  purchase is invisible AND can still commit, so absence is never proof:
 *  200 → acknowledged (the purchase committed) or 200 → processing (no
 *  committed purchase visible yet — keep the key and keep polling). The
 *  legacy 404 safe_to_retry is dead wire, tolerated for version skew.
 *  Recorded facts (which order this key bought, at what amount, when) come
 *  from the ledger and the order row; the lot's figures are its current
 *  values, never its values at the instant of the attempt. A ledger row
 *  predating order provisioning reports a null order and still proves the
 *  purchase. */
export interface AuctionBuyNowLookupAcknowledgedContract {
  ok: true;
  status: 'acknowledged';
  purchase: {
    auctionId: string;
    orderId: string | null;
    orderStatus: string | null;
    amountGbp: number | null;
    committedAt: string;
  };
  auction: {
    currentBidGbp: number;
    bidCount: number;
    endsAt: string;
    settledAt: string | null;
    /** Raw only when the reader owns the claim AND is the winner —
     *  buy-now binds the caller, but the column is the truth. */
    winnerBidderId: string | null;
  };
}

export interface AuctionBuyNowLookupSafeRetryContract {
  /** Legacy wire (pre-"absence is never proof"). The repaired backend
   *  never emits this; tolerated for version skew. */
  ok: false;
  status: 'safe_to_retry';
}

/** No committed purchase is visible yet for this key — the buy-now POST
 *  may still be committing behind the auction row lock. The caller keeps
 *  its idempotency key and keeps polling. */
export interface AuctionBuyNowLookupProcessingContract {
  ok: true;
  status: 'processing';
}

export type AuctionBuyNowLookupResponseContract =
  | AuctionBuyNowLookupAcknowledgedContract
  | AuctionBuyNowLookupProcessingContract
  | AuctionBuyNowLookupSafeRetryContract;

/** Payment-intent handle — POST /payment and GET /payment-status.
 *  Replayed intents emit every key (null when absent); a fresh-minted
 *  intent may omit the optional keys entirely. clientSecret /
 *  nextActionUrl are revealed ONLY to the intent owner — other parties
 *  (seller/admin polling) receive null. */
export interface AuctionPaymentIntentContract {
  id: string;
  status: string;
  gatewayId?: string | null;
  clientSecret?: string | null;
  nextActionUrl?: string | null;
  providerStatus?: string | null;
  failureCode?: string | null;
  failureMessage?: string | null;
}

/** Shared winner-pay envelope — POST /payment and GET
 *  /payment-status. `orderId` is present once an order is bound
 *  (paid replays, status poll); `auction` echoes {id,status} on the
 *  status poll and adds settledAt/paidAt on the POST 'paid' path;
 *  settlementState/settlementReason appear only when a capture exists
 *  but cannot settle ('requires_reconciliation' — money moved, the
 *  auction is NOT paid). `intent` is ABSENT on the already-paid replay
 *  path (no live attempt to describe), null when no intent exists, and
 *  the handle otherwise — optionality is wire reality, not convenience. */
export interface AuctionPaymentResponseContract {
  ok: true;
  paymentStatus: AuctionPaymentStatusContract;
  orderId?: string;
  settlementState?: 'requires_reconciliation';
  settlementReason?: string;
  intent?: AuctionPaymentIntentContract | null;
  auction?: {
    id: string;
    status: AuctionStoredStatusContract;
    settledAt?: string | null;
    paidAt?: string | null;
  };
}

// ── Request bodies ─────────────────────────────────────────────────────

/** POST /auctions — every monetary/timing field the create schema
 *  accepts. idempotencyKey is OPTIONAL on the wire (min 4 chars when
 *  present) — the route dedupes on (seller, key) only when supplied. */
export interface CreateAuctionRequestContract {
  listingId: string;
  startsAt: string;
  endsAt: string;
  startingBidGbp: number;
  buyNowPriceGbp?: number;
  minIncrementGbp?: number;
  reservePriceGbp?: number;
  antiSniping?: AuctionAntiSnipingInputContract;
  idempotencyKey?: string;
}

/** POST /auctions/:id/bids and .../prebids share this body —
 *  amountGbp required, maxBidGbp the optional proxy ceiling (must be
 *  ≥ amountGbp), idempotencyKey OPTIONAL on the wire. */
export interface PlaceAuctionBidRequestContract {
  amountGbp: number;
  maxBidGbp?: number;
  idempotencyKey?: string;
}

export type PlaceAuctionPreBidRequestContract = PlaceAuctionBidRequestContract;

/** POST /auctions/:id/buy-now — BOTH fields required: the key dedupes
 *  the purchase (buy_now:-scoped claim replays the original response)
 *  and the expected price guards drift (409 BUY_NOW_PRICE_CHANGED). */
export interface AuctionBuyNowRequestContract {
  idempotencyKey: string;
  expectedPriceGbp: number;
}

/** POST /auctions/:id/payment — winner-pay; the key is REQUIRED and
 *  namespaced auction-pay:<auctionId>:<key> at the canonical intent
 *  route. paymentMethodId selects a saved instrument (server falls
 *  back to the winner's default when omitted). */
export interface AuctionPaymentRequestContract {
  idempotencyKey: string;
  paymentMethodId?: number;
}

/** POST /auctions/:id/second-chance/accept — REQUIRED key; the route
 *  dedupes on it. */
export interface AuctionSecondChanceAcceptRequestContract {
  idempotencyKey: string;
}

/** POST /auctions/:id/bids/:bidId/retract — the bidder-declared reason;
 *  the route 400s REASON_REQUIRED without a valid enum value. */
export interface AuctionRetractBidRequestContract {
  reason: AuctionBidRetractionReasonContract;
}

/** POST /auctions/:id/bids/:bidId/cancel (seller) and POST
 *  /auctions/:id/cancel — optional free-text reason (1–500 chars);
 *  stored as cancelled_reason / seller note, never a retraction enum. */
export interface AuctionCancelRequestContract {
  reason?: string;
}

// ── Error envelope ─────────────────────────────────────────────────────

/** Stable error envelope every auction route emits on failure —
 *  `code` is the machine vocabulary clients branch on
 *  (AUCTION_NOT_LIVE, RETRACTION_WINDOW_CLOSED, REASON_REQUIRED,
 *  BUY_NOW_PRICE_CHANGED, BUY_NOW_WITHDRAWN, IDEMPOTENCY_KEY_REUSED,
 *  WINNER_RESTRICTED, SELLER_RESTRICTED, NOT_AWAITING_PAYMENT,
 *  NO_SECOND_CHANCE, NOT_SECOND_CHANCE_RECIPIENT, AUCTION_CANCELLED,
 *  AUCTION_SETTLED, AUCTION_HAS_WINNER, PREBID_BELOW_MINIMUM,
 *  BUY_NOW_REVIEW_REQUIRED, AUCTION_NOT_SCHEDULED, SELLER_AWAY,
 *  SELLER_RESTRICTED, AML_BLOCKED, PAYMENT_PROVIDER_UNAVAILABLE, …);
 *  absent on bare 500s. */
export interface AuctionErrorContract {
  ok: false;
  error: string;
  code?: string;
}

// ── Runtime parsers (auctions.js) ──────────────────────────────────────

export function parseAuctionCardRead(value: unknown): AuctionCardContract;
export function parseAuctionListItemRead(value: unknown): AuctionListItemContract;
export function parseAuctionHomeItemRead(value: unknown): AuctionHomeItemContract;
export function parseAuctionWatchlistItemRead(value: unknown): AuctionWatchlistItemContract;
export function parseAuctionDetailRead(value: unknown): AuctionDetailContract;
export function parseAuctionBidActivityRead(value: unknown): AuctionBidActivityContract;
export function parseAuctionMyBidRead(value: unknown): AuctionMyBidContract;
export function parseAuctionListPageResponse(value: unknown): AuctionListPageContract;
export function parseAuctionWatchlistPageResponse(value: unknown): AuctionWatchlistPageContract;
export function parseAuctionDetailResponse(value: unknown): AuctionDetailResponseContract;
export function parseAuctionBidPageResponse(value: unknown): AuctionBidPageContract;
export function parseAuctionMyBidsPageResponse(value: unknown): AuctionMyBidsPageContract;
export function parseAuctionPreBidStateResponse(value: unknown): AuctionPreBidStateContract;
export function parseAuctionHomeResponse(value: unknown): AuctionHomeContract;
export function parseAuctionFacetsResponse(value: unknown): AuctionFacetsContract;
export function parseAuctionBidTermsResponse(value: unknown): AuctionBidTermsContract;
export function parseAuctionOnezeRatesResponse(value: unknown): AuctionOnezeRatesContract;
export function parseAuctionCreateResponse(value: unknown): AuctionCreateResponseContract;
export function parseAuctionBidPlacedResponse(value: unknown): AuctionBidPlacedResponseContract;
export function parseAuctionPreBidPlacedResponse(value: unknown): AuctionPreBidPlacedResponseContract;
export function parseAuctionBuyNowResponse(value: unknown): AuctionBuyNowResponseContract;
export function parseAuctionRetractBidResponse(value: unknown): AuctionRetractBidResponseContract;
export function parseAuctionCancelPreBidResponse(value: unknown): AuctionCancelPreBidContract;
export function parseAuctionWatchResponse(value: unknown): AuctionWatchResponseContract;
export function parseAuctionAwaitingPaymentResponse(value: unknown): AuctionAwaitingPaymentEchoContract;
export function parseAuctionSecondChanceDeclineResponse(value: unknown): AuctionSecondChanceDeclineContract;
export function parseAuctionCancelResponse(value: unknown): AuctionCancelResponseContract;
export function parseAuctionBidLookupResponse(value: unknown): AuctionBidLookupResponseContract;
export function parseAuctionLaunchLookupResponse(value: unknown): AuctionLaunchLookupResponseContract;
export function parseAuctionBuyNowLookupResponse(value: unknown): AuctionBuyNowLookupResponseContract;
export function parseAuctionPaymentResponse(value: unknown): AuctionPaymentResponseContract;
export function parseAuctionErrorResponse(value: unknown): AuctionErrorContract;
