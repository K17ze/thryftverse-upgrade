/**
 * Seller drop-off + parcel-sizing routes — GET /orders/:orderId/dropoff-code
 * and GET /orders/:orderId/parcel-recommendation (W28-C).
 *
 * Same harness pattern as orderFulfilment.test.ts: minimal Fastify app +
 * a stateful in-memory `pg.Pool` stand-in.
 *
 * Covered:
 *   - dropoff-code: auth/ownership gates, 404, NO_SHIPPING_ARTIFACT gate,
 *     platform_reference payload shape, carrier-issued pass-through,
 *     fallback ('live' false) honesty flag
 *   - parcel-recommendation: auth/ownership gates, 404, category-derived
 *     band, weight floor escalation, isRecommendation flag always set
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerOrderDropoffRoutes } from "./orderDropoff.js";

const SELLER = "usr_seller_1";
const BUYER = "usr_buyer_1";
const OTHER = "usr_other_1";

interface FakeOrder {
  id: string;
  seller_id: string;
  status: string;
  listing_id: string | null;
  tracking_number: string | null;
  shipping_carrier_id: string | null;
  shipping_provider: string | null;
  shipping_label_url: string | null;
  shipping_metadata: Record<string, unknown> | null;
}

interface FakeListing {
  id: string;
  category: string | null;
  subcategory: string | null;
  weight_kg: number | null;
  attributes: Record<string, unknown> | null;
}

interface FakeState {
  orders: Map<string, FakeOrder>;
  listings: Map<string, FakeListing>;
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
  const query = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    // parcel-recommendation: orders ⨝ listings
    if (text.includes("LEFT JOIN listings")) {
      const order = state.orders.get((params as string[])[0]);
      if (!order) return empty();
      const listing = order.listing_id ? state.listings.get(order.listing_id) : undefined;
      return rows([{
        id: order.id,
        seller_id: order.seller_id,
        listing_id: order.listing_id,
        category: listing?.category ?? null,
        subcategory: listing?.subcategory ?? null,
        weight_kg: listing?.weight_kg ?? null,
        attributes: listing?.attributes ?? null,
      }]) as QueryResult<T>;
    }

    // dropoff-code: plain order read
    if (text.includes("FROM orders")) {
      const order = state.orders.get((params as string[])[0]);
      return (order ? rows([order]) : empty()) as QueryResult<T>;
    }

    return empty();
  };

  return { query };
}

function seedOrder(overrides: Partial<FakeOrder> = {}): FakeOrder {
  return {
    id: "ord_1",
    seller_id: SELLER,
    status: "paid",
    listing_id: "lst_1",
    tracking_number: "RM487712903GB",
    shipping_carrier_id: "royal_mail",
    shipping_provider: "evri",
    shipping_label_url: null,
    shipping_metadata: {
      shipment: {
        carrierId: "royal_mail",
        provider: "evri",
        trackingNumber: "RM487712903GB",
        live: false,
        metadata: {},
      },
    },
    ...overrides,
  };
}

function seedState(overrides: Partial<FakeState> = {}): FakeState {
  const orders = new Map<string, FakeOrder>();
  orders.set("ord_1", seedOrder());
  const listings = new Map<string, FakeListing>();
  listings.set("lst_1", {
    id: "lst_1",
    category: "men",
    subcategory: "Coats",
    weight_kg: null,
    attributes: null,
  });
  return { orders, listings, ...overrides };
}

async function buildApp(
  state: FakeState,
  authUser: { userId: string; role: string } | null = { userId: SELLER, role: "user" },
) {
  const app = Fastify();
  app.addHook("preHandler", async (request) => {
    if (authUser) {
      request.authUser = { userId: authUser.userId, role: authUser.role, sessionId: "s1" } as never;
    }
  });
  registerOrderDropoffRoutes({ app, db: fakeDb(state) as unknown as Pool });
  await app.ready();
  return app;
}

// ── GET /orders/:orderId/dropoff-code ────────────────────────────────────────

test("dropoff-code: requires authentication", async () => {
  const app = await buildApp(seedState(), null);
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res.statusCode, 401);
});

test("dropoff-code: rejects the buyer and unrelated users", async () => {
  const app = await buildApp(seedState(), { userId: BUYER, role: "user" });
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res.statusCode, 403);

  const app2 = await buildApp(seedState(), { userId: OTHER, role: "user" });
  const res2 = await app2.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res2.statusCode, 403);
});

test("dropoff-code: 404 for unknown order", async () => {
  const app = await buildApp(seedState());
  const res = await app.inject({ method: "GET", url: "/orders/ord_missing/dropoff-code" });
  assert.equal(res.statusCode, 404);
});

test("dropoff-code: 409 when the order has no tracking artifact", async () => {
  const state = seedState();
  state.orders.set("ord_1", seedOrder({ tracking_number: null }));
  const app = await buildApp(state);
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().code, "NO_SHIPPING_ARTIFACT");
});

test("dropoff-code: platform_reference payload encodes order + tracking", async () => {
  const app = await buildApp(seedState());
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.ok, true);
  assert.equal(body.codeSource, "platform_reference");
  assert.equal(body.payload, "TVSHIP1|ord_1|RM487712903GB");
  assert.equal(body.trackingNumber, "RM487712903GB");
  assert.equal(body.carrierId, "royal_mail");
  assert.equal(body.carrierLabel, "Royal Mail");
  assert.equal(body.live, false);
});

test("dropoff-code: passes through a carrier-issued code when one exists", async () => {
  const state = seedState();
  state.orders.set("ord_1", seedOrder({
    shipping_metadata: {
      shipment: {
        carrierId: "royal_mail",
        provider: "evri",
        trackingNumber: "RM487712903GB",
        live: true,
        metadata: { dropoffQrCode: "RM-DROPOFF-882211" },
      },
    },
  }));
  const app = await buildApp(state);
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.codeSource, "carrier_issued");
  assert.equal(body.payload, "RM-DROPOFF-882211");
  assert.equal(body.live, true);
});

test("dropoff-code: admin may read another seller's code", async () => {
  const app = await buildApp(seedState(), { userId: OTHER, role: "admin" });
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/dropoff-code" });
  assert.equal(res.statusCode, 200);
});

// ── GET /orders/:orderId/parcel-recommendation ──────────────────────────────

test("parcel-recommendation: requires authentication", async () => {
  const app = await buildApp(seedState(), null);
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/parcel-recommendation" });
  assert.equal(res.statusCode, 401);
});

test("parcel-recommendation: rejects non-seller callers", async () => {
  const app = await buildApp(seedState(), { userId: BUYER, role: "user" });
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/parcel-recommendation" });
  assert.equal(res.statusCode, 403);
});

test("parcel-recommendation: 404 for unknown order", async () => {
  const app = await buildApp(seedState());
  const res = await app.inject({ method: "GET", url: "/orders/ord_missing/parcel-recommendation" });
  assert.equal(res.statusCode, 404);
});

test("parcel-recommendation: category-derived band for a bulky subcategory", async () => {
  const app = await buildApp(seedState());
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/parcel-recommendation" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.ok, true);
  assert.equal(body.listingId, "lst_1");
  assert.equal(body.recommendation.band, "medium_parcel");
  assert.equal(body.recommendation.label, "Medium parcel");
  assert.equal(body.recommendation.basis, "category");
  assert.equal(body.recommendation.isRecommendation, true);
});

test("parcel-recommendation: declared weight escalates the band", async () => {
  const state = seedState();
  state.listings.set("lst_1", {
    id: "lst_1",
    category: "accessories",
    subcategory: "Watches",
    weight_kg: 3.4,
    attributes: null,
  });
  const app = await buildApp(state);
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/parcel-recommendation" });
  const body = res.json();
  assert.equal(body.recommendation.band, "medium_parcel");
  assert.equal(body.recommendation.basis, "weight");
  assert.equal(body.recommendation.isRecommendation, true);
});

test("parcel-recommendation: default band when the order has no listing", async () => {
  const state = seedState();
  state.orders.set("ord_1", seedOrder({ listing_id: null }));
  const app = await buildApp(state);
  const res = await app.inject({ method: "GET", url: "/orders/ord_1/parcel-recommendation" });
  const body = res.json();
  assert.equal(body.recommendation.band, "small_parcel");
  assert.equal(body.recommendation.basis, "default");
});
