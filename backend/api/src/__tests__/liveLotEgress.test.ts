/**
 * Per-lot clip egress seam (W29-F).
 *
 * Covers the three honesty guarantees the brief requires:
 *   1. Unconfigured install → disabled verdict: the registered provider is
 *      a no-op, lotEgressConfigured() is false, and the lifecycle glue
 *      never touches the DB or fabricates anything.
 *   2. Mocked provider → start/stop fire at the real lot lifecycle
 *      boundaries: lot open starts a room-composite egress on the session
 *      room and persists the egressId on the lot row; lot close (the
 *      shared close path used by host close AND the sweep) and lot cancel
 *      stop the persisted egress.
 *   3. Only webhook-persisted clip URLs are ever surfaced — exercised end
 *      to end in routes/orderSaleReceipt.test.ts.
 *
 * Runs under node:test with a stateful in-memory pg.Pool stand-in (same
 * pattern as routes/orderSaleReceipt.test.ts).
 */

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

// Must precede the lotEgress import — it seeds LIVEKIT_API_KEY/SECRET before
// ../config.js evaluates, so the verified /webhooks/livekit path is usable.
import {
  LIVEKIT_TEST_API_KEY,
  LIVEKIT_TEST_API_SECRET,
} from "./livekitEgressTestEnv.js";

import {
  __setLotEgressProviderForTests,
  buildLotClipOutput,
  getLotEgressProvider,
  lotEgressConfigured,
  startLotClipEgress,
  stopLotClipEgress,
} from "../lib/streaming/lotEgress.js";
import type {
  LotEgressProvider,
  LotEgressStartInput,
  LotEgressStartResult,
  LotEgressStopResult,
} from "../lib/streaming/lotEgress.js";
import { closeLiveLot, registerLiveLotEngineRoutes } from "../routes/liveLotEngine.js";
import { registerStreamingRoutes } from "../routes/streaming.js";

const HOST = "usr_host_1";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function empty(): any {
  return { rows: [], rowCount: 0 };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rows(r: unknown[]): any {
  return { rows: r, rowCount: r.length };
}

interface FakeLot {
  id: string;
  session_id: string;
  listing_id: string;
  lot_number: number;
  position: number;
  status: string;
  currency: string;
  start_price_minor: string;
  reserve_price_minor: string | null;
  min_increment_minor: string;
  high_bid_id: string | null;
  high_bid_minor: string;
  high_bidder_id: string | null;
  winner_id: string | null;
  order_id: string | null;
  version: number;
  opens_at: string | null;
  closes_at: string | null;
  closed_at: string | null;
  extension_count: number;
  created_at: string;
  updated_at: string;
  clip_egress_id: string | null;
  clip_egress_status: string;
  clip_url: string | null;
}

interface FakeState {
  sessions: Map<string, { id: string; title: string; host_user_id: string; status: string }>;
  lots: Map<string, FakeLot>;
  listingStatus: string;
}

function seedLot(overrides: Partial<FakeLot> = {}): FakeLot {
  return {
    id: "lot_1",
    session_id: "stream_1",
    listing_id: "lst_1",
    lot_number: 3,
    position: 0,
    status: "scheduled",
    currency: "GBP",
    start_price_minor: "1000",
    reserve_price_minor: null,
    min_increment_minor: "100",
    high_bid_id: null,
    high_bid_minor: "0",
    high_bidder_id: null,
    winner_id: null,
    order_id: null,
    version: 1,
    opens_at: null,
    closes_at: null,
    closed_at: null,
    extension_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    clip_egress_id: null,
    clip_egress_status: "none",
    clip_url: null,
    ...overrides,
  };
}

function seedState(overrides: Partial<FakeState> = {}): FakeState {
  const sessions = new Map<string, { id: string; title: string; host_user_id: string; status: string }>();
  sessions.set("stream_1", { id: "stream_1", title: "Friday drops", host_user_id: HOST, status: "live" });
  const lots = new Map<string, FakeLot>();
  lots.set("lot_1", seedLot());
  return { sessions, lots, listingStatus: "active", ...overrides };
}

/** Stateful fake covering the exact SQL shapes liveLotEngine + the egress
 *  glue issue. SELECT/UPDATE mirror the row transitions a real lot row
 *  takes so mapLotRow never sees a fabricated shape. */
function fakeDb(state: FakeState) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });
    const head = text.trim().toUpperCase();
    if (head === "BEGIN" || head === "COMMIT" || head === "ROLLBACK") return empty();

    // The open-lot route asks the database for its own instant before it builds
    // or validates a deadline (readDatabaseNow, lib/auctionClock.ts). The fake
    // answers that the way Postgres does.
    if (text.includes("SELECT NOW()::timestamptz AS now")) {
      return rows([{ now: new Date() }]) as QueryResult<T>;
    }

    if (text.includes("FROM live_shopping_sessions") && text.includes("WHERE id = $1")) {
      const session = state.sessions.get((params as string[])[0]);
      return (session ? rows([session]) : empty()) as QueryResult<T>;
    }

    if (text.includes("SELECT clip_egress_id FROM live_lots")) {
      const lot = state.lots.get((params as string[])[0]);
      return rows([{ clip_egress_id: lot?.clip_egress_id ?? null }]) as QueryResult<T>;
    }

    if (text.includes("FROM live_lots") && text.includes("FOR UPDATE")) {
      const lot = state.lots.get((params as string[])[0]);
      // closeLiveLot's SELECT also projects due_now; the open/cancel
      // routes don't — returning it unconditionally is harmless.
      return (lot ? rows([{ ...lot, due_now: true }]) : empty()) as QueryResult<T>;
    }

    if (text.includes("FROM live_lots") && text.includes("ORDER BY position")) {
      // The lot-list read (GET /streaming/sessions/:id/lots) — the replay
      // surface's "lots from this stream" section. SELECT * mirrors the
      // real row, clip columns included, so mapLotRow never sees a
      // fabricated shape.
      const sessionId = (params as string[])[0];
      const lots = [...state.lots.values()].filter((lot) => lot.session_id === sessionId);
      return rows(lots.map((lot) => ({ ...lot }))) as QueryResult<T>;
    }

    if (text.includes("FROM listings")) {
      return rows([{ status: state.listingStatus }]) as QueryResult<T>;
    }

    if (text.includes("UPDATE live_lots") && text.includes("WHERE clip_egress_id = $1")) {
      // Verified egress_ended webhook attribution — egressId → lot, the
      // only clip_url writer in the system.
      const [egressId, status, url] = params as [string, string, string | null];
      for (const lot of state.lots.values()) {
        if (lot.clip_egress_id === egressId) {
          lot.clip_egress_status = status;
          lot.clip_url = url;
        }
      }
      return rows([]) as QueryResult<T>;
    }

    if (text.includes("UPDATE live_lots") && text.includes("clip_egress_id")) {
      // startLotClipEgress persistence — the egressId the webhook will use
      // to attribute the finished clip to this lot.
      const [lotId, egressId] = params as string[];
      const lot = state.lots.get(lotId);
      if (lot) {
        lot.clip_egress_id = egressId;
        lot.clip_egress_status = "recording";
        lot.clip_url = null;
      }
      return rows([]) as QueryResult<T>;
    }

    if (text.includes("UPDATE live_lots") && text.includes("RETURNING")) {
      const lotId = (params as string[])[0];
      const lot = state.lots.get(lotId);
      if (!lot) return empty();
      if (text.includes("status = 'open'")) {
        lot.status = "open";
        lot.opens_at = new Date().toISOString();
        lot.closes_at = (params as unknown[])[1] as string | null;
        lot.high_bid_id = null;
        lot.high_bid_minor = "0";
        lot.high_bidder_id = null;
        lot.winner_id = null;
        lot.order_id = null;
        lot.closed_at = null;
        lot.extension_count = 0;
        lot.version += 1;
      } else if (text.includes("status = 'cancelled'")) {
        lot.status = "cancelled";
        lot.version += 1;
      } else {
        // closeLiveLot: status = $2 (sold | passed)
        const newStatus = (params as string[])[1];
        lot.status = newStatus;
        lot.closed_at = new Date().toISOString();
        lot.winner_id = newStatus === "sold" ? lot.high_bidder_id : null;
        lot.version += 1;
      }
      lot.updated_at = new Date().toISOString();
      return rows([{ ...lot }]) as QueryResult<T>;
    }

    if (text.includes("INSERT INTO live_lot_events")) return empty();
    if (text.includes("FROM live_lot_snapshots")) return empty();

    return empty();
  };

  return {
    calls,
    query,
    connect: async () => ({ query, release: () => {} }),
  };
}

class FakeEgressProvider implements LotEgressProvider {
  readonly name = "fake";
  readonly enabled = true;
  readonly started: LotEgressStartInput[] = [];
  readonly stopped: string[] = [];

  async startLotEgress(input: LotEgressStartInput): Promise<LotEgressStartResult> {
    this.started.push(input);
    return { started: true, egressId: `eg_${input.lotId}` };
  }

  async stopLotEgress(egressId: string): Promise<LotEgressStopResult> {
    this.stopped.push(egressId);
    return { stopped: true };
  }
}

async function buildApp(state: FakeState, provider: LotEgressProvider) {
  __setLotEgressProviderForTests(provider);
  const db = fakeDb(state);
  const app = Fastify();
  app.addHook("preHandler", async (request) => {
    request.authUser = { userId: HOST, role: "seller", sessionId: "s1" } as never;
  });
  registerLiveLotEngineRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: () => HOST,
    createApiError: (code, message, details) =>
      Object.assign(new Error(message), { code, details, statusCode: 400 }),
    calculateCommercePlatformChargeGbp: () => 0,
  });
  await app.ready();
  return { app, db };
}

test.afterEach(() => {
  __setLotEgressProviderForTests(null);
});

// ── 1. Unconfigured → disabled verdict ─────────────────────────────────

test("lot-egress: unconfigured install resolves the disabled no-op provider", async () => {
  __setLotEgressProviderForTests(null);
  // Test env carries no LIVEKIT_EGRESS_* config — the honest default.
  assert.equal(lotEgressConfigured(), false);
  const provider = getLotEgressProvider();
  assert.equal(provider.name, "disabled");
  assert.equal(provider.enabled, false);
  assert.deepEqual(
    await provider.startLotEgress({ lotId: "lot_1", roomName: "stream_1", lotNumber: 3 }),
    { started: false, reason: "disabled" },
  );
  assert.deepEqual(await provider.stopLotEgress("eg_x"), { stopped: false, reason: "disabled" });
});

test("lot-egress: disabled provider leaves the DB untouched at both boundaries", async () => {
  __setLotEgressProviderForTests(null);
  const calls: string[] = [];
  const db = {
    query: async (text: string) => {
      calls.push(text);
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;

  await startLotClipEgress(db, { lotId: "lot_1", roomName: "stream_1", lotNumber: 3 });
  await stopLotClipEgress(db, { lotId: "lot_1" });
  assert.equal(calls.length, 0, "no DB work happens when egress is unconfigured");
});

// ── 2. Mocked provider → start/stop at lot boundaries ──────────────────

test("lot-egress: lot open boundary starts a per-lot egress and persists the egressId", async () => {
  const state = seedState();
  const provider = new FakeEgressProvider();
  const { app, db } = await buildApp(state, provider);

  const res = await app.inject({
    method: "POST",
    url: "/streaming/sessions/stream_1/lots/lot_1/open",
    payload: { durationSeconds: 60 },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, true);
  assert.equal(res.json().lot.status, "open");

  // The egress started on the session's room (roomName == session id)
  // scoped to this lot.
  assert.equal(provider.started.length, 1);
  assert.deepEqual(provider.started[0], {
    lotId: "lot_1",
    roomName: "stream_1",
    lotNumber: 3,
  });

  // The egressId persisted onto the lot row — the webhook's attribution key.
  const persist = db.calls.find((c) => c.text.includes("clip_egress_id = $2"));
  assert.ok(persist, "egressId was persisted onto live_lots");
  assert.deepEqual(persist.params, ["lot_1", "eg_lot_1"]);
  assert.equal(state.lots.get("lot_1")?.clip_egress_status, "recording");
});

test("lot-egress: the lot-list read states the clip egress facts — status always, URL only when the webhook confirmed one", async () => {
  // The replay surface's "lots from this stream" section reads this list.
  // The DTO carries the egress status on every lot and the clip URL only
  // when the verified egress_ended webhook persisted one — never a URL
  // assumed at stop time. The egressId stays the webhook's internal join
  // key and never rides the wire.
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({
      status: "sold",
      high_bid_minor: "4200",
      clip_egress_id: "eg_lot_1",
      clip_egress_status: "ended",
      clip_url: "https://cdn.example.com/clips/stream_1/lot_1.mp4",
    }),
  );
  state.lots.set(
    "lot_2",
    seedLot({
      id: "lot_2",
      lot_number: 4,
      status: "open",
      clip_egress_id: "eg_lot_2",
      clip_egress_status: "recording",
      clip_url: null,
    }),
  );
  const { app } = await buildApp(state, new FakeEgressProvider());

  const res = await app.inject({
    method: "GET",
    url: "/streaming/sessions/stream_1/lots",
  });
  assert.equal(res.statusCode, 200);
  const body = res.json() as { ok: boolean; lots: Array<Record<string, unknown>> };
  assert.equal(body.ok, true);
  const lot1 = body.lots.find((l) => l.id === "lot_1");
  const lot2 = body.lots.find((l) => l.id === "lot_2");
  assert.ok(lot1 && lot2, "both seeded lots appear in the list");

  // Confirmed egress: the terminal status and the webhook-persisted URL.
  assert.equal(lot1.clipEgressStatus, "ended");
  assert.equal(lot1.clipUrl, "https://cdn.example.com/clips/stream_1/lot_1.mp4");
  // In-flight egress: the honest pending — and no URL, never assumed.
  assert.equal(lot2.clipEgressStatus, "recording");
  assert.equal(lot2.clipUrl, null);
  // The internal join key never rides the DTO.
  assert.equal("clipEgressId" in lot1, false);
  assert.equal("clipEgressId" in lot2, false);
});

test("lot-egress: lot close boundary stops the egress persisted on the lot", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({
      status: "open",
      opens_at: new Date(Date.now() - 60_000).toISOString(),
      closes_at: new Date(Date.now() - 1_000).toISOString(),
      high_bid_id: "bid_1",
      high_bid_minor: "4200",
      high_bidder_id: "usr_buyer_1",
      clip_egress_id: "eg_lot_1",
      clip_egress_status: "recording",
    }),
  );
  const provider = new FakeEgressProvider();
  __setLotEgressProviderForTests(provider);
  const db = fakeDb(state);

  const result = await closeLiveLot(db as unknown as Pool, {
    sessionId: "stream_1",
    lotId: "lot_1",
    actorId: HOST,
    reason: "host",
  });

  assert.equal(result.closed, true);
  assert.equal(result.closed && result.outcome, "sold");
  assert.deepEqual(provider.stopped, ["eg_lot_1"]);
});

test("lot-egress: lot cancel boundary stops an in-flight egress", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({
      status: "open",
      opens_at: new Date(Date.now() - 60_000).toISOString(),
      clip_egress_id: "eg_lot_1",
      clip_egress_status: "recording",
    }),
  );
  const provider = new FakeEgressProvider();
  const { app } = await buildApp(state, provider);

  const res = await app.inject({
    method: "POST",
    url: "/streaming/sessions/stream_1/lots/lot_1/cancel",
  });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().lot.status, "cancelled");
  assert.deepEqual(provider.stopped, ["eg_lot_1"]);
});

test("lot-egress: close of a lot with no egress in flight issues no stop call", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({
      status: "open",
      opens_at: new Date(Date.now() - 60_000).toISOString(),
      closes_at: new Date(Date.now() - 1_000).toISOString(),
      clip_egress_id: null,
      clip_egress_status: "none",
    }),
  );
  const provider = new FakeEgressProvider();
  __setLotEgressProviderForTests(provider);
  const db = fakeDb(state);

  const result = await closeLiveLot(db as unknown as Pool, {
    sessionId: "stream_1",
    lotId: "lot_1",
    actorId: HOST,
    reason: "host",
  });
  assert.equal(result.closed, true);
  assert.equal(result.closed && result.outcome, "passed");
  assert.equal(provider.stopped.length, 0, "nothing to stop — no egressId persisted");
});

// ── 3. Cloud output (W30-C) — the clip only becomes fetchable when the
//    egress writes to object storage ───────────────────────────────────

test("lot-egress: S3-configured output carries an S3Upload so the clip lands in object storage", async () => {
  const sdk = await import("livekit-server-sdk");
  const output = buildLotClipOutput(sdk, {
    filepath: "live-lot-clips/stream_1/lot_1.mp4",
    s3: {
      bucket: "thryftverse-live-clips",
      region: "us-east-1",
      accessKey: "ak_test",
      secret: "sk_test",
      endpoint: "https://acct.r2.cloudflarestorage.com",
      forcePathStyle: true,
    },
  });
  assert.equal(output.fileType, sdk.EncodedFileType.MP4);
  assert.equal(output.filepath, "live-lot-clips/stream_1/lot_1.mp4");
  assert.equal(output.output.case, "s3");
  if (output.output.case === "s3") {
    const up = output.output.value;
    assert.equal(up.bucket, "thryftverse-live-clips");
    assert.equal(up.region, "us-east-1");
    assert.equal(up.accessKey, "ak_test");
    assert.equal(up.secret, "sk_test");
    assert.equal(up.endpoint, "https://acct.r2.cloudflarestorage.com");
    assert.equal(up.forcePathStyle, true);
  }
});

test("lot-egress: no S3 config produces a plain local file output (unchanged W29-F shape)", async () => {
  const sdk = await import("livekit-server-sdk");
  const output = buildLotClipOutput(sdk, {
    filepath: "live-lot-clips/stream_1/lot_1.mp4",
    s3: null,
  });
  assert.equal(output.fileType, sdk.EncodedFileType.MP4);
  assert.equal(output.filepath, "live-lot-clips/stream_1/lot_1.mp4");
  assert.equal(
    output.output.case,
    undefined,
    "unconfigured output stays a local file — no upload block, no fetchable URL",
  );
});

// ── 4. Verified egress_ended webhook → live_lots.clip_url ─────────────
//
// The only writer of clip_url anywhere in the system. A signed
// egress_ended carrying a fetchable fileResults[].location persists it;
// an errored egress or a non-fetchable result marks the lot 'failed'
// honestly. Bad signatures never reach the DB.

async function buildWebhookApp(state: FakeState) {
  const db = fakeDb(state);
  const app = Fastify();
  registerStreamingRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: () => HOST,
    createApiError: (code, message, details) =>
      Object.assign(new Error(message), { code, details, statusCode: 400 }),
  });
  await app.ready();
  return { app, db };
}

/** Sign a webhook body exactly the way the verified path expects: an
 *  HS256 JWT (iss = api key) carrying sha256 = base64(sha256(body)) — the
 *  claim WebhookReceiver.receive re-derives and compares. */
async function signedWebhook(body: string): Promise<string> {
  const { AccessToken } = await import("livekit-server-sdk");
  const token = new AccessToken(LIVEKIT_TEST_API_KEY, LIVEKIT_TEST_API_SECRET);
  token.sha256 = createHash("sha256").update(body).digest("base64");
  return token.toJwt();
}

async function postWebhook(
  app: Awaited<ReturnType<typeof buildWebhookApp>>["app"],
  body: string,
  authorization?: string,
) {
  return app.inject({
    method: "POST",
    url: "/webhooks/livekit",
    headers: {
      "content-type": "application/json",
      ...(authorization ? { authorization } : {}),
    },
    payload: body,
  });
}

test("lot-egress: verified egress_ended persists the fetchable clip URL onto the matching lot", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({ clip_egress_id: "eg_lot_1", clip_egress_status: "recording" }),
  );
  const { app, db } = await buildWebhookApp(state);

  const body = JSON.stringify({
    event: "egress_ended",
    egressInfo: {
      egressId: "eg_lot_1",
      roomName: "stream_1",
      fileResults: [
        {
          filename: "live-lot-clips/stream_1/lot_1.mp4",
          location: "https://clips.example.com/stream_1/lot_1.mp4",
        },
      ],
    },
  });
  const res = await postWebhook(app, body, await signedWebhook(body));
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().ok, true);

  const update = db.calls.find((c) => c.text.includes("WHERE clip_egress_id = $1"));
  assert.ok(update, "webhook wrote the lot attribution");
  assert.deepEqual(update.params, [
    "eg_lot_1",
    "ended",
    "https://clips.example.com/stream_1/lot_1.mp4",
  ]);
  assert.equal(state.lots.get("lot_1")?.clip_url, "https://clips.example.com/stream_1/lot_1.mp4");
  assert.equal(state.lots.get("lot_1")?.clip_egress_status, "ended");
});

test("lot-egress: egress_ended with an error marks the lot failed and never writes clip_url", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({ clip_egress_id: "eg_lot_1", clip_egress_status: "recording" }),
  );
  const { app, db } = await buildWebhookApp(state);

  const body = JSON.stringify({
    event: "egress_ended",
    egressInfo: {
      egressId: "eg_lot_1",
      roomName: "stream_1",
      error: "upload failed: 403 forbidden",
      fileResults: [],
    },
  });
  const res = await postWebhook(app, body, await signedWebhook(body));
  assert.equal(res.statusCode, 200);

  const update = db.calls.find((c) => c.text.includes("WHERE clip_egress_id = $1"));
  assert.deepEqual(update?.params, ["eg_lot_1", "failed", null]);
  assert.equal(state.lots.get("lot_1")?.clip_egress_status, "failed");
  assert.equal(state.lots.get("lot_1")?.clip_url, null);
});

test("lot-egress: a non-fetchable file location is refused — lot fails honestly, no clip_url", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({ clip_egress_id: "eg_lot_1", clip_egress_status: "recording" }),
  );
  const { app, db } = await buildWebhookApp(state);

  // Egress-local path — can never be served to the web. The webhook must
  // not persist it; 'failed' is the honest terminal.
  const body = JSON.stringify({
    event: "egress_ended",
    egressInfo: {
      egressId: "eg_lot_1",
      roomName: "stream_1",
      fileResults: [
        { filename: "live-lot-clips/stream_1/lot_1.mp4", location: "/tmp/egress/lot_1.mp4" },
      ],
    },
  });
  const res = await postWebhook(app, body, await signedWebhook(body));
  assert.equal(res.statusCode, 200);

  const update = db.calls.find((c) => c.text.includes("WHERE clip_egress_id = $1"));
  assert.deepEqual(update?.params, ["eg_lot_1", "failed", null]);
  assert.equal(state.lots.get("lot_1")?.clip_url, null);
});

test("lot-egress: a forged egress_ended is rejected before any DB write", async () => {
  const state = seedState();
  state.lots.set(
    "lot_1",
    seedLot({ clip_egress_id: "eg_lot_1", clip_egress_status: "recording" }),
  );
  const { app, db } = await buildWebhookApp(state);

  const body = JSON.stringify({
    event: "egress_ended",
    egressInfo: {
      egressId: "eg_lot_1",
      roomName: "stream_1",
      fileResults: [{ location: "https://clips.example.com/stream_1/lot_1.mp4" }],
    },
  });
  const res = await postWebhook(app, body, "Bearer forged-token");
  assert.equal(res.statusCode, 401);
  assert.equal(
    db.calls.filter((c) => c.text.includes("WHERE clip_egress_id = $1")).length,
    0,
    "forged webhooks never reach the lot row",
  );
  assert.equal(state.lots.get("lot_1")?.clip_egress_status, "recording");
});
