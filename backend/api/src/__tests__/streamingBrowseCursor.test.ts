// Streaming browse-contract tests — cover the GET /streaming/sessions
// directory contract added in the Oct-16 upgrade:
//   - opaque keyset cursor (encodeSessionCursor/decodeSessionCursor): a
//     nextCursor decodes into the next page's keyset predicates and page 2
//     continues with no overlap or duplicates
//   - merged bucket ordering live → upcoming → ended holds across pages,
//     and a cursor in a later bucket never revisits consumed buckets
//   - nextCursor is truthful — present only while more pages exist, absent
//     on the last page
//   - the `category` filter applies to the SQL-filtered buckets (lot
//     snapshot / pinned-listing membership) and to the provider-live bucket
//     via the batched membership query
//   - malformed / foreign-shape cursors restart at the first page (feed
//     convention), and the `limit`/`cursor` bounds are enforced
//
// Same mock-harness pattern as streamingDiscovery.test.ts /
// streamingHardening.test.ts: node:test, an ESM load hook stubbing
// lib/realtime, a mock app capturing handlers, and a mock pg that applies
// the keyset predicates the SQL text binds — so cursor continuation is
// exercised end-to-end, not just asserted on the wire shape.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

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
const { getStreamProvider } = await import('../lib/streaming/index.js');

// ── Mock Fastify / pg harness ────────────────────────────────────────────────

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
  // Keyed by "METHOD path" so GET/POST on the same path don't collide.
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

const SESSION_ROW = (overrides: Partial<Record<string, unknown>> = {}) => ({
  id: 'sess-1',
  title: 'Live auction',
  host_user_id: 'host-1',
  status: 'created',
  room_url: 'ws://localhost:7880',
  recording_url: null,
  recording_enabled: false,
  max_viewers: 100,
  viewer_count: 0,
  metadata: {},
  created_at: new Date().toISOString(),
  started_at: null,
  ended_at: null,
  scheduled_start_at: null,
  like_count: '0',
  ...overrides,
});

interface QueryCall {
  sql: string;
  args: unknown[];
}

/**
 * Directory-list mock. Applies the predicates the real SQL binds so cursor
 * continuation is verified against the decoded values, not just the fact a
 * cursor string was accepted:
 *   - upcoming/ended bucket queries get their keyset (`> k OR (k AND id > id)`
 *     for upcoming, `< k OR (k AND id > id)` for ended), category EXISTS and
 *     LIMIT honoured
 *   - the live-bucket row lookup (`WHERE id = ANY($1)`) and the batched
 *     category-membership query (`SELECT DISTINCT s.id AS session_id`)
 *   - discovery enrichment returns nothing (EMPTY_ENRICHMENT nulls)
 */
function createBrowseDb(options: {
  sessions?: Record<string, unknown>[];
  /** Category membership per session id — models a matching lot snapshot
   *  or pinned-listing category. */
  categories?: Record<string, string[]>;
}) {
  const queryCalls: QueryCall[] = [];
  const sessions = options.sessions ?? [];
  const categories = options.categories ?? {};
  const hasCategory = (id: string, category: string) =>
    (categories[id] ?? []).includes(category);

  /** Args layout: [category?, cursorKey?, cursorId?, scanLimit] — the limit
   *  is always last; cursor values sit just before it when the keyset
   *  clause is present. */
  const keyset = (sql: string, args: unknown[], marker: string) => {
    if (!sql.includes(marker)) return null;
    return {
      k: String(args[args.length - 3]),
      id: String(args[args.length - 2]),
    };
  };
  const categoryArg = (sql: string, args: unknown[]): string | null =>
    sql.includes('snap.category = $') ? String(args[0]) : null;
  const scanLimit = (args: unknown[]) => Number(args[args.length - 1]);

  const db = {
    queryCalls,
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });

      // Batched category membership for the provider-live bucket.
      if (sql.includes('SELECT DISTINCT s.id AS session_id')) {
        const ids = (args[0] as string[]) ?? [];
        const category = String(args[1]);
        return {
          rows: ids
            .filter((id) => hasCategory(id, category))
            .map((id) => ({ session_id: id })),
        };
      }
      // Discovery enrichment — degrade to EMPTY_ENRICHMENT (null fields).
      if (sql.includes('LEFT JOIN users u ON u.id = s.host_user_id')) {
        return { rows: [] };
      }
      // Upcoming bucket: scheduled_start_at ASC, id ASC with (key, id) keyset.
      if (sql.includes('scheduled_start_at IS NOT NULL')) {
        const category = categoryArg(sql, args);
        const after = keyset(sql, args, 's.scheduled_start_at > $');
        let rows = sessions.filter(
          (s) =>
            s.scheduled_start_at != null &&
            ['created', 'draft', 'backstage'].includes(String(s.status)),
        );
        if (category) rows = rows.filter((s) => hasCategory(String(s.id), category));
        if (after) {
          rows = rows.filter((s) => {
            const k = String(s.scheduled_start_at);
            const id = String(s.id);
            return k > after.k || (k === after.k && id > after.id);
          });
        }
        rows = [...rows].sort(
          (a, b) =>
            String(a.scheduled_start_at).localeCompare(String(b.scheduled_start_at)) ||
            String(a.id).localeCompare(String(b.id)),
        );
        return { rows: rows.slice(0, scanLimit(args)) };
      }
      // Ended bucket: COALESCE(ended_at, created_at) DESC, id ASC.
      if (sql.includes("s.status = 'ended'")) {
        const category = categoryArg(sql, args);
        const after = keyset(sql, args, 'COALESCE(s.ended_at, s.created_at) <');
        const keyOf = (s: Record<string, unknown>) =>
          String(s.ended_at ?? s.created_at);
        let rows = sessions.filter((s) => s.status === 'ended');
        if (category) rows = rows.filter((s) => hasCategory(String(s.id), category));
        if (after) {
          rows = rows.filter((s) => {
            const k = keyOf(s);
            const id = String(s.id);
            return k < after.k || (k === after.k && id > after.id);
          });
        }
        rows = [...rows].sort(
          (a, b) => keyOf(b).localeCompare(keyOf(a)) || String(a.id).localeCompare(String(b.id)),
        );
        return { rows: rows.slice(0, scanLimit(args)) };
      }
      // Live-bucket row lookup for provider-active rooms.
      if (sql.includes('FROM live_shopping_sessions') && sql.includes('ANY($1)')) {
        const ids = (args[0] as string[]) ?? [];
        return { rows: sessions.filter((s) => ids.includes(String(s.id))) };
      }
      if (sql.includes('FROM live_shopping_sessions')) {
        const row = sessions.find((s) => s.id === args[0]);
        return { rows: row ? [row] : [] };
      }
      return { rows: [] };
    },
    connect: async () => {
      throw new Error('not needed for these tests');
    },
  };
  return db;
}

function setup(db: ReturnType<typeof createBrowseDb>) {
  const { app, handlers } = createMockApp();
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
  });
  return handlers;
}

async function invoke(
  handlers: Map<string, RouteHandler>,
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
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

// ── Provider live-room seeding ───────────────────────────────────────────────
// The directory's live bucket comes from the stream provider (the mock
// provider by default in tests — LIVE_STREAM_PROVIDER unset). Its room map
// is a module singleton, so every test that lists the directory clears it
// first for isolation, then seeds rooms with deterministic ids/viewer counts.

type ProviderRoomMap = Map<
  string,
  {
    roomId: string;
    title: string;
    hostUserId: string;
    status: 'created' | 'live' | 'ended' | 'failed';
    roomUrl: string;
    viewerCount: number;
    createdAt: string;
  }
>;

const providerRooms = (): ProviderRoomMap =>
  (getStreamProvider() as unknown as { streams: ProviderRoomMap }).streams;

const clearLiveRooms = () => providerRooms().clear();

const seedLiveRoom = (roomId: string, viewerCount: number) => {
  providerRooms().set(roomId, {
    roomId,
    title: `Live room ${roomId}`,
    hostUserId: 'host-live',
    status: 'live',
    roomUrl: 'ws://localhost:7880',
    viewerCount,
    createdAt: new Date().toISOString(),
  });
};

type ListResponse = {
  ok: boolean;
  sessions: Array<{ roomId: string } & Record<string, unknown>>;
  nextCursor: string | null;
};

const listSessions = async (
  handlers: Map<string, RouteHandler>,
  query: Record<string, string>,
): Promise<ListResponse> => {
  const { result } = await invoke(handlers, 'GET', '/streaming/sessions', { query });
  return result as ListResponse;
};

const ids = (page: ListResponse) => page.sessions.map((s) => s.roomId);

// ── Keyset cursor continuation ───────────────────────────────────────────────

describe('GET /streaming/sessions keyset pagination', () => {
  it('page 2 continues from nextCursor with no overlap or duplicates, and the last page omits nextCursor', async () => {
    clearLiveRooms();
    // Five ended sessions, ended_at strictly descending — the ended bucket
    // emits most-recent-first.
    const ended = [1, 2, 3, 4, 5].map((n) =>
      SESSION_ROW({
        id: `ended-${n}`,
        status: 'ended',
        ended_at: new Date(Date.now() - n * 60_000).toISOString(),
      }),
    );
    const db = createBrowseDb({ sessions: ended });
    const handlers = setup(db);

    const page1 = await listSessions(handlers, { status: 'ended', limit: '2' });
    assert.equal(page1.ok, true);
    assert.deepEqual(ids(page1), ['ended-1', 'ended-2']);
    assert.ok(page1.nextCursor, 'page 1 must carry nextCursor while rows remain');
    // The cursor is an opaque base64url token, not a bare offset or id.
    assert.match(page1.nextCursor!, /^[A-Za-z0-9_-]+$/);

    const page2 = await listSessions(handlers, {
      status: 'ended',
      limit: '2',
      cursor: page1.nextCursor!,
    });
    assert.deepEqual(ids(page2), ['ended-3', 'ended-4']);
    assert.ok(page2.nextCursor, 'page 2 must carry nextCursor — one row remains');

    // The decoded cursor fed the SQL keyset: the ended query for page 2
    // bound (cursorKey, cursorId) = page-1's last (ended_at, id).
    const page2EndedQuery = db.queryCalls
      .filter((c) => c.sql.includes("s.status = 'ended'"))
      .at(-1);
    assert.ok(page2EndedQuery);
    const args = page2EndedQuery!.args;
    assert.equal(
      args[args.length - 3],
      ended[1].ended_at,
      'cursor key must decode to page-1 last row\'s sort key',
    );
    assert.equal(args[args.length - 2], 'ended-2');

    const page3 = await listSessions(handlers, {
      status: 'ended',
      limit: '2',
      cursor: page2.nextCursor!,
    });
    assert.deepEqual(ids(page3), ['ended-5']);
    assert.equal(
      page3.nextCursor,
      null,
      'the last page must not fabricate a cursor — hasMore is false',
    );

    // Full walk: every session exactly once, in order.
    const walked = [...ids(page1), ...ids(page2), ...ids(page3)];
    assert.equal(new Set(walked).size, 5, 'no duplicates across pages');
    assert.deepEqual(walked, ['ended-1', 'ended-2', 'ended-3', 'ended-4', 'ended-5']);
  });

  it('orders the merged directory live → upcoming → ended across pages without revisiting consumed buckets', async () => {
    clearLiveRooms();
    seedLiveRoom('live-lo', 10);
    seedLiveRoom('live-hi', 30);
    const soon = new Date(Date.now() + 60 * 60_000).toISOString();
    const later = new Date(Date.now() + 2 * 60 * 60_000).toISOString();
    const db = createBrowseDb({
      sessions: [
        SESSION_ROW({ id: 'up-later', status: 'created', scheduled_start_at: later }),
        SESSION_ROW({ id: 'up-sooner', status: 'created', scheduled_start_at: soon }),
        SESSION_ROW({
          id: 'end-new',
          status: 'ended',
          ended_at: new Date(Date.now() - 60_000).toISOString(),
        }),
        SESSION_ROW({
          id: 'end-old',
          status: 'ended',
          ended_at: new Date(Date.now() - 120_000).toISOString(),
        }),
      ],
    });
    const handlers = setup(db);

    // Page 1 — the live bucket: viewerCount DESC, roomId ASC.
    const page1 = await listSessions(handlers, { limit: '2' });
    assert.deepEqual(ids(page1), ['live-hi', 'live-lo']);
    assert.ok(page1.nextCursor);

    // Page 2 — the live bucket is fully consumed by its cursor; upcoming
    // (soonest-first) follows. No live room may repeat.
    const page2 = await listSessions(handlers, {
      limit: '2',
      cursor: page1.nextCursor!,
    });
    assert.deepEqual(ids(page2), ['up-sooner', 'up-later']);
    assert.ok(page2.nextCursor);

    // Page 3 — the upcoming cursor skips both earlier buckets entirely;
    // ended replays land most-recent-first and exhaust the directory.
    const page3 = await listSessions(handlers, {
      limit: '2',
      cursor: page2.nextCursor!,
    });
    assert.deepEqual(ids(page3), ['end-new', 'end-old']);
    assert.equal(page3.nextCursor, null);

    const walked = [...ids(page1), ...ids(page2), ...ids(page3)];
    assert.equal(new Set(walked).size, 6, 'no session may appear on two pages');
  });
});

// ── Category filter ──────────────────────────────────────────────────────────

describe('GET /streaming/sessions category filter', () => {
  it('filters the SQL-driven buckets by lot-snapshot / pinned-listing membership', async () => {
    clearLiveRooms();
    const db = createBrowseDb({
      sessions: [
        SESSION_ROW({
          id: 'end-sneakers',
          status: 'ended',
          ended_at: new Date(Date.now() - 60_000).toISOString(),
        }),
        SESSION_ROW({
          id: 'end-vintage',
          status: 'ended',
          ended_at: new Date(Date.now() - 30_000).toISOString(),
        }),
      ],
      categories: { 'end-sneakers': ['sneakers'], 'end-vintage': ['vintage'] },
    });
    const handlers = setup(db);

    const page = await listSessions(handlers, {
      status: 'ended',
      category: 'sneakers',
      limit: '10',
    });
    assert.deepEqual(ids(page), ['end-sneakers']);
    assert.equal(page.nextCursor, null);

    // The filter is pushed into SQL: a lot-snapshot OR pinned-listing
    // EXISTS clause bound to the requested category.
    const filteredQuery = db.queryCalls.find((c) =>
      c.sql.includes("s.status = 'ended'"),
    );
    assert.ok(filteredQuery);
    assert.ok(filteredQuery!.sql.includes('live_lot_snapshots'));
    assert.ok(filteredQuery!.sql.includes('live_shopping_current_lots'));
    assert.equal(filteredQuery!.args[0], 'sneakers');
  });

  it('filters provider-live rooms through the batched membership query', async () => {
    clearLiveRooms();
    seedLiveRoom('live-sneakers', 5);
    seedLiveRoom('live-vintage', 9);
    const db = createBrowseDb({
      sessions: [],
      categories: { 'live-sneakers': ['sneakers'] },
    });
    const handlers = setup(db);

    const page = await listSessions(handlers, { category: 'sneakers', limit: '10' });
    assert.deepEqual(ids(page), ['live-sneakers']);

    const membershipQuery = db.queryCalls.find((c) =>
      c.sql.includes('SELECT DISTINCT s.id AS session_id'),
    );
    assert.ok(membershipQuery, 'live rooms must be filtered via the membership query');
    // The batch carries every live candidate (viewerCount DESC order).
    assert.deepEqual(membershipQuery!.args[0], ['live-vintage', 'live-sneakers']);
    assert.equal(membershipQuery!.args[1], 'sneakers');
  });
});

// ── Cursor decode hardening ──────────────────────────────────────────────────

describe('GET /streaming/sessions cursor decode', () => {
  const ended = () => [
    SESSION_ROW({
      id: 'end-a',
      status: 'ended',
      ended_at: new Date(Date.now() - 60_000).toISOString(),
    }),
    SESSION_ROW({
      id: 'end-b',
      status: 'ended',
      ended_at: new Date(Date.now() - 120_000).toISOString(),
    }),
  ];

  it('a malformed cursor restarts at the first page (feed convention)', async () => {
    clearLiveRooms();
    const db = createBrowseDb({ sessions: ended() });
    const handlers = setup(db);

    const fresh = await listSessions(handlers, { status: 'ended', limit: '10' });
    const garbage = await listSessions(handlers, {
      status: 'ended',
      limit: '10',
      cursor: 'not-a-real-cursor!!!',
    });
    assert.deepEqual(ids(garbage), ids(fresh));
    assert.equal(garbage.nextCursor, fresh.nextCursor);
  });

  it('a well-formed token with a foreign shape also restarts at page 1', async () => {
    clearLiveRooms();
    const db = createBrowseDb({ sessions: ended() });
    const handlers = setup(db);

    const foreign = Buffer.from(
      JSON.stringify({ v: 2, b: 'ended', k: 'x', id: 'y' }),
      'utf8',
    ).toString('base64url');
    const page = await listSessions(handlers, {
      status: 'ended',
      limit: '10',
      cursor: foreign,
    });
    assert.deepEqual(ids(page), ['end-a', 'end-b']);
  });
});

// ── Query contract bounds ────────────────────────────────────────────────────

describe('GET /streaming/sessions query bounds', () => {
  it('rejects limit > 100 and limit < 1', async () => {
    clearLiveRooms();
    const db = createBrowseDb({ sessions: [] });
    const handlers = setup(db);

    await assert.rejects(
      listSessions(handlers, { limit: '101' }),
    );
    await assert.rejects(
      listSessions(handlers, { limit: '0' }),
    );
  });

  it('rejects a cursor longer than 500 chars', async () => {
    clearLiveRooms();
    const db = createBrowseDb({ sessions: [] });
    const handlers = setup(db);

    await assert.rejects(
      listSessions(handlers, { cursor: 'x'.repeat(501) }),
    );
  });
});
