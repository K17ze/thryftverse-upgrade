// Wave-34 H-5 live-contract tests — covers the three backend surfaces the
// mobile live layer honest-stubbed around:
//
//   Likes (hearts):
//   - POST /streaming/sessions/:sessionId/like increments the durable
//     live_shopping_sessions.like_count aggregate atomically, returns the
//     new total, and fans live.like out on the session topic
//   - the same live/ending gate chat enforces (ended sessions 409)
//   - the per-viewer token bucket 429s past the sustained rate
//   - the session DTO carries likeCount (0 on pre-357 schemas)
//
//   Pinned chat message:
//   - PUT /chat/pinned is host/admin only, refuses missing/quarantined
//     messages, persists metadata.pinnedMessage, emits live.chat.pinned
//   - DELETE /chat/pinned clears the reference and emits
//     live.chat.unpinned
//   - GET /chat resolves pinnedMessage onto the response; a pin whose
//     message was later quarantined reads back null
//
//   Buy-now (live lot engine):
//   - scheduleLot persists buy_now_price_minor and the lot DTO carries
//     buyNowPriceMinor
//   - POST /lots/:lotId/buy-now hammers an open lot 'sold' to the buyer
//     and creates the order through the shared sold-lot checkout path
//     (order insert, live_lot reservation, listing pause, lot events)
//   - the hold that path creates is authored by the database clock and by
//     config.checkoutReservationTtlSeconds — the deadline the order row, the
//     reservation row and the response all carry is one value, from one clock
//   - the reservation provenance the path writes is a value the schema admits
//     (checked against the migration's own CHECK list — a 'live_lot' row that
//     071's constraint rejected rolled the sold transition back invisibly to
//     every fake database here)
//   - gates: not-live session, missing lot, terminal/auction-only lot,
//     elapsed deadline, high-bid overtake, self-purchase, dead listing
//   - idempotent replay returns the buyer's existing order *and* the hold that
//     order owns, in the same shape a fresh purchase states; an order with no
//     reservation states no hold
//   - the current-lot projection carries buyNowPriceMinor to viewers
//
// Uses `node:test` with an ESM load hook that substitutes a capturing stub
// for lib/realtime and a no-op for lib/orderChatCards — the same pattern
// as streamingHardening.test.ts / liveLotTiming.test.ts. Any path that reaches
// the shared checkout reads the database clock (`SELECT NOW()::timestamptz`),
// so the fakes here answer it with a fixed instant.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { config } from '../config.js';

// The reservation provenance the live-lot checkout writes must be a value the
// schema admits. Migration 071 created listing_checkout_reservations.source with a
// three-value CHECK while routes/liveLotEngine.ts writes 'live_lot': the 23514
// check_violation rolled the whole sold transition back against a real database,
// and no fake database in this file could see it, because a fake never enforces a
// constraint. Migration 382 admits the value. Reading the admitted list out of the
// migration and checking it against the statement the route actually issues is
// what makes the next provenance added on one side alone fail here rather than in
// production.
function reservationSourceEnum(): string[] {
  const migration = readFileSync(
    new URL('../db/migrations/382_checkout_reservation_live_lot_source.sql', import.meta.url),
    'utf8',
  );
  const applied =
    migration.split('ADD CONSTRAINT listing_checkout_reservations_source_check').pop() ?? '';
  return [...applied.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
}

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
const { registerLiveLotEngineRoutes } = await import('../routes/liveLotEngine.js');

// ── Captured realtime events ─────────────────────────────────────────────────

type CapturedEvent = {
  topic: string;
  type: string;
  payload: Record<string, unknown>;
};

const capturedEvents = (): CapturedEvent[] =>
  (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime ??
  [];

const eventsFor = (sessionId: string, type: string): CapturedEvent[] =>
  capturedEvents().filter(
    (e) => e.type === type && e.topic === `live.session:${sessionId}`,
  );

// ── Mock Fastify / pg harness (mirrors streamingHardening.test.ts) ──────────

interface CapturedRequest {
  body: unknown;
  params: Record<string, string>;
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
  request: Partial<CapturedRequest> & { params?: Record<string, string> },
) {
  const handler = handlers.get(path);
  assert.ok(handler, `route ${path} was not registered`);
  const reply = createMockReply();
  const result = await handler(
    { body: {}, params: {}, ...request } as CapturedRequest,
    reply,
  );
  return { result, reply };
}

const createApiError = ((code: string, message: string) =>
  Object.assign(new Error(message), { code })) as Parameters<
  typeof registerStreamingRoutes
>[0]['createApiError'];

const resolveUser = ((request: CapturedRequest) =>
  request.authUser?.userId ?? 'user-1') as Parameters<
  typeof registerStreamingRoutes
>[0]['resolveAuthenticatedUserId'];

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
  like_count: '0',
  metadata: {},
  created_at: new Date().toISOString(),
  started_at: null,
  ended_at: null,
  ...overrides,
});

const CHAT_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'msg-1',
  session_id: 'sess-1',
  user_id: 'viewer-1',
  user_name: 'viewer-1',
  message: 'is this still available?',
  type: 'message',
  is_seller: false,
  moderation_state: 'visible',
  created_at: new Date().toISOString(),
  ...overrides,
});

const LIVE_LOT_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'lot-1',
  session_id: 'sess-1',
  listing_id: 'listing-1',
  lot_number: 1,
  position: 0,
  status: 'open',
  currency: 'GBP',
  start_price_minor: '0',
  reserve_price_minor: null,
  buy_now_price_minor: '9000',
  min_increment_minor: '100',
  high_bid_id: null,
  high_bid_minor: '5000',
  high_bidder_id: 'bidder-1',
  winner_id: null,
  order_id: null,
  version: 1,
  opens_at: new Date().toISOString(),
  closes_at: null,
  closed_at: null,
  extension_count: 0,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  // Joined fields the buy-now lock select carries.
  seller_id: 'host-1',
  listing_status: 'active',
  ...overrides,
});

const LISTING_ROW = (overrides: Record<string, unknown> = {}) => ({
  id: 'listing-1',
  seller_id: 'host-1',
  price_gbp: '100',
  status: 'active',
  ...overrides,
});

// ── Streaming-route harness ──────────────────────────────────────────────────

/**
 * Session-row-driven mock for the streaming routes. Applies the metadata
 * JSONB writes (pinnedMessage / viewerModeration) onto the session row so
 * subsequent fetchSessionRow calls observe them like Postgres would, and
 * implements the atomic like_count increment.
 */
function createStreamingMockDb(options: {
  sessionRow: Record<string, unknown>;
  chatMessages?: Record<string, unknown>[];
}) {
  const sessionRow = options.sessionRow;
  const chatMessages = options.chatMessages ?? [];
  const queryCalls: { sql: string; args: unknown[] }[] = [];

  const applyPinnedWrite = (mutate: (meta: Record<string, unknown>) => void) => {
    const metadata = (sessionRow.metadata ?? {}) as Record<string, unknown>;
    const next: Record<string, unknown> = { ...metadata };
    mutate(next);
    sessionRow.metadata = next;
  };

  const db = {
    queryCalls,
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });

      // Atomic like increment: UPDATE ... RETURNING like_count.
      if (sql.includes('like_count = like_count + 1')) {
        sessionRow.like_count = String(Number(sessionRow.like_count ?? 0) + 1);
        return { rows: [{ like_count: sessionRow.like_count }] };
      }
      // metadata.pinnedMessage writes.
      if (sql.includes('jsonb_set') && sql.includes('pinnedMessage')) {
        applyPinnedWrite((meta) => {
          meta.pinnedMessage = JSON.parse(String(args[1]));
        });
        return { rows: [] };
      }
      if (sql.includes('#-') && sql.includes('pinnedMessage')) {
        applyPinnedWrite((meta) => {
          delete meta.pinnedMessage;
        });
        return { rows: [] };
      }
      // Single-message lookup (pin target / pinned resolution).
      if (sql.includes('FROM live_shopping_chat_messages') && sql.includes('WHERE id = $1')) {
        const found = chatMessages.filter(
          (m) =>
            m.id === args[0] &&
            (!sql.includes("moderation_state = 'visible'") ||
              m.moderation_state === 'visible'),
        );
        return { rows: found };
      }
      // Chat feed list (aliased m.* select).
      if (sql.includes('FROM live_shopping_chat_messages m')) {
        return {
          rows: chatMessages.filter((m) => m.moderation_state === 'visible'),
        };
      }
      if (sql.includes('FROM live_shopping_sessions')) {
        return { rows: [sessionRow] };
      }
      return { rows: [] };
    },
    connect: async () => {
      throw new Error('not needed for these tests');
    },
  };
  return db;
}

function setupStreaming(db: { query: unknown; connect?: unknown }) {
  const { app, handlers } = createMockApp();
  registerStreamingRoutes({
    app,
    db: db as Parameters<typeof registerStreamingRoutes>[0]['db'],
    createApiError,
    resolveAuthenticatedUserId: resolveUser,
  });
  return handlers;
}

// ── 1. Stream likes ──────────────────────────────────────────────────────────

describe('POST /streaming/sessions/:sessionId/like', () => {
  it('increments the durable counter, returns the total, and emits live.like on the session topic', async () => {
    const sessionId = 'sess-like-1';
    const db = createStreamingMockDb({
      sessionRow: SESSION_ROW({ id: sessionId, like_count: '41' }),
    });
    const handlers = setupStreaming(db);

    const first = await invoke(handlers, '/streaming/sessions/:sessionId/like', {
      params: { sessionId },
      authUser: { userId: 'viewer-l1', role: 'viewer' },
    });
    assert.equal(first.reply._sentCode, 200);
    const body = first.result as { ok: boolean; totalLikes: number };
    assert.equal(body.ok, true);
    assert.equal(body.totalLikes, 42);

    const second = await invoke(handlers, '/streaming/sessions/:sessionId/like', {
      params: { sessionId },
      authUser: { userId: 'viewer-l2', role: 'viewer' },
    });
    assert.equal((second.result as { totalLikes: number }).totalLikes, 43);

    const likes = eventsFor(sessionId, 'live.like');
    assert.equal(likes.length, 2);
    assert.equal(likes[0].payload.totalLikes, 42);
    assert.equal(likes[1].payload.totalLikes, 43);
    assert.equal(likes[0].payload.sessionId, sessionId);

    // The write is the atomic column increment — no read-modify-write.
    assert.ok(
      db.queryCalls.some((c) => c.sql.includes('like_count = like_count + 1')),
      'like must run the atomic UPDATE',
    );
  });

  it('rejects likes on a session that is not live', async () => {
    const sessionId = 'sess-like-ended';
    const db = createStreamingMockDb({
      sessionRow: SESSION_ROW({ id: sessionId, status: 'ended' }),
    });
    const handlers = setupStreaming(db);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/like',
      { params: { sessionId }, authUser: { userId: 'viewer-x', role: 'viewer' } },
    );
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'STREAM_NOT_LIVE');
    assert.equal(eventsFor(sessionId, 'live.like').length, 0);
  });

  it('429s once the per-viewer bucket is exhausted while other viewers stay unaffected', async () => {
    const sessionId = 'sess-like-rl';
    const db = createStreamingMockDb({
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlers = setupStreaming(db);

    // Bucket capacity is 15 — the 16th rapid tap from the same viewer
    // must be limited rather than written.
    let lastReply: MockReply | null = null;
    let limited: { result: unknown; reply: MockReply } | null = null;
    for (let i = 0; i < 15; i += 1) {
      const res = await invoke(handlers, '/streaming/sessions/:sessionId/like', {
        params: { sessionId },
        authUser: { userId: 'viewer-spam', role: 'viewer' },
      });
      assert.equal(res.reply._sentCode, 200, `tap ${i + 1} should succeed`);
      lastReply = res.reply;
    }
    assert.ok(lastReply);

    limited = await invoke(handlers, '/streaming/sessions/:sessionId/like', {
      params: { sessionId },
      authUser: { userId: 'viewer-spam', role: 'viewer' },
    });
    assert.equal(limited.reply._sentCode, 429);
    assert.equal(
      (limited.result as { code: string }).code,
      'LIVE_LIKE_RATE_LIMITED',
    );

    // A different viewer's bucket is independent.
    const other = await invoke(handlers, '/streaming/sessions/:sessionId/like', {
      params: { sessionId },
      authUser: { userId: 'viewer-calm', role: 'viewer' },
    });
    assert.equal(other.reply._sentCode, 200);
  });

  it('surfaces likeCount on the session DTO', async () => {
    const sessionId = 'sess-like-dto';
    const db = createStreamingMockDb({
      sessionRow: SESSION_ROW({ id: sessionId, like_count: '97' }),
    });
    const handlers = setupStreaming(db);

    const { result } = await invoke(handlers, '/streaming/sessions/:roomId', {
      params: { roomId: sessionId },
    });
    const session = (result as { session: { likeCount: number } }).session;
    assert.equal(session.likeCount, 97);
  });
});

// ── 2. Pinned chat message ───────────────────────────────────────────────────

describe('host chat pinning', () => {
  it('host pins a visible message — metadata write + live.chat.pinned with the resolved message', async () => {
    const sessionId = 'sess-pin-1';
    const sessionRow = SESSION_ROW({ id: sessionId });
    const db = createStreamingMockDb({
      sessionRow,
      chatMessages: [CHAT_ROW({ session_id: sessionId })],
    });
    const handlers = setupStreaming(db);

    const { result, reply } = await invoke(
      handlers,
      'PUT /streaming/sessions/:sessionId/chat/pinned',
      {
        params: { sessionId },
        body: { messageId: 'msg-1' },
        authUser: { userId: 'host-1', role: 'seller' },
      },
    );
    assert.equal(reply._sentCode, 200);
    const pinned = (result as { pinnedMessage: { id: string; message: string } })
      .pinnedMessage;
    assert.equal(pinned.id, 'msg-1');
    assert.equal(pinned.message, 'is this still available?');

    const metadata = sessionRow.metadata as Record<string, unknown>;
    const ref = metadata.pinnedMessage as { messageId: string; pinnedBy: string };
    assert.equal(ref.messageId, 'msg-1');
    assert.equal(ref.pinnedBy, 'host-1');

    const pinEvents = eventsFor(sessionId, 'live.chat.pinned');
    assert.equal(pinEvents.length, 1);
    const emitted = pinEvents[0].payload.message as { id: string };
    assert.equal(emitted.id, 'msg-1');
  });

  it('rejects non-host pins, missing messages and quarantined targets', async () => {
    const sessionId = 'sess-pin-2';
    const db = createStreamingMockDb({
      sessionRow: SESSION_ROW({ id: sessionId }),
      chatMessages: [
        CHAT_ROW({ session_id: sessionId }),
        CHAT_ROW({ id: 'msg-q', session_id: sessionId, moderation_state: 'quarantined' }),
      ],
    });
    const handlers = setupStreaming(db);

    const asViewer = await invoke(
      handlers,
      'PUT /streaming/sessions/:sessionId/chat/pinned',
      {
        params: { sessionId },
        body: { messageId: 'msg-1' },
        authUser: { userId: 'viewer-9', role: 'viewer' },
      },
    );
    assert.equal(asViewer.reply._sentCode, 403);

    const missing = await invoke(
      handlers,
      'PUT /streaming/sessions/:sessionId/chat/pinned',
      {
        params: { sessionId },
        body: { messageId: 'msg-nope' },
        authUser: { userId: 'host-1', role: 'seller' },
      },
    );
    assert.equal(missing.reply._sentCode, 404);

    const quarantined = await invoke(
      handlers,
      'PUT /streaming/sessions/:sessionId/chat/pinned',
      {
        params: { sessionId },
        body: { messageId: 'msg-q' },
        authUser: { userId: 'host-1', role: 'seller' },
      },
    );
    assert.equal(quarantined.reply._sentCode, 409);
    assert.equal(
      (quarantined.result as { code: string }).code,
      'STREAM_CHAT_MESSAGE_NOT_PINNABLE',
    );
    assert.equal(eventsFor(sessionId, 'live.chat.pinned').length, 0);
  });

  it('unpin clears the reference and emits live.chat.unpinned', async () => {
    const sessionId = 'sess-pin-3';
    const sessionRow = SESSION_ROW({
      id: sessionId,
      metadata: {
        pinnedMessage: {
          messageId: 'msg-1',
          pinnedAt: new Date().toISOString(),
          pinnedBy: 'host-1',
        },
      },
    });
    const db = createStreamingMockDb({ sessionRow });
    const handlers = setupStreaming(db);

    const { result, reply } = await invoke(
      handlers,
      'DELETE /streaming/sessions/:sessionId/chat/pinned',
      {
        params: { sessionId },
        authUser: { userId: 'host-1', role: 'seller' },
      },
    );
    assert.equal(reply._sentCode, 200);
    assert.equal((result as { pinnedMessage: unknown }).pinnedMessage, null);

    const metadata = sessionRow.metadata as Record<string, unknown>;
    assert.equal(metadata.pinnedMessage, undefined);

    const unpinEvents = eventsFor(sessionId, 'live.chat.unpinned');
    assert.equal(unpinEvents.length, 1);
    assert.equal(unpinEvents[0].payload.messageId, 'msg-1');

    const asViewer = await invoke(
      handlers,
      'DELETE /streaming/sessions/:sessionId/chat/pinned',
      {
        params: { sessionId },
        authUser: { userId: 'viewer-9', role: 'viewer' },
      },
    );
    assert.equal(asViewer.reply._sentCode, 403);
  });

  it('GET /chat resolves pinnedMessage and reads back null after the message is quarantined', async () => {
    const sessionId = 'sess-pin-4';
    const pinned = CHAT_ROW({ session_id: sessionId });
    const quarantinedPin = CHAT_ROW({
      id: 'msg-gone',
      session_id: sessionId,
      moderation_state: 'quarantined',
    });
    const sessionRow = SESSION_ROW({
      id: sessionId,
      metadata: {
        pinnedMessage: {
          messageId: 'msg-1',
          pinnedAt: new Date().toISOString(),
          pinnedBy: 'host-1',
        },
      },
    });
    const db = createStreamingMockDb({
      sessionRow,
      chatMessages: [pinned, quarantinedPin],
    });
    const handlers = setupStreaming(db);

    const withPin = await invoke(
      handlers,
      'GET /streaming/sessions/:sessionId/chat',
      { params: { sessionId }, query: {} },
    );
    const body = withPin.result as {
      ok: boolean;
      messages: unknown[];
      pinnedMessage: { id: string } | null;
    };
    assert.equal(body.ok, true);
    assert.equal(body.pinnedMessage?.id, 'msg-1');

    // Re-point the pin at the now-quarantined message — it must read back
    // null rather than surfacing unreviewed content.
    sessionRow.metadata = {
      pinnedMessage: {
        messageId: 'msg-gone',
        pinnedAt: new Date().toISOString(),
        pinnedBy: 'host-1',
      },
    };
    const hidden = await invoke(
      handlers,
      'GET /streaming/sessions/:sessionId/chat',
      { params: { sessionId }, query: {} },
    );
    assert.equal(
      (hidden.result as { pinnedMessage: unknown }).pinnedMessage,
      null,
    );
  });
});

// ── 3. Buy-now ───────────────────────────────────────────────────────────────

interface PoolClient {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[] }>;
  release: () => void;
}

/**
 * Transaction-client mock for the buy-now path: serves the FOR UPDATE lot
 * lock (with the joined seller/listing-status columns), the sold
 * transition, the shared checkout-order machinery (listing lock,
 * reservation scans, seller reach, order insert, listing pause, lot
 * order link) and the live_lot_events appends.
 */
function createBuyNowClient(options: {
  lot: Record<string, unknown> | null;
  listing?: Record<string, unknown> | null;
  orderRow?: Record<string, unknown> | null;
  /** The hold an existing lot order owns, as the replay read would return it.
   *  Absent or null means the order owns no reservation row — a different fact
   *  from "the hold is live", and the response must not invent one. */
  reservation?: Record<string, unknown> | null;
}) {
  const queries: { sql: string; args: unknown[] }[] = [];
  const lot = options.lot ? { ...options.lot } : null;
  const listing =
    options.listing === undefined ? LISTING_ROW() : options.listing;
  const insertedOrders: Record<string, unknown>[] = [];

  const client: PoolClient = {
    query: async (sql: string, args: unknown[] = []) => {
      queries.push({ sql, args });
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      // The shared checkout authors its hold deadline from the database clock
      // (lib/auctionClock.ts readDatabaseNow) and refuses to invent one when the
      // clock cannot be read. A fixed instant is what makes the deadline the
      // tests assert against the config TTL observable.
      if (sql.includes('SELECT NOW()::timestamptz AS now')) {
        return { rows: [{ now: '2026-01-01 00:00:00.000+00' }] };
      }
      // Buy-now lot lock: SELECT l.*, ... FROM live_lots l ... FOR UPDATE OF l
      if (sql.includes('FROM live_lots l') && sql.includes('FOR UPDATE')) {
        if (!lot) return { rows: [] };
        // Mirror the `(l.closes_at IS NOT NULL AND l.closes_at <= NOW()) AS
        // due_now` column that lock select now computes on the database clock:
        // the expired-deadline purchase still 409s, and it 409s for the same
        // reason the database would give it.
        const closesAt = lot.closes_at ? Date.parse(String(lot.closes_at)) : null;
        return { rows: [{ ...lot, due_now: closesAt !== null && closesAt <= Date.now() }] };
      }
      // Buy-now sold transition.
      if (sql.includes('UPDATE live_lots') && sql.includes("status = 'sold'")) {
        if (!lot) return { rows: [] };
        Object.assign(lot, {
          status: 'sold',
          winner_id: args[1],
          high_bid_minor: String(args[2]),
          high_bidder_id: args[1],
          high_bid_id: null,
          closed_at: new Date().toISOString(),
          version: Number(lot.version) + 1,
        });
        return { rows: [{ ...lot }] };
      }
      // Shared checkout: lot order_id link.
      if (sql.includes('UPDATE live_lots') && sql.includes('order_id')) {
        if (!lot) return { rows: [] };
        Object.assign(lot, {
          order_id: args[1],
          version: Number(lot.version) + 1,
        });
        return { rows: [{ ...lot }] };
      }
      // Listing lock in the shared checkout path.
      if (sql.includes('FROM listings') && sql.includes('FOR UPDATE')) {
        return { rows: listing ? [{ ...listing }] : [] };
      }
      // Re-read of listing status after reservation reconcile.
      if (sql.includes('SELECT status FROM listings')) {
        return { rows: listing ? [{ status: listing.status }] : [] };
      }
      // Seller reach lookup (users.reach_state).
      if (sql.includes('FROM users')) {
        return { rows: [{ reach_state: 'normal', reach_reason: null, reach_set_at: null }] };
      }
      // The idempotent-replay read: an existing order together with the hold it
      // owns, in the single statement the route uses (LOT_ORDER_WITH_HOLD_SQL).
      // Answered here rather than by the reservation scans below because the two
      // are read at one instant, which is the point of the statement.
      if (sql.includes('FROM orders o')) {
        if (!options.orderRow) return { rows: [] };
        return { rows: [{ ...options.orderRow, ...(options.reservation ?? {}) }] };
      }
      // Expired/active reservation scans → none.
      if (sql.includes('FROM listing_checkout_reservations')) {
        if (sql.includes('INSERT')) {
          return { rows: [] };
        }
        if (sql.includes('SELECT')) {
          return { rows: [] };
        }
        return { rows: [] };
      }
      // Order insert.
      if (sql.includes('INSERT INTO orders')) {
        const orderRow = {
          id: String(args[0]),
          buyer_id: args[1],
          seller_id: args[2],
          listing_id: args[3],
          subtotal_gbp: String(args[4]),
          buyer_protection_fee_gbp: String(args[5]),
          postage_fee_gbp: String(args[6]),
          total_gbp: String(args[7]),
          status: 'created',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        insertedOrders.push(orderRow);
        return { rows: [orderRow] };
      }
      if (sql.includes('UPDATE listing_checkout_reservations')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE listings')) {
        return { rows: [] };
      }
      if (sql.includes('UPDATE live_shopping_current_lots')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
    release: () => {},
  };
  return { client, queries, insertedOrders, lot };
}

function createEngineDbForBuyNow(
  client: PoolClient,
  opts: { sessionRow?: Record<string, unknown> | null } = {},
) {
  const db = {
    query: async (sql: string, args: unknown[] = []) => {
      void args;
      if (sql.includes('live_shopping_sessions')) {
        return {
          rows:
            opts.sessionRow === null
              ? []
              : [opts.sessionRow ?? SESSION_ROW()],
        };
      }
      return { rows: [] };
    },
    connect: async () => client,
  };
  return db;
}

function setupEngine(db: { query: unknown; connect: unknown }) {
  const { app, handlers } = createMockApp();
  registerLiveLotEngineRoutes({
    app: app as never,
    db: db as never,
    resolveAuthenticatedUserId: resolveUser as never,
    createApiError: createApiError as never,
    calculateCommercePlatformChargeGbp: ((subtotalGbp: number) =>
      Math.round(subtotalGbp * 0.05 * 100) / 100) as never,
  });
  return handlers;
}

describe('POST /streaming/sessions/:sessionId/lots/:lotId/buy-now', () => {
  it('hammers the lot sold to the buyer and creates the order through the shared checkout path', async () => {
    const sessionId = 'sess-bn-1';
    const engine = createBuyNowClient({
      lot: LIVE_LOT_ROW({ session_id: sessionId }),
    });
    const db = createEngineDbForBuyNow(engine.client, {
      sessionRow: { ...SESSION_ROW({ id: sessionId }), status: 'live' },
    });
    const handlers = setupEngine(db);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );

    assert.equal(reply._sentCode, 201);
    const body = result as {
      ok: boolean;
      idempotent: boolean;
      lot: {
        status: string;
        winnerId: string;
        highBidMinor: number;
        buyNowPriceMinor: number;
        orderId: string;
      };
      order: {
        buyerId: string;
        sellerId: string;
        subtotalGbp: number;
        totalGbp: number;
        status: string;
      };
      checkout: { reservationId: string; reservationStatus: string; expiresAt: string };
    };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, false);
    assert.equal(body.lot.status, 'sold');
    // The response IS the entitled per-user read — the buyer's own purchase
    // carries their own id. The shared-topic frames below must not.
    assert.equal(body.lot.winnerId, 'buyer-1');
    assert.equal(body.lot.highBidMinor, 9000, 'committed price is the buy-now price');
    assert.equal(body.lot.buyNowPriceMinor, 9000);
    assert.ok(body.lot.orderId, 'order link must be on the returned lot');
    assert.equal(body.order.buyerId, 'buyer-1');
    assert.equal(body.order.sellerId, 'host-1');
    assert.equal(body.order.subtotalGbp, 90, 'order subtotal is the buy-now price, not the list price');
    assert.equal(body.order.status, 'created');
    assert.ok(body.checkout.reservationId);
    assert.equal(
      body.checkout.reservationStatus,
      'active',
      'a created hold is stated with the status the reservation row was inserted with',
    );
    // The deadline is the instant the fake database was asked at, plus the TTL
    // every checkout surface shares (config.ts checkoutReservationTtlSeconds).
    // A deadline authored on the app server's clock would land near the test
    // runner's date and fail here.
    const expectedHoldExpiry = new Date(
      Date.parse('2026-01-01T00:00:00.000Z') + config.checkoutReservationTtlSeconds * 1000,
    ).toISOString();
    assert.equal(body.checkout.expiresAt, expectedHoldExpiry);
    const reservationInsert = engine.queries.find((q) =>
      q.sql.includes('INSERT INTO listing_checkout_reservations'),
    );
    assert.ok(reservationInsert);
    assert.equal(
      reservationInsert.args[5],
      expectedHoldExpiry,
      'the hold row carries the deadline the response states',
    );
    const orderInsert = engine.queries.find((q) => q.sql.includes('INSERT INTO orders'));
    assert.equal(
      orderInsert?.args[10],
      expectedHoldExpiry,
      'the order row and the reservation row must carry the same hold deadline',
    );

    // Order insert happened inside the transaction with the 'created'
    // status and the lot-settle idempotency key.
    assert.equal(engine.insertedOrders.length, 1);
    assert.equal(engine.insertedOrders[0].status, 'created');

    // The listing was paused reservation-owned, the live_lot reservation
    // row was written, and the lot events carry the full lifecycle.
    const eventTypes = engine.queries
      .filter((q) => q.sql.includes('INSERT INTO live_lot_events'))
      .map((q) => String(q.args[3]));
    assert.deepEqual(eventTypes, [
      'lot.closed',
      'lot.sold',
      'lot.settlement_started',
      'lot.order_created',
    ]);
    assert.ok(
      engine.queries.some(
        (q) =>
          q.sql.includes('UPDATE listings') &&
          q.sql.includes("pause_source = 'checkout_reservation'"),
      ),
      'listing must pause with checkout_reservation provenance',
    );
    assert.ok(
      engine.queries.some(
        (q) =>
          q.sql.includes('INSERT INTO listing_checkout_reservations') &&
          q.sql.includes("'live_lot'"),
      ),
      'the listing reservation must be recorded',
    );
    // …and the value it writes is one the schema permits: the two halves of the
    // defect this path carried (code writing a provenance the table rejected).
    assert.deepEqual(
      reservationSourceEnum().slice().sort(),
      ['auction', 'direct', 'live_lot', 'offer'],
      'listing_checkout_reservations.source must admit the provenance this path writes',
    );

    // Realtime fan-out mirrors the close+settle vocabulary — viewers
    // converge without a new event type. Identity privacy: the shared
    // session topic carries NO winner/buyer identity (the bid broadcast's
    // rule — an id here is an enumeration channel); the buyer reads their
    // own id from the response above, and the amount facts stay.
    const soldEvents = eventsFor(sessionId, 'lot.sold');
    assert.equal(soldEvents.length, 1);
    assert.equal(soldEvents[0].payload.winnerId, undefined);
    assert.equal(soldEvents[0].payload.trigger, 'buy_now');
    assert.equal(soldEvents[0].payload.highBidMinor, 9000);
    const soldLotDto = soldEvents[0].payload.lot as Record<string, unknown>;
    assert.equal(soldLotDto.winnerId, undefined, 'the shared lot frame must not carry the winner id');
    assert.equal(soldLotDto.highBidderId, undefined, 'the shared lot frame must not carry the high bidder id');
    assert.equal(soldLotDto.status, 'sold', 'the sale fact stays on the shared frame');
    assert.ok(soldLotDto.orderId, 'the order reference stays so the host panel converges');

    const closedEvents = eventsFor(sessionId, 'lot.closed');
    assert.equal(closedEvents.length, 1);
    assert.equal(closedEvents[0].payload.winnerId, undefined);
    assert.equal(closedEvents[0].payload.reason, 'buy_now');
    assert.equal(
      (closedEvents[0].payload.lot as Record<string, unknown>).highBidderId,
      undefined,
    );

    const settlementEvents = eventsFor(sessionId, 'lot.settlement_started');
    assert.equal(settlementEvents.length, 1);
    assert.equal(settlementEvents[0].payload.winnerId, undefined);
    assert.ok(settlementEvents[0].payload.orderId, 'the settlement frame keeps its order reference');

    const orderCreatedEvents = eventsFor(sessionId, 'lot.order_created');
    assert.equal(orderCreatedEvents.length, 1);
    const orderDto = orderCreatedEvents[0].payload.order as Record<string, unknown>;
    assert.equal(orderDto.buyerId, undefined, 'the shared order frame must not carry the buyer id');
    assert.equal(orderDto.sellerId, undefined, 'the shared order frame must not carry the seller id');
    assert.equal(orderDto.status, 'created', 'the order fact stays');
    assert.ok(orderCreatedEvents[0].payload.reservationId);
    assert.ok(orderCreatedEvents[0].payload.expiresAt);
  });

  it('rejects purchase when the session is not live', async () => {
    const engine = createBuyNowClient({ lot: LIVE_LOT_ROW() });
    const db = createEngineDbForBuyNow(engine.client, {
      sessionRow: { ...SESSION_ROW({ id: 'sess-bn-2' }), status: 'ended' },
    });
    const handlers = setupEngine(db);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId: 'sess-bn-2', lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(reply._sentCode, 409);
    assert.equal((result as { code: string }).code, 'STREAM_NOT_LIVE');
    assert.equal(engine.insertedOrders.length, 0);
  });

  it('rejects auction-only lots, terminal lots and self-purchase', async () => {
    const sessionId = 'sess-bn-3';

    // Auction-only: no buy_now_price_minor.
    const noBuyNow = createBuyNowClient({
      lot: LIVE_LOT_ROW({ session_id: sessionId, buy_now_price_minor: null }),
    });
    const dbA = createEngineDbForBuyNow(noBuyNow.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlersA = setupEngine(dbA);
    const denied = await invoke(
      handlersA,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(denied.reply._sentCode, 409);
    assert.equal(
      (denied.result as { code: string }).code,
      'BUY_NOW_NOT_AVAILABLE',
    );

    // Already sold to someone else.
    const sold = createBuyNowClient({
      lot: LIVE_LOT_ROW({
        session_id: sessionId,
        status: 'sold',
        winner_id: 'other-buyer',
      }),
    });
    const dbB = createEngineDbForBuyNow(sold.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlersB = setupEngine(dbB);
    const soldOut = await invoke(
      handlersB,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(soldOut.reply._sentCode, 409);
    assert.equal((soldOut.result as { code: string }).code, 'LOT_SOLD');

    // The lot seller can never buy their own lot.
    const own = createBuyNowClient({
      lot: LIVE_LOT_ROW({ session_id: sessionId, seller_id: 'host-1' }),
    });
    const dbC = createEngineDbForBuyNow(own.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlersC = setupEngine(dbC);
    const selfBuy = await invoke(
      handlersC,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'host-1', role: 'seller' },
      },
    );
    assert.equal(selfBuy.reply._sentCode, 403);
    assert.equal(
      (selfBuy.result as { code: string }).code,
      'SELLER_RESTRICTED',
    );
  });

  it('rejects when the deadline passed or the high bid already reached the buy-now price', async () => {
    const sessionId = 'sess-bn-4';

    const expired = createBuyNowClient({
      lot: LIVE_LOT_ROW({
        session_id: sessionId,
        closes_at: new Date(Date.now() - 5_000).toISOString(),
      }),
    });
    const dbA = createEngineDbForBuyNow(expired.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlersA = setupEngine(dbA);
    const late = await invoke(
      handlersA,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(late.reply._sentCode, 409);
    assert.equal(
      (late.result as { code: string }).code,
      'LOT_PURCHASE_WINDOW_CLOSED',
    );

    // High bid == buy-now price → the auction already outran the fixed
    // price; undercutting the high bidder would be dishonest.
    const outbid = createBuyNowClient({
      lot: LIVE_LOT_ROW({
        session_id: sessionId,
        high_bid_minor: '9000',
        buy_now_price_minor: '9000',
      }),
    });
    const dbB = createEngineDbForBuyNow(outbid.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlersB = setupEngine(dbB);
    const over = await invoke(
      handlersB,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(over.reply._sentCode, 409);
    assert.equal(
      (over.result as { code: string }).code,
      'BUY_NOW_NOT_AVAILABLE',
    );
    assert.equal(engineCountInserts(outbid), 0);
  });

  it('replays the committed purchase idempotently for the same buyer', async () => {
    const sessionId = 'sess-bn-5';
    const orderRow = {
      id: 'ord_existing',
      buyer_id: 'buyer-1',
      seller_id: 'host-1',
      listing_id: 'listing-1',
      subtotal_gbp: '90',
      buyer_protection_fee_gbp: '4.5',
      postage_fee_gbp: '0',
      total_gbp: '94.5',
      status: 'created',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const engine = createBuyNowClient({
      lot: LIVE_LOT_ROW({
        session_id: sessionId,
        status: 'sold',
        winner_id: 'buyer-1',
        order_id: 'ord_existing',
      }),
      orderRow,
      // The hold the original purchase created, stated as the replay read would
      // return it: the status, the ISO deadline, and the database's own
      // judgement of whether it has lapsed.
      reservation: {
        reservation_id: 'lres_existing',
        reservation_status: 'active',
        reservation_expires_at: '2026-01-01T00:30:00.000Z',
        reservation_expired: false,
      },
    });
    const db = createEngineDbForBuyNow(engine.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlers = setupEngine(db);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(reply._sentCode, 200);
    const body = result as {
      ok: boolean;
      idempotent: boolean;
      order: { id: string };
      checkout: {
        reservationId: string;
        reservationStatus: string;
        expiresAt: string;
        expired: boolean;
      };
    };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, true);
    assert.equal(body.order.id, 'ord_existing');
    assert.equal(engine.insertedOrders.length, 0, 'replay must not insert a second order');
    assert.deepEqual(
      body.checkout,
      {
        reservationId: 'lres_existing',
        reservationStatus: 'active',
        expiresAt: '2026-01-01T00:30:00.000Z',
        expired: false,
      },
      'a replayed purchase states the hold in the same shape a fresh one does',
    );
  });

  it('states no hold for a replayed order that owns no reservation', async () => {
    const sessionId = 'sess-bn-6';
    const engine = createBuyNowClient({
      lot: LIVE_LOT_ROW({
        session_id: sessionId,
        status: 'sold',
        winner_id: 'buyer-1',
        order_id: 'ord_unheld',
      }),
      orderRow: {
        id: 'ord_unheld',
        buyer_id: 'buyer-1',
        seller_id: 'host-1',
        listing_id: 'listing-1',
        subtotal_gbp: '90',
        buyer_protection_fee_gbp: '4.5',
        postage_fee_gbp: '0',
        total_gbp: '94.5',
        status: 'created',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      // No reservation facts: the lateral returns nothing for this order.
      reservation: null,
    });
    const db = createEngineDbForBuyNow(engine.client, {
      sessionRow: SESSION_ROW({ id: sessionId }),
    });
    const handlers = setupEngine(db);

    const { result, reply } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/lots/:lotId/buy-now',
      {
        params: { sessionId, lotId: 'lot-1' },
        authUser: { userId: 'buyer-1', role: 'viewer' },
      },
    );
    assert.equal(reply._sentCode, 200);
    const body = result as { ok: boolean; idempotent: boolean; checkout?: unknown };
    assert.equal(body.ok, true);
    assert.equal(body.idempotent, true);
    // The order is reported and no hold is invented for it. "No reservation" and
    // "the reservation is live" are different facts, and a client handed neither
    // can render either one honestly.
    assert.equal(body.checkout, undefined);
  });
});

function engineCountInserts(engine: ReturnType<typeof createBuyNowClient>) {
  return engine.insertedOrders.length;
}

// ── 4. buyNowPriceMinor on schedule + the current-lot projection ─────────────

describe('buy-now price plumbing', () => {
  it('schedule persists buy_now_price_minor and the lot DTO carries buyNowPriceMinor', async () => {
    const queries: { sql: string; args: unknown[] }[] = [];
    const client: PoolClient = {
      query: async (sql: string, args: unknown[] = []) => {
        queries.push({ sql, args });
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
          return { rows: [] };
        }
        if (sql.includes('FROM listings') && sql.includes('FOR UPDATE')) {
          return { rows: [LISTING_ROW()] };
        }
        if (sql.includes('INSERT INTO live_lots')) {
          return {
            rows: [
              LIVE_LOT_ROW({
                id: String(args[0]),
                lot_number: Number(args[3]),
                position: Number(args[4]),
                status: 'scheduled',
                start_price_minor: String(args[6]),
                reserve_price_minor: args[7] ?? null,
                buy_now_price_minor: args[8] ?? null,
                min_increment_minor: String(args[9]),
                high_bid_minor: '0',
                seller_id: undefined,
                listing_status: undefined,
              }),
            ],
          };
        }
        return { rows: [] };
      },
      release: () => {},
    };
    const db = {
      query: async (sql: string, args: unknown[] = []) => {
        queries.push({ sql, args });
        if (sql.includes('live_shopping_sessions')) {
          return { rows: [SESSION_ROW()] };
        }
        if (sql.includes('live_lot_snapshots')) {
          return { rows: [] };
        }
        return { rows: [] };
      },
      connect: async () => client,
    };
    const handlers = setupEngine(db);

    // Method-qualified key: GET /lots shares the path and would shadow the
    // plain-key entry in the mock harness.
    const { result, reply } = await invoke(
      handlers,
      'POST /streaming/sessions/:sessionId/lots',
      {
        params: { sessionId: 'sess-1' },
        body: {
          listingId: 'listing-1',
          lotNumber: 3,
          startPriceMinor: 1200,
          buyNowPriceMinor: 6000,
          minIncrementMinor: 200,
        },
        authUser: { userId: 'host-1', role: 'seller' },
      },
    );

    assert.equal(reply._sentCode, 201);
    const lot = (result as { lot: { buyNowPriceMinor: number | null; status: string } }).lot;
    assert.equal(lot.status, 'scheduled');
    assert.equal(lot.buyNowPriceMinor, 6000);

    const insert = queries.find((q) => q.sql.includes('INSERT INTO live_lots'));
    assert.ok(insert, 'the lot insert must run');
    assert.ok(insert.sql.includes('buy_now_price_minor'));
    assert.equal(insert.args[8], 6000, 'buyNowPriceMinor binds as the buy_now_price_minor column');
  });

  it('the current-lot projection surfaces buyNowPriceMinor to viewers', async () => {
    const sessionId = 'sess-bn-proj';
    const sessionRow = SESSION_ROW({ id: sessionId });
    const db = {
      queryCalls: [] as { sql: string; args: unknown[] }[],
      query: async (sql: string, args: unknown[] = []) => {
        if (sql.includes('FROM live_shopping_current_lots')) {
          return {
            rows: [
              {
                session_id: sessionId,
                listing_id: 'listing-1',
                lot_number: 1,
                current_price: '50',
                bid_count: 2,
                updated_at: new Date().toISOString(),
                lot_id: 'lot-1',
                lot_status: 'open',
                lot_closes_at: null,
                lot_extension_count: 0,
                lot_min_increment_minor: '100',
                lot_start_price_minor: '0',
                lot_buy_now_price_minor: '6000',
                lot_title: 'Vintage tee',
                lot_image_url: 'https://img.example.com/t.jpg',
              },
            ],
          };
        }
        if (sql.includes('live_shopping_sessions')) {
          return { rows: [sessionRow] };
        }
        void args;
        return { rows: [] };
      },
      connect: async () => {
        throw new Error('not needed');
      },
    };
    const handlers = setupStreaming(db);

    const { result } = await invoke(
      handlers,
      '/streaming/sessions/:sessionId/current-lot',
      { params: { sessionId } },
    );
    const lot = (result as { lot: { buyNowPriceMinor: number | null } }).lot;
    assert.equal(lot.buyNowPriceMinor, 6000);
  });
});
