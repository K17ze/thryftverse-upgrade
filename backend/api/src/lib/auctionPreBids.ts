// Scheduled-auction pre-bids (absentee bids) — W27-A.
//
// A pre-bid is a commitment a bidder places while a lot is still
// scheduled (starts_at in the future). It lives in auction_prebids —
// separate from the live ledger so committed amounts stay private:
// seller and spectator surfaces only ever read a COUNT.
//
// At go-live the pending rows fold into auction_bids in (created_at,
// id) order through the SAME proxy resolver a live bid runs — no
// parallel interpretation of the book:
//   - the earliest commitment wins equal ceilings (the challenger must
//     strictly beat the armed ceiling — resolveProxyBidPlan),
//   - armed max_bid ceilings defend/advance exactly as live proxy rows,
//   - folded rows keep the pre-bid's original created_at, so the
//     retraction window measures bid age from the true commitment
//     instant (an old absentee bid isn't retractable late, matching the
//     live contract),
//   - settlement, second-chance and the sweep read the folded ledger
//     like any other bid book.
//
// Prices fold through second-price resolution: the standing price after
// the fold is the same second-price outcome the book would show had the
// bids been live — a winner only ever pays one increment over the
// runner-up ceiling, capped by their own.

import {
  resolveEffectiveBidIncrementGbp,
  resolveProxyBidPlan,
  type ProxyBidPlanRow,
} from './auctionProxyBidding.js';
import { roundTo } from './workerHelpers.js';

export type PreBidRecord = {
  id: number;
  bidderId: string;
  amountGbp: number;
  maxBidGbp: number | null;
  createdAt: string;
};

export type PreBidFoldPlanRow = ProxyBidPlanRow & {
  /** The pre-bid that authored this ledger row — auto rows carry the
   *  triggering pre-bid's id so provenance stays traceable. */
  preBidId: number;
  /** True on the pre-bid's own submitted row — auto defence/advance
   *  rows share the preBidId but are not the folded commitment. */
  isPreBidRow: boolean;
  /** Original commitment instant — stamped on the bidder's own ledger
   *  row so retraction freshness and bid history read the truth. */
  createdAt: string;
};

export type PreBidFoldPlan = {
  /** Ledger rows in insertion order — sequence and the (amount DESC,
   *  id DESC) winner grammar resolve identically to live bids. */
  rows: PreBidFoldPlanRow[];
  /** Post-fold standing price for auctions.current_bid_gbp. */
  currentBidGbp: number;
  /** The leader once every pending pre-bid has folded. */
  leadingBidderId: string | null;
};

/** The minimum a pre-bid may commit — identical to the first live bid's
 *  floor: the opening price plus its price-scaled increment (bounded by the
 *  seller's configured minimum). */
export function preBidOpeningFloorGbp(startingBidGbp: number, minIncrementGbp: number): number {
  const openingIncrement = resolveEffectiveBidIncrementGbp({
    currentBidGbp: startingBidGbp,
    sellerMinIncrementGbp: minIncrementGbp,
  });
  return roundTo(startingBidGbp + openingIncrement, 2);
}

/**
 * Plan the go-live fold. `preBids` MUST arrive in commitment order
 * (created_at ASC, id ASC) — the resolver applies them as consecutive
 * bids, so equal ceilings resolve to the earliest commitment and a
 * pre-bid never re-interprets an earlier one.
 *
 * Each pre-bid resolves against the standing book exactly like a live
 * bid: its own row lands at the committed amount, armed ceilings fire
 * defence/advance rows, and the second price converges. A pre-bid whose
 * amount sits below the current fold floor still lands (it was a real
 * commitment, recorded honestly) — the incumbent's armed ceiling either
 * defends it away or the pre-bid's own ceiling takes over.
 */
export function planPreBidFold(preBids: PreBidRecord[], sellerMinIncrementGbp: number): PreBidFoldPlan {
  const rows: PreBidFoldPlanRow[] = [];
  // Accumulated folded ledger — the leader is the (amount DESC,
  // insertion order DESC) top row, identical to the wire's
  // ORDER BY amount_gbp DESC, id DESC over auction_bids.
  const ledger: { bidderId: string; amountGbp: number; ceilingGbp: number }[] = [];
  let currentBidGbp = 0;

  const topLedgerRow = () => {
    let top: { bidderId: string; amountGbp: number; ceilingGbp: number } | null = null;
    for (const row of ledger) {
      if (top === null || row.amountGbp >= top.amountGbp) top = row;
    }
    return top;
  };

  for (const preBid of preBids) {
    const top = topLedgerRow();
    // The tier can change during this fold as the standing price rises. Resolve
    // the next challenge from the same current-price rule the live bid route
    // uses, while preserving the seller's configured minimum as a floor.
    const incrementGbp = resolveEffectiveBidIncrementGbp({
      currentBidGbp,
      sellerMinIncrementGbp,
    });
    const plan = resolveProxyBidPlan({
      bidderId: preBid.bidderId,
      amountGbp: preBid.amountGbp,
      maxBidGbp: preBid.maxBidGbp,
      incrementGbp,
      topBidderId: top?.bidderId ?? null,
      topCeilingGbp: top?.ceilingGbp ?? null,
    });
    for (const [index, planRow] of plan.rows.entries()) {
      rows.push({
        ...planRow,
        preBidId: preBid.id,
        isPreBidRow: index === 0,
        // Auto rows stamp NOW() at insert; the bidder's own row keeps
        // the commitment instant.
        createdAt: index === 0 ? preBid.createdAt : '',
      });
      ledger.push({
        bidderId: planRow.bidderId,
        amountGbp: planRow.amountGbp,
        ceilingGbp: planRow.maxBidGbp ?? planRow.amountGbp,
      });
    }
    // A later scheduled commitment can be below the price already established
    // by an earlier folded bid. It still belongs in the ledger, but it cannot
    // pull the standing price backwards; live bid placement rejects that same
    // move at the minimum-next-bid gate.
    currentBidGbp = Math.max(currentBidGbp, plan.currentBidGbp);
  }

  // Match the database leader query exactly: amount DESC, then newest ledger
  // insertion on ties. This keeps the planner's winner echo aligned with the
  // rows the settlement sweep will later inspect.
  return {
    rows,
    currentBidGbp,
    leadingBidderId: topLedgerRow()?.bidderId ?? null,
  };
}

// ── Placement / cancellation decisions (pure) ────────────────────────

export type PreBidDecision =
  | { ok: true }
  | { ok: false; status: number; code: string; error: string; minimumPreBidGbp?: number };

/** Canonical lifecycle value produced by resolveCanonicalLifecycle —
 *  passed in so this module stays free of index.ts imports. */
export type PreBidLifecycleGate = 'upcoming' | 'live' | 'ended' | 'cancelled' | 'settled' | string;

/**
 * The place-pre-bid guard chain, mirroring the live bid route's posture:
 * pre-bids only land on scheduled lots, the seller can never bid on
 * their own run, terminal auctions reject outright, the commitment must
 * clear the opening floor, and a commitment at/above the buy-now price
 * must take the buy-now path instead (parity with the live gate).
 */
export function evaluatePreBidPlacement(input: {
  lifecycle: PreBidLifecycleGate;
  sellerId: string;
  bidderId: string;
  amountGbp: number;
  maxBidGbp: number | null;
  startingBidGbp: number;
  minIncrementGbp: number;
  buyNowPriceGbp: number | null;
}): PreBidDecision {
  if (input.sellerId === input.bidderId) {
    return { ok: false, status: 403, code: 'SELLER_RESTRICTED', error: 'Seller cannot pre-bid on their own auction' };
  }
  if (input.lifecycle === 'cancelled') {
    return { ok: false, status: 409, code: 'AUCTION_CANCELLED', error: 'This auction has been cancelled.' };
  }
  if (input.lifecycle === 'settled') {
    return { ok: false, status: 409, code: 'AUCTION_SETTLED', error: 'This auction has been settled.' };
  }
  // A winner (buy-now included) is terminally ended.
  if (input.lifecycle === 'ended') {
    return { ok: false, status: 409, code: 'AUCTION_ENDED', error: 'This auction has ended.' };
  }
  if (input.lifecycle !== 'upcoming') {
    return {
      ok: false,
      status: 409,
      code: 'AUCTION_NOT_SCHEDULED',
      error: 'Pre-bids can only be placed while the auction is scheduled.',
    };
  }
  // Keep malformed monetary state out of the planner and database even if a
  // caller bypasses the HTTP schema. NaN is especially dangerous here because
  // every comparison against it is false, which would otherwise let a
  // non-finite commitment pass both the opening-floor and Buy Now guards.
  if (
    !Number.isFinite(input.amountGbp)
    || !Number.isFinite(input.startingBidGbp)
    || !Number.isFinite(input.minIncrementGbp)
    || (input.maxBidGbp !== null && !Number.isFinite(input.maxBidGbp))
    || (input.buyNowPriceGbp !== null && !Number.isFinite(input.buyNowPriceGbp))
  ) {
    return {
      ok: false,
      status: 400,
      code: 'PREBID_INVALID_AMOUNT',
      error: 'Pre-bid amounts must be finite GBP values.',
    };
  }
  const minimumPreBidGbp = preBidOpeningFloorGbp(input.startingBidGbp, input.minIncrementGbp);
  const openingIncrementGbp = roundTo(minimumPreBidGbp - input.startingBidGbp, 2);
  if (input.amountGbp < minimumPreBidGbp) {
    return {
      ok: false,
      status: 400,
      code: 'PREBID_BELOW_MINIMUM',
      error: `Pre-bid must be at least ${minimumPreBidGbp.toFixed(2)} GBP (starting bid ${input.startingBidGbp.toFixed(2)} GBP + minimum increment ${openingIncrementGbp.toFixed(2)} GBP)`,
      minimumPreBidGbp,
    };
  }
  const committedGbp = input.maxBidGbp ?? input.amountGbp;
  if (input.buyNowPriceGbp !== null && committedGbp >= input.buyNowPriceGbp) {
    return {
      ok: false,
      status: 409,
      code: 'BUY_NOW_REVIEW_REQUIRED',
      error: 'Your pre-bid meets or exceeds the Buy Now price. Use Buy Now once the auction is live.',
    };
  }
  return { ok: true };
}

/**
 * The cancel guard: a pending pre-bid may be withdrawn any time before
 * the auction opens — and for cleanup on lots that died before opening
 * (cancelled/settled/ended), since the row is void either way. Once the
 * lot is live the commitment belongs to the ledger — withdrawal goes
 * through the normal bid-retraction route with its own windows.
 */
export function evaluatePreBidCancellation(input: {
  lifecycle: PreBidLifecycleGate;
  hasPreBid: boolean;
  hasFoldedPreBid: boolean;
}): PreBidDecision {
  if (input.hasPreBid) {
    if (input.lifecycle === 'live') {
      return {
        ok: false,
        status: 409,
        code: 'AUCTION_NOT_SCHEDULED',
        error: 'The auction has opened — your pre-bid is joining the live book and now follows the retraction rules.',
      };
    }
    return { ok: true };
  }
  if (input.hasFoldedPreBid) {
    return {
      ok: false,
      status: 409,
      code: 'PREBID_FOLDED',
      error: 'Your pre-bid has entered the live book — retract it from the bid history.',
    };
  }
  return { ok: false, status: 404, code: 'PREBID_NOT_FOUND', error: 'No active pre-bid on this auction.' };
}

// ── Go-live fold (transactional) ─────────────────────────────────────

type Queryable = {
  query: <T = any>(text: string, values?: any[]) => Promise<{ rows: T[]; rowCount?: number }>;
};

export type PreBidFoldOutcome = {
  /** How many pending pre-bid rows entered the ledger this fold. */
  foldedPreBids: number;
  /** Ledger rows written (pre-bid rows + generated auto rows). */
  rowsWritten: number;
  /** Post-fold standing price — null when nothing folded. */
  currentBidGbp: number | null;
  /** Post-fold live bid count — null when nothing folded. */
  bidCount: number | null;
  leadingBidderId: string | null;
};

/**
 * Fold every pending pre-bid on `auctionId` into auction_bids. The
 * caller MUST hold the auctions row lock (SELECT ... FOR UPDATE) before
 * invoking this — the live bid route and the sweep already lock the
 * auction row, which serialises the fold against concurrent bids,
 * buy-now and retractions. Idempotent: a second call finds no pending
 * rows and folds nothing.
 *
 * Bidders' own ledger rows keep the pre-bid's created_at — "bids placed
 * before go-live carry into the book" is literally true, and the
 * retraction window measures age from the real commitment instant.
 */
export async function foldDueAuctionPreBids(
  client: Queryable,
  input: { auctionId: string; sellerMinIncrementGbp: number },
): Promise<PreBidFoldOutcome> {
  const pending = await client.query<{
    id: number;
    bidder_id: string;
    amount_gbp: number | string;
    max_bid_gbp: number | string | null;
    created_at: string | Date;
  }>(
    `
      SELECT id, bidder_id, amount_gbp, max_bid_gbp, created_at
      FROM auction_prebids
      WHERE auction_id = $1 AND cancelled_at IS NULL AND folded_at IS NULL
      ORDER BY created_at ASC, id ASC
      FOR UPDATE
    `,
    [input.auctionId],
  );

  if (pending.rows.length === 0) {
    return { foldedPreBids: 0, rowsWritten: 0, currentBidGbp: null, bidCount: null, leadingBidderId: null };
  }

  const plan = planPreBidFold(
    pending.rows.map((row) => ({
      id: row.id,
      bidderId: row.bidder_id,
      amountGbp: Number(row.amount_gbp),
      maxBidGbp: row.max_bid_gbp === null ? null : Number(row.max_bid_gbp),
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : String(row.created_at),
    })),
    input.sellerMinIncrementGbp,
  );

  // Insert the resolved rows in plan order — auction_sequence assigns
  // per insert, so fold order is preserved exactly.
  const firstBidIdByPreBid = new Map<number, number>();
  for (const row of plan.rows) {
    const inserted = await client.query<{ id: number }>(
      `
        INSERT INTO auction_bids (auction_id, bidder_id, amount_gbp, max_bid_gbp, is_proxy, is_auto, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7::timestamptz, NOW()))
        RETURNING id
      `,
      [
        input.auctionId,
        row.bidderId,
        row.amountGbp,
        row.maxBidGbp,
        row.isProxy,
        row.isAuto,
        row.isPreBidRow ? row.createdAt : null,
      ],
    );
    if (row.isPreBidRow && !firstBidIdByPreBid.has(row.preBidId)) {
      firstBidIdByPreBid.set(row.preBidId, inserted.rows[0].id);
    }
  }

  const foldedIds = pending.rows.map((row) => row.id);
  await client.query(
    `
      UPDATE auction_prebids
      SET folded_at = NOW(), folded_bid_id = v.bid_id, updated_at = NOW()
      FROM (SELECT unnest($1::bigint[]) AS prebid_id, unnest($2::bigint[]) AS bid_id) v
      WHERE auction_prebids.id = v.prebid_id
    `,
    [
      foldedIds,
      foldedIds.map((id) => firstBidIdByPreBid.get(id) ?? null),
    ],
  );

  const bookUpdate = await client.query<{ bid_count: number }>(
    `
      UPDATE auctions
      SET current_bid_gbp = $2,
          bid_count = bid_count + $3,
          updated_at = NOW()
      WHERE id = $1
      RETURNING bid_count
    `,
    [input.auctionId, plan.currentBidGbp, plan.rows.length],
  );

  return {
    foldedPreBids: foldedIds.length,
    rowsWritten: plan.rows.length,
    currentBidGbp: plan.currentBidGbp,
    bidCount: bookUpdate.rows[0]?.bid_count ?? null,
    leadingBidderId: plan.leadingBidderId,
  };
}
