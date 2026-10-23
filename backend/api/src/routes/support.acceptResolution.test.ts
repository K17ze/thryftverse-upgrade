// POST /support/cases/:id/accept-resolution — customer-facing accept path.
//
// Mirrors the supportReviews.test.ts harness (Fastify + mock Pool), except
// the registrar is imported lazily: routes/support.ts → lib/queues.js owns
// eagerly reconnecting ioredis clients (queueConnection / workerConnection)
// that are not exported, so the event loop can never drain on its own.
// Close what we can in test.after, then rely on the runner's
// --test-force-exit (scripts/run-unit-tests.mjs) to release the process
// once results are reported — do NOT process.exit() here.

import assert from "node:assert/strict";
import test from "node:test";

import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "pg";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:5432/test";

const { registerSupportRoutes } = await import("./support.js");

test.after(async () => {
  try {
    const { closeRedis } = await import("../lib/redis.js");
    await closeRedis();
  } finally {
    // Lingering queue ioredis handles are killed by --test-force-exit.
  }
});

// ── Types ────────────────────────────────────────────────────────────────────

interface AuthenticatedUser {
  userId: string;
  role: "user" | "seller" | "moderator" | "admin";
  sessionId: string;
}

interface RecordedQuery {
  text: string;
  params: unknown[];
}

interface NotificationInput {
  userId: string;
  title: string;
  body: string;
  eventType?: string;
  actorUserId?: string;
  payload?: Record<string, unknown>;
}

// ── Mock DB factory ──────────────────────────────────────────────────────────
// The route under test issues four query shapes; every other statement gets
// an empty result. Calls are recorded so tests can assert ordering, params
// and "no mutation leaked" on rejection paths.

function createMockDb(options: { caseRow?: Record<string, unknown> | null } = {}) {
  const calls: RecordedQuery[] = [];
  const db = {
    query: async (text: string, params: unknown[] = []) => {
      calls.push({ text, params });

      // getCase — SELECT … FROM support_cases WHERE id = $1
      if (/FROM support_cases/.test(text) && /WHERE id = \$1/.test(text)) {
        const row = options.caseRow ?? null;
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      // appendCaseEvent — INSERT … RETURNING; echo the event row back the
      // way pg would (payload comes back as a parsed jsonb object).
      if (/INSERT INTO support_case_events/.test(text)) {
        const [id, caseId, eventType, actorId, actorRole, payload, isPublic] = params;
        return {
          rows: [
            {
              id,
              case_id: caseId,
              event_type: eventType,
              actor_id: actorId,
              actor_role: actorRole,
              payload: typeof payload === "string" ? JSON.parse(payload) : payload,
              is_public: isPublic,
              created_at: new Date().toISOString(),
            },
          ],
          rowCount: 1,
        };
      }

      // updateCaseState / updateOwnershipState — plain UPDATEs.
      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: (text: string, params?: unknown[]) => db.query(text, params),
      release: () => {},
    }),
  } as unknown as Pool;
  return { db, calls };
}

// ── Test app builder ─────────────────────────────────────────────────────────
// Mirrors the production auth decorator: x-test-user-id populates
// request.authUser exactly as the real JWT middleware would.

async function createTestApp(
  db: Pool,
  options: {
    queueUserNotification?: (input: NotificationInput) => Promise<string | null>;
  } = {},
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.addHook("preHandler", async (request) => {
    const userId = request.headers["x-test-user-id"] as string | undefined;
    if (userId) {
      (request as unknown as { authUser?: AuthenticatedUser }).authUser = {
        userId,
        role: "user",
        sessionId: "test-session",
      };
    }
  });

  registerSupportRoutes({
    app,
    db,
    createApiError: (code: string, message: string): Error =>
      Object.assign(new Error(message), { code, statusCode: 400 }),
    queueUserNotification:
      options.queueUserNotification ?? (async () => "notif_1"),
  });

  await app.ready();
  return app;
}

function authHeaders(userId: string): Record<string, string> {
  return { "x-test-user-id": userId };
}

function supportCaseRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: "case_1",
    conversation_id: "conv_1",
    user_id: "user_owner",
    issue_type: "item_not_received",
    requested_outcome: "refund",
    operational_state: "resolved",
    resolution_disposition: "refund_approved",
    priority: "high",
    risk_flags: [],
    assigned_team: "support",
    assigned_operator_id: "operator_1",
    policy_version_id: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function assertNoMutations(calls: RecordedQuery[]): void {
  assert.ok(
    !calls.some((c) =>
      /INSERT INTO support_case_events|UPDATE support_cases|UPDATE support_conversations/.test(c.text),
    ),
    "a rejected request must not mutate the case or its timeline",
  );
}

// ── Tests ────────────────────────────────────────────────────────────────────

test("accept-resolution: owner accepts a resolved case → 200, closed, public event", async () => {
  const notifications: NotificationInput[] = [];
  const { db, calls } = createMockDb({ caseRow: supportCaseRow() });
  const app = await createTestApp(db, {
    queueUserNotification: async (input) => {
      notifications.push(input);
      return "notif_1";
    },
  });
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/accept-resolution",
      headers: authHeaders("user_owner"),
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true, caseId: "case_1", status: "closed" });

    // Public timeline event recorded the acceptance.
    const eventInsert = calls.find((c) => /INSERT INTO support_case_events/.test(c.text));
    assert.ok(eventInsert, "resolution_accepted event was not appended");
    assert.equal(eventInsert.params[1], "case_1"); // case_id
    assert.equal(eventInsert.params[2], "resolution_accepted"); // event_type
    assert.equal(eventInsert.params[3], "user_owner"); // actor_id
    assert.equal(eventInsert.params[4], "customer"); // actor_role
    assert.equal(eventInsert.params[6], true); // is_public

    // Case transitioned to closed.
    const stateUpdate = calls.find((c) =>
      /UPDATE support_cases[\s\S]*SET operational_state/.test(c.text),
    );
    assert.ok(stateUpdate, "case operational_state was not updated");
    assert.equal(stateUpdate.params[0], "case_1");
    assert.equal(stateUpdate.params[1], "closed");

    // Event is appended before the state transition (contract ordering).
    assert.ok(calls.indexOf(eventInsert) < calls.indexOf(stateUpdate));

    // Linked conversation marked resolved — mirrors the operator path.
    const convUpdate = calls.find((c) =>
      /UPDATE support_conversations[\s\S]*SET ownership_state/.test(c.text),
    );
    assert.ok(convUpdate, "linked conversation ownership was not updated");
    assert.equal(convUpdate.params[0], "conv_1");
    assert.equal(convUpdate.params[1], "resolved");

    // The assigned operator is notified.
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].userId, "operator_1");
    assert.equal(notifications[0].eventType, "support.resolution_accepted");
    assert.equal(notifications[0].actorUserId, "user_owner");
    assert.deepEqual(notifications[0].payload, { caseId: "case_1" });
  } finally {
    await app.close();
  }
});

test("accept-resolution: no linked conversation or assignee → skips both side effects", async () => {
  const notifications: NotificationInput[] = [];
  const { db, calls } = createMockDb({
    caseRow: supportCaseRow({ conversation_id: null, assigned_operator_id: null }),
  });
  const app = await createTestApp(db, {
    queueUserNotification: async (input) => {
      notifications.push(input);
      return "notif_1";
    },
  });
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/accept-resolution",
      headers: authHeaders("user_owner"),
    });

    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.json(), { ok: true, caseId: "case_1", status: "closed" });
    assert.ok(
      !calls.some((c) => /UPDATE support_conversations/.test(c.text)),
      "no linked conversation — ownership update must be skipped",
    );
    assert.equal(notifications.length, 0);
  } finally {
    await app.close();
  }
});

test("accept-resolution: non-owner → 403", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ user_id: "user_owner" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/accept-resolution",
      headers: authHeaders("user_intruder"),
    });

    assert.equal(res.statusCode, 403);
    const body = res.json() as { ok: boolean; error: string; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.error, "Only the case owner can accept a resolution");
    assert.equal(body.code, "CASE_NOT_PERMITTED");
    assertNoMutations(calls);
  } finally {
    await app.close();
  }
});

test("accept-resolution: not yet resolved → 409 CASE_NOT_RESOLVED", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ operational_state: "in_review" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/accept-resolution",
      headers: authHeaders("user_owner"),
    });

    assert.equal(res.statusCode, 409);
    const body = res.json() as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "CASE_NOT_RESOLVED");
    assertNoMutations(calls);
  } finally {
    await app.close();
  }
});

test("accept-resolution: already closed → 409 CASE_CLOSED", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ operational_state: "closed" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/accept-resolution",
      headers: authHeaders("user_owner"),
    });

    assert.equal(res.statusCode, 409);
    const body = res.json() as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "CASE_CLOSED");
    assertNoMutations(calls);
  } finally {
    await app.close();
  }
});

test("accept-resolution: unknown id → 404 CASE_NOT_FOUND", async () => {
  const { db, calls } = createMockDb({ caseRow: null });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_missing/accept-resolution",
      headers: authHeaders("user_owner"),
    });

    assert.equal(res.statusCode, 404);
    const body = res.json() as { ok: boolean; code: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "CASE_NOT_FOUND");
    assertNoMutations(calls);
  } finally {
    await app.close();
  }
});

test("accept-resolution: unauthenticated → 401", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow() });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/accept-resolution",
    });

    assert.equal(res.statusCode, 401);
    assertNoMutations(calls);
  } finally {
    await app.close();
  }
});
