// Streaming privacy-projection tests — the wire contract that raw user ids
// never reach a live.session subscriber:
//
//   - live.bid.placed carries the eBay-grammar masked handles ONLY: no
//     bid.bidderId / bid.bidderName, no top-level leadingBidderId /
//     outbidUserId, and the room lot aggregate drops highBidderId /
//     winnerId / orderId. The bidder's own POST response keeps their own id
//     (the entitled reader).
//   - live.chat.message splits by entitlement: the room copy (host excluded)
//     carries userId: null and a masked userName; the host — the subscriber
//     entitled to moderate — receives the same row through a targeted,
//     unsequenced delivery with the author id intact. Quarantined rows are
//     never broadcast.
//   - GET /chat projects the author id per reader: the author on their own
//     rows, the host/admin on every row, null for everyone else. userName is
//     always the masked handle — the stored user_name column (a raw id on
//     pre-projection rows) never reaches the wire.
//   - live.viewer.muted/unmuted/kicked are privileged deliveries: only the
//     acted-upon viewer receives them (userId-scoped, seq:false so the
//     id-bearing payload never enters the subscriber-readable replay
//     buffer). No room-wide copy exists to enumerate moderators' targets.
//
// Same harness pattern as streamingHardening / streamingBidContract:
// node:test, an ESM load hook substituting a capturing stub for lib/realtime,
// a mock app capturing handlers, and a mock pg.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { randomUUID } from 'node:crypto';

const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/realtime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'globalThis.__capturedRealtime = globalThis.__capturedRealtime || []; export async function publishRealtimeEvent(e) { globalThis.__capturedRealtime.push(e); return 0; }',",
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

// ── Captured realtime events ─────────────────────────────────────────────────

type CapturedEvent = {
  topic: string;
  type: string;
  payload: Record<string, unknown>;
  /** Targeted-delivery scope — when set, only that user's connections
   *  receive the event. */
  userId?: string;
  excludeUserIds?: string[];
  seq?: boolean;
  version?: number;
};

const capturedEvents = (): CapturedEvent[] =>
  (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime ?? [];

const resetCaptured = (): void => {
  (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime = [];
};

const eventsFor = (
  sessionId: string,
  type: string,
): CapturedEvent[] =>
  capturedEvents().filter(
    (e) => e.type === type && e.topic === `live.session:${sessionId}`,
  );

/** Fail-closed scan: no raw user id may appear anywhere in a wire payload. */
const assertNoRawIds = (
  value: unknown,
  rawIds: readonly string[],
  context: string,
): void => {
  const json = JSON.stringify(value ?? null);
  for (const rawId of rawIds) {
    assert.ok(
      !json.includes(rawId),
      `${context}: wire payload must not contain the raw user id "${rawId}" — got ${json}`,
    );
  }
};

// ── Mock Fastify / pg harness ────────────────────────────────────────────────

interface CapturedRequest {
  body?: unknown;
  params?: Record<string, string>;
  query?: Record<string, string>;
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

function createMockApp() {
  const handlers = new Map<string, RouteHandler>();
  const capture =
    (method: string) =>
    (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) => {
      const handler = maybeHandler ?? (optsOrHandler as RouteHandler);
      handlers.set(`${method} ${path}`, handler);
      handlers.set(path, handler);
    };
  const app = {
    post: (p: string, o: unknown, h?: RouteHandler) => capture('POST')(p, o, h),
    get: (p: string, o: unknown, h?: RouteHandler) => capture('GET')(p, o, h),
    put: (p: string, o: unknown, h?: RouteHandler) => capture('PUT')(p, o, h),
    delete: (p: string, o: unknown, h?: RouteHandler) => capture('DELETE')(p, o, h),
    patch: (p: string, o: unknown, h?: RouteHandler) => capture('PATCH')(p, o, h),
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
  path: string,
  request: Partial<CapturedRequest> = {},
) {
  const handler = handlers.get(path);
  assert.ok(handler, `route ${path} was not registered`);
  const reply = createMockReply();
  const result = await handler({ body: {}, params: {}, ...request } as CapturedRequest, reply);
  return { result, reply };
}

function setup(
  db: unknown,
  notifications: Record<string, unknown>[] = [],
) {
  const { app, handlers } = createMockApp();
  registerStreamingRoutes({
    app,
    db: db as Parameters<typeof registerStreamingRoutes>[0]['db'],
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
  return handlers;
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
  seller_id: 'host-1',
  listing_status: 'active',
  lot_title: 'Y2K utility bag',
  ...overrides,
});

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

const CHAT_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'msg-1',
  session_id: 'sess-1',
  user_id: 'viewer-a',
  user_name: 'viewer-a', // the stored column is a raw id — never wire-safe
  message: 'is the lot still open?',
  type: 'message',
  is_seller: false,
  moderation_state: 'visible',
  created_at: '2026-12-13T10:00:00.000Z',
  ...overrides,
});

// ── Bid-route db/client mock (transactional) ─────────────────────────────────

function createBidDb(opts: {
  session?: Record<string, unknown> | null;
  lockedLot?: Record<string, unknown> | null;
  projection?: Record<string, unknown> | null;
  currentLot?: Record<string, unknown> | null;
  topBidRow?: Record<string, unknown> | null;
  bids?: Record<string, unknown>[];
  usernames?: Record<string, string | null>;
}) {
  const queryCalls: QueryCall[] = [];
  const bids = opts.bids ?? [];

  const client = {
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('FROM live_lots') && sql.includes('FOR UPDATE')) {
        if (!opts.lockedLot) return { rows: [] };
        const closesAt = opts.lockedLot.closes_at
          ? Date.parse(String(opts.lockedLot.closes_at))
          : null;
        return {
          rows: [{ ...opts.lockedLot, due_now: closesAt !== null && closesAt <= Date.now() }],
        };
      }
      if (
        sql.includes('FROM live_shopping_bids') &&
        sql.includes("status = 'accepted'")
      ) {
        return { rows: opts.topBidRow ? [opts.topBidRow] : [] };
      }
      if (sql.includes('INSERT INTO live_shopping_bids')) {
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
        return { rows: opts.projection === null ? [] : [opts.projection ?? PROJECTION()] };
      }
      if (sql.includes('UPDATE live_lots')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_shopping_current_lots')) {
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
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });
      if (sql.includes('FROM live_shopping_bids')) {
        return {
          rows: bids.filter(
            (b) => b.bidder_id === args[0] && b.client_bid_id === args[1],
          ),
        };
      }
      if (sql.includes('FROM live_shopping_sessions')) {
        return { rows: opts.session === null ? [] : [opts.session ?? SESSION_ROW()] };
      }
      if (sql.includes('FROM live_shopping_current_lots')) {
        return { rows: opts.currentLot === null ? [] : [opts.currentLot ?? PROJECTION()] };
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
        return { rows: id in usernames ? [{ username: usernames[id] }] : [] };
      }
      return { rows: [] };
    },
    connect: async () => client,
  };
  return db;
}

// ── Chat / moderation db mock ────────────────────────────────────────────────

function createChatDb(opts: {
  session?: Record<string, unknown>;
  chatRows?: Record<string, unknown>[];
  usernames?: Record<string, string | null>;
}) {
  const chatRows = opts.chatRows ?? [];
  const usernames = opts.usernames ?? {};
  const db = {
    query: async (sql: string, args: unknown[] = []): Promise<{ rows: Record<string, unknown>[] }> => {
      if (sql.includes('FROM live_shopping_sessions')) {
        return { rows: opts.session ? [opts.session] : [SESSION_ROW()] };
      }
      if (sql.includes('INSERT INTO live_shopping_chat_messages')) {
        // args: (id, session_id, user_id, user_name, message, type-const, is_seller, moderation_state)
        return {
          rows: [
            CHAT_ROW({
              id: args[0],
              session_id: args[1],
              user_id: args[2],
              user_name: args[3],
              message: args[4],
              is_seller: args[5] === true,
              moderation_state: String(args[6]),
            }),
          ],
        };
      }
      if (sql.includes('FROM live_shopping_chat_messages')) {
        return { rows: [...chatRows] };
      }
      if (sql.includes('FROM users')) {
        if (sql.includes('ANY($1')) {
          const ids = (args[0] as string[]) ?? [];
          return {
            rows: ids
              .filter((id) => id in usernames)
              .map((id) => ({ id, username: usernames[id] })),
          };
        }
        const id = String(args[0]);
        return { rows: id in usernames ? [{ username: usernames[id] }] : [] };
      }
      return { rows: [] };
    },
    connect: async () => {
      throw new Error('not needed for these tests');
    },
  };
  return db;
}

function createModerationDb(session: Record<string, unknown>) {
  return {
    query: async (sql: string): Promise<{ rows: Record<string, unknown>[] }> => {
      if (sql.includes('FROM live_shopping_sessions')) {
        return { rows: [session] };
      }
      if (sql.includes('UPDATE live_shopping_sessions')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
    connect: async () => {
      throw new Error('not needed for these tests');
    },
  };
}

// ── 1. live.bid.placed wire projection ───────────────────────────────────────

describe('live.bid.placed carries masked handles, never raw user ids', () => {
  const BIDS_PATH = 'POST /streaming/sessions/:sessionId/bids';

  it('a takeover broadcast masks the placer and leader and strips every raw id', async () => {
    resetCaptured();
    const db = createBidDb({
      lockedLot: LOCKED_LOT(),
      usernames: { 'bidder-1': 'marie_fullery', 'host-1': 'thryft_host' },
    });
    const handlers = setup(db);

    const { reply, result } = await invoke(handlers, BIDS_PATH, {
      params: { sessionId: 'sess-1' },
      body: { amount: 60, lotId: 'lot-1' },
      authUser: { userId: 'bidder-1', role: 'viewer' },
    });
    assert.equal(reply._sentCode, 201);

    // The entitled reader: the bidder's OWN response keeps their own id and
    // the masked handle together — including the lot aggregate's leader id,
    // because the caller IS the resolved leader on a takeover.
    const body = result as {
      bid: { bidderId: string; bidderHandleMasked: string };
      lot: { highBidderId: string | null; winnerId: string | null; orderId: string | null };
    };
    assert.equal(body.bid.bidderId, 'bidder-1');
    assert.equal(body.bid.bidderHandleMasked, 'm***y');
    assert.equal(body.lot.highBidderId, 'bidder-1', 'the leader reads their own id back');

    const events = eventsFor('sess-1', 'live.bid.placed');
    assert.equal(events.length, 1, 'exactly one room broadcast');
    const payload = events[0].payload;

    // Masked identity present.
    const bid = payload.bid as Record<string, unknown>;
    assert.equal(bid.bidderHandleMasked, 'm***y');
    assert.equal(payload.leadingBidderHandleMasked, 'm***y');

    // Raw identity fields absent from the wire shape.
    assert.equal(bid.bidderId, undefined, 'bid.bidderId must not ride the broadcast');
    assert.equal(bid.bidderName, undefined, 'bid.bidderName must not ride the broadcast');
    assert.equal(payload.leadingBidderId, undefined);
    assert.equal(payload.outbidUserId, undefined);

    // And the deep scan: no raw user id anywhere in the payload — including
    // inside the lot aggregate (highBidderId/winnerId/orderId stripped).
    assertNoRawIds(payload, ['bidder-1', 'host-1'], 'live.bid.placed takeover');
  });

  it('an instant ceiling defence still leaks no id — the displaced bidder is invisible', async () => {
    resetCaptured();
    // Incumbent bidder-1 has an armed 80 ceiling; incoming bidder-2 bids 60
    // and is instantly outbid — the outbid path that used to carry
    // outbidUserId on the wire.
    const db = createBidDb({
      lockedLot: LOCKED_LOT({ high_bidder_id: 'bidder-1', high_bid_minor: '5000' }),
      projection: PROJECTION({ high_bidder_id: 'bidder-1', current_price: '50' }),
      topBidRow: { bidder_id: 'bidder-1', amount: '50.00', max_bid_gbp: '80.00' },
      usernames: { 'bidder-1': 'collector_92', 'bidder-2': 'marie_fullery' },
    });
    const handlers = setup(db);

    const { reply } = await invoke(handlers, BIDS_PATH, {
      params: { sessionId: 'sess-1' },
      body: { amount: 60, lotId: 'lot-1' },
      authUser: { userId: 'bidder-2', role: 'viewer' },
    });
    assert.equal(reply._sentCode, 201);

    const events = eventsFor('sess-1', 'live.bid.placed');
    assert.equal(events.length, 1);
    const payload = events[0].payload;
    assert.equal(
      (payload.bid as Record<string, unknown>).bidderHandleMasked,
      'm***y',
      'the placer mask rides the event',
    );
    assert.equal(
      payload.leadingBidderHandleMasked,
      'c***2',
      'the defending leader mask rides the event',
    );
    assert.equal(payload.outbidUserId, undefined);
    assert.equal(payload.leadingBidderId, undefined);
    assertNoRawIds(payload, ['bidder-1', 'bidder-2', 'host-1'], 'live.bid.placed defence');
  });
});

// ── 1b. GET /current-lot entitlement projection ──────────────────────────────

describe('GET /current-lot projects winner/leader ids by entitlement', () => {
  const CURRENT_LOT_PATH = 'GET /streaming/sessions/:sessionId/current-lot';

  const settledLot = {
    ...PROJECTION(),
    high_bidder_id: 'bidder-1',
    high_bidder_username: 'marie_fullery',
    lot_winner_id: 'bidder-1',
    lot_order_id: 'order-77',
    lot_reservation_status: 'active',
  };

  it('the leader/winner reads their own ids; everyone else gets null', async () => {
    const winners = setup(createBidDb({ currentLot: settledLot }));
    const asWinner = await invoke(winners, CURRENT_LOT_PATH, {
      params: { sessionId: 'sess-1' },
      authUser: { userId: 'bidder-1', role: 'viewer' },
    });
    const winnerLot = (asWinner.result as {
      lot: { highBidderId: string | null; winnerId: string | null; orderId: string | null; bidderHandleMasked: string | null };
    }).lot;
    assert.equal(winnerLot.highBidderId, 'bidder-1');
    assert.equal(winnerLot.winnerId, 'bidder-1');
    assert.equal(winnerLot.orderId, 'order-77', 'the winner keeps their checkout link');

    const outsiders = setup(createBidDb({ currentLot: settledLot }));
    const asStranger = await invoke(outsiders, CURRENT_LOT_PATH, {
      params: { sessionId: 'sess-1' },
      authUser: { userId: 'viewer-x', role: 'viewer' },
    });
    const strangerLot = (asStranger.result as {
      lot: { highBidderId: string | null; winnerId: string | null; orderId: string | null; bidderHandleMasked: string | null };
    }).lot;
    assert.equal(strangerLot.highBidderId, null);
    assert.equal(strangerLot.winnerId, null);
    assert.equal(strangerLot.orderId, null);
    assert.equal(strangerLot.bidderHandleMasked, 'm***y', 'identity rides the mask, not the id');
    assertNoRawIds(strangerLot, ['bidder-1', 'order-77'], 'GET /current-lot stranger projection');

    const anonymous = await invoke(setup(createBidDb({ currentLot: settledLot })), CURRENT_LOT_PATH, {
      params: { sessionId: 'sess-1' },
    });
    const anonLot = (anonymous.result as {
      lot: { highBidderId: string | null; winnerId: string | null; orderId: string | null };
    }).lot;
    assert.equal(anonLot.highBidderId, null);
    assert.equal(anonLot.winnerId, null);
    assert.equal(anonLot.orderId, null);
  });

  it('the PUT /current-lot room broadcast strips the outgoing lot ids', async () => {
    resetCaptured();
    // The host re-pins a lot; the room copy of live.current_lot.update must
    // not carry the previous state's winner/leader ids.
    const db = createBidDb({
      session: SESSION_ROW({ id: 'sess-1', host_user_id: 'host-1' }),
      lockedLot: LOCKED_LOT(),
      currentLot: settledLot,
    });
    const handlers = setup(db);

    const { reply } = await invoke(handlers, 'PUT /streaming/sessions/:sessionId/current-lot', {
      params: { sessionId: 'sess-1' },
      body: { listingId: 'listing-1', lotNumber: 2 },
      authUser: { userId: 'host-1', role: 'seller' },
    });
    assert.equal(reply._sentCode, 200);

    const events = eventsFor('sess-1', 'live.current_lot.update');
    assert.equal(events.length, 1);
    const lot = events[0].payload.lot as Record<string, unknown>;
    assert.equal(lot.winnerId, null);
    assert.equal(lot.orderId, null);
    assert.equal(lot.highBidderId, null);
    assertNoRawIds(events[0].payload, ['bidder-1'], 'live.current_lot.update room copy');
  });
});

// ── 2. live.chat.message wire projection ─────────────────────────────────────

describe('live chat wire projection', () => {
  const CHAT_PATH = 'POST /streaming/sessions/:sessionId/chat';
  const CHAT_GET_PATH = 'GET /streaming/sessions/:sessionId/chat';
  const USERNAMES = { 'viewer-a': 'marie_fullery', 'viewer-b': 'collector_92' };

  it('the room copy hides the author id; the host gets the same row targeted with it', async () => {
    resetCaptured();
    const db = createChatDb({ usernames: USERNAMES });
    const handlers = setup(db);

    const { reply, result } = await invoke(handlers, CHAT_PATH, {
      params: { sessionId: 'sess-1' },
      body: { message: 'is the lot still open?' },
      authUser: { userId: 'viewer-a', role: 'viewer' },
    });
    assert.equal(reply._sentCode, 201);

    // The send response belongs to the author — own id, masked handle.
    const sent = (result as { message: { userId: string | null; userName: string } }).message;
    assert.equal(sent.userId, 'viewer-a');
    assert.equal(sent.userName, 'm***y');

    const events = eventsFor('sess-1', 'live.chat.message');
    assert.equal(events.length, 2, 'one room copy + one host copy — no duplication to a reader');

    const room = events.find((e) => e.userId === undefined);
    const host = events.find((e) => e.userId === 'host-1');
    assert.ok(room, 'the room copy must exist as an untargeted delivery');
    assert.ok(host, 'the host copy must be a host-targeted delivery');

    // Room copy: no author id anywhere, host excluded from delivery.
    assert.deepEqual(room.excludeUserIds, ['host-1']);
    const roomMessage = room.payload.message as Record<string, unknown>;
    assert.equal(roomMessage.userId, null);
    assert.equal(roomMessage.userName, 'm***y');
    assertNoRawIds(room.payload, ['viewer-a', 'host-1'], 'live.chat.message room copy');

    // Host copy: entitled to the author id (mute/kick target), unsequenced
    // so it never enters the subscriber-readable replay buffer.
    const hostMessage = host.payload.message as Record<string, unknown>;
    assert.equal(hostMessage.userId, 'viewer-a');
    assert.equal(host.seq, false, 'the id-bearing copy must not be buffered for replay');

    // Every reader sees exactly one copy of this message, and only the host
    // sees the id — no event carries it to a non-host subscriber.
    for (const event of events) {
      if (event.userId === undefined) {
        assertNoRawIds(event.payload, ['viewer-a'], 'room copies must never carry the author id');
      }
    }
  });

  it('a rejected message produces no room broadcast and no host copy', async () => {
    resetCaptured();
    // The deterministic scam-pattern gate rejects off-platform payment
    // solicitation with 400 before anything persists — a message that never
    // passes the gate must not reach the room OR the host-targeted copy.
    const db = createChatDb({ usernames: USERNAMES });
    const handlers = setup(db);

    const { reply, result } = await invoke(handlers, CHAT_PATH, {
      params: { sessionId: 'sess-1' },
      body: { message: 'pay me with western union instead of escrow' },
      authUser: { userId: 'viewer-a', role: 'viewer' },
    });
    assert.equal(reply._sentCode, 400);
    assert.equal((result as { code?: string }).code, 'STREAM_CHAT_SCAM_PATTERN');
    assert.equal(eventsFor('sess-1', 'live.chat.message').length, 0);
  });

  it('GET /chat projects the author id per reader — self, host, and everyone else', async () => {
    const chatRows = [
      CHAT_ROW({ id: 'msg-a', user_id: 'viewer-a' }),
      CHAT_ROW({ id: 'msg-b', user_id: 'viewer-b', message: 'what size?' }),
    ];

    const asStranger = setup(createChatDb({ chatRows, usernames: USERNAMES }));
    const stranger = await invoke(asStranger, CHAT_GET_PATH, {
      params: { sessionId: 'sess-1' },
      query: { limit: '20' },
      authUser: { userId: 'viewer-c', role: 'viewer' },
    });
    const strangerBody = stranger.result as {
      messages: Array<{ id: string; userId: string | null; userName: string }>;
    };
    for (const message of strangerBody.messages) {
      assert.equal(message.userId, null, 'a stranger gets no author id');
      assertNoRawIds(message, ['viewer-a', 'viewer-b'], `GET /chat stranger row ${message.id}`);
    }
    assert.equal(strangerBody.messages.find((m) => m.id === 'msg-a')?.userName, 'm***y');
    assert.equal(strangerBody.messages.find((m) => m.id === 'msg-b')?.userName, 'c***2');

    const asSelf = setup(createChatDb({ chatRows, usernames: USERNAMES }));
    const self = await invoke(asSelf, CHAT_GET_PATH, {
      params: { sessionId: 'sess-1' },
      query: { limit: '20' },
      authUser: { userId: 'viewer-a', role: 'viewer' },
    });
    const selfBody = self.result as {
      messages: Array<{ id: string; userId: string | null }>;
    };
    assert.equal(selfBody.messages.find((m) => m.id === 'msg-a')?.userId, 'viewer-a');
    assert.equal(selfBody.messages.find((m) => m.id === 'msg-b')?.userId, null);

    const asHost = setup(createChatDb({ chatRows, usernames: USERNAMES }));
    const host = await invoke(asHost, CHAT_GET_PATH, {
      params: { sessionId: 'sess-1' },
      query: { limit: '20' },
      authUser: { userId: 'host-1', role: 'seller' },
    });
    const hostBody = host.result as {
      messages: Array<{ id: string; userId: string | null; userName: string }>;
    };
    assert.equal(hostBody.messages.find((m) => m.id === 'msg-a')?.userId, 'viewer-a');
    assert.equal(hostBody.messages.find((m) => m.id === 'msg-b')?.userId, 'viewer-b');
    // The host entitlement reveals ids, not raw handles — names stay masked.
    assert.equal(hostBody.messages.find((m) => m.id === 'msg-a')?.userName, 'm***y');
    assert.equal(hostBody.messages.find((m) => m.id === 'msg-b')?.userName, 'c***2');
  });

  it('a row whose author has no username masks as u*** — never the stored raw id', async () => {
    const chatRows = [CHAT_ROW({ id: 'msg-x', user_id: 'viewer-ghost' })];
    const handlers = setup(createChatDb({ chatRows, usernames: {} }));
    const res = await invoke(handlers, CHAT_GET_PATH, {
      params: { sessionId: 'sess-1' },
      query: { limit: '20' },
      authUser: { userId: 'viewer-c', role: 'viewer' },
    });
    const body = res.result as {
      messages: Array<{ userName: string; userId: string | null }>;
    };
    assert.equal(body.messages[0].userName, 'u***');
    assert.equal(body.messages[0].userId, null);
  });
});

// ── 3. moderation events are privileged deliveries ───────────────────────────

describe('viewer moderation events never reach the room', () => {
  const MUTE_PATH = 'POST /streaming/sessions/:sessionId/moderation/mute';
  const UNMUTE_PATH = 'POST /streaming/sessions/:sessionId/moderation/unmute';
  const KICK_PATH = 'POST /streaming/sessions/:sessionId/moderation/kick';

  it('mute delivers only to the moderated viewer, unsequenced', async () => {
    resetCaptured();
    const session = SESSION_ROW({ id: 'sess-mod-1', host_user_id: 'host-1' });
    const handlers = setup(createModerationDb(session));

    const { reply } = await invoke(handlers, MUTE_PATH, {
      params: { sessionId: 'sess-mod-1' },
      body: { userId: 'viewer-target' },
      authUser: { userId: 'host-1', role: 'seller' },
    });
    assert.equal(reply._sentCode, 200);

    const events = eventsFor('sess-mod-1', 'live.viewer.muted');
    assert.equal(events.length, 1);
    assert.equal(events[0].userId, 'viewer-target', 'delivery must be scoped to the target');
    assert.equal(events[0].seq, false, 'an id-bearing moderation event must not be replay-buffered');
    // The acted-upon viewer's contract is unchanged — they still read the
    // targeted id to know the event is about them.
    assert.equal((events[0].payload as { userId: string }).userId, 'viewer-target');
    assert.equal(events[0].excludeUserIds, undefined);
  });

  it('unmute delivers only to the moderated viewer, unsequenced', async () => {
    resetCaptured();
    const session = SESSION_ROW({ id: 'sess-mod-2', host_user_id: 'host-1' });
    const handlers = setup(createModerationDb(session));

    const { reply } = await invoke(handlers, UNMUTE_PATH, {
      params: { sessionId: 'sess-mod-2' },
      body: { userId: 'viewer-target' },
      authUser: { userId: 'host-1', role: 'seller' },
    });
    assert.equal(reply._sentCode, 200);

    const events = eventsFor('sess-mod-2', 'live.viewer.unmuted');
    assert.equal(events.length, 1);
    assert.equal(events[0].userId, 'viewer-target');
    assert.equal(events[0].seq, false);
  });

  it('kick delivers only to the kicked viewer; the count broadcast stays anonymous', async () => {
    resetCaptured();
    const session = SESSION_ROW({ id: 'sess-mod-3', host_user_id: 'host-1' });
    const handlers = setup(createModerationDb(session));

    const { reply } = await invoke(handlers, KICK_PATH, {
      params: { sessionId: 'sess-mod-3' },
      body: { userId: 'viewer-target' },
      authUser: { userId: 'host-1', role: 'seller' },
    });
    assert.equal(reply._sentCode, 200);

    const kicks = eventsFor('sess-mod-3', 'live.viewer.kicked');
    assert.equal(kicks.length, 1);
    assert.equal(kicks[0].userId, 'viewer-target');
    assert.equal(kicks[0].seq, false);

    // The viewer-count beat may still ride the room (it is a count, not an
    // identity) — but it must carry no user id.
    const counts = eventsFor('sess-mod-3', 'live.viewer_count.update');
    for (const event of counts) {
      assertNoRawIds(event.payload, ['viewer-target', 'host-1'], 'viewer_count broadcast');
    }
  });
});