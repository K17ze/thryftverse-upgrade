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
/** Shared group-buy read projection. GBP amounts stay major-unit numbers. */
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
  executions?: CoOwnSyndicateExecutionContract[];
  createdAt: string;
}

export const COOWN_ORDER_PRICE_SCALE: 4;
export const COOWN_DEFAULT_TIME_IN_FORCE: 'GTC90';
export function parseCoOwnIssuanceResponse(value: unknown): { ok: true; asset: CoOwnIssuanceAssetContract };
export function parseCoOwnPolicyResponse(value: unknown): CoOwnPolicyContract;
export function parseCoOwnAssetRead<T extends CoOwnAssetReadContract = CoOwnAssetReadContract>(value: unknown): T;
export function parseCoOwnAssetPageResponse<T extends CoOwnAssetReadContract = CoOwnAssetReadContract>(value: unknown): CoOwnAssetPageContract<T>;
export function parseCoOwnAssetDetailResponse<T extends CoOwnAssetReadContract = CoOwnAssetReadContract>(value: unknown): CoOwnAssetDetailContract<T>;
export function parseCoOwnSyndicateResponse<T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract>(value: unknown): { ok: true; syndicate: T };
export function parseCoOwnSyndicatePageResponse<T extends CoOwnSyndicateReadContract = CoOwnSyndicateReadContract>(value: unknown): { ok: true; items: T[]; nextCursor: string | null };
export function parseCoOwnSyndicateExecutionsResponse(value: unknown): { ok: true; items: CoOwnSyndicateExecutionContract[]; serverTimestamp?: string | null };
export function formatCoOwnOrderPrice(value: number): string;
export function limitCoOwnOrderPricePrecision(value: string): string;
