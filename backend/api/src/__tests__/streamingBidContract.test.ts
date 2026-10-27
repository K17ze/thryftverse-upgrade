// Streaming bid-contract tests — cover the POST /streaming/sessions/:id/bids
// idempotency + lot-pinning contract and the lookup-by-key recovery endpoint
// added in the Oct-16 upgrade:
//   - clientBidId is the attempt's durable dedupe key (bidder-scoped): a
//     same-key retry replays the committed row verbatim (idempotent: true)
//     instead of writing a second bid — even though the lot moved on
//   - a key replayed with a different amount or a different lotId 409s
//     IDEMPOTENCY_PAYLOAD_MISMATCH; a key committed in another session 409s
//     CLIENT_BID_ID_REUSED
//   - lotId pinning: a bid created for lot A must not silently land on lot B
//     after a rollover — the pinned-lot check under FOR UPDATE 409s
//     LOT_MISMATCH; the pin accepts either the live_lots id or its listing id
//   - the server deadline is authoritative for NEW bids (LOT_BIDDING_CLOSED)
//     while a committed bid's replay still reports its own success
//   - GET .../bids/lookup-by-key/:clientBidId is read-only recovery:
//     `acknowledged` (with the durable status — a recorded rejection stays a
//     rejection) for the bidder's own key, 404 `safe_to_retry` for another
//     bidder's key, an unknown key, or a key committed under a different
//     session
//
// Same mock-harness pattern as liveLotTiming.test.ts: node:test, an ESM load
// hook stubbing lib/realtime + lib/orderChatCards, a mock app capturing
// handlers, and a mock pg whose `connect()` client answers the transactional
// bid writes — with live_shopping_bids modelled as a real array so same-key
// replays resolve against what the INSERT actually committed.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { randomUUID } from 'node:crypto';

const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/realtime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'export async function publishRealtimeEvent() { return 0; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  "  if (url.includes('/lib/orderChatCards')) {",
  '    return {',
  '      format: "module",',
  "      source: 'export async function emitOrderCommerceCard() { return null; }',",
  '      shortCircuit: true,',
  '    };',
  '  }',
  '  return nextLoad(url, context);',
  '}',
].join('\n');
register(
  'data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64'),
  import.meta.url,
);

const { registerStreamingRoutes } = await import('../routes/streaming.js');

// ── Mock Fastify / pg harness ────────────────────────────────────────────────

interface CapturedRequest {
  body: unknown;
  params: Record<string, string>;
  authUser?: { userId?: string; role?: string };
}

interface MockReply {
  code: (c: number) => MockReply;
  _sentCode: number;
}

type RouteHandler = (
  request: CapturedRequest,
  reply: MockReply,
) => Promise<unknown> | unknown;

interface QueryCall {
  sql: string;
  args: unknown[];
}

interface PoolClient {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[] }>;
  release: () => void;
}

function createMockApp() {
  const handlers = new Map<string, RouteHandler>();
  const capture = (
    method: string,
    path: string,
    optsOrHandler: unknown,
    maybeHandler?: RouteHandler,
  ) => {
    handlers.set(`${method} ${path}`, maybeHandler ?? (optsOrHandler as RouteHandler));
  };
  const app = {
    post: (p: string, o: unknown, h?: RouteHandler) => capture('POST', p, o, h),
    get: (p: string, o: unknown, h?: RouteHandler) => capture('GET', p, o, h),
    put: (p: string, o: unknown, h?: RouteHandler) => capture('PUT', p, o, h),
    delete: (p: string, o: unknown, h?: RouteHandler) => capture('DELETE', p, o, h),
    patch: (p: string, o: unknown, h?: RouteHandler) => capture('PATCH', p, o, h),
  };
  return {
    app: app as unknown as Parameters<typeof registerStreamingRoutes>[0]['app'],
    handlers,
  };
}

function createMockReply(): MockReply {
  const reply: MockReply = { _sentCode: 200, code: () => reply };
  reply.code = (c: number) => {
    reply._sentCode = c;
    return reply;
  };
  return reply;
}

async function invoke(
  handlers: Map<string, RouteHandler>,
  method: 'GET' | 'POST',
  path: string,
  request: Partial<CapturedRequest> & { params?: Record<string, string> },
) {
  const handler = handlers.get(`${method} ${path}`);
  assert.ok(handler, `route ${method} ${path} was not registered`);
  const reply = createMockReply();
  const result = await handler(
    { body: {}, params: {}, ...request } as CapturedRequest,
    reply,
  );
  return { result, reply };
}

// ── Row factories ────────────────────────────────────────────────────────────

const SESSION_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'sess-1',
  title: 'Live auction',
  host_user_id: 'host-1',
  status: 'live',
  room_url: 'ws://localhost:7880',
  recording_url: null,
  recording_enabled: false,
  max_viewers: 100,
  viewer_count: 5,
  metadata: {},
  created_at: new Date().toISOString(),
  started_at: new Date().toISOString(),
  ended_at: null,
  scheduled_start_at: null,
  like_count: '0',
  ...overrides,
});

/** The FOR UPDATE lock row — live_lots joined to the pinned current lot. */
const LOCKED_LOT = (overrides: Record<string, unknown> = {}) => ({
  id: 'lot-1',
  session_id: 'sess-1',
  listing_id: 'listing-1',
  position: 0,
  status: 'open',
  currency: 'GBP',
  start_price_minor: '0',
  reserve_price_minor: null,
  min_increment_minor: '100',
  opens_at: new Date().toISOString(),
  closes_at: null,
  version: 1,
  high_bid_id: null,
  high_bid_minor: '0',
  high_bidder_id: null,
  winner_id: null,
  order_id: null,
  extension_count: 0,
  buy_now_price_minor: null,
  // Joined fields the bid path re-checks.
  seller_id: 'host-1',
  listing_status: 'active',
  lot_title: 'Y2K utility bag',
  ...overrides,
});

/** The live_shopping_current_lots projection row (SELECT * shape). */
const PROJECTION = (overrides: Record<string, unknown> = {}) => ({
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  current_price: '0',
  bid_count: 0,
  status: 'open',
  opens_at: null,
  closes_at: null,
  high_bidder_id: null,
  winner_id: null,
  updated_at: new Date().toISOString(),
  ...overrides,
});

/** The joined current-lot row fetchCurrentLotRow returns (c.* + lot fields). */
const CURRENT_LOT = (overrides: Record<string, unknown> = {}) => ({
  ...PROJECTION(),
  lot_id: 'lot-1',
  lot_status: 'open',
  lot_winner_id: null,
  lot_order_id: null,
  lot_closes_at: null,
  lot_extension_count: 0,
  lot_min_increment_minor: '100',
  lot_start_price_minor: '0',
  lot_buy_now_price_minor: null,
  lot_title: 'Y2K utility bag',
  lot_image_url: null,
  high_bidder_username: null,
  ...overrides,
});

/** A committed live_shopping_bids row (replay/lookup SELECT shape). */
const BID_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: randomUUID(),
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  lot_id: 'lot-1',
  bidder_id: 'bidder-1',
  amount: '60',
  client_bid_id: randomUUID(),
  status: 'accepted',
  max_bid_gbp: null,
  is_proxy: false,
  rejection_code: null,
  created_at: new Date().toISOString(),
  ...overrides,
});

// ── Bid-route db/client mock ─────────────────────────────────────────────────

function createBidDb(opts: {
  /** fetchSessionRow result (null → STREAM_NOT_FOUND). */
  session?: Record<string, unknown> | null;
  /** The pinned lot the FOR UPDATE lock returns (null → NO_CURRENT_LOT). */
  lockedLot?: Record<string, unknown> | null;
  /** Projection row for the in-transaction current_lots SELECT. */
  projection?: Record<string, unknown> | null;
  /** Joined row fetchCurrentLotRow returns on replay / lookup-by-key. */
  currentLot?: Record<string, unknown> | null;
  /** Incumbent's top accepted ledger row for proxy resolution. */
  topBidRow?: Record<string, unknown> | null;
  /** Live bids table — the INSERT path appends committed rows here. */
  bids?: Record<string, unknown>[];
  /** users.id → username for masked-handle reads. */
  usernames?: Record<string, string | null>;
}) {
  const queryCalls: QueryCall[] = [];
  const bids = opts.bids ?? [];

  const client: PoolClient = {
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      // Pinned-lot lock (live_lots ⋈ live_shopping_current_lots).
      if (sql.includes('FROM live_lots') && sql.includes('FOR UPDATE')) {
        if (!opts.lockedLot) return { rows: [] };
        // Mirror the `(l.closes_at IS NOT NULL AND l.closes_at <= NOW()) AS
        // due_now` column that lock select now computes on the database clock,
        // so the LOT_BIDDING_CLOSED assertion below is still decided by the
        // stored deadline and not by a column the fake never filled.
        const closesAt = opts.lockedLot.closes_at
          ? Date.parse(String(opts.lockedLot.closes_at))
          : null;
        return {
          rows: [{ ...opts.lockedLot, due_now: closesAt !== null && closesAt <= Date.now() }],
        };
      }
      // Armed-ceiling read — top accepted ledger row on the locked lot.
      if (
        sql.includes('FROM live_shopping_bids') &&
        sql.includes("status = 'accepted'")
      ) {
        return { rows: opts.topBidRow ? [opts.topBidRow] : [] };
      }
      if (sql.includes('INSERT INTO live_shopping_bids')) {
        // args: (id, session, listing, lot_number, bidder, amount, lot_id,
        //        client_bid_id, max_bid_gbp, is_proxy, is_auto)
        bids.push(
          BID_ROW({
            id: args[0],
            session_id: args[1],
            listing_id: args[2],
            lot_number: args[3],
            bidder_id: args[4],
            amount: String(args[5]),
            lot_id: args[6],
            client_bid_id: args[7],
            max_bid_gbp: args[8] == null ? null : String(args[8]),
            is_proxy: args[9] === true,
          }),
        );
        return { rows: [] };
      }
      if (sql.includes('FROM live_shopping_current_lots')) {
        return {
          rows:
            opts.projection === null
              ? []
              : [opts.projection ?? PROJECTION()],
        };
      }
      if (sql.includes('UPDATE live_lots') && sql.includes('make_interval')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_lots')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_shopping_current_lots')) {
        // UPDATE ... RETURNING * — args bind (session, currentPrice,
        // bidCountDelta, leadingBidderId).
        const base = opts.projection ?? PROJECTION();
        return {
          rows: [
            PROJECTION({
              ...base,
              current_price: String(args[1]),
              bid_count: Number(base.bid_count ?? 0) + Number(args[2]),
              high_bidder_id: args[3],
            }),
          ],
        };
      }
      return { rows: [] };
    },
    release: () => {},
  };

  const db = {
    queryCalls,
    bids,
    client,
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });
      // clientBidId dedupe read (bid POST) + lookup-by-key recovery read —
      // both scope by (bidder_id, client_bid_id).
      if (sql.includes('FROM live_shopping_bids')) {
        return {
          rows: bids.filter(
            (b) => b.bidder_id === args[0] && b.client_bid_id === args[1],
          ),
        };
      }
      if (sql.includes('FROM live_shopping_sessions')) {
        return {
          rows: opts.session === null ? [] : [opts.session ?? SESSION_ROW()],
        };
      }
      if (sql.includes('FROM live_shopping_current_lots')) {
        return {
          rows:
            opts.currentLot === null ? [] : [opts.currentLot ?? CURRENT_LOT()],
        };
      }
      if (sql.includes('FROM users')) {
        const usernames = opts.usernames ?? {};
        if (sql.includes('ANY($1')) {
          const ids = (args[0] as string[]) ?? [];
          return {
            rows: ids
              .filter((id) => id in usernames)
              .map((id) => ({ id, username: usernames[id] })),
          };
        }
        const id = String(args[0]);
        return {
          rows: id in usernames ? [{ username: usernames[id] }] : [],
        };
      }
      return { rows: [] };
    },
    connect: async () => client,
  };
  return db;
}

function setup(db: ReturnType<typeof createBidDb>) {
  const { app, handlers } = createMockApp();
  const notifications: Record<string, unknown>[] = [];
  registerStreamingRoutes({
    app,
    db: db as unknown as Parameters<typeof registerStreamingRoutes>[0]['db'],
    createApiError: ((code: string, message: string) =>
      Object.assign(new Error(message), { code })) as Parameters<
      typeof registerStreamingRoutes
    >[0]['createApiError'],
    resolveAuthenticatedUserId: ((request: CapturedRequest) =>
      request.authUser?.userId ?? 'user-1') as Parameters<
      typeof registerStreamingRoutes
    >[0]['resolveAuthenticatedUserId'],
    queueUserNotification: (async (input: Record<string, unknown>) => {
      notifications.push(input);
      return `evt_${notifications.length}`;
    }) as Parameters<typeof registerStreamingRoutes>[0]['queueUserNotification'],
  });
  return { handlers, notifications };
}

const BIDS_PATH = '/streaming/sessions/:sessionId/bids';
const LOOKUP_PATH =
  '/streaming/sessions/:sessionId/bids/lookup-by-key/:clientBidId';

const postBid = (
  handlers: Map<string, RouteHandler>,
  body: Record<string, unknown>,
  sessionId = 'sess-1',
  bidderId = 'bidder-1',
) =>
  invoke(handlers, 'POST', BIDS_PATH, {
    params: { sessionId },
    body,
    authUser: { userId: bidderId, role: 'viewer' },
  });

const bidInserts = (db: ReturnType<typeof createBidDb>) =>
  db.queryCalls.filter((c) => c.sql.includes('INSERT INTO live_shopping_bids'));

// ── clientBidId idempotent replay ────────────────────────────────────────────

describe('POST /streaming/sessions/:sessionId/bids clientBidId idempotency', () => {
  it('a same-key retry replays the committed bid — no second insert, same bid id', async () => {
    const db = createBidDb({
      lockedLot: LOCKED_LOT(),
      currentLot: CURRENT_LOT({ high_bidder_id: 'bidder-1' }),
      usernames: { 'bidder-1': 'marcuse' },
    });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const first = await postBid(handlers, {
      amount: 60,
      clientBidId,
      lotId: 'lot-1',
    });
    assert.equal(first.reply._sentCode, 201);
    const accepted = first.result as {
      ok: boolean;
      bid: { id: string; amount: number; bidderId: string };
    };
    assert.equal(accepted.ok, true);
    assert.equal(bidInserts(db).length, 1, 'first attempt commits one bid row');
    assert.equal(bidInserts(db)[0].args[7], clientBidId);

    // The retry — as if the first response was lost on the wire.
    const second = await postBid(handlers, {
      amount: 60,
      clientBidId,
      lotId: 'lot-1',
    });
    assert.equal(second.reply._sentCode, 200);
    const replay = second.result as {
      ok: boolean;
      success: boolean;
      idempotent: boolean;
      bid: {
        id: string;
        amount: number;
        bidderHandleMasked: string;
        maxBid: number | null;
        isProxy: boolean;
      };
      isHighBidder: boolean;
      maxBidActive: boolean;
    };
    assert.equal(replay.ok, true);
    assert.equal(replay.success, true);
    assert.equal(replay.idempotent, true, 'replay must flag idempotent');
    assert.equal(
      replay.bid.id,
      accepted.bid.id,
      'replay echoes the durable row, not a new bid',
    );
    assert.equal(replay.bid.amount, 60);
    // The wire never carries a raw bidder id — the masked handle replays too.
    assert.equal(replay.bid.bidderHandleMasked, 'm***e');
    assert.equal(replay.bid.maxBid, null);
    assert.equal(replay.bid.isProxy, false);
    assert.equal(replay.isHighBidder, true);

    assert.equal(
      bidInserts(db).length,
      1,
      'a replayed key must not write a second bid row',
    );
  });

  it('replays even after the pinned lot rolled over — the committed outcome outranks the state gates', async () => {
    // The retry would hit LOT_MISMATCH if it reached the transaction (the
    // pinned lot is now lot-2) — but the durable replay resolves first.
    const db = createBidDb({
      lockedLot: LOCKED_LOT(),
      usernames: { 'bidder-1': 'marcuse' },
    });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const first = await postBid(handlers, { amount: 60, clientBidId, lotId: 'lot-1' });
    assert.equal(first.reply._sentCode, 201);

    // Rollover between the original attempt and the retry: the session's
    // pinned lot under the FOR UPDATE lock is now a different lot.
    overrideLockedLot(db.client, LOCKED_LOT({ id: 'lot-2', listing_id: 'listing-2' }));

    const second = await postBid(handlers, {
      amount: 60,
      clientBidId,
      lotId: 'lot-1',
    });
    assert.equal(second.reply._sentCode, 200);
    const replay = second.result as { idempotent: boolean; success: boolean };
    assert.equal(replay.success, true);
    assert.equal(replay.idempotent, true);
    assert.equal(
      bidInserts(db).length,
      1,
      'the replay must never reach the insert path',
    );
  });
});

/**
 * Swap what the tx client's FOR UPDATE lock returns mid-test — models a lot
 * rollover between the original attempt and the retry.
 */
function overrideLockedLot(
  client: PoolClient,
  lockedLot: Record<string, unknown> | null,
): void {
  const base = client.query.bind(client);
  client.query = async (sql: string, args: unknown[] = []) => {
    if (sql.includes('FROM live_lots') && sql.includes('FOR UPDATE')) {
      return { rows: lockedLot ? [lockedLot] : [] };
    }
    return base(sql, args);
  };
}

// ── Payload-mismatch rejection ───────────────────────────────────────────────

describe('clientBidId replay payload mismatch', () => {
  it('409s IDEMPOTENCY_PAYLOAD_MISMATCH when the same key carries a different amount', async () => {
    const db = createBidDb({ lockedLot: LOCKED_LOT() });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const first = await postBid(handlers, { amount: 60, clientBidId, lotId: 'lot-1' });
    assert.equal(first.reply._sentCode, 201);

    const tampered = await postBid(handlers, {
      amount: 75,
      clientBidId,
      lotId: 'lot-1',
    });
    assert.equal(tampered.reply._sentCode, 409);
    const body = tampered.result as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'IDEMPOTENCY_PAYLOAD_MISMATCH');
    assert.equal(
      bidInserts(db).length,
      1,
      'a mismatched retry must not write a second bid',
    );
  });

  it('409s IDEMPOTENCY_PAYLOAD_MISMATCH when the same key targets a different lot', async () => {
    const db = createBidDb({ lockedLot: LOCKED_LOT() });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const first = await postBid(handlers, { amount: 60, clientBidId, lotId: 'lot-1' });
    assert.equal(first.reply._sentCode, 201);

    // Same key, same amount — but pinned to a different lot than the row
    // committed under (lotId is part of the attempt's identity).
    const retargeted = await postBid(handlers, {
      amount: 60,
      clientBidId,
      lotId: 'lot-9',
    });
    assert.equal(retargeted.reply._sentCode, 409);
    assert.equal(
      (retargeted.result as { code: string }).code,
      'IDEMPOTENCY_PAYLOAD_MISMATCH',
    );
    assert.equal(bidInserts(db).length, 1);
  });

  it('409s CLIENT_BID_ID_REUSED when the key committed under another session', async () => {
    const db = createBidDb({
      lockedLot: LOCKED_LOT(),
      session: SESSION_ROW({ id: 'sess-1' }),
    });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const first = await postBid(handlers, { amount: 60, clientBidId }, 'sess-1');
    assert.equal(first.reply._sentCode, 201);

    const otherSession = await postBid(
      handlers,
      { amount: 60, clientBidId, lotId: 'lot-1' },
      'sess-2',
    );
    assert.equal(otherSession.reply._sentCode, 409);
    assert.equal(
      (otherSession.result as { code: string }).code,
      'CLIENT_BID_ID_REUSED',
    );
  });
});

// ── lotId pinning across rollover ────────────────────────────────────────────

describe('lotId pinning', () => {
  it('409s LOT_MISMATCH when the pinned lot rolled over — the bid never lands on the new lot', async () => {
    // The client created the attempt against lot-1; between submit and
    // arrival the host advanced the pin to lot-2.
    const db = createBidDb({
      lockedLot: LOCKED_LOT({ id: 'lot-2', listing_id: 'listing-2' }),
    });
    const { handlers } = setup(db);

    const { result, reply } = await postBid(handlers, {
      amount: 60,
      clientBidId: randomUUID(),
      lotId: 'lot-1',
    });
    assert.equal(reply._sentCode, 409);
    const body = result as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, 'LOT_MISMATCH');

    assert.equal(
      bidInserts(db).length,
      0,
      'a mismatched attempt must not retarget the new lot',
    );
    assert.ok(
      db.queryCalls.some((c) => c.sql === 'ROLLBACK'),
      'the rolled-over attempt must roll back',
    );
  });

  it('accepts the pin by either the live_lots id or its listing id', async () => {
    const db = createBidDb({ lockedLot: LOCKED_LOT() });
    const { handlers } = setup(db);

    const byLotId = await postBid(handlers, {
      amount: 60,
      clientBidId: randomUUID(),
      lotId: 'lot-1',
    });
    assert.equal(byLotId.reply._sentCode, 201, 'aggregate lot id pin accepted');

    const byListingId = await postBid(handlers, {
      amount: 60,
      clientBidId: randomUUID(),
      lotId: 'listing-1',
    });
    assert.equal(
      byListingId.reply._sentCode,
      201,
      'listing-identity pin accepted for the same pinned lot',
    );
    assert.equal(bidInserts(db).length, 2);
  });
});

// ── Deadline gate for fresh bids ─────────────────────────────────────────────

describe('LOT_BIDDING_CLOSED', () => {
  it('rejects a new bid landing at/after closes_at even while the row reads open', async () => {
    const db = createBidDb({
      lockedLot: LOCKED_LOT({
        closes_at: new Date(Date.now() - 1_000).toISOString(),
      }),
    });
    const { handlers } = setup(db);

    const { result, reply } = await postBid(handlers, {
      amount: 60,
      clientBidId: randomUUID(),
      lotId: 'lot-1',
    });
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'LOT_BIDDING_CLOSED');
    assert.equal(
      bidInserts(db).length,
      0,
      'a post-deadline bid must never be recorded',
    );
  });
});

// ── lookup-by-key recovery endpoint ──────────────────────────────────────────

describe('GET /streaming/sessions/:sessionId/bids/lookup-by-key/:clientBidId', () => {
  it('acknowledges the bidder\'s own committed key with its durable outcome', async () => {
    const db = createBidDb({
      lockedLot: LOCKED_LOT(),
      usernames: { 'bidder-1': 'marcuse' },
    });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const placed = await postBid(handlers, { amount: 60, clientBidId, lotId: 'lot-1' });
    assert.equal(placed.reply._sentCode, 201);
    const placedBid = (placed.result as { bid: { id: string } }).bid;

    const { result, reply } = await invoke(handlers, 'GET', LOOKUP_PATH, {
      params: { sessionId: 'sess-1', clientBidId },
      authUser: { userId: 'bidder-1', role: 'viewer' },
    });
    assert.equal(reply._sentCode, 200);
    const body = result as {
      ok: boolean;
      status: string;
      bid: {
        id: string;
        sessionId: string;
        lotId: string;
        bidderId: string;
        bidderHandleMasked: string;
        amount: number;
        status: string;
        rejectionCode: string | null;
      };
      lot: unknown;
    };
    assert.equal(body.ok, true);
    assert.equal(body.status, 'acknowledged');
    assert.equal(body.bid.id, placedBid.id);
    assert.equal(body.bid.sessionId, 'sess-1');
    assert.equal(body.bid.lotId, 'lot-1');
    assert.equal(body.bid.bidderId, 'bidder-1');
    assert.equal(body.bid.bidderHandleMasked, 'm***e');
    assert.equal(body.bid.amount, 60);
    assert.equal(body.bid.status, 'accepted');
    assert.equal(body.bid.rejectionCode, null);
    assert.ok(body.lot, 'acknowledged lookups carry the current lot state');
  });

  it('is bidder-scoped — another user\'s key 404s safe_to_retry', async () => {
    const db = createBidDb({ lockedLot: LOCKED_LOT() });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const placed = await postBid(handlers, { amount: 60, clientBidId }, 'sess-1', 'bidder-1');
    assert.equal(placed.reply._sentCode, 201);

    // A different bidder holding the same key sees nothing — the dedupe key
    // is scoped to (bidder_id, client_bid_id), never global.
    const foreign = await invoke(handlers, 'GET', LOOKUP_PATH, {
      params: { sessionId: 'sess-1', clientBidId },
      authUser: { userId: 'bidder-2', role: 'viewer' },
    });
    assert.equal(foreign.reply._sentCode, 404);
    assert.deepEqual(foreign.result, { ok: false, status: 'safe_to_retry' });

    // And a key that was never placed at all retries safely.
    const unknown = await invoke(handlers, 'GET', LOOKUP_PATH, {
      params: { sessionId: 'sess-1', clientBidId: randomUUID() },
      authUser: { userId: 'bidder-1', role: 'viewer' },
    });
    assert.equal(unknown.reply._sentCode, 404);
    assert.deepEqual(unknown.result, { ok: false, status: 'safe_to_retry' });
  });

  it('404s a key committed under a different session', async () => {
    const db = createBidDb({ lockedLot: LOCKED_LOT() });
    const { handlers } = setup(db);
    const clientBidId = randomUUID();

    const placed = await postBid(handlers, { amount: 60, clientBidId }, 'sess-1');
    assert.equal(placed.reply._sentCode, 201);

    const wrongSession = await invoke(handlers, 'GET', LOOKUP_PATH, {
      params: { sessionId: 'sess-other', clientBidId },
      authUser: { userId: 'bidder-1', role: 'viewer' },
    });
    assert.equal(wrongSession.reply._sentCode, 404);
    assert.deepEqual(wrongSession.result, { ok: false, status: 'safe_to_retry' });
  });

  it('reports a committed rejection honestly — status rejected with its code', async () => {
    const clientBidId = randomUUID();
    const db = createBidDb({
      bids: [
        BID_ROW({
          client_bid_id: clientBidId,
          bidder_id: 'bidder-1',
          status: 'rejected',
          rejection_code: 'BID_TOO_LOW',
        }),
      ],
    });
    const { handlers } = setup(db);

    const { result, reply } = await invoke(handlers, 'GET', LOOKUP_PATH, {
      params: { sessionId: 'sess-1', clientBidId },
      authUser: { userId: 'bidder-1', role: 'viewer' },
    });
    assert.equal(reply._sentCode, 200);
    const body = result as {
      status: string;
      bid: { status: string; rejectionCode: string | null };
    };
    assert.equal(body.status, 'acknowledged');
    assert.equal(body.bid.status, 'rejected');
    assert.equal(body.bid.rejectionCode, 'BID_TOO_LOW');
  });
});
