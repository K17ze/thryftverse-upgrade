import assert from 'node:assert/strict';
import test from 'node:test';

// Real retraction helpers the POST /auctions/:auctionId/bids/:bidId/retract
// and /cancel routes delegate to inside their locked transaction — imported
// directly (they live in lib/ precisely so they are unit-testable without
// booting index.ts).
import {
  evaluateBidRetractionWindow,
  resolvePostRetractionResolution,
  resolvePostRetractionIncrementGbp,
  BID_RETRACTION_REASONS,
  SELLER_BID_CANCEL_REASON,
  BID_RETRACTION_CLOSE_WINDOW_MS,
  BID_RETRACTION_RECENT_BID_MS,
  type LiveBidRow,
} from '../lib/auctionProxyBidding.js';
import { NOTIFICATION_EVENT_REGISTRY } from '../lib/notificationEventRegistry.js';
import { mapEventToPushCategory } from '../lib/workerHelpers.js';

// ── Canonical lifecycle resolver (mirrors resolveCanonicalLifecycle from index.ts) ──
// Kept local to avoid importing index.ts which pulls in config.ts (requires env vars)

function resolveCanonicalLifecycle(input: {
  cancelledAt: string | null;
  settledAt: string | null;
  winnerBidderId: string | null;
  startsAt: string | Date;
  endsAt: string | Date;
  now?: Date;
}): { lifecycle: 'cancelled' | 'settled' | 'ended' | 'live' | 'upcoming' } {
  const now = (input.now ?? new Date()).getTime();
  const startsAt = new Date(input.startsAt).getTime();
  const endsAt = new Date(input.endsAt).getTime();

  if (input.cancelledAt) return { lifecycle: 'cancelled' };
  if (input.settledAt) return { lifecycle: 'settled' };
  if (input.winnerBidderId) return { lifecycle: 'ended' };
  if (endsAt <= now) return { lifecycle: 'ended' };
  if (startsAt > now) return { lifecycle: 'upcoming' };
  return { lifecycle: 'live' };
}

// ── Route decision logic (mirrors runAuctionBidRetraction in index.ts) ──
// Guard ORDER matches the route: seller gate before the bid lookup (a
// non-seller cannot probe bid ids), ownership before the live gate, then
// already-retracted, then the eBay window for the bidder path.

interface RetractAuctionRow {
  id: string;
  seller_id: string;
  starts_at: string;
  ends_at: string;
  cancelled_at: string | null;
  settled_at: string | null;
  winner_bidder_id: string | null;
}

interface RetractBidRow {
  id: number;
  auction_id: string;
  bidder_id: string;
  created_at: string;
  retracted_at: string | null;
}

interface RetractDecisionInput {
  auction: RetractAuctionRow | null;
  bid: RetractBidRow | null;
  actor: 'bidder' | 'seller';
  actorUserId: string;
  reason?: string;
  /**
   * created_at of the bidder's OLDEST live non-auto row — their
   * earliest binding participation, which the window binds (never the
   * targeted row's freshness). Omitted = the targeted row is the
   * oldest manual row; null = the bidder has no live manual row at
   * all (auto rows never qualify a bidder).
   */
  oldestLiveManualBidCreatedAt?: string | null;
  now: Date;
}

interface RetractDecisionResult {
  allowed: boolean;
  httpStatus: number;
  code?: string;
}

function evaluateRetractionDecision(input: RetractDecisionInput): RetractDecisionResult {
  const { auction, bid, actor, actorUserId, now } = input;

  if (!auction) {
    return { allowed: false, httpStatus: 404 };
  }

  // Seller gate precedes the bid lookup (anti-probing).
  if (actor === 'seller' && auction.seller_id !== actorUserId) {
    return { allowed: false, httpStatus: 403, code: 'SELLER_RESTRICTED' };
  }

  if (!bid || bid.auction_id !== auction.id) {
    return { allowed: false, httpStatus: 404 };
  }

  if (actor === 'bidder' && bid.bidder_id !== actorUserId) {
    return { allowed: false, httpStatus: 403, code: 'BID_NOT_OWNED' };
  }

  const canonical = resolveCanonicalLifecycle({
    cancelledAt: auction.cancelled_at,
    settledAt: auction.settled_at,
    winnerBidderId: auction.winner_bidder_id,
    startsAt: auction.starts_at,
    endsAt: auction.ends_at,
    now,
  });
  if (canonical.lifecycle !== 'live') {
    return { allowed: false, httpStatus: 409, code: 'AUCTION_NOT_LIVE' };
  }

  if (bid.retracted_at) {
    return { allowed: false, httpStatus: 409, code: 'BID_ALREADY_RETRACTED' };
  }

  if (actor === 'bidder') {
    // Mirrors the route's oldest-live-manual-row lookup: the window
    // binds the bidder's earliest binding participation, not the
    // targeted row. Epoch fallback = no live manual row — auto rows
    // never qualify inside the close window.
    const participationStartedAt =
      input.oldestLiveManualBidCreatedAt === undefined
        ? bid.created_at
        : input.oldestLiveManualBidCreatedAt;
    const window = evaluateBidRetractionWindow({
      endsAt: auction.ends_at,
      bidCreatedAt: participationStartedAt ?? new Date(0),
      now,
    });
    if (window === 'window_closed') {
      return { allowed: false, httpStatus: 400, code: 'RETRACTION_WINDOW_CLOSED' };
    }
  }

  return { allowed: true, httpStatus: 200 };
}

// Mirrors the route's bodySchema.safeParse → coded 400 path. The real
// BID_RETRACTION_REASONS tuple is the source of truth for the enum.
function validateRetractionReason(
  body: unknown,
): { ok: boolean; reason?: string; httpStatus?: number; code?: string } {
  const reason = (body as { reason?: unknown } | null)?.reason;
  if (typeof reason !== 'string' || !(BID_RETRACTION_REASONS as readonly string[]).includes(reason)) {
    return { ok: false, httpStatus: 400, code: 'REASON_REQUIRED' };
  }
  return { ok: true, reason };
}

// ── Fixtures ──

const NOW = new Date('2025-06-15T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;

function makeLiveAuction(overrides: Partial<RetractAuctionRow> = {}): RetractAuctionRow {
  return {
    id: 'auc_1',
    seller_id: 'seller_1',
    starts_at: '2025-06-10T00:00:00.000Z',
    ends_at: '2025-06-20T00:00:00.000Z', // >12h out
    cancelled_at: null,
    settled_at: null,
    winner_bidder_id: null,
    ...overrides,
  };
}

function makeBid(overrides: Partial<RetractBidRow> = {}): RetractBidRow {
  return {
    id: 42,
    auction_id: 'auc_1',
    bidder_id: 'bidder_1',
    created_at: '2025-06-15T11:30:00.000Z', // 30min ago
    retracted_at: null,
    ...overrides,
  };
}

/** In-memory ledger: applies the retraction mark, then hands the
 * remaining live rows to the real resolver — the same two steps the
 * route's locked transaction performs. */
type TestLedgerRow = LiveBidRow & { retracted: boolean };

function retractAndResolve(
  ledger: TestLedgerRow[],
  bidderId: string,
  incrementGbp = 1,
  startingBidGbp = 5,
) {
  for (const row of ledger) {
    if (row.bidderId === bidderId) row.retracted = true;
  }
  const live = ledger
    .filter((row) => !row.retracted)
    .sort((a, b) => (b.amountGbp - a.amountGbp) || (b.id - a.id));
  return resolvePostRetractionResolution({
    rows: live.map(({ id, bidderId: b, amountGbp, maxBidGbp }) => ({
      id,
      bidderId: b,
      amountGbp,
      maxBidGbp,
    })),
    incrementGbp,
    startingBidGbp,
  });
}

// ═══════════════════════════════════════════════════════════════
// WINDOW RULES (12h / 60min boundary) — real evaluateBidRetractionWindow
// ═══════════════════════════════════════════════════════════════

test('window: ≥12h remaining — a bid of any age may be retracted until end', () => {
  const result = evaluateBidRetractionWindow({
    endsAt: new Date(NOW.getTime() + 24 * HOUR_MS),
    bidCreatedAt: new Date(NOW.getTime() - 5 * 24 * HOUR_MS), // 5 days old
    now: NOW,
  });
  assert.equal(result, 'allowed');
});

test('window: exactly 12h remaining is NOT inside the close window', () => {
  const result = evaluateBidRetractionWindow({
    endsAt: new Date(NOW.getTime() + BID_RETRACTION_CLOSE_WINDOW_MS),
    bidCreatedAt: new Date(NOW.getTime() - 3 * HOUR_MS), // older than 60min — still fine
    now: NOW,
  });
  assert.equal(result, 'allowed');
});

test('window: <12h remaining — bid placed ≤60min ago may be retracted', () => {
  const result = evaluateBidRetractionWindow({
    endsAt: new Date(NOW.getTime() + 6 * HOUR_MS),
    bidCreatedAt: new Date(NOW.getTime() - 30 * 60 * 1000),
    now: NOW,
  });
  assert.equal(result, 'allowed');
});

test('window: <12h remaining — bid exactly 60min old is still retractable (boundary)', () => {
  const result = evaluateBidRetractionWindow({
    endsAt: new Date(NOW.getTime() + 6 * HOUR_MS),
    bidCreatedAt: new Date(NOW.getTime() - BID_RETRACTION_RECENT_BID_MS),
    now: NOW,
  });
  assert.equal(result, 'allowed');
});

test('window: <12h remaining — bid 61min old is rejected', () => {
  const result = evaluateBidRetractionWindow({
    endsAt: new Date(NOW.getTime() + 6 * HOUR_MS),
    bidCreatedAt: new Date(NOW.getTime() - 61 * 60 * 1000),
    now: NOW,
  });
  assert.equal(result, 'window_closed');
});

test('window: 11:59 remaining + old bid → closed', () => {
  const result = evaluateBidRetractionWindow({
    endsAt: new Date(NOW.getTime() + BID_RETRACTION_CLOSE_WINDOW_MS - 60_000),
    bidCreatedAt: new Date(NOW.getTime() - 2 * HOUR_MS),
    now: NOW,
  });
  assert.equal(result, 'window_closed');
});

// ═══════════════════════════════════════════════════════════════
// REASON REQUIRED — zod enum mirror over the real reason tuple
// ═══════════════════════════════════════════════════════════════

test('reason: each enum value is accepted', () => {
  for (const reason of BID_RETRACTION_REASONS) {
    const result = validateRetractionReason({ reason });
    assert.equal(result.ok, true);
  }
});

test('reason: missing reason → 400 REASON_REQUIRED', () => {
  const result = validateRetractionReason({});
  assert.equal(result.ok, false);
  assert.equal(result.code, 'REASON_REQUIRED');
});

test('reason: empty body → 400 REASON_REQUIRED', () => {
  assert.equal(validateRetractionReason(undefined).code, 'REASON_REQUIRED');
  assert.equal(validateRetractionReason(null).code, 'REASON_REQUIRED');
});

test('reason: unknown reason string → 400 REASON_REQUIRED', () => {
  assert.equal(validateRetractionReason({ reason: 'changed_my_mind' }).code, 'REASON_REQUIRED');
  // 'seller_cancelled' is server-written — never client-supplied.
  assert.equal(validateRetractionReason({ reason: SELLER_BID_CANCEL_REASON }).code, 'REASON_REQUIRED');
});

// ═══════════════════════════════════════════════════════════════
// OWNERSHIP / GUARD ORDERING — mirror of route guards
// ═══════════════════════════════════════════════════════════════

test('retract: bid owner on a live auction is allowed', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid(),
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.allowed, true);
  assert.equal(result.httpStatus, 200);
});

test('retract: bid not found → 404', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: null,
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.httpStatus, 404);
});

test('retract: bid on a different auction → 404', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid({ auction_id: 'auc_other' }),
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.httpStatus, 404);
});

test('retract: not the bid owner → 403 BID_NOT_OWNED', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid({ bidder_id: 'bidder_2' }),
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.httpStatus, 403);
  assert.equal(result.code, 'BID_NOT_OWNED');
});

test('retract: auction not live → 409 AUCTION_NOT_LIVE', () => {
  for (const overrides of [
    { cancelled_at: '2025-06-12T00:00:00.000Z' },
    { settled_at: '2025-06-12T00:00:00.000Z' },
    { winner_bidder_id: 'buyer_9' },
    { ends_at: '2025-06-14T00:00:00.000Z' }, // ended
    { starts_at: '2025-06-16T00:00:00.000Z' }, // upcoming
  ] satisfies Partial<RetractAuctionRow>[]) {
    const result = evaluateRetractionDecision({
      auction: makeLiveAuction(overrides),
      bid: makeBid(),
      actor: 'bidder',
      actorUserId: 'bidder_1',
      reason: 'wrong_amount',
      now: NOW,
    });
    assert.equal(result.httpStatus, 409, JSON.stringify(overrides));
    assert.equal(result.code, 'AUCTION_NOT_LIVE', JSON.stringify(overrides));
  }
});

test('retract: already-retracted bid → 409 BID_ALREADY_RETRACTED', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid({ retracted_at: '2025-06-15T11:45:00.000Z' }),
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'BID_ALREADY_RETRACTED');
});

test('retract: ownership check precedes the live gate', () => {
  // Not their bid AND auction ended → 403 BID_NOT_OWNED, not AUCTION_NOT_LIVE.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-14T00:00:00.000Z' }),
    bid: makeBid({ bidder_id: 'bidder_2' }),
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.code, 'BID_NOT_OWNED');
});

test('retract: <12h remaining + bid >60min → 400 RETRACTION_WINDOW_CLOSED', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T18:00:00.000Z' }), // 6h out
    bid: makeBid({ created_at: '2025-06-15T10:00:00.000Z' }), // 2h old
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.httpStatus, 400);
  assert.equal(result.code, 'RETRACTION_WINDOW_CLOSED');
});

// ═══════════════════════════════════════════════════════════════
// SELLER CANCEL PATH
// ═══════════════════════════════════════════════════════════════

test('cancel: the auction seller may cancel any bid — stored reason is seller_cancelled', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid({ bidder_id: 'bidder_7' }),
    actor: 'seller',
    actorUserId: 'seller_1',
    now: NOW,
  });
  assert.equal(result.allowed, true);
  // The client never supplies the stored reason.
  assert.equal(SELLER_BID_CANCEL_REASON, 'seller_cancelled');
});

test('cancel: non-seller → 403 SELLER_RESTRICTED', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid({ bidder_id: 'bidder_7' }),
    actor: 'seller',
    actorUserId: 'bidder_7',
    now: NOW,
  });
  assert.equal(result.httpStatus, 403);
  assert.equal(result.code, 'SELLER_RESTRICTED');
});

test('cancel: seller gate precedes the bid lookup — no bid-id probing', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: null,
    actor: 'seller',
    actorUserId: 'not_the_seller',
    now: NOW,
  });
  assert.equal(result.httpStatus, 403);
  assert.equal(result.code, 'SELLER_RESTRICTED');
});

test('cancel: seller path is not window-bound — old bid inside last 12h still cancels', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T13:00:00.000Z' }), // 1h out
    bid: makeBid({ created_at: '2025-06-10T00:00:00.000Z' }), // days old
    actor: 'seller',
    actorUserId: 'seller_1',
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

test('cancel: non-live auction still rejects — 409 AUCTION_NOT_LIVE', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ settled_at: '2025-06-12T00:00:00.000Z' }),
    bid: makeBid(),
    actor: 'seller',
    actorUserId: 'seller_1',
    now: NOW,
  });
  assert.equal(result.httpStatus, 409);
  assert.equal(result.code, 'AUCTION_NOT_LIVE');
});

// The client contract (frontend services/marketApi.ts cancelAuctionBid):
// the cancel body's `reason` key carries the OPTIONAL SELLER NOTE — free
// text surfaced in the bidder's notification and the compliance audit. It
// is not, and never becomes, the stored retraction reason: the route pins
// reason = SELLER_BID_CANCEL_REASON and passes the note as sellerNote
// (index.ts cancel handler). These two mirrors pin that split.

test('cancel: the seller note never becomes the stored reason — reason is pinned to seller_cancelled', () => {
  // Mirror of the route's call shape: bodySchema.safeParse → { reason?: note }
  // → runAuctionBidRetraction({ reason: SELLER_BID_CANCEL_REASON, sellerNote }).
  const bodySchemaNote = (body: unknown): { sellerNote: string | null } => {
    const parsed = (body as { reason?: unknown } | null)?.reason;
    return { sellerNote: typeof parsed === 'string' && parsed.length > 0 ? parsed : null };
  };
  const note = 'Sold elsewhere — sorry!';
  const { sellerNote } = bodySchemaNote({ reason: note });
  assert.equal(sellerNote, note, 'the note rides through for the notification');
  // The stored value is the route's constant, whatever the note said.
  const storedReason = SELLER_BID_CANCEL_REASON;
  assert.equal(storedReason, 'seller_cancelled');
  assert.notEqual(storedReason, note);
  // And the note is not a retraction-reason enum value either — the
  // bidder-route validator would refuse it as a reason.
  assert.equal(validateRetractionReason({ reason: note }).ok, false);
});

test('cancel: retry after an ambiguous failure is safe — the second attempt hits the retracted_at gate', () => {
  // First attempt committed, response lost: the participation is marked.
  const bidAfterCommit = makeBid({ retracted_at: '2025-06-15T11:59:00.000Z' });
  const retry = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: bidAfterCommit,
    actor: 'seller',
    actorUserId: 'seller_1',
    now: NOW,
  });
  // The gate refuses a second withdrawal — the client reads this code as
  // "already removed", never as a fresh success (§11 unknown-outcome rule).
  assert.equal(retry.httpStatus, 409);
  assert.equal(retry.code, 'BID_ALREADY_RETRACTED');
  // The ledger is not double-applied: the mark exists once, the resolver
  // only ever sees retracted_at IS NULL rows.
  const second = evaluateRetractionDecision({
    auction: makeLiveAuction(),
    bid: makeBid({ retracted_at: '2025-06-15T11:59:30.000Z' }),
    actor: 'seller',
    actorUserId: 'seller_1',
    now: NOW,
  });
  assert.equal(second.code, 'BID_ALREADY_RETRACTED');
});

// ═══════════════════════════════════════════════════════════════
// SECOND-PRICE RECOMPUTE — real resolvePostRetractionResolution
// ═══════════════════════════════════════════════════════════════

test('recompute: no rows remain → starting_bid floor, no leader', () => {
  const resolution = resolvePostRetractionResolution({
    rows: [],
    incrementGbp: 1,
    startingBidGbp: 10,
  });
  assert.equal(resolution.leadingBidderId, null);
  assert.equal(resolution.leadingBidId, null);
  assert.equal(resolution.currentBidGbp, 10);
});

test('recompute: a single remaining row leads at its own amount', () => {
  const resolution = resolvePostRetractionResolution({
    rows: [{ id: 7, bidderId: 'bidder_2', amountGbp: 60, maxBidGbp: 70 }],
    incrementGbp: 1,
    startingBidGbp: 10,
  });
  assert.equal(resolution.leadingBidderId, 'bidder_2');
  assert.equal(resolution.leadingBidId, 7);
  assert.equal(resolution.currentBidGbp, 60);
});

test('recompute: leader retraction re-resolves second-price over remaining rows', () => {
  // Ledger: A@50 plain; B@60 (ceiling 70, takeover — no defence); C@55.
  // B retracts → remaining C@55, A@50 → C leads at 50 + 1 = 51.
  const resolution = retractAndResolve(
    [
      { id: 1, bidderId: 'A', amountGbp: 50, maxBidGbp: null, retracted: false },
      { id: 2, bidderId: 'B', amountGbp: 60, maxBidGbp: 70, retracted: false },
      { id: 3, bidderId: 'C', amountGbp: 55, maxBidGbp: null, retracted: false },
    ],
    'B',
  );
  assert.equal(resolution.leadingBidderId, 'C');
  assert.equal(resolution.leadingBidId, 3);
  assert.equal(resolution.currentBidGbp, 51);
});

test('recompute: resolved price is capped by the new leader\'s armed ceiling', () => {
  // B retracts; C leads with ceiling 52 vs A@50 → min(52, 51) = 51.
  const capped = retractAndResolve(
    [
      { id: 1, bidderId: 'A', amountGbp: 50, maxBidGbp: null, retracted: false },
      { id: 2, bidderId: 'B', amountGbp: 60, maxBidGbp: 70, retracted: false },
      { id: 3, bidderId: 'C', amountGbp: 55, maxBidGbp: 50.5, retracted: false },
    ],
    'B',
  );
  // min(top ceiling 50.5, 50 + 1) = 50.5
  assert.equal(capped.leadingBidderId, 'C');
  assert.equal(capped.currentBidGbp, 50.5);
});

test('recompute: same-bidder ladder is not a second-price anchor — leader stays at their top row', () => {
  // Classic proxy ledger: A@50 ceiling 100; B bids 60 max 70 → B@60 then
  // A auto-defends at 61 (max 100). B retracts ALL of their rows →
  // remaining A@61 (ceil 100), A@50 — every live row is A's. The A@50
  // row is A's own earlier bid, never competition: A leads at their top
  // row's £61 — the binding commitment the settlement sweep crowns —
  // not £51 against themselves.
  const resolution = retractAndResolve(
    [
      { id: 1, bidderId: 'A', amountGbp: 50, maxBidGbp: 100, retracted: false },
      { id: 2, bidderId: 'B', amountGbp: 60, maxBidGbp: 70, retracted: false },
      { id: 3, bidderId: 'A', amountGbp: 61, maxBidGbp: 100, retracted: false },
    ],
    'B',
  );
  assert.equal(resolution.leadingBidderId, 'A');
  assert.equal(resolution.leadingBidId, 3);
  assert.equal(resolution.currentBidGbp, 61);
});

test('recompute: participation is the unit — every row the bidder owns retracts together', () => {
  // B's ceiling row AND B's auto-advance row both die. Remaining: A@50.
  const ledger = [
    { id: 1, bidderId: 'A', amountGbp: 50, maxBidGbp: null, retracted: false },
    { id: 2, bidderId: 'B', amountGbp: 60, maxBidGbp: 150, retracted: false },
    { id: 3, bidderId: 'B', amountGbp: 101, maxBidGbp: 150, retracted: false }, // B's auto-advance
    { id: 4, bidderId: 'A', amountGbp: 61, maxBidGbp: 100, retracted: false },  // A's auto-defence
  ];
  const resolution = retractAndResolve(ledger, 'B');
  // Live rows: A@61 (ceil 100), A@50 — all A's ladder → leader A at
  // their top row's amount (61), never re-priced against their own
  // earlier row.
  assert.equal(resolution.leadingBidderId, 'A');
  assert.equal(resolution.currentBidGbp, 61);
  // All of B's rows are marked — none remain live.
  assert.equal(ledger.filter((r) => r.bidderId === 'B').every((r) => r.retracted), true);
});

test('recompute: retracted rows are invisible to leader resolution', () => {
  // If the retracted top row leaked into resolution it would still lead —
  // the resolver only ever sees retracted_at IS NULL rows.
  const resolution = resolvePostRetractionResolution({
    rows: [
      { id: 2, bidderId: 'C', amountGbp: 55, maxBidGbp: null },
      { id: 1, bidderId: 'A', amountGbp: 50, maxBidGbp: null },
    ],
    incrementGbp: 1,
    startingBidGbp: 10,
  });
  assert.equal(resolution.leadingBidderId, 'C');
  assert.equal(resolution.currentBidGbp, 51);
});

test('recompute: tie goes to the NEWEST row (id DESC) — the unified winner rule', () => {
  const resolution = resolvePostRetractionResolution({
    rows: [
      { id: 9, bidderId: 'newest', amountGbp: 50, maxBidGbp: null },
      { id: 4, bidderId: 'older', amountGbp: 50, maxBidGbp: null },
    ],
    incrementGbp: 1,
    startingBidGbp: 10,
  });
  assert.equal(resolution.leadingBidderId, 'newest');
  // Second-highest amount is also 50 → price = min(50, 51) = 50.
  assert.equal(resolution.currentBidGbp, 50);
});

test('recompute: increment floor of 0.01 applies', () => {
  const resolution = resolvePostRetractionResolution({
    rows: [
      { id: 2, bidderId: 'C', amountGbp: 55, maxBidGbp: null },
      { id: 1, bidderId: 'A', amountGbp: 50, maxBidGbp: null },
    ],
    incrementGbp: 0,
    startingBidGbp: 10,
  });
  assert.equal(resolution.currentBidGbp, 50.01);
});

test('recompute: same-bidder runner-up can never re-price the leader against themselves', () => {
  // The exact settlement-divergence ledger: A@80, B@79, A@50. B
  // retracts → remaining A@80, A@50. The A@50 row is A's own earlier
  // bid — anchoring on it would publish ~£50 while the sweep crowns
  // the £80 row. The leader leads at their top row's amount: £80.
  const resolution = retractAndResolve(
    [
      { id: 1, bidderId: 'A', amountGbp: 80, maxBidGbp: null, retracted: false },
      { id: 2, bidderId: 'B', amountGbp: 79, maxBidGbp: null, retracted: false },
      { id: 3, bidderId: 'A', amountGbp: 50, maxBidGbp: null, retracted: false },
    ],
    'B',
    1,
    5,
  );
  assert.equal(resolution.leadingBidderId, 'A');
  assert.equal(resolution.leadingBidId, 1);
  assert.equal(resolution.currentBidGbp, 80);
});

test('recompute: a different-bidder row below the leader\'s ladder still anchors the second price', () => {
  // Remaining A@80, A@50, C@45 — the anchor is C's £45 (top live row of
  // a DIFFERENT bidder), skipping A's own £50 row: price = min(80, 46).
  const resolution = resolvePostRetractionResolution({
    rows: [
      { id: 1, bidderId: 'A', amountGbp: 80, maxBidGbp: null },
      { id: 3, bidderId: 'A', amountGbp: 50, maxBidGbp: null },
      { id: 7, bidderId: 'C', amountGbp: 45, maxBidGbp: null },
    ],
    incrementGbp: 1,
    startingBidGbp: 5,
  });
  assert.equal(resolution.leadingBidderId, 'A');
  assert.equal(resolution.currentBidGbp, 46);
});

test('recompute: scaled increment uses the surviving runner-up tier, not the old resolved price tier', () => {
  // A proxy book previously crossed from £49 to £51 using the £49 tier's £2
  // step. If a retraction leaves a £100 ceiling against that £49 runner-up,
  // the surviving book still resolves at £51. Applying the new-standing
  // £51 tier's £5 step would incorrectly reprice it to £54.
  const runnerUpGbp = 49;
  const rows = [
    { id: 3, bidderId: 'leader', amountGbp: 51, maxBidGbp: 100 },
    { id: 2, bidderId: 'runner-up', amountGbp: runnerUpGbp, maxBidGbp: null },
  ];
  const incrementGbp = resolvePostRetractionIncrementGbp({
    rows,
    fallbackCurrentBidGbp: 51,
    sellerMinIncrementGbp: 1,
  });
  const resolution = resolvePostRetractionResolution({
    rows,
    incrementGbp,
    startingBidGbp: 5,
  });

  assert.equal(incrementGbp, 2);
  assert.equal(resolution.currentBidGbp, 51);
});

test('recompute: sole-bidder retraction leaves a lone leader at their top row — never below it', () => {
  // B retracts their only row; A@80, A@50 remain → all one bidder.
  const resolution = retractAndResolve(
    [
      { id: 1, bidderId: 'A', amountGbp: 80, maxBidGbp: null, retracted: false },
      { id: 2, bidderId: 'B', amountGbp: 79, maxBidGbp: null, retracted: false },
      { id: 3, bidderId: 'A', amountGbp: 50, maxBidGbp: null, retracted: false },
      { id: 4, bidderId: 'B', amountGbp: 70, maxBidGbp: null, retracted: false },
    ],
    'B',
  );
  assert.equal(resolution.currentBidGbp, 80);
});

// ═══════════════════════════════════════════════════════════════
// FINAL-12H PARTICIPATION WINDOW — the targeted row's freshness is
// irrelevant; the bidder's OLDEST live manual row is what the window
// binds (mirror of the route's oldest-live-non-auto lookup).
// ═══════════════════════════════════════════════════════════════

test('window: fresh minimum bid inside final 12h cannot launder a stale participation', () => {
  // Vector (a): bidder's earliest binding bid is 2h old (window-closed
  // age) — a 30-minute-old top-up bid does not reopen retraction for
  // the whole participation.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T18:00:00.000Z' }), // 6h out
    bid: makeBid({ created_at: '2025-06-15T11:30:00.000Z' }), // targeted row: 30min old
    oldestLiveManualBidCreatedAt: '2025-06-15T10:00:00.000Z', // earliest binding bid: 2h old
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.allowed, false);
  assert.equal(result.code, 'RETRACTION_WINDOW_CLOSED');
});

test('window: a fresh proxy auto row cannot qualify a stale participation', () => {
  // Vector (b): server-written auto rows always carry a fresh
  // created_at — targeting one must not bypass the window. The bidder's
  // oldest live MANUAL row is 2h old → closed.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T18:00:00.000Z' }),
    bid: makeBid({ id: 99, created_at: '2025-06-15T11:55:00.000Z' }), // fresh auto row, 5min old
    oldestLiveManualBidCreatedAt: '2025-06-15T10:00:00.000Z',
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.code, 'RETRACTION_WINDOW_CLOSED');
});

test('window: retracting the newest manual row is still denied when the oldest is stale', () => {
  // The targeted row is a genuine manual bid placed 30min ago — alone
  // it would satisfy the ≤60min rule — but the participation began 3h
  // ago and retracts wholesale, so the window is closed.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T18:00:00.000Z' }),
    bid: makeBid({ created_at: '2025-06-15T11:30:00.000Z' }),
    oldestLiveManualBidCreatedAt: '2025-06-15T09:00:00.000Z',
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.code, 'RETRACTION_WINDOW_CLOSED');
});

test('window: auto-only participation never qualifies inside the close window', () => {
  // No live manual row at all — auto rows cannot qualify a bidder, so
  // inside the final 12h the retraction is denied.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T18:00:00.000Z' }),
    bid: makeBid({ created_at: '2025-06-15T11:55:00.000Z' }),
    oldestLiveManualBidCreatedAt: null,
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.code, 'RETRACTION_WINDOW_CLOSED');
});

test('window: oldest manual row ≤60min old inside final 12h still retracts', () => {
  // The whole participation is fresh — the window binds the oldest
  // row and it passes.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T18:00:00.000Z' }),
    bid: makeBid({ created_at: '2025-06-15T11:50:00.000Z' }),
    oldestLiveManualBidCreatedAt: '2025-06-15T11:10:00.000Z', // 50min old
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

test('window: stale participation outside the close window still retracts (≥12h rule)', () => {
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-20T00:00:00.000Z' }), // days out
    bid: makeBid({ created_at: '2025-06-15T11:55:00.000Z' }),
    oldestLiveManualBidCreatedAt: '2025-06-10T00:00:00.000Z', // days old
    actor: 'bidder',
    actorUserId: 'bidder_1',
    reason: 'wrong_amount',
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

test('window: seller-cancel is not participation-window gated', () => {
  // Even a days-old binding bid inside the last hour cancels — the
  // window only binds the bidder path.
  const result = evaluateRetractionDecision({
    auction: makeLiveAuction({ ends_at: '2025-06-15T13:00:00.000Z' }), // 1h out
    bid: makeBid({ bidder_id: 'bidder_7', created_at: '2025-06-10T00:00:00.000Z' }),
    oldestLiveManualBidCreatedAt: '2025-06-10T00:00:00.000Z',
    actor: 'seller',
    actorUserId: 'seller_1',
    now: NOW,
  });
  assert.equal(result.allowed, true);
});

// ═══════════════════════════════════════════════════════════════
// BUY NOW NEVER RE-ARMS — mirror of the buy-now route's ever-bid gate
// and the detail serve's buyNowWithdrawn projection.
// ═══════════════════════════════════════════════════════════════

// The wire gate: EXISTS (SELECT 1 FROM auction_bids WHERE auction_id)
// — bid HISTORY, not bid_count. A sole-bidder retraction rewrites
// bid_count to 0 but the ledger rows persist, so Buy Now stays
// withdrawn forever once bidding opened.
function evaluateBuyNowGate(input: { hasBidHistory: boolean }): 'available' | 'BUY_NOW_WITHDRAWN' {
  return input.hasBidHistory ? 'BUY_NOW_WITHDRAWN' : 'available';
}

// The detail projection: buyNowWithdrawn mirrors the same EXISTS read
// so the CTA stays hidden when every bid row is retracted (bidCount
// alone would read 0 and resurface it).
function projectBuyNowWithdrawn(input: { hasBidHistory: boolean }): boolean {
  return input.hasBidHistory;
}

test('buy-now: sole-bidder full retraction does not re-arm Buy Now', () => {
  // bid_count was rewritten to 0, but a ledger row exists → withdrawn.
  assert.equal(evaluateBuyNowGate({ hasBidHistory: true }), 'BUY_NOW_WITHDRAWN');
  assert.equal(projectBuyNowWithdrawn({ hasBidHistory: true }), true);
});

test('buy-now: retracted rows still count — bid history includes dead ledger', () => {
  // Even when every bid row is retracted, history exists → withdrawn.
  assert.equal(evaluateBuyNowGate({ hasBidHistory: true }), 'BUY_NOW_WITHDRAWN');
});

test('buy-now: an auction that never saw a bid keeps Buy Now armed', () => {
  assert.equal(evaluateBuyNowGate({ hasBidHistory: false }), 'available');
  assert.equal(projectBuyNowWithdrawn({ hasBidHistory: false }), false);
});

// ═══════════════════════════════════════════════════════════════
// RETRACTED REASON SCOPING — mirror of the bid-history + bidActivity
// projection: the reason is private to the bid owner and the seller.
// ═══════════════════════════════════════════════════════════════

function projectRetractedReason(input: {
  viewerUserId: string | null;
  bidBidderId: string;
  auctionSellerId: string;
  retractedReason: string | null;
}): string | null {
  const { viewerUserId, bidBidderId, auctionSellerId, retractedReason } = input;
  return viewerUserId !== null &&
    (viewerUserId === bidBidderId || viewerUserId === auctionSellerId)
    ? retractedReason
    : null;
}

test('retracted_reason: the bid owner sees their own reason', () => {
  assert.equal(
    projectRetractedReason({
      viewerUserId: 'bidder_1',
      bidBidderId: 'bidder_1',
      auctionSellerId: 'seller_1',
      retractedReason: 'wrong_amount',
    }),
    'wrong_amount',
  );
});

test('retracted_reason: the auction seller sees the reason', () => {
  assert.equal(
    projectRetractedReason({
      viewerUserId: 'seller_1',
      bidBidderId: 'bidder_1',
      auctionSellerId: 'seller_1',
      retractedReason: 'seller_unreachable',
    }),
    'seller_unreachable',
  );
});

test('retracted_reason: other authenticated viewers get null', () => {
  assert.equal(
    projectRetractedReason({
      viewerUserId: 'bidder_2',
      bidBidderId: 'bidder_1',
      auctionSellerId: 'seller_1',
      retractedReason: 'wrong_amount',
    }),
    null,
  );
});

test('retracted_reason: anonymous viewers get null', () => {
  assert.equal(
    projectRetractedReason({
      viewerUserId: null,
      bidBidderId: 'bidder_1',
      auctionSellerId: 'seller_1',
      retractedReason: 'seller_cancelled',
    }),
    null,
  );
});

// ═══════════════════════════════════════════════════════════════
// RETRACTED EVENT PAYLOAD — the public auction topic must not unmask
// who dropped out (the masked-ledger grammar).
// ═══════════════════════════════════════════════════════════════

// Mirrors the auction:{id} publishRealtimeEvent payload — identity is
// deliberately absent; private notifications carry bidderId instead.
function buildRetractedTopicPayload(input: {
  auctionId: string;
  bidCount: number;
  currentBidGbp: number;
  minimumNextBidGbp: number;
}): Record<string, unknown> {
  return {
    auctionId: input.auctionId,
    bidCount: input.bidCount,
    currentBidGbp: input.currentBidGbp,
    minimumNextBidGbp: input.minimumNextBidGbp,
  };
}

test('retracted event: auction topic payload carries no bidderId', () => {
  const payload = buildRetractedTopicPayload({
    auctionId: 'auc_1',
    bidCount: 2,
    currentBidGbp: 51,
    minimumNextBidGbp: 52,
  });
  assert.equal('bidderId' in payload, false);
  assert.equal(payload.auctionId, 'auc_1');
  assert.equal(payload.bidCount, 2);
  assert.equal(payload.currentBidGbp, 51);
});

// ═══════════════════════════════════════════════════════════════
// NOTIFICATION WIRING — the emitted event type is registered
// ═══════════════════════════════════════════════════════════════

test('auction_bid_retracted is registered in the V2 notification registry and maps to auctionAlerts', () => {
  const meta = NOTIFICATION_EVENT_REGISTRY['auction_bid_retracted'];
  assert.ok(meta, 'auction_bid_retracted missing from NOTIFICATION_EVENT_REGISTRY');
  assert.equal(meta.semanticRole, 'auction');
  assert.equal(mapEventToPushCategory('auction_bid_retracted'), 'auctionAlerts');
});
