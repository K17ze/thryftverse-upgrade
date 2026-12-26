import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool } from 'pg';
import { z } from 'zod';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import {
  executeListingCommand,
  type ListingCommand,
} from '../lib/listingCommandService.js';
import {
  applyListingFieldPatch,
  listingEditPatchSchema,
} from '../lib/listingPatch.js';
import { isEffectivelyAway } from '../lib/sellerAway.js';
import { loadListingMedia, listingImageUrls } from '../lib/media/listingMediaProjection.js';
import { getActiveBumpsForListings } from '../lib/listingBumps.js';
import {
  PROGRAM_CRITERIA,
  evaluateSellerProgramQualification,
  getSellerMetrics,
  persistSellerMetrics,
  type ProgramQualification,
} from '../lib/sellerPerformance.js';
// The return-case state machine owns two things the hub must not re-derive:
// which statuses mean "the case is waiting on the seller", and when that
// response window closes. Importing them keeps one definition in the system —
// the hub cannot tell a seller they are caught up while a buyer is still
// waiting on them (routes/returns.ts:93-107, :185-215).
import {
  STEP_IN_WAITING_STATUSES,
  SELLER_RESPONSE_WINDOW_MS,
  computeStepInEligibility,
  // The hub does not derive this either. Whether a request for more evidence is still standing on
  // a case unanswered is the returns module's predicate (returnCaseEvidenceAskOpenSql), read on the
  // same row this queue ranks and counts, so the seller's hub and the seller's own returns ledger
  // describe one case the same way.
  returnCaseEvidenceAskOpenSql,
  type ReturnCaseStatus,
  type ReturnRemedy,
} from './returns.js';

type SellerHubRouteDependencies = {
  app: FastifyInstance;
  readDb: Pool;
  db: Pool;
};

// ── Table availability checks ──
// The seller hub aggregate spans multiple domains (listings, orders, offers,
// ledger, wallet, payout, trust). Not all tables may exist on every deployment.
// Each source reports its own freshness so the UI can label partial data
// truthfully rather than silently merging stale and fresh sources.
async function tableExists(pool: Pool, tableName: string): Promise<boolean> {
  try {
    const result = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = $1 AND table_schema = 'public')`,
      [tableName],
    );
    return Boolean(result.rows[0]?.exists);
  } catch {
    return false;
  }
}

// ── Types ──

interface SellerTask {
  id: string;
  type:
    | 'ship_order'
    | 'respond_offer'
    | 'respond_return_case'
    | 'listing_issue'
    | 'catalogue_awaiting'
    | 'verification_demand'
    | 'payout_hold';
  priority: 'critical' | 'high' | 'normal' | 'low';
  count: number;
  dueAt: string | null;
  consequence: { kind: 'money' | 'buyer' | 'trust' | 'listing'; amountGbp?: number } | null;
  actionRoute: string;
  /**
   * Optional deep-link params for the action route — emitted so a task tap
   * lands on the right scope (e.g. MyOrders seller/needs-action, the real
   * import batch) instead of the route's default surface.
   */
  actionParams?: Record<string, unknown>;
  actionLabel: string;
}

interface FreshnessEntry {
  asOf: string;
  state: 'fresh' | 'stale' | 'unavailable';
}

interface SellerOverviewV2 {
  schemaVersion: 2;
  generatedAt: string;
  freshness: Record<string, FreshnessEntry>;
  tasks: SellerTask[];
  topTask: SellerTask | null;
  taskSummary: Record<string, number>;
  /**
   * The seller's own open return cases — the concrete obligations behind the
   * `respond_return_case` task row, so a count is never the only thing a seller
   * is given. Sourced from return_cases joined to the order and the listing the
   * case was raised against, ordered by the response window that closes soonest.
   * `stepInEligibleAt` is produced by the returns module's own window function
   * (routes/returns.ts:191-199) — no consumer computes a response window.
   * Null when the source is unavailable (unknown); [] when the seller genuinely
   * has none. Capped at 10 deepest-stalled cases; the task count above this
   * array comes from SQL and is not its length.
   */
  returnCases: {
    returnCaseId: string;
    orderId: string;
    listingId: string;
    title: string;
    imageUrl: string | null;
    status: ReturnCaseStatus;
    /** What the buyer asked for. Null means they asked for the paid total. */
    requestedAmountGbp: number | null;
    /**
     * What the seller last offered, and its figure. Both are null until a remedy
     * is recorded on the case, and a replacement or a repair carries no figure -
     * so a row has no money to state rather than zero.
     *
     * These travel with the projection because once a remedy is agreed the figure
     * at stake is no longer what the buyer asked for: 'remedy_accepted' is still
     * counted as waiting on the seller here, and a queue that priced it on the
     * original request would state a number the case has already replaced. The
     * seller's queue and the buyer's ledger price the same case the same way
     * (frontend/src/utils/returnCase.ts: resolveReturnCaseClaim).
     */
    proposedRemedy: ReturnRemedy | null;
    remedyAmountGbp: number | null;
    orderTotalGbp: number;
    openedAt: string;
    stepInEligibleAt: string | null;
    /**
     * What this case records about the parcel that carries the item back.
     *
     * The queue asks a seller to confirm an item arrived, to inspect it, or to
     * answer a claim about it. A seller doing that is dealing with a delivery, and
     * the carrier and reference the buyer recorded are the only facts in the
     * record that say which delivery. Every buyer-side read of a case already
     * carries these columns (frontend/src/services/returnsApi.ts ReturnCase); the
     * hub was the one read that did not, so the seller's side could not state
     * what the buyer's side already states, and confirming an arrival meant
     * leaving the queue to find the tracking.
     *
     * A case with no parcel recorded carries nulls, and the row renders nothing:
     * a reference recorded on a case whose item has not been posted back is not a
     * parcel in motion (frontend/src/utils/returnCase.ts
     * describeReturnCaseShipment decides which verb each state permits).
     */
    returnCarrier: string | null;
    returnTrackingNumber: string | null;
    returnLabelUrl: string | null;
    /**
     * Whether a request for more evidence is standing on this case, unanswered.
     *
     * Computed by returnCaseEvidenceAskOpenSql on the same read that ranks this queue, so the
     * count above it and the rows below it are answering one question. It is not a party and it is
     * not a status: every status this queue holds is still the seller's to decide, and their
     * response window is still running. What it changes is what a row may honestly say — a case the
     * seller paused to wait for a photograph reads as that, rather than as a case quietly awaiting
     * a decision.
     */
    evidenceRequested: boolean;
  }[] | null;
  money: {
    currency: 'GBP';
    availableGbp: number;
    processingGbp: number;
    heldGbp: number;
    nextPayoutAt: string | null;
  } | null;
  inventory: {
    active: number;
    drafts: number;
    paused: number;
    sold: number;
    listedValueGbp: number;
  };
  businessPulse: {
    period: '30d';
    grossSalesGbp: number;
    refundsGbp: number;
    feesGbp: number;
    netSalesGbp: number;
    orders: number;
    completeness: 'complete' | 'partial';
    /** Net sales change vs the previous 30-day period (percentage points). Null when previous period had zero sales. */
    netSalesPrevPeriodPct: number | null;
    /** Order count change vs the previous 30-day period (percentage points). Null when previous period had zero orders. */
    ordersPrevPeriodPct: number | null;
  } | null;
  /**
   * Seller trust posture, projected from the backend-owned seller_trust row
   * (response_rate, ship_within_days, total_sales, positive_rating_pct).
   * Null when the seller has no trust row yet — the UI renders nothing
   * (fail-closed: no badge without a backend row). Individual signals may
   * still be null; the UI hides per-signal chips it cannot evidence.
   */
  trust: {
    responseRatePct: number | null;
    avgDispatchDays: number | null;
    totalSales: number;
    positiveRatingPct: number | null;
    /**
     * When the projection was last recomputed (seller_trust.calculated_at).
     * Null when unknown. The UI qualifies signals older than 36h as stale.
     */
    calculatedAt: string | null;
  } | null;
  /**
   * Near-winners: active listings with real 30-day view volume and zero
   * 30-day sales. Empty array means none found (not an error); null means
   * the interactions source is unavailable. Highest views first, max 4.
   */
  opportunities: {
    listingId: string;
    title: string;
    imageUrl: string | null;
    priceGbp: number | null;
    views30d: number;
  }[] | null;
  /**
   * Seller's own away state (users.holiday_mode + holiday_mode_until +
   * away_message), evaluated through the shared isEffectivelyAway
   * definition — the same predicate commerce gates use. `active` is only
   * true while the pause is effective; a past return date already expired
   * it. Null when the source row could not be read.
   */
  away: {
    active: boolean;
    until: string | null;
    message: string | null;
    /**
     * Return cases whose seller response window closed inside this declared
     * absence. Going away pauses new orders; it does not pause a claim a buyer
     * has already opened against a sold item, so a seller who set a return date
     * can come back to cases that have already passed them. Counted here, in one
     * place, because only the server holds both the absence interval
     * (holiday_mode_since / holiday_mode_until) and the case windows
     * (routes/returns.ts:191-199). Null when the return-case source could not be
     * read — unknown is not "nothing passed you"; 0 means the seller is away and
     * nothing has.
     */
    returnWindowsClosedWhileAway: number | null;
  } | null;
}

// ── Batch command types ──

type BatchCommand = 'pause' | 'resume' | 'delete' | 'edit';

interface BatchCommandItem {
  listingId: string;
  /** 'edit' command only — a ListingEditPatch field subset. */
  patch?: unknown;
}

interface BatchCommandResult {
  listingId: string;
  state: 'applied' | 'rejected' | 'conflict';
  newStatus?: string;
  reason?: string;
  currentStatus?: string;
  /** 'edit' command only — the field keys actually written. */
  appliedFields?: string[];
}

interface BatchCommandResponse {
  ok: boolean;
  batchId: string;
  idempotencyKey: string;
  state: 'complete' | 'partial';
  results: BatchCommandResult[];
  appliedCount: number;
  rejectedCount: number;
  conflictCount: number;
}

interface BatchJobRow {
  id: string;
  request_hash: string;
  status: string;
  applied_count: number;
  rejected_count: number;
  conflict_count: number;
  total_items: number;
}

/**
 * Postgres unique-violation (23505) — same contract as
 * routes/listingOffers.ts: a concurrent same-key submit committed first,
 * so the loser's INSERT is an idempotent replay, not a failure.
 */
function isUniqueViolation(error: unknown): boolean {
  return typeof error === 'object' && error !== null
    && (error as { code?: string }).code === '23505';
}

/**
 * Which reply windows close while the seller is away, expressed as a bound on
 * `return_cases.updated_at` instead of on each case's own deadline.
 *
 * A case becomes escalatable at `updated_at + SELLER_RESPONSE_WINDOW_MS`, the
 * window the returns module owns (routes/returns.ts:191-199). Asking which of
 * those instants fall inside a declared absence is the same question shifted
 * back by the window: `updated_at` between `holiday_mode_since - window` and
 * `min(now, holiday_mode_until) - window`. Doing the shift here, with the
 * window the returns module exports, is what keeps a second copy of the deadline
 * rule out of SQL — the query below only counts rows inside a range it is given.
 *
 * Returns null when the fact cannot be evidenced: holiday mode off or already
 * expired, no recorded start for the absence (a seller who went away before
 * holiday_mode_since was recorded), an unparseable declared date, or a recorded
 * start that post-dates the clock - a disagreement between two timestamps that
 * no honest count can be taken from. Null is a claim of ignorance, and the hub
 * then renders nothing about it.
 */
export function returnCaseWindowBoundsDuringAway(input: {
  awayActive: boolean;
  holidayModeSince: string | null;
  holidayModeUntil: string | null;
  now: Date;
}): { fromIso: string; toIso: string } | null {
  if (!input.awayActive) return null;
  const sinceMs = input.holidayModeSince === null ? Number.NaN : Date.parse(input.holidayModeSince);
  if (!Number.isFinite(sinceMs)) return null;
  // An absent return date is an open-ended pause, not an unknown one — the
  // seller said "away" with no date, and isEffectivelyAway treats that as
  // ongoing (lib/sellerAway.ts:46-56). Only a date that was published and
  // cannot be read is a defect, and only that one refuses the claim.
  const untilMs = input.holidayModeUntil === null
    ? Number.POSITIVE_INFINITY
    : Date.parse(input.holidayModeUntil);
  if (input.holidayModeUntil !== null && !Number.isFinite(untilMs)) return null;
  const from = sinceMs - SELLER_RESPONSE_WINDOW_MS;
  const to = Math.min(input.now.getTime(), untilMs) - SELLER_RESPONSE_WINDOW_MS;
  if (to < from) return null;
  return { fromIso: new Date(from).toISOString(), toIso: new Date(to).toISOString() };
}

export const registerSellerHubRoutes = ({ app, readDb, db }: SellerHubRouteDependencies) => {
  // ════════════════════════════════════════════════════════════════════════
  // GET /seller-hub/overview — canonical seller OS aggregate (v2)
  //
  // Per closure program 05_SELLER_HUB_AND_PROFILE_OS and Report 17:
  // no frontend approximation of financial KPIs, no 100-listing cap,
  // no false "all caught up" when order/offer sources are unchecked.
  //
  // This endpoint computes real money, tasks, and inventory from the
  // orders, listing_offers, listings, ledger_entries, payout_reserve_holds,
  // and seller_trust tables. Each source reports its own freshness so
  // the UI can label partial data truthfully.
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller-hub/overview', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;
    const generatedAt = new Date().toISOString();
    const freshness: Record<string, FreshnessEntry> = {};

    // ── Check table availability for freshness tracking ──
    const [
      ordersAvailable,
      offersAvailable,
      ledgerAvailable,
      payoutAvailable,
      trustAvailable,
      reserveHoldsAvailable,
      interactionsAvailable,
      importBatchesAvailable,
      verificationDemandsAvailable,
      returnCasesAvailable,
    ] = await Promise.all([
      tableExists(readDb, 'orders'),
      tableExists(readDb, 'listing_offers'),
      tableExists(readDb, 'ledger_entries'),
      tableExists(readDb, 'payout_accounts'),
      tableExists(readDb, 'seller_trust'),
      tableExists(readDb, 'payout_reserve_holds'),
      tableExists(readDb, 'interactions'),
      tableExists(readDb, 'catalog_import_batches'),
      tableExists(readDb, 'coown_verification_demands'),
      tableExists(readDb, 'return_cases'),
    ]);

    // ── Inventory counts (real, uncapped) ──
    // Per Report 17 P0: the old screen capped at 100 listings and derived
    // counts on-device. This aggregate counts ALL listings server-side.
    const inventoryResult = await readDb.query<{
      active: string;
      drafts: string;
      paused: string;
      sold: string;
      active_value: string | null;
    }>(
      `
      SELECT
        COUNT(*) FILTER (WHERE status = 'active') AS active,
        COUNT(*) FILTER (WHERE status = 'draft') AS drafts,
        COUNT(*) FILTER (WHERE status = 'paused') AS paused,
        COUNT(*) FILTER (WHERE status = 'sold') AS sold,
        COALESCE(SUM(price_gbp) FILTER (WHERE status = 'active'), 0) AS active_value
      FROM listings
      WHERE seller_id = $1 AND status != 'deleted'
    `,
      [sellerId],
    );
    const inventory = inventoryResult.rows[0] ?? { active: '0', drafts: '0', paused: '0', sold: '0', active_value: '0' };
    freshness.listings = { asOf: generatedAt, state: 'fresh' };

    // ── Seller trust (for ship_within_days) + holiday-mode window ──
    // holiday_mode_until/since feed the dispatch-deadline shift below: an
    // order paid while the seller is away is due max(paid_at, return date)
    // + handling days. Orders paid BEFORE the seller went away keep their
    // original paid_at + handling deadline — going away does not excuse
    // orders already sold (lib/sellerAway.ts).
    let shipWithinDays: number | null = null;
    let holidayModeUntil: string | null = null;
    let holidayModeSince: string | null = null;
    let awayActive = false;
    let away: SellerOverviewV2['away'] = null;
    if (trustAvailable) {
      try {
        const trustResult = await readDb.query<{
          ship_within_days: number | null;
          holiday_mode: boolean | null;
          holiday_mode_until: string | null;
          holiday_mode_since: string | null;
          away_message: string | null;
        }>(
          `SELECT st.ship_within_days, u.holiday_mode_until, u.holiday_mode_since,
                  u.holiday_mode, u.away_message
           FROM users u
           LEFT JOIN seller_trust st ON st.user_id = u.id
           WHERE u.id = $1 LIMIT 1`,
          [sellerId],
        );
        shipWithinDays = trustResult.rows[0]?.ship_within_days ?? null;
        holidayModeUntil = trustResult.rows[0]?.holiday_mode_until ?? null;
        holidayModeSince = trustResult.rows[0]?.holiday_mode_since ?? null;
        // Same effective-away predicate the commerce gates use (lib/
        // sellerAway.ts) — a past return date already expired the pause, so
        // the hub never shows a stale away row. until/message are only
        // meaningful while away is active (mirrors fetchSellerAwayState).
        awayActive = isEffectivelyAway(
          trustResult.rows[0]?.holiday_mode,
          holidayModeUntil,
        );
        away = {
          active: awayActive,
          until: awayActive ? holidayModeUntil : null,
          message: awayActive ? (trustResult.rows[0]?.away_message ?? null) : null,
          // Filled further down, once the case rows themselves have been read:
          // the count needs the case windows as well as the absence interval.
          // Left null when the case source is missing or fails.
          returnWindowsClosedWhileAway: null,
        };
        freshness.trust = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.trust = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.trust = { asOf: generatedAt, state: 'unavailable' };
    }

    // ── Build cross-domain tasks ──
    const tasks: SellerTask[] = [];

    // Task 1: Ship orders (paid, not yet shipped)
    // Per Report 17 P0: uses paid_at + ship_within_days as the real dispatch
    // deadline, NOT order creation timestamp. This is the contractual
    // handling-time deadline that actually costs trust if missed.
    if (ordersAvailable) {
      try {
        const shipOrdersResult = await readDb.query<{
          count: string;
          oldest_paid: string | null;
          overdue_count: string;
        }>(
          `
          SELECT
            COUNT(*) AS count,
            MIN(o.paid_at)::text AS oldest_paid,
            COUNT(*) FILTER (
              WHERE o.paid_at IS NOT NULL
                AND
                -- Dispatch base: the return date only rebases an order that
                -- was paid inside the away window (since <= paid_at <=
                -- until). A NULL since (rows predating migration 293)
                -- counts as "away since before the payment". Orders paid
                -- before the seller left keep paid_at — the pause never
                -- excuses a deadline that was already running.
                CASE
                  WHEN u.holiday_mode_until IS NOT NULL
                       AND o.paid_at <= u.holiday_mode_until
                       AND (u.holiday_mode_since IS NULL
                            OR o.paid_at >= u.holiday_mode_since)
                  THEN u.holiday_mode_until
                  ELSE o.paid_at
                END
                + COALESCE(st.ship_within_days, 3) * INTERVAL '1 day' < NOW()
            ) AS overdue_count
          FROM orders o
          LEFT JOIN users u ON u.id = o.seller_id
          LEFT JOIN seller_trust st ON st.user_id = o.seller_id
          WHERE o.seller_id = $1 AND o.status = 'paid'
        `,
          [sellerId],
        );
        const shipCount = parseInt(shipOrdersResult.rows[0]?.count ?? '0', 10) || 0;
        const overdueCount = parseInt(shipOrdersResult.rows[0]?.overdue_count ?? '0', 10) || 0;
        const oldestPaid = shipOrdersResult.rows[0]?.oldest_paid ?? null;

        if (shipCount > 0) {
          // Compute the real dispatch deadline:
          //   return-date + handling when the oldest order was paid inside
          //   the away window; paid_at + handling otherwise. A seller away
          //   until R cannot ship before R — but an order paid before they
          //   left keeps its original deadline (going away does not excuse
          //   orders already sold). A NULL since (pre-migration anchor)
          //   counts as "away since before the payment".
          let dueAt: string | null = null;
          if (oldestPaid) {
            const handlingDays = shipWithinDays ?? 3;
            const paidDate = new Date(oldestPaid);
            const returnDate = holidayModeUntil ? new Date(holidayModeUntil) : null;
            const awaySince = holidayModeSince ? new Date(holidayModeSince) : null;
            const paidWhileAway = returnDate !== null
              && paidDate.getTime() <= returnDate.getTime()
              && (awaySince === null || paidDate.getTime() >= awaySince.getTime());
            const base = paidWhileAway && returnDate ? returnDate : paidDate;
            const due = new Date(base.getTime());
            due.setDate(due.getDate() + handlingDays);
            dueAt = due.toISOString();
          }

          tasks.push({
            id: `ship_order_${sellerId}`,
            type: 'ship_order',
            priority: overdueCount > 0 ? 'critical' : 'high',
            count: shipCount,
            dueAt,
            consequence: { kind: 'trust', amountGbp: undefined },
            actionRoute: 'MyOrders',
            // Deep-link into the seller-side "needs action" scope — the
            // default MyOrders surface mixes buying + selling on 'all'.
            actionParams: { tab: 'selling', classification: 'needs_action' },
            actionLabel: 'Ship orders',
          });
        }
        freshness.orders = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.orders = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.orders = { asOf: generatedAt, state: 'unavailable' };
    }

    // Task 2: Respond to offers (pending, not expired)
    if (offersAvailable) {
      try {
        const offersResult = await readDb.query<{
          count: string;
          nearest_expiry: string | null;
          total_offer_value: string | null;
        }>(
          `
          SELECT
            COUNT(*) AS count,
            MIN(expires_at)::text AS nearest_expiry,
            COALESCE(SUM(offer_price_gbp), 0)::text AS total_offer_value
          FROM listing_offers
          WHERE seller_id = $1 AND status = 'pending' AND expires_at > NOW()
        `,
          [sellerId],
        );
        const offerCount = parseInt(offersResult.rows[0]?.count ?? '0', 10) || 0;
        const nearestExpiry = offersResult.rows[0]?.nearest_expiry ?? null;
        const totalOfferValue = parseFloat(offersResult.rows[0]?.total_offer_value ?? '0') || 0;

        if (offerCount > 0) {
          tasks.push({
            id: `respond_offer_${sellerId}`,
            type: 'respond_offer',
            priority: 'high',
            count: offerCount,
            dueAt: nearestExpiry,
            consequence: { kind: 'money', amountGbp: totalOfferValue },
            // The Offers surface (received segment) is where a seller can
            // actually accept/decline/counter — not the unfiltered Inbox.
            actionRoute: 'Offers',
            actionLabel: 'Review offers',
          });
        }
        freshness.offers = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.offers = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.offers = { asOf: generatedAt, state: 'unavailable' };
    }

    // Task 3: Listing issues (active listings missing required fields)
    try {
      const listingIssuesResult = await readDb.query<{ count: string }>(
        `
        SELECT COUNT(*) AS count
        FROM listings
        WHERE seller_id = $1
          AND status = 'active'
          AND (title IS NULL OR title = '' OR price_gbp IS NULL OR price_gbp <= 0 OR image_url IS NULL)
      `,
        [sellerId],
      );
      const issueCount = parseInt(listingIssuesResult.rows[0]?.count ?? '0', 10) || 0;
      if (issueCount > 0) {
        tasks.push({
          id: `listing_issue_${sellerId}`,
          type: 'listing_issue',
          priority: 'normal',
          count: issueCount,
          dueAt: null,
          consequence: { kind: 'listing' },
          actionRoute: 'InventoryManagement',
          actionLabel: 'Fix listings',
        });
      }
    } catch {
      // Non-fatal — listings freshness already set
    }

    // Task 4: Payout reserve holds (money held, eligible for release)
    if (reserveHoldsAvailable) {
      try {
        const holdsResult = await readDb.query<{
          count: string;
          held_total: string | null;
          oldest_eligible: string | null;
        }>(
          `
          SELECT
            COUNT(*) AS count,
            COALESCE(SUM(held_amount_gbp), 0)::text AS held_total,
            MIN(release_eligible_at)::text AS oldest_eligible
          FROM payout_reserve_holds
          WHERE user_id = $1 AND released_at IS NULL AND release_eligible_at <= NOW()
        `,
          [sellerId],
        );
        const holdCount = parseInt(holdsResult.rows[0]?.count ?? '0', 10) || 0;
        const heldTotal = parseFloat(holdsResult.rows[0]?.held_total ?? '0') || 0;
        if (holdCount > 0) {
          tasks.push({
            id: `payout_hold_${sellerId}`,
            type: 'payout_hold',
            priority: 'low',
            count: holdCount,
            dueAt: null,
            consequence: { kind: 'money', amountGbp: heldTotal },
            actionRoute: 'Wallet',
            actionLabel: 'View holds',
          });
        }
        freshness.payout_holds = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.payout_holds = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.payout_holds = { asOf: generatedAt, state: 'unavailable' };
    }

    // Task 5: Catalogue import awaiting — a non-terminal import batch is
    // seller work (a paused pipeline, a batch needing review) that was
    // previously invisible on the hub. The task carries the OLDEST open
    // batch's real id so the tap lands on CatalogImportProgress directly.
    if (importBatchesAvailable) {
      try {
        const batchesResult = await readDb.query<{
          count: string;
          oldest_id: string | null;
          oldest_created: string | null;
          awaiting_seller_count: string;
        }>(
          `
          SELECT
            COUNT(*) AS count,
            (ARRAY_AGG(id ORDER BY created_at ASC))[1] AS oldest_id,
            MIN(created_at)::text AS oldest_created,
            COUNT(*) FILTER (WHERE status = 'awaiting_seller') AS awaiting_seller_count
          FROM catalog_import_batches
          WHERE user_id = $1 AND status NOT IN ('completed', 'cancelled')
        `,
          [sellerId],
        );
        const batchCount = parseInt(batchesResult.rows[0]?.count ?? '0', 10) || 0;
        const oldestBatchId = batchesResult.rows[0]?.oldest_id ?? null;
        const oldestCreated = batchesResult.rows[0]?.oldest_created ?? null;
        const awaitingSellerCount = parseInt(batchesResult.rows[0]?.awaiting_seller_count ?? '0', 10) || 0;

        if (batchCount > 0 && oldestBatchId) {
          // Priority by age: an open batch older than 7 days (or one the
          // saga explicitly parked on 'awaiting_seller') outranks routine
          // listing hygiene; a fresh in-flight batch stays quiet.
          const ageDays = oldestCreated
            ? (Date.now() - new Date(oldestCreated).getTime()) / (1000 * 60 * 60 * 24)
            : 0;
          tasks.push({
            id: `catalogue_awaiting_${oldestBatchId}`,
            type: 'catalogue_awaiting',
            priority: awaitingSellerCount > 0 || ageDays >= 7 ? 'high' : 'normal',
            count: batchCount,
            dueAt: null,
            consequence: { kind: 'listing' },
            actionRoute: 'CatalogImportProgress',
            actionParams: { batchId: oldestBatchId },
            actionLabel: 'Review import',
          });
        }
        freshness.catalog_imports = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.catalog_imports = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.catalog_imports = { asOf: generatedAt, state: 'unavailable' };
    }

    // Task 6: Verification demands — a pending coown_verification_demands
    // row is a legal-grade deadline: silence triggers recourse. Emit it as
    // a hub task so it surfaces outside notification routing. The liable
    // seller is the custodian on the asset's recourse agreement
    // (coown_recourse_agreements.seller_id — migration 101).
    if (verificationDemandsAvailable) {
      try {
        const demandsResult = await readDb.query<{
          count: string;
          nearest_deadline: string | null;
          overdue_count: string;
        }>(
          `
          SELECT
            COUNT(*) AS count,
            MIN(d.deadline)::text AS nearest_deadline,
            COUNT(*) FILTER (WHERE d.deadline < NOW()) AS overdue_count
          FROM coown_verification_demands d
          JOIN coown_recourse_agreements ra ON ra.asset_id = d.asset_id
          WHERE ra.seller_id = $1 AND d.status = 'pending'
        `,
          [sellerId],
        );
        const demandCount = parseInt(demandsResult.rows[0]?.count ?? '0', 10) || 0;
        const overdueDemands = parseInt(demandsResult.rows[0]?.overdue_count ?? '0', 10) || 0;
        // Normalise Postgres ::text output to ISO-8601 — the client's due
        // label parser only accepts a parseable date, and an invalid date
        // must degrade to no label rather than a thrown render.
        const nearestDeadlineRaw = demandsResult.rows[0]?.nearest_deadline ?? null;
        const nearestDeadlineDate = nearestDeadlineRaw ? new Date(nearestDeadlineRaw) : null;
        const nearestDeadline =
          nearestDeadlineDate && !Number.isNaN(nearestDeadlineDate.getTime())
            ? nearestDeadlineDate.toISOString()
            : null;

        if (demandCount > 0) {
          tasks.push({
            id: `verification_demand_${sellerId}`,
            type: 'verification_demand',
            priority: overdueDemands > 0 ? 'critical' : 'high',
            count: demandCount,
            dueAt: nearestDeadline,
            consequence: { kind: 'trust' },
            actionRoute: 'SellerVerification',
            actionLabel: 'Respond to verification',
          });
        }
        freshness.verification_demands = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.verification_demands = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.verification_demands = { asOf: generatedAt, state: 'unavailable' };
    }

    // Task 7: Return cases the seller still owes an answer to.
    // A case in a waiting status is work the seller has not done: the buyer cannot
    // move it forward, and once the response window closes the buyer can ask the
    // platform to decide without the seller (routes/returns.ts:185-215). eBay
    // models an order-side obligation exactly this way —
    // `com.ebay.mobile.sellerhub.lists.data.experience.model.OrderAction` pairs an
    // `OrderActionEnum` with a `com.ebay.mobile.experience.data.type.base.CallToAction`
    // field (evidence ev_15e81fc5d215f2ef658bbe9265b0f98d37823a9030fa575a25cb96c3a6afdcd1,
    // confidence: observed) — so a claim waiting on the seller is its own typed
    // action with its own call to action, never folded into the shipping count.
    // This aggregate had that shape for six obligations and none for this one:
    // `return_cases` reached the hub only as a 90-day rate, so a seller with a case
    // open against them read "All clear".
    // Null until this source is read. Null is left in place when the table is
    // missing or the read fails - the client renders nothing for an unknown,
    // and only renders an empty queue when the seller genuinely has none.
    let openReturnCases: SellerOverviewV2['returnCases'] = null;
    if (returnCasesAvailable) {
      try {
        const waitingStatuses = [...STEP_IN_WAITING_STATUSES];
        const statusPlaceholders = waitingStatuses.map((_s, i) => `$${i + 2}`).join(', ');
        // Going away pauses new orders. It does not pause a claim already opened
        // against something the seller sold, so the same absence that shifts a
        // dispatch deadline (above, :371-375 for orders) also carries reply
        // windows past the seller. The bound is derived here from the returns
        // module's window; SQL only counts rows inside a range it is handed, so
        // the deadline rule stays in one place.
        const awayWindowBounds = returnCaseWindowBoundsDuringAway({
          awayActive,
          holidayModeSince,
          holidayModeUntil,
          now: new Date(),
        });
        const closedWhileAwayColumn = awayWindowBounds
          ? `
              ,COUNT(*) FILTER (WHERE rc.updated_at >= $${waitingStatuses.length + 2}
                                 AND rc.updated_at <= $${waitingStatuses.length + 3}) AS closed_while_away`
          : '';
        const [caseCountResult, caseRowsResult] = await Promise.all([
          // Count and money at stake stay in SQL, as they do for every other task
          // here. What a case is worth is the amount the buyer asked for, or the
          // paid order total when they asked for all of it — the same figure the
          // refund cap enforces (routes/returns.ts:580-588). Once the seller has
          // offered a figure and the buyer has accepted it, the case has replaced
          // that request: the money still at stake is the agreed figure, and a
          // task that went on naming the original request would overstate what the
          // seller is exposed to. A remedy with no figure - a replacement or a
          // repair - keeps the request/total, because what is at stake there is the
          // item's value. The third figure is the subset of those cases the seller
          // could not have answered because they had told buyers they were away,
          // and it is deliberately an aggregate rather than a tally of the ten rows
          // below: the queue is capped, this number is not.
          readDb.query<{ count: string; at_stake: string | null; closed_while_away?: string }>(
            `
            SELECT
              COUNT(*) AS count,
              COALESCE(SUM(
                CASE
                  WHEN rc.remedy_amount_gbp IS NOT NULL THEN rc.remedy_amount_gbp
                  ELSE COALESCE(rc.requested_amount_gbp, o.total_gbp)
                END
              ), 0)::text AS at_stake
              ${closedWhileAwayColumn}
            FROM return_cases rc
            JOIN orders o ON o.id = rc.order_id
            WHERE rc.seller_id = $1 AND rc.status IN (${statusPlaceholders})
          `,
            [
              sellerId,
              ...waitingStatuses,
              ...(awayWindowBounds ? [awayWindowBounds.fromIso, awayWindowBounds.toIso] : []),
            ],
          ),
          // Both queries carry the same JOIN and the same WHERE, so the number on
          // the row and the rows themselves cannot disagree. The item the case was
          // raised against comes along with it - a seller triages a claim by
          // recognising the piece they sold, not by reading a case id. The listing
          // join is safe: orders.listing_id references listings(id) ON DELETE
          // RESTRICT (db/migrations/003_market_commerce.sql:32), so the sold
          // listing is still there. Ordering by updated_at ascending is the order
          // the windows close in, because every waiting state carries the same
          // window; the stalled-longest case is the next one to escalate, and the
          // one to answer. Ten of them is the queue; the count above is SQL truth.
          readDb.query<{
            id: string;
            order_id: string;
            listing_id: string;
            title: string;
            image_url: string | null;
            status: ReturnCaseStatus;
            requested_amount_gbp: string | null;
            proposed_remedy: ReturnRemedy | null;
            remedy_amount_gbp: string | null;
            return_carrier: string | null;
            return_tracking_number: string | null;
            return_label_url: string | null;
            /** The boolean returnCaseEvidenceAskOpenSql computes for this case. Read on the row
             *  this queue ranks and counts, so a case the hub counts as the seller's obligation and
             *  the row that describes it answer the same question. */
            evidence_ask_open: boolean;
            total_gbp: string;
            created_at: string;
            updated_at: string;
          }>(
            `
            SELECT rc.id, rc.order_id, rc.status, rc.requested_amount_gbp,
                   rc.proposed_remedy, rc.remedy_amount_gbp,
                   rc.return_carrier, rc.return_tracking_number, rc.return_label_url,
                   rc.created_at::text, rc.updated_at::text,
                   o.listing_id, o.total_gbp, l.title, l.image_url,
                   ${returnCaseEvidenceAskOpenSql('rc')} AS evidence_ask_open
            FROM return_cases rc
            JOIN orders o ON o.id = rc.order_id
            JOIN listings l ON l.id = o.listing_id
            WHERE rc.seller_id = $1 AND rc.status IN (${statusPlaceholders})
            ORDER BY rc.updated_at ASC
            LIMIT 10
          `,
            [sellerId, ...waitingStatuses],
          ),
        ]);
        const caseCount = parseInt(caseCountResult.rows[0]?.count ?? '0', 10) || 0;
        const caseAtStakeGbp = Number(caseCountResult.rows[0]?.at_stake ?? '0') || 0;
        // No bounds means the absence cannot be evidenced, and the hub says
        // nothing about it. Bounds plus a count of zero is a real answer: the
        // seller is away and nothing has passed them yet.
        const closedWhileAway = awayWindowBounds
          ? parseInt(caseCountResult.rows[0]?.closed_while_away ?? '0', 10) || 0
          : null;

        // One loop, one authority: the window on each case is the returns
        // module's own value, passed through untouched. The client renders from
        // it and never derives a window of its own
        // (frontend/src/utils/returnCase.ts:55-76).
        const caseClock = new Date();
        const openCases: NonNullable<SellerOverviewV2['returnCases']> = [];
        for (const row of caseRowsResult.rows) {
          const eligibility = computeStepInEligibility({
            status: row.status,
            referenceAt: row.updated_at,
            now: caseClock,
          });
          openCases.push({
            returnCaseId: row.id,
            orderId: row.order_id,
            listingId: row.listing_id,
            title: row.title,
            imageUrl: row.image_url ?? null,
            status: row.status,
            requestedAmountGbp:
              row.requested_amount_gbp === null ? null : Number(row.requested_amount_gbp),
            proposedRemedy: row.proposed_remedy,
            remedyAmountGbp:
              row.remedy_amount_gbp === null ? null : Number(row.remedy_amount_gbp),
            orderTotalGbp: Number(row.total_gbp ?? 0),
            openedAt: row.created_at,
            stepInEligibleAt: eligibility.eligibleAt,
            // Passed through as the record states them. The hub does not reword a
            // carrier or a reference, and it does not decide which verb a state
            // permits - that belongs to the returns vocabulary
            // (frontend/src/utils/returnCase.ts describeReturnCaseShipment).
            returnCarrier: row.return_carrier,
            returnTrackingNumber: row.return_tracking_number,
            returnLabelUrl: row.return_label_url,
            // Whether this case is waiting on an attachment the buyer owes. It says nothing about
            // the decision — every status this queue holds is still the seller's to make, and their
            // window is still running — and the row is not reworded because of it: the seller who
            // asked is told what they are waiting on, which is the only thing a queue can honestly
            // say about a case it has paused.
            evidenceRequested: row.evidence_ask_open === true,
          });
        }
        openReturnCases = openCases;

        // Rows are ordered by the order the windows close in, so the first case
        // with a window is the next one due; if that one's window has passed,
        // the buyer can already ask the platform to decide without the seller.
        const nearest = openCases.find((entry) => entry.stepInEligibleAt !== null) ?? null;
        const windowClosed = nearest?.stepInEligibleAt
          ? new Date(nearest.stepInEligibleAt).getTime() <= caseClock.getTime()
          : false;

        if (caseCount > 0) {
          tasks.push({
            id: `respond_return_case_${sellerId}`,
            type: 'respond_return_case',
            // A window that has already closed is the critical case: from here the
            // buyer can ask the platform to decide the case without the seller.
            priority: windowClosed ? 'critical' : 'high',
            count: caseCount,
            dueAt: nearest?.stepInEligibleAt ?? null,
            consequence: {
              kind: 'trust',
              amountGbp: caseAtStakeGbp > 0 ? caseAtStakeGbp : undefined,
            },
            // The case is answered on the order it was opened against: the order
            // surface carries the return-case card and the seller's respond /
            // confirm-receipt / propose-remedy controls (OrderDetailScreen wires
            // respondToReturnCase, confirmReturnReceipt, recordReturnInspection,
            // proposeReturnRemedy). The hub queue below names the cases; this row
            // opens the one due next. OrderDetail requires an orderId, so if no
            // single case can be named the tap goes to the seller's own order list
            // instead of a route that would open with nothing in it.
            actionRoute: nearest ? 'OrderDetail' : 'MyOrders',
            actionParams: nearest ? { orderId: nearest.orderId } : { tab: 'selling' },
            actionLabel: 'Answer return requests',
          });
        }
        if (away && closedWhileAway !== null) {
          away.returnWindowsClosedWhileAway = closedWhileAway;
        }
        freshness.return_cases = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.return_cases = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.return_cases = { asOf: generatedAt, state: 'unavailable' };
    }

    // ── Sort tasks by priority ──
    const priorityOrder: Record<string, number> = { critical: 0, high: 1, normal: 2, low: 3 };
    tasks.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority]);

    // ── Task summary ──
    const taskSummary: Record<string, number> = {};
    for (const task of tasks) {
      taskSummary[task.type] = task.count;
    }

    // ── Money posture (from ledger/wallet) ──
    // Per Report 17: money needs state, reason and action — not one "earnings"
    // number. This queries the same ledger_entries / payout_reserve_holds
    // tables as the wallet balances endpoint, so the Hub and Wallet screen
    // always agree.
    let money: SellerOverviewV2['money'] = null;
    if (ledgerAvailable) {
      try {
        // Available: seller_payable credits minus debits
        const availableResult = await readDb.query<{ available_gbp: string }>(
          `
          SELECT COALESCE(SUM(
            CASE WHEN direction = 'credit' THEN amount_gbp ELSE -amount_gbp END
          ), 0)::text AS available_gbp
          FROM ledger_entries
          WHERE account_id = (
            SELECT id FROM ledger_accounts
            WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
            LIMIT 1
          )
        `,
          [sellerId],
        );
        const availableGbp = Number(availableResult.rows[0]?.available_gbp ?? '0');

        // Processing: orders paid/shipped/delivered but escrow not yet released
        const pendingResult = await readDb.query<{ pending_gbp: string }>(
          `
          SELECT COALESCE(SUM(o.subtotal_gbp), 0)::text AS pending_gbp
          FROM orders o
          WHERE o.seller_id = $1
            AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
            AND o.escrow_released_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM ledger_entries le
              WHERE le.source_id = o.id
                AND le.line_type = 'seller_payable_release'
                AND le.direction = 'credit'
            )
        `,
          [sellerId],
        );
        const processingGbp = Number(pendingResult.rows[0]?.pending_gbp ?? '0');

        // Held: reserve holds not yet released
        let heldGbp = 0;
        if (reserveHoldsAvailable) {
          const reserveResult = await readDb.query<{ held_gbp: string }>(
            `
            SELECT COALESCE(SUM(held_amount_gbp), 0)::text AS held_gbp
            FROM payout_reserve_holds
            WHERE user_id = $1 AND released_at IS NULL
          `,
            [sellerId],
          );
          heldGbp = Number(reserveResult.rows[0]?.held_gbp ?? '0');
        }

        // Next payout: from payout_accounts schedule
        let nextPayoutAt: string | null = null;
        if (payoutAvailable) {
          const payoutResult = await readDb.query<{ next_scheduled_payout_at: string | null }>(
            `SELECT next_scheduled_payout_at FROM payout_accounts WHERE user_id = $1 LIMIT 1`,
            [sellerId],
          );
          nextPayoutAt = payoutResult.rows[0]?.next_scheduled_payout_at ?? null;
        }

        money = {
          currency: 'GBP',
          availableGbp: Math.max(0, Math.round(availableGbp * 100) / 100),
          processingGbp: Math.round(processingGbp * 100) / 100,
          heldGbp: Math.round(heldGbp * 100) / 100,
          nextPayoutAt,
        };
        freshness.money = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.money = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.money = { asOf: generatedAt, state: 'unavailable' };
    }

    // ── Business pulse (30-day, from settled order facts) ──
    // Per Report 17 P0: "revenue" must come from settled order/ledger facts,
    // NOT from listings.price_gbp (asking price). This queries orders.subtotal_gbp
    // for paid/shipped/delivered orders in the last 30 days, and derives
    // refunds and fees from ledger_entries.
    let businessPulse: SellerOverviewV2['businessPulse'] = null;
    if (ordersAvailable) {
      try {
        const [pulseResult, prevPulseResult] = await Promise.all([
          readDb.query<{
            gross_sales: string | null;
            orders: string;
          }>(
            `
            SELECT
              COALESCE(SUM(subtotal_gbp), 0) AS gross_sales,
              COUNT(*) AS orders
            FROM orders
            WHERE seller_id = $1
              AND status IN ('paid', 'shipped', 'delivered', 'completed')
              AND paid_at >= NOW() - INTERVAL '30 days'
          `,
            [sellerId],
          ),
          // Previous 30-day period for period-over-period comparison
          readDb.query<{
            gross_sales: string | null;
            orders: string;
          }>(
            `
            SELECT
              COALESCE(SUM(subtotal_gbp), 0) AS gross_sales,
              COUNT(*) AS orders
            FROM orders
            WHERE seller_id = $1
              AND status IN ('paid', 'shipped', 'delivered', 'completed')
              AND paid_at >= NOW() - INTERVAL '60 days'
              AND paid_at < NOW() - INTERVAL '30 days'
          `,
            [sellerId],
          ),
        ]);
        const grossSalesGbp = parseFloat(String(pulseResult.rows[0]?.gross_sales ?? '0')) || 0;
        const orders = parseInt(pulseResult.rows[0]?.orders ?? '0', 10) || 0;
        const prevGrossSalesGbp = parseFloat(String(prevPulseResult.rows[0]?.gross_sales ?? '0')) || 0;
        const prevOrders = parseInt(prevPulseResult.rows[0]?.orders ?? '0', 10) || 0;

        // Refunds and fees from ledger (if available), current + previous period
        let refundsGbp = 0;
        let feesGbp = 0;
        let prevRefundsGbp = 0;
        let prevFeesGbp = 0;
        let completeness: 'complete' | 'partial' = 'complete';
        if (ledgerAvailable) {
          try {
            const [refundsResult, feesResult, prevRefundsResult, prevFeesResult] = await Promise.all([
              readDb.query<{ refunds: string | null }>(
                `
                SELECT COALESCE(SUM(amount_gbp), 0)::text AS refunds
                FROM ledger_entries
                WHERE account_id = (
                  SELECT id FROM ledger_accounts
                  WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
                  LIMIT 1
                )
                AND source_type = 'refund'
                AND direction = 'debit'
                AND created_at >= NOW() - INTERVAL '30 days'
              `,
                [sellerId],
              ),
              readDb.query<{ fees: string | null }>(
                `
                SELECT COALESCE(SUM(amount_gbp), 0)::text AS fees
                FROM ledger_entries
                WHERE account_id = (
                  SELECT id FROM ledger_accounts
                  WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
                  LIMIT 1
                )
                AND source_type = 'order_payment'
                AND direction = 'debit'
                AND line_type = 'platform_fee'
                AND created_at >= NOW() - INTERVAL '30 days'
              `,
                [sellerId],
              ),
              // Previous-period refunds
              readDb.query<{ refunds: string | null }>(
                `
                SELECT COALESCE(SUM(amount_gbp), 0)::text AS refunds
                FROM ledger_entries
                WHERE account_id = (
                  SELECT id FROM ledger_accounts
                  WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
                  LIMIT 1
                )
                AND source_type = 'refund'
                AND direction = 'debit'
                AND created_at >= NOW() - INTERVAL '60 days'
                AND created_at < NOW() - INTERVAL '30 days'
              `,
                [sellerId],
              ),
              // Previous-period fees
              readDb.query<{ fees: string | null }>(
                `
                SELECT COALESCE(SUM(amount_gbp), 0)::text AS fees
                FROM ledger_entries
                WHERE account_id = (
                  SELECT id FROM ledger_accounts
                  WHERE owner_type = 'user' AND owner_id = $1 AND account_code = 'seller_payable'
                  LIMIT 1
                )
                AND source_type = 'order_payment'
                AND direction = 'debit'
                AND line_type = 'platform_fee'
                AND created_at >= NOW() - INTERVAL '60 days'
                AND created_at < NOW() - INTERVAL '30 days'
              `,
                [sellerId],
              ),
            ]);
            refundsGbp = parseFloat(String(refundsResult.rows[0]?.refunds ?? '0')) || 0;
            feesGbp = parseFloat(String(feesResult.rows[0]?.fees ?? '0')) || 0;
            prevRefundsGbp = parseFloat(String(prevRefundsResult.rows[0]?.refunds ?? '0')) || 0;
            prevFeesGbp = parseFloat(String(prevFeesResult.rows[0]?.fees ?? '0')) || 0;
          } catch {
            completeness = 'partial';
          }
        } else {
          completeness = 'partial';
        }

        const netSalesGbp = grossSalesGbp - refundsGbp - feesGbp;
        const prevNetSalesGbp = prevGrossSalesGbp - prevRefundsGbp - prevFeesGbp;

        // Period-over-period percentage change.
        // - Null when previous period was zero (avoids division-by-zero).
        // - Null when previous period was negative (refunds > revenue) — the
        //   percentage sign is semantically meaningless for negative bases.
        // - Clamped to ±999% to prevent multi-thousand-percent displays from
        //   tiny previous-period denominators.
        const clampPct = (pct: number): number =>
          Math.min(Math.max(Math.round(pct * 10) / 10, -999), 999);

        const netSalesPrevPeriodPct =
          prevNetSalesGbp > 0
            ? clampPct(((netSalesGbp - prevNetSalesGbp) / prevNetSalesGbp) * 100)
            : null;
        const ordersPrevPeriodPct =
          prevOrders > 0
            ? clampPct(((orders - prevOrders) / prevOrders) * 100)
            : null;

        businessPulse = {
          period: '30d',
          grossSalesGbp: Math.round(grossSalesGbp * 100) / 100,
          refundsGbp: Math.round(refundsGbp * 100) / 100,
          feesGbp: Math.round(feesGbp * 100) / 100,
          netSalesGbp: Math.round(netSalesGbp * 100) / 100,
          orders,
          completeness,
          netSalesPrevPeriodPct,
          ordersPrevPeriodPct,
        };
        freshness.business_pulse = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.business_pulse = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.business_pulse = { asOf: generatedAt, state: 'unavailable' };
    }

    // ── Trust posture (backend-owned seller_trust projection) ──
    // Fail-closed: no row → trust is null and the UI renders no trust UI.
    // A row with null columns still returns the row; the UI hides only the
    // signals it cannot evidence. Freshness is real: it derives from the
    // row's calculated_at (daily recompute cadence + 12h tolerance), never
    // from request time — a stale projection is labelled stale, not fresh.
    let trust: SellerOverviewV2['trust'] = null;
    if (trustAvailable) {
      try {
        const trustResult = await readDb.query<{
          response_rate: string | null;
          ship_within_days: string | null;
          total_sales: string | null;
          positive_rating_pct: string | null;
          calculated_at: string | null;
        }>(
          `
          SELECT response_rate::text, ship_within_days::text,
                 total_sales::text, positive_rating_pct::text,
                 calculated_at::text
          FROM seller_trust
          WHERE user_id = $1
          LIMIT 1
        `,
          [sellerId],
        );
        const row = trustResult.rows[0];
        if (row) {
          const toNum = (v: string | null): number | null => {
            if (v == null) return null;
            const n = Number(v);
            return Number.isFinite(n) ? n : null;
          };
          trust = {
            responseRatePct: toNum(row.response_rate),
            avgDispatchDays: toNum(row.ship_within_days),
            totalSales: Math.max(0, parseInt(row.total_sales ?? '0', 10) || 0),
            positiveRatingPct: toNum(row.positive_rating_pct),
            calculatedAt: row.calculated_at,
          };
          const ageMs = row.calculated_at ? Date.now() - new Date(row.calculated_at).getTime() : NaN;
          freshness.trust = {
            asOf: row.calculated_at ?? generatedAt,
            state: Number.isFinite(ageMs) && ageMs <= 36 * 60 * 60 * 1000 ? 'fresh' : 'stale',
          };
        } else {
          freshness.trust = { asOf: generatedAt, state: 'unavailable' };
        }
      } catch {
        freshness.trust = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.trust = { asOf: generatedAt, state: 'unavailable' };
    }

    // ── Near-winners (Etsy 2026 playbook: high views + zero sales) ──
    // Active listings with ≥10 qualified views in 30d and no settled sale
    // in 30d, highest views first. Empty array = none found (render nothing);
    // null = interactions source unavailable (render nothing, no lecture).
    let opportunities: SellerOverviewV2['opportunities'] = null;
    if (interactionsAvailable && ordersAvailable) {
      try {
        const oppResult = await readDb.query<{
          id: string;
          title: string;
          image_url: string | null;
          price_gbp: string | null;
          views: string;
        }>(
          `
          SELECT l.id, l.title, l.image_url, l.price_gbp::text,
                 COUNT(i.id) FILTER (
                   WHERE i.action IN ('view', 'qualified_detail_view')
                     AND i.created_at >= NOW() - INTERVAL '30 days'
                 ) AS views
          FROM listings l
          LEFT JOIN interactions i ON i.listing_id = l.id
          LEFT JOIN orders o ON o.listing_id = l.id
            AND o.status IN ('paid', 'shipped', 'delivered', 'completed')
            AND o.paid_at >= NOW() - INTERVAL '30 days'
          WHERE l.seller_id = $1 AND l.status = 'active'
          GROUP BY l.id
          HAVING COUNT(i.id) FILTER (
                   WHERE i.action IN ('view', 'qualified_detail_view')
                     AND i.created_at >= NOW() - INTERVAL '30 days'
                 ) >= 10
             AND COUNT(o.id) = 0
          ORDER BY views DESC
          LIMIT 4
        `,
          [sellerId],
        );
        opportunities = oppResult.rows.map((r) => ({
          listingId: r.id,
          title: r.title,
          imageUrl: r.image_url,
          priceGbp: r.price_gbp != null ? Number(r.price_gbp) : null,
          views30d: parseInt(r.views ?? '0', 10) || 0,
        }));
        freshness.opportunities = { asOf: generatedAt, state: 'fresh' };
      } catch {
        freshness.opportunities = { asOf: generatedAt, state: 'unavailable' };
      }
    } else {
      freshness.opportunities = { asOf: generatedAt, state: 'unavailable' };
    }

    const overview: SellerOverviewV2 = {
      schemaVersion: 2,
      generatedAt,
      freshness,
      tasks,
      topTask: tasks[0] ?? null,
      taskSummary,
      returnCases: openReturnCases,
      money,
      inventory: {
        active: parseInt(inventory.active, 10) || 0,
        drafts: parseInt(inventory.drafts, 10) || 0,
        paused: parseInt(inventory.paused, 10) || 0,
        sold: parseInt(inventory.sold, 10) || 0,
        listedValueGbp: parseFloat(String(inventory.active_value ?? '0')) || 0,
      },
      businessPulse,
      trust,
      opportunities,
      away,
    };

    return { ok: true, overview };
  });

  // ════════════════════════════════════════════════════════════════════════
  // GET /seller/listings — the caller's OWN listing rows, owner-scoped.
  //
  // The buyer-facing reads (/feed/home, GET /listings browse) are ranked,
  // published projections: ranking, dedupe and pagination can drop a
  // seller's own piece from them, so a surface where the seller acts on
  // their inventory (the auction launch picker) must not read through a
  // buyer feed. This route answers one question only — "what does the
  // caller own" — with `seller_id = <caller>` and no buyer-side predicate.
  // Drafts are included: the row's own status is the claim, and the
  // auction picker applies its own eligibility rule on top. Deleted rows
  // are never a seller's inventory.
  //
  // The wire shape mirrors GET /listings rows (camelCase, same field names)
  // so clients map it through the same listing mapper they already use.
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller/listings', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;

    const result = await readDb.query<{
      id: string;
      seller_id: string;
      title: string;
      description: string;
      price_gbp: number | string;
      image_url: string | null;
      status: string;
      category: string | null;
      subcategory: string | null;
      brand: string | null;
      size: string | null;
      condition: string | null;
      original_price_gbp: number | string | null;
      created_at: string;
    }>(
      `
        SELECT
          l.id, l.seller_id, l.title, l.description, l.price_gbp, l.image_url,
          l.status, l.category, l.subcategory, l.brand, l.size, l.condition,
          l.original_price_gbp, l.created_at
        FROM listings l
        WHERE l.seller_id = $1 AND l.status != 'deleted'
        ORDER BY l.created_at DESC, l.id DESC
        LIMIT 200
      `,
      [sellerId],
    );

    const mediaByListing = await loadListingMedia(
      readDb,
      result.rows.map((row) => row.id),
    );
    // Active bumps (migration 423) — the seller's own shelf states which of
    // their listings are currently bumped and until when. Same batched read
    // and fail-closed contract as every discovery wire.
    const bumpsByListing = await getActiveBumpsForListings(
      readDb,
      result.rows.map((row) => row.id),
    );

    return {
      ok: true,
      items: result.rows.map((row) => ({
        id: row.id,
        sellerId: row.seller_id,
        title: row.title,
        description: row.description,
        priceGbp: Number(row.price_gbp),
        imageUrl: row.image_url,
        images: listingImageUrls(mediaByListing.get(row.id), row.image_url),
        status: row.status,
        category: row.category,
        subcategory: row.subcategory,
        brand: row.brand,
        size: row.size,
        condition: row.condition,
        originalPriceGbp: row.original_price_gbp === null ? null : Number(row.original_price_gbp),
        bumped: bumpsByListing.has(row.id) ? true : undefined,
        bumpedUntil: bumpsByListing.get(row.id)?.expires_at ?? null,
        createdAt: row.created_at,
      })),
    };
  });

  // ════════════════════════════════════════════════════════════════════════
  // GET /seller/hub — flat to-do contract for the seller-hub "tasks" rail.
  //
  // /seller-hub/overview is the full seller OS aggregate; this endpoint is
  // the lightweight shape the hub to-do engine reads: orders awaiting
  // dispatch + the real contractual deadline, offers awaiting response,
  // 30-day settled sales, and the live inventory count. Every field is
  // computed from the same tables the overview reads (orders,
  // listing_offers, listings, seller_trust) so the two surfaces can never
  // disagree.
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller/hub', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;

    const [shipResult, offersResult, salesResult, listingsResult] = await Promise.all([
      // Orders awaiting dispatch + the earliest real deadline. The deadline
      // is per-order: dispatch base (paid_at, or the holiday return date
      // when the order was paid inside the away window — same rebase the
      // v2 overview uses, so a pause never excuses a deadline already
      // running) + the seller's ship_within_days (default 3). MIN picks
      // the soonest contractual deadline, not just the oldest order.
      readDb.query<{ count: string; oldest_deadline: string | null }>(
        `
        SELECT
          COUNT(*) AS count,
          MIN(
            CASE
              WHEN u.holiday_mode_until IS NOT NULL
                   AND o.paid_at <= u.holiday_mode_until
                   AND (u.holiday_mode_since IS NULL
                        OR o.paid_at >= u.holiday_mode_since)
              THEN u.holiday_mode_until
              ELSE o.paid_at
            END
            + COALESCE(st.ship_within_days, 3) * INTERVAL '1 day'
          )::text AS oldest_deadline
        FROM orders o
        LEFT JOIN users u ON u.id = o.seller_id
        LEFT JOIN seller_trust st ON st.user_id = o.seller_id
        WHERE o.seller_id = $1 AND o.status = 'paid' AND o.paid_at IS NOT NULL
      `,
        [sellerId],
      ),
      // Offers awaiting a seller response — pending and not yet expired,
      // the same predicate the overview's respond_offer task uses.
      readDb.query<{ count: string }>(
        `
        SELECT COUNT(*) AS count
        FROM listing_offers
        WHERE seller_id = $1 AND status = 'pending' AND expires_at > NOW()
      `,
        [sellerId],
      ),
      // 30-day settled sales — revenue is subtotal_gbp on paid-settled
      // orders (never listings' asking price), matching businessPulse.
      readDb.query<{ revenue: string | null; orders: string }>(
        `
        SELECT
          COALESCE(SUM(subtotal_gbp), 0)::text AS revenue,
          COUNT(*) AS orders
        FROM orders
        WHERE seller_id = $1
          AND status IN ('paid', 'shipped', 'delivered', 'completed')
          AND paid_at >= NOW() - INTERVAL '30 days'
      `,
        [sellerId],
      ),
      readDb.query<{ count: string }>(
        `SELECT COUNT(*) AS count FROM listings WHERE seller_id = $1 AND status = 'active'`,
        [sellerId],
      ),
    ]);

    const oldestDeadlineRaw = shipResult.rows[0]?.oldest_deadline ?? null;
    const oldestDeadlineDate = oldestDeadlineRaw ? new Date(oldestDeadlineRaw) : null;

    return {
      ok: true,
      toShip: {
        count: parseInt(shipResult.rows[0]?.count ?? '0', 10) || 0,
        // Normalise Postgres ::text to ISO-8601; an unparseable value
        // degrades to null rather than a client-side date-parse throw.
        oldestDeadline:
          oldestDeadlineDate && !Number.isNaN(oldestDeadlineDate.getTime())
            ? oldestDeadlineDate.toISOString()
            : null,
      },
      offersPending: parseInt(offersResult.rows[0]?.count ?? '0', 10) || 0,
      salesSummary30d: {
        revenueGbp:
          Math.round((parseFloat(salesResult.rows[0]?.revenue ?? '0') || 0) * 100) / 100,
        orderCount: parseInt(salesResult.rows[0]?.orders ?? '0', 10) || 0,
      },
      listingsActive: parseInt(listingsResult.rows[0]?.count ?? '0', 10) || 0,
    };
  });

  // ════════════════════════════════════════════════════════════════════════
  // GET /seller/analytics/summary?days=30 — traffic + sales with a
  // previous-period comparison for the seller analytics surface.
  //
  // Views/watchers are real rows in `interactions` (the canonical
  // engagement ledger — same source /sellers/:sellerId/analytics and the
  // overview's opportunities block read):
  //   views    = action IN ('view', 'qualified_detail_view')
  //   watchers = action IN ('save', 'wishlist') — bookmark intent
  // Orders/revenue are settled order facts (paid_at window). The previous
  // period is the same-length window immediately before; changePct is null
  // when the previous period had zero volume (no fabricated baselines).
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller/analytics/summary', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;
    const querySchema = z.object({
      days: z.coerce.number().int().min(1).max(365).default(30),
    });
    const { days } = querySchema.parse(request.query ?? {});

    const now = new Date();
    const currentStart = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
    const previousStart = new Date(now.getTime() - 2 * days * 24 * 60 * 60 * 1000);

    const [engagementResult, ordersResult] = await Promise.all([
      readDb.query<{
        views_cur: string;
        views_prev: string;
        watchers_cur: string;
        watchers_prev: string;
      }>(
        `
        SELECT
          COUNT(i.id) FILTER (
            WHERE i.action IN ('view', 'qualified_detail_view')
              AND i.created_at >= $2
          ) AS views_cur,
          COUNT(i.id) FILTER (
            WHERE i.action IN ('view', 'qualified_detail_view')
              AND i.created_at >= $3 AND i.created_at < $2
          ) AS views_prev,
          COUNT(i.id) FILTER (
            WHERE i.action IN ('save', 'wishlist')
              AND i.created_at >= $2
          ) AS watchers_cur,
          COUNT(i.id) FILTER (
            WHERE i.action IN ('save', 'wishlist')
              AND i.created_at >= $3 AND i.created_at < $2
          ) AS watchers_prev
        FROM interactions i
        JOIN listings l ON l.id = i.listing_id
        WHERE l.seller_id = $1 AND l.status != 'deleted'
          AND i.created_at >= $3 AND i.created_at < $4
      `,
        [sellerId, currentStart, previousStart, now],
      ),
      readDb.query<{
        orders_cur: string;
        orders_prev: string;
        revenue_cur: string | null;
        revenue_prev: string | null;
      }>(
        `
        SELECT
          COUNT(*) FILTER (WHERE paid_at >= $2) AS orders_cur,
          COUNT(*) FILTER (WHERE paid_at >= $3 AND paid_at < $2) AS orders_prev,
          COALESCE(SUM(subtotal_gbp) FILTER (WHERE paid_at >= $2), 0)::text AS revenue_cur,
          COALESCE(SUM(subtotal_gbp) FILTER (WHERE paid_at >= $3 AND paid_at < $2), 0)::text AS revenue_prev
        FROM orders
        WHERE seller_id = $1
          AND status IN ('paid', 'shipped', 'delivered', 'completed')
          AND paid_at IS NOT NULL
          AND paid_at >= $3 AND paid_at < $4
      `,
        [sellerId, currentStart, previousStart, now],
      ),
    ]);

    const engagement = engagementResult.rows[0] ?? {
      views_cur: '0', views_prev: '0', watchers_cur: '0', watchers_prev: '0',
    };
    const orders = ordersResult.rows[0] ?? {
      orders_cur: '0', orders_prev: '0', revenue_cur: '0', revenue_prev: '0',
    };

    const toCount = (v: string | null | undefined) => parseInt(v ?? '0', 10) || 0;
    const toMoney = (v: string | null | undefined) =>
      Math.round((parseFloat(v ?? '0') || 0) * 100) / 100;
    // Period-over-period % change; null when the previous period was zero
    // (no meaningful baseline), clamped to ±999 like businessPulse.
    const pctChange = (cur: number, prev: number): number | null =>
      prev > 0
        ? Math.min(Math.max(Math.round(((cur - prev) / prev) * 1000) / 10, -999), 999)
        : null;

    const current = {
      views: toCount(engagement.views_cur),
      watchers: toCount(engagement.watchers_cur),
      orders: toCount(orders.orders_cur),
      revenueGbp: toMoney(orders.revenue_cur),
    };
    const previous = {
      views: toCount(engagement.views_prev),
      watchers: toCount(engagement.watchers_prev),
      orders: toCount(orders.orders_prev),
      revenueGbp: toMoney(orders.revenue_prev),
    };

    return {
      ok: true,
      days,
      generatedAt: now.toISOString(),
      period: { start: currentStart.toISOString(), endExclusive: now.toISOString() },
      previousPeriod: { start: previousStart.toISOString(), endExclusive: currentStart.toISOString() },
      current,
      previous,
      changePct: {
        views: pctChange(current.views, previous.views),
        watchers: pctChange(current.watchers, previous.watchers),
        orders: pctChange(current.orders, previous.orders),
        revenueGbp: pctChange(current.revenueGbp, previous.revenueGbp),
      },
    };
  });

  // ════════════════════════════════════════════════════════════════════════
  // GET /seller-hub/programme — performance-programme qualification
  //
  // Serves the Redis-projected evaluation (24h metrics cache) that the
  // daily sellerTrustRecompute worker keeps fresh — a GET is read-safe and
  // never runs the recompute write pipeline while a cached projection
  // exists. Only a cold cache (first read for the seller, or expiry before
  // the daily sweep) runs persistSellerMetrics once — metrics → Redis →
  // seller_trust → evidence → qualification — and the route reuses the
  // qualification that pass produced rather than evaluating a second time.
  // The per-criterion results and PROGRAM_CRITERIA thresholds are projected
  // verbatim — the client never derives or invents thresholds.
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller-hub/programme', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;
    try {
      // Shared Redis client — lazy import, same as routes/bots.ts, so the
      // registration signature (and its tests) stay unchanged.
      const { redis } = await import('../lib/redis.js');

      // Warm path — the cached metrics are fresh enough to serve; the
      // single evaluation below also refreshes the qualification/tier
      // projections this response reads.
      let metrics = await getSellerMetrics(redis, sellerId);
      let qualification: ProgramQualification | null = null;
      if (metrics) {
        qualification = await evaluateSellerProgramQualification(redis, sellerId);
      } else {
        // Cold path — no cached projection: run the recompute pipeline
        // once (Redis cache → seller_trust upsert → evidence maintenance →
        // evaluation). persistSellerMetrics returns the qualification it
        // just produced so the route never pays a second evaluation. A
        // null metrics result means no committed orders in the 90-day
        // window (new seller) — reported as measured:false rather than as
        // zeroed "facts" that could falsely satisfy <= thresholds.
        const persisted = await persistSellerMetrics(db, redis, sellerId);
        metrics = persisted?.metrics ?? null;
        qualification = persisted?.qualification ?? null;
      }
      if (!qualification) {
        // Unmeasured seller (metrics legitimately null) or the evaluation
        // inside the cold path failed — evaluate once against the metrics
        // (or their absence) so the wire still carries per-criterion truth
        // instead of a half-computed payload.
        qualification = await evaluateSellerProgramQualification(redis, sellerId);
      }

      return {
        ok: true,
        programme: {
          measured: metrics !== null,
          tier: qualification.tier.toLowerCase(),
          qualified: qualification.qualified,
          evaluatedAt: qualification.evaluatedAt,
          nextEvaluationAt: qualification.nextEvaluationDate,
          metrics: metrics
            ? {
                lifetimeOrders: metrics.lifetimeOrdersShipped,
                orders90d: metrics.ordersShipped90d,
                sales90dGbp: metrics.salesVolume90d,
                averageShipTimeHours90d: metrics.averageShipTimeHours90d,
                cancellationRate90d: metrics.cancellationRate90d,
                returnCaseRate90d: metrics.approvedReturnCaseRate90d,
              }
            : null,
          // Per-criterion pass/fail + actuals, verbatim from the evaluation.
          criteria: qualification.criteria,
          // The full ladder: Performer is the base criteria set; Top
          // performer additionally requires the tighter thresholds below.
          thresholds: {
            performer: {
              lifetimeOrders: PROGRAM_CRITERIA.lifetimeOrdersRequired,
              orders90d: PROGRAM_CRITERIA.orders90dRequired,
              sales90dGbp: PROGRAM_CRITERIA.sales90dRequired,
              maxShipTimeHours: PROGRAM_CRITERIA.maxShipTimeHours,
              maxCancellationRate: PROGRAM_CRITERIA.maxCancellationRate,
              maxReturnCaseRate: PROGRAM_CRITERIA.maxReturnCaseRate,
            },
            topPerformer: {
              lifetimeOrders: PROGRAM_CRITERIA.topPerformerLifetimeOrders,
              maxShipTimeHours: PROGRAM_CRITERIA.topPerformerMaxShipTimeHours,
              maxCancellationRate: PROGRAM_CRITERIA.topPerformerMaxCancellationRate,
            },
          },
        },
      };
    } catch (err) {
      request.log.error({ err, sellerId }, 'seller-hub programme fetch failed');
      reply.code(500);
      return { ok: false, error: 'Could not load seller programme' };
    }
  });

  // ════════════════════════════════════════════════════════════════════════
  // GET /seller-hub/inventory/totals — uncapped status counts for inventory
  //
  // Per P0: status totals (active, sold, paused, draft) must come from a
  // server-side aggregate, not from counting a client-side subset capped at
  // 200. This lightweight endpoint returns only the counts so inventory
  // screens can show truthful totals without loading every listing row.
  //
  // Every bucket is one `listings.status` spelling. `reserved` is not one: no migration has
  // admitted it to the column (a checkout hold lives in the reservations table, and 305 returns
  // the listing to 'active' when the hold is released), so a count naming it would be counting a
  // row the schema forbids. A payload that still claims it is resolved to Sold by
  // packages/domain/listingStatus.js, which is where the row's own badge files it.
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller-hub/inventory/totals', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;

    const inventoryResult = await readDb.query<{
      active: string;
      drafts: string;
      paused: string;
      sold: string;
      under_review: string;
      scheduled: string;
      offers: string;
      active_value: string | null;
    }>(
      `
      SELECT
        COUNT(*) FILTER (WHERE status = 'active') AS active,
        COUNT(*) FILTER (WHERE status = 'draft') AS drafts,
        COUNT(*) FILTER (WHERE status = 'paused') AS paused,
        COUNT(*) FILTER (WHERE status = 'sold') AS sold,
        COUNT(*) FILTER (WHERE status = 'risk_pending') AS under_review,
        COUNT(*) FILTER (WHERE status = 'scheduled') AS scheduled,
        COUNT(*) FILTER (
          WHERE EXISTS (
            SELECT 1 FROM listing_offers lo WHERE lo.listing_id = listings.id AND lo.status = 'pending'
          )
        ) AS offers,
        COALESCE(SUM(price_gbp) FILTER (WHERE status = 'active'), 0) AS active_value
      FROM listings
      WHERE seller_id = $1 AND status != 'deleted'
    `,
      [sellerId],
    );
    const row = inventoryResult.rows[0]
      ?? { active: '0', drafts: '0', paused: '0', sold: '0', under_review: '0', scheduled: '0', offers: '0', active_value: '0' };

    return {
      ok: true,
      totals: {
        active: parseInt(row.active, 10) || 0,
        drafts: parseInt(row.drafts, 10) || 0,
        paused: parseInt(row.paused, 10) || 0,
        sold: parseInt(row.sold, 10) || 0,
        underReview: parseInt(row.under_review, 10) || 0,
        scheduled: parseInt(row.scheduled, 10) || 0,
        offers: parseInt(row.offers, 10) || 0,
        listedValueGbp: parseFloat(String(row.active_value ?? '0')) || 0,
      },
    };
  });

  // ════════════════════════════════════════════════════════════════════════
  // GET /seller/momentum — the Depop listing-screen momentum grammar
  // (itemsListed / itemsListedToday / listingsPosted, OBSERVED ViewState
  // fields in the 2.415 class inventory): the seller's cumulative listing
  // count and the same-day activity, so the sell flow can state how much
  // the seller has listed without a heavy overview fetch.
  //
  // Both counts come from the SAME aggregate the inventory totals use
  // (status != 'deleted'), and "today" is the DATABASE's calendar day —
  // CURRENT_DATE, never the process clock (the checkout-hold lesson:
  // a host clock ahead of the database stamps rows into a day they are
  // not in). A seller with zero listings gets zeros; the client decides
  // whether zeros are worth rendering.
  // ════════════════════════════════════════════════════════════════════════
  app.get('/seller/momentum', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;
    const momentumResult = await readDb.query<{
      listed_today: string;
      listings_posted: string;
    }>(
      `
      SELECT
        COUNT(*) FILTER (WHERE created_at::date = CURRENT_DATE) AS listed_today,
        COUNT(*) AS listings_posted
      FROM listings
      WHERE seller_id = $1 AND status != 'deleted'
    `,
      [sellerId],
    );
    const row = momentumResult.rows[0] ?? { listed_today: '0', listings_posted: '0' };

    return {
      ok: true,
      momentum: {
        listedToday: parseInt(row.listed_today, 10) || 0,
        listingsPosted: parseInt(row.listings_posted, 10) || 0,
      },
    };
  });

  // ════════════════════════════════════════════════════════════════════════
  // POST /seller-hub/batch-command — durable batch operations with per-item
  // receipts
  //
  // Per Report 17 P0: replaces Promise.all of individual PATCH/DELETE calls
  // that can partially commit on the server while the client rolls the entire
  // batch back visually. This endpoint executes each item independently and
  // returns a per-item receipt so the UI can render truthful partial results.
  //
  // Partial failure is a first-class truthful result. The UI never restores
  // a committed row because a sibling failed.
  // ════════════════════════════════════════════════════════════════════════
  app.post('/seller-hub/batch-command', async (request: FastifyRequest, reply: FastifyReply) => {
    if (!request.authUser) {
      reply.code(401);
      return { ok: false, error: 'Unauthorized' };
    }

    const sellerId = request.authUser.userId;

    const body = request.body as any;
    if (!body || typeof body.idempotencyKey !== 'string' || body.idempotencyKey.length < 4) {
      reply.code(400);
      return { ok: false, error: 'idempotencyKey is required (min 4 chars)' };
    }
    if (!['pause', 'resume', 'delete', 'edit'].includes(body.command)) {
      reply.code(400);
      return { ok: false, error: 'command must be pause, resume, delete, or edit' };
    }
    if (!Array.isArray(body.items) || body.items.length === 0) {
      reply.code(400);
      return { ok: false, error: 'items must be a non-empty array of { listingId, patch? }' };
    }
    if (body.items.length > 200) {
      reply.code(400);
      return { ok: false, error: 'Maximum 200 items per batch' };
    }

    const command: BatchCommand = body.command;
    const items: BatchCommandItem[] = body.items;
    const idempotencyKey: string = body.idempotencyKey;
    const requestHash: string =
      typeof body.requestHash === 'string' && body.requestHash.length > 0
        ? body.requestHash
        : createHash('sha256')
            .update(JSON.stringify({ command, items }))
            .digest('hex');

    // ── Idempotency replay ────────────────────────────────────────────
    // If a batch job with this idempotency key already exists FOR THIS
    // SELLER, return its durable receipt. This makes the endpoint safe to
    // retry after a network timeout: the client re-sends the same key and
    // gets back the exact same per-item outcomes.
    //
    // The lookup is scoped by seller_id even though idempotency_key is
    // globally UNIQUE (migration 231): a key owned by a different seller
    // must never replay their receipts or confirm the key exists.
    const loadOwnBatchJob = () =>
      db.query<BatchJobRow>(
        `SELECT id, request_hash, status, applied_count, rejected_count,
                conflict_count, total_items
           FROM listing_batch_jobs
          WHERE idempotency_key = $1 AND seller_id = $2
          LIMIT 1`,
        [idempotencyKey, sellerId],
      );

    // Replay the persisted per-item results for an existing job. Returns
    // null when the stored request hash differs — the caller maps that to
    // the same 409 IDEMPOTENCY_PAYLOAD_MISMATCH as before.
    const replayBatchJob = async (job: BatchJobRow): Promise<BatchCommandResponse | null> => {
      if (job.request_hash !== requestHash) return null;
      const persistedItems = await db.query<{
        listing_id: string;
        status: string;
        reason: string | null;
        current_status: string | null;
        detail: { appliedFields?: string[] } | null;
      }>(
        `SELECT listing_id, status, reason, current_status, detail
           FROM listing_batch_items
          WHERE batch_job_id = $1
          ORDER BY created_at`,
        [job.id],
      );
      const results: BatchCommandResult[] = persistedItems.rows.map((row) => ({
        listingId: row.listing_id,
        state: row.status as BatchCommandResult['state'],
        reason: row.reason ?? undefined,
        currentStatus: row.current_status ?? undefined,
        appliedFields: row.detail?.appliedFields ?? undefined,
      }));
      const hasFailures = results.some((r) => r.state !== 'applied');
      return {
        ok: true,
        batchId: job.id,
        idempotencyKey,
        state: hasFailures ? 'partial' : 'complete',
        results,
        appliedCount: job.applied_count,
        rejectedCount: job.rejected_count,
        conflictCount: job.conflict_count,
      };
    };

    const respondPayloadMismatch = () => {
      reply.code(409);
      return {
        ok: false,
        error: 'idempotencyKey was already used with a different request body',
        code: 'IDEMPOTENCY_PAYLOAD_MISMATCH',
      };
    };

    const existingJob = await loadOwnBatchJob();

    if (existingJob.rowCount && existingJob.rows.length > 0) {
      const replay = await replayBatchJob(existingJob.rows[0]);
      if (!replay) return respondPayloadMismatch();
      return replay;
    }

    // ── Create the durable batch job row ──────────────────────────────
    // The SELECT→INSERT pair is racy: two concurrent submits with the same
    // key both pass the lookup. The globally UNIQUE idempotency_key makes
    // the loser fail with 23505 — resolve it exactly like the fast path
    // above (same-seller replay, hash-mismatch 409, or a cross-seller key
    // collision refused without leaking the other seller's job).
    const batchId = randomUUID();
    try {
      await db.query(
        `INSERT INTO listing_batch_jobs
           (id, idempotency_key, request_hash, seller_id, command, status, total_items)
         VALUES ($1, $2, $3, $4, $5, 'processing', $6)`,
        [batchId, idempotencyKey, requestHash, sellerId, command, items.length],
      );
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const racedJob = await loadOwnBatchJob();
      if (racedJob.rowCount && racedJob.rows.length > 0) {
        const replay = await replayBatchJob(racedJob.rows[0]);
        if (!replay) return respondPayloadMismatch();
        return replay;
      }
      // The key is owned by a different seller — refuse without confirming
      // or exposing their batch job.
      reply.code(409);
      return {
        ok: false,
        error: 'idempotencyKey is already in use',
        code: 'IDEMPOTENCY_KEY_IN_USE',
      };
    }

    const results: BatchCommandResult[] = [];
    let appliedCount = 0;
    let rejectedCount = 0;
    let conflictCount = 0;

    // ── Batch ownership check ─────────────────────────────────────────
    // Fetch all listing ownership in a single query instead of per-item
    // round-trips. This reduces N+1 from 200 queries to 1.
    const listingIds = items.map((i) => i.listingId);
    const ownershipResult = await db.query<{ id: string; seller_id: string }>(
      `SELECT id, seller_id FROM listings WHERE id = ANY($1)`,
      [listingIds],
    );
    const ownershipMap = new Map<string, string>();
    for (const row of ownershipResult.rows) {
      ownershipMap.set(row.id, row.seller_id);
    }

    // Execute each item independently through the canonical listing command
    // service. A failure on one item does NOT affect the others — this is
    // the core correctness fix. The canonical service handles the row lock,
    // transition validation, search index side effects, offer cancellation,
    // and audit recording.
    for (const item of items) {
      // Ownership is verified BEFORE executing the command to prevent
      // a seller from mutating another seller's listing. The canonical
      // service is generic (no sellerId parameter), so we enforce the
      // authorization boundary here, prior to any mutation.
      const ownerSellerId = ownershipMap.get(item.listingId);
      if (!ownerSellerId) {
        results.push({
          listingId: item.listingId,
          state: 'rejected',
          newStatus: undefined,
          reason: 'not_found',
          currentStatus: undefined,
        });
        rejectedCount += 1;
        await db.query(
          `INSERT INTO listing_batch_items
             (batch_job_id, listing_id, status, reason, current_status)
           VALUES ($1, $2, 'rejected', 'not_found', NULL)`,
          [batchId, item.listingId],
        );
        continue;
      }
      if (ownerSellerId !== sellerId) {
        results.push({
          listingId: item.listingId,
          state: 'rejected',
          newStatus: undefined,
          reason: 'forbidden',
          currentStatus: undefined,
        });
        rejectedCount += 1;
        await db.query(
          `INSERT INTO listing_batch_items
             (batch_job_id, listing_id, status, reason, current_status)
           VALUES ($1, $2, 'rejected', 'forbidden', NULL)`,
          [batchId, item.listingId],
        );
        continue;
      }

      let state: BatchCommandResult['state'];
      let reason: string | undefined;
      let currentStatus: string | undefined;
      let newStatus: string | undefined;
      let appliedFields: string[] | undefined;

      if (command === 'edit') {
        // Field edit — same allowed-field whitelist as PATCH
        // /listings/:listingId (status and cover media excluded: lifecycle
        // transitions must go through the canonical command service and
        // cover changes require the verified-upload flow).
        const parsed = listingEditPatchSchema.safeParse(item.patch);
        if (!parsed.success) {
          state = 'rejected';
          reason = 'invalid_patch';
          rejectedCount += 1;
        } else {
          const editResult = await applyListingFieldPatch(db, {
            listingId: item.listingId,
            patch: parsed.data,
            actorId: sellerId,
            correlationId: request.id,
          });
          if (editResult.status === 'applied') {
            state = 'applied';
            appliedFields = editResult.appliedFields;
            currentStatus = editResult.currentStatus;
            // A moderation hold can land the listing on 'risk_pending'
            // mid-edit — surface the landing status on the receipt.
            newStatus = editResult.newStatus;
            appliedCount += 1;
          } else if (editResult.status === 'rejected') {
            state = 'rejected';
            reason = editResult.reason;
            currentStatus = editResult.currentStatus;
            rejectedCount += 1;
          } else {
            state = 'conflict';
            reason = editResult.reason;
            currentStatus = editResult.currentStatus;
            conflictCount += 1;
          }
        }
      } else {
        const listingCommand: ListingCommand = {
          type: command,
          listingId: item.listingId,
          actorId: sellerId,
        } as ListingCommand;

        // The command service enforces the publish-risk gate internally for
        // any transition targeting 'active' (e.g. batch resume); forward the
        // request signals so the evaluation sees the same context the
        // single-listing routes do.
        const result = await executeListingCommand(db, listingCommand, undefined, {
          requestContext: {
            headers: request.headers as Record<string, string | string[] | undefined>,
            ip: request.ip,
          },
        });

        if (result.status === 'applied') {
          state = 'applied';
          newStatus = result.newStatus;
          appliedCount += 1;
        } else if (result.status === 'rejected') {
          state = 'rejected';
          reason = result.reason;
          currentStatus = result.currentStatus;
          rejectedCount += 1;
        } else {
          state = 'conflict';
          reason = result.reason;
          currentStatus = result.currentStatus;
          conflictCount += 1;
        }
      }

      results.push({
        listingId: item.listingId,
        state,
        newStatus,
        reason,
        currentStatus,
        appliedFields,
      });

      // Persist the per-item outcome so a replay returns the same receipt.
      // `detail` carries the applied-field list for edit receipts.
      await db.query(
        `INSERT INTO listing_batch_items
           (batch_job_id, listing_id, status, reason, current_status, detail)
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [
          batchId,
          item.listingId,
          state,
          reason ?? null,
          currentStatus ?? newStatus ?? null,
          appliedFields ? JSON.stringify({ appliedFields }) : null,
        ],
      );
    }

    // ── Finalize the batch job ────────────────────────────────────────
    await db.query(
      `UPDATE listing_batch_jobs
          SET status = 'completed',
              applied_count = $2,
              rejected_count = $3,
              conflict_count = $4,
              completed_at = NOW()
        WHERE id = $1`,
      [batchId, appliedCount, rejectedCount, conflictCount],
    );

    const hasFailures = results.some((r) => r.state !== 'applied');
    const response: BatchCommandResponse = {
      ok: true,
      batchId,
      idempotencyKey,
      state: hasFailures ? 'partial' : 'complete',
      results,
      appliedCount,
      rejectedCount,
      conflictCount,
    };

    return response;
  });
};
