// Co-Own syndicate members privacy projection.
//
// GET /co-own/syndicates and GET /co-own/syndicates/:id are PUBLIC discovery
// routes (index.ts allowlists them). The serialized members[] list carries
// per-member userId and contributionGbp (each member's net commitment) —
// member-only data that must never reach a guest or a non-member. The
// projection replaces it with pool-level aggregates (memberCount,
// totalContributionsGbp) and returns the full list only to the pool's
// organizer or a member of that pool (the owner UI reads it).
//
// These tests pin the projection at the wire: the public JSON must contain
// no userId, no contributionGbp and no member PII, while the organizer and
// members still receive member detail.

import { beforeAll, describe, expect, it } from 'vitest';

import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

import { registerCoOwnSyndicateRoutes } from '../routes/coOwnSyndicates.js';

// ── Fixtures ────────────────────────────────────────────────────────────────

const SYNDICATE_ID = 'syn_1';
const ORGANIZER_ID = 'user_organizer_1';
const MEMBER_ID = 'user_member_1';
const OUTSIDER_ID = 'user_outsider_1';

// Member PII that must never appear in a public payload. (The organizer's
// username is public by contract — organizerUsername and the pool-opened
// note name them — so only the non-organizer member's identity is pinned
// here, plus the structural fields.)
const MEMBER_PII = ['user_member_1', 'alice_member', 'Alice Member', 'https://cdn.test/a2.png', 'synm_2'];

function syndicateRow(): Record<string, unknown> {
  return {
    id: SYNDICATE_ID,
    name: 'Shared instrument pool',
    creator_user_id: ORGANIZER_ID,
    asset_id: 'asset_1',
    member_cap: 8,
    units_target: 4,
    min_contribution_gbp: '10.25',
    max_contribution_gbp: '150.75',
    terms_note: null,
    status: 'open',
    created_at: '2026-11-30T00:00:00.000Z',
    funding_deadline: '2026-12-14T00:00:00.000Z',
    funded_at: null,
    execution_deadline: null,
    funded_price_gbp: null,
    organizer_username: 'organizer_one',
    unit_price_gbp: '250.00',
    asset_is_open: true,
    asset_listing_tier: 'listed',
    asset_available_units: 100,
  };
}

function memberRows(): Array<Record<string, unknown>> {
  return [
    {
      syndicate_id: SYNDICATE_ID,
      id: 'synm_1',
      user_id: ORGANIZER_ID,
      role: 'organizer',
      joined_at: '2026-11-30T00:00:00.000Z',
      username: 'organizer_one',
      display_name: 'Organizer One',
      avatar: 'https://cdn.test/a1.png',
      contribution_gbp: '100.00',
    },
    {
      syndicate_id: SYNDICATE_ID,
      id: 'synm_2',
      user_id: MEMBER_ID,
      role: 'member',
      joined_at: '2026-12-01T00:00:00.000Z',
      username: 'alice_member',
      display_name: 'Alice Member',
      avatar: 'https://cdn.test/a2.png',
      contribution_gbp: '150.00',
    },
  ];
}

function executionRows(): Array<Record<string, unknown>> {
  return [
    {
      syndicate_id: SYNDICATE_ID,
      id: 'sye_1',
      kind: 'note',
      actor_username: 'organizer_one',
      amount_gbp: null,
      units: null,
      note: 'Pool opened by @organizer_one.',
      created_at: '2026-11-30T00:00:00.000Z',
    },
  ];
}

// ── Mock DB ─────────────────────────────────────────────────────────────────
// Answers the read shapes the two public GET routes issue through
// loadSyndicateRow / loadMembers / loadExecutions. Everything else (the
// deadline sweep's candidate query, mutations) gets an empty result.

function createMockDb() {
  const db = {
    query: async (text: string, params: unknown[] = []) => {
      // loadSyndicateRow — detail by id (also used FOR UPDATE by mutations).
      if (/FROM coown_syndicates s\b/.test(text) && /WHERE s\.id = \$1/.test(text)) {
        return { rows: [syndicateRow()], rowCount: 1 };
      }

      // Discovery list — paginated SELECT (no id filter).
      if (/FROM coown_syndicates s\b/.test(text) && /ORDER BY s\.created_at DESC/.test(text)) {
        return { rows: [syndicateRow()], rowCount: 1 };
      }

      // loadMembers — grouped by syndicate_id.
      if (/FROM coown_syndicate_members m\b/.test(text)) {
        return { rows: memberRows(), rowCount: 2 };
      }

      // loadExecutions.
      if (/FROM coown_syndicate_executions e\b/.test(text)) {
        return { rows: executionRows(), rowCount: 1 };
      }

      return { rows: [], rowCount: 0 };
    },
    connect: async () => ({
      query: async (text: string, queryArgs?: unknown[]) => db.query(text, queryArgs),
      release: () => {},
    }),
  } as unknown as Pool;
  return db;
}

// ── Test app ────────────────────────────────────────────────────────────────

interface AuthenticatedUser {
  userId: string;
  role: 'user' | 'seller' | 'moderator' | 'admin';
  sessionId: string;
}

let app: FastifyInstance;

beforeAll(async () => {
  app = Fastify({ logger: false });

  // Mirrors production: the syndicate GETs are public to the consumer
  // preHandler with optional viewer context, so a valid consumer JWT lands
  // here with authUser set and guests arrive without it.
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

  registerCoOwnSyndicateRoutes({
    app,
    db: createMockDb(),
    resolveAuthenticatedUserId: (request: { authUser?: AuthenticatedUser }) => {
      if (!request.authUser) {
        throw Object.assign(new Error('Unauthorized'), { code: 'UNAUTHORIZED', statusCode: 401 });
      }
      return request.authUser.userId;
    },
    ensureUserExists: async () => {},
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code, statusCode: 400 }),
    getApiError: () => null,
    createRuntimeId: (prefix: string) => `${prefix}_test`,
    toJsonString: (value: unknown) => JSON.stringify(value),
    roundTo: (value: number, decimals: number) => {
      const factor = 10 ** decimals;
      return Math.round(value * factor) / factor;
    },
  });

  await app.ready();
});

// ── Assertions ──────────────────────────────────────────────────────────────

function expectPublicProjection(payload: Record<string, unknown>) {
  const json = JSON.stringify(payload);

  // No member identities or per-member financials anywhere in the payload.
  expect(json).not.toContain('userId');
  expect(json).not.toContain('contributionGbp');
  for (const pii of MEMBER_PII) {
    expect(json, `public payload leaks member PII: ${pii}`).not.toContain(pii);
  }

  // The members list is withheld entirely — not emptied (an empty array
  // would falsely report a pool with no members).
  expect('members' in payload).toBe(false);
}

describe('co-own syndicate public projection', () => {
  it('a guest browsing the discovery list gets aggregates only', async () => {
    const response = await app.inject({ method: 'GET', url: '/co-own/syndicates' });
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.ok).toBe(true);
    expect(body.items).toHaveLength(1);

    const item = body.items[0];
    expectPublicProjection(item);
    expect(item.memberCount).toBe(2);
    expect(item.totalContributionsGbp).toBe(250);
    expect(item.status).toBe('open');
  });

  it('a guest reading pool detail gets aggregates only', async () => {
    const response = await app.inject({ method: 'GET', url: `/co-own/syndicates/${SYNDICATE_ID}` });
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.ok).toBe(true);
    expectPublicProjection(body.syndicate);
    expect(body.syndicate.memberCount).toBe(2);
    expect(body.syndicate.totalContributionsGbp).toBe(250);
  });

  it('an authenticated non-member still gets aggregates only', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/co-own/syndicates/${SYNDICATE_ID}`,
      headers: { 'x-test-user-id': OUTSIDER_ID },
    });
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.ok).toBe(true);
    expectPublicProjection(body.syndicate);
    expect(body.syndicate.memberCount).toBe(2);
    expect(body.syndicate.totalContributionsGbp).toBe(250);
  });

  it('a pool member receives the full member detail', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/co-own/syndicates/${SYNDICATE_ID}`,
      headers: { 'x-test-user-id': MEMBER_ID },
    });
    expect(response.statusCode).toBe(200);

    const body = response.json();
    expect(body.ok).toBe(true);
    const syndicate = body.syndicate;

    // Aggregates stay, and the members list is now present with the
    // per-member fields the owner UI reads.
    expect(syndicate.memberCount).toBe(2);
    expect(syndicate.totalContributionsGbp).toBe(250);
    expect(Array.isArray(syndicate.members)).toBe(true);
    expect(syndicate.members).toHaveLength(2);
    expect(syndicate.members[1]).toMatchObject({
      userId: MEMBER_ID,
      username: 'alice_member',
      displayName: 'Alice Member',
      role: 'member',
      contributionGbp: 150,
    });
  });

  it('the pool organizer receives the full member detail', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/co-own/syndicates/${SYNDICATE_ID}`,
      headers: { 'x-test-user-id': ORGANIZER_ID },
    });
    expect(response.statusCode).toBe(200);

    const syndicate = response.json().syndicate;
    expect(Array.isArray(syndicate.members)).toBe(true);
    expect(syndicate.members).toHaveLength(2);
    expect(syndicate.members[0]).toMatchObject({
      userId: ORGANIZER_ID,
      role: 'organizer',
      contributionGbp: 100,
    });
  });

  it('the discovery list applies the same per-pool gate for the viewer', async () => {
    // A member browsing the list sees member detail for their own pool...
    const memberView = await app.inject({
      method: 'GET',
      url: '/co-own/syndicates',
      headers: { 'x-test-user-id': MEMBER_ID },
    });
    expect(memberView.statusCode).toBe(200);
    expect(Array.isArray(memberView.json().items[0].members)).toBe(true);
    expect(memberView.json().items[0].members).toHaveLength(2);

    // ...while a guest sees aggregates for the same pool.
    const guestView = await app.inject({ method: 'GET', url: '/co-own/syndicates' });
    expect(guestView.statusCode).toBe(200);
    expectPublicProjection(guestView.json().items[0]);
  });

  it('the public activity tape still serializes (documented posture)', async () => {
    // The executions feed is the pool's public activity history — it stays
    // on public reads; the members projection is the privacy boundary.
    const response = await app.inject({ method: 'GET', url: '/co-own/syndicates' });
    const item = response.json().items[0];
    expect(Array.isArray(item.executions)).toBe(true);
    expect(item.executions).toHaveLength(1);
    expect(item.executions[0]).toMatchObject({ kind: 'note', note: 'Pool opened by @organizer_one.' });
  });
});