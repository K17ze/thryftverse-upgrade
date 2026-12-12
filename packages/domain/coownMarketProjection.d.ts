export interface CoOwnMarketProjectionInput {
  snapshot?: {
    lastExecutionPriceGbp?: number | null;
    lastExecutionAt?: string | null;
    sourceAsOf?: string | null;
    connectionStatus?: 'live' | 'stale' | 'closed' | 'degraded' | null;
    bestBidGbp?: number | null;
    bestAskGbp?: number | null;
  } | null;
  legacyLastTradePriceGbp?: number | null;
  appraisedValueGbp?: number | null;
  unitPriceGbp?: number | null;
  bestBidGbp?: number | null;
  bestAskGbp?: number | null;
}

export interface CoOwnMarketProjection {
  executionPriceGbp: number | null;
  executionAt: string | null;
  executionSource: 'snapshot' | 'legacy' | null;
  appraisalValueGbp: number | null;
  referencePriceGbp: number | null;
  bestBidGbp: number | null;
  bestAskGbp: number | null;
  sourceAsOf: string | null;
  connectionStatus: 'live' | 'stale' | 'closed' | 'degraded' | null;
}

export function projectCoOwnMarket(input: CoOwnMarketProjectionInput): CoOwnMarketProjection;
