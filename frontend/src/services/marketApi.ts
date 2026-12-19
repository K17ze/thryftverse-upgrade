import { ApiRequestError, fetchJson, fetchWithAuth, parseApiError } from '../lib/apiClient';
import type { BackendListingRow } from './listingMapper';
import { ENABLE_RUNTIME_MOCKS } from '../constants/runtimeFlags';
import { warnIfMockSuppressed } from '../utils/mockGate';
import {
  parseCoOwnAssetDetailResponse,
  parseCoOwnAssetPageResponse,
  parseCoOwnCancelResponse,
  parseCoOwnIssuanceResponse,
  parseCoOwnPolicyResponse,
  parseCoOwnSyndicateExecutionsResponse,
  parseCoOwnSyndicatePageResponse,
  parseCoOwnSyndicateResponse,
} from '../../../packages/contracts/coown.js';
import type {
  CoOwnPolicyContract,
  CoOwnCancelResponse,
  CoOwnSyndicateExecutionContract,
  CoOwnSyndicateMemberContract,
  CoOwnSyndicateReadContract,
  CoOwnSyndicateStatusContract,
  CreateCoOwnSyndicateInput,
} from '../../../packages/contracts/coown.js';
import {assertCoOwnWindowCoverage,parseCoOwnWindowMetricsPage} from '../../../packages/contracts/coownWindow.js';
import type {CoOwnWindowInterval,CoOwnWindowMetricsPage} from '../../../packages/contracts/coownWindow.js';
import type {
  AuctionAmlAlertContract,
  AuctionAntiSnipingContract,
  AuctionAwaitingPaymentAuctionContract,
  AuctionAwaitingPaymentEchoContract,
  AuctionBidActivityContract,
  AuctionBidLookupAcknowledgedContract,
  AuctionLaunchLookupAcknowledgedContract,
  AuctionLaunchLookupResponseContract,
  AuctionBuyNowLookupAcknowledgedContract,
  AuctionBuyNowLookupResponseContract,
  AuctionBidPageContract,
  AuctionBidPlacedResponseContract,
  AuctionBidRetractionReasonContract,
  AuctionBuyNowRequestContract,
  AuctionBuyNowResponseContract,
  AuctionCancelPreBidContract,
  AuctionCancelResponseContract,
  AuctionCardContract,
  AuctionCategoryWorldContract,
  AuctionCoverMediaContract,
  AuctionCreateResponseContract,
  AuctionFacetsContract,
  AuctionHomeAttentionReasonContract,
  AuctionHomeContract,
  AuctionLifecycleContract,
  AuctionListItemContract,
  AuctionListPageContract,
  AuctionMediaItemContract,
  AuctionMyBidContract,
  AuctionMyBidsPageContract,
  AuctionPaymentRequestContract,
  AuctionPaymentResponseContract,
  AuctionPaymentStatusContract,
  AuctionPreBidContract,
  AuctionPreBidPlacedResponseContract,
  AuctionPreBidStateContract,
  AuctionReserveStatusContract,
  AuctionRetractBidEchoContract,
  AuctionRetractBidResponseContract,
  AuctionSecondChanceDeclineContract,
  AuctionSellerContract,
  AuctionStoredStatusContract,
  AuctionTerminalReasonContract,
  AuctionViewerPreBidContract,
  AuctionViewerStateContract,
  AuctionWatchlistPageContract,
  AuctionWatchResponseContract,
  CreateAuctionRequestContract,
  PlaceAuctionBidRequestContract,
  PlaceAuctionPreBidRequestContract,
} from '../../../packages/contracts/auctions.js';

// ── Auction wire vocabulary ────────────────────────────────────────────
// The canonical unions/enums live in packages/contracts/auctions.d.ts —
// this service aliases them under the export names mobile consumers
// already import (packages/contracts/README.md: clients alias, extend,
// narrow, or derive; wire shapes are declared once).

/** Resolved nine-state lifecycle the serializers emit. */
export type AuctionLifecycle = AuctionLifecycleContract;
/** Raw auctions.status column — deliberately NOT the lifecycle: the
 *  post-end vocabulary ('awaiting_payment', 'reserve_not_met', …) lives
 *  here while `lifecycle` collapses it for display. Replaces the legacy
 *  `= AuctionLifecycle` alias, which conflated the two (no consumer
 *  imported this name). */
export type AuctionStatus = AuctionStoredStatusContract;
/** Server-declared terminal reason — canonical vocabulary plus null. */
export type AuctionTerminalReason = AuctionTerminalReasonContract;
/** Per-viewer standing on the run. */
export type AuctionViewerState = AuctionViewerStateContract;
export type AuctionSortMode = 'endingSoon' | 'newest' | 'mostBids' | 'priceLow' | 'priceHigh';

/** Public seller card nested on every auction row. */
export type AuctionSeller = AuctionSellerContract;

/**
 * Cover-media derivative projection carried on auction card reads — the
 * placeholder grammar the discovery feed's tiles ship (blurhash / LQIP /
 * authored focal point / rendition ladder), scoped to the media row that
 * owns the row's imageUrl. Null when no media row owns the URL: the card
 * then renders the plain image exactly as before, with no placeholder.
 */
export type AuctionCoverMedia = AuctionCoverMediaContract;

/**
 * The auction row the client holds — a union of the wire projections
 * (GET /auctions list rows, /auctions/home rails, /auctions/watchlist
 * rows, the detail read and mutation echoes all flow through this type).
 * Every projection emits the card fields, so those stay required via
 * AuctionCardContract; everything a given surface may or may not select
 * stays optional and is documented by its emitting surface. The
 * per-endpoint contracts in packages/contracts/auctions.d.ts are the
 * authoritative shapes — this is the tolerant client-side union, not a
 * claim that every row carries every field.
 */
export interface MarketAuction extends AuctionCardContract {
  // ── List/home/watchlist layer ──
  /** Reserve posture trio — GET /auctions list rows only (the home
   *  projection does not select it; watchlist rows omit it too). */
  reserveStatus?: AuctionReserveStatusContract;
  reserveMet?: boolean;
  /** Pending absentee commitments — list/home rows; never on watchlist. */
  preBidCount?: number;
  /** Total watchers — list/home rows (and the detail read). */
  watcherCount?: number;
  /** Raw auctions.status — list/home rows; omitted on watchlist. */
  status?: AuctionStoredStatusContract;
  cancelledAt?: string | null;
  settledAt?: string | null;
  /** Watchlist rows only. */
  watchedAt?: string;
  /** Cover-media placeholder grammar for `imageUrl` (list/home/watchlist
   *  rows and the detail read). Optional in this tolerant union because
   *  dev-mock rows and cached payloads may predate the field — the wire
   *  emits it on every card read, null when no media row owns the URL. */
  coverMedia?: AuctionCoverMedia | null;
  // ── Detail-layer fields (GET /auctions/:id) ──
  description?: string | null;
  /** The listing's own price — distinct from the auction's bid prices. */
  listingPriceGbp?: number | null;
  /** Canonical media array — replaces single imageUrl dependence
   *  (spec 02_AUCTION §7); imageUrl remains the compatibility field. */
  mediaItems?: AuctionMediaItem[];
  mediaFrozenAt?: string | null;
  /** Seller-configured bid-step floor (auctions.min_increment_gbp). */
  minIncrementGbp?: number;
  /** True once ANY bid row ever existed (retracted included) — the
   *  buy-now route 409s BUY_NOW_WITHDRAWN from then on. */
  buyNowWithdrawn?: boolean | null;
  /** The caller's own pending pre-bid — detail read, bidder-only. */
  viewerPreBid?: AuctionViewerPreBidContract | null;
  /** Server-computed max the viewer has bid — null for non-bidders. */
  viewerHighestBid?: number | null;
  /** The viewer's armed proxy ceiling — top row of a live run only. */
  viewerMaxBidGbp?: number | null;
  /** Anti-sniping extensions applied so far this run. */
  extensionCount?: number | null;
  antiSniping?: AuctionDetailAntiSniping | null;
  paidAt?: string | null;
  paymentDeadlineAt?: string | null;
  secondChanceOfferedTo?: string | null;
  buyerProtection?: boolean;
  // ── Mobile-reserved / not emitted by the wire today ──
  cancelledBy?: string | null;
  cancelledReason?: string | null;
  /** Monotonic per-auction event sequence — wire emits number | null;
   *  the client slot is number | undefined (null dropped at the read
   *  boundary — documented divergence). */
  auctionSequence?: number;
}

/**
 * Bid-ledger row — the detail `bidActivity` window shape: the canonical
 * AuctionBidActivityContract plus the viewer flag the detail read always
 * emits (the standalone /bids page omits it and is typed by the
 * contract directly — see listAuctionBids).
 */
export interface AuctionBidActivity extends AuctionBidActivityContract {
  isViewer: boolean;
}

/**
 * Detail anti-sniping policy — the wire's nullable seconds/counts
 * (AuctionAntiSnipingContract) narrowed to numbers for the presentation
 * grammar, which only reads them while the policy is enabled. The
 * object itself stays nullable on AuctionDetail for older payloads.
 */
export interface AuctionDetailAntiSniping extends AuctionAntiSnipingContract {
  windowSeconds: number;
  extensionSeconds: number;
  maxExtensions: number;
}

/**
 * GET /auctions/:auctionId `auction` — the full detail projection. The
 * list-item fields (reserve posture, counts, raw status, settlement
 * timestamps) come from AuctionListItemContract; the detail-only fields
 * are declared below. Divergences from AuctionDetailContract, all
 * documented: mediaItems/fulfilment stay optional (mobile tolerance +
 * the reserved §8 shape), antiSniping keeps its nullable object with
 * narrowed policy numbers, auctionSequence keeps the number | undefined
 * slot the presentation mapping expects, and cancelledBy/cancelledReason
 * are mobile-reserved fields the wire does not emit.
 */
export interface AuctionDetail extends AuctionListItemContract {
  /** Canonical media array — the wire always emits it (possibly
   *  empty); mobile keeps it optional for older cached/mock payloads.
   *  imageUrl remains the compatibility fallback (spec §7). */
  mediaItems?: AuctionMediaItem[];
  description: string | null;
  /** The listing's own price — distinct from the auction's bid prices. */
  listingPriceGbp: number | null;
  mediaFrozenAt: string | null;
  /** Seller-configured bid-step floor (auctions.min_increment_gbp). */
  minIncrementGbp: number;
  /** True once ANY bid row ever existed on the run (retracted rows
   *  included) — buy-now is dead from then on and the route 409s
   *  BUY_NOW_WITHDRAWN even when a retraction zeroes bidCount. */
  buyNowWithdrawn: boolean;
  /** The caller's own pending pre-bid — detail read, bidder-only. */
  viewerPreBid: AuctionViewerPreBidContract | null;
  /** Winner's payment deadline (ISO) while a win awaits payment. */
  paymentDeadlineAt: string | null;
  /** Second-chance recipient id — fail-closed projection: raw only for
   *  the named recipient and the seller, null for everyone else. */
  secondChanceOfferedTo: string | null;
  /** True when the second-chance offer names THIS viewer — recipient-ness
   *  without carrying the id (contract AuctionDetailContract). */
  viewerIsSecondChanceRecipient: boolean;
  /** Payment-capture instant once the winner paid. */
  paidAt: string | null;
  /** Server-computed max the viewer has bid — null for non-bidders. */
  viewerHighestBid: number | null;
  /** The viewer's armed proxy ceiling — only while they hold the top
   *  row of a live run (second-price semantics); null otherwise. */
  viewerMaxBidGbp: number | null;
  /** Monotonic per-auction event sequence — wire emits number | null;
   *  the presentation slot is number | undefined (null dropped at the
   *  read boundary — documented divergence). */
  auctionSequence?: number;
  /** Total times the close has been extended by anti-sniping bids —
   *  the audit counter paired with antiSniping.maxExtensions. */
  extensionCount: number;
  antiSniping: AuctionDetailAntiSniping | null;
  /** Terminal fulfilment summary — the wire emits literal null until
   *  the auction is terminal and fulfilment data exists; mobile
   *  reserves the fuller spec-02_AUCTION §8 shape (never invented
   *  client-side). */
  fulfilment?: AuctionFulfilmentSummary | null;
  /** Mobile-reserved — the wire does not emit these today. */
  cancelledBy: string | null;
  cancelledReason: string | null;
  /** Platform-wide escrow/buyer-protection flag — true while the
   *  configured hold window is non-zero. */
  buyerProtection: boolean;
}

/**
 * Canonical auction media record — extends the wire contract
 * (AuctionMediaItemContract) and narrows `type` to the mobile media-kind
 * union. The redeclared fields pin the spec-02_AUCTION §7 surface the
 * source-contract tests assert verbatim; every other field is inherited
 * from the contract (all required — the serializer always emits them,
 * null when unset).
 */
export interface AuctionMediaItem extends AuctionMediaItemContract {
  type: 'image' | 'video';
  blurhash: string | null;
  focalX: number | null;
  focalY: number | null;
  posterUrl: string | null;
  order: number;
}

/** Auction result and fulfilment contract. Per spec 02_AUCTION §8.
 * The frontend must not invent next steps — these come from the
 * backend. */
export interface AuctionFulfilmentSummary {
  orderId: string | null;
  paymentStatus:
    | 'not_started'
    | 'pending'
    | 'authorised'
    | 'paid'
    | 'failed'
    | 'refunded';
  fulfilmentStatus:
    | 'not_started'
    | 'awaiting_seller'
    | 'awaiting_buyer'
    | 'ready_to_ship'
    | 'shipped'
    | 'delivered'
    | 'completed'
    | 'cancelled';
  buyerNextAction: string | null;
  sellerNextAction: string | null;
}

export interface AuctionDetailResponse {
  ok: true;
  auction: AuctionDetail;
  bidActivity: AuctionBidActivity[];
  serverNow: string;
}

/** GET /users/me/auction-bids row — the caller's own bid plus the
 *  nested auction card (a slimmer projection than the board row: no
 *  seller block, no watch/participation fields, no startsAt). Direct
 *  alias of the canonical contract. */
export type MyAuctionBid = AuctionMyBidContract;

/**
 * A bid row the client may hold — the tolerant union across the bid
 * mutation echoes (place-bid, buy-now, lookup-by-key) and ledger rows.
 * The core identity fields are always present; the proxy/ledger fields
 * are emitted only by the surfaces that carry them (documented per
 * field). `bidderId` is absent on the lookup-by-key replay — the stored
 * response predates the bidder echo — so it stays optional here.
 */
export interface MarketAuctionBid {
  id: number;
  auctionId: string;
  /** Present on committed-bid echoes; absent on the lookup replay. */
  bidderId?: string;
  /** Masked handle — ledger rows only; mutation echoes omit it. */
  bidderUsername?: string;
  amountGbp: number;
  createdAt: string;
  /** Proxy-armed marker — emitted by POST /auctions/:id/bids and
   * lookup-by-key; absent on list and buy-now bid rows. */
  isProxy?: boolean;
  /** Armed proxy ceiling; null on plain bids. Emitted alongside
   * isProxy. */
  maxBidGbp?: number | null;
  /** Server-generated proxy defence/advance flag — ledger rows only. */
  isAuto?: boolean;
  /** Viewer flag — the detail bid-activity window only. */
  isViewer?: boolean;
  /** Set once the bid is withdrawn (bidder retraction or seller
   *  cancel) — the row stays in the ledger, marked. NULL while live. */
  retractedAt?: string | null;
  retractedReason?: string | null;
}

/** Normalized place-bid result — the committed ledger row plus the
 *  post-resolution auction echo (proxy defence/advance can move
 *  currentBidGbp beyond the submitted amountGbp) and the AML stub.
 *  The wire envelope's ok/idempotent keys are not surfaced. */
export interface MarketAuctionBidResult {
  bid: MarketAuctionBid;
  auction: AuctionBidPlacedResponseContract['auction'];
  aml: AuctionAmlAlertContract | null;
}

export type CoOwnSettlementMode = 'ONEZE';

export interface MarketCoOwnAsset {
  id: string;
  listingId: string;
  issuerId: string;
  issuer?: {
    username: string;
    displayName: string | null;
    avatar: string | null;
    location: string | null;
  } | null;
  /** WS2: Tiered issuer verification. Null when no profile row exists
   * (fail closed — the frontend shows no badge). */
  issuerVerification?: {
    tier: 'email' | 'id' | 'seller';
    tierSetAt: string | null;
    kycVerified: boolean;
    sellerStandardsMet: boolean;
  } | null;
  title: string;
  imageUrl: string | null;
  category?: string | null;
  totalUnits: number;
  availableUnits: number;
  unitPriceGbp: number;
  unitPriceStable: number;
  settlementMode: CoOwnSettlementMode;
  issuerJurisdiction: string | null;
  marketMovePct24h: number | null;
  holders: number;
  volume24hGbp: number | null;
  /** Current top-of-book and executable depth; null price means no orders. */
  bestBidGbp?: number | null;
  bestAskGbp?: number | null;
  bidDepthUnits?: number;
  askDepthUnits?: number;
  isOpen: boolean;
  createdAt: string;
  updatedAt: string;
  /** Backend lifecycle: offering stage. Optional for backward
   * compatibility — older projections may omit this. */
  offeringStatus?: 'offering' | 'allocated' | 'failed' | 'closed';
  /** Backend lifecycle: secondary-market trading stage. Optional
   * for backward compatibility. */
  marketStatus?: 'pre_market' | 'trading' | 'paused' | 'closed';
  /** Last settled trade price in GBP. Null when no trades have
   * occurred. Optional for backward compatibility. */
  lastTradePriceGbp?: number | null;
  /** Per spec 03_COOWN §2: backend-backed market snapshot. Null
   * until the backend exposes lastExecutionPriceGbp. The frontend
   * must not label reference price as "Last trade" without this. */
  marketSnapshot?: CoOwnMarketSnapshot | null;
  /** Per spec 03_COOWN §4: canonical OHLC candles. Empty array when
   * no candle data exists. The frontend gates the candle toggle on
   * this. */
  candles?: CoOwnCandle[];
  /** T06: Versioned rights/dossier. Null when no rights have been
   * published for this asset. The frontend must not claim rights
   * guarantees without this being populated. */
  rights?: CoOwnRights | null;
  /** GAP 4: Versioned risk disclosures. Null when none published. */
  riskDisclosures?: CoOwnRiskDisclosures | null;
  /** WS5: Explicit listing tier. 'preview' = visible but not tradeable
   * (rights pending); 'listed' = tradeable; 'badged' = tradeable + verified;
   * 'delisted' = hidden. */
  listingTier?: 'preview' | 'listed' | 'badged' | 'delisted';
  /** WS3: Escrow partner holding funds during settlement. */
  escrowPartner?: string | null;
  /** WS3: URL to the escrow terms document. */
  escrowTermsUrl?: string | null;
  /** WS3: Expected settlement time in hours. Null when variable. */
  settlementEtaHours?: number | null;
  /** WS4: Whether buyer funds/units are safeguarded. Backend-backed
   * (no longer hardcoded false). */
  safeguarded?: boolean;
  /** WS4: The safeguarding partner (e.g. segregated wallet provider). */
  safeguardingPartner?: string | null;
  /** WS4: URL to the safeguarding evidence document. */
  safeguardingEvidenceUrl?: string | null;
  /** WS4: URL to the safeguarding terms. */
  safeguardingTermsUrl?: string | null;
  /** WS6: Days since the last public market audit event. Null when no
   * events exist. >7 days = stale pricing notice. */
  staleMarkDays?: number | null;
  /** WS6: Last 10 public market audit events (price marks, supply
   * changes, listing tier transitions). */
  marketAuditEvents?: CoOwnMarketAuditEvent[];
  // ── Trust profile (WS1) ──
  // All fields nullable so existing assets don't break. The frontend
  // fails closed: a null field means the corresponding UI element does
  // not render (no fabricated trust signals).
  legalVehicleType?: 'spv' | 'llc' | 'trust' | 'series_llc' | 'none' | null;
  legalVehicleName?: string | null;
  legalVehicleJurisdiction?: string | null;
  custodianName?: string | null;
  custodianLocation?: string | null;
  custodyInsured?: boolean;
  custodyInsurer?: string | null;
  custodyPolicyRef?: string | null;
  custodyCoverageGbp?: number | null;
  authenticityStatus?: 'unverified' | 'pending' | 'verified' | null;
  authenticityMethod?: string | null;
  authenticityVerifiedAt?: string | null;
  provenance?: string | null;
  conditionGrade?: string | null;
  appraisalValueGbp?: number | null;
  appraisalValuedAt?: string | null;
  appraisalValuer?: string | null;
  /** Days since the appraisal was last valued. Null when no appraisal. */
  appraisalStaleDays?: number | null;
  buyerProtection?: boolean;
  buyerProtectionTermsUrl?: string | null;
  /** Append-only audit trail of trust-profile changes (last 10). */
  trustAuditEvents?: CoOwnTrustAuditEvent[];
  // ── Recourse agreement (WS7) ──
  /** Whether the seller has signed the personal liability recourse agreement. */
  recourseAgreementSigned?: boolean;
  /** Recourse status: 'pending' (not signed), 'active' (signed), 'triggered'
   * (seller defaulted), 'settled' (debt recovered), 'disputed'. */
  recourseStatus?: 'pending' | 'active' | 'triggered' | 'settled' | 'disputed';
  /** Total cumulative traded value in GBP. Used to calculate seller's debt
   * if recourse is triggered. */
  totalTradedValueGbp?: number;
  /** Number of active verification demands from unit holders. */
  activeVerificationDemands?: number;
  /** Backend-authoritative proportional trading fee. */
  tradingFeeRate?: number;
  /** Wave 10/11: ISO date when the position lockup / holding period
   * ends. Null when no lockup applies. */
  lockupEndDate?: string | null;
  /** Wave 10/11: Duration of the lockup period in months. Null when
   * no lockup applies. */
  lockupMonths?: number | null;
  /** Wave 10/11: Fee schedule for the asset. Null when not published. */
  feeSchedule?: {
    managementFeePct: number | null;
    performanceFeePct: number | null;
    platformFeePct: number | null;
    sourcingFeeGbp: number | null;
  } | null;
  /** Wave 10/11: Active buyout offer on the asset. Null when no offer
   * is active. */
  activeBuyoutOffer?: {
    priceGbp: number;
    premiumPct: number | null;
    expiry: string | null;
  } | null;
}

/** Trust-profile audit event (WS1, SEC Rule 17Ad-7 pattern). */
export interface CoOwnTrustAuditEvent {
  eventType:
    | 'trust_profile_created'
    | 'authenticity_updated'
    | 'custody_changed'
    | 'insurance_changed'
    | 'appraisal_refreshed'
    | 'vehicle_updated'
    | 'buyer_protection_changed';
  createdAt: string;
  changedByLabel?: string | null;
}

/** WS6: Market-level audit event (price marks, supply changes, etc.) */
export interface CoOwnMarketAuditEvent {
  id: number;
  eventType:
    | 'price_mark'
    | 'supply_change'
    | 'listing_tier_transition'
    | 'rights_published'
    | 'trade_settled'
    | 'trade_failed'
    | 'appraisal_refreshed'
    | 'verification_tier_changed';
  payload?: unknown;
  createdAt: string;
}

/** Co-Own rights/dossier. Per T06: versioned, attributable rights
 * document attached to each Co-Own asset. */
export interface CoOwnRights {
  id: string;
  version: number;
  rightsType: 'fractional_ownership' | 'revenue_share' | 'usage_rights' | 'custody';
  jurisdiction: string;
  governingLaw: string | null;
  summaryTerms: string;
  transferable: boolean;
  minHoldingUnits: number;
  publishedAt: string;
  /** WS5: When the rights answer is expected, if currently TBC. */
  tbcEtaDate?: string | null;
  /** WS5: Why the rights answer is pending, if currently TBC. */
  tbcReason?: string | null;
  /** GAP 3: Structured economic rights (revenue share, dividend, etc.). */
  economicRights?: string | null;
  /** GAP 3: Structured voting rights (governance, consent, etc.). */
  votingRights?: string | null;
  /** GAP 3: Structured exit rights (redemption, wind-up, drag/tag). */
  exitRights?: string | null;
  /** GAP 3: Structured fee rights (management fee, carry, etc.). */
  feeRights?: string | null;
}

/** GAP 4: Versioned risk disclosures for a Co-Own asset. */
export interface CoOwnRiskDisclosures {
  marketRisk: string | null;
  liquidityRisk: string | null;
  custodyRisk: string | null;
  regulatoryRisk: string | null;
  counterpartyRisk: string | null;
  otherRisks: string | null;
  publishedAt: string;
}

/** Co-Own market snapshot. Per spec 03_COOWN §2. */
export interface CoOwnMarketSnapshot {
  /** Schema version for forward-compatible market snapshot parsing. */
  version: number;
  /** Server time at which the snapshot was assembled. */
  asOf: string;
  /** Newest source timestamp represented by the snapshot. Use this for
   * freshness labels; `asOf` only describes response assembly time. */
  sourceAsOf?: string | null;
  /** GAP 5: Connection status — 'live', 'stale', 'closed', or 'degraded'. */
  connectionStatus?: 'live' | 'stale' | 'closed' | 'degraded';
  /** Last settled execution price in GBP. Null when no settled trades
   * exist. The frontend uses this to distinguish "Reference unit
   * price" from "Last settled trade". */
  lastExecutionPriceGbp: number | null;
  /** Timestamp of the last settled execution. */
  lastExecutionAt: string | null;
  /** 24h volume in GBP. */
  volume24hGbp: number | null;
  /** 24h price change percentage. */
  marketMovePct24h: number | null;
  /** Best bid price in GBP. */
  bestBidGbp: number | null;
  /** Best ask price in GBP. */
  bestAskGbp: number | null;
}

/** Co-Own OHLC candle. Per spec 03_COOWN §4. */
export interface CoOwnCandle {
  timestamp: string;
  periodStart?: string;
  periodEnd?: string;
  openGbp: number;
  highGbp: number;
  lowGbp: number;
  closeGbp: number;
  volume: number;
}

export type CoOwnOrderSide = 'buy' | 'sell';

export interface MarketCoOwnOrder {
  id: number;
  assetId: string;
  /** Omitted from public market responses; present only in owner-scoped views. */
  userId?: string;
  side: CoOwnOrderSide;
  orderType?: 'market' | 'limit' | 'protected_market';
  limitPriceGbp?: number | null;
  protectionPriceGbp?: number | null;
  units: number;
  remainingUnits?: number;
  filledUnits?: number;
  unitPriceGbp: number;
  feeGbp: number;
  totalGbp: number;
  status: 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected';
  timeInForce?: 'GFD' | 'GTC90';
  expiresAt?: string | null;
  cancelReason?: 'user' | 'expired' | 'rejected' | 'system' | null;
  createdAt: string;
  updatedAt?: string;
}

export interface MarketCoOwnBuyoutOffer {
  id: string;
  assetId: string;
  bidderUserId: string;
  offerPriceGbp: number;
  targetUnits: number;
  acceptedUnits: number;
  status: string;
  expiresAt: string;
  /** U45: offer metadata. Carries the client-supplied idempotency key so a
   * lost create response can be resolved by matching against existing
   * offers. Optional for backward compatibility. */
  metadata?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export type MarketHistoryChannel = 'auction' | 'co-own';
export type MarketHistoryAction = 'bid' | 'buy-units' | 'sell-units';

export interface MarketHistoryItem {
  id: string;
  channel: MarketHistoryChannel;
  action: MarketHistoryAction;
  referenceId: string;
  amountGbp: number;
  units: number | null;
  filledUnits?: number | null;
  remainingUnits?: number | null;
  unitPriceGbp: number | null;
  /** Null unless the row charges the viewer a fee. Auction bids never
   *  carry one — a win captures exactly the bid (the platform charge is
   *  carved out of the seller's escrow share; Buy-Now orders record fee
   *  0) — so only co-own orders report a fee here. */
  feeGbp: number | null;
  status: 'open' | 'partially_filled' | 'filled' | 'cancelled' | 'rejected' | null;
  orderType: 'market' | 'limit' | 'protected_market' | null;
  note: string | null;
  timestamp: string;
  /** Backend-provided numeric order ID for cancel/amend operations. */
  orderId?: number | null;
}

export interface MarketHistoryCursor {
  cursorTs: string;
  cursorId: string;
}

export interface MarketHistoryPage {
  items: MarketHistoryItem[];
  pageInfo: {
    hasMore: boolean;
    nextCursor?: MarketHistoryCursor;
  };
}

// Response envelopes alias the canonical contracts — the client-held
// row types (MarketAuction & friends) are assignable from the contract
// projections, so the fetch types stay truthful without redeclaring
// wire shapes.
type ListAuctionsResponse = AuctionListPageContract;

type GetAuctionDetailResponse = AuctionDetailResponse;

type GetWatchlistResponse = AuctionWatchlistPageContract;

type WatchToggleResponse = AuctionWatchResponseContract;

type GetMyAuctionBidsResponse = AuctionMyBidsPageContract;

type PlaceAuctionBidResponse = AuctionBidPlacedResponseContract;

// The standalone ledger page emits AuctionBidActivityContract rows
// (no isViewer — that flag is detail-window-only).
type ListAuctionBidsResponse = AuctionBidPageContract;

interface PlaceCoOwnOrderResponse {
  ok: true;
  order: MarketCoOwnOrder;
  asset: {
    id: string;
    availableUnits: number;
    holders: number;
    volume24hGbp: number;
    updatedAt: string;
  };
  aml?: {
    alertId: string;
    status: string;
  } | null;
}

interface CreateCoOwnBuyoutOfferResponse {
  ok: true;
  offer: MarketCoOwnBuyoutOffer;
  aml?: {
    alertId: string;
    status: string;
  } | null;
}

interface ListCoOwnOrdersResponse {
  ok: true;
  items: MarketCoOwnOrder[];
}

interface ListUserMarketHistoryResponse {
  ok: true;
  items: MarketHistoryItem[];
  pageInfo: {
    hasMore: boolean;
    nextCursor?: MarketHistoryCursor;
  };
}

export interface ListAuctionsOptions {
  status?: 'live' | 'scheduled' | 'ended' | 'all';
  query?: string;
  category?: string;
  /** CSV of categories — the filter sheet is multi-select. */
  categories?: string;
  sort?: AuctionSortMode;
  watchedOnly?: boolean;
  seller?: 'me';
  cursor?: string;
  limit?: number;
  priceMin?: number;
  priceMax?: number;
}

// ── Auction House home aggregate ──

/** GET /auctions/home attention.reason — why the server picked the
 *  attention item; null when the pick is a market highlight. */
export type AttentionReason = AuctionHomeAttentionReasonContract | null;

/** Home activity counters — direct projection of the contract's
 *  activity block. */
export type AuctionHomeActivity = AuctionHomeContract['activity'];

/** Category rail tile — direct alias of the contract entry. */
export type CategoryWorld = AuctionCategoryWorldContract;

/** Seller rail summary — present only when the viewer has seller
 *  auctions; the contract omits the key entirely otherwise. */
export type SellerSummary = NonNullable<AuctionHomeContract['sellerSummary']>;

/**
 * Mobile view of GET /auctions/home — mirrors AuctionHomeContract with
 * the client-held row type: every rail emits AuctionHomeItemContract on
 * the wire, which is assignable to MarketAuction (the tolerant union
 * above). Kept as a local interface because the row type is widened to
 * MarketAuction rather than the per-surface contract.
 */
export interface AuctionHomeResponse {
  ok: true;
  serverNow: string;
  attention: {
    item: MarketAuction | null;
    reason: AttentionReason;
  };
  activity: AuctionHomeActivity;
  closingSoon: MarketAuction[];
  live: MarketAuction[];
  upcoming: MarketAuction[];
  categoryWorlds: CategoryWorld[];
  recentlyClosed: MarketAuction[];
  sellerSummary?: SellerSummary;
  sellerAuctions: MarketAuction[];
  watchlist: MarketAuction[];
}

// ── Auction browse scope & facets (Phase 2 canonical browse state) ──

export type AuctionScope = 'live' | 'upcoming' | 'results' | 'watching';

/** Faceted-search counts — the contract's facets block verbatim
 *  (statusCounts keys are the wire's live/upcoming/results/watching —
 *  'results' is the ended scope's wire name). */
export type AuctionFacets = AuctionFacetsContract['facets'];

interface ListAuctionBidsOptions {
  /** Page size. The route's own default is smaller than its maximum, so a caller that intends to
   *  measure completeness against the server's bound has to ask for it explicitly — that is the ledger
   *  hook, which names `AUCTION_BID_LEDGER_ROW_BOUND` because its coverage claim is a claim about it. */
  limit?: number;
  /** Opaque keyset cursor from the previous page's `nextCursor`. Absent means the newest page. */
  cursor?: string | null;
}

interface ListCoOwnAssetsOptions {
  segment?: 'offerings' | 'trading';
  sort?: 'volume' | 'price_asc' | 'price_desc' | 'newest' | 'movers';
  openOnly?: boolean;
  issuerId?: string;
  limit?: number;
  /** U03: Server-side search query. When the backend supports it, this
   * filters assets server-side so the catalogue search is not limited to
   * the first 120 fetched items. The backend may ignore unsupported params. */
  search?: string;
  /** U03: Cursor for pagination. When the backend supports it, this
   * fetches the next page of results. Absent means first page. */
  cursor?: string;
  priceInterval?: CoOwnWindowInterval;
}

interface ListCoOwnAssetOrdersOptions {
  limit?: number;
}

interface ListUserMarketHistoryOptions {
  channel?: 'all' | MarketHistoryChannel;
  limit?: number;
  cursorTs?: string;
  cursorId?: string;
}

/** POST /auctions/:id/bids body — identical to the pre-bid request
 *  (the routes share the schema). amountGbp required, maxBidGbp the
 *  optional proxy ceiling, idempotencyKey optional on the wire. */
export type PlaceAuctionBidInput = PlaceAuctionBidRequestContract;

interface PlaceCoOwnOrderInput {
  userId: string;
  side: CoOwnOrderSide;
  units: number;
  orderType?: 'market' | 'limit' | 'protected_market';
  limitPriceGbp?: number;
  maxPriceGbp?: number;  // for protected_market buy orders
  minPriceGbp?: number;  // for protected_market sell orders
  /** Active server reservation created immediately before confirmation. */
  reservationId: string;
  /** Client-supplied idempotency key per spec 10 §1. Prevents duplicate orders on retry. */
  idempotencyKey?: string;
  /** Time-in-force / duration for resting limit orders. GFD = Good For Day, GTC90 = Good Till Cancelled (90 days). */
  timeInForce?: 'GFD' | 'GTC90';
}

interface CreateCoOwnBuyoutOfferInput {
  bidderUserId: string;
  offerPriceGbp: number;
  targetUnits?: number;
  expiresInHours?: number;
  /** U45: Client-supplied idempotency key. Stored in offer metadata so a
   * lost response can be resolved by listing offers and matching the key. */
  idempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

function toQuery(params: Record<string, string | number | boolean | undefined>) {
  const search = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined) {
      return;
    }

    search.set(key, String(value));
  });

  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

/** POST /auctions body — the create schema verbatim (anti-sniping
 *  policy fields all optional; the route's defaults fill the rest). */
export type CreateAuctionInput = CreateAuctionRequestContract;

/** POST /auctions echo — a reduced row, NOT the full market row;
 *  clients navigate on id and let the detail read resolve the true
 *  projection (idempotent is always emitted — false fresh, true replay). */
export type CreateAuctionResponse = AuctionCreateResponseContract;

export async function createAuction(input: CreateAuctionInput): Promise<CreateAuctionResponse['auction']> {
  const payload = await fetchJson<CreateAuctionResponse>('/auctions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return payload.auction;
}

export async function listAuctions(options: ListAuctionsOptions = {}): Promise<{ items: MarketAuction[]; nextCursor: string | null; serverNow: string }> {
  const query = toQuery({
    status: options.status,
    query: options.query,
    category: options.category,
    categories: options.categories,
    sort: options.sort,
    watchedOnly: options.watchedOnly,
    seller: options.seller,
    cursor: options.cursor,
    limit: options.limit,
    priceMin: options.priceMin,
    priceMax: options.priceMax,
  });
  const payload = await fetchJson<ListAuctionsResponse>(`/auctions${query}`);
  return { items: payload.items, nextCursor: payload.nextCursor, serverNow: payload.serverNow };
}

// ── Server-driven facets (Phase 2: canonical category endpoint) ──
// Returns stable category/price/status facets independent of loaded inventory.
// The filter sheet uses these instead of deriving categories from home payload.

export interface AuctionFacetsOptions {
  scope?: AuctionScope;
  query?: string;
  category?: string;
  /** CSV of categories — multi-select. */
  categories?: string;
  priceMin?: number;
  priceMax?: number;
}

type AuctionFacetsResponse = AuctionFacetsContract;

export async function getAuctionFacets(options: AuctionFacetsOptions = {}): Promise<AuctionFacets> {
  // Inline scope→status mapping to avoid circular dependency on auctionHomeLogic.
  const scopeStatus: string | undefined = options.scope
    ? options.scope === 'live' ? 'live'
      : options.scope === 'upcoming' ? 'scheduled'
      : options.scope === 'results' ? 'ended'
      : undefined // 'watching' → no server-side status filter
    : undefined;
  const query = toQuery({
    status: scopeStatus,
    query: options.query,
    category: options.category,
    categories: options.categories,
    priceMin: options.priceMin,
    priceMax: options.priceMax,
  });
  const payload = await fetchJson<AuctionFacetsResponse>(`/auctions/facets${query}`);
  return payload.facets;
}

// ── Dev mock fallback for /auctions/home ──
// Used only when ENABLE_RUNTIME_MOCKS is true and the backend is unreachable.
// Follows the same pattern as BackendDataContext falling back to MOCK_LISTINGS.
const MOCK_SELLER: AuctionSeller = {
  id: 'mock-seller-1',
  username: 'atelier_vault',
  displayName: 'Atelier Vault',
  avatarUrl: null,
};

const MOCK_SELLER_2: AuctionSeller = {
  id: 'mock-seller-2',
  username: 'curated_archive',
  displayName: 'Curated Archive',
  avatarUrl: null,
};

function isoFromNow(minutesFromNow: number): string {
  return new Date(Date.now() + minutesFromNow * 60_000).toISOString();
}

function mockAuction(
  id: string,
  title: string,
  opts: {
    seller?: AuctionSeller;
    startsInMin?: number;
    endsInMin?: number;
    startingBidGbp?: number;
    currentBidGbp?: number;
    bidCount?: number;
    buyNowPriceGbp?: number | null;
    reservePriceGbp?: number | null;
    lifecycle?: AuctionLifecycle;
    viewerState?: AuctionViewerState;
    isWatched?: boolean;
    category?: string | null;
    brand?: string | null;
    imageUrl?: string | null;
  } = {}
): MarketAuction {
  const startsInMin = opts.startsInMin ?? -60;
  const endsInMin = opts.endsInMin ?? 30;
  return {
    id,
    listingId: `listing-${id}`,
    seller: opts.seller ?? MOCK_SELLER,
    title,
    imageUrl: opts.imageUrl ?? null,
    brand: opts.brand ?? null,
    category: opts.category ?? null,
    conditionLabel: 'Excellent',
    startsAt: isoFromNow(startsInMin),
    endsAt: isoFromNow(endsInMin),
    startingBidGbp: opts.startingBidGbp ?? 50,
    currentBidGbp: opts.currentBidGbp ?? 80,
    minimumNextBidGbp: (opts.currentBidGbp ?? 80) + 5,
    buyNowPriceGbp: opts.buyNowPriceGbp ?? null,
    reservePriceGbp: opts.reservePriceGbp ?? null,
    bidCount: opts.bidCount ?? 3,
    lifecycle: opts.lifecycle ?? 'live',
    terminalReason: null,
    viewerState: opts.viewerState ?? 'not_participating',
    isWatched: opts.isWatched ?? false,
    // Identity-privacy pair — the mock row has no winner.
    hasWinner: false,
    winnerBidderId: null,
    cancelledAt: null,
    settledAt: null,
    paidAt: null,
    paymentDeadlineAt: null,
    secondChanceOfferedTo: null,
    cancelledBy: null,
    cancelledReason: null,
    antiSniping: null,
    createdAt: isoFromNow(-1440),
  };
}

function getMockAuctionHome(): AuctionHomeResponse {
  const now = new Date();
  return {
    ok: true,
    serverNow: now.toISOString(),
    attention: {
      item: mockAuction('mock-att-1', 'Vintage Rolex Datejust', {
        seller: MOCK_SELLER_2,
        startsInMin: -120,
        endsInMin: 8,
        startingBidGbp: 1200,
        currentBidGbp: 1850,
        bidCount: 12,
        viewerState: 'outbid',
        isWatched: true,
        brand: 'Rolex',
        category: 'Watches',
        reservePriceGbp: 1500,
      }),
      reason: 'outbid',
    },
    activity: {
      activeCount: 3,
      needsAttentionCount: 1,
      leadingCount: 1,
      outbidCount: 1,
      watchingCount: 4,
      unresolvedWonCount: 0,
    },
    closingSoon: [
      mockAuction('mock-cs-1', 'Vintage Rolex Datejust', {
        seller: MOCK_SELLER_2,
        startsInMin: -120,
        endsInMin: 8,
        startingBidGbp: 1200,
        currentBidGbp: 1850,
        bidCount: 12,
        viewerState: 'outbid',
        isWatched: true,
        brand: 'Rolex',
        category: 'Watches',
        reservePriceGbp: 1500,
      }),
      mockAuction('mock-cs-2', 'Hermès Birkin 30 Togo', {
        seller: MOCK_SELLER,
        startsInMin: -90,
        endsInMin: 22,
        startingBidGbp: 4000,
        currentBidGbp: 5200,
        bidCount: 8,
        viewerState: 'leading',
        isWatched: true,
        brand: 'Hermès',
        category: 'Bags',
        reservePriceGbp: 6000,
      }),
      mockAuction('mock-cs-3', 'Leica M6 Black Paint', {
        seller: MOCK_SELLER_2,
        startsInMin: -45,
        endsInMin: 35,
        startingBidGbp: 800,
        currentBidGbp: 1100,
        bidCount: 5,
        brand: 'Leica',
        category: 'Cameras',
      }),
    ],
    live: [
      mockAuction('mock-live-1', 'Nike Dunk Low Panda', {
        seller: MOCK_SELLER,
        startsInMin: -30,
        endsInMin: 120,
        startingBidGbp: 60,
        currentBidGbp: 95,
        bidCount: 4,
        brand: 'Nike',
        category: 'Sneakers',
      }),
      mockAuction('mock-live-2', 'Supreme Box Logo Tee FW23', {
        seller: MOCK_SELLER_2,
        startsInMin: -20,
        endsInMin: 180,
        startingBidGbp: 40,
        currentBidGbp: 72,
        bidCount: 6,
        brand: 'Supreme',
        category: 'Streetwear',
      }),
    ],
    upcoming: [
      mockAuction('mock-up-1', 'Patek Philippe Calatrava 5196', {
        seller: MOCK_SELLER_2,
        startsInMin: 240,
        endsInMin: 1440,
        startingBidGbp: 5000,
        currentBidGbp: 5000,
        bidCount: 0,
        lifecycle: 'upcoming',
        brand: 'Patek Philippe',
        category: 'Watches',
      }),
      mockAuction('mock-up-2', 'Chanel Classic Flap Medium', {
        seller: MOCK_SELLER,
        startsInMin: 720,
        endsInMin: 2880,
        startingBidGbp: 3000,
        currentBidGbp: 3000,
        bidCount: 0,
        lifecycle: 'upcoming',
        brand: 'Chanel',
        category: 'Bags',
      }),
    ],
    categoryWorlds: [
      { categoryKey: 'watches', displayName: 'Watches', representativeImageUrl: null, representativeCoverMedia: null, availableCount: 12 },
      { categoryKey: 'bags', displayName: 'Bags', representativeImageUrl: null, representativeCoverMedia: null, availableCount: 8 },
      { categoryKey: 'sneakers', displayName: 'Sneakers', representativeImageUrl: null, representativeCoverMedia: null, availableCount: 15 },
      { categoryKey: 'cameras', displayName: 'Cameras', representativeImageUrl: null, representativeCoverMedia: null, availableCount: 5 },
    ],
    recentlyClosed: [
      mockAuction('mock-rc-1', 'Omega Speedmaster Pro', {
        seller: MOCK_SELLER,
        startsInMin: -2880,
        endsInMin: -120,
        startingBidGbp: 1000,
        currentBidGbp: 2400,
        bidCount: 18,
        lifecycle: 'ended',
        viewerState: 'lost',
        brand: 'Omega',
        category: 'Watches',
      }),
    ],
    sellerSummary: {
      liveCount: 1,
      scheduledCount: 0,
      completedCount: 2,
    },
    sellerAuctions: [
      mockAuction('mock-sa-1', 'Nike Dunk Low Panda', {
        seller: MOCK_SELLER,
        startsInMin: -30,
        endsInMin: 120,
        startingBidGbp: 60,
        currentBidGbp: 95,
        bidCount: 4,
        viewerState: 'seller',
        brand: 'Nike',
        category: 'Sneakers',
      }),
    ],
    watchlist: [
      mockAuction('mock-w-1', 'Vintage Rolex Datejust', {
        seller: MOCK_SELLER_2,
        startsInMin: -120,
        endsInMin: 8,
        startingBidGbp: 1200,
        currentBidGbp: 1850,
        bidCount: 12,
        viewerState: 'outbid',
        isWatched: true,
        brand: 'Rolex',
        category: 'Watches',
      }),
      mockAuction('mock-w-2', 'Hermès Birkin 30 Togo', {
        seller: MOCK_SELLER,
        startsInMin: -90,
        endsInMin: 22,
        startingBidGbp: 4000,
        currentBidGbp: 5200,
        bidCount: 8,
        viewerState: 'leading',
        isWatched: true,
        brand: 'Hermès',
        category: 'Bags',
      }),
    ],
  };
}

export async function getAuctionHome(): Promise<AuctionHomeResponse> {
  try {
    return await fetchJson<AuctionHomeResponse>('/auctions/home');
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /auctions/home failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      return getMockAuctionHome();
    }
    warnIfMockSuppressed('getAuctionHome', err);
    throw err;
  }
}

export async function getAuctionDetail(auctionId: string): Promise<AuctionDetailResponse> {
  const payload = await fetchJson<GetAuctionDetailResponse>(
    `/auctions/${encodeURIComponent(auctionId)}`
  );
  return payload;
}

export async function getWatchlist(cursor?: string): Promise<{ items: MarketAuction[]; nextCursor: string | null }> {
  const query = toQuery({ cursor });
  const payload = await fetchJson<GetWatchlistResponse>(`/auctions/watchlist${query}`);
  return { items: payload.items, nextCursor: payload.nextCursor };
}

export async function addToWatchlist(auctionId: string): Promise<boolean> {
  const payload = await fetchJson<WatchToggleResponse>(
    `/auctions/${encodeURIComponent(auctionId)}/watch`,
    { method: 'POST' }
  );
  return payload.isWatched;
}

export async function removeFromWatchlist(auctionId: string): Promise<boolean> {
  const payload = await fetchJson<WatchToggleResponse>(
    `/auctions/${encodeURIComponent(auctionId)}/watch`,
    { method: 'DELETE' }
  );
  return payload.isWatched;
}

export async function getMyAuctionBids(
  status?: 'active' | 'leading' | 'outbid' | 'won' | 'lost' | 'all',
  cursor?: string
): Promise<{ items: MyAuctionBid[]; nextCursor: string | null }> {
  const query = toQuery({ status, cursor });
  const payload = await fetchJson<GetMyAuctionBidsResponse>(`/users/me/auction-bids${query}`);
  return { items: payload.items, nextCursor: payload.nextCursor };
}

// ── Unknown-outcome reconciliation ──────────────────────────────────
//
// When a POST /auctions/:auctionId/bids response is lost (network
// timeout), the client cannot tell whether the bid was placed. This
// lookup resolves the ambiguity by querying the backend by idempotency key.
//
// The bid row is the commit record: the POST inserts it in the same
// transaction as the idempotency claim, behind the auction FOR UPDATE lock
// a concurrent bid, Buy Now or settlement can hold past the client's
// timeout — so a missing row never proves the bid absent. Returns one of
// two states (the payout lookup's repaired grammar,
// lookupPayoutByIdempotencyKey):
//   - 'acknowledged': a visible bid row exists; body contains the bid
//   - 'processing': no committed bid is visible yet (the original POST
//     may still be committing), or the lookup transiently failed. The
//     caller must keep its idempotency key — clearing the key on absence
//     would let a retry mint a second bid beside the first.

import type { LookupResult } from '../hooks/useUnknownOutcomeReconciliation';

/** Bid row plus the auction echo the lookup endpoint replays from the
 *  stored idempotent response — `extended` answers "did THIS bid extend
 *  the close" while `endsAt`/`extensionCount` are the lot's current
 *  authoritative values. Absent on backends predating the echo. */
export interface AuctionBidLookupValue extends MarketAuctionBid {
  auction?: AuctionBidLookupAcknowledgedContract['auction'];
}

export async function lookupAuctionBidByIdempotencyKey(
  idempotencyKey: string,
): Promise<LookupResult<AuctionBidLookupValue>> {
  try {
    const payload = await fetchJson<AuctionBidLookupAcknowledgedContract>(
      `/users/me/auction-bids/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    // Acknowledge only a VISIBLE bid row. The repaired backend answers
    // 200 {status:'processing'} for an invisible one (the bid POST commits
    // behind the auction lock); an older backend answers 404. Neither is
    // proof the bid is absent.
    if (payload.status === 'acknowledged' && payload.bid) {
      return { status: 'acknowledged', value: { ...payload.bid, auction: payload.auction } };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the bid POST's uncommitted transaction (its row is
    // inserted behind the auction FOR UPDATE lock that can outlive the
    // client's timeout). Absence is never proof, so every failure — 404
    // included — keeps the caller polling with its key. Never
    // 'safe_to_retry'.
    return { status: 'processing' };
  }
}

/** A launch whose response never arrived. `POST /auctions` replays a same-key
 *  launch against `auctions.idempotency_key`, so launching the unchanged draft
 *  again is already safe — but that only tells the seller the truth by making
 *  them launch again. This asks the same question without a write. The keyed
 *  lot row commits atomically with the listing pause, behind the listing FOR
 *  UPDATE lock a concurrent writer can hold past the client's timeout — so a
 *  missing row never proves the launch absent (the repaired grammar the bid
 *  and Buy Now lookups above carry). */
export type AuctionLaunchLookupValue = AuctionLaunchLookupAcknowledgedContract['auction'];

export async function lookupAuctionLaunchByIdempotencyKey(
  idempotencyKey: string,
): Promise<LookupResult<AuctionLaunchLookupValue>> {
  try {
    const payload = await fetchJson<AuctionLaunchLookupResponseContract>(
      `/users/me/auctions/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    // Acknowledge only a VISIBLE lot. The repaired backend answers
    // 200 {status:'processing'} for an invisible one (the launch commits its
    // keyed row behind the listing lock); an older backend answers 404.
    // Neither is proof the launch is absent.
    if (payload.status === 'acknowledged' && payload.auction) {
      return { status: 'acknowledged', value: payload.auction };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the launch POST's uncommitted transaction (its keyed row
    // commits behind the listing FOR UPDATE lock that can outlive the
    // client's timeout). Absence is never proof, so every failure — 404
    // included — keeps the caller polling with its key. Never
    // 'safe_to_retry'.
    return { status: 'processing' };
  }
}

/** A Buy Now whose response never arrived. The route claims `buy_now:<key>`
 *  and stores its 201 body inside the same transaction that creates the
 *  order, and the claim INSERT is inside that transaction — so a rolled-back
 *  purchase is invisible, AND a still-running one is invisible while it can
 *  still commit. Absence is never proof (the payout lookup's repaired
 *  grammar): this adapter acknowledges only a visible purchase and maps
 *  every failure — 404 included — to 'processing'. The claim is filtered to
 *  `operation_type = 'buy_now'`, so the same client key used for a bid can
 *  never be answered as a purchase. */
export type AuctionBuyNowLookupValue = AuctionBuyNowLookupAcknowledgedContract['purchase'];

export async function lookupAuctionBuyNowByIdempotencyKey(
  idempotencyKey: string,
): Promise<LookupResult<AuctionBuyNowLookupValue>> {
  try {
    const payload = await fetchJson<AuctionBuyNowLookupResponseContract>(
      `/users/me/auction-purchases/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    // Acknowledge only a VISIBLE purchase claim. The repaired backend
    // answers 200 {status:'processing'} for an invisible one (the purchase
    // commits behind the auction lock); an older backend answers 404.
    // Neither is proof nothing was bought.
    if (payload.status === 'acknowledged' && payload.purchase) {
      return { status: 'acknowledged', value: payload.purchase };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the buy-now POST's uncommitted transaction (its claim
    // is inserted behind the auction FOR UPDATE lock that can outlive the
    // client's timeout). Absence is never proof, so every failure — 404
    // included — keeps the caller polling with its key. Never
    // 'safe_to_retry'.
    return { status: 'processing' };
  }
}

export async function placeAuctionBid(
  auctionId: string,
  input: PlaceAuctionBidInput
): Promise<MarketAuctionBidResult> {
  const payload = await fetchJson<PlaceAuctionBidResponse>(
    `/auctions/${encodeURIComponent(auctionId)}/bids`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );

  return {
    bid: payload.bid,
    auction: payload.auction,
    aml: payload.aml ?? null,
  };
}

// ── Scheduled-auction pre-bids — /auctions/:auctionId/prebids ────────
// Absentee commitments on a lot still scheduled: they live in
// auction_prebids (private — only the bidder ever sees an amount) and
// fold into auction_bids in commitment order the moment the lot opens.
// Same proxy ceilings, same tie-break (earliest wins equal ceilings),
// same retraction machinery from the fold onward.

/** POST /auctions/:id/prebids body — same schema as the live-bid
 *  request (amountGbp required, maxBidGbp the optional proxy ceiling,
 *  idempotencyKey optional on the wire). */
export type PlaceAuctionPreBidInput = PlaceAuctionPreBidRequestContract;

/** The committed absentee-bid row — canonical contract (the POST echo
 *  includes bidderId, unlike the state read's viewer projection). */
export type AuctionPreBid = AuctionPreBidContract;

/**
 * Normalized place-pre-bid result — the mobile surface keeps the
 * committed row, the public count and the in-place-upgrade flag. The
 * wire echo also carries the schedule block and the AML stub
 * (AuctionPreBidPlacedResponseContract); they are not surfaced here.
 */
export interface PlaceAuctionPreBidResult {
  ok: true;
  preBid: AuctionPreBid;
  /** Public pending count after this write — the only number the
   *  seller/spectator surfaces may render. */
  preBidCount: number;
  /** True when a repeat POST raised the bidder's pending row in place —
   *  the earlier created_at keeps the fold tie-break. */
  replaced: boolean;
}

/**
 * Normalized GET /auctions/:id/prebids read — the public count plus the
 * caller's own commitment projected to the bidder only (null for
 * spectators, sellers and signed-out viewers). The wire envelope's
 * serverNow is not surfaced.
 */
export interface AuctionPreBidState {
  preBidCount: number;
  viewerPreBid: AuctionViewerPreBidContract | null;
}

/** Place or raise the caller's pre-bid. The route upserts in place under
 *  (auction, bidder), so a retry of a lost response is also safe: the
 *  idempotency key replays the stored 201 before a second write could
 *  land. */
export async function placeAuctionPreBid(
  auctionId: string,
  input: PlaceAuctionPreBidInput
): Promise<PlaceAuctionPreBidResult> {
  const payload = await fetchJson<AuctionPreBidPlacedResponseContract>(
    `/auctions/${encodeURIComponent(auctionId)}/prebids`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
  return {
    ok: true,
    preBid: payload.preBid,
    preBidCount: payload.preBidCount ?? 0,
    replaced: payload.replaced === true,
  };
}

/** Withdraw the caller's pending pre-bid — DELETE
 *  /auctions/:id/prebids/mine. Once the lot is live the commitment has
 *  folded into the ledger and withdrawal belongs to the bid-retraction
 *  route (the wire says so via PREBID_FOLDED / AUCTION_NOT_SCHEDULED). */
export async function cancelAuctionPreBid(
  auctionId: string
): Promise<{ ok: true; preBidCount: number }> {
  // The wire echo also carries preBidId (AuctionCancelPreBidContract);
  // the mobile surface keeps only the remaining public count.
  const payload = await fetchJson<AuctionCancelPreBidContract>(
    `/auctions/${encodeURIComponent(auctionId)}/prebids/mine`,
    { method: 'DELETE' }
  );
  return { ok: true, preBidCount: payload.preBidCount ?? 0 };
}

/** Public count + the caller's own row — GET /auctions/:id/prebids.
 *  Doubles as the lost-response reconciler for a pre-bid write: the
 *  viewer's committed row is the proof of record. */
export async function getAuctionPreBids(
  auctionId: string
): Promise<AuctionPreBidState> {
  const payload = await fetchJson<AuctionPreBidStateContract>(
    `/auctions/${encodeURIComponent(auctionId)}/prebids`
  );
  return {
    preBidCount: payload.preBidCount ?? 0,
    viewerPreBid: payload.viewerPreBid ?? null,
  };
}

/**
 * POST /auctions/:id/buy-now echo — provisions the order server-side
 * and ends the auction with the caller as winner. Direct extension of
 * the canonical response; `idempotent` is kept as a tolerated legacy
 * key (the contract does not declare it on this route).
 */
export interface BuyNowResult extends AuctionBuyNowResponseContract {
  idempotent?: boolean;
}

/** POST /auctions/:id/buy-now body — BOTH fields required: the key
 *  dedupes the purchase and the expected price guards drift. */
export type BuyNowInput = AuctionBuyNowRequestContract;

export async function buyAuctionNow(
  auctionId: string,
  input: BuyNowInput
): Promise<BuyNowResult> {
  const payload = await fetchJson<BuyNowResult>(
    `/auctions/${encodeURIComponent(auctionId)}/buy-now`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );

  return payload;
}

/**
 * POST /auctions/:id/cancel — the seller-cancellation echo is the slim
 * {ok, auctionId, cancelledAt} contract, NOT a market row (the legacy
 * declaration claimed a full MarketAuction the route never emitted —
 * callers ignored the return, so the honest echo is returned now).
 */
export async function cancelAuction(
  auctionId: string,
  reason?: string
): Promise<AuctionCancelResponseContract> {
  const payload = await fetchJson<AuctionCancelResponseContract>(
    `/auctions/${encodeURIComponent(auctionId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    }
  );
  return payload;
}

/** POST /auctions/:id/payment body — winner-pay; the key is REQUIRED
 *  and namespaced auction-pay:<auctionId>:<key> server-side. */
type PayAuctionInput = AuctionPaymentRequestContract;

/** Shared winner-pay envelope — POST /payment and GET
 *  /payment-status (intent may be absent on the already-paid replay;
 *  auction echoes the bound state). */
type PayAuctionResponse = AuctionPaymentResponseContract;

export async function payAuction(
  auctionId: string,
  input: PayAuctionInput
): Promise<PayAuctionResponse> {
  return fetchJson<PayAuctionResponse>(
    `/auctions/${encodeURIComponent(auctionId)}/payment`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

/**
 * Normalised winner-pay outcome from the authoritative status read —
 * a client view-model over AuctionPaymentResponseContract, not the raw
 * wire shape. 'unpaid' is only ever reported by this poll — it proves
 * no intent has been minted for the current winner. 'pending' is a
 * real in-flight attempt and is never treated as success.
 */
export interface AuctionPaymentStatus {
  paymentStatus: AuctionPaymentStatusContract;
  /** The commerce order the capture settles — resolved on 'paid' replays and
   *  by this poll once the attempt has provisioned it. */
  orderId?: string;
  /** Server auction lifecycle verbatim ('awaiting_payment', 'settled'…). */
  auctionStatus?: AuctionStoredStatusContract;
  /** 'requires_reconciliation' when a capture exists but cannot settle — the
   *  auction is NOT paid even though money moved. */
  settlementState?: 'requires_reconciliation';
  settlementReason?: string;
}

/**
 * GET /auctions/:auctionId/payment-status — the authoritative winner-pay read
 * (winner/seller/admin only).
 *
 * Beyond a status read the route self-heals: a captured intent whose auction
 * settle never landed is settled inside it. That makes this the only correct
 * recovery poll for a won lot whose payment response was lost, or for a winner
 * returning to a lot that is still 'awaiting_payment'. Polling the payment
 * intent alone cannot repair an unsettled auction.
 */
export async function fetchAuctionPaymentStatus(
  auctionId: string
): Promise<AuctionPaymentStatus> {
  const payload = await fetchJson<AuctionPaymentResponseContract>(
    `/auctions/${encodeURIComponent(auctionId)}/payment-status`,
    undefined,
    // A payment poll must never be folded into a stale in-flight response.
    { skipDedup: true }
  );
  return {
    paymentStatus: payload.paymentStatus ?? 'pending',
    orderId: payload.orderId,
    auctionStatus: payload.auction?.status,
    settlementState: payload.settlementState,
    settlementReason: payload.settlementReason,
  };
}

/**
 * POST /auctions/:id/second-chance/accept — returns the shared
 * winner-binding echo {id, status:'awaiting_payment', paymentDeadlineAt}
 * (AuctionAwaitingPaymentEchoContract), not a market row.
 */
export async function acceptSecondChance(
  auctionId: string,
  idempotencyKey: string
): Promise<AuctionAwaitingPaymentAuctionContract> {
  const payload = await fetchJson<AuctionAwaitingPaymentEchoContract>(
    `/auctions/${encodeURIComponent(auctionId)}/second-chance/accept`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idempotencyKey }),
    }
  );
  return payload.auction;
}

/**
 * POST /auctions/:id/second-chance/decline — the echo reports where the
 * offer chain advanced (relisted vs next recipient + deadline); it is
 * NOT an auction object (the legacy declaration claimed one the route
 * never emitted — callers ignored the return).
 */
export async function declineSecondChance(
  auctionId: string
): Promise<AuctionSecondChanceDeclineContract> {
  const payload = await fetchJson<AuctionSecondChanceDeclineContract>(
    `/auctions/${encodeURIComponent(auctionId)}/second-chance/decline`,
    { method: 'POST' }
  );
  return payload;
}

/**
 * POST /auctions/:id/accept-highest-bid — the seller binds the standing
 * winner; returns the shared awaiting_payment echo.
 */
export async function acceptHighestBid(
  auctionId: string
): Promise<AuctionAwaitingPaymentAuctionContract> {
  const payload = await fetchJson<AuctionAwaitingPaymentEchoContract>(
    `/auctions/${encodeURIComponent(auctionId)}/accept-highest-bid`,
    { method: 'POST' }
  );
  return payload.auction;
}

// ── End early — POST /auctions/:auctionId/end-early ──────────────────
// eBay grammar: a seller may end a live auction before ends_at. With no
// bids the honest action is cancel (void); with bids the lot SELLS to the
// standing high bidder and enters the normal payment flow. Refusals:
// 403 not the seller, 409 AUCTION_NOT_LIVE / NO_BIDS (use cancel) /
// RESERVE_NOT_MET (eBay blocks early end below reserve too).

/**
 * POST /auctions/:id/end-early echo — the shared awaiting_payment
 * winner-binding echo plus the hammer price (end-early is the only
 * route that adds winnerBidderId/winningBidGbp).
 */
export type EndAuctionEarlyResponse = AuctionAwaitingPaymentEchoContract;

export async function endAuctionEarly(
  auctionId: string
): Promise<EndAuctionEarlyResponse['auction']> {
  const payload = await fetchJson<EndAuctionEarlyResponse>(
    `/auctions/${encodeURIComponent(auctionId)}/end-early`,
    { method: 'POST' }
  );
  return payload.auction;
}

/** One page of a lot's bid ledger, and what that page says about the rows behind it.
 *
 *  `items` is a page, not the ledger. A lot whose history is longer than the page continues through
 *  `nextCursor`; the route states `hasMore` because it read one row further than it returned. */
export interface AuctionBidPage {
  items: AuctionBidActivityContract[];
  nextCursor: string | null;
  hasMore: boolean;
}

export async function listAuctionBids(
  auctionId: string,
  options: ListAuctionBidsOptions = {}
): Promise<AuctionBidPage> {
  const query = toQuery({
    limit: options.limit,
    cursor: options.cursor ?? undefined,
  });

  const payload = await fetchJson<ListAuctionBidsResponse>(
    `/auctions/${encodeURIComponent(auctionId)}/bids${query}`
  );

  return {
    items: payload.items,
    nextCursor: typeof payload.nextCursor === 'string' ? payload.nextCursor : null,
    hasMore: payload.hasMore === true,
  };
}

// ── Bid retraction — POST /auctions/:auctionId/bids/:bidId/retract ────
// eBay grammar: the bidder names a reason; the route withdraws ALL of
// their bids on that auction (ceiling + auto rows, not just the named
// row) and recomputes the standing price. Errors: 403 not yours, 404,
// 409 {code:'AUCTION_NOT_LIVE'}, 400 {code:'RETRACTION_WINDOW_CLOSED'|
// 'REASON_REQUIRED'}.

/** Bidder-declared retraction reason — the wire enum verbatim
 *  (BID_RETRACTION_REASONS). The seller bid-cancel route never accepts a
 *  client reason (stored value is always 'seller_cancelled'). */
export type BidRetractionReason = AuctionBidRetractionReasonContract;

/** The post-retraction auction echo — the price/count after the
 *  bidder's rows came out, so callers can patch before the refetch.
 *  Canonical contract: minimumNextBidGbp is always emitted. */
export type RetractAuctionBidEcho = AuctionRetractBidEchoContract;

export interface RetractAuctionBidResult {
  ok: true;
  /** Null only on backends predating the echo — the contract always
   *  emits the post-retraction state. */
  auction: RetractAuctionBidEcho | null;
}

/** Typed failure for the retract route — `code` carries the wire's
 *  declared reason: 'RETRACTION_WINDOW_CLOSED' (inside the final 12h
 *  with a bid over an hour old), 'AUCTION_NOT_LIVE', 'REASON_REQUIRED',
 *  'BID_NOT_OWNED', 'BID_ALREADY_RETRACTED'. */
export class RetractBidError extends Error {
  constructor(
    message: string,
    public code: string | null,
    public status?: number,
  ) {
    super(message);
    this.name = 'RetractBidError';
  }
}

/** Bidder-only retraction. Naturally idempotent server-side — retracting
 *  an already-retracted bidder is a no-op — so it rides a plain POST;
 *  a lost response is safe to retry verbatim. */
export async function retractAuctionBid(
  auctionId: string,
  bidId: number | string,
  reason: BidRetractionReason,
): Promise<RetractAuctionBidResult> {
  try {
    const payload = await fetchJson<AuctionRetractBidResponseContract>(
      `/auctions/${encodeURIComponent(auctionId)}/bids/${encodeURIComponent(bidId)}/retract`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      }
    );
    // The contract always emits the echo; `?? null` stays as tolerance
    // for backends predating it.
    return { ok: true, auction: payload.auction ?? null };
  } catch (err) {
    const parsed = parseApiError(err, 'Your bid could not be retracted');
    throw new RetractBidError(parsed.message, parsed.code, parsed.status);
  }
}

/** Seller bid-removal result — the same post-withdrawal echo the bidder's
 *  retract returns (shared route core, backend index.ts runAuctionBidRetraction). */
export interface CancelAuctionBidResult {
  ok: true;
  /** Null only on backends predating the echo — the contract always
   *  emits the post-removal state. */
  auction: RetractAuctionBidEcho | null;
}

/**
 * Seller bid removal — POST /auctions/:auctionId/bids/:bidId/cancel.
 *
 * eBay grounding (REA, eBay 6.280.0.4, JADX sha 6e5eacf5): the reference
 * app models retraction as a RECORD inside its bid-history feature
 * (`com.ebay.mobile.viewitem.bidhistory` — RetractCard{user, bidTime,
 * retractAmount, retractReason, retractTime}, all server strings), and
 * carries no seller-side cancel class at all; the seller's removal here is
 * the platform extension the shared route core already serves, stored as
 * retracted_reason='seller_cancelled' — never client-supplied. The client's
 * only free-text is the optional note, which the route surfaces in the
 * bidder's notification and the compliance audit and nowhere else.
 *
 * Withdrawal is participation-scoped like the bidder's retract: every live
 * row the bidder owns on the auction comes out, and the standing price
 * re-resolves second-price over the survivors (resolvePostRetractionResolution).
 * Retry after an ambiguous failure is safe: the route's retracted_at gate
 * refuses a second withdrawal of the same participation with
 * BID_ALREADY_RETRACTED, so a lost response can never double-apply.
 *
 * Errors (via the shared RetractBidError): 401 unauthenticated, 403
 * {code:'SELLER_RESTRICTED'} (the seller gate runs before the bid lookup —
 * a non-seller cannot probe bid ids), 404, 409 {code:'AUCTION_NOT_LIVE'} /
 * {code:'BID_ALREADY_RETRACTED'}.
 */
export async function cancelAuctionBid(
  auctionId: string,
  bidId: number | string,
  note?: string,
): Promise<CancelAuctionBidResult> {
  const trimmedNote = note?.trim();
  try {
    const payload = await fetchJson<AuctionRetractBidResponseContract>(
      `/auctions/${encodeURIComponent(auctionId)}/bids/${encodeURIComponent(bidId)}/cancel`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The wire key is `reason`, but on this route it is the optional
        // seller NOTE (route schema: string 1–500, optional) — the stored
        // retracted_reason is pinned server-side to 'seller_cancelled'.
        body: JSON.stringify(trimmedNote ? { reason: trimmedNote } : {}),
      }
    );
    return { ok: true, auction: payload.auction ?? null };
  } catch (err) {
    const parsed = parseApiError(err, 'The bid could not be removed');
    throw new RetractBidError(parsed.message, parsed.code, parsed.status);
  }
}

// ── Dev mock fallback for Co-Own assets ──
// Used only when ENABLE_RUNTIME_MOCKS is true and the backend is unreachable.
// Follows the same pattern as getAuctionHome() dev mock fallback.
const MOCK_COOWN_ISSUER_1 = 'mock-issuer-1';
const MOCK_COOWN_ISSUER_2 = 'mock-issuer-2';

function mockCoOwnAsset(
  id: string,
  title: string,
  opts: {
    issuerId?: string;
    totalUnits?: number;
    availableUnits?: number;
    unitPriceGbp?: number;
    unitPriceStable?: number;
    settlementMode?: CoOwnSettlementMode;
    issuerJurisdiction?: string | null;
    marketMovePct24h?: number | null;
    holders?: number;
    volume24hGbp?: number | null;
    isOpen?: boolean;
    imageUrl?: string | null;
    createdAtMinAgo?: number;
  } = {}
): MarketCoOwnAsset {
  const total = opts.totalUnits ?? 100;
  const available = opts.availableUnits ?? Math.floor(total * 0.4);
  return {
    id,
    listingId: `listing-${id}`,
    issuerId: opts.issuerId ?? MOCK_COOWN_ISSUER_1,
    title,
    imageUrl: opts.imageUrl ?? null,
    totalUnits: total,
    availableUnits: available,
    unitPriceGbp: opts.unitPriceGbp ?? 25,
    unitPriceStable: opts.unitPriceStable ?? 30,
    settlementMode: opts.settlementMode ?? 'ONEZE',
    tradingFeeRate: 0.01,
    issuerJurisdiction: opts.issuerJurisdiction ?? 'United Kingdom',
    marketMovePct24h: opts.marketMovePct24h ?? null,
    holders: opts.holders ?? total - available,
    volume24hGbp: opts.volume24hGbp ?? null,
    isOpen: opts.isOpen ?? true,
    createdAt: new Date(Date.now() - (opts.createdAtMinAgo ?? 180) * 60_000).toISOString(),
    updatedAt: new Date(Date.now() - (opts.createdAtMinAgo ?? 60) * 60_000).toISOString(),
    // P2-6 fix: populate trust fields in mock data so the trust UI
    // renders in dev/mock mode. Without these, the trust chips, panel,
    // and dossier are invisible during development — masking the gaps.
    issuerVerification: {
      tier: 'id',
      tierSetAt: new Date(Date.now() - 30 * 24 * 60 * 60_000).toISOString(),
      kycVerified: true,
      sellerStandardsMet: true,
    },
    legalVehicleType: 'spv',
    legalVehicleName: `${title.slice(0, 12)} Holding Co`,
    legalVehicleJurisdiction: 'United Kingdom',
    custodianName: 'ThryftVault Custody',
    custodianLocation: 'London, UK',
    custodyInsured: true,
    custodyInsurer: 'Lloyd\'s of London',
    custodyPolicyRef: 'POL-2026-001',
    custodyCoverageGbp: 50000,
    authenticityStatus: 'verified',
    authenticityMethod: 'Third-party appraisal',
    authenticityVerifiedAt: new Date(Date.now() - 60 * 24 * 60 * 60_000).toISOString(),
    provenance: 'Acquired from authorised dealer, 2024',
    conditionGrade: 'A',
    appraisalValueGbp: (opts.unitPriceGbp ?? 25) * (opts.totalUnits ?? 100),
    appraisalValuedAt: new Date(Date.now() - 60 * 24 * 60 * 60_000).toISOString(),
    appraisalValuer: 'Independent Valuer Ltd',
    appraisalStaleDays: 60,
    buyerProtection: true,
    buyerProtectionTermsUrl: 'https://example.com/buyer-protection',
    listingTier: 'listed',
    escrowPartner: 'ThryftEscrow',
    escrowTermsUrl: 'https://example.com/escrow-terms',
    settlementEtaHours: 24,
    safeguarded: true,
    safeguardingPartner: 'ThryftVault',
    safeguardingEvidenceUrl: 'https://example.com/safeguarding',
    safeguardingTermsUrl: 'https://example.com/safeguarding-terms',
    staleMarkDays: 3,
    marketAuditEvents: [
      {
        id: 1,
        eventType: 'trade_settled',
        payload: { side: 'buy', units: 5, unitPriceGbp: opts.unitPriceGbp ?? 25 },
        createdAt: new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString(),
      },
    ],
    trustAuditEvents: [
      {
        eventType: 'appraisal_refreshed',
        createdAt: new Date(Date.now() - 60 * 24 * 60 * 60_000).toISOString(),
        changedByLabel: 'Issuer',
      },
    ],
    rights: {
      id: `rights-${id}`,
      version: 1,
      rightsType: 'fractional_ownership',
      jurisdiction: 'United Kingdom',
      governingLaw: 'England and Wales',
      summaryTerms: 'Fractional ownership with pro-rata economic rights',
      transferable: true,
      minHoldingUnits: 1,
      publishedAt: new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString(),
      tbcEtaDate: null,
      tbcReason: null,
      economicRights: 'Pro-rata share of net proceeds on sale',
      votingRights: 'One vote per unit on major decisions',
      exitRights: 'Sell on secondary market; no redemption right',
      feeRights: '1% transaction fee on buys and sells',
    },
    riskDisclosures: {
      marketRisk: 'Asset values fluctuate; you could receive less than paid',
      liquidityRisk: 'Selling depends on buyer demand',
      custodyRisk: 'Asset held by regulated custodian',
      regulatoryRisk: 'Subject to UK consumer protection law',
      counterpartyRisk: 'Issuer default risk is not insured',
      otherRisks: null,
      publishedAt: new Date(Date.now() - 90 * 24 * 60 * 60_000).toISOString(),
    },
    marketSnapshot: {
      version: 1,
      asOf: new Date().toISOString(),
      sourceAsOf: new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString(),
      connectionStatus: 'live',
      lastExecutionPriceGbp: opts.unitPriceGbp ?? 25,
      lastExecutionAt: new Date(Date.now() - 3 * 24 * 60 * 60_000).toISOString(),
      volume24hGbp: opts.volume24hGbp ?? null,
      marketMovePct24h: opts.marketMovePct24h ?? null,
      bestBidGbp: (opts.unitPriceGbp ?? 25) * 0.98,
      bestAskGbp: (opts.unitPriceGbp ?? 25) * 1.02,
    },
    candles: [],
  };
}

function getMockCoOwnAssets(): MarketCoOwnAsset[] {
  return [
    mockCoOwnAsset('mock-coown-1', 'Hermès Birkin 30 Togo Etoupe', {
      issuerId: MOCK_COOWN_ISSUER_1,
      totalUnits: 100,
      availableUnits: 35,
      unitPriceGbp: 85,
      unitPriceStable: 102,
      settlementMode: 'ONEZE',
      holders: 65,
      volume24hGbp: 1200,
      imageUrl: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=800',
      createdAtMinAgo: 320,
    }),
    mockCoOwnAsset('mock-coown-2', 'Rolex Submariner Date 126610LN', {
      issuerId: MOCK_COOWN_ISSUER_2,
      totalUnits: 50,
      availableUnits: 12,
      unitPriceGbp: 180,
      unitPriceStable: 216,
      settlementMode: 'ONEZE',
      holders: 38,
      volume24hGbp: 2400,
      imageUrl: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?w=800',
      createdAtMinAgo: 240,
    }),
    mockCoOwnAsset('mock-coown-3', 'Louis Vuitton Multi Pochette Accessoires', {
      issuerId: MOCK_COOWN_ISSUER_1,
      totalUnits: 200,
      availableUnits: 200,
      unitPriceGbp: 22,
      unitPriceStable: 26,
      settlementMode: 'ONEZE',
      holders: 0,
      volume24hGbp: 0,
      imageUrl: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=800',
      createdAtMinAgo: 30,
    }),
    mockCoOwnAsset('mock-coown-4', 'Patek Philippe Nautilus 5711/1A', {
      issuerId: MOCK_COOWN_ISSUER_2,
      totalUnits: 30,
      availableUnits: 5,
      unitPriceGbp: 650,
      unitPriceStable: 780,
      settlementMode: 'ONEZE',
      holders: 25,
      volume24hGbp: 5200,
      imageUrl: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?w=800',
      createdAtMinAgo: 480,
    }),
    mockCoOwnAsset('mock-coown-5', 'Chanel Classic Flap Medium Black', {
      issuerId: MOCK_COOWN_ISSUER_1,
      totalUnits: 80,
      availableUnits: 28,
      unitPriceGbp: 95,
      unitPriceStable: 114,
      settlementMode: 'ONEZE',
      holders: 52,
      volume24hGbp: 1800,
      imageUrl: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=800',
      createdAtMinAgo: 200,
    }),
    mockCoOwnAsset('mock-coown-6', 'Audemars Piguet Royal Oak 15500ST', {
      issuerId: MOCK_COOWN_ISSUER_2,
      totalUnits: 40,
      availableUnits: 40,
      unitPriceGbp: 420,
      unitPriceStable: 504,
      settlementMode: 'ONEZE',
      holders: 0,
      volume24hGbp: 0,
      imageUrl: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?w=800',
      createdAtMinAgo: 15,
    }),
    mockCoOwnAsset('mock-coown-7', 'Gucci Dionysus Small GG Supreme', {
      issuerId: MOCK_COOWN_ISSUER_1,
      totalUnits: 120,
      availableUnits: 48,
      unitPriceGbp: 18,
      unitPriceStable: 22,
      settlementMode: 'ONEZE',
      holders: 72,
      volume24hGbp: 600,
      imageUrl: 'https://images.unsplash.com/photo-1584917865442-de89df76afd3?w=800',
      createdAtMinAgo: 120,
    }),
    mockCoOwnAsset('mock-coown-8', 'Cartier Santos Large Steel', {
      issuerId: MOCK_COOWN_ISSUER_2,
      totalUnits: 60,
      availableUnits: 18,
      unitPriceGbp: 140,
      unitPriceStable: 168,
      settlementMode: 'ONEZE',
      holders: 42,
      volume24hGbp: 900,
      imageUrl: 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?w=800',
      createdAtMinAgo: 360,
    }),
  ];
}

function getMockCoOwnHoldings(userId: string): MarketCoOwnHolding[] {
  return [
    {
      userId,
      assetId: 'mock-coown-1',
      unitsOwned: 5,
      avgEntryPriceGbp: 82,
      realizedPnlGbp: 0,
      updatedAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    },
    {
      userId,
      assetId: 'mock-coown-2',
      unitsOwned: 2,
      avgEntryPriceGbp: 175,
      realizedPnlGbp: 10,
      updatedAt: new Date(Date.now() - 120 * 60_000).toISOString(),
    },
    {
      userId,
      assetId: 'mock-coown-5',
      unitsOwned: 3,
      avgEntryPriceGbp: 92,
      realizedPnlGbp: 0,
      updatedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    },
  ];
}

export interface ListCoOwnAssetsPage {
  items: MarketCoOwnAsset[];
  windowMetrics?: CoOwnWindowMetricsPage;
  /** Opaque cursor for the next page; null when the catalogue is
   * exhausted. Older backends that omit nextCursor resolve to null, so
   * paged callers simply stop after the first page. */
  nextCursor: string | null;
}

export async function listCoOwnAssetsPage(
  options: ListCoOwnAssetsOptions = {}
): Promise<ListCoOwnAssetsPage> {
  const query = toQuery({
    segment: options.segment,
    sort: options.sort,
    openOnly: options.openOnly,
    issuerId: options.issuerId,
    limit: options.limit,
    search: options.search,
    cursor: options.cursor,
    priceInterval: options.priceInterval,
  });
  let rawPayload: unknown;
  try {
    rawPayload = await fetchJson<unknown>(`/co-own/assets${query}`);
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /co-own/assets failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      // Dev mocks fit on a single page — report no continuation.
      const items=getMockCoOwnAssets();
      return {
        items,nextCursor:null,
        ...(options.priceInterval?{windowMetrics:{interval:options.priceInterval,items:items.map((asset)=>({assetId:asset.id,candles:[]}))}}:{}),
      };
    }
    warnIfMockSuppressed('listCoOwnAssets', err);
    throw err;
  }
  const payload = parseCoOwnAssetPageResponse<MarketCoOwnAsset>(rawPayload);
  const windowMetrics=options.priceInterval
    ? assertCoOwnWindowCoverage(payload.windowMetrics,(payload.items??[]).map((item)=>item.id),options.priceInterval)
    : payload.windowMetrics===undefined?undefined:parseCoOwnWindowMetricsPage(payload.windowMetrics);
  return { items: payload.items, nextCursor: payload.nextCursor ?? null, ...(windowMetrics?{windowMetrics}:{}) };
}

export async function listCoOwnAssets(
  options: ListCoOwnAssetsOptions = {}
): Promise<MarketCoOwnAsset[]> {
  const page = await listCoOwnAssetsPage(options);
  return page.items;
}

export type CoOwnPolicy = CoOwnPolicyContract;

export async function fetchCoOwnPolicy(): Promise<CoOwnPolicy> {
  return parseCoOwnPolicyResponse(await fetchJson<unknown>('/co-own/policy'));
}

export interface CoOwnRecurringOrder {
  id: string; assetId: string; side: 'buy'; unitsPerExecution: number;
  frequency: 'weekly' | 'biweekly' | 'monthly'; nextExecutionAt: string;
  maxPriceGbpMinor: number | null; active: boolean; executionsCount: number; createdAt: string;
  lastExecutionStatus?: 'executed' | 'failed' | null; lastExecutionAt?: string | null;
  lastExecutionError?: string | null; lastOrderId?: string | null;
}

export async function listCoOwnRecurringOrders(): Promise<CoOwnRecurringOrder[]> {
  const response = await fetchJson<{ ok?: boolean; orders?: CoOwnRecurringOrder[] }>('/co-own/recurring-orders');
  if (!response.ok || !Array.isArray(response.orders)) throw new Error('Recurring order response is invalid');
  return response.orders;
}

export async function createCoOwnRecurringOrder(input: {
  assetId: string; unitsPerExecution: number; frequency: CoOwnRecurringOrder['frequency']; maxPriceGbpMinor?: number;
}): Promise<CoOwnRecurringOrder> {
  const response = await fetchJson<{ ok?: boolean; order?: CoOwnRecurringOrder }>('/co-own/recurring-orders', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  if (!response.ok || !response.order?.id) throw new Error('Recurring order was not created');
  return response.order;
}

export async function cancelCoOwnRecurringOrder(id: string): Promise<void> {
  const response = await fetchJson<{ ok?: boolean }>(`/co-own/recurring-orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!response.ok) throw new Error('Recurring order was not cancelled');
}

// ── Co-own asset summary for listing detail ──
// Lightweight response from GET /co-own/assets/by-listing/:listingId —
// enough to render a "Buy Shares" section on the listing detail screen
// without loading the full asset detail.
export interface CoOwnAssetSummary {
  id: string;
  listingId: string;
  issuerId: string;
  title: string;
  imageUrl: string | null;
  totalUnits: number;
  availableUnits: number;
  unitPriceGbp: number;
  isOpen: boolean;
  createdAt: string;
  issuer: {
    username: string;
    displayName: string | null;
    avatar: string | null;
  } | null;
}

export async function fetchCoOwnAssetByListingId(
  listingId: string
): Promise<CoOwnAssetSummary | null> {
  try {
    const payload = await fetchJson<{
      ok: true;
      asset: CoOwnAssetSummary;
    }>(`/co-own/assets/by-listing/${encodeURIComponent(listingId)}`);
    return payload.asset;
  } catch {
    // 404 means no co-own asset exists for this listing — return null
    return null;
  }
}

export async function fetchCoOwnAssetById(assetId: string): Promise<MarketCoOwnAsset> {
  let rawPayload: unknown;
  try {
    rawPayload = await fetchJson<unknown>(
      `/co-own/assets/${encodeURIComponent(assetId)}`
    );
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /co-own/assets/:id failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      const mockAssets = getMockCoOwnAssets();
      const found = mockAssets.find((a) => a.id === assetId);
      if (found) return found;
    }
    warnIfMockSuppressed('getCoOwnAsset', err);
    throw err;
  }
  return parseCoOwnAssetDetailResponse<MarketCoOwnAsset>(rawPayload).item;
}

// ── Co-Own asset issue reporting ──────────────────────────────────────
export async function createCoOwnAssetIssue(input: {
  assetId: string;
  category: 'dispute' | 'technical' | 'fraud' | 'other';
  description: string;
}): Promise<{ id: string; status: 'open'; createdAt: string }> {
  const payload = await fetchJson<{
    ok: true;
    issue: { id: string; status: 'open'; createdAt: string };
  }>(`/co-own/assets/${encodeURIComponent(input.assetId)}/issues`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      category: input.category,
      description: input.description.trim(),
    }),
  });
  return payload.issue;
}

export interface CoOwnOrderBookEntry {
  side: 'buy' | 'sell';
  unitPriceGbp: number;
  /** P0.8: Exact decimal string from the backend — no IEEE 754 drift. */
  unitPriceGbpStr?: string;
  units: number;
  orderCount: number;
}

interface GetCoOwnOrderBookResponse {
  ok: true;
  bids: CoOwnOrderBookEntry[];
  asks: CoOwnOrderBookEntry[];
  snapshotSequence?: number;
  /** P0.8: Exact decimal string — sequences can exceed 2^53. */
  snapshotSequenceStr?: string;
  eventSequence?: number;
  serverTimestamp?: string;
  lastExecutionTimestamp?: string | null;
  stalenessThresholdSeconds?: number;
  reconciliationState?: 'reconciled' | 'reconciling' | 'break';
}

export interface CoOwnOrderBookSnapshot {
  bids: CoOwnOrderBookEntry[];
  asks: CoOwnOrderBookEntry[];
  snapshotSequence: number;
  /** P0.8: Exact decimal string — sequences can exceed 2^53. */
  snapshotSequenceStr?: string;
  eventSequence: number;
  serverTimestamp: string;
  lastExecutionTimestamp: string | null;
  stalenessThresholdSeconds: number;
  reconciliationState: 'reconciled' | 'reconciling' | 'break';
  source: 'live' | 'development-fallback';
}

export interface MarketCoOwnExecution {
  id: number;
  assetId: string;
  units: number;
  unitPriceGbp: number;
  /** P0.8: Exact decimal string — no IEEE 754 drift. */
  unitPriceGbpStr?: string;
  notionalGbp: number;
  /** P0.8: Exact decimal string — no IEEE 754 drift. */
  notionalGbpStr?: string;
  executedAt: string;
  /** WS3: settlement status of the trade. */
  settlementStatus?: 'settled' | 'pending' | 'failed' | 'reversed';
  /** WS3: why the settlement failed, when status is 'failed'/'reversed'. */
  failureReason?: string | null;
  /** WS3: what happens next for a failed/reversed settlement. */
  recoveryAction?: string | null;
}

interface ListCoOwnExecutionsResponse {
  ok: true;
  serverTimestamp: string;
  items: MarketCoOwnExecution[];
}

export async function fetchCoOwnOrderBook(
  assetId: string,
  options: { limit?: number } = {}
): Promise<CoOwnOrderBookSnapshot> {
  const query = toQuery({ limit: options.limit });
  try {
    const payload = await fetchJson<GetCoOwnOrderBookResponse>(
      `/co-own/assets/${encodeURIComponent(assetId)}/orderbook${query}`
    );
    return {
      bids: payload.bids,
      asks: payload.asks,
      snapshotSequence: payload.snapshotSequence ?? 0,
      eventSequence: payload.eventSequence ?? payload.snapshotSequence ?? 0,
      serverTimestamp: payload.serverTimestamp ?? '',
      lastExecutionTimestamp: payload.lastExecutionTimestamp ?? null,
      stalenessThresholdSeconds: payload.stalenessThresholdSeconds ?? 30,
      reconciliationState: payload.reconciliationState ?? 'reconciling',
      source: 'live',
    };
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /co-own/orderbook failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      const mockAsset = getMockCoOwnAssets().find((a) => a.id === assetId);
      const basePrice = mockAsset?.unitPriceGbp ?? 50;
      const now = new Date().toISOString();
      return {
        bids: [
          { side: 'buy', unitPriceGbp: basePrice - 1, units: 8, orderCount: 3 },
          { side: 'buy', unitPriceGbp: basePrice - 2, units: 15, orderCount: 5 },
          { side: 'buy', unitPriceGbp: basePrice - 3, units: 22, orderCount: 7 },
        ],
        asks: [
          { side: 'sell', unitPriceGbp: basePrice + 1, units: 5, orderCount: 2 },
          { side: 'sell', unitPriceGbp: basePrice + 2, units: 12, orderCount: 4 },
          { side: 'sell', unitPriceGbp: basePrice + 3, units: 18, orderCount: 6 },
        ],
        snapshotSequence: 0,
        eventSequence: 0,
        serverTimestamp: now,
        lastExecutionTimestamp: null,
        stalenessThresholdSeconds: 30,
        reconciliationState: 'reconciling',
        source: 'development-fallback',
      };
    }
    warnIfMockSuppressed('getCoOwnOrderBook', err);
    throw err;
  }
}

// ── Cumulative depth chart (broker-grade depth visualization) ──
// Returns cumulative bid/ask depth for the depth-chart component.
// Mirrors the backend GET /co-own/assets/:assetId/depth contract.

export interface CoOwnDepthLevel {
  price: number;
  cumulativeUnits: number;
  orderCount: number;
}

export interface CoOwnDepthSnapshot {
  ok: true;
  assetId: string;
  bids: CoOwnDepthLevel[];   // sorted descending by price (best bid first)
  asks: CoOwnDepthLevel[];   // sorted ascending by price (best ask first)
  spreadGbp: number | null;
  midPriceGbp: number | null;
  lastPriceGbp: number | null;
  timestamp: string;
}

// `fetchCoOwnDepth` was removed: the depth snapshot is a re-projection of the
// order book the trade screen already loads (`/co-own/assets/:id/orderbook`),
// so a second read could disagree with the ladder the buyer is looking at. The
// backend route stays for external callers; no client function references it.

// ── Time & Sales tape (recent settled trades) ──
// Mirrors the backend GET /co-own/assets/:assetId/trades contract.

export interface CoOwnTradeTapeEntry {
  id: number;
  priceGbp: number;
  units: number;
  side: 'buy' | 'sell';   // taker side
  timestamp: string;      // ISO
}

export interface CoOwnTradeTapeResponse {
  ok: true;
  assetId: string;
  trades: CoOwnTradeTapeEntry[];
  nextCursor: string | null;
}

export async function fetchCoOwnTradeTape(
  assetId: string,
  options: { limit?: number; cursor?: string } = {}
): Promise<CoOwnTradeTapeResponse> {
  const query = toQuery({ limit: options.limit, cursor: options.cursor });
  return fetchJson<CoOwnTradeTapeResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/trades${query}`
  );
}

export async function placeCoOwnOrder(
  assetId: string,
  input: PlaceCoOwnOrderInput
): Promise<PlaceCoOwnOrderResponse> {
  return fetchJson<PlaceCoOwnOrderResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

// ── P0.7: Unknown-result lookup ──
// After a network error during order submission, the client can look up
// the result by idempotency key to determine whether the order was placed.
//
// The order POST inserts its pending command row and the order inside ONE
// transaction — the command ahead of the asset FOR UPDATE lock a concurrent
// placement can hold past the client's timeout — so a still-committing
// order is invisible to this lookup AND can still land. Absence is never
// proof (the payout lookup's repaired grammar): this adapter acknowledges
// only a visible order and maps every failure — 404 included — to
// 'processing'. The caller must keep its idempotency key; clearing it on
// absence would let a retry commit a second order beside the first.
// 'safe_to_retry' remains in the union for shared-type compatibility only —
// no failure mode of this adapter emits it.

export type CoOwnOrderLookupResult =
  | { status: 'acknowledged'; order: MarketCoOwnOrder; asset?: unknown }
  | { status: 'processing' }
  | { status: 'safe_to_retry' };

export async function lookupCoOwnOrderByIdempotencyKey(
  assetId: string,
  idempotencyKey: string
): Promise<CoOwnOrderLookupResult> {
  try {
    const response = await fetchWithAuth(
      `/co-own/assets/${encodeURIComponent(assetId)}/orders/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
      { method: 'GET' }
    );

    if (response.status === 200) {
      const body = await response.json() as { ok: true; status?: string; order?: MarketCoOwnOrder; asset?: unknown };
      // Acknowledge only a VISIBLE order. The repaired backend answers
      // 200 {status:'processing'} for an invisible one; a 200 without an
      // order proves nothing.
      if (body.order) {
        return { status: 'acknowledged', order: body.order, asset: body.asset };
      }
      return { status: 'processing' };
    }

    // 202 (accepted command) and everything else — 404 included — keep the
    // caller polling with its key. A 404 can race the order transaction's
    // uncommitted command row (inserted behind the asset FOR UPDATE lock);
    // a 5xx says nothing about the order at all. Never 'safe_to_retry'.
    return { status: 'processing' };
  } catch {
    // A dropped lookup connection is not an answer about the order.
    return { status: 'processing' };
  }
}

// ── Order preview (authoritative server-side) ──
// Replaces the client-side generateSimulatedBook() with a server-side
// preview that walks the real order book. Non-binding — the actual order
// may differ if the book changes between preview and placement.

export interface CoOwnOrderPreviewInput {
  userId: string;
  side: CoOwnOrderSide;
  units: number;
  orderType?: 'market' | 'limit' | 'protected_market';
  limitPriceGbp?: number;
  maxPriceGbp?: number;  // for protected_market buy orders
  minPriceGbp?: number;  // for protected_market sell orders
}

export interface CoOwnOrderPreviewResponse {
  ok: true;
  preview: {
    assetId: string;
    side: CoOwnOrderSide;
    units: number;
    orderType: 'market' | 'limit' | 'protected_market';
    limitPriceGbp: number | null;
    protectionPriceGbp: number | null;
    /** P0.8: Exact decimal string. */
    protectionPriceGbpStr?: string | null;
    referencePriceGbp: number;
    /** P0.8: Exact decimal string. */
    referencePriceGbpStr?: string;
    orderPriceGbp: number;
    /** P0.8: Exact decimal string. */
    orderPriceGbpStr?: string;
    estimatedFill: {
      filledUnits: number;
      remainingUnits: number;
      avgFillPrice: number;
      /** P0.8: Exact decimal string. */
      avgFillPriceGbpStr?: string;
      worstPrice: number;
      /** P0.8: Exact decimal string. */
      worstPriceGbpStr?: string;
      grossNotional: number;
      /** P0.8: Exact decimal string. */
      grossNotionalGbpStr?: string;
      slippageBeyondDepth: boolean;
    };
    fee: number;
    /** P0.8: Exact decimal string. */
    feeGbpStr?: string;
    total: number;
    /** P0.8: Exact decimal string. */
    totalGbpStr?: string;
    feeRate: number;
    availableUnits: number;
    totalUnits: number;
    eligibility: {
      allowed: boolean;
      code: string | null;
      message: string;
    };
    binding: boolean;
    validUntil: string;
  };
}

export async function previewCoOwnOrder(
  assetId: string,
  input: CoOwnOrderPreviewInput
): Promise<CoOwnOrderPreviewResponse> {
  return fetchJson<CoOwnOrderPreviewResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/preview`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

// ── Order reservation ──
// Reserves funds (for buys) or units (for sells) for a pending order.
// The reservation holds the funds so a concurrent order cannot overspend.
// Reservations expire after 60s.

export interface CoOwnOrderReservationInput {
  userId: string;
  side: CoOwnOrderSide;
  units: number;
  orderType?: 'market' | 'limit' | 'protected_market';
  limitPriceGbp?: number;
  maxPriceGbp?: number;  // for protected_market buy orders
  minPriceGbp?: number;  // for protected_market sell orders
  idempotencyKey?: string;
}

export interface CoOwnOrderReservationResponse {
  ok: true;
  reservation: {
    id: string;
    assetId: string;
    userId: string;
    side: CoOwnOrderSide;
    reserved1zeUnits: number;
    /** P0.8: Exact decimal string. */
    reserved1zeUnitsStr?: string;
    reservedUnits: number;
    referencePriceGbp: number;
    /** P0.8: Exact decimal string. */
    referencePriceGbpStr?: string;
    estimatedTotalGbp: number;
    /** P0.8: Exact decimal string. */
    estimatedTotalGbpStr?: string;
    estimatedFeeGbp: number;
    /** P0.8: Exact decimal string. */
    estimatedFeeGbpStr?: string;
    expiresAt: string;
    status: 'active' | 'placed' | 'cancelled' | 'expired';
  };
}

export async function reserveCoOwnOrder(
  assetId: string,
  input: CoOwnOrderReservationInput
): Promise<CoOwnOrderReservationResponse> {
  return fetchJson<CoOwnOrderReservationResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/reserve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

export async function cancelCoOwnOrderReservation(
  assetId: string,
  reservationId: string
): Promise<{ ok: true; reservationId: string }> {
  return fetchJson<{ ok: true; reservationId: string }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/reserve/${encodeURIComponent(reservationId)}`,
    { method: 'DELETE' }
  );
}

export async function cancelCoOwnOrder(
  assetId: string,
  orderId: number,
  userId: string
): Promise<CoOwnCancelResponse> {
  const response = await fetchJson<unknown>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/${orderId}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId }),
    },
    { immediateWrite: true },
  );
  try {
    return parseCoOwnCancelResponse(response, orderId);
  } catch {
    throw new ApiRequestError('Cancellation could not be confirmed.', undefined, { code: 'WRITE_RESULT_UNKNOWN' });
  }
}

// ── Settlement status ──
// Returns the settlement state of a user's trades. With atomic DvP, all
// trades are settled at execution time.

export type CoOwnSettlementStatus = 'pending' | 'settled' | 'failed' | 'reversed';

export interface CoOwnSettlement {
  id: string;
  assetId: string;
  buyerId: string;
  sellerId: string;
  units: number;
  unitPriceGbp: number;
  notionalGbp: number;
  feeGbp: number;
  settlementStatus: CoOwnSettlementStatus;
  settledAt: string | null;
  createdAt: string;
  role: 'buyer' | 'seller';
}

export interface CoOwnSettlementsResponse {
  ok: true;
  settlements: CoOwnSettlement[];
  nextCursor: string | null;
}

export async function fetchCoOwnSettlements(
  params: {
    userId: string;
    status?: CoOwnSettlementStatus;
    limit?: number;
    cursor?: string;
  }
): Promise<CoOwnSettlementsResponse> {
  const searchParams = new URLSearchParams();
  searchParams.set('userId', params.userId);
  if (params.status) searchParams.set('status', params.status);
  if (params.limit) searchParams.set('limit', String(params.limit));
  if (params.cursor) searchParams.set('cursor', params.cursor);
  return fetchJson<CoOwnSettlementsResponse>(
    `/co-own/settlements?${searchParams.toString()}`
  );
}

export interface CreateCoOwnAssetInput {
  id?: string;
  listingId: string;
  issuerId: string;
  title?: string;
  imageUrl?: string;
  totalUnits: number;
  unitPriceGbp: number;
  unitPriceStable?: number;
  settlementMode?: 'ONEZE';
  issuerJurisdiction?: string;
  // ── Trust profile (WS1) ──
  legalVehicleType: 'spv' | 'llc' | 'trust' | 'series_llc' | 'none';
  legalVehicleName?: string;
  legalVehicleJurisdiction?: string;
  custodianName?: string;
  custodianLocation?: string;
  custodyInsured?: boolean;
  custodyInsurer?: string;
  custodyPolicyRef?: string;
  custodyCoverageGbp?: number;
  authenticityStatus?: 'unverified' | 'pending' | 'verified';
  authenticityMethod?: string;
  provenance?: string;
  conditionGrade?: string;
  appraisalValueGbp?: number;
  appraisalValuedAt?: string;
  appraisalValuer?: string;
  buyerProtection?: boolean;
  buyerProtectionTermsUrl?: string;
}

export interface CreateCoOwnAssetResponse {
  ok: true;
  asset: { id: string; listingId: string; issuerId: string; title: string; listingTier?: string };
}

export async function createCoOwnAsset(
  input: CreateCoOwnAssetInput
): Promise<CreateCoOwnAssetResponse> {
  const payload = parseCoOwnIssuanceResponse(await fetchJson<unknown>(
    '/co-own/assets',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  ));
  return payload as CreateCoOwnAssetResponse;
}

/** WS1: Refresh the appraisal for a Co-Own asset (issuer-only). */
export async function refreshCoOwnAppraisal(
  assetId: string,
  input: { appraisalValueGbp: number; appraisalValuer: string; appraisalNotes?: string }
): Promise<{ ok: true; refreshedAt: string }> {
  return fetchJson<{ ok: true; refreshedAt: string }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/trust/refresh-appraisal`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

// `promoteCoOwnAsset` (POST /co-own/assets/:id/promote) was removed: no screen
// ever called it, so the "explicit preview -> listed" write existed only as an
// unused service. Issuers list by signing recourse inside the wizard, which the
// web does through the same route family; the backend endpoint stays for
// external callers and for a future un-pause-without-re-signing flow.

export async function createCoOwnBuyoutOffer(
  assetId: string,
  input: CreateCoOwnBuyoutOfferInput
): Promise<CreateCoOwnBuyoutOfferResponse> {
  return fetchJson<CreateCoOwnBuyoutOfferResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/buyout-offers`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

// U46: List buyout offers for an asset. Holders use this to discover and
// respond to active offers. The backend GET endpoint returns all offers
// (optionally filtered by status); the frontend filters to 'open' for the
// holder-review surface.
interface ListCoOwnBuyoutOffersResponse {
  ok: true;
  items: MarketCoOwnBuyoutOffer[];
}

export async function listCoOwnBuyoutOffers(
  assetId: string,
  options: { status?: string; limit?: number } = {}
): Promise<MarketCoOwnBuyoutOffer[]> {
  const query = toQuery({
    status: options.status,
    limit: options.limit,
  });
  const payload = await fetchJson<ListCoOwnBuyoutOffersResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/buyout-offers${query}`
  );
  return payload.items;
}

export async function lookupCoOwnBuyoutOfferByKey(
  assetId: string,
  idempotencyKey: string,
): Promise<MarketCoOwnBuyoutOffer | null> {
  const payload = await fetchJson<{ ok: true; offer: MarketCoOwnBuyoutOffer | null }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/buyout-offers/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
  );
  return payload.offer;
}

// U46: Accept a buyout offer (holder response). The holder commits a number
// of their units to the bidder at the offer price. The backend records the
// acceptance and updates the offer's accepted_units; the offer remains
// 'open' until filled (U47).
interface AcceptCoOwnBuyoutOfferResponse {
  ok: true;
  offerId: string;
  assetId: string;
  offer: {
    id: string;
    bidderUserId: string;
    offerPriceGbp: number;
    targetUnits: number;
    acceptedUnits: number;
    status: string;
    expiresAt: string;
  };
  accepted: {
    holderUserId: string;
    units: number;
  };
  aml?: {
    alertId: string;
    status: string;
  } | null;
}

export async function acceptCoOwnBuyoutOffer(
  offerId: string,
  input: { holderUserId: string; units: number; metadata?: Record<string, unknown> }
): Promise<AcceptCoOwnBuyoutOfferResponse> {
  return fetchJson<AcceptCoOwnBuyoutOfferResponse>(
    `/co-own/buyout-offers/${encodeURIComponent(offerId)}/accept`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
}

export async function listCoOwnAssetOrders(
  assetId: string,
  options: ListCoOwnAssetOrdersOptions = {}
): Promise<MarketCoOwnOrder[]> {
  const query = toQuery({
    limit: options.limit,
  });

  try {
    const payload = await fetchJson<ListCoOwnOrdersResponse>(
      `/co-own/assets/${encodeURIComponent(assetId)}/orders${query}`
    );
    return payload.items;
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /co-own/orders failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      const mockAsset = getMockCoOwnAssets().find((a) => a.id === assetId);
      const basePrice = mockAsset?.unitPriceGbp ?? 50;
      return [
        { id: 1, assetId, userId: 'mock-user-1', side: 'buy', units: 3, unitPriceGbp: basePrice, feeGbp: basePrice * 3 * 0.01, totalGbp: basePrice * 3 * 1.01, status: 'filled', createdAt: new Date(Date.now() - 120 * 60_000).toISOString() },
        { id: 2, assetId, userId: 'mock-user-2', side: 'sell', units: 2, unitPriceGbp: basePrice + 1, feeGbp: (basePrice + 1) * 2 * 0.01, totalGbp: (basePrice + 1) * 2 * 1.01, status: 'filled', createdAt: new Date(Date.now() - 90 * 60_000).toISOString() },
        { id: 3, assetId, userId: 'mock-user-3', side: 'buy', units: 5, unitPriceGbp: basePrice - 1, feeGbp: (basePrice - 1) * 5 * 0.01, totalGbp: (basePrice - 1) * 5 * 1.01, status: 'filled', createdAt: new Date(Date.now() - 60 * 60_000).toISOString() },
        { id: 4, assetId, userId: 'mock-user-4', side: 'buy', units: 1, unitPriceGbp: basePrice + 2, feeGbp: (basePrice + 2) * 0.01, totalGbp: (basePrice + 2) * 1.01, status: 'open', createdAt: new Date(Date.now() - 15 * 60_000).toISOString() },
      ] as MarketCoOwnOrder[];
    }
    warnIfMockSuppressed('fetchCoOwnOrders', err);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// fetchMyCoOwnAssetOrders — authenticated, owner-scoped open/partially-filled
// orders for the current user on a specific asset. This is the dedicated
// endpoint that replaces the 200-item account-history window filter.
// Returns only open and partially_filled orders, newest first.
// ---------------------------------------------------------------------------

export async function fetchMyCoOwnAssetOrders(
  assetId: string,
  options: { limit?: number } = {}
): Promise<MarketCoOwnOrder[]> {
  const query = toQuery({
    limit: options.limit,
  });

  const payload = await fetchJson<ListCoOwnOrdersResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/my-orders${query}`
  );
  return payload.items;
}

export interface MarketCoOwnHolding {
  userId: string;
  assetId: string;
  unitsOwned: number;
  avgEntryPriceGbp: number;
  realizedPnlGbp: number;
  /** Units committed to active or placed sell orders. */
  reservedUnits?: number;
  /** Highest currently executable bid, when the book has depth. */
  bestBidGbp?: number | null;
  /** Number of units covered by the current bid depth. */
  saleDepthUnits?: number;
  /** Bid-depth proceeds for this position size; null means no current bids. */
  estimatedSaleProceedsGbp?: number | null;
  saleProceedsAsOf?: string;
  updatedAt: string;
}

interface ListCoOwnHoldingsResponse {
  ok: true;
  items: MarketCoOwnHolding[];
}

/** WS2: Fetch the current user's Co-Own issuer verification tier.
 * Used by CreateSyndicateScreen to gate issuance on KYC. */
export async function fetchIssuerVerification(userId: string): Promise<{
  tier: 'email' | 'id' | 'seller';
  tierSetAt: string | null;
  kycVerified: boolean;
  sellerStandardsMet: boolean;
} | null> {
  try {
    const payload = await fetchJson<{ ok: true; verification: { tier: 'email' | 'id' | 'seller'; tierSetAt: string | null; kycVerified: boolean; sellerStandardsMet: boolean } } | { ok: true; verification: null }>(
      `/co-own/issuer-verification/${encodeURIComponent(userId)}`
    );
    return payload.verification;
  } catch {
    // Fail closed — if the endpoint doesn't exist or errors, treat as
    // unverified so the KYC gate blocks issuance.
    return null;
  }
}

export async function fetchCoOwnHoldings(userId: string): Promise<MarketCoOwnHolding[]> {
  try {
    const payload = await fetchJson<ListCoOwnHoldingsResponse>(
      `/users/${encodeURIComponent(userId)}/co-own/holdings`
    );
    return payload.items;
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /co-own/holdings failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      return getMockCoOwnHoldings(userId);
    }
    warnIfMockSuppressed('fetchCoOwnHoldings', err);
    throw err;
  }
}

// ── Co-Own eligibility (server-authoritative) ────────────────────────
// The server is the source of truth for co-own eligibility. The result is
// ADVISORY for the UI only — it drives the disabled state and reason copy.
// The backend re-evaluates eligibility transactionally before any money
// mutation, so a tampered or stale client response can never authorise a
// trade.
export interface CoOwnEligibilityResult {
  eligible: boolean;
  reasonCodes: string[];
  policyVersion: string;
  evaluatedAt: string;
  expiresAt: string;
  message?: string;
}

interface CoOwnEligibilityResponse {
  ok: true;
  eligible: boolean;
  reasonCodes: string[];
  policyVersion: string;
  evaluatedAt: string;
  expiresAt: string;
  message?: string;
}

export async function fetchCoOwnEligibility(assetId: string): Promise<CoOwnEligibilityResult> {
  const payload = await fetchJson<CoOwnEligibilityResponse>(
    `/co-own/eligibility/${encodeURIComponent(assetId)}`
  );
  return {
    eligible: payload.eligible,
    reasonCodes: payload.reasonCodes,
    policyVersion: payload.policyVersion,
    evaluatedAt: payload.evaluatedAt,
    expiresAt: payload.expiresAt,
    message: payload.message,
  };
}

export async function listUserMarketHistory(
  userId: string,
  options: ListUserMarketHistoryOptions = {}
): Promise<MarketHistoryPage> {
  const query = toQuery({
    channel: options.channel,
    limit: options.limit,
    cursorTs: options.cursorTs,
    cursorId: options.cursorId,
  });

  try {
    const payload = await fetchJson<ListUserMarketHistoryResponse>(
      `/users/${encodeURIComponent(userId)}/market-history${query}`
    );

    return {
      items: payload.items,
      pageInfo: payload.pageInfo,
    };
  } catch (err) {
    if (ENABLE_RUNTIME_MOCKS) {
      console.warn('[marketApi] /market-history failed — returning dev mock fallback:', err instanceof Error ? err.message : err);
      const mockItems: MarketHistoryItem[] = [
        { id: 'mock-hist-1', channel: 'co-own', action: 'buy-units', referenceId: 'mock-coown-1', amountGbp: 255, units: 3, unitPriceGbp: 85, feeGbp: 2.55, status: null, orderType: null, note: 'Vintage Trucker Jacket', timestamp: new Date(Date.now() - 120 * 60_000).toISOString() },
        { id: 'mock-hist-2', channel: 'co-own', action: 'buy-units', referenceId: 'mock-coown-2', amountGbp: 360, units: 2, unitPriceGbp: 180, feeGbp: 3.60, status: null, orderType: null, note: 'Designer Sneakers', timestamp: new Date(Date.now() - 300 * 60_000).toISOString() },
        { id: 'mock-hist-3', channel: 'co-own', action: 'sell-units', referenceId: 'mock-coown-2', amountGbp: 185, units: 1, unitPriceGbp: 185, feeGbp: 1.85, status: null, orderType: null, note: 'Designer Sneakers', timestamp: new Date(Date.now() - 600 * 60_000).toISOString() },
        { id: 'mock-hist-4', channel: 'co-own', action: 'buy-units', referenceId: 'mock-coown-5', amountGbp: 285, units: 3, unitPriceGbp: 95, feeGbp: 2.85, status: null, orderType: null, note: 'Leather Tote Bag', timestamp: new Date(Date.now() - 1440 * 60_000).toISOString() },
      ];
      return { items: mockItems, pageInfo: { hasMore: false } };
    }
    warnIfMockSuppressed('listUserMarketHistory', err);
    throw err;
  }
}

export async function listCoOwnExecutions(
  assetId: string,
  options?: { limit?: number }
): Promise<ListCoOwnExecutionsResponse> {
  return fetchJson<ListCoOwnExecutionsResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/executions${toQuery({ limit: options?.limit ?? 200 })}`
  );
}

// ── Recourse agreement API (WS7) ────────────────────────────────────

export interface CoOwnRecourseAgreement {
  id: string;
  sellerId: string;
  version: number;
  agreementUrl: string | null;
  signedAt: string;
  maxLiabilityGbp: number;
  personalGuarantee: boolean;
  status: 'active' | 'triggered' | 'settled' | 'disputed' | 'void';
  triggeredAt: string | null;
  triggeredReason: string | null;
  settledAt: string | null;
  settledAmountGbp: number | null;
}

export interface CoOwnSellerLiability {
  totalActiveLiabilityGbp: number;
  activeAgreementCount: number;
  totalAgreementsSigned: number;
  totalRecourseTriggered: number;
  totalDebtRecoveredGbp: number;
  riskTier: 'standard' | 'elevated' | 'high' | 'blocked';
  backgroundCheckStatus: 'pending' | 'passed' | 'failed' | 'expired';
}

export interface CoOwnVerificationDemand {
  id: number;
  requestedBy: string;
  demandType: 'authenticity' | 'possession' | 'condition' | 'inspection';
  deadline: string;
  status: 'pending' | 'responded' | 'compliant' | 'failed' | 'expired' | 'withdrawn';
  respondedAt: string | null;
  /** Every evidence item the custodian attached, in the order they attached it.
   *  `evidenceUrl` is its first entry and is kept for the surfaces that show a
   *  single thumbnail; the set is what was actually submitted. */
  evidenceUrls: string[];
  evidenceUrl: string | null;
  evidenceNotes: string | null;
  inspectorVerdict: 'compliant' | 'failed' | 'inconclusive' | null;
  createdAt: string;
}

export interface CoOwnRecourseEvent {
  id: number;
  eventType: string;
  payload: unknown;
  amountGbp: number | null;
  triggeredBy: string | null;
  createdAt: string;
}

export interface CoOwnRecourseStatus {
  ok: true;
  agreement: CoOwnRecourseAgreement | null;
  sellerLiability: CoOwnSellerLiability | null;
  verificationDemands: CoOwnVerificationDemand[];
  events: CoOwnRecourseEvent[];
}

export async function fetchCoOwnRecourseStatus(assetId: string): Promise<CoOwnRecourseStatus> {
  return fetchJson<CoOwnRecourseStatus>(
    `/co-own/assets/${encodeURIComponent(assetId)}/recourse`
  );
}

export async function signRecourseAgreement(
  assetId: string,
  options?: { agreementUrl?: string; personalGuarantee?: boolean }
): Promise<{ ok: true; agreement: CoOwnRecourseAgreement }> {
  return fetchJson<{ ok: true; agreement: CoOwnRecourseAgreement }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/recourse-agreement`,
    {
      method: 'POST',
      body: JSON.stringify({
        agreementUrl: options?.agreementUrl,
        personalGuarantee: options?.personalGuarantee ?? true,
      }),
    }
  );
}

export async function createVerificationDemand(
  assetId: string,
  demandType: 'authenticity' | 'possession' | 'condition' | 'inspection',
  options?: { deadlineDays?: number; notes?: string }
): Promise<{ ok: true; demand: CoOwnVerificationDemand }> {
  return fetchJson<{ ok: true; demand: CoOwnVerificationDemand }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/verification-demand`,
    {
      method: 'POST',
      body: JSON.stringify({
        demandType,
        deadlineDays: options?.deadlineDays ?? 14,
        notes: options?.notes,
      }),
    }
  );
}

export async function respondToVerificationDemand(
  assetId: string,
  demandId: number,
  evidenceUrls: string[],
  evidenceNotes?: string
): Promise<{ ok: true; demand: Partial<CoOwnVerificationDemand> }> {
  return fetchJson<{ ok: true; demand: Partial<CoOwnVerificationDemand> }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/verification-demand/${demandId}/respond`,
    {
      method: 'POST',
      // The set is sent as a set. It used to be sent as one URL plus the rest
      // written into the notes text, which lost the difference between evidence
      // and a sentence about evidence.
      body: JSON.stringify({ evidenceUrls, evidenceNotes }),
    }
  );
}

export async function fetchSellerLiability(
  userId: string
): Promise<{ ok: true; liability: CoOwnSellerLiability | null }> {
  return fetchJson<{ ok: true; liability: CoOwnSellerLiability | null }>(
    `/co-own/seller/${encodeURIComponent(userId)}/liability`
  );
}

export interface SellerVerificationDemand extends CoOwnVerificationDemand {
  assetId: string;
  assetTitle: string;
  assetImageUrl: string | null;
}

export async function fetchSellerVerificationDemands(
  userId: string
): Promise<{ ok: true; demands: SellerVerificationDemand[] }> {
  return fetchJson<{ ok: true; demands: SellerVerificationDemand[] }>(
    `/co-own/seller/${encodeURIComponent(userId)}/verification-demands`
  );
}

/* ─── Distributions ─── */

export interface CoOwnDistribution {
  id: string;
  assetId: string;
  amountGbpMinor: number;
  unitsAtRecord: number;
  perUnitGbpMinor: number;
  distributionType: string;
  status: string;
  reference: string | null;
  createdAt: string;
  settledAt: string | null;
  /** Wave 10/11: Projected payable date (ISO). Null when not yet
   * projected. */
  projectedPayableDate?: string | null;
  /** Wave 10/11: Record date (ISO). Null when not applicable. */
  recordDate?: string | null;
  /** Wave 10/11: Ex-date (ISO). Null when not applicable. */
  exDate?: string | null;
}

interface ListDistributionsResponse {
  ok: true;
  scope?: 'user' | 'asset_aggregates';
  items: CoOwnDistribution[];
  nextCursor: string | null;
  aggregates?: Array<{
    assetId: string;
    totalDistributedGbpMinor: number;
    distributionCount: number;
    latestPerUnitGbpMinor: number | null;
    latestDistributionAt: string | null;
  }>;
}

export interface CoOwnDistributionAggregate {
  assetId: string;
  totalDistributedGbpMinor: number;
  distributionCount: number;
  latestPerUnitGbpMinor: number | null;
  latestDistributionAt: string | null;
}

export async function fetchCoOwnDistributions(
  options: { assetId?: string; limit?: number; cursor?: string } = {}
): Promise<{ scope: 'user' | 'asset_aggregates'; items: CoOwnDistribution[]; nextCursor: string | null; aggregates: CoOwnDistributionAggregate[] }> {
  const query = toQuery({
    assetId: options.assetId,
    limit: options.limit,
    cursor: options.cursor,
  });
  const payload = await fetchJson<ListDistributionsResponse>(`/co-own/distributions${query}`);
  return { scope: payload.scope ?? 'user', items: payload.items ?? [], nextCursor: payload.nextCursor ?? null, aggregates: payload.aggregates ?? [] };
}

/* ─── Corporate Actions ─── */

export interface CoOwnCorporateAction {
  id: string;
  assetId: string;
  actionType: string;
  title: string;
  description: string | null;
  perUnitValueGbpMinor: number | null;
  totalValueGbpMinor: number | null;
  recordDate: string | null;
  exDate: string | null;
  payableDate: string | null;
  status: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  /** Wave 10/11: Minimum units required for quorum. Null when not
   * applicable. */
  quorumUnits?: number | null;
  /** Wave 10/11: Pass threshold as a percentage. Null when not
   * applicable. */
  passThresholdPct?: number | null;
  /** Wave 10/11: Voting deadline (ISO date). Null when not applicable. */
  votingDeadline?: string | null;
}

interface ListCorporateActionsResponse {
  ok: true;
  items: CoOwnCorporateAction[];
}

export async function fetchCoOwnCorporateActions(
  options: { assetId?: string; type?: string; limit?: number } = {}
): Promise<CoOwnCorporateAction[]> {
  const query = toQuery({
    assetId: options.assetId,
    type: options.type,
    limit: options.limit,
  });
  const payload = await fetchJson<ListCorporateActionsResponse>(`/co-own/corporate-actions${query}`);
  return payload.items;
}

export async function fetchCoOwnAssetCorporateActions(
  assetId: string,
  options: { type?: string; limit?: number } = {}
): Promise<CoOwnCorporateAction[]> {
  const query = toQuery({
    type: options.type,
    limit: options.limit,
  });
  const payload = await fetchJson<ListCorporateActionsResponse>(
    `/co-own/assets/${encodeURIComponent(assetId)}/corporate-actions${query}`
  );
  return payload.items;
}

/* ─── Watchlist ─── */

export async function addToCoOwnWatchlist(assetId: string): Promise<void> {
  await fetchJson<{ ok: true }>('/co-own/watchlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assetId }),
  });
}

export async function removeFromCoOwnWatchlist(assetId: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/co-own/watchlist/${encodeURIComponent(assetId)}`, {
    method: 'DELETE',
  });
}

/** Sort modes the watchlist endpoint accepts. 'watched' is the endpoint's
 * default ordering (most recently starred first); the remaining values are
 * the same market sorts the catalogue understands. */
export type CoOwnWatchlistSort = 'watched' | 'volume' | 'price_asc' | 'price_desc' | 'newest' | 'movers';

export interface FetchCoOwnWatchlistPageOptions {
  limit?: number;
  /** Opaque cursor for the next page; absent means first page. */
  cursor?: string;
  /** Server-side search over title, category, issuer and jurisdiction. */
  search?: string;
  sort?: CoOwnWatchlistSort;
}

interface FetchCoOwnWatchlistPageResponse {
  ok: true;
  items: MarketCoOwnAsset[];
  /** Opaque cursor for the next page. Null when the watchlist is
   * exhausted. Optional for backward compatibility with older backends. */
  nextCursor?: string | null;
}

export async function fetchCoOwnWatchlistPage(
  options: FetchCoOwnWatchlistPageOptions = {}
): Promise<{ items: MarketCoOwnAsset[]; nextCursor: string | null }> {
  const query = toQuery({
    limit: options.limit,
    cursor: options.cursor,
    search: options.search,
    sort: options.sort,
  });
  const payload = await fetchJson<FetchCoOwnWatchlistPageResponse>(`/co-own/watchlist${query}`);
  return { items: payload.items, nextCursor: payload.nextCursor ?? null };
}

/** Items-only wrapper for callers that don't page (e.g. the store's
 * watchlist-id hydration). New callers that page should use
 * fetchCoOwnWatchlistPage directly. */
export async function fetchCoOwnWatchlist(limit: number = 50): Promise<MarketCoOwnAsset[]> {
  const page = await fetchCoOwnWatchlistPage({ limit });
  return page.items;
}

/* ─── Feed: Trending ─── */

export interface TrendingListing {
  id: string;
  sellerId: string;
  title: string;
  description: string;
  priceGbp: number;
  imageUrl: string | null;
  images: string[];
  status: string;
  category: string | null;
  brand: string | null;
  size: string | null;
  condition: string | null;
  originalPriceGbp: number | null;
  createdAt: string;
  velocity: number;
}

export async function fetchTrendingListings(
  options: { window?: '24h' | '7d' | '30d'; category?: string; limit?: number } = {}
): Promise<TrendingListing[]> {
  const query = toQuery({
    window: options.window,
    category: options.category,
    limit: options.limit,
  });
  const payload = await fetchJson<{ ok: true; items: TrendingListing[] }>(`/feed/trending${query}`);
  return payload.items;
}

/* ─── Feed: Following Activity ─── */

export interface FollowingActivityItem {
  activityType: 'listing' | 'look';
  entityId: string;
  entityTitle: string;
  actorId: string;
  createdAt: string;
  images: string[] | null;
  priceGbpMinor: number | null;
}

export async function fetchFollowingActivity(
  options: { limit?: number; cursor?: string } = {}
): Promise<{ items: FollowingActivityItem[]; nextCursor: string | null }> {
  const query = toQuery({ limit: options.limit, cursor: options.cursor });
  const payload = await fetchJson<{ ok: true; items: FollowingActivityItem[]; nextCursor: string | null }>(`/feed/following${query}`);
  return { items: payload.items, nextCursor: payload.nextCursor };
}

/* ─── Feed: Following listings (server-composed window) ─── */

/**
 * One window of listings from sellers the caller follows, joined and ordered by
 * the server (`/feed/following/listings`). Rows arrive as ordinary listing
 * payloads — media records, primary geometry, live-auction fields included — so
 * they map through the same `mapBackendListing` path as every other listing
 * surface.
 *
 * `hasMore` and `nextCursor` are required, not optional: the server asks for one
 * row beyond the window and only offers a continuation when that row exists. A
 * response that cannot say which is a contract failure, so this boundary throws
 * instead of guessing whether the feed continues.
 */
export interface FollowingListingWindow {
  items: BackendListingRow[];
  hasMore: boolean;
  nextCursor: string | null;
}

export async function fetchFollowingListingWindow(
  options: { limit: number; cursor?: string | null }
): Promise<FollowingListingWindow> {
  const query = toQuery({ limit: options.limit, cursor: options.cursor ?? undefined });
  const payload = await fetchJson<{
    ok: true;
    items: BackendListingRow[] | null;
    nextCursor: string | null | undefined;
  }>(`/feed/following/listings${query}`);

  const items = payload.items ?? [];
  if (typeof payload.nextCursor !== 'string' && payload.nextCursor !== null) {
    throw new Error('Following feed response is missing a pagination cursor');
  }
  const nextCursor = payload.nextCursor;

  return {
    items,
    // The window's own end is decided by the server's probe. Inferring
    // "probably more" from a full page would keep a finished feed paging.
    hasMore: nextCursor !== null,
    nextCursor,
  };
}

/* ─── Co-Own Price Alerts ─── */

export interface CoOwnPriceAlert {
  id: string;
  assetId: string;
  condition: 'above' | 'below';
  targetPriceGbpMinor: number;
  active: boolean;
  triggeredAt: string | null;
  createdAt: string;
}

export async function fetchCoOwnPriceAlerts(): Promise<CoOwnPriceAlert[]> {
  const payload = await fetchJson<{ ok: true; alerts: CoOwnPriceAlert[] }>('/co-own/price-alerts');
  return payload.alerts;
}

export async function createCoOwnPriceAlert(
  assetId: string,
  condition: 'above' | 'below',
  targetPriceGbpMinor: number
): Promise<CoOwnPriceAlert> {
  const payload = await fetchJson<{ ok: true; alert: CoOwnPriceAlert }>('/co-own/price-alerts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assetId, condition, targetPriceGbpMinor }),
  });
  return payload.alert;
}

export async function deleteCoOwnPriceAlert(id: string): Promise<void> {
  await fetchJson<{ ok: true }>(`/co-own/price-alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function toggleCoOwnPriceAlert(id: string, active: boolean): Promise<CoOwnPriceAlert> {
  const payload = await fetchJson<{ ok: true; alert: CoOwnPriceAlert }>(
    `/co-own/price-alerts/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active }),
    }
  );
  return payload.alert;
}

/* ─── Co-Own Price History (OHLCV) ─── */

export interface PriceCandle {
  timestamp: string;
  periodStart?: string;
  periodEnd?: string;
  openGbpMinor: number;
  highGbpMinor: number;
  lowGbpMinor: number;
  closeGbpMinor: number;
  volumeUnits: number;
  tradeCount: number;
}

export async function fetchCoOwnPriceHistory(
  assetId: string,
  options: {
    interval?: '1h' | '4h' | '1d' | '1w';
    limit?: number;
    from?: string;
    to?: string;
    signal?: AbortSignal;
  } = {}
): Promise<{ interval: string; candles: PriceCandle[] }> {
  const query = toQuery({ interval: options.interval, limit: options.limit, from: options.from, to: options.to });
  const path = `/co-own/assets/${encodeURIComponent(assetId)}/price-history${query}`;
  const payload = options.signal
    ? await fetchJson<{ ok: true; interval: string; candles: PriceCandle[] }>(path, undefined, { signal: options.signal })
    : await fetchJson<{ ok: true; interval: string; candles: PriceCandle[] }>(path);
  return { interval: payload.interval, candles: payload.candles };
}

/* ─── Co-Own Governance Voting ─── */

export interface GovernanceVoteSummary {
  vote: 'for' | 'against' | 'abstain';
  votingPowerUnits: number;
  voteCount: number;
}

/** U48: Server-authoritative voting eligibility. The backend computes this
 * from the corporate action's status, record date, and the authenticated
 * user's holdings (or record-date reconstructed holdings). The frontend uses
 * this to gate the voting form and show a reason when ineligible. */
export interface GovernanceVoteEligibility {
  /** Whether the authenticated user may cast a vote right now. */
  eligible: boolean;
  /** Human-readable reason for ineligibility (empty when eligible). */
  reason: string;
  /** The user's voting power at the record date (or current holdings when no
   * record date is set). Zero when the user holds no units. */
  votingPowerUnits: number;
  /** The corporate action's record date (opening gate), if any. */
  recordDate: string | null;
  /** The corporate action's status — 'open' means voting is active. */
  status: string;
}

export interface GovernanceVoteResult {
  summary: GovernanceVoteSummary[];
  totalVotingPower: number;
  myVote: 'for' | 'against' | 'abstain' | null;
  /** U48: Server-authoritative eligibility. Optional for backward
   * compatibility — older backends may omit this. */
  eligibility?: GovernanceVoteEligibility;
}

export async function fetchGovernanceVotes(actionId: string): Promise<GovernanceVoteResult> {
  const payload = await fetchJson<{ ok: true } & GovernanceVoteResult>(
    `/co-own/corporate-actions/${encodeURIComponent(actionId)}/votes`
  );
  return {
    summary: payload.summary,
    totalVotingPower: payload.totalVotingPower,
    myVote: payload.myVote,
    eligibility: payload.eligibility,
  };
}

export async function castGovernanceVote(
  actionId: string,
  input: { assetId: string; vote: 'for' | 'against' | 'abstain'; rationale?: string }
): Promise<{ actionId: string; vote: string; votingPowerUnits: number; createdAt: string }> {
  const payload = await fetchJson<{ ok: true; vote: { actionId: string; vote: string; votingPowerUnits: number; createdAt: string } }>(
    `/co-own/corporate-actions/${encodeURIComponent(actionId)}/vote`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    }
  );
  return payload.vote;
}

/* ─── Co-Own DRIP ─── */

export interface DripEnrollment {
  assetId: string;
  enrolled: boolean;
  enrolledAt: string | null;
}

export async function fetchDripEnrollments(): Promise<DripEnrollment[]> {
  const payload = await fetchJson<{ ok: true; enrollments: DripEnrollment[] }>('/co-own/drip/enrollments');
  return payload.enrollments;
}

export async function updateDripEnrollment(assetId: string, enrolled: boolean): Promise<void> {
  await fetchJson<{ ok: true; assetId: string; enrolled: boolean }>('/co-own/drip/enroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assetId, enrolled }),
  });
}

/* ─── Co-Own Syndicates (pooled buys) ─── */
// Group-buy pools for shared ownership targets: a named pool of members
// commits funds toward buying units of one Co-Own asset; when the pool
// covers the target the buy executes and each member owns a pro-rata
// share — contribution over the pool target. Mirrors the web syndicate
// contract (web/src/lib/contracts/syndicate.ts). Pool math and
// contribution validation live in components/coown/syndicate/syndicateDomain.ts.

// Wire shapes come from packages/contracts/coown.d.ts (the serializeSyndicate
// projection). executions/termsNote are always populated on the wire, so
// they're narrowed optional→required here. members is NOT: the backend's
// members privacy projection omits the roster for viewers who are neither
// the organizer nor a member of the pool, and emits pool-level aggregates
// (memberCount, totalContributionsGbp) for every viewer instead. Discovery
// surfaces read the aggregates; member-detail surfaces read the roster and
// degrade honestly when it's withheld — never synthesize per-member rows.
// Same posture as the web Syndicate contract (web/src/lib/contracts/syndicate.ts).
export type SyndicateStatus = CoOwnSyndicateStatusContract;
export type SyndicateMember = CoOwnSyndicateMemberContract;
/** One line in the pool's order history — contributions, executions,
 * refunds and milestones, newest rendered first. */
export type SyndicateExecution = CoOwnSyndicateExecutionContract;

export interface Syndicate extends CoOwnSyndicateReadContract {
  termsNote: string | null;
  /** Per-member roster — organizer and members only. `undefined` means the
   * wire withheld it (public projection), NOT an empty pool. */
  members?: SyndicateMember[];
  executions: SyndicateExecution[];
  /** Pool-level aggregates — emitted for every viewer. The honest source
   * for "N members" and "£X pooled" on public surfaces. */
  memberCount: number;
  totalContributionsGbp: number;
}

/** Creation bounds — kept narrow so pools stay group buys, not solo
 * listings or unconstrained crowds. */
export const SYNDICATE_LIMITS = {
  memberCapMin: 2,
  memberCapMax: 20,
  nameMaxLength: 48,
  termsMaxLength: 240,
} as const;

export interface NewSyndicateInput extends CreateCoOwnSyndicateInput {
  termsNote: string | null;
}

/** Thrown when the syndicate routes are not deployed on the backend (404).
 * Callers must show the honest "Syndicates aren't available yet" state —
 * never an error toast, never fabricated pools (LiveShoppingHome
 * reminder self-hide pattern). */
export class SyndicatesUnavailableError extends Error {
  constructor(message = 'Syndicates are not available on this backend yet') {
    super(message);
    this.name = 'SyndicatesUnavailableError';
  }
}

function rethrowSyndicateUnavailable(error: unknown): never {
  if (error instanceof ApiRequestError && error.status === 404) {
    throw new SyndicatesUnavailableError();
  }
  throw error;
}

// ── Members privacy projection (backend/api/src/routes/coOwnSyndicates.ts) ──
// The public reads (discovery list, pool detail) omit members[] for viewers
// who are neither the pool's organizer nor a member, and emit pool-level
// aggregates (memberCount, totalContributionsGbp) for every viewer instead.
// The contract parser defaults an omitted roster to [] so older consumers can
// read .length — but [] would claim the pool has no members. So capture which
// pools withheld the roster from the raw payload BEFORE the parser runs (the
// parser mutates items in place), then restore the omission AFTER: parsed
// `members === undefined` means exactly "the wire withheld it". Backfilling
// aggregates for pre-aggregate backends derives from real member rows only
// (the serializer's memberCount IS members.length and pooled IS their sum) —
// never fabricates a figure the wire didn't carry.

interface SyndicatePayloadShape {
  items?: Syndicate[];
  syndicate?: Syndicate;
}

function isRecordish(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function collectRawSyndicateRows(payload: unknown): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  if (!isRecordish(payload)) return rows;
  if (Array.isArray(payload.items)) rows.push(...payload.items.filter(isRecordish));
  if (isRecordish(payload.syndicate)) rows.push(payload.syndicate);
  return rows;
}

function idsWithholdingMemberRoster(payload: unknown): Set<string> {
  const ids = new Set<string>();
  for (const row of collectRawSyndicateRows(payload)) {
    if (typeof row.id === 'string' && row.members === undefined) ids.add(row.id);
  }
  return ids;
}

function round2Gbp(n: number): number {
  return Math.round(n * 100) / 100;
}

function applyMemberProjection(parsed: SyndicatePayloadShape, withheld: Set<string>): void {
  const pools = [...(parsed.items ?? []), ...(parsed.syndicate ? [parsed.syndicate] : [])];
  for (const s of pools) {
    if (withheld.has(s.id)) {
      delete (s as { members?: SyndicateMember[] }).members;
    }
    const members = s.members;
    if (!Number.isFinite(s.memberCount)) {
      (s as { memberCount: number }).memberCount = members ? members.length : 0;
    }
    if (!Number.isFinite(s.totalContributionsGbp)) {
      (s as { totalContributionsGbp: number }).totalContributionsGbp = members
        ? round2Gbp(members.reduce((sum, m) => sum + m.contributionGbp, 0))
        : 0;
    }
  }
}

async function fetchSyndicateRaw(
  path: string,
  init?: RequestInit,
): Promise<{ raw: unknown; withheld: Set<string> }> {
  const raw = await fetchJson<unknown>(path, init);
  const withheld = idsWithholdingMemberRoster(raw);
  return { raw, withheld };
}

export async function listSyndicates(options: { limit?: number; cursor?: string } = {}): Promise<{ items: Syndicate[]; nextCursor: string | null }> {
  const query = toQuery({ limit: options.limit, cursor: options.cursor });
  try {
    const { raw, withheld } = await fetchSyndicateRaw(`/co-own/syndicates${query}`);
    const payload = parseCoOwnSyndicatePageResponse<Syndicate>(raw);
    applyMemberProjection(payload, withheld);
    return { items: payload.items, nextCursor: payload.nextCursor ?? null };
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

export async function fetchSyndicateById(syndicateId: string): Promise<Syndicate> {
  try {
    const { raw, withheld } = await fetchSyndicateRaw(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}`
    );
    const payload = parseCoOwnSyndicateResponse<Syndicate>(raw);
    applyMemberProjection(payload, withheld);
    return payload.syndicate;
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

export async function createSyndicate(input: NewSyndicateInput): Promise<Syndicate> {
  try {
    // The creator is the organizer by response time, so the wire carries
    // their full roster — the projection pass keeps the shape uniform.
    const { raw, withheld } = await fetchSyndicateRaw('/co-own/syndicates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const payload = parseCoOwnSyndicateResponse<Syndicate>(raw);
    applyMemberProjection(payload, withheld);
    return payload.syndicate;
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

/** Commit funds to a pool. Join is folded in: a non-member with a valid
 * contribution becomes a member; an existing member's amount folds into
 * their commitment. The idempotency key makes a retried POST a no-op on
 * the backend instead of a double commitment (TradeScreen reserve
 * pattern). Returns the updated pool and whether the contribution
 * closed the target. */
export async function contributeToSyndicate(
  syndicateId: string,
  amountGbp: number,
  idempotencyKey: string
): Promise<{ syndicate: Syndicate; funded: boolean }> {
  try {
    const rawPayload = await fetchJson<unknown>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}/contributions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountGbp, idempotencyKey }),
      }
    );
    const payload = parseCoOwnSyndicateResponse<Syndicate>(rawPayload);
    const funded = (rawPayload as { funded?: unknown }).funded;
    if (typeof funded !== 'boolean') throw new TypeError('Invalid Co-Own syndicate contribution response funded');
    return { syndicate: payload.syndicate, funded };
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

/** Withdraw committed funds from an open pool. The backend is the
 * authority on whether a pool allows withdrawals; the client only
 * carries the request. */
export async function withdrawFromSyndicate(
  syndicateId: string,
  amountGbp: number,
  idempotencyKey: string
): Promise<Syndicate> {
  try {
    const payload = parseCoOwnSyndicateResponse<Syndicate>(await fetchJson<unknown>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}/withdrawals`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountGbp, idempotencyKey }),
      }
    ));
    return payload.syndicate;
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

export async function listSyndicateExecutions(
  syndicateId: string,
  options: { limit?: number } = {}
): Promise<SyndicateExecution[]> {
  const query = toQuery({ limit: options.limit });
  try {
    const payload = parseCoOwnSyndicateExecutionsResponse(await fetchJson<unknown>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}/executions${query}`
    ));
    return payload.items;
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

/** Organizer trigger for the queued pooled buy. Server requires
 *  status='open' + fully funded + caller=organizer; settles a primary-pool
 *  fill and allocates units pro-rata. */
export async function executeSyndicate(syndicateId: string): Promise<Syndicate> {
  try {
    const payload = parseCoOwnSyndicateResponse<Syndicate>(await fetchJson<unknown>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}/execute`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' } }
    ));
    return payload.syndicate;
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}

/** Organizer recourse (C1): dissolve an open pool — every member's
 *  commitment refunds to their wallet in the same segments it was
 *  debited from, inside one transaction. Allowed on funded pools too so
 *  escrowed money is never hostage to organizer inaction. */
export async function dissolveSyndicate(syndicateId: string): Promise<Syndicate> {
  try {
    const payload = parseCoOwnSyndicateResponse<Syndicate>(await fetchJson<unknown>(
      `/co-own/syndicates/${encodeURIComponent(syndicateId)}/dissolve`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' } }
    ));
    return payload.syndicate;
  } catch (error) {
    return rethrowSyndicateUnavailable(error);
  }
}
