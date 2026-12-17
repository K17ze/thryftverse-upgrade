import assert from "node:assert/strict";
import test from "node:test";

import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "pg";

import {
  registerNotificationRoutes,
  ACTION_REQUIRED_EVENT_TYPES,
  NOTIFICATION_BADGE_DISPLAY_CAP,
} from "./notifications.js";
import {
  NOTIFICATION_EVENT_REGISTRY,
  NOTIFICATION_FILTER_EVENT_TYPES,
  resolveNotificationEventMetadata,
  upgradeNotificationEventV2,
} from "../lib/notificationEventRegistry.js";

// ── Types ────────────────────────────────────────────────────────────────────

interface AuthenticatedUser {
  userId: string;
  role: "user" | "seller" | "moderator" | "admin";
  sessionId: string;
}

interface MockQueryResult<T extends Record<string, unknown> = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

type QueryMatcher = (text: string, params: unknown[]) => MockQueryResult | undefined;

// ── Mock DB factory ──────────────────────────────────────────────────────────
// Same pattern as supportReviews.test.ts: a Pool stub whose `query` delegates
// to a per-test matcher keyed on SQL fragments.

function createMockDb(matcher: QueryMatcher): Pool {
  const db = {
    query: (text: string, params?: unknown[]) => {
      const result = matcher(text, params ?? []);
      if (result === undefined) {
        return { rows: [], rowCount: 0 };
      }
      return result;
    },
  } as unknown as Pool;
  return db;
}

function rows<T extends Record<string, unknown>>(r: T[]): MockQueryResult<T> {
  return { rows: r, rowCount: r.length };
}

// ── Query fingerprints ───────────────────────────────────────────────────────
// The events handler issues up to three statements; these predicates keep
// them apart in the matcher.

const isListQuery = (text: string) =>
  text.includes("FROM notification_events ne") &&
  text.includes("LEFT JOIN users u") &&
  text.includes("ORDER BY ne.created_at DESC");

const isFilteredCountQuery = (text: string) =>
  text.includes("SELECT COUNT(*)::text AS count") &&
  text.includes("FROM notification_events ne");

const isFilterCountsQuery = (text: string) =>
  text.includes("GROUP BY ne.event_type");

const isMarkReadQuery = (text: string) =>
  text.includes("UPDATE notification_events") &&
  text.includes("SET read_at = NOW()") &&
  text.includes("RETURNING id");

const isReadAllQuery = (text: string) =>
  text.includes("UPDATE notification_events") &&
  text.includes("read_at IS NULL") &&
  !text.includes("RETURNING");

const isUnreadCountQuery = (text: string) =>
  text.includes("COUNT(*) FILTER") &&
  text.includes("FROM notification_events");

// ── Test app builder ─────────────────────────────────────────────────────────

async function createTestApp(db: Pool): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.addHook("preHandler", async (request) => {
    const userId = request.headers["x-test-user-id"] as string | undefined;
    if (userId) {
      const role = (request.headers["x-test-user-role"] as string) || "user";
      (request as unknown as { authUser?: AuthenticatedUser }).authUser = {
        userId,
        role: role as AuthenticatedUser["role"],
        sessionId: "test-session",
      };
    }
  });

  registerNotificationRoutes({
    app,
    db,
    notificationPushCategories: [
      "messages",
      "offers",
      "wishlist",
      "followers",
      "orderUpdates",
      "priceDrops",
      "auctionAlerts",
      "news",
    ],
    queueUserNotification: async () => "notif_test",
    toJsonString: (value) => JSON.stringify(value),
  });

  return app;
}

function authHeaders(userId: string): Record<string, string> {
  return { "x-test-user-id": userId };
}

// ── Row fixtures ─────────────────────────────────────────────────────────────

function eventRow(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: "notif_1",
    user_id: "user_1",
    channel: "push",
    title: "Title",
    body: "Body",
    payload: {},
    status: "sent",
    provider_message_id: null,
    provider_error: null,
    created_at: "2026-01-01T00:00:00.000Z",
    sent_at: "2026-01-01T00:00:01.000Z",
    event_type: "order_created",
    actor_user_id: null,
    read_at: null,
    image_url: null,
    route: null,
    actor_username: null,
    actor_display_name: null,
    actor_avatar: null,
    ...overrides,
  };
}

// ── GET /notifications/events — filterCounts contract ────────────────────────

test("GET /notifications/events returns per-filter counts keyed by frontend filter names", async () => {
  const db = createMockDb((text) => {
    if (isListQuery(text)) {
      return rows([eventRow()]);
    }
    if (isFilterCountsQuery(text)) {
      return rows([
        { event_type: "order_created", total: "3", unread: "2" },
        { event_type: "offer_accepted", total: "1", unread: "1" },
        { event_type: "auction_outbid", total: "2", unread: "0" },
        { event_type: "price_drop", total: "1", unread: "0" },
        { event_type: "review_received", total: "4", unread: "4" },
        { event_type: "live_started", total: "1", unread: "0" },
        // chat_message is in no filter bucket — counts toward all/unread only.
        { event_type: "chat_message", total: "5", unread: "5" },
      ]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.ok, true);
  assert.equal(payload.items.length, 1);
  // No filter param → no filteredCount field.
  assert.equal(payload.filteredCount, undefined);

  assert.deepEqual(payload.filterCounts, {
    all: 17,
    unread: 12,
    order: 4, // 3 order_created + 1 offer_accepted
    new_item: 1, // live_started
    review: 4,
    price: 1,
    auction: 2,
    // chat_message is the messages bucket; the fixture emits no social or
    // system events, so those are stated as zero rather than omitted — every
    // filter the client can select has a count.
    messages: 5,
    social: 0,
    system: 0,
  });

  await app.close();
});

test('browser push config is authenticated and subscription registration never acknowledges unavailable or unsafe targets', async () => {
  let writes = 0;
  const db = createMockDb((text) => {
    if (text.includes('INSERT INTO notification_devices')) {
      writes += 1;
      return rows([{ id: 8, user_id: 'user_1', provider: 'webpush', platform: 'web', is_active: true, app_version: 'web', created_at: 'now', last_seen_at: 'now' }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);
  const config = await app.inject({ method: 'GET', url: '/notifications/web-push/config' });
  assert.equal(config.statusCode, 401);
  const authenticatedConfig = await app.inject({ method: 'GET', url: '/notifications/web-push/config', headers: authHeaders('user_1') });
  assert.equal(authenticatedConfig.statusCode, 200);
  const configBody = authenticatedConfig.json();
  assert.equal(typeof configBody.configured, 'boolean');
  assert.equal(configBody.publicKey === null, !configBody.configured);

  const unsafeEndpoint = await app.inject({
    method: 'POST', url: '/notifications/web-push/subscriptions', headers: authHeaders('user_1'),
    payload: { endpoint: 'https://127.0.0.1/push', keys: { p256dh: 'A'.repeat(44), auth: 'B'.repeat(24) } },
  });
  assert.equal(unsafeEndpoint.statusCode, configBody.configured ? 400 : 503);
  assert.equal(writes, 0);
  await app.close();
});

test("GET /notifications/events applies eventType filter and returns filteredCount", async () => {
  const seenParams: unknown[][] = [];
  const db = createMockDb((text, params) => {
    seenParams.push(params);
    if (isListQuery(text)) {
      assert.ok(
        text.includes("ne.event_type = ANY"),
        "list query must restrict on event_type",
      );
      return rows([eventRow({ event_type: "price_drop" })]);
    }
    if (isFilteredCountQuery(text)) {
      return rows([{ count: "7" }]);
    }
    if (isFilterCountsQuery(text)) {
      return rows([{ event_type: "price_drop", total: "7", unread: "7" }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events?eventType=price_drop",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.filteredCount, 7);
  assert.deepEqual(payload.filterCounts, {
    all: 7,
    unread: 7,
    order: 0,
    new_item: 0,
    review: 0,
    price: 7,
    auction: 0,
    messages: 0,
    social: 0,
    system: 0,
  });
  // The ANY($n::text[]) param carries the requested type list.
  assert.ok(
    seenParams.some((params) =>
      params.some((p) => Array.isArray(p) && p.includes("price_drop")),
    ),
    "expected the eventType allowlist to reach the query params",
  );

  await app.close();
});

test("GET /notifications/events?unread=true restricts to unread rows", async () => {
  let sawUnreadCondition = false;
  const db = createMockDb((text) => {
    if (isListQuery(text)) {
      sawUnreadCondition = text.includes("ne.read_at IS NULL");
      return rows([]);
    }
    if (isFilteredCountQuery(text)) {
      assert.ok(text.includes("ne.read_at IS NULL"));
      return rows([{ count: "0" }]);
    }
    if (isFilterCountsQuery(text)) {
      return rows([]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events?unread=true",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(sawUnreadCondition, true);
  assert.equal(payload.filteredCount, 0);
  assert.deepEqual(payload.filterCounts, {
    all: 0,
    unread: 0,
    order: 0,
    new_item: 0,
    review: 0,
    price: 0,
    auction: 0,
    messages: 0,
    social: 0,
    system: 0,
  });

  await app.close();
});

// ── Unknown / empty filter handling ──────────────────────────────────────────

test("unknown eventType filter returns an empty page, not an error", async () => {
  const db = createMockDb((text) => {
    if (isListQuery(text)) {
      return rows([]);
    }
    if (isFilteredCountQuery(text)) {
      return rows([{ count: "0" }]);
    }
    if (isFilterCountsQuery(text)) {
      return rows([{ event_type: "order_created", total: "2", unread: "1" }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events?eventType=not_a_real_type",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.deepEqual(payload.items, []);
  assert.equal(payload.filteredCount, 0);
  // Badges still describe the full set even though the page is empty.
  assert.equal(payload.filterCounts.all, 2);
  assert.equal(payload.filterCounts.order, 2);

  await app.close();
});

test("eventType + role intersection resolving to zero types still emits filterCounts", async () => {
  const db = createMockDb((text) => {
    if (isFilterCountsQuery(text)) {
      return rows([{ event_type: "auction_won", total: "1", unread: "1" }]);
    }
    // The empty-intersection early return must not run the list query.
    assert.ok(
      !isListQuery(text),
      "list query should be skipped when the filter resolves to zero types",
    );
    return undefined;
  });
  const app = await createTestApp(db);

  // chat_message has role 'social' — intersecting it with role=auction
  // yields zero allowed types.
  const response = await app.inject({
    method: "GET",
    url: "/notifications/events?eventType=chat_message&role=auction",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.deepEqual(payload.items, []);
  assert.equal(payload.filteredCount, 0);
  assert.equal(payload.filterCounts.auction, 1);
  assert.equal(payload.filterCounts.all, 1);

  await app.close();
});

test("malformed eventType values are rejected with INVALID_NOTIFICATION_FILTER", async () => {
  const db = createMockDb(() => undefined);
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: `/notifications/events?eventType=${encodeURIComponent("bad type!")}`,
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 400);
  assert.equal(response.json().code, "INVALID_NOTIFICATION_FILTER");

  await app.close();
});

test("GET /notifications/events requires authentication", async () => {
  const db = createMockDb(() => undefined);
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events",
  });

  assert.equal(response.statusCode, 401);

  await app.close();
});

// ── GET /notifications/unread-count — badge split contract ───────────────────
// The badge count splits into the raw unread total, its action-required
// subset (the feed's "Needs attention" classification), and the
// badge-display-capped total. The split must never invent an urgency
// taxonomy: the subset derives from the V2 registry's requiresAction plus
// the producer payload raise — the exact expression the events endpoint's
// V2 projection computes — so badge and feed section cannot disagree.

test("GET /notifications/unread-count returns the split counts", async () => {
  let countParams: unknown[] | null = null;
  const db = createMockDb((text, params) => {
    if (isUnreadCountQuery(text)) {
      countParams = params;
      return rows([{ count: "12", urgent: "3" }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/unread-count",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    ok: true,
    unreadCount: 12,
    urgentCount: 3,
    displayCount: 12,
  });
  // The urgent subset is scoped to the requesting user.
  assert.equal(countParams?.[0], "user_1");

  await app.close();
});

test("GET /notifications/unread-count caps displayCount at the badge display cap", async () => {
  const db = createMockDb((text) => {
    if (isUnreadCountQuery(text)) {
      // 150 unread, 7 of them action-required.
      return rows([{ count: "150", urgent: "7" }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/unread-count",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  // The raw total and the urgent subset stay uncapped — the cap is a
  // display concern, and a consumer that renders the subset caps it too.
  assert.equal(payload.unreadCount, 150);
  assert.equal(payload.urgentCount, 7);
  assert.equal(payload.displayCount, NOTIFICATION_BADGE_DISPLAY_CAP);
  assert.equal(NOTIFICATION_BADGE_DISPLAY_CAP, 99);

  await app.close();
});

test("GET /notifications/unread-count requires authentication", async () => {
  const db = createMockDb(() => undefined);
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/unread-count",
  });

  assert.equal(response.statusCode, 401);

  await app.close();
});

test("the urgent subset derives from the registry's requiresAction classification, not the quiet-hours critical set", async () => {
  // The badge and the feed's Needs-attention section read ONE classification:
  // the V2 registry's requiresAction. CRITICAL_EVENT_TYPES (workerHelpers)
  // is a different taxonomy — quiet-hours push timing — and must NOT leak
  // into the badge: order_cancelled and safety_outcome are critical but ask
  // nothing of the reader, so the feed files them under Today, not Needs
  // attention.
  assert.ok(ACTION_REQUIRED_EVENT_TYPES.includes("auction_outbid"));
  assert.ok(ACTION_REQUIRED_EVENT_TYPES.includes("offer_created"));
  assert.ok(ACTION_REQUIRED_EVENT_TYPES.includes("dispatch_extension_proposed"));
  assert.ok(!ACTION_REQUIRED_EVENT_TYPES.includes("order_cancelled"));
  assert.ok(!ACTION_REQUIRED_EVENT_TYPES.includes("safety_outcome"));
  assert.ok(!ACTION_REQUIRED_EVENT_TYPES.includes("chat_message"));
  assert.ok(!ACTION_REQUIRED_EVENT_TYPES.includes("price_drop"));

  // And the set is exactly the registry's action-required types — derived,
  // not a hand-maintained list that can drift from the classification the
  // events endpoint projects.
  const registryActionTypes = Object.entries(NOTIFICATION_EVENT_REGISTRY)
    .filter(([, metadata]) => metadata.requiresAction)
    .map(([eventType]) => eventType)
    .sort();
  assert.deepEqual([...ACTION_REQUIRED_EVENT_TYPES].sort(), registryActionTypes);
});

test("the unread-count query counts the registry subset plus the producer payload raise", async () => {
  let capturedText = "";
  let capturedParams: unknown[] | null = null;
  const db = createMockDb((text, params) => {
    if (isUnreadCountQuery(text)) {
      capturedText = text;
      capturedParams = params;
      return rows([{ count: "1", urgent: "1" }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/unread-count",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  // The registry subset is passed as the ANY() parameter…
  assert.deepEqual(capturedParams?.[1], [...ACTION_REQUIRED_EVENT_TYPES]);
  // …and the raise predicate mirrors upgradeNotificationEventV2's expression
  // (payload.requiresAction === true) so an event raised to an action by its
  // producer counts as urgent exactly where the feed sections it.
  assert.ok(capturedText.includes("ne.event_type = ANY($2::text[])"));
  assert.ok(capturedText.includes("payload->'requiresAction' = 'true'::jsonb"));
  // Unread + non-suppressed scoping is unchanged from the raw count.
  assert.ok(capturedText.includes("read_at IS NULL"));
  assert.ok(capturedText.includes("status != 'suppressed'"));

  await app.close();
});

// ── Aggregated mark-read fan-out contract ────────────────────────────────────
// Aggregated cards fan out one POST /notifications/events/:eventId/read per
// member id. Members already read (or deleted between page load and tap)
// return 404 NOTIFICATION_NOT_FOUND — the client treats that as success, so
// the status/code shape is a hard contract.

test("POST /notifications/events/:eventId/read marks an unread event read", async () => {
  const db = createMockDb((text, params) => {
    if (isMarkReadQuery(text)) {
      assert.equal(params[0], "notif_1");
      assert.equal(params[1], "user_1");
      return rows([{ id: "notif_1" }]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "POST",
    url: "/notifications/events/notif_1/read",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ok, true);

  await app.close();
});

test("POST /notifications/events/:eventId/read returns NOTIFICATION_NOT_FOUND for already-read members", async () => {
  const db = createMockDb((text) => {
    if (isMarkReadQuery(text)) {
      // read_at IS NULL predicate excluded the row — nothing updated.
      return { rows: [], rowCount: 0 };
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "POST",
    url: "/notifications/events/notif_stale/read",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 404);
  const payload = response.json();
  assert.equal(payload.ok, false);
  assert.equal(payload.code, "NOTIFICATION_NOT_FOUND");

  await app.close();
});

test("POST /notifications/read-all marks every unread event for the auth user", async () => {
  let readAllParams: unknown[] | null = null;
  const db = createMockDb((text, params) => {
    if (isReadAllQuery(text)) {
      readAllParams = params;
      assert.ok(text.includes("user_id = $1"), "read-all must scope to the user");
      return { rows: [], rowCount: 3 };
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "POST",
    url: "/notifications/read-all",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ok, true);
  assert.deepEqual(readAllParams, ["user_1"]);

  await app.close();
});

// ── Registry mirror + unknown-event semantics ────────────────────────────────

test("NOTIFICATION_FILTER_EVENT_TYPES covers exactly the frontend buckets", () => {
  // The client's `NotificationFilter` (frontend
  // src/components/notifications/notificationViewModels.ts) selects these
  // eight type buckets plus the structural 'all'/'unread'. A bucket here that
  // the client cannot select, or a bucket the client can select that is not
  // here, shows up as a filter tab whose badge disagrees with its own list.
  assert.deepEqual(Object.keys(NOTIFICATION_FILTER_EVENT_TYPES).sort(), [
    "auction",
    "messages",
    "new_item",
    "order",
    "price",
    "review",
    "social",
    "system",
  ]);
});

test("every filter bucket type is registered in the V2 registry", () => {
  for (const [filter, types] of Object.entries(NOTIFICATION_FILTER_EVENT_TYPES)) {
    for (const type of types) {
      assert.ok(
        NOTIFICATION_EVENT_REGISTRY[type],
        `filter '${filter}' lists unregistered event type '${type}'`,
      );
    }
  }
});

test("unknown event types resolve to generic semantics", () => {
  const metadata = resolveNotificationEventMetadata("not_a_real_type");
  assert.equal(metadata.semanticRole, "system");
  assert.equal(metadata.attention, "info");
  assert.equal(metadata.requiresAction, false);

  const upgraded = upgradeNotificationEventV2({
    id: "notif_x",
    eventType: "not_a_real_type",
    payload: { listingId: "lst_1" },
  });
  assert.equal(upgraded.semanticRole, "system");
  assert.equal(upgraded.aggregationKey, null);
  assert.equal(upgraded.objectRef, undefined);
});

test("a producer can raise one event to an action, but never quieten an action type", () => {
  // A return offer is a resolution_status_changed the buyer must answer.
  const offer = upgradeNotificationEventV2({
    id: "notif_offer",
    eventType: "resolution_status_changed",
    payload: { orderId: "ord_1", requiresAction: true },
  });
  assert.equal(offer.requiresAction, true);
  assert.equal(offer.attention, "action");

  // The same type with nothing to do stays informational.
  const fyi = upgradeNotificationEventV2({
    id: "notif_fyi",
    eventType: "resolution_status_changed",
    payload: { orderId: "ord_1", requiresAction: false },
  });
  assert.equal(fyi.requiresAction, false);
  assert.equal(fyi.attention, "important");

  // A payload cannot demote a type the registry declares an action.
  const opened = upgradeNotificationEventV2({
    id: "notif_open",
    eventType: "resolution_opened",
    payload: { orderId: "ord_1", requiresAction: false },
  });
  assert.equal(opened.requiresAction, true);
  assert.equal(opened.attention, "action");
});

// ── Preferences POST alias ───────────────────────────────────────────────────
// Native clients POST preference writes; the alias must run the identical
// PUT handler — same schema, same upsert transaction, same error contract.

test("POST /notifications/preferences persists toggles like PUT", async () => {
  const clientCalls: { text: string; params: unknown[] }[] = [];
  const db = {
    query: () => ({ rows: [], rowCount: 0 }),
    connect: async () => ({
      query: async (text: string, params?: unknown[]) => {
        clientCalls.push({ text, params: params ?? [] });
        return { rows: [], rowCount: 1 };
      },
      release: () => {},
    }),
  } as unknown as Pool;
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "POST",
    url: "/notifications/preferences",
    headers: authHeaders("user_1"),
    payload: { preferences: { messages: false } },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().ok, true);
  const upsert = clientCalls.find((c) =>
    c.text.includes("INSERT INTO notification_preferences"),
  );
  assert.ok(upsert, "POST must issue the same preference upsert as PUT");
  assert.deepEqual(upsert.params, ["user_1", "messages", false]);
  assert.ok(
    clientCalls.some((c) => c.text === "BEGIN") &&
      clientCalls.some((c) => c.text === "COMMIT"),
    "POST writes must run inside the same transaction as PUT",
  );

  await app.close();
});

test("POST /notifications/preferences rejects unknown categories like PUT", async () => {
  const db = createMockDb(() => undefined);
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "POST",
    url: "/notifications/preferences",
    headers: authHeaders("user_1"),
    payload: { preferences: { not_a_category: true } },
  });

  assert.equal(response.statusCode, 400);
  const payload = response.json();
  assert.equal(payload.ok, false);
  assert.equal(payload.code, "INVALID_PREFERENCE_CATEGORY");

  await app.close();
});

test("POST /notifications/preferences requires auth", async () => {
  const db = createMockDb(() => undefined);
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "POST",
    url: "/notifications/preferences",
    payload: { preferences: { messages: false } },
  });

  assert.equal(response.statusCode, 401);
  assert.equal(response.json().code, "UNAUTHORIZED");

  await app.close();
});

// ── The events window ─────────────────────────────────────────────────────
// The feed's "load more" is driven by whether a cursor came back. Asking the
// database for exactly `limit` rows made a feed that ended precisely on a page
// boundary look like it continued: the client fetched another page, got nothing,
// and the user waited for rows that did not exist.

test("a feed that ends exactly at the requested limit stops offering a next page", async () => {
  const queries: { text: string; params: unknown[] }[] = [];
  const db = createMockDb((text, params) => {
    queries.push({ text, params });
    if (isListQuery(text)) {
      return rows([
        eventRow({ id: "notif_2", created_at: "2026-01-02T00:00:00.000Z" }),
        eventRow({ id: "notif_1", created_at: "2026-01-01T00:00:00.000Z" }),
      ]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events?limit=2",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.items.length, 2);
  // Both rows were real and the database has nothing past them. The honest
  // answer is no cursor, not a cursor that leads to an empty page.
  assert.equal(payload.nextCursor, null);

  // The query was still issued with the probe row, so the "no more" is a
  // finding rather than an assumption.
  const listQuery = queries.find((q) => isListQuery(q.text));
  assert.equal(listQuery?.params?.[1], 3);

  await app.close();
});

test("the probe row is asked for but never serialized, and the cursor names the last row that was", async () => {
  const queries: { text: string; params: unknown[] }[] = [];
  const db = createMockDb((text, params) => {
    queries.push({ text, params });
    if (isListQuery(text)) {
      return rows([
        eventRow({ id: "notif_3", created_at: "2026-01-03T00:00:00.000Z" }),
        eventRow({ id: "notif_2", created_at: "2026-01-02T00:00:00.000Z" }),
        eventRow({ id: "notif_1", created_at: "2026-01-01T00:00:00.000Z" }),
      ]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  const response = await app.inject({
    method: "GET",
    url: "/notifications/events?limit=2",
    headers: authHeaders("user_1"),
  });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.items.length, 2);
  assert.deepEqual(payload.items.map((item: { id: string }) => item.id), ["notif_3", "notif_2"]);

  // The cursor is the keyset of the last row the client received, so the next
  // request resumes where this one stopped rather than re-reading a row.
  assert.equal(
    payload.nextCursor,
    Buffer.from("2026-01-02T00:00:00.000Z|notif_2").toString("base64"),
  );

  const listQuery = queries.find((q) => isListQuery(q.text));
  assert.equal(listQuery?.params?.[1], 3);

  await app.close();
});

test("a page-2 cursor carrying Postgres's own ::text timestamp is accepted, not 400'd", async () => {
  // The feed encodes the last row's `created_at::text` verbatim, and
  // Postgres renders that as '2026-01-02 14:23:45.123456+00' — a bare hour
  // offset Date.parse rejects (NaN). Before the decoder normalised it the
  // way the offers-list codec does, EVERY page-2 carrying a real timestamp
  // 400'd with INVALID_NOTIFICATION_CURSOR.
  const pgCreatedAt = "2026-01-02 14:23:45.123456+00";
  const queries: { text: string; params: unknown[] }[] = [];
  const db = createMockDb((text, params) => {
    queries.push({ text, params });
    if (isListQuery(text)) {
      return rows([
        eventRow({ id: "notif_3", created_at: "2026-01-03 00:00:00.00+00" }),
        eventRow({ id: "notif_2", created_at: pgCreatedAt }),
        eventRow({ id: "notif_1", created_at: "2026-01-01 00:00:00.00+00" }),
      ]);
    }
    return undefined;
  });
  const app = await createTestApp(db);

  // Page 1 hands the client a cursor built from the LAST row it carried —
  // notif_2 — in the row's raw ::text rendering.
  const page1 = await app.inject({
    method: "GET",
    url: "/notifications/events?limit=2",
    headers: authHeaders("user_1"),
  });
  assert.equal(page1.statusCode, 200);
  const nextCursor = page1.json().nextCursor as string;
  assert.equal(
    nextCursor,
    Buffer.from(`${pgCreatedAt}|notif_2`).toString("base64"),
    "the cursor carries the row's raw Postgres rendering",
  );

  // Page 2 must not 400 on the bare '+00' offset.
  const page2 = await app.inject({
    method: "GET",
    url: `/notifications/events?limit=2&cursor=${encodeURIComponent(nextCursor)}`,
    headers: authHeaders("user_1"),
  });
  assert.equal(page2.statusCode, 200);

  // The keyset param handed to timestamptz is the raw ::text rendering —
  // the decoder validates the normalised form but passes the original.
  const page2Query = queries.filter((q) => isListQuery(q.text)).at(-1);
  assert.ok(page2Query?.params?.includes(pgCreatedAt));

  // The normalisation did not make the decoder permissive: a cursor whose
  // timestamp is not a timestamp is still refused.
  const garbage = await app.inject({
    method: "GET",
    url: `/notifications/events?limit=2&cursor=${encodeURIComponent(
      Buffer.from("not-a-timestamp|notif_9").toString("base64"),
    )}`,
    headers: authHeaders("user_1"),
  });
  assert.equal(garbage.statusCode, 400);
  assert.equal(garbage.json().code, "INVALID_NOTIFICATION_CURSOR");

  await app.close();
});

