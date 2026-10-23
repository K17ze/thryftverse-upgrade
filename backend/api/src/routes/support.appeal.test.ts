// POST /support/cases/:id/appeal — customer-facing appeal path.
//
// An appeal is a reopen, not a note. The ops desk lists cases by
// `operational_state` (routes/operatorSupport.ts), and the SLA breach sweep
// skips `resolved`/`closed` (support/slaService.ts), so an appeal that only
// appended an `appeal_requested` event left the case terminal and invisible to
// the only queue that exists — while the customer was already shown "Appeal
// submitted". caseStateMachine.ts declares the transition for exactly this
// reason (`closed: ['triaged', 'queued']`); these tests pin the route to it.
//
// Harness mirrors support.acceptResolution.test.ts (Fastify + mock Pool). The
// registrar is imported lazily: routes/support.ts → lib/queues.js owns eagerly
// reconnecting ioredis clients that are not exported, so the event loop cannot
// drain on its own. The runner's --test-force-exit releases the process once
// results are reported — do NOT process.exit() here.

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

const SLA_POLICY_ROW = {
  id: "policy_1",
  name: "Standard dispute",
  issue_type: "item_not_received",
  priority: "high",
  first_response_seconds: 3600,
  next_response_seconds: 7200,
  resolution_seconds: 86400,
  is_active: true,
};

// ── Mock DB factory ──────────────────────────────────────────────────────────
// The appeal path issues: getCaseForUser (SELECT support_cases WHERE id = $1),
// appendCaseEvent (INSERT support_case_events), updateCaseState (UPDATE
// support_cases), then the SLA re-arm — getCaseMeta (the same case SELECT),
// resolveSlaPolicy (SELECT support_sla_policies), createSlaRecord (INSERT
// support_sla_records … ON CONFLICT … RETURNING). Everything else gets an empty
// result. Calls are recorded so a rejection path can be proven not to mutate.

function createMockDb(
  options: { caseRow?: Record<string, unknown> | null; slaPolicyRow?: Record<string, unknown> | null } = {},
) {
  const calls: RecordedQuery[] = [];
  const policyRow = options.slaPolicyRow === undefined ? SLA_POLICY_ROW : options.slaPolicyRow;

  const db = {
    query: async (text: string, params: unknown[] = []) => {
      calls.push({ text, params });

      // The SLA upsert must come first: its RETURNING row is read back by
      // serializeSlaRecord, so an empty result would throw rather than assert.
      if (/INSERT INTO support_sla_records/.test(text)) {
        const [id, caseId, policyId, firstDue, nextDue, resolutionDue] = params;
        return {
          rows: [
            {
              id,
              case_id: caseId,
              policy_id: policyId,
              first_response_due_at: firstDue,
              next_response_due_at: nextDue,
              resolution_due_at: resolutionDue,
              paused_reason: null,
              paused_at: null,
              breached_at: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            },
          ],
          rowCount: 1,
        };
      }

      // getCase / getCaseMeta — SELECT … FROM support_cases WHERE id = $1
      // getCaseForUser adds `AND user_id = $2`, and that predicate is the whole
      // ownership check, so the mock has to apply it rather than hand the row
      // back to any caller.
      if (/FROM support_cases/.test(text) && /WHERE id = \$1/.test(text)) {
        let row = options.caseRow ?? null;
        if (row && /AND user_id = \$2/.test(text) && params[1] !== row.user_id) {
          row = null;
        }
        return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
      }

      // resolveSlaPolicy / the policy lookup inside createSlaRecord.
      if (/FROM support_sla_policies/.test(text)) {
        return { rows: policyRow ? [policyRow] : [], rowCount: policyRow ? 1 : 0 };
      }

      // appendCaseEvent — INSERT … RETURNING; echo the event row back the way
      // pg would (payload comes back as a parsed jsonb object).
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
    queueUserNotification: options.queueUserNotification ?? (async () => "notif_1"),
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
    operational_state: "closed",
    resolution_disposition: "refund_denied",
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

const stateUpdateOf = (calls: RecordedQuery[]) =>
  calls.find((c) => /UPDATE support_cases[\s\S]*SET operational_state/.test(c.text));

// ── Tests ────────────────────────────────────────────────────────────────────

test("appeal: a closed case leaves the terminal state and re-enters the ops queue", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ operational_state: "closed" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/appeal",
      headers: authHeaders("user_owner"),
      payload: { reason: "The refund was denied but the item never arrived." },
    });

    assert.equal(res.statusCode, 201);

    const eventInsert = calls.find((c) => /INSERT INTO support_case_events/.test(c.text));
    assert.ok(eventInsert, "appeal_requested event was not appended");
    assert.equal(eventInsert.params[1], "case_1");
    assert.equal(eventInsert.params[2], "appeal_requested");
    assert.equal(eventInsert.params[3], "user_owner");
    assert.equal(eventInsert.params[4], "customer");

    // The defect: without this UPDATE the case stays closed, the ops desk
    // (which lists by operational_state) never sees it, and the customer is
    // left in a read-only case that promises a review.
    const stateUpdate = stateUpdateOf(calls);
    assert.ok(stateUpdate, "an appeal must move the case out of its terminal state");
    assert.equal(stateUpdate.params[0], "case_1");
    assert.equal(stateUpdate.params[1], "queued");

    // The event is recorded before the state changes, so the timeline and the
    // queue can never disagree about whether the appeal happened.
    assert.ok(calls.indexOf(eventInsert) < calls.indexOf(stateUpdate));
  } finally {
    await app.close();
  }
});

test("appeal: a closed case re-arms the SLA clock", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ operational_state: "closed" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/appeal",
      headers: authHeaders("user_owner"),
      payload: { reason: "Please look again." },
    });

    assert.equal(res.statusCode, 201);

    // The breach sweep excludes resolved/closed cases, so a reopened case with
    // no record would be monitored by nothing.
    const slaInsert = calls.find((c) => /INSERT INTO support_sla_records/.test(c.text));
    assert.ok(slaInsert, "an appeal must re-arm a response deadline");
    assert.equal(slaInsert.params[1], "case_1");
    assert.match(slaInsert.text, /ON CONFLICT \(case_id\) DO UPDATE/);
    // A fresh deadline must clear a previously recorded breach.
    assert.match(slaInsert.text, /breached_at = NULL/);
  } finally {
    await app.close();
  }
});

test("appeal: the assigned operator is told the case came back", async () => {
  const notifications: NotificationInput[] = [];
  const { db } = createMockDb({ caseRow: supportCaseRow({ operational_state: "closed" }) });
  const app = await createTestApp(db, {
    queueUserNotification: async (input) => {
      notifications.push(input);
      return "notif_1";
    },
  });
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/appeal",
      headers: authHeaders("user_owner"),
      payload: { reason: "Please look again." },
    });

    assert.equal(res.statusCode, 201);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].userId, "operator_1");
    assert.equal(notifications[0].eventType, "support.appeal_requested");
    assert.equal(notifications[0].actorUserId, "user_owner");
  } finally {
    await app.close();
  }
});

test("appeal: a case that is still active is refused, and nothing is mutated", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ operational_state: "queued" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/appeal",
      headers: authHeaders("user_owner"),
      payload: { reason: "Please look again." },
    });

    assert.equal(res.statusCode, 409);
    assert.equal(res.json().code, "CASE_NOT_APPEALABLE");
    assert.ok(
      !calls.some((c) =>
        /INSERT INTO support_case_events|UPDATE support_cases|INSERT INTO support_sla_records/.test(
          c.text,
        ),
      ),
      "a refused appeal must not mutate the case, its timeline or its SLA",
    );
  } finally {
    await app.close();
  }
});

test("appeal: a case owned by somebody else is not found and is not mutated", async () => {
  const { db, calls } = createMockDb({ caseRow: supportCaseRow({ user_id: "user_other" }) });
  const app = await createTestApp(db);
  try {
    const res = await app.inject({
      method: "POST",
      url: "/support/cases/case_1/appeal",
      headers: authHeaders("user_owner"),
      payload: { reason: "Please look again." },
    });

    assert.equal(res.statusCode, 404);
    assert.equal(stateUpdateOf(calls), undefined);
  } finally {
    await app.close();
  }
});
