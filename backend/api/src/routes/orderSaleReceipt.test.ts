/**
 * Order sale receipt — GET /orders/:orderId/sale-receipt.
 *
 * Registered against a minimal Fastify app with a stateful in-memory
 * `pg.Pool` stand-in (same pattern as orderFulfilment.test.ts).
 *
 * Covered:
 *   - auth gate (401), order-not-found (404), non-party gate (403)
 *   - honest absence: a non-live order resolves `receipt: null`, never a
 *     fabricated receipt
 *   - buyer + seller + admin access to a live-sale receipt
 *   - timeline: live_lot_events + live_shopping_bids merged in time order
 *     with sanitized payload projection
 *   - clip verdicts: available (webhook-persisted per-lot clip preferred,
 *     else session recording + segment bounds), recording_disabled,
 *     pending (session still live / lot egress in flight), no_recording
 *     (ended without a fetchable URL), expired (retention window — URL
 *     withheld even though the session row still carries one)
 *   - the durable order_sale_receipts upsert runs and never serves a clip
 *     URL it fabricated — clip_url persists only for a real per-lot
 *     ('lot_clip') artifact
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerOrderSaleReceiptRoutes } from "./orderSaleReceipt.js";

const SELLER = "usr_seller_1";
const BUYER = "usr_buyer_1";
const OTHER = "usr_other_1";

const SESSION_STARTED = new Date(Date.now() - 3_600_000).toISOString();
const LOT_OPENED = new Date(Date.now() - 3_000_000).toISOString();
const BID_AT = new Date(Date.now() - 2_900_000).toISOString();
const LOT_CLOSED = new Date(Date.now() - 2_800_000).toISOString();

interface FakeOrder {
  id: string;
  buyer_id: string;
  seller_id: string;
  created_at: string;
}

interface FakeLotSession {
  lot_id: string;
  session_id: string;
  listing_id: string;
  lot_number: number;
  lot_status: string;
  currency: string;
  high_bid_minor: string;
  winner_id: string | null;
  lot_opens_at: string | null;
  lot_closed_at: string | null;
  session_title: string;
  session_status: string;
  host_user_id: string;
  recording_url: string | null;
  recording_enabled: boolean;
  session_started_at: string | null;
  session_ended_at: string | null;
  lot_clip_url: string | null;
  clip_egress_status: string | null;
}

interface FakeState {
  orders: Map<string, FakeOrder>;
  /** order_id → joined lot+session row (live_lots.order_id linkage). */
  lotsByOrderId: Map<string, FakeLotSession>;
  events: Array<{
    event_type: string;
    event_version: number;
    actor_id: string | null;
    payload: Record<string, unknown> | null;
    created_at: string;
  }>;
  bids: Array<{ id: string; bidder_id: string; amount: string; created_at: string }>;
  receipts: Map<string, Record<string, unknown>>;
  receiptsTableReady: boolean;
  /** Whether migration 353's clip columns exist on live_lots. */
  clipColumnsReady: boolean;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function empty(): any {
  return { rows: [], rowCount: 0 };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rows(r: unknown[]): any {
  return { rows: r, rowCount: r.length };
}

function fakeDb(state: FakeState) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });

    if (text.includes("to_regclass('public.order_sale_receipts')")) {
      return rows([{ ready: state.receiptsTableReady }]) as QueryResult<T>;
    }

    if (text.includes("information_schema.columns")) {
      return rows([{ ready: state.clipColumnsReady }]) as QueryResult<T>;
    }

    if (text.includes("FROM orders") && text.includes("WHERE id = $1")) {
      const order = state.orders.get((params as string[])[0]);
      return (order ? rows([order]) : empty()) as QueryResult<T>;
    }

    if (text.includes("FROM live_lots l") && text.includes("l.order_id = $1")) {
      const lot = state.lotsByOrderId.get((params as string[])[0]);
      return (lot ? rows([lot]) : empty()) as QueryResult<T>;
    }

    if (text.includes("FROM live_lot_events")) {
      return rows(state.events) as QueryResult<T>;
    }

    if (text.includes("FROM live_shopping_bids")) {
      return rows(state.bids) as QueryResult<T>;
    }

    if (text.includes("INSERT INTO order_sale_receipts")) {
      const [id, orderId] = params as string[];
      const existing = state.receipts.get(orderId);
      const issuedAt = (existing?.issued_at as string) ?? new Date().toISOString();
      state.receipts.set(orderId, {
        id,
        order_id: orderId,
        lot_id: params?.[2],
        session_id: params?.[3],
        clip_url: params?.[9],
        clip_start_seconds: params?.[10],
        clip_end_seconds: params?.[11],
        clip_status: params?.[12],
        receipt_expires_at: params?.[13],
        issued_at: issuedAt,
      });
      return rows([{ issued_at: issuedAt }]) as QueryResult<T>;
    }

    return empty();
  };

  return {
    calls,
    query,
    connect: async () => ({ query, release: () => {} }),
  };
}

function seedOrder(overrides: Partial<FakeOrder> = {}): FakeOrder {
  return {
    id: "ord_1",
    buyer_id: BUYER,
    seller_id: SELLER,
    created_at: LOT_CLOSED,
    ...overrides,
  };
}

function seedLot(overrides: Partial<FakeLotSession> = {}): FakeLotSession {
  return {
    lot_id: "lot_1",
    session_id: "stream_1",
    listing_id: "lst_1",
    lot_number: 3,
    lot_status: "sold",
    currency: "GBP",
    high_bid_minor: "4200",
    winner_id: BUYER,
    lot_opens_at: LOT_OPENED,
    lot_closed_at: LOT_CLOSED,
    session_title: "Friday drops",
    session_status: "ended",
    host_user_id: SELLER,
    recording_url: "https://recordings.example.com/stream_1.mp4",
    recording_enabled: true,
    session_started_at: SESSION_STARTED,
    session_ended_at: new Date(Date.now() - 600_000).toISOString(),
    lot_clip_url: null,
    clip_egress_status: null,
    ...overrides,
  };
}

function seedEvents() {
  return [
    {
      event_type: "lot.opened",
      event_version: 2,
      actor_id: SELLER,
      payload: { lotId: "lot_1", status: "open", version: 2, closesAt: LOT_CLOSED },
      created_at: LOT_OPENED,
    },
    {
      event_type: "lot.closed",
      event_version: 5,
      actor_id: SELLER,
      payload: {
        lotId: "lot_1",
        status: "sold",
        highBidMinor: 4200,
        reservePriceMinor: 3000,
        winnerId: BUYER,
        closeReason: "host",
      },
      created_at: LOT_CLOSED,
    },
    {
      event_type: "lot.sold",
      event_version: 5,
      actor_id: SELLER,
      payload: { lotId: "lot_1", winnerId: BUYER, highBidMinor: 4200 },
      created_at: LOT_CLOSED,
    },
    {
      event_type: "lot.order_created",
      event_version: 5,
      actor_id: null,
      payload: { lotId: "lot_1", orderId: "ord_1", winnerId: BUYER },
      created_at: new Date(Date.parse(LOT_CLOSED) + 500).toISOString(),
    },
  ];
}

function seedState(overrides: Partial<FakeState> = {}): FakeState {
  const orders = new Map<string, FakeOrder>();
  orders.set("ord_1", seedOrder());
  const lotsByOrderId = new Map<string, FakeLotSession>();
  lotsByOrderId.set("ord_1", seedLot());
  return {
    orders,
    lotsByOrderId,
    events: seedEvents(),
    bids: [
      { id: "bid_1", bidder_id: OTHER, amount: "30.00", created_at: BID_AT },
      { id: "bid_2", bidder_id: BUYER, amount: "42.00", created_at: new Date(Date.parse(BID_AT) + 1000).toISOString() },
    ],
    receipts: new Map(),
    receiptsTableReady: true,
    clipColumnsReady: true,
    ...overrides,
  };
}

async function buildApp(state: FakeState, authUser?: { userId: string; role: string } | null) {
  const db = fakeDb(state);
  const app = Fastify();
  const effectiveAuth = authUser === undefined ? { userId: BUYER, role: "user" } : authUser;
  app.addHook("preHandler", async (request) => {
    if (effectiveAuth) {
      request.authUser = { userId: effectiveAuth.userId, role: effectiveAuth.role, sessionId: "s1" } as never;
    }
  });
  registerOrderSaleReceiptRoutes({ app, db: db as unknown as Pool });
  await app.ready();
  return { app, db };
}

const getReceipt = (app: Awaited<ReturnType<typeof buildApp>>["app"], orderId = "ord_1") =>
  app.inject({ method: "GET", url: `/orders/${orderId}/sale-receipt` });

// ── Gates ────────────────────────────────────────────────────────────────

test("sale-receipt: requires authentication (401)", async () => {
  const { app } = await buildApp(seedState(), null);
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().ok, false);
});

test("sale-receipt: 404 when the order does not exist", async () => {
  const { app } = await buildApp(seedState());
  const res = await getReceipt(app, "ord_missing");
  assert.equal(res.statusCode, 404);
});

test("sale-receipt: 403 for a user who is neither buyer nor seller", async () => {
  const { app } = await buildApp(seedState(), { userId: OTHER, role: "user" });
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 403);
  // The clip URL must never reach a non-party — nothing leaks in the body.
  assert.ok(!JSON.stringify(res.json()).includes("recordings.example.com"));
});

test("sale-receipt: honest null for an order that was not a live sale", async () => {
  const state = seedState();
  state.lotsByOrderId.clear();
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, receipt: null });
});

// ── Happy path ───────────────────────────────────────────────────────────

test("sale-receipt: buyer receives lot linkage, timeline and an available clip", async () => {
  const { app } = await buildApp(seedState());
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 200);
  const { receipt } = res.json();
  assert.equal(receipt.orderId, "ord_1");
  assert.equal(receipt.lotId, "lot_1");
  assert.equal(receipt.sessionId, "stream_1");
  assert.equal(receipt.sessionTitle, "Friday drops");
  assert.equal(receipt.salePriceGbp, 42);
  assert.equal(receipt.expired, false);
  assert.ok(receipt.receiptExpiresAt);

  const clip = receipt.clip;
  assert.equal(clip.status, "available");
  assert.equal(clip.url, "https://recordings.example.com/stream_1.mp4");
  assert.equal(clip.source, "session_recording");
  // Bounds are the real lot-open/lot-close offsets inside the recording.
  assert.equal(
    clip.startSeconds,
    Math.round((Date.parse(LOT_OPENED) - Date.parse(SESSION_STARTED)) / 1000),
  );
  assert.equal(
    clip.endSeconds,
    Math.round((Date.parse(LOT_CLOSED) - Date.parse(SESSION_STARTED)) / 1000),
  );

  const types = receipt.timeline.map((e: { type: string }) => e.type);
  assert.deepEqual(types, [
    "lot.opened",
    "bid",
    "bid",
    "lot.closed",
    "lot.sold",
    "lot.order_created",
  ]);
  const winningBid = receipt.timeline[2];
  assert.equal(winningBid.actorId, BUYER);
  assert.equal(winningBid.amountGbp, 42);
  // Sanitized projection — internal fields (reserve) never surface.
  assert.ok(!JSON.stringify(receipt.timeline).includes("reservePriceMinor"));
});

test("sale-receipt: seller and admin can read the same receipt", async () => {
  const { app: sellerApp } = await buildApp(seedState(), { userId: SELLER, role: "seller" });
  assert.equal((await getReceipt(sellerApp)).statusCode, 200);
  const { app: adminApp } = await buildApp(seedState(), { userId: "usr_admin", role: "admin" });
  const res = await getReceipt(adminApp);
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().receipt.clip.status, "available");
});

// ── Clip verdicts ────────────────────────────────────────────────────────

test("sale-receipt: recording_disabled when the session never opted in", async () => {
  const state = seedState();
  state.lotsByOrderId.set("ord_1", seedLot({ recording_enabled: false, recording_url: null }));
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "recording_disabled");
  assert.equal(clip.url, null);
});

test("sale-receipt: pending while the session has not ended", async () => {
  const state = seedState();
  state.lotsByOrderId.set("ord_1", seedLot({ session_status: "live", recording_url: null }));
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "pending");
  assert.equal(clip.url, null);
});

test("sale-receipt: no_recording when the show ended without a fetchable URL", async () => {
  const state = seedState();
  // A bare egress filename is a local path the web can never fetch — the
  // webhook only ever persists http(s) URLs, but guard the read anyway.
  state.lotsByOrderId.set("ord_1", seedLot({ recording_url: "/tmp/egress/stream_1.mp4" }));
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "no_recording");
  assert.equal(clip.url, null);
});

test("sale-receipt: expired withholds the clip URL past the retention window", async () => {
  const state = seedState();
  const longAgo = new Date(Date.now() - 61 * 24 * 60 * 60 * 1000).toISOString();
  const state61 = {
    ...state,
    events: state.events.map((e) => ({ ...e, created_at: longAgo })),
  };
  state61.lotsByOrderId = new Map(state.lotsByOrderId);
  state61.lotsByOrderId.set("ord_1", seedLot({ lot_closed_at: longAgo }));
  const { app } = await buildApp(state61);
  const res = await getReceipt(app);
  const receipt = res.json().receipt;
  assert.equal(receipt.expired, true);
  assert.equal(receipt.clip.status, "expired");
  assert.equal(receipt.clip.url, null);
  // Timeline survives expiry — the clip is what's time-bounded.
  assert.ok(receipt.timeline.length > 0);
});

// ── Durable receipt row ──────────────────────────────────────────────────

test("sale-receipt: upserts the durable order_sale_receipts row; session URL is never stored", async () => {
  const state = seedState();
  const { app, db } = await buildApp(state);
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 200);
  const receiptRow = state.receipts.get("ord_1");
  assert.ok(receiptRow, "receipt row was materialized");
  assert.equal(receiptRow.lot_id, "lot_1");
  assert.equal(receiptRow.clip_status, "available");
  const insert = db.calls.find((c) => c.text.includes("INSERT INTO order_sale_receipts"));
  assert.ok(insert);
  // clip_url persists only a real per-lot ('lot_clip') artifact — the
  // session-recording URL stays re-derived live per request, so the stored
  // column is NULL here.
  assert.equal(receiptRow.clip_url, null);
});

// ── Per-lot clip egress (W29-F) ──────────────────────────────────────────

test("sale-receipt: webhook-persisted lot clip wins and reports source 'lot_clip'", async () => {
  const state = seedState();
  state.lotsByOrderId.set(
    "ord_1",
    seedLot({ lot_clip_url: "https://clips.example.com/stream_1/lot_1.mp4", clip_egress_status: "ended" }),
  );
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 200);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "available");
  assert.equal(clip.url, "https://clips.example.com/stream_1/lot_1.mp4");
  assert.equal(clip.source, "lot_clip");
  assert.equal(clip.egress.status, "ended");

  // The confirmed per-lot URL is the one artifact the durable row stores.
  const receiptRow = state.receipts.get("ord_1");
  assert.equal(receiptRow?.clip_url, "https://clips.example.com/stream_1/lot_1.mp4");
});

test("sale-receipt: a non-fetchable lot clip URL is never served — falls back to session recording", async () => {
  const state = seedState();
  // A bare local egress path can never be served to the web; the honest
  // fallback is the session recording.
  state.lotsByOrderId.set(
    "ord_1",
    seedLot({ lot_clip_url: "/tmp/egress/lot_1.mp4", clip_egress_status: "ended" }),
  );
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "available");
  assert.equal(clip.url, "https://recordings.example.com/stream_1.mp4");
  assert.equal(clip.source, "session_recording");
});

test("sale-receipt: in-flight lot egress keeps the verdict pending even after the show ends", async () => {
  const state = seedState();
  state.lotsByOrderId.set(
    "ord_1",
    seedLot({ recording_url: null, clip_egress_status: "recording" }),
  );
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "pending");
  assert.equal(clip.url, null);
  assert.equal(clip.egress.status, "recording");
});

test("sale-receipt: unmigrated live_lots clip columns still serve the session recording", async () => {
  const state = seedState({ clipColumnsReady: false });
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 200);
  const clip = res.json().receipt.clip;
  assert.equal(clip.status, "available");
  assert.equal(clip.source, "session_recording");
  assert.equal(clip.egress.status, "none");
});

test("sale-receipt: computed receipt still serves when the receipts table is unmigrated", async () => {
  const state = seedState({ receiptsTableReady: false });
  const { app } = await buildApp(state);
  const res = await getReceipt(app);
  assert.equal(res.statusCode, 200);
  const receipt = res.json().receipt;
  assert.equal(receipt.clip.status, "available");
  assert.equal(receipt.issuedAt, null);
});
