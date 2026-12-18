import { fetchCoOwnAssetById, fetchCoOwnHoldings, type MarketCoOwnAsset, type MarketCoOwnHolding } from './marketApi';
import { fetchJson } from '../lib/apiClient';
import type { Listing } from '../domain';

// ── Portfolio DTO ──
// A joined position view model that the PortfolioScreen consumes.
// The screen must not contain raw market join logic.

export interface CoOwnPositionVM {
  assetId: string;
  listingId: string;
  issuerId: string;
  title: string;
  imageUrl: string | null;
  unitsOwned: number;
  totalUnits: number;
  ownershipPct: number;
  /** GBP unit price at the position mark basis. Null when the asset has no
   * mark at all (mark basis 'none') — an unpriced position is NOT £0.00. */
  unitPriceGbp: number | null;
  unitPriceStable: number | null;
  settlementMode: 'ONEZE';
  /** Current value — the same figure as markedValueGbp. Null when unpriced. */
  currentValueGbp: number | null;
  /** Marked value at the shared position-mark basis (last settled trade
   * when one exists, otherwise the reference price) — the SAME basis the
   * asset detail hero uses, so the two surfaces can never disagree (F06).
   * Null when the position has no mark — render "—"/"Unpriced", never £0.00. */
  markedValueGbp: number | null;
  /** Mark provenance — source, price, age, staleness. Feeds the
   * position card's inspectable mark row (F26).
   * U38: A reference price is NOT a bid/ask midpoint — use 'reference'
   * so the UI never implies a calculated mid. Freshness is null (unknown)
   * when the reference price carries no timestamp.
   * `price` is null when markBasis is 'none' — there is no mark at all. */
  mark?: {
    source: 'last' | 'reference';
    price: number | null;
    ageSeconds: number | null;
    isStale: boolean;
  };
  /** Executable proceeds from current bid depth, or null when there are no bids. */
  estimatedSaleProceedsGbp: number | null;
  saleDepthUnits: number;
  saleProceedsAsOf?: string;
  avgEntryPriceGbp: number;
  /** Realised P&L from the projection/holding — null when the backend does
   * not report it. Null is unknown, not £0.00: render "—" or omit. */
  realizedPnlGbp: number | null;
  /** Unrealised P&L — null when the position has no mark to value against. */
  unrealizedPnlGbp: number | null;
  availableUnits: number;
  sellableUnits: number;
  isOpen: boolean;
  status: 'open' | 'closed' | 'paused';
  createdAt: string;
  /** Asset category/class from linked listing — used for "By class" allocation. */
  category?: string;
  /** Position state split per spec 10 §3.3. Optional — fail closed (all settled) when backend doesn't expose. */
  positionState?: {
    settled: number;
    reservedForSale: number;
    pendingIn: number;
    pendingOut: number;
    outstandingUnits: number;
  };
  /** Settlement state for pending units per spec 10 §3.3. */
  settlementState?: 'settling' | 'settled';
  /** Wave 10/11: ISO date when the position lockup / holding period
   * ends. Null when no lockup applies. */
  lockupEndDate?: string | null;
}

export interface CoOwnPortfolioSummary {
  /** Sum of marked values across PRICED positions only — unpriced
   * positions are excluded (their value is unknown, not £0). */
  totalValueGbp: number;
  totalUnits: number;
  /** Sum of unrealised P&L across positions that report it — null when no
   * position carries an unrealised figure (nothing priced / not reported). */
  totalUnrealizedGbp: number | null;
  /** Sum of realised P&L across positions that report it — null when the
   * backend reports realised for no position (unknown, not £0.00). */
  totalRealizedGbp: number | null;
  positionCount: number;
  /** Positions excluded from the value/P&L totals because they carry no
   * mark — surfaces should say the totals exclude them. */
  unpricedCount?: number;
  /** Lifetime distributions paid to the user, GBP — emitted by the backend
   * projection from real coown_distributions rows (absent on a partial
   * projection or the legacy adapter: the Distributions row stays hidden,
   * fail-closed, never a fabricated 0 that reads as "no distributions"). */
  totalDistributionsGbp?: number;
  /**
   * Phase 3 — permanently null until portfolio valuation HISTORY lands.
   * A "today's change" needs a prior-day mark to differ from; no
   * prior-day snapshot exists anywhere in the stack, so these fields stay
   * null and the summary card omits the row. Do NOT populate them from
   * the current mark (that would be £0.00 every day) or from any
   * intra-day delta the backend does not persist — a later wave owns the
   * valuation history these fields wait on.
   */
  todayChangeGbp?: number | null;
  todayChangePct?: number | null;
  todayChangeTimestamp?: string | null;
  /** Positions whose mark is older than 24h — derived from the per-position
   * mark age, computable on every adapter. */
  staleMarkCount?: number;
}

export interface CoOwnPortfolioResult {
  positions: CoOwnPositionVM[];
  summary: CoOwnPortfolioSummary;
  /** True when one or more asset detail fetches failed. The positions
   * array still contains successfully-fetched positions; totals may be
   * incomplete. The screen should surface a warning banner. */
  partial?: boolean;
  /** Asset IDs that failed to fetch when `partial` is true. */
  failedAssetIds?: string[];
  /** Number of holdings fetched from the backend (may differ from positions.length if asset details failed). */
  holdingsCount?: number;
}

// ── Service adapter ──
// Fetches the user's holdings first, then resolves only the asset details
// for assets the user actually holds. The screen consumes this typed
// contract, not raw market data.

const EMPTY_SUMMARY: CoOwnPortfolioSummary = {
  totalValueGbp: 0,
  totalUnits: 0,
  totalUnrealizedGbp: null,
  totalRealizedGbp: null,
  positionCount: 0,
};

/**
 * Shared summary builder — both adapters (projection + legacy) must total
 * identically. Unpriced positions (no mark) are excluded from value and
 * P&L totals and counted in `unpricedCount`; a null P&L field is never
 * coerced into the sums — a total is null when no position reports it.
 *
 * `staleMarkCount` is derived here (both adapters carry the per-position
 * mark age), and `totalDistributionsGbp` rides in from the backend
 * projection only — the legacy N+1 adapter has no distribution data, so
 * the field stays absent there and the Distributions row stays hidden.
 */
function buildPortfolioSummary(
  positions: CoOwnPositionVM[],
  extras?: { totalDistributionsGbp?: number }
): CoOwnPortfolioSummary {
  let totalValueGbp = 0;
  let totalUnits = 0;
  let totalUnrealizedGbp = 0;
  let totalRealizedGbp = 0;
  let hasUnrealized = false;
  let hasRealized = false;
  let unpricedCount = 0;
  let staleMarkCount = 0;

  for (const p of positions) {
    totalUnits += p.unitsOwned;
    if (p.markedValueGbp != null) {
      totalValueGbp += p.markedValueGbp;
    } else {
      unpricedCount += 1;
    }
    if (p.mark?.isStale === true) {
      staleMarkCount += 1;
    }
    if (p.unrealizedPnlGbp != null) {
      totalUnrealizedGbp += p.unrealizedPnlGbp;
      hasUnrealized = true;
    }
    if (p.realizedPnlGbp != null) {
      totalRealizedGbp += p.realizedPnlGbp;
      hasRealized = true;
    }
  }

  const distributions = extras?.totalDistributionsGbp;
  return {
    totalValueGbp,
    totalUnits,
    totalUnrealizedGbp: hasUnrealized ? totalUnrealizedGbp : null,
    totalRealizedGbp: hasRealized ? totalRealizedGbp : null,
    positionCount: positions.length,
    unpricedCount,
    staleMarkCount,
    // Fail-closed: only a finite, non-negative figure from the projection
    // is emitted — a malformed/absent value stays absent (row hidden),
    // never a coerced 0 that claims "no distributions".
    ...(distributions != null && Number.isFinite(distributions) && distributions >= 0
      ? { totalDistributionsGbp: distributions }
      : {}),
  };
}

// ── Backend portfolio projection (bounded single query) ──
// The backend now exposes `GET /co-own/portfolio` which returns every
// holding with its mark, provenance, sellable units and capabilities in
// one response — eliminating the N+1 fan-out the legacy adapter performs.
// The shape below mirrors the backend contract exactly; the mapper below
// projects it onto the existing `CoOwnPositionVM` so callers are unaffected.

type CoOwnPortfolioMarkBasis = 'last_trade' | 'reference' | 'offering' | 'none';

interface CoOwnPortfolioProjectionHolding {
  assetId: string;
  title: string;
  imageUrl: string | null;
  /** User's total holding units for this asset. */
  totalUnits: number;
  /** Units not reserved by open sell orders. */
  sellableUnits: number;
  unitPriceGbp: number | null;
  markBasis: CoOwnPortfolioMarkBasis;
  markTimestamp: string | null;
  markAgeSeconds: number | null;
  marketValueGbp: number | null;
  costBasisGbp: number;
  unrealisedPnlGbp: number | null;
  unpriced: boolean;
  /** Realised P&L for this holding — camelCase contract field.
   *  number | null: null means the backend does not know it (never 0). */
  realizedPnlGbp?: number | null;
  marketStatus: string;
  offeringStatus: string;
  bestBidGbp: number | null;
  bestAskGbp: number | null;
  bidDepthUnits: number;
  askDepthUnits: number;
  partialLiquidity: boolean;
  /** Wave 10/11: ISO date when the position lockup ends. Null when
   * no lockup applies. */
  lockupEndDate?: string | null;
}

interface CoOwnPortfolioProjectionResponse {
  ok: true;
  holdings: CoOwnPortfolioProjectionHolding[];
  partial: boolean;
  error?: string;
  /** Lifetime distributions paid to the user (GBP) — emitted by the
   * backend projection from real coown_distributions rows. Absent on the
   * partial path; a malformed value fails validation rather than becoming
   * a plausible total. */
  totalDistributionsGbp?: number;
}

function isFiniteMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Validate the wire payload before it becomes money shown as a position.
 * fetchJson's generic only describes the expected shape; it does not validate
 * the server response at runtime. A malformed/null mark must never turn into a
 * plausible portfolio value through arithmetic. */
function assertCoOwnPortfolioProjection(value: unknown): asserts value is CoOwnPortfolioProjectionResponse {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Portfolio projection returned an invalid response');
  }
  const response = value as Record<string, unknown>;
  if (response.ok !== true || typeof response.partial !== 'boolean' || !Array.isArray(response.holdings)) {
    throw new TypeError('Portfolio projection returned an invalid response');
  }
  // The distributions total is optional (absent on the partial path) but
  // when present it must be real money: a malformed figure must never
  // reach the summary as a plausible total.
  if (
    response.totalDistributionsGbp !== undefined
    && !(isFiniteMoney(response.totalDistributionsGbp) && response.totalDistributionsGbp >= 0)
  ) {
    throw new TypeError('Portfolio projection returned an invalid totalDistributionsGbp');
  }

  for (const entry of response.holdings) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TypeError('Portfolio projection returned an invalid holding');
    }
    const holding = entry as Record<string, unknown>;
    const nullableMoney = ['unitPriceGbp', 'marketValueGbp', 'unrealisedPnlGbp', 'realizedPnlGbp', 'bestBidGbp', 'bestAskGbp'];
    if (typeof holding.assetId !== 'string' || !holding.assetId || typeof holding.title !== 'string'
      || !(holding.imageUrl === null || typeof holding.imageUrl === 'string')
      || !['last_trade', 'reference', 'offering', 'none'].includes(String(holding.markBasis))
      || typeof holding.marketStatus !== 'string' || typeof holding.offeringStatus !== 'string'
      || typeof holding.partialLiquidity !== 'boolean') {
      throw new TypeError('Portfolio projection returned an invalid holding');
    }
    if (holding.unpriced !== (holding.markBasis === 'none')) {
      throw new TypeError('Portfolio projection returned inconsistent unpriced state');
    }
    for (const key of ['totalUnits', 'sellableUnits', 'costBasisGbp', 'bidDepthUnits', 'askDepthUnits']) {
      if (!isFiniteMoney(holding[key]) || (holding[key] as number) < 0) {
        throw new TypeError(`Portfolio projection returned an invalid ${key}`);
      }
    }
    for (const key of nullableMoney) {
      const amount = holding[key];
      if (key === 'realizedPnlGbp' && amount === undefined) continue;
      if (!(amount === null || isFiniteMoney(amount))) {
        throw new TypeError(`Portfolio projection returned an invalid ${key}`);
      }
    }
    // Prices and marked values cannot be negative in the backend's money
    // schema. P&L fields intentionally remain signed: a genuine loss is
    // negative and must survive to the portfolio summary.
    for (const key of ['unitPriceGbp', 'marketValueGbp', 'bestBidGbp', 'bestAskGbp']) {
      const amount = holding[key];
      if (amount !== null && (amount as number) < 0) {
        throw new TypeError(`Portfolio projection returned an invalid ${key}`);
      }
    }
    if (holding.markTimestamp !== null && typeof holding.markTimestamp !== 'string') {
      throw new TypeError('Portfolio projection returned an invalid mark timestamp');
    }
    if (holding.markAgeSeconds !== null && (!isFiniteMoney(holding.markAgeSeconds) || holding.markAgeSeconds < 0)) {
      throw new TypeError('Portfolio projection returned an invalid mark age');
    }
    if (holding.markBasis === 'none'
      && (holding.unitPriceGbp !== null || holding.marketValueGbp !== null || holding.unrealisedPnlGbp !== null)) {
      throw new TypeError('Unpriced portfolio holding contains a fabricated mark');
    }
    if (holding.markBasis !== 'none' && !isFiniteMoney(holding.unitPriceGbp)) {
      throw new TypeError('Priced portfolio holding is missing its mark');
    }
    if (holding.markBasis !== 'none'
      && (holding.marketValueGbp === null || holding.unrealisedPnlGbp === null)) {
      throw new TypeError('Priced portfolio holding is missing marked value or P&L');
    }
  }
}

/** Maps the backend projection mark-basis onto the VM's mark source.
 * 'last_trade' → 'last'; everything else collapses to 'reference' so the
 * UI never implies a calculated mid (U38). 'none' has no price and is
 * rendered as a reference mark with a null price by the caller. */
function mapMarkSource(basis: CoOwnPortfolioMarkBasis): 'last' | 'reference' {
  return basis === 'last_trade' ? 'last' : 'reference';
}

/**
 * Fetches the user's portfolio via the backend's bounded `GET /co-own/portfolio`
 * projection and maps it onto the existing `CoOwnPositionVM` shape.
 *
 * Unlike the legacy N+1 adapter, this performs a single network round-trip.
 * Fields the projection does not expose (asset total supply, listing link,
 * issuer id, stable unit price) are populated with honest
 * defaults so the VM contract is preserved without fabricating data:
 *   - `ownershipPct` is 0 because the projection does not expose asset total
 *     supply — never imply a percentage we cannot compute.
 *   - `listingId` / `issuerId` are empty strings (unknown, not fabricated).
 * Unpriced positions (markBasis 'none') keep null mark/value/P&L all the way
 * through — a missing mark is rendered as "—"/"Unpriced" downstream, never
 * coerced to £0.00 or folded into totals.
 *
 * Throws when the endpoint is unreachable or returns a non-OK payload so the
 * caller can fall back to the legacy adapter.
 */
export async function fetchCoOwnPortfolioProjection(userId: string): Promise<CoOwnPortfolioResult> {
  // The projection is authenticated; the user id is implicit in the session.
  // The path parameter is retained for the legacy caller signature only and
  // is not sent in the URL — the backend resolves the caller from the token.
  void userId;

  const payload: unknown = await fetchJson<unknown>('/co-own/portfolio');
  assertCoOwnPortfolioProjection(payload);

  const positions: CoOwnPositionVM[] = [];
  for (const h of payload.holdings) {
    // The projection's `totalUnits` is the user's holding units (not the
    // asset's total supply). Map it onto `unitsOwned`; the VM's `totalUnits`
    // (asset supply) is unknown from this endpoint, so ownershipPct is 0.
    const unitsOwned = Math.max(0, h.totalUnits);
    const sellableUnits = Math.max(0, Math.min(h.sellableUnits, unitsOwned));
    const reservedUnits = Math.max(0, unitsOwned - sellableUnits);

    // Money integrity (audit P0): a null projection mark stays null through
    // the VM. `?? 0` used to turn "no mark" into £0.00 and unrealised P&L
    // into −cost basis — the row then claimed a −100% loss that never
    // happened and the summary folded a fake £0 into the portfolio total.
    const markPrice = h.unitPriceGbp ?? null;
    const markSource = mapMarkSource(h.markBasis);
    const markAgeSeconds = h.markAgeSeconds ?? null;
    const markIsStale = markPrice != null && markAgeSeconds != null && markAgeSeconds > 24 * 60 * 60;

    const markedValueGbp = h.marketValueGbp ?? (markPrice != null ? unitsOwned * markPrice : null);
    const currentValueGbp = markedValueGbp;
    const avgEntryPriceGbp = unitsOwned > 0 ? h.costBasisGbp / unitsOwned : 0;
    const unrealizedPnlGbp =
      h.unrealisedPnlGbp ?? (markPrice != null ? (markPrice - avgEntryPriceGbp) * unitsOwned : null);
    // Realised P&L rides the same payload (number | null). Null = the
    // backend does not report it — never fabricated to 0.
    const realizedPnlGbp = h.realizedPnlGbp ?? null;

    // U39: sale proceeds must only count sellable units, never reserved.
    const effectiveSaleDepth = Math.max(0, Math.min(h.bidDepthUnits, sellableUnits));
    const effectiveSaleProceeds =
      h.bestBidGbp != null && effectiveSaleDepth > 0
        ? h.bestBidGbp * effectiveSaleDepth
        : null;

    const isOpen = h.marketStatus !== 'closed' && h.offeringStatus !== 'failed' && h.offeringStatus !== 'closed';
    // FRESH-05: a paused market/offering is not "Closed" — the position is
    // live but untradeable. Keep the paused status so rows, the action
    // sheet and detail surfaces can say so instead of mislabelling it.
    const isPaused = h.marketStatus === 'paused' || h.offeringStatus === 'paused';

    positions.push({
      assetId: h.assetId,
      listingId: '',
      issuerId: '',
      title: h.title,
      imageUrl: h.imageUrl,
      unitsOwned,
      // P1-2/P1-3: The projection endpoint does not expose the asset's total
      // supply, so we cannot populate totalUnits/outstandingUnits truthfully.
      // Setting them to unitsOwned would render "5 of 5 units · 0%" instead
      // of "5 of 1000 units · 0.5%" — a contract violation. Use 0 (unknown)
      // so CoOwnPositionCard fails closed (shows "—" or omits the ratio)
      // rather than fabricating a wrong denominator.
      totalUnits: 0,
      ownershipPct: 0,
      unitPriceGbp: markPrice,
      unitPriceStable: markPrice,
      settlementMode: 'ONEZE',
      currentValueGbp,
      markedValueGbp,
      mark: {
        source: markSource,
        price: markPrice,
        ageSeconds: markAgeSeconds,
        isStale: markIsStale,
      },
      estimatedSaleProceedsGbp: effectiveSaleProceeds,
      saleDepthUnits: effectiveSaleDepth,
      avgEntryPriceGbp,
      realizedPnlGbp,
      unrealizedPnlGbp,
      availableUnits: sellableUnits,
      sellableUnits: isOpen ? sellableUnits : 0,
      isOpen,
      status: isPaused ? 'paused' : isOpen ? 'open' : 'closed',
      createdAt: '',
      positionState: {
        settled: unitsOwned,
        reservedForSale: reservedUnits,
        pendingIn: 0,
        pendingOut: 0,
        outstandingUnits: 0,
      },
      settlementState: 'settled',
      lockupEndDate: h.lockupEndDate ?? null,
    });
  }

  const summary = buildPortfolioSummary(positions, {
    // Real rows behind the figure (backend projection); absent on a
    // partial projection — the Distributions row stays hidden, not £0.
    totalDistributionsGbp: payload.totalDistributionsGbp,
  });

  const partial = payload.partial === true;
  return {
    positions,
    summary,
    holdingsCount: payload.holdings.length,
    ...(partial ? { partial } : {}),
  };
}

/**
 * Fetches the user's Co-Own portfolio positions.
 *
 * Tries the bounded backend projection (`GET /co-own/portfolio`) first so
 * the common path is a single network round-trip. If that endpoint is
 * unavailable or errors, it gracefully degrades to the legacy N+1 adapter
 * (holdings → per-asset detail fan-out) so the user is never left without a
 * portfolio because of a projection outage.
 */
export async function fetchCoOwnPortfolioPositions(
  userId: string,
  listings?: Listing[],
): Promise<CoOwnPortfolioResult> {
  try {
    return await fetchCoOwnPortfolioProjection(userId);
  } catch (projectionError) {
    // Graceful degradation: the projection endpoint is unavailable (new
    // backend not rolled out, transient 5xx, or shape mismatch). Fall back
    // to the legacy N+1 adapter so the portfolio still renders. The error
    // is swallowed intentionally — the legacy path surfaces its own errors.
    if (__DEV__) {
      console.warn(
        '[coOwnPortfolio] projection endpoint failed — falling back to N+1 adapter:',
        projectionError instanceof Error ? projectionError.message : projectionError,
      );
    }
    return fetchCoOwnPortfolioPositionsLegacy(userId, listings);
  }
}

// ── Legacy N+1 adapter (fallback) ──
// Retained as the graceful-degradation path for when the bounded portfolio
// projection endpoint is unavailable. See `fetchCoOwnPortfolioPositions`
// above for the preferred single-query path.
async function fetchCoOwnPortfolioPositionsLegacy(
  userId: string,
  listings?: Listing[],
): Promise<CoOwnPortfolioResult> {
  // Fetch the user's holdings first. A holdings failure is materially
  // different from an empty portfolio — let the caller render a recoverable
  // error instead of implying that the user owns nothing.
  const holdings = await fetchCoOwnHoldings(userId);

  // No holdings → the user owns nothing. Don't fetch all assets at all.
  // This is the "zero holdings" case, distinct from a failed (unavailable)
  // holdings fetch which throws above.
  if (holdings.length === 0) {
    return { positions: [], summary: { ...EMPTY_SUMMARY }, holdingsCount: 0 };
  }

  const holdingMap = new Map<string, MarketCoOwnHolding>();
  for (const h of holdings) {
    holdingMap.set(h.assetId, h);
  }

  // U41 — Known limitation: one asset-detail request per holding (fan-out).
  // The API does not support a batch portfolio projection endpoint, so we
  // resolve each asset detail in parallel. This produces N requests for N
  // holdings. A single missing asset (e.g. delisted) is skipped rather
  // than failing the whole portfolio — the user still sees their other
  // positions and the screen surfaces a partial-totals warning.
  // Migration path: a backend portfolio projection returning mark, state
  // and available units in a single response would eliminate this fan-out.
  // Until then, partial totals are retained and surfaced via the `partial`
  // flag so the user is never misled by incomplete data.
  const assetResults = await Promise.allSettled(
    holdings.map((h) => fetchCoOwnAssetById(h.assetId)),
  );

  const positions: CoOwnPositionVM[] = [];
  const failedAssetIds: string[] = [];
  for (let i = 0; i < assetResults.length; i++) {
    const result = assetResults[i];
    if (result.status !== 'fulfilled') {
      // Track the asset ID that failed so the screen can warn the user
      // that totals may be incomplete.
      failedAssetIds.push(holdings[i].assetId);
      continue;
    }
    const asset = result.value;
    const h = holdingMap.get(asset.id);
    if (!h || h.unitsOwned <= 0) continue;

    const ownershipPct = asset.totalUnits > 0 ? Math.round((h.unitsOwned / asset.totalUnits) * 100 * 10) / 10 : 0;
    // Shared position-mark basis (F06): last settled trade when one
    // exists, otherwise the reference price — identical to the detail
    // screen's dominant price. Age and staleness ride with the mark.
    // U38: A reference price is NOT a bid/ask midpoint. Label it
    // 'reference' so the UI never implies a calculated mid. When the
    // reference price carries no timestamp, freshness is unknown
    // (ageSeconds = null) — never implied fresh.
    const snapshot = asset.marketSnapshot ?? null;
    const lastExecution = snapshot?.lastExecutionPriceGbp ?? null;
    const markPrice = lastExecution ?? asset.unitPriceGbp;
    const markSource: 'last' | 'reference' = lastExecution != null ? 'last' : 'reference';
    const markAgeSeconds = snapshot?.lastExecutionAt
      ? Math.max(0, Math.floor((Date.now() - new Date(snapshot.lastExecutionAt).getTime()) / 1000))
      : null;
    const markIsStale = markAgeSeconds != null && markAgeSeconds > 24 * 60 * 60;
    const markedValueGbp = h.unitsOwned * markPrice;
    const currentValueGbp = markedValueGbp;
    const unrealizedPnlGbp = (markPrice - h.avgEntryPriceGbp) * h.unitsOwned;
    const reservedUnits = Math.min(h.unitsOwned, Math.max(0, h.reservedUnits ?? 0));
    const sellableUnits = Math.max(0, h.unitsOwned - reservedUnits);

    // U39: Sale estimate must only count currently sellable units, not
    // reserved units or expired bids. The backend projection may include
    // reserved units in the bid-depth estimate — cap it client-side so
    // the user never sees proceeds for units they cannot sell.
    const rawSaleDepth = Math.max(0, h.saleDepthUnits ?? 0);
    const effectiveSaleDepth = Math.min(rawSaleDepth, sellableUnits);
    const rawSaleProceeds = h.estimatedSaleProceedsGbp ?? null;
    // If the backend's depth exceeds sellable units, scale proceeds
    // proportionally so the estimate reflects only sellable quantity.
    const effectiveSaleProceeds = rawSaleProceeds != null && rawSaleDepth > 0 && effectiveSaleDepth < rawSaleDepth
      ? rawSaleProceeds * (effectiveSaleDepth / rawSaleDepth)
      : rawSaleProceeds;

    // Image fallback hierarchy:
    // 1. asset.imageUrl (direct)
    // 2. linked listing cover image (listing.images[0])
    // 3. null → CoOwnPositionCard shows fallback graphic
    let resolvedImage = asset.imageUrl;
    let resolvedCategory: string | undefined;
    if (asset.listingId && listings) {
      const linkedListing = listings.find((l) => l.id === asset.listingId);
      if (linkedListing?.images?.length) {
        if (!resolvedImage) resolvedImage = linkedListing.images[0];
      }
      if (linkedListing?.category) {
        resolvedCategory = linkedListing.category;
      }
    }

    positions.push({
      assetId: asset.id,
      listingId: asset.listingId,
      issuerId: asset.issuerId,
      title: asset.title,
      imageUrl: resolvedImage,
      category: resolvedCategory,
      unitsOwned: h.unitsOwned,
      totalUnits: asset.totalUnits,
      ownershipPct,
      unitPriceGbp: asset.unitPriceGbp,
      unitPriceStable: asset.unitPriceStable,
      settlementMode: asset.settlementMode,
      currentValueGbp,
      markedValueGbp,
      mark: {
        source: markSource,
        price: markPrice,
        ageSeconds: markAgeSeconds,
        isStale: markIsStale,
      },
      estimatedSaleProceedsGbp: effectiveSaleProceeds,
      saleDepthUnits: effectiveSaleDepth,
      saleProceedsAsOf: h.saleProceedsAsOf,
      avgEntryPriceGbp: h.avgEntryPriceGbp,
      realizedPnlGbp: h.realizedPnlGbp,
      unrealizedPnlGbp,
      availableUnits: asset.availableUnits,
      sellableUnits: asset.isOpen ? sellableUnits : 0,
      isOpen: asset.isOpen,
      // FRESH-05: surface the paused market state instead of collapsing it
      // into open/closed — one status source of truth for row/sheet/detail.
      status:
        asset.marketStatus === 'paused' || (asset.offeringStatus as string | undefined) === 'paused'
          ? 'paused'
          : asset.isOpen ? 'open' : 'closed',
      createdAt: asset.createdAt,
      positionState: {
        settled: h.unitsOwned,
        reservedForSale: reservedUnits,
        pendingIn: 0,
        pendingOut: 0,
        outstandingUnits: asset.totalUnits,
      },
      settlementState: 'settled',
      lockupEndDate: asset.lockupEndDate ?? null,
    });
  }

  const summary = buildPortfolioSummary(positions);

  const partial = failedAssetIds.length > 0;
  return { positions, summary, holdingsCount: holdings.length, ...(partial ? { partial, failedAssetIds } : {}) };
}
