/**
 * Co-Own wire contracts — fractional-ownership issuance reads, the asset
 * catalogue/detail projections, market policy and syndicate (group-buy
 * pool) surfaces shared by the mobile app, the web app and the API.
 *
 * Source of truth:
 *  - backend/api/src/routes/coOwn.ts — GET /co-own/policy (~L2015),
 *    GET /co-own/assets (~L2235), GET /co-own/assets/:assetId (~L2280+),
 *    POST /co-own/assets (~L2718, the issuance write).
 *  - backend/api/src/routes/coOwnSyndicates.ts — every /co-own/syndicates*
 *    route; `serializeSyndicate`/`serializeMemberRow`/`serializeExecutionRow`
 *    (~L218-275) are the single serializers every syndicate response is
 *    built by, `toIso` normalises every timestamp to ISO-8601.
 *
 * GBP amounts are major-unit numbers, never minor-unit strings or
 * fixed-scale decimals — clients must not re-scale at the boundary.
 *
 * Type-only module for consumers: `import type`. The sibling coown.js
 * carries the runtime parsers (parseCoOwn*Syndicate*) both apps run at
 * their fetch boundary; it validates the core fields and passes newer
 * optional keys through.
 */

export interface CoOwnIssuanceAssetContract {
  id: string;
  listingId: string;
  issuerId: string;
  title: string;
  createdAt: string;
  imageUrl: string | null;
  totalUnits: number;
  availableUnits: number;
  unitPriceGbp: number;
  unitPriceStable?: number;
  settlementMode?: 'GBP' | 'TVUSD' | 'HYBRID' | 'ONEZE';
  issuerJurisdiction?: string | null;
  marketMovePct24h?: number | null;
  volume24hGbp?: number | null;
  isOpen?: boolean;
  updatedAt?: string;
  holders: number;
  [field: string]: unknown;
}

export interface CoOwnPolicyContract {
  version: string;
  maxIssuanceUnits: number;
  maxOrderUnits: number;
  maxBuyoutUnits: number;
}

/** Shared core read projection. GBP prices/amounts are major-unit numbers. */
export interface CoOwnAssetReadContract {
  id: string;
  listingId: string;
  issuerId: string;
  title: string;
  imageUrl: string | null;
  totalUnits: number;
  availableUnits: number;
  unitPriceGbp: number;
  unitPriceStable: number;
  settlementMode: 'GBP' | 'TVUSD' | 'HYBRID' | 'ONEZE';
  issuerJurisdiction: string | null;
  marketMovePct24h: number | null;
  holders: number;
  volume24hGbp: number | null;
  isOpen: boolean;
  createdAt: string;
  updatedAt: string;
  listingTier?: string | null;
  offeringStatus?: 'offering' | 'allocated' | 'failed' | 'closed' | null;
  marketStatus?: 'pre_market' | 'trading' | 'paused' | 'closed' | null;
  bestBidGbp?: number | null;
  bestAskGbp?: number | null;
  lastTradePriceGbp?: number | null;
  custodyCoverageGbp?: number | null;
  appraisalValueGbp?: number | null;
  totalTradedValueGbp?: number | null;
  tradingFeeRate?: number | null;
  bidDepthUnits?: number | null;
  askDepthUnits?: number | null;
  activeVerificationDemands?: number | null;
  appraisalStaleDays?: number | null;
  staleMarkDays?: number | null;
  settlementEtaHours?: number | null;
  lockupMonths?: number | null;
  marketSnapshot?: {
    version?: number;
    asOf: string;
    sourceAsOf?: string | null;
    connectionStatus?: 'live' | 'stale' | 'closed' | 'degraded';
    lastExecutionPriceGbp: number | null;
    lastExecutionAt: string | null;
    volume24hGbp: number | null;
    marketMovePct24h: number | null;
    bestBidGbp: number | null;
    bestAskGbp: number | null;
  } | null;
  feeSchedule?: {
    managementFeePct?: number | null;
    performanceFeePct?: number | null;
    platformFeePct?: number | null;
    sourcingFeeGbp?: number | null;
  } | null;
}

export interface CoOwnAssetPageContract<T extends CoOwnAssetReadContract = CoOwnAssetReadContract> {
  ok: true;
  items: T[];
  assets?: T[];
  nextCursor: string | null;
  windowMetrics?: unknown;
}

export interface CoOwnAssetDetailContract<T extends CoOwnAssetReadContract = CoOwnAssetReadContract> {
  ok: true;
  item: T;
}

export type CoOwnSyndicateStatusContract = 'open' | 'executed' | 'dissolved';
export interface CoOwnSyndicateMemberContract {
  id: string;
  userId: string;
  username: string;
  displayName: string | null;
  avatar: string | null;
  role: 'organizer' | 'member';
  contributionGbp: number;
  joinedAt: string;
}
export interface CoOwnSyndicateExecutionContract {
  id: string;
  kind: 'contribution' | 'purchase' | 'refund' | 'note';
  actorUsername: string | null;
  amountGbp: number | null;
  units: number | null;
  note: string | null;
  at: string;
}
/** Shared group-buy read projection — the `serializeSyndicate` shape every
 *  /co-own/syndicates* response embeds. GBP amounts stay major-unit
 *  numbers; member `contributionGbp` is the committed total derived
 *  server-side (contributions minus withdrawals, pending + settled). */
export interface CoOwnSyndicateReadContract {
  id: string;
  name: string;
  assetId: string;
  organizerId: string;
  organizerUsername: string;
  memberCap: number;
  unitsTarget: number;
  minContributionGbp: number;
  maxContributionGbp: number;
  termsNote?: string | null;
  status: CoOwnSyndicateStatusContract;
  members?: CoOwnSyndicateMemberContract[];
  /** Public-projection aggregates. The privacy projection withholds `members`
   *  entirely on public reads; pool-level facts live here so discovery surfaces
   *  render honest counts without a roster. Members and the organizer still
   *  receive the full roster; these keys are absent only on pre-aggregate
   *  backends, which clients backfill from real member rows — never fabricated. */
  memberCount?: number;
  totalContributionsGbp?: number;
  executions?: CoOwnSyndicateExecutionContract[];
  createdAt: string;
  /** C1 lifecycle deadlines (ISO-8601). `fundingDeadline` is stamped at
   *  creation and bounds the raise; the deadline sweep dissolves+refunds
   *  an unfunded pool past it. Once the pool funds, `fundedAt`,
   *  `executionDeadline` and `fundedPriceGbp` stamp exactly-once (the
   *  funded_at IS NULL guard) and bound the organizer's pooled buy.
   *  Deadlines are never cleared — they stay as history on executed and
   *  dissolved pools. Null while unset; absent only on payloads written
   *  before migration 396 shipped the columns. */
  fundingDeadline?: string | null;
  fundedAt?: string | null;
  executionDeadline?: string | null;
  /** C4: the unit price the funding target was measured against — the
   *  price the pooled buy actually fills at can drift from it, and this
   *  field is what lets a client disclose that drift honestly. */
  fundedPriceGbp?: number | null;
}

/** GET /co-own/syndicates query — `status` filters the stored lifecycle
 *  ('funded' is derived client-side, never a stored status), `assetId`
 *  scopes discovery to one target, `cursor` is the opaque base64 offset
 *  the route mints. */
export interface CoOwnSyndicateListQuery {
  limit?: number;
  cursor?: string;
  status?: CoOwnSyndicateStatusContract;
  assetId?: string;
}

/** POST /co-own/syndicates request body — zod-validated server-side;
 *  422 when maxContributionGbp < minContributionGbp or unitsTarget exceeds
 *  the asset's total units. The creator becomes the organizer member. */
export interface CreateCoOwnSyndicateInput {
  name: string;
  assetId: string;
  memberCap: number;
  unitsTarget: number;
  minContributionGbp: number;
  maxContributionGbp: number;
  termsNote?: string | null;
}

/** POST /co-own/syndicates/:id/contributions and .../withdrawals share
 *  this body. The idempotency key dedupes retries on
 *  (syndicate, user, key) — a replay returns the stored response instead
 *  of double-moving money. */
export interface CoOwnSyndicateMoneyInput {
  amountGbp: number;
  idempotencyKey: string;
}

/** The `issue` verdict on syndicate money-route rejections — the same
 *  union the clients' local pool-rules check produces, echoed by the
 *  backend on its 409/422 envelopes. Absent on non-rule failures (404s,
 *  SYNDICATE_ASSET_UNAVAILABLE, bare 500s). */
export type CoOwnSyndicateIssue =
  | 'pool_closed'
  | 'member_cap'
  | 'below_min'
  | 'above_max'
  | 'over_remaining';

/** Error envelope the syndicate routes emit — `code` is the stable
 *  machine vocabulary (SYNDICATE_*), `issue` the actionable pool-rules
 *  verdict when one applies. Both are absent on bare 500s. */
export interface CoOwnSyndicateErrorBody {
  ok: false;
  error: string;
  code?: string;
  details?: Record<string, unknown>;
  issue?: CoOwnSyndicateIssue;
}

/** Every syndicate write returns the re-serialized pool inside this
 *  envelope (create 201, contribute/withdraw 201, execute/dissolve 200). */
export interface CoOwnSyndicateMutationResponse<
  T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract,
> {
  ok: true;
  syndicate: T;
}

/** POST .../contributions adds `funded` — whether THIS commitment crossed
 *  the pool target. The funded_at stamp is exactly-once, so only the
 *  crossing write reports true; idempotent replays return the stored
 *  body verbatim. */
export interface CoOwnSyndicateContributionResponse<
  T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract,
> extends CoOwnSyndicateMutationResponse<T> {
  funded: boolean;
}

/** GET /co-own/syndicates page — opaque-offset pagination; `nextCursor`
 *  is null on the last page. */
export interface CoOwnSyndicatePageResponse<
  T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract,
> {
  ok: true;
  items: T[];
  nextCursor: string | null;
}

/** GET /co-own/syndicates/:id/executions — the pool's order history,
 *  newest first; `serverTimestamp` is the response assembly instant. */
export interface CoOwnSyndicateExecutionsResponse {
  ok: true;
  items: CoOwnSyndicateExecutionContract[];
  serverTimestamp?: string | null;
}

export const COOWN_ORDER_PRICE_SCALE: 4;
export interface CoOwnCancelResponse {
  ok: true;
  order: { id: number; status: 'cancelled'; filledUnits: number; remainingUnits: 0 };
}
export function parseCoOwnCancelResponse(value: unknown, orderId: number): CoOwnCancelResponse;
export const COOWN_DEFAULT_TIME_IN_FORCE: 'GTC90';
export function parseCoOwnIssuanceResponse(value: unknown): { ok: true; asset: CoOwnIssuanceAssetContract };
export function parseCoOwnPolicyResponse(value: unknown): CoOwnPolicyContract;
export function parseCoOwnAssetRead<T extends CoOwnAssetReadContract = CoOwnAssetReadContract>(value: unknown): T;
export function parseCoOwnAssetPageResponse<T extends CoOwnAssetReadContract = CoOwnAssetReadContract>(value: unknown): CoOwnAssetPageContract<T>;
export function parseCoOwnAssetDetailResponse<T extends CoOwnAssetReadContract = CoOwnAssetReadContract>(value: unknown): CoOwnAssetDetailContract<T>;
export function parseCoOwnSyndicateResponse<T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract>(value: unknown): CoOwnSyndicateMutationResponse<T>;
export function parseCoOwnSyndicatePageResponse<T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract>(value: unknown): CoOwnSyndicatePageResponse<T>;
export function parseCoOwnSyndicateExecutionsResponse(value: unknown): CoOwnSyndicateExecutionsResponse;
export function formatCoOwnOrderPrice(value: number): string;
export function limitCoOwnOrderPricePrecision(value: string): string;
