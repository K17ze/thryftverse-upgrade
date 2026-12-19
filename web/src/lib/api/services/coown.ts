/**
 * Web co-own service — mirrors frontend/src/services/marketApi.ts +
 * coOwnPortfolio.ts. Prefers the bounded `/co-own/portfolio` projection
 * over the N+1 adapter.
 */

import { ApiRequestError, fetchJson } from '../http';
import { parseCoOwnAssetDetailResponse, parseCoOwnAssetPageResponse, parseCoOwnCancelResponse, parseCoOwnPolicyResponse } from '../../../../../packages/contracts/coown.js';
import type { CoOwnPolicyContract } from '../../../../../packages/contracts/coown.js';
import {assertCoOwnWindowCoverage,parseCoOwnWindowMetricsPage} from '../../../../../packages/contracts/coownWindow.js';
import type {CoOwnWindowInterval,CoOwnWindowMetricsPage} from '../../../../../packages/contracts/coownWindow.js';
import {
  mapCoOwnAsset,
  mapCoOwnBuyoutOffer,
  mapCoOwnCorporateAction,
  mapCoOwnDistribution,
  mapCoOwnExecution,
  mapCoOwnExecutionToActivity,
  mapCoOwnOrder,
  mapCoOwnOrderBook,
  mapCoOwnPortfolioHolding,
  mapCoOwnPriceAlert,
  mapCoOwnRecourse,
  type CoOwnBuyoutOfferApi,
  type CoOwnCorporateActionApi,
  type CoOwnDistributionApi,
  type CoOwnExecutionApi,
  type CoOwnOrderBookResponseApi,
  type CoOwnPortfolioHoldingApi,
  type CoOwnPriceAlertApi,
  type CoOwnRecourseApi,
  type MarketCoOwnAssetApi,
  type MarketCoOwnOrderApi,
} from '../mappers';
import type {
  ActivityEvent,
  CoOwnAsset,
  CoOwnBuyoutOffer,
  CoOwnDistributionAggregate,
  CoOwnDripEnrollment,
  CoOwnEligibility,
  CoOwnIssueCategory,
  CoOwnOrder,
  CoOwnPosition,
  CoOwnRecourse,
  CoOwnVerificationDemand,
  CorporateAction,
  Distribution,
  OrderBookSnapshot,
  RiskDisclosureDocument,
  StoredPriceAlert,
  TradeLedgerEntry,
} from '@/lib/contracts/coown';

function toQuery(params: Record<string, string | number | boolean | undefined | null>) {
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === false) continue;
    usp.set(k, String(v));
  }
  const s = usp.toString();
  return s ? `?${s}` : '';
}

/** GET /co-own/assets — wire params are `search` (title/jurisdiction
 *  ilike), `openOnly` (is_open filter), `issuerId`, `limit`, `sort`
 *  (server-side ordering; default 'volume'), and an opaque base64
 *  offset `cursor`. */
export async function fetchCoOwnAssets(
  params: {
    search?: string;
    category?: string;
    segment?: 'offerings' | 'trading';
    openOnly?: boolean;
    issuerId?: string;
    cursor?: string;
    limit?: number;
    sort?: 'volume' | 'price_asc' | 'price_desc' | 'newest' | 'movers';
    priceInterval?: CoOwnWindowInterval;
  } = {},
  signal?: AbortSignal,
): Promise<{ items: CoOwnAsset[]; nextCursor: string | null; windowMetrics?:CoOwnWindowMetricsPage }> {
  const payload = parseCoOwnAssetPageResponse<MarketCoOwnAssetApi>(await fetchJson<unknown>(`/co-own/assets${toQuery(params)}`, undefined, { signal }));
  const wireItems=payload.items;
  const windowMetrics=params.priceInterval
    ? assertCoOwnWindowCoverage(payload.windowMetrics,wireItems.map((item)=>item.id),params.priceInterval)
    : payload.windowMetrics===undefined?undefined:parseCoOwnWindowMetricsPage(payload.windowMetrics);
  return {
    items: (payload.items ?? payload.assets ?? []).map(mapCoOwnAsset),
    nextCursor: payload.nextCursor,
    ...(windowMetrics?{windowMetrics}:{}),
  };
}

export async function fetchCoOwnAsset(
  assetId: string,
  signal?: AbortSignal,
): Promise<CoOwnAsset | null> {
  // The detail route returns { ok, item }; `asset` is a legacy alias kept
  // for older deployments.
  const payload = parseCoOwnAssetDetailResponse<MarketCoOwnAssetApi>(await fetchJson<unknown>(
    `/co-own/assets/${encodeURIComponent(assetId)}`,
    undefined,
    { signal },
  ));
  const item = payload.item;
  return mapCoOwnAsset(item);
}

/** Wire shape of GET /co-own/assets/by-listing/:listingId — the lightweight
 *  summary native renders as a "Buy shares" section on the listing detail
 *  screen (frontend/src/services/marketApi.ts:1717). */
export interface CoOwnAssetListingSummary {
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

/** Listing → co-own asset bridge. A 404 is the honest "this listing is not
 *  fractionalised" answer, so it maps to null rather than an error. */
export async function fetchCoOwnAssetByListing(
  listingId: string,
  signal?: AbortSignal,
): Promise<CoOwnAssetListingSummary | null> {
  try {
    const payload = await fetchJson<{ ok: boolean; asset?: CoOwnAssetListingSummary }>(
      `/co-own/assets/by-listing/${encodeURIComponent(listingId)}`,
      undefined,
      { signal },
    );
    return payload.ok && payload.asset ? payload.asset : null;
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return null;
    throw error;
  }
}

// ── Watchlist — server-backed star set (the coown_watchlist table).
// All three routes are auth-required (401 unauthenticated — callers gate
// on the session user), and list rows carry the identical asset payload
// GET /co-own/assets emits. Mirrors frontend/src/services/marketApi.ts.

/** GET /co-own/watchlist — the session's starred markets, newest star
 *  first (ORDER BY w.created_at DESC). */
export async function fetchCoOwnWatchlist(
  options: { limit?: number; search?: string; category?: string; sort?: 'volume' | 'price_asc' | 'price_desc' | 'newest' | 'movers' } = {},
  signal?: AbortSignal,
): Promise<CoOwnAsset[]> {
  const items = new Map<string, CoOwnAsset>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const payload = await fetchJson<{ ok?: boolean; items?: MarketCoOwnAssetApi[]; nextCursor?: string | null }>(
      `/co-own/watchlist${toQuery({ ...options, limit: options.limit ?? 200, cursor })}`,
      undefined, { signal },
    );
    for (const row of payload.items ?? []) {
      const asset = mapCoOwnAsset(row);
      items.set(asset.id, asset);
    }
    cursor = payload.nextCursor ?? undefined;
    if (cursor && cursors.has(cursor)) throw new Error('Watchlist pagination did not advance');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return [...items.values()];
}

/** POST /co-own/watchlist {assetId} — idempotent add (the insert is
 *  ON CONFLICT DO NOTHING); the route 404s an unknown assetId. */
export async function addToCoOwnWatchlist(assetId: string): Promise<void> {
  await fetchJson<{ ok: true }>('/co-own/watchlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assetId }),
  });
}

/** DELETE /co-own/watchlist/:assetId — idempotent; deleting an
 *  unwatched row is a no-op, not an error. */
export async function removeFromCoOwnWatchlist(assetId: string): Promise<void> {
  await fetchJson<{ ok: true }>(
    `/co-own/watchlist/${encodeURIComponent(assetId)}`,
    { method: 'DELETE' },
  );
}

export async function fetchCoOwnPortfolio(
  signal?: AbortSignal,
): Promise<{ positions: CoOwnPosition[]; partial: boolean }> {
  const payload = await fetchJson<{
    ok: true;
    holdings?: CoOwnPortfolioHoldingApi[];
    partial?: boolean;
  }>('/co-own/portfolio', undefined, { signal });
  return {
    positions: (payload.holdings ?? []).map(mapCoOwnPortfolioHolding),
    partial: payload.partial ?? false,
  };
}

export async function fetchCoOwnOrderBook(
  assetId: string,
  signal?: AbortSignal,
): Promise<OrderBookSnapshot> {
  const payload = await fetchJson<CoOwnOrderBookResponseApi>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orderbook`,
    undefined,
    { signal },
  );
  return mapCoOwnOrderBook(assetId, payload);
}

/** GET /co-own/assets/:id/executions — the public per-asset tape, read
 *  straight off coOwn_trades. There is no separate /trades route: this
 *  endpoint IS the trade ledger. The wire deliberately carries no
 *  aggressor side (a print is a match between both sides) but does emit
 *  settlementStatus/failureReason/recoveryAction, which the mapper keeps
 *  so a failed or reversed print never renders as money that moved. */
async function fetchCoOwnExecutionsApi(
  assetId: string,
  limit: number,
  signal?: AbortSignal,
): Promise<CoOwnExecutionApi[]> {
  const payload = await fetchJson<{ ok?: boolean; items?: CoOwnExecutionApi[] }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/executions${toQuery({ limit })}`,
    undefined,
    { signal },
  );
  return payload.items ?? [];
}

export async function fetchCoOwnExecutions(
  assetId: string,
  limit = 50,
  signal?: AbortSignal,
): Promise<TradeLedgerEntry[]> {
  return (await fetchCoOwnExecutionsApi(assetId, limit, signal)).map(
    mapCoOwnExecution,
  );
}

export async function fetchCoOwnActivity(
  assetId: string,
  signal?: AbortSignal,
): Promise<ActivityEvent[]> {
  // The activity feed for one asset is its public trade tape — the
  // executions read carries no aggressor side, so every live print maps
  // to an honest 'trade' event rather than a fabricated buy/sell.
  const items = await fetchCoOwnExecutionsApi(assetId, 50, signal);
  return items.map(mapCoOwnExecutionToActivity);
}

export interface CoOwnDistributionsPage {
  scope: 'user' | 'asset_aggregates';
  items: Distribution[];
  nextCursor: string | null;
  /** Public per-asset aggregates — populated for anonymous callers in
   *  place of per-recipient rows; empty for authenticated reads. */
  aggregates: CoOwnDistributionAggregate[];
}

export interface CoOwnTaxDocument {
  taxYear: string;
  startDate: string;
  endDate: string;
  timezone:'Europe/London';
  currency: 'GBP';
  // C9: fee transparency + reinvest_failed visibility — optional so a
  // pre-migration backend payload still parses; absent reads as zero.
  summary: {
    totalPurchasesGbpMinor: number; totalSalesGbpMinor: number; totalDistributionsGbpMinor: number; realizedPnlGbpMinor: number;
    totalPurchaseFeesGbpMinor?: number; totalSaleFeesGbpMinor?: number; totalReinvestFailedGbpMinor?: number;
  };
  purchases: Array<{ assetId: string; totalGbpMinor: number; units: number; executionCount: number; feesGbpMinor?: number }>;
  sales: Array<{ assetId: string; totalGbpMinor: number; units: number; executionCount: number; feesGbpMinor?: number }>;
  distributions: Array<{ assetId: string; totalGbpMinor: number; count: number; reinvestFailedGbpMinor?: number; reinvestFailedCount?: number }>;
  generatedAt: string;
}

export async function fetchCoOwnTaxDocument(taxYear?: string, signal?: AbortSignal): Promise<CoOwnTaxDocument> {
  const payload = await fetchJson<{ ok?: boolean; taxDocument?: CoOwnTaxDocument }>(
    `/users/me/co-own/tax-documents${toQuery({ taxYear })}`,
    undefined,
    { signal },
  );
  if (!payload.ok || !payload.taxDocument || payload.taxDocument.currency !== 'GBP' || payload.taxDocument.timezone!=='Europe/London') {
    throw new Error('Co-Own statement response is invalid');
  }
  return payload.taxDocument;
}

export interface CoOwnRecurringOrder {
  id: string; assetId: string; side: 'buy'; unitsPerExecution: number;
  frequency: 'weekly' | 'biweekly' | 'monthly'; nextExecutionAt: string;
  maxPriceGbpMinor: number | null; active: boolean; executionsCount: number; createdAt: string;
  lastExecutionStatus?: 'executed' | 'failed' | null; lastExecutionAt?: string | null;
  lastExecutionError?: string | null; lastOrderId?: string | null;
}

export async function fetchCoOwnRecurringOrders(signal?: AbortSignal): Promise<CoOwnRecurringOrder[]> {
  const payload = await fetchJson<{ ok?: boolean; orders?: CoOwnRecurringOrder[] }>('/co-own/recurring-orders', undefined, { signal });
  if (!payload.ok || !Array.isArray(payload.orders)) throw new Error('Recurring order response is invalid');
  return payload.orders;
}

export async function createCoOwnRecurringOrder(input: { assetId: string; unitsPerExecution: number; frequency: CoOwnRecurringOrder['frequency']; maxPriceGbpMinor?: number }): Promise<CoOwnRecurringOrder> {
  const payload = await fetchJson<{ ok?: boolean; order?: CoOwnRecurringOrder }>('/co-own/recurring-orders', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  if (!payload.ok || !payload.order?.id) throw new Error('Recurring order was not created');
  return payload.order;
}

export async function cancelCoOwnRecurringOrder(id: string): Promise<void> {
  const payload = await fetchJson<{ ok?: boolean }>(`/co-own/recurring-orders/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!payload.ok) throw new Error('Recurring order was not cancelled');
}

export async function fetchCoOwnDistributions(
  assetId?: string,
  signal?: AbortSignal,
  options: { cursor?: string; limit?: number } = {},
): Promise<CoOwnDistributionsPage> {
  const payload = await fetchJson<{
    ok?: boolean;
    scope?: 'user' | 'asset_aggregates';
    items?: CoOwnDistributionApi[];
    nextCursor?: string | null;
    aggregates?: Array<{
      assetId: string;
      totalDistributedGbpMinor: number;
      distributionCount: number;
      latestPerUnitGbpMinor: number | null;
      latestDistributionAt: string | null;
    }>;
  }>(
    `/co-own/distributions${toQuery({ assetId, cursor: options.cursor, limit: options.limit })}`,
    undefined,
    { signal },
  );
  return {
    scope: payload.scope ?? 'user',
    items: (payload.items ?? []).map(mapCoOwnDistribution),
    nextCursor: payload.nextCursor ?? null,
    aggregates: (payload.aggregates ?? []).map((a) => ({
      assetId: a.assetId,
      totalDistributedGbp: a.totalDistributedGbpMinor / 100,
      distributionCount: a.distributionCount,
      latestPerUnitGbp: a.latestPerUnitGbpMinor == null ? null : a.latestPerUnitGbpMinor / 100,
      latestDistributionAt: a.latestDistributionAt,
    })),
  };
}

export async function fetchCoOwnCorporateActions(
  assetId?: string,
  signal?: AbortSignal,
): Promise<CorporateAction[]> {
  // The wire carries votingDeadline; the shared mapper's closesAt chain
  // (payableDate → recordDate → exDate → createdAt) predates it. For a
  // governance action the vote deadline IS the close that gates voting —
  // prefer it so an open action never reads as closed early.
  const payload = await fetchJson<{
    ok?: boolean;
    items?: Array<CoOwnCorporateActionApi & { votingDeadline?: string | null }>;
  }>(`/co-own/corporate-actions${toQuery({ assetId })}`, undefined, { signal });
  return (payload.items ?? []).map((item) => {
    const mapped = mapCoOwnCorporateAction(item);
    return item.votingDeadline ? { ...mapped, closesAt: item.votingDeadline } : mapped;
  });
}

// ── Governance votes ─────────────────────────────────────────────────
// Mirrors frontend/src/services/marketApi.ts — the votes endpoint is the
// authoritative tally + the viewer's vote + server-computed eligibility.

export interface GovernanceVoteSummary {
  vote: 'for' | 'against' | 'abstain';
  votingPowerUnits: number;
  voteCount: number;
}

export interface GovernanceVoteEligibility {
  eligible: boolean;
  /** Human-readable reason for ineligibility (empty when eligible). */
  reason: string;
  votingPowerUnits: number;
  recordDate: string | null;
  status: string;
}

export interface GovernanceVoteResult {
  summary: GovernanceVoteSummary[];
  totalVotingPower: number;
  myVote: 'for' | 'against' | 'abstain' | null;
  eligibility?: GovernanceVoteEligibility;
}

export async function fetchGovernanceVotes(
  actionId: string,
  signal?: AbortSignal,
): Promise<GovernanceVoteResult> {
  const payload = await fetchJson<{ ok?: boolean } & Partial<GovernanceVoteResult>>(
    `/co-own/corporate-actions/${encodeURIComponent(actionId)}/votes`,
    undefined,
    { signal },
  );
  return {
    summary: payload.summary ?? [],
    totalVotingPower: payload.totalVotingPower ?? 0,
    myVote: payload.myVote ?? null,
    eligibility: payload.eligibility,
  };
}

export async function castGovernanceVote(
  actionId: string,
  input: { assetId: string; vote: 'for' | 'against' | 'abstain'; rationale?: string },
): Promise<{ actionId: string; vote: string; votingPowerUnits: number; createdAt: string }> {
  const payload = await fetchJson<{
    ok: true;
    vote: { actionId: string; vote: string; votingPowerUnits: number; createdAt: string };
  }>(`/co-own/corporate-actions/${encodeURIComponent(actionId)}/vote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return payload.vote;
}

export interface PriceCandleApi {
  timestamp: string;
  openGbpMinor: number;
  highGbpMinor: number;
  lowGbpMinor: number;
  closeGbpMinor: number;
  volumeUnits: number;
  tradeCount: number;
}

export async function fetchCoOwnPriceHistory(
  assetId: string,
  options: { interval?: '1h' | '4h' | '1d' | '1w'; limit?: number } = {},
  signal?: AbortSignal,
): Promise<{ interval: string; candles: PriceCandleApi[] }> {
  const payload = await fetchJson<{ ok: true; interval: string; candles: PriceCandleApi[] }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/price-history${toQuery({
      interval: options.interval,
      limit: options.limit,
    })}`,
    undefined,
    { signal },
  );
  return { interval: payload.interval, candles: payload.candles ?? [] };
}

/** The wire carries `timeInForce` ('GFD' | 'GTC90'); the web contract
 *  stores it as `OrderDuration`. Mapped here so mappers stay untouched. */
function withDuration(
  order: CoOwnOrder,
  wire: { timeInForce?: 'GFD' | 'GTC90' | null },
): CoOwnOrder {
  const duration =
    wire.timeInForce === 'GFD' ? 'day' : wire.timeInForce === 'GTC90' ? 'gtc' : undefined;
  return duration ? { ...order, duration } : order;
}

/** The viewer's complete open/partially-filled order book — one
 *  owner-scoped aggregate read (GET /co-own/my-orders), not a per-asset
 *  fan-out, so a resting order can never go missing on an asset the
 *  client didn't think to ask about. `assetTitle` rides the wire so
 *  rows need no second lookup. */
export async function fetchCoOwnMyOrders(
  signal?: AbortSignal,
): Promise<CoOwnOrder[]> {
  const payload = await fetchJson<{
    ok?: boolean;
    items?: Array<
      MarketCoOwnOrderApi & {
        assetTitle?: string | null;
        timeInForce?: 'GFD' | 'GTC90' | null;
      }
    >;
  }>('/co-own/my-orders', undefined, { signal });
  return (payload.items ?? []).map((o) => ({
    ...withDuration(mapCoOwnOrder(o), o),
    ...(o.assetTitle != null ? { assetTitle: o.assetTitle } : {}),
  }));
}

export async function fetchCoOwnBuyoutOffers(
  assetId: string,
  viewerId?: string,
  signal?: AbortSignal,
): Promise<CoOwnBuyoutOffer[]> {
  const payload = await fetchJson<{ ok?: boolean; items?: CoOwnBuyoutOfferApi[] }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/buyout-offers`,
    undefined,
    { signal },
  );
  return (payload.items ?? []).map((o) => mapCoOwnBuyoutOffer(o, viewerId));
}

// ── Order lifecycle — preview → reserve → commit ─────────────────────
// Web port of the mobile TradeScreen → TradeConfirmScreen flow
// (frontend/src/services/marketApi.ts:1959-2150, screens/TradeScreen.tsx,
// screens/TradeConfirmScreen.tsx). The ingest schema only accepts
// 'limit' | 'protected_market' — a bare 'market' is rejected — and every
// placement must carry reservationId from POST /orders/reserve, which
// holds the buyer's 1ZE (or the seller's units) for ~60s.

/** The wire command shared by preview, reserve and commit. `market` is
 *  deliberately absent — callers convert it to a bounded protected_market
 *  before this point. */
export interface CoOwnOrderCommand {
  userId: string;
  side: 'buy' | 'sell';
  units: number;
  orderType: 'limit' | 'protected_market';
  /** Required for limit orders; forbidden on protected_market. */
  limitPriceGbp?: number;
  /** Protection bound — required for protected_market buys. */
  maxPriceGbp?: number;
  /** Protection bound — required for protected_market sells. */
  minPriceGbp?: number;
}

/** POST /co-own/assets/:id/orders/preview — the server's non-binding
 *  estimate: fill walk, fee, total, and the per-notional eligibility
 *  verdict. `validUntil` (≈15s) bounds how long the numbers may be
 *  presented as the live quote. */
export interface CoOwnOrderPreview {
  assetId: string;
  side: 'buy' | 'sell';
  units: number;
  orderType: 'limit' | 'protected_market';
  limitPriceGbp: number | null;
  protectionPriceGbp: number | null;
  referencePriceGbp: number;
  orderPriceGbp: number;
  estimatedFill: {
    filledUnits: number;
    remainingUnits: number;
    avgFillPrice: number;
    worstPrice: number;
    grossNotional: number;
    slippageBeyondDepth: boolean;
  };
  fee: number;
  total: number;
  feeRate: number;
  availableUnits: number;
  totalUnits: number;
  eligibility: { allowed: boolean; code: string | null; message: string };
  binding: boolean;
  validUntil: string;
}

export async function previewCoOwnOrder(
  assetId: string,
  command: CoOwnOrderCommand,
): Promise<CoOwnOrderPreview> {
  const payload = await fetchJson<{ ok: true; preview: CoOwnOrderPreview }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/preview`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
  return payload.preview;
}

/** POST /co-own/assets/:id/orders/reserve — locks the order's full
 *  obligation (units × order price + fee, priced at the server's
 *  settlement quote for buys; units for sells) until `expiresAt`. */
export interface CoOwnOrderReservation {
  id: string;
  assetId: string;
  userId: string;
  side: 'buy' | 'sell';
  /** 1ZE milliunits held for a buy — the real max-reserved figure. */
  reserved1zeUnits: number;
  /** Units held for a sell. */
  reservedUnits: number;
  referencePriceGbp: number;
  estimatedTotalGbp: number;
  estimatedFeeGbp: number;
  expiresAt: string;
  status: 'active' | 'placed' | 'cancelled' | 'expired';
}

export async function reserveCoOwnOrder(
  assetId: string,
  command: CoOwnOrderCommand & { idempotencyKey: string },
): Promise<CoOwnOrderReservation> {
  const payload = await fetchJson<{ ok: true; reservation: CoOwnOrderReservation }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/reserve`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    },
  );
  return payload.reservation;
}

/** DELETE /co-own/assets/:id/orders/reserve/:reservationId — releases an
 *  unconsumed reservation (review abandoned, quote lapsed). Ownership is
 *  enforced by the auth token; a 404 just means it already released or
 *  expired — callers treat that as released. */
export async function releaseCoOwnReservation(
  assetId: string,
  reservationId: string,
): Promise<void> {
  await fetchJson(
    `/co-own/assets/${encodeURIComponent(assetId)}/orders/reserve/${encodeURIComponent(reservationId)}`,
    { method: 'DELETE' },
  );
}

/** Stable idempotency keys — one per order attempt, reused across retries
 *  so an ambiguous failure replays server-side instead of double-writing.
 *  The reserve and commit calls each carry their own key (the backend
 *  dedupes them independently). */
export function newCoOwnOrderAttemptKey(): string {
  return `web-coown-order-${crypto.randomUUID()}`;
}

export function newCoOwnReserveAttemptKey(): string {
  return `web-coown-reserve-${crypto.randomUUID()}`;
}

export async function placeCoOwnOrder(input: CoOwnOrderCommand & {
  assetId: string;
  /** From reserveCoOwnOrder — required; the placement validates it is
   *  active, unexpired, owned by userId and covers the obligation. */
  reservationId: string;
  /** Resting-order duration — GFD (day) or GTC90. */
  timeInForce?: 'GFD' | 'GTC90';
  /** Stable per order attempt — the server dedupes on
   *  (asset_id, actor_id, idempotency_key), so a retry after an
   *  ambiguous failure replays instead of double-placing (the backend
   *  also exposes GET .../orders/lookup-by-key/:key for reconciliation). */
  idempotencyKey: string;
}): Promise<{ order: CoOwnOrder; aml: { alertId: string; status: string } | null }> {
  const payload = await fetchJson<{
    ok: true;
    status?: string;
    order?: MarketCoOwnOrderApi & { timeInForce?: 'GFD' | 'GTC90' | null };
    /** Present when the fill tripped the AML monitor — the trade settled
     *  but is flagged for review; the UI must surface this verbatim. */
    aml?: { alertId: string; status: string } | null;
  }>(
    `/co-own/assets/${encodeURIComponent(input.assetId)}/orders`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: input.userId,
        side: input.side,
        orderType: input.orderType,
        units: input.units,
        limitPriceGbp: input.limitPriceGbp,
        maxPriceGbp: input.maxPriceGbp,
        minPriceGbp: input.minPriceGbp,
        reservationId: input.reservationId,
        timeInForce: input.timeInForce,
        idempotencyKey: input.idempotencyKey,
      }),
    },
  );
  // A 202 command acknowledgement carries no order — the write's outcome
  // is genuinely unknown until lookup-by-key settles it. Refuse to
  // fabricate an order row; the caller surfaces this verbatim.
  if (!payload.order) {
    throw new ApiRequestError(
      'The order was accepted but is still processing — check open orders before retrying.',
      202,
      { code: 'ORDER_STILL_PROCESSING' },
    );
  }
  return {
    order: withDuration(mapCoOwnOrder(payload.order), payload.order),
    aml: payload.aml ?? null,
  };
}

/** GET /co-own/assets/:assetId/orders/lookup-by-key/:idempotencyKey —
 *  unknown-result reconciliation. When a placement errors ambiguously
 *  (network cut, 202 ack) the idempotency key is the only safe way to
 *  learn whether the write landed:
 *    - 200 'acknowledged' — replays the stored response body (order inside)
 *    - everything else — 'processing': the repaired backend answers 200
 *      'processing' for an invisible order (the POST inserts its command
 *      and its order in ONE transaction behind the asset FOR UPDATE lock,
 *      so a still-committing order is invisible AND can still land), and
 *      a 404/5xx/drop says nothing conclusive either. The caller keeps
 *      its key and keeps polling.
 *  'safe_to_retry' remains in the union for shared-type compatibility
 *  only — no failure mode emits it.
 *  (native reference: marketApi.ts lookupCoOwnOrderByIdempotencyKey). */
export type CoOwnOrderLookupResult =
  | { status: 'acknowledged'; order: CoOwnOrder; aml: { alertId: string; status: string } | null }
  | { status: 'processing' }
  | { status: 'safe_to_retry' };

export async function lookupCoOwnOrderByKey(
  assetId: string,
  idempotencyKey: string,
): Promise<CoOwnOrderLookupResult> {
  try {
    const payload = await fetchJson<{
      ok: boolean;
      status?: string;
      order?: MarketCoOwnOrderApi & { timeInForce?: 'GFD' | 'GTC90' | null };
      aml?: { alertId: string; status: string } | null;
    }>(
      `/co-own/assets/${encodeURIComponent(assetId)}/orders/lookup-by-key/${encodeURIComponent(idempotencyKey)}`,
    );
    // Acknowledge only a VISIBLE order — a 200 without one (the repaired
    // backend's 'processing' body) proves nothing.
    if (payload.order) {
      return {
        status: 'acknowledged',
        order: withDuration(mapCoOwnOrder(payload.order), payload.order),
        aml: payload.aml ?? null,
      };
    }
    return { status: 'processing' };
  } catch {
    // A 404 can race the order transaction's uncommitted command row
    // (inserted behind the asset FOR UPDATE lock); a 202, 5xx or dropped
    // connection is no answer either. Absence is never proof — every
    // failure keeps the caller polling with its key. Never
    // 'safe_to_retry', never a throw that reads as a refusal.
    return { status: 'processing' };
  }
}

/** Poll lookup-by-key until the write settles — acknowledged, or
 *  safe_to_retry, or the poll budget is spent (still 'processing').
 *  Short linear backoff; the caller decides how to surface each result. */
export async function reconcileCoOwnOrder(
  assetId: string,
  idempotencyKey: string,
  opts: { attempts?: number; delayMs?: number } = {},
): Promise<CoOwnOrderLookupResult> {
  const attempts = opts.attempts ?? 5;
  const delayMs = opts.delayMs ?? 1_200;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, delayMs));
    const result = await lookupCoOwnOrderByKey(assetId, idempotencyKey);
    if (result.status !== 'processing') return result;
  }
  return { status: 'processing' };
}

/** POST /co-own/assets/:assetId/orders/:orderId/cancel — the asset-scoped
 *  route (there is no /co-own/orders/:id/cancel). `userId` must match the
 *  authenticated session — the backend rejects a mismatch. */
export async function cancelCoOwnOrder(input: {
  assetId: string;
  orderId: string;
  userId: string;
}): Promise<{ filledUnits: number }> {
  const payload = await fetchJson<unknown>(
    `/co-own/assets/${encodeURIComponent(input.assetId)}/orders/${encodeURIComponent(input.orderId)}/cancel`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: input.userId }),
    },
  );
  try {
    return { filledUnits: parseCoOwnCancelResponse(payload, Number(input.orderId)).order.filledUnits };
  } catch {
    throw new ApiRequestError('Cancellation could not be confirmed.', undefined, { code: 'WRITE_RESULT_UNKNOWN' });
  }
}

// ── Buyout offers ────────────────────────────────────────────────────────────
// The create schema is strict ({bidderUserId, offerPriceGbp, targetUnits?,
// expiresInHours?, metadata?}) — no idempotencyKey on the wire — and the
// bidder must equal the authenticated user. Accept is likewise strict:
// {holderUserId, units, metadata?}.

export async function createBuyoutOffer(
  assetId: string,
  input: {
    bidderUserId: string;
    offerPriceGbp: number;
    /** Defaults server-side to every unit the bidder doesn't hold. */
    targetUnits?: number;
    /** Offer lifetime, 1–168h. The composer offers 24h. */
    expiresInHours?: number;
  },
): Promise<CoOwnBuyoutOffer> {
  const payload = await fetchJson<{ ok: true; offer: CoOwnBuyoutOfferApi }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/buyout-offers`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return mapCoOwnBuyoutOffer(payload.offer, input.bidderUserId);
}

/** Returns the server's post-acceptance tally — the real accepted units
 *  (the backend clamps to the remaining target) and the offer's status. */
export async function acceptBuyoutOffer(
  offerId: string,
  input: { holderUserId: string; units: number },
): Promise<{ acceptedUnits: number; status: string }> {
  const payload = await fetchJson<{
    ok: true;
    offer: CoOwnBuyoutOfferApi;
    accepted: { holderUserId: string; units: number };
  }>(
    `/co-own/buyout-offers/${encodeURIComponent(offerId)}/accept`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return { acceptedUnits: payload.accepted.units, status: payload.offer.status };
}

// ── Price alerts (server-persisted — mirrors the mobile contract) ──────
// Live mode: CRUD against /co-own/price-alerts so alerts survive devices
// and evaluate server-side. Fixture mode keeps the device-local store.

export async function fetchCoOwnPriceAlerts(
  signal?: AbortSignal,
): Promise<Array<StoredPriceAlert & { triggeredAt: string | null }>> {
  const payload = await fetchJson<{ ok: true; alerts?: CoOwnPriceAlertApi[] }>(
    '/co-own/price-alerts',
    undefined,
    { signal },
  );
  return (payload.alerts ?? []).map(mapCoOwnPriceAlert);
}

export async function createCoOwnPriceAlert(input: {
  assetId: string;
  direction: 'above' | 'below';
  targetPriceGbp: number;
}): Promise<void> {
  await fetchJson('/co-own/price-alerts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      assetId: input.assetId,
      condition: input.direction,
      targetPriceGbpMinor: Math.round(input.targetPriceGbp * 100),
    }),
  });
}

export async function setCoOwnPriceAlertActive(
  id: string,
  active: boolean,
): Promise<void> {
  await fetchJson(`/co-own/price-alerts/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ active }),
  });
}

export async function deleteCoOwnPriceAlert(id: string): Promise<void> {
  await fetchJson(`/co-own/price-alerts/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

// ── Recourse — the holder-protection dossier (authenticated read) ─────

export async function fetchCoOwnRecourse(
  assetId: string,
  signal?: AbortSignal,
): Promise<CoOwnRecourse> {
  const payload = await fetchJson<CoOwnRecourseApi & { ok: true }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/recourse`,
    undefined,
    { signal },
  );
  return mapCoOwnRecourse(assetId, payload);
}

// ── Recourse agreement — the signature that takes the asset live ──────
// POST /co-own/assets/:assetId/recourse-agreement — issuer-only, one
// agreement per asset (replays the active row on re-sign). The asset is
// created at 'preview' tier and promotes to 'listed' inside the same
// transaction as the signature — an unsigned asset cannot trade.

export interface CoOwnRecourseAgreementWire {
  id: string;
  sellerId: string;
  version: number;
  agreementUrl: string | null;
  signedAt: string;
  /** units × issuance price — the full personal-liability ceiling. */
  maxLiabilityGbp: number;
  personalGuarantee: boolean;
  status: 'active' | 'triggered' | 'settled' | 'disputed' | 'void';
  triggeredAt: string | null;
  triggeredReason: string | null;
  settledAt: string | null;
  settledAmountGbp: number | null;
}

export async function signCoOwnRecourseAgreement(
  assetId: string,
  options: { personalGuarantee?: boolean; agreementUrl?: string } = {},
): Promise<CoOwnRecourseAgreementWire> {
  const payload = await fetchJson<{ ok: true; agreement: CoOwnRecourseAgreementWire }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/recourse-agreement`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        agreementUrl: options.agreementUrl,
        personalGuarantee: options.personalGuarantee ?? true,
      }),
    },
    // Replays into the same UNIQUE(asset_id) row — safe to retry, but a
    // signature is a deliberate act; the caller locks the button instead.
    { maxRetries: 0 },
  );
  return payload.agreement;
}

// ── Policy — the versioned commerce limits the server enforces ────────

export type CoOwnPolicy = CoOwnPolicyContract;

/** GET /co-own/policy — server-published caps; the composer gates on
 *  these rather than a local constant so the enforced limit and the
 *  displayed limit can't drift apart. */
export async function fetchCoOwnPolicy(signal?: AbortSignal): Promise<CoOwnPolicy> {
  return parseCoOwnPolicyResponse(await fetchJson<unknown>(
    '/co-own/policy',
    undefined,
    { signal },
  ));
}

// ── Eligibility — the server's advisory pre-trade verdict ─────────────

export async function fetchCoOwnEligibility(
  assetId: string,
  signal?: AbortSignal,
): Promise<CoOwnEligibility> {
  const payload = await fetchJson<{
    ok: true;
    eligible: boolean;
    message?: string;
    reasonCodes?: string[];
  }>(`/co-own/eligibility/${encodeURIComponent(assetId)}`, undefined, { signal });
  return {
    eligible: payload.eligible,
    reason: payload.message ?? null,
    maxUnits: null,
    // The machine codes ride through — the recovery mapping (coownComplianceDenials)
    // keys off them, never the prose. Asset lifecycle codes stack ahead of
    // the compliance decision's code; the mapping resolves the precedence.
    reasonCodes: Array.isArray(payload.reasonCodes) ? payload.reasonCodes : null,
  };
}

// ── Issue reports — the asset-anchored case record ────────────────────

export async function reportCoOwnIssue(
  assetId: string,
  input: { category: CoOwnIssueCategory; description: string },
): Promise<{ id: string; status: string; createdAt: string }> {
  const payload = await fetchJson<{
    ok: true;
    issue: { id: string; status: string; createdAt: string };
  }>(`/co-own/assets/${encodeURIComponent(assetId)}/issues`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  return payload.issue;
}

// ── DRIP — dividend reinvestment enrolment per held asset ─────────────

export async function fetchDripEnrollments(
  signal?: AbortSignal,
): Promise<CoOwnDripEnrollment[]> {
  const payload = await fetchJson<{
    ok: true;
    enrollments?: Array<{ assetId: string; enrolled: boolean; enrolledAt: string | null }>;
  }>('/co-own/drip/enrollments', undefined, { signal });
  return (payload.enrollments ?? []).map((e) => ({
    assetId: e.assetId,
    enrolled: e.enrolled,
    enrolledAt: e.enrolledAt,
  }));
}

export async function setDripEnrollment(
  assetId: string,
  enrolled: boolean,
): Promise<void> {
  await fetchJson('/co-own/drip/enroll', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assetId, enrolled }),
  });
}

// ── Global market tape — one bounded read across every market ─────────
// Replaces the per-asset N+1 fan-out on /co-own/ledger in live mode.

export async function fetchCoOwnGlobalExecutions(
  limit = 100,
  signal?: AbortSignal,
): Promise<TradeLedgerEntry[]> {
  const payload = await fetchJson<{
    ok: true;
    items?: CoOwnExecutionApi[];
  }>(`/co-own/executions${toQuery({ limit })}`, undefined, { signal });
  return (payload.items ?? []).map(mapCoOwnExecution);
}

// ── Risk disclosure — the active legal document + the viewer's consent ─

/** Mirrors the server-side accept gate in POST /compliance/consents/accept:
 *  the document must be active, in effect, carry a public content URL and a
 *  full SHA-256 content hash (not a placeholder). Same predicate the native
 *  app applies before offering acknowledgement. */
function isConsentableDocument(
  doc: {
    isActive: boolean;
    contentUrl: string | null;
    contentHash: string | null;
    effectiveAt: string;
    retiredAt: string | null;
  },
  nowMs: number,
): boolean {
  if (!doc.isActive || !doc.contentUrl) return false;
  if (!doc.contentHash || !/^sha256:[a-f0-9]{64}$/i.test(doc.contentHash)) return false;
  if (/placeholder/i.test(doc.contentHash)) return false;
  const effectiveMs = Date.parse(doc.effectiveAt);
  if (Number.isFinite(effectiveMs) && effectiveMs > nowMs) return false;
  if (doc.retiredAt) {
    const retiredMs = Date.parse(doc.retiredAt);
    if (Number.isFinite(retiredMs) && retiredMs <= nowMs) return false;
  }
  return true;
}

export async function fetchActiveRiskDisclosure(
  signal?: AbortSignal,
): Promise<RiskDisclosureDocument | null> {
  const payload = await fetchJson<{
    ok: true;
    items?: Array<{
      id: string;
      version: string;
      title: string;
      contentUrl: string | null;
      contentHash: string | null;
      isActive: boolean;
      effectiveAt: string;
      retiredAt: string | null;
    }>;
  }>(
    `/compliance/consents/documents${toQuery({ docType: 'risk_disclosure', activeOnly: 'true', limit: 20 })}`,
    undefined,
    { signal },
  );
  const doc = (payload.items ?? []).find((d) =>
    isConsentableDocument(d, Date.now()),
  );
  if (!doc) return null;
  return {
    id: doc.id,
    version: doc.version,
    title: doc.title,
    contentUrl: doc.contentUrl,
    effectiveAt: doc.effectiveAt,
  };
}

/** The viewer's consent record for one document — null means unaccepted. */
export async function fetchUserConsent(
  userId: string,
  documentId: string,
  signal?: AbortSignal,
): Promise<{ accepted: boolean; acceptedAt: string | null } | null> {
  const payload = await fetchJson<{
    ok: true;
    items?: Array<{ documentId: string; accepted: boolean; acceptedAt: string }>;
  }>(`/compliance/consents/${encodeURIComponent(userId)}`, undefined, { signal });
  const row = payload.items?.find((i) => i.documentId === documentId);
  if (!row) return null;
  return { accepted: row.accepted, acceptedAt: row.acceptedAt };
}

export async function acceptRiskDisclosure(
  userId: string,
  documentId: string,
  evidence?: Record<string, unknown>,
): Promise<void> {
  await fetchJson('/compliance/consents/accept', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId,
      documentId,
      accepted: true,
      ...(evidence ? { evidence } : {}),
    }),
  });
}

// ── Trust actions — issuer appraisal refresh + holder demands ─────────
// backend/api/src/routes/coOwn.ts: POST .../trust/refresh-appraisal is
// issuer-only (403 otherwise; admins allowed) and POST
// .../verification-demand is holder-only (403 HOLDER_ONLY; the issuer
// 400s on their own asset). The surfaces hide both affordances when the
// viewer can't act — these calls assume the gate already applied.

/** The issuer files a fresh third-party appraisal. The valuation
 *  replaces the dossier figures and writes a public trust + market audit
 *  event — re-read the asset/diligence queries after success. */
export async function refreshCoOwnAppraisal(
  assetId: string,
  input: {
    appraisalValueGbp: number;
    appraisalValuer: string;
    appraisalNotes?: string;
  },
): Promise<{ refreshedAt: string }> {
  const payload = await fetchJson<{ ok: true; refreshedAt: string }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/trust/refresh-appraisal`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return { refreshedAt: payload.refreshedAt };
}

export type CoOwnVerificationDemandType =
  | 'authenticity'
  | 'possession'
  | 'condition'
  | 'inspection';

/** A unit holder demands the custodian prove the asset — the liable
 *  seller is notified and the deadline starts now. The wire also returns
 *  requestedBy/respondedAt/evidence fields; the recourse contract only
 *  carries the dossier-facing subset, so that's what we keep. */
export async function createCoOwnVerificationDemand(
  assetId: string,
  input: {
    demandType: CoOwnVerificationDemandType;
    /** 1–60 days; the server defaults to 14 when omitted. */
    deadlineDays?: number;
    notes?: string;
  },
): Promise<CoOwnVerificationDemand> {
  const payload = await fetchJson<{
    ok: true;
    demand: {
      id: number;
      demandType: string;
      deadline: string;
      status: string;
      inspectorVerdict: string | null;
      createdAt: string;
    };
  }>(
    `/co-own/assets/${encodeURIComponent(assetId)}/verification-demand`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    },
  );
  return payload.demand;
}
