// Persisted session-summary tests (migration 412) — the post-stream
// performance record the seller surface re-opens:
//   - POST /sessions/:roomId/end writes ONE live_session_summaries row from
//     the same aggregate read that feeds the end event (record and broadcast
//     can never disagree), first-record-wins on retry (ON CONFLICT DO
//     NOTHING), and a failed summary write never fails the end response.
//   - peak_viewers is fail-closed: NULL when the ending process never issued
//     a viewer token for the session (no evidence), the tracked peak when it
//     did — never a coerced zero (§37.5).
//   - GET /streaming/summaries is host-scoped: the list is WHERE
//     host_user_id = the caller, the single-session read 404s an unknown
//     session and 403s another host's session, admin keeps the operator
//     view, and an unauthenticated caller is refused.
//
// Same mock-harness pattern as streamingHardening.test.ts: node:test, an
// ESM load hook stubbing lib/realtime, and a stateful mock app/db capturing
// queries.

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// The stub must export every named import the module graph pulls from
// lib/realtime — streaming.ts transitively reaches orderChatCards.ts (via
// liveLotEngine.ts), which imports the chat-family publisher too.
const loaderSource = [
  'export async function load(url, context, nextLoad) {',
  "  if (url.includes('/lib/realtime')) {",
  '    return {',
  '      format: "module",',
  "      source: 'globalThis.__capturedRealtime = globalThis.__capturedRealtime || []; export async function publishRealtimeEvent(e) { globalThis.__capturedRealtime.push(e); return 0; } export async function publishChatRealtimeEvent(e) { globalThis.__capturedRealtime.push(e); return 0; }',",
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

// Force the mock stream provider — the tests drive the full lifecycle
// (create → start → token → end) through the in-memory provider.
process.env.LIVE_STREAM_PROVIDER ??= 'mock';

const { registerStreamingRoutes } = await import('../routes/streaming.js');

// ── Captured realtime events ─────────────────────────────────────────────────

type CapturedEvent = {
  topic: string;
  type: string;
  payload: Record<string, unknown>;
};

const capturedEvents = (): CapturedEvent[] =>
  (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime ?? [];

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
  // Keyed by "METHOD path" — POST and GET on the same path (e.g.
  // /streaming/sessions) must not collide, so the map is method-scoped
  // (streamingDiscovery.test.ts grammar).
  const handlers = new Map<string, RouteHandler>();
  const capture = (method: string) =>
    (path: string, optsOrHandler: unknown, maybeHandler?: RouteHandler) => {
      handlers.set(`${method} ${path}`, maybeHandler ?? (optsOrHandler as RouteHandler));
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

const DEFAULT_LOT_AGGREGATES = {
  lots_shown: '3',
  lots_sold: '2',
  total_sales_minor: '42000',
  clips_requested: '2',
  clips_ended: '1',
  clips_failed: '0',
};

type SummaryDbOptions = {
  /** Staged live_lots aggregate row the end route's read returns. */
  lotAggregates?: Record<string, string>;
  /** Staged summary rows the read endpoint returns (host-filtered). */
  summaryRows?: Record<string, unknown>[];
  /** When true, the summary INSERT throws (best-effort guarantee under test). */
  failSummaryInsert?: boolean;
};

function createMockDb(options: SummaryDbOptions = {}) {
  const queryCalls: { sql: string; args: unknown[] }[] = [];
  const state = {
    /** The session row persistSession last reflected (INSERT ... RETURNING). */
    sessionRow: null as Record<string, unknown> | null,
    summaryInserts: [] as unknown[][],
  };
  const db = {
    queryCalls,
    state,
    query: async (sql: string, args: unknown[] = []) => {
      queryCalls.push({ sql, args });
      // Summary-table patterns MUST be checked before the session-table
      // ones — the read query JOINs both tables in one statement.
      if (sql.includes('INSERT INTO live_session_summaries')) {
        if (options.failSummaryInsert) {
          throw new Error('summary_write_unavailable');
        }
        state.summaryInserts.push(args);
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM live_session_summaries')) {
        const hostUserId = String(args[0]);
        const sessionId = args.length > 2 ? String(args[1]) : null;
        const rows = (options.summaryRows ?? []).filter((row) =>
          row.host_user_id === hostUserId
          && (sessionId == null || row.session_id === sessionId),
        );
        return { rows, rowCount: rows.length };
      }
      if (sql.includes('INSERT INTO live_shopping_sessions')) {
        // Reflect the persisted values back like INSERT ... RETURNING would,
        // and keep the row as the session fetchSessionRow reads.
        const row = {
          id: args[0],
          title: args[1],
          host_user_id: args[2],
          status: args[3],
          room_url: args[4],
          recording_url: null,
          recording_enabled: args[5],
          max_viewers: args[6],
          viewer_count: args[7],
          metadata: {},
          created_at: args[8],
          started_at: args[9],
          ended_at: args[10],
          scheduled_start_at: args[11] ?? null,
        };
        state.sessionRow = row;
        return { rows: [row], rowCount: 1 };
      }
      if (sql.includes('UPDATE live_shopping_sessions')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('live_shopping_sessions')) {
        return {
          rows: state.sessionRow ? [state.sessionRow] : [],
          rowCount: state.sessionRow ? 1 : 0,
        };
      }
      if (sql.includes('live_lots')) {
        return { rows: [options.lotAggregates ?? DEFAULT_LOT_AGGREGATES], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return db;
}

function setup(db: ReturnType<typeof createMockDb>) {
  const { app, handlers } = createMockApp();
  registerStreamingRoutes({
    app,
    db: db as unknown as Parameters<typeof registerStreamingRoutes>[0]['db'],
    createApiError: ((code: string, message: string) =>
      Object.assign(new Error(message), { code })) as Parameters<
      typeof registerStreamingRoutes
    >[0]['createApiError'],
    // Mirrors the production resolver's fail-closed shape: an unauthenticated
    // caller is refused (the global hook enforces it in production; this pins
    // the route-level guard too).
    resolveAuthenticatedUserId: ((request: CapturedRequest) => {
      if (!request.authUser?.userId) {
        throw Object.assign(new Error('Unauthorized'), { code: 'UNAUTHORIZED' });
      }
      return request.authUser.userId;
    }) as Parameters<typeof registerStreamingRoutes>[0]['resolveAuthenticatedUserId'],
  });
  return handlers;
}

async function invoke(
  handlers: Map<string, RouteHandler>,
  method: string,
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

/** The full lifecycle up to a live session: create → start. Returns the
 *  session id (the mock provider's generated room name). */
async function createAndStart(
  handlers: Map<string, RouteHandler>,
  hostId: string,
) {
  const created = await invoke(handlers, 'POST', '/streaming/sessions', {
    body: { title: 'Friday show', recordingEnabled: false, maxViewers: 0 },
    authUser: { userId: hostId, role: 'seller' },
  });
  const createdBody = created.result as { ok: boolean; session: { roomId: string } };
  assert.equal(createdBody.ok, true);
  const roomId = createdBody.session.roomId;

  const started = await invoke(
    handlers,
    'POST',
    '/streaming/sessions/:roomId/start',
    {
      params: { roomId },
      authUser: { userId: hostId, role: 'seller' },
    },
  );
  const startedBody = started.result as { ok: boolean; session: { status: string } };
  assert.equal(startedBody.ok, true);
  assert.equal(startedBody.session.status, 'live');
  return roomId;
}

const summaryInsertsFor = (db: ReturnType<typeof createMockDb>) =>
  db.queryCalls.filter((call) => call.sql.includes('INSERT INTO live_session_summaries'));

// ── Persist on end ───────────────────────────────────────────────────────────

describe('POST /end persists the session performance record', () => {
  it('writes one summary row from the end aggregate — fail-closed NULL peak when presence was never tracked', async () => {
    const db = createMockDb();
    const handlers = setup(db);
    const roomId = await createAndStart(handlers, 'host-1');

    const ended = await invoke(handlers, 'POST', '/streaming/sessions/:roomId/end', {
      params: { roomId },
      authUser: { userId: 'host-1', role: 'seller' },
    });
    assert.equal((ended.result as { ok: boolean }).ok, true);

    const inserts = summaryInsertsFor(db);
    assert.equal(inserts.length, 1, 'exactly one summary row per end');
    const params = inserts[0].args;
    // [session_id, host_user_id, ended_at, viewer_count_at_end, peak_viewers,
    //  lots_shown, lots_sold, gmv_minor, clips_requested, clips_ended, clips_failed]
    assert.equal(params[0], roomId);
    assert.equal(params[1], 'host-1');
    assert.equal(params[3], 0, 'no viewers present at end');
    assert.equal(
      params[4],
      null,
      'no viewer token was ever issued for this session — peak stays NULL (fail-closed), never a coerced 0',
    );
    assert.equal(params[5], 3, 'lots_shown from the aggregate read');
    assert.equal(params[6], 2, 'lots_sold from the aggregate read');
    assert.equal(params[7], 42000, 'gmv_minor from the aggregate read');
    assert.equal(params[8], 2);
    assert.equal(params[9], 1);
    assert.equal(params[10], 0);

    // First record wins — a retried end (unknown-outcome retry) can never
    // rewrite the show's record or regress a recorded peak to NULL.
    assert.ok(
      inserts[0].sql.includes('ON CONFLICT (session_id) DO NOTHING'),
      'the summary insert must be idempotent (ON CONFLICT DO NOTHING)',
    );
  });

  it('persists the tracked peak when viewer tokens were issued before end', async () => {
    const db = createMockDb();
    const handlers = setup(db);
    const roomId = await createAndStart(handlers, 'host-2');

    for (const viewer of ['viewer-a', 'viewer-b']) {
      const token = await invoke(
        handlers,
        'POST',
        '/streaming/sessions/:roomId/token',
        {
          params: { roomId },
          body: { role: 'viewer' },
          authUser: { userId: viewer, role: 'viewer' },
        },
      );
      assert.equal((token.result as { ok: boolean }).ok, true);
    }

    const ended = await invoke(handlers, 'POST', '/streaming/sessions/:roomId/end', {
      params: { roomId },
      authUser: { userId: 'host-2', role: 'seller' },
    });
    assert.equal((ended.result as { ok: boolean }).ok, true);

    const inserts = summaryInsertsFor(db);
    assert.equal(inserts.length, 1);
    const params = inserts[0].args;
    assert.equal(params[3], 2, 'two viewers present at end');
    assert.equal(params[4], 2, 'the tracked peak is the evidence, not a zero');
  });

  it('the end event and the persisted record agree — one aggregate read feeds both', async () => {
    (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime = [];
    const db = createMockDb({
      lotAggregates: {
        lots_shown: '4',
        lots_sold: '3',
        total_sales_minor: '15050',
        clips_requested: '1',
        clips_ended: '0',
        clips_failed: '1',
      },
    });
    const handlers = setup(db);
    const roomId = await createAndStart(handlers, 'host-3');

    await invoke(handlers, 'POST', '/streaming/sessions/:roomId/end', {
      params: { roomId },
      authUser: { userId: 'host-3', role: 'seller' },
    });

    const event = capturedEvents().find(
      (e) => e.type === 'live.session.ended' && e.topic === `live.session:${roomId}`,
    );
    assert.ok(event, 'the end event must still fire');
    const params = summaryInsertsFor(db)[0].args;
    assert.equal(event.payload.lotsSold, Number(params[6]), 'event lotsSold == record lots_sold');
    assert.equal(
      Math.round(Number(event.payload.totalSales) * 100),
      Number(params[7]),
      'event totalSales (major) == record gmv_minor',
    );
  });

  it('a failed summary write never fails the end — the response and event still land', async () => {
    (globalThis as { __capturedRealtime?: CapturedEvent[] }).__capturedRealtime = [];
    const db = createMockDb({ failSummaryInsert: true });
    const handlers = setup(db);
    const roomId = await createAndStart(handlers, 'host-4');

    const ended = await invoke(handlers, 'POST', '/streaming/sessions/:roomId/end', {
      params: { roomId },
      authUser: { userId: 'host-4', role: 'seller' },
    });
    assert.equal((ended.result as { ok: boolean }).ok, true, 'the end succeeds regardless');

    const event = capturedEvents().find(
      (e) => e.type === 'live.session.ended' && e.topic === `live.session:${roomId}`,
    );
    assert.ok(event, 'the end event still fires when the summary write failed');
  });
});

// ── Read endpoint ────────────────────────────────────────────────────────────

const SUMMARY_ROW = (overrides: Record<string, unknown> = {}) => ({
  session_id: 'sess-sum-1',
  title: 'Friday show',
  ended_at: '2026-12-19T20:00:00.000Z',
  viewer_count_at_end: '7',
  peak_viewers: '12',
  lots_shown: '5',
  lots_sold: '3',
  gmv_minor: '42000',
  clips_requested: '3',
  clips_ended: '2',
  clips_failed: '1',
  ...overrides,
});

describe('GET /streaming/summaries is host-scoped', () => {
  it('the list reads the caller\'s own rows only — WHERE host_user_id = the caller', async () => {
    const db = createMockDb({
      summaryRows: [
        { ...SUMMARY_ROW(), host_user_id: 'host-9', session_id: 'sess-a' },
        { ...SUMMARY_ROW(), host_user_id: 'other-host', session_id: 'sess-b' },
      ],
    });
    const handlers = setup(db);

    const { result } = await invoke(handlers, 'GET', '/streaming/summaries', {
      authUser: { userId: 'host-9', role: 'seller' },
    });
    const body = result as { ok: boolean; summaries: { sessionId: string }[] };
    assert.equal(body.ok, true);
    assert.deepEqual(
      body.summaries.map((s) => s.sessionId),
      ['sess-a'],
      'another host\'s record is never in the list',
    );

    const readCall = db.queryCalls.find((c) => c.sql.includes('FROM live_session_summaries'));
    assert.ok(readCall);
    assert.ok(readCall.sql.includes('sm.host_user_id = $1'));
    assert.equal(readCall.args[0], 'host-9');
  });

  it('maps the row fail-closed — peak_viewers NULL passes through as null, never 0', async () => {
    const db = createMockDb({
      summaryRows: [
        {
          ...SUMMARY_ROW(),
          host_user_id: 'host-8',
          peak_viewers: null,
        },
      ],
    });
    const handlers = setup(db);

    const { result } = await invoke(handlers, 'GET', '/streaming/summaries', {
      authUser: { userId: 'host-8', role: 'seller' },
    });
    const body = result as { ok: boolean; summaries: Record<string, unknown>[] };
    assert.equal(body.summaries[0].peakViewers, null);
    assert.equal(body.summaries[0].viewerCountAtEnd, 7);
    assert.equal(body.summaries[0].gmvMinor, 42000);
  });

  it('the single-session read 404s an unknown session', async () => {
    const db = createMockDb();
    const handlers = setup(db);

    await assert.rejects(
      () =>
        invoke(handlers, 'GET', '/streaming/summaries', {
          query: { sessionId: 'no-such-session' },
          authUser: { userId: 'host-7', role: 'seller' },
        }),
      (error: { code?: string }) => error.code === 'STREAM_NOT_FOUND',
    );
  });

  it('the single-session read 403s another host\'s session', async () => {
    const seedDb = createMockDb();
    const seedHandlers = setup(seedDb);
    await createAndStart(seedHandlers, 'host-6');
    const ownedId = seedDb.state.sessionRow!.id as string;

    const { reply, result } = await invoke(
      seedHandlers,
      'GET',
      '/streaming/summaries',
      {
        query: { sessionId: ownedId },
        authUser: { userId: 'intruder', role: 'seller' },
      },
    );
    assert.equal(reply._sentCode, 403);
    assert.equal((result as { code?: string }).code, 'FORBIDDEN');
  });

  it('the host reads their own session record back', async () => {
    // Stage a session owned by host-5 first to learn its generated id.
    const seedDb = createMockDb();
    const seedHandlers = setup(seedDb);
    await createAndStart(seedHandlers, 'host-5');
    const ownedId = seedDb.state.sessionRow!.id as string;

    const db = createMockDb({
      summaryRows: [
        { ...SUMMARY_ROW(), host_user_id: 'host-5', session_id: ownedId },
      ],
    });
    // Carry the created session row over so fetchSessionRow finds it.
    db.state.sessionRow = seedDb.state.sessionRow;
    const handlers = setup(db);

    const { result } = await invoke(handlers, 'GET', '/streaming/summaries', {
      query: { sessionId: ownedId },
      authUser: { userId: 'host-5', role: 'seller' },
    });
    const body = result as { ok: boolean; summaries: { sessionId: string }[] };
    assert.equal(body.ok, true);
    assert.equal(body.summaries.length, 1);
    assert.equal(body.summaries[0].sessionId, ownedId);
  });

  it('admin keeps the operator view on another host\'s session', async () => {
    const seedDb = createMockDb();
    const seedHandlers = setup(seedDb);
    await createAndStart(seedHandlers, 'host-4');
    const ownedId = seedDb.state.sessionRow!.id as string;

    const db = createMockDb({
      summaryRows: [
        { ...SUMMARY_ROW(), host_user_id: 'host-4', session_id: ownedId },
      ],
    });
    db.state.sessionRow = seedDb.state.sessionRow;
    const handlers = setup(db);

    const { result } = await invoke(handlers, 'GET', '/streaming/summaries', {
      query: { sessionId: ownedId },
      authUser: { userId: 'admin-1', role: 'admin' },
    });
    const body = result as { ok: boolean; summaries: { sessionId: string }[] };
    assert.equal(body.ok, true);
    assert.equal(body.summaries.length, 1);
  });

  it('an unauthenticated caller is refused', async () => {
    const db = createMockDb();
    const handlers = setup(db);

    await assert.rejects(
      () => invoke(handlers, 'GET', '/streaming/summaries', {}),
      (error: { code?: string }) => error.code === 'UNAUTHORIZED',
    );
  });
});