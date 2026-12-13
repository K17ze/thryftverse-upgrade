// /ops/support/* operator authorization — the module is an operator surface
// (customer support case PII, customer replies, assignment, resolution with
// refund dispositions, S4 action approval) and every route used to gate only
// on a logged-in consumer userId. The fix gates the whole module on the
// workforce identity plane: a workforce JWT (audience "thryftverse-ops")
// plus a deny-by-default grant check through the real policy engine
// (lib/opsPolicy.ts), mirroring routes/opsConsole.ts.
//
// These tests exercise the REAL authorize()/recordAuthzDecision() path
// against a fake DB — only the workforce token seam (resolveWorkforceToken)
// is mocked, so deny-by-default (no grant → deny) is verified for real, not
// stubbed into passing.

import { beforeEach, describe, expect, it, vi } from 'vitest';

import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

// The only mocked seam: workforce token resolution. Everything downstream
// (policy engine, decision recording, route handlers, support services)
// runs for real against the fake Pool below.
const workforce = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('../lib/workforceAuth.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/workforceAuth.js')>();
  return {
    ...actual,
    resolveWorkforceToken: workforce.resolve,
  };
});

import { registerOperatorSupportRoutes } from '../routes/operatorSupport.js';

// ── Fixtures ────────────────────────────────────────────────────────────────

const OPERATOR_PRINCIPAL_ID = 'wfp_support_op_1';
const WORKFORCE_TOKEN_VALUE = 'wft_operator_token';

interface WorkforceTokenFixture {
  principal: {
    id: string;
    idpSubject: string;
    displayName: string;
    email: string;
    team: string;
    region: string;
    legalEntity: string;
    jurisdiction: string | null;
    employmentStatus: string;
    isServiceIdentity: boolean;
    authAssuranceLevel: number;
    managedDeviceId: string | null;
    trainingFlags: Record<string, unknown>;
    riskScore: number;
    dormantSince: string | null;
    disabledAt: string | null;
  };
  session: {
    id: string;
    principalId: string;
    deviceId: string | null;
    devicePosture: Record<string, unknown>;
    networkZone: string;
    sourceIp: string | null;
    authAssurance: number;
    stepUpAt: string | null;
    stepUpReason: string | null;
    riskScore: number;
    idleExpiresAt: string;
    absoluteExpiresAt: string;
    revokedAt: string | null;
    lastSeenAt: string;
  };
  permissions: string[];
  grants: Array<{ permission: string; scope: Record<string, unknown>; expiresAt: string }>;
}

function operatorToken(permissions: string[]): WorkforceTokenFixture {
  return {
    principal: {
      id: OPERATOR_PRINCIPAL_ID,
      idpSubject: 'idp-sub-1',
      displayName: 'Support Operator',
      email: 'operator@thryftverse.test',
      team: 'support',
      region: 'emea',
      legalEntity: 'thryftverse-ltd',
      jurisdiction: 'GB',
      employmentStatus: 'active',
      isServiceIdentity: false,
      authAssuranceLevel: 2,
      managedDeviceId: 'mdm-1',
      trainingFlags: {},
      riskScore: 0,
      dormantSince: null,
      disabledAt: null,
    },
    session: {
      id: 'wfs_1',
      principalId: OPERATOR_PRINCIPAL_ID,
      deviceId: 'mdm-1',
      devicePosture: {},
      networkZone: 'managed',
      sourceIp: '10.0.0.1',
      authAssurance: 2,
      stepUpAt: null,
      stepUpReason: null,
      riskScore: 0,
      idleExpiresAt: '2099-01-01T00:00:00.000Z',
      absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
      revokedAt: null,
      lastSeenAt: '2026-12-13T00:00:00.000Z',
    },
    permissions,
    grants: permissions.map((permission) => ({
      permission,
      scope: {},
      expiresAt: '2099-01-01T00:00:00.000Z',
    })),
  };
}

function caseRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'case_1',
    conversation_id: 'conv_1',
    user_id: 'user_customer_1',
    issue_type: 'item_not_received',
    requested_outcome: 'refund',
    operational_state: 'triaged',
    resolution_disposition: null,
    priority: 'high',
    risk_flags: [],
    assigned_team: 'payments',
    assigned_operator_id: null,
    policy_version_id: null,
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function conversationRow(): Record<string, unknown> {
  return {
    id: 'conv_1',
    user_id: 'user_customer_1',
    context_kind: 'general',
    context_id: null,
    ownership_state: 'ai_active',
    title: 'Missing item',
    locale: 'en-GB',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
  };
}

function proposalRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'act_1',
    conversation_id: 'conv_1',
    case_id: 'case_1',
    run_id: 'run_1',
    tool_name: 'refund_order',
    canonical_arguments: {},
    arguments_hash: 'hash_1',
    target_type: 'order',
    target_id: 'order_1',
    consequence_summary: 'Refunds the order',
    policy_decision_id: null,
    resource_version: 'v1',
    expires_at: '2099-01-01T00:00:00.000Z',
    state: 'proposed',
    created_at: '2026-12-01T00:00:00.000Z',
    updated_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

// ── Mock DB ─────────────────────────────────────────────────────────────────
// Answers the query shapes the ten handlers and their support services issue;
// everything else gets an empty result. Calls are recorded so tests can
// assert the stamped operator identity.

interface RecordedQuery {
  text: string;
  params: unknown[];
}

function createMockDb() {
  const calls: RecordedQuery[] = [];
  const db = {
    query: async (text: string, params: unknown[] = []) => {
      calls.push({ text, params });

      // opsPolicy.loadPermissionMeta — the deny-by-default engine reads the
      // permission catalogue. Only the three support actions exist here.
      if (/FROM workforce_permissions/.test(text)) {
        return {
          rows: [
            { action: 'cases.read', risk_tier: 'standard', requires_step_up: false, requires_approval: false, requires_separation_of_duty: false },
            { action: 'cases.assign', risk_tier: 'standard', requires_step_up: false, requires_approval: false, requires_separation_of_duty: false },
            { action: 'cases.decide', risk_tier: 'elevated', requires_step_up: false, requires_approval: false, requires_separation_of_duty: false },
          ],
          rowCount: 3,
        };
      }

      // opsPolicy.recordAuthzDecision — audit sink; swallow.
      if (/INSERT INTO authorization_decisions/.test(text)) {
        return { rows: [], rowCount: 0 };
      }

      // getCase — SELECT … FROM support_cases WHERE id = $1
      if (/FROM support_cases/.test(text) && /WHERE id = \$1/.test(text)) {
        return { rows: [caseRow()], rowCount: 1 };
      }

      // cases list route — the paginated SELECT (no WHERE id filter).
      if (/FROM support_cases/.test(text) && /ORDER BY created_at DESC/.test(text)) {
        return { rows: [caseRow()], rowCount: 1 };
      }

      // queues route — distinct teams, unassigned count, SLA summary CTE.
      if (/SELECT DISTINCT assigned_team/.test(text)) {
        return { rows: [{ assigned_team: 'payments' }], rowCount: 1 };
      }
      if (/COUNT\(\*\)::TEXT AS count FROM support_cases WHERE assigned_team IS NULL/.test(text)) {
        return { rows: [{ count: '3' }], rowCount: 1 };
      }
      if (/FROM support_sla_records/.test(text)) {
        return {
          rows: [{
            total_cases: '1',
            breached_count: '0',
            at_risk_count: '0',
            paused_count: '0',
            active_count: '1',
            awaiting_first_response: '0',
          }],
          rowCount: 1,
        };
      }

      // appendCaseEvent (RETURNING) / appendActionCaseEvent (no RETURNING).
      if (/INSERT INTO support_case_events/.test(text)) {
        const [id, caseId, eventType, actorId, actorRole, payload, isPublic] = params;
        return {
          rows: [{
            id,
            case_id: caseId,
            event_type: eventType,
            actor_id: actorId,
            actor_role: actorRole,
            payload: typeof payload === 'string' ? JSON.parse(payload) : payload,
            is_public: isPublic,
            created_at: '2026-12-13T00:00:00.000Z',
          }],
          rowCount: 1,
        };
      }

      // Audit route — the case's full event history.
      if (/FROM support_case_events/.test(text)) {
        return {
          rows: [{
            id: 'cevt_1',
            case_id: 'case_1',
            event_type: 'case_created',
            actor_id: 'user_customer_1',
            actor_role: 'customer',
            payload: {},
            is_public: true,
            created_at: '2026-12-01T00:00:00.000Z',
          }],
          rowCount: 1,
        };
      }

      // getActionProposal / confirm / reject.
      if (/FROM support_action_proposals WHERE id = \$1/.test(text)) {
        return { rows: [proposalRow()], rowCount: 1 };
      }
      if (/UPDATE support_action_proposals/.test(text) && /RETURNING/.test(text)) {
        return { rows: [proposalRow({ state: 'confirmed' })], rowCount: 1 };
      }

      // getConversation (reply route).
      if (/FROM support_conversations/.test(text)) {
        return { rows: [conversationRow()], rowCount: 1 };
      }

      // appendMessage — the CTE INSERT … RETURNING (plaintext fallback: the
      // key service is unreachable in tests and appendMessage degrades).
      if (/INSERT INTO support_messages/.test(text)) {
        const [id, conversationId, authorId, authorRole, body] = params;
        return {
          rows: [{
            id,
            conversation_id: conversationId,
            author_id: authorId,
            author_role: authorRole,
            body,
            body_ciphertext: null,
            key_version: null,
            citations: [],
            metadata: {},
            created_at: '2026-12-13T00:00:00.000Z',
          }],
          rowCount: 1,
        };
      }

      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: (text: string, params?: unknown[]) => db.query(text, params),
      release: () => {},
    }),
  } as unknown as Pool;
  return { db, calls };
}

// ── Test app ────────────────────────────────────────────────────────────────

interface AuthenticatedUser {
  userId: string;
  role: 'user' | 'seller' | 'moderator' | 'admin';
  sessionId: string;
}

async function createTestApp(db: Pool): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  // Mirrors production for these routes: index.ts exempts /ops/support/ from
  // the consumer preHandler (workforce identity plane, same posture as
  // /ops/v1/), so a valid consumer JWT still arrives here with authUser set —
  // the module's own workforce guard is the only auth on the route.
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user-id'] as string | undefined;
    if (userId) {
      (request as unknown as { authUser?: AuthenticatedUser }).authUser = {
        userId,
        role: 'user',
        sessionId: 'test-session',
      };
    }
  });

  registerOperatorSupportRoutes({
    app,
    db,
    createApiError: (code: string, message: string): Error =>
      Object.assign(new Error(message), { code, statusCode: 400 }),
    queueUserNotification: async () => 'notif_1',
  });

  await app.ready();
  return app;
}

// ── The full operator surface ───────────────────────────────────────────────

const SUPPORT_ROUTES: Array<{
  name: string;
  method: 'get' | 'post';
  path: string;
  action: string;
  body?: Record<string, unknown>;
}> = [
  { name: 'queues', method: 'get', path: '/ops/support/queues', action: 'cases.read' },
  { name: 'cases list', method: 'get', path: '/ops/support/cases', action: 'cases.read' },
  { name: 'assign', method: 'post', path: '/ops/support/cases/case_1/assign', action: 'cases.assign', body: {} },
  { name: 'reply', method: 'post', path: '/ops/support/cases/case_1/reply', action: 'cases.decide', body: { body: 'Thanks for waiting — looking into this now.' } },
  { name: 'note', method: 'post', path: '/ops/support/cases/case_1/note', action: 'cases.read', body: { body: 'Internal note for the audit trail.' } },
  { name: 'request-information', method: 'post', path: '/ops/support/cases/case_1/request-information', action: 'cases.decide', body: { message: 'Please attach the courier receipt.' } },
  { name: 'resolve', method: 'post', path: '/ops/support/cases/case_1/resolve', action: 'cases.decide', body: { disposition: 'refund_approved', summary: 'Refund issued.' } },
  { name: 'action approve', method: 'post', path: '/ops/support/actions/act_1/approve', action: 'cases.decide', body: {} },
  { name: 'action reject', method: 'post', path: '/ops/support/actions/act_1/reject', action: 'cases.decide', body: {} },
  { name: 'audit', method: 'get', path: '/ops/support/audit/case_1', action: 'cases.read' },
];

const ALL_OPERATOR_PERMISSIONS = ['cases.read', 'cases.assign', 'cases.decide'];

describe('/ops/support operator authorization', () => {
  let app: FastifyInstance;
  let calls: RecordedQuery[];

  beforeEach(async () => {
    workforce.resolve.mockReset();
    // Default: no workforce token resolves — every request is a consumer or
    // anonymous. Individual tests opt a request in to the operator plane.
    workforce.resolve.mockResolvedValue(null);
    const mock = createMockDb();
    calls = mock.calls;
    app = await createTestApp(mock.db);
  });

  function operatorHeaders(permissions: string[] = ALL_OPERATOR_PERMISSIONS) {
    workforce.resolve.mockImplementation(async (token: string) =>
      token === WORKFORCE_TOKEN_VALUE ? operatorToken(permissions) : null,
    );
    return { authorization: `Bearer ${WORKFORCE_TOKEN_VALUE}` };
  }

  function consumerHeaders() {
    return { 'x-test-user-id': 'user_consumer_1' };
  }

  async function inject(route: (typeof SUPPORT_ROUTES)[number], headers: Record<string, string>) {
    const response = await app.inject({
      method: route.method,
      url: route.path,
      headers,
      ...(route.body !== undefined ? { payload: route.body } : {}),
    });
    return response;
  }

  it('rejects anonymous requests with 401 on every route', async () => {
    for (const route of SUPPORT_ROUTES) {
      const response = await inject(route, {});
      expect(response.statusCode, route.name).toBe(401);
      expect(response.json(), route.name).toMatchObject({
        ok: false,
        code: 'UNAUTHORIZED',
      });
    }
  });

  it('rejects an authenticated consumer with 403 on every route — consumers are not operators', async () => {
    for (const route of SUPPORT_ROUTES) {
      const response = await inject(route, consumerHeaders());
      expect(response.statusCode, route.name).toBe(403);
      expect(response.json(), route.name).toMatchObject({
        ok: false,
        code: 'OPERATOR_ROLE_REQUIRED',
      });
    }
  });

  it('denies a workforce principal with no grants — deny-by-default, 403', async () => {
    const headers = operatorHeaders([]);
    for (const route of SUPPORT_ROUTES) {
      const response = await inject(route, headers);
      expect(response.statusCode, route.name).toBe(403);
      expect(response.json(), route.name).toMatchObject({
        ok: false,
        code: 'OPERATOR_PERMISSION_DENIED',
      });
    }
  });

  it('enforces per-route permissions: cases.read alone cannot decide or assign', async () => {
    const headers = operatorHeaders(['cases.read']);

    const queues = await inject(SUPPORT_ROUTES.find((r) => r.name === 'queues')!, headers);
    expect(queues.statusCode).toBe(200);
    expect(queues.json()).toMatchObject({ ok: true });

    const reply = await inject(SUPPORT_ROUTES.find((r) => r.name === 'reply')!, headers);
    expect(reply.statusCode).toBe(403);
    expect(reply.json()).toMatchObject({ ok: false, code: 'OPERATOR_PERMISSION_DENIED' });

    const assign = await inject(SUPPORT_ROUTES.find((r) => r.name === 'assign')!, headers);
    expect(assign.statusCode).toBe(403);
    expect(assign.json()).toMatchObject({ ok: false, code: 'OPERATOR_PERMISSION_DENIED' });
  });

  it('admits an authorized support operator on every route', async () => {
    const headers = operatorHeaders();
    for (const route of SUPPORT_ROUTES) {
      const response = await inject(route, headers);
      expect(response.statusCode, route.name).toBeLessThan(300);
      expect(response.json(), route.name).toMatchObject({ ok: true });
    }
  });

  it('stamps the workforce principal id as the operator — never the consumer userId', async () => {
    const headers = operatorHeaders();
    const response = await inject(SUPPORT_ROUTES.find((r) => r.name === 'reply')!, headers);
    expect(response.statusCode).toBe(201);

    // The reply is appended to the conversation thread authored by the
    // workforce principal, and the public case event names that principal.
    const messageInsert = calls.find((c) => /INSERT INTO support_messages/.test(c.text));
    expect(messageInsert).toBeDefined();
    expect(messageInsert!.params[2]).toBe(OPERATOR_PRINCIPAL_ID);

    const eventInsert = calls.find((c) => /INSERT INTO support_case_events/.test(c.text));
    expect(eventInsert).toBeDefined();
    expect(eventInsert!.params[3]).toBe(OPERATOR_PRINCIPAL_ID);
    expect(eventInsert!.params[4]).toBe('operator');

    // A consumer identity never reaches the handler bodies on this plane.
    expect(JSON.stringify(response.json())).not.toContain('user_consumer_1');
  });

  it('records the authorization decision for monitoring (deny path included)', async () => {
    // Consumer (denied at the token seam — no decision row expected), then
    // an ungranted workforce principal (denied by policy — decision row).
    await inject(SUPPORT_ROUTES.find((r) => r.name === 'queues')!, consumerHeaders());
    expect(calls.filter((c) => /INSERT INTO authorization_decisions/.test(c.text))).toHaveLength(0);

    await inject(SUPPORT_ROUTES.find((r) => r.name === 'queues')!, operatorHeaders([]));
    const decisions = calls.filter((c) => /INSERT INTO authorization_decisions/.test(c.text));
    expect(decisions).toHaveLength(1);
    expect(decisions[0].params).toContain('deny');
  });
});