/**
 * Engagement-counter dedupe windows (lib/analyticsDedupe.ts).
 *
 * Locks the server-side anti-inflation semantics for the two public
 * engagement endpoints:
 *
 *   POST /listings/:listingId/view           — interactions insert gated
 *   POST /posters/:posterId/tags/:tagId/click — poster_tags.click_count gated
 *
 * The fake pool implements the atomic claim statement's semantics against
 * an in-memory map (rowCount 1 = counted, rowCount 0 = inside-window
 * dedupe), so the tests exercise the real route logic and only stand in
 * for Postgres. Dialect: node:test, Fastify inject, stubbed Pool — the
 * posters.create.test.ts / reportSafetyBridge.test.ts convention.
 *
 * Redis boundary: neither endpoint publishes realtime, but importing
 * listings.ts transitively imports lib/queues.ts, whose module-level
 * BullMQ queues open a Redis connection at import time (ECONNREFUSED
 * retry handles keep the loop alive without a live Redis — the exact
 * stall the unit runner's --test-force-exit exists for, and the same
 * boundary reportSafetyBridge.test.ts relies on). Run standalone with:
 *   node --import tsx --test --test-force-exit src/routes/engagementDedupe.test.ts
 */
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerPosterRoutes } from './posters.js';
import { registerListingInteractionRoutes } from './listings.js';
import {
  ANALYTICS_DEDUPE_WINDOW_HOURS,
  clientIpBucket,
  viewerDedupeKey,
} from '../lib/analyticsDedupe.js';
import { closeRedisClient } from '../lib/redisClient.js';

// Defensive: neither endpoint publishes realtime, so no Redis client should
// ever be created here — but if an import chain changes, close an existing
// one so the process can exit without a live Redis. (Never call
// getRedisClient() in a test that expects no Redis: it lazily CONNECTS,
// and ECONNREFUSED retry handles keep the test process alive.)
after(() => {
  void closeRedisClient().catch(() => {});
});

// ── Fake pool ─────────────────────────────────────────────────────────────

type FakeState = {
  posterCreator: string | null;
  listing: { seller_id: string; status: string } | null;
  /** Interactions insert rowCount override (simulate unique-index conflict). */
  interactionsInsertRowCount: number;
  /** In-memory analytics_viewer_dedupe: key → last counted epoch ms. */
  dedupe: Map<string, number>;
};

type FakeDb = {
  calls: Array<{ text: string; params: unknown[] }>;
  state: FakeState;
};

function createFakeDb(): FakeDb {
  const state: FakeState = {
    posterCreator: 'creator-1',
    listing: { seller_id: 'seller-1', status: 'active' },
    interactionsInsertRowCount: 1,
    dedupe: new Map(),
  };
  const calls: Array<{ text: string; params: unknown[] }> = [];

  const pool = {
    async query(text: string, params: unknown[] = []) {
      calls.push({ text, params });

      // The atomic window claim from lib/analyticsDedupe.ts.
      if (text.includes('analytics_viewer_dedupe')) {
        assert.ok(text.includes('ON CONFLICT'), 'claim must be conflict-guarded');
        const [viewerKey, subjectType, subjectId, cutoffIso] = params as [string, string, string, string];
        const key = `${viewerKey}|${subjectType}|${subjectId}`;
        const cutoff = Date.parse(cutoffIso as string);
        assert.ok(Number.isFinite(cutoff), 'claim must pass a computed cutoff, not an open window');
        const existing = state.dedupe.get(key);
        if (existing !== undefined && existing >= cutoff) {
          // Inside the window: the DO UPDATE guard rejects — no row out.
          return { rows: [], rowCount: 0 };
        }
        state.dedupe.set(key, Date.now());
        return { rows: [{ viewer_key: viewerKey }], rowCount: 1 };
      }

      if (text.includes('FROM poster_tags t')) {
        return state.posterCreator
          ? { rows: [{ creator_id: state.posterCreator }], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }

      if (text.includes('UPDATE poster_tags')) {
        return { rows: [], rowCount: 1 };
      }

      if (text.includes('FROM listings WHERE id')) {
        return state.listing
          ? { rows: [state.listing], rowCount: 1 }
          : { rows: [], rowCount: 0 };
      }

      if (text.includes('INSERT INTO interactions')) {
        return { rows: [], rowCount: state.interactionsInsertRowCount };
      }

      return { rows: [], rowCount: 0 };
    },
  };

  return { ...pool, calls, state };
}

const dedupeCalls = (db: FakeDb) =>
  db.calls.filter((c) => c.text.includes('analytics_viewer_dedupe'));
const interactionInserts = (db: FakeDb) =>
  db.calls.filter((c) => c.text.includes('INSERT INTO interactions'));
const tagClickUpdates = (db: FakeDb) =>
  db.calls.filter((c) => c.text.includes('UPDATE poster_tags'));

// ── App builders ───────────────────────────────────────────────────────────

const POSTER = 'poster-1';
const TAG = 'poster-1_tag_t1';
const LISTING = 'listing-1';

async function buildPosterApp(db: FakeDb): Promise<FastifyInstance> {
  const app = Fastify();
  registerPosterRoutes({
    app,
    db: db as unknown as Pool,
    resolveAuthenticatedUserId: () => {
      throw new Error('must not be called by the public click endpoint');
    },
  });
  await app.ready();
  return app;
}

async function buildListingsApp(db: FakeDb): Promise<FastifyInstance> {
  const app = Fastify();
  // Optional auth: `x-test-user` acts as that viewer; absent → anonymous.
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) {
      request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
    }
  });
  registerListingInteractionRoutes({
    app,
    db: db as unknown as Pool,
    readDb: db as unknown as Pool,
    optionalAuthenticate: async () => {},
    ensureUserExists: async () => {},
  });
  await app.ready();
  return app;
}

const click = (app: FastifyInstance, remoteAddress: string, headers: Record<string, string> = {}) =>
  app.inject({
    method: 'POST',
    url: `/posters/${POSTER}/tags/${TAG}/click`,
    remoteAddress,
    headers,
  });

const view = (app: FastifyInstance, remoteAddress: string, headers: Record<string, string> = {}) =>
  app.inject({
    method: 'POST',
    url: `/listings/${LISTING}/view`,
    payload: {},
    remoteAddress,
    headers,
  });

// ═══════════════════════════════════════════════════════════════════════════
// Viewer identity derivation (shared with the rate limiter)
// ═══════════════════════════════════════════════════════════════════════════

test('clientIpBucket mirrors the rate-limiter IPv6 /64 bucketing', () => {
  assert.equal(clientIpBucket('203.0.113.9', undefined), '203.0.113.9');
  // /64 prefix kept, interface suffix stripped, lowercased (exact
  // behaviour of the pre-existing rate-limiter keyGenerator).
  assert.equal(
    clientIpBucket('2001:0DB8:1234:5678:abcd:%251', undefined),
    '2001:0db8:1234:5678',
  );
  // x-forwarded-for is honoured (trust-proxy parity), left-most value.
  assert.equal(
    clientIpBucket('10.0.0.1', '198.51.100.4, 70.41.3.18'),
    '198.51.100.4',
  );
});

test('viewerDedupeKey keys authed viewers by user id and hashes anonymous IPs', () => {
  assert.equal(viewerDedupeKey('user-9', '203.0.113.9', undefined), 'user:user-9');
  const anon = viewerDedupeKey(undefined, '203.0.113.9', undefined);
  assert.ok(anon.startsWith('ip:'));
  // The raw IP must never be stored — it is personal data.
  assert.ok(!anon.includes('203.0.113.9'));
  // Same viewer (rotated address inside one /64) → same key.
  assert.equal(
    viewerDedupeKey(undefined, '2001:db8:1234:5678::1', undefined),
    viewerDedupeKey(undefined, '2001:db8:1234:5678::2', undefined),
  );
});

// ═══════════════════════════════════════════════════════════════════════════
// POST /posters/:posterId/tags/:tagId/click
// ═══════════════════════════════════════════════════════════════════════════

test('first anonymous tag click is counted and increments click_count', async () => {
  const db = createFakeDb();
  const app = await buildPosterApp(db);
  const res = await click(app, '203.0.113.9');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  assert.equal(tagClickUpdates(db).length, 1);
  const claim = dedupeCalls(db)[0];
  assert.equal(claim.params[1], 'poster_tag_click');
  assert.equal(claim.params[2], TAG);
});

test('the same IP within the 24h window is deduped and the counter never moves', async () => {
  const db = createFakeDb();
  const app = await buildPosterApp(db);
  const first = await click(app, '203.0.113.9');
  assert.deepEqual(first.json(), { ok: true, recorded: true });
  const second = await click(app, '203.0.113.9');
  assert.deepEqual(second.json(), { ok: true, recorded: false, reason: 'deduped' });
  // One counted event → exactly one counter increment.
  assert.equal(tagClickUpdates(db).length, 1);
  assert.equal(dedupeCalls(db).length, 2);
});

test('the claim uses a 24h fixed-window cutoff, not an open-ended window', async () => {
  const db = createFakeDb();
  const app = await buildPosterApp(db);
  await click(app, '203.0.113.9');
  const cutoff = Date.parse(dedupeCalls(db)[0].params[3] as string);
  const expected = Date.now() - ANALYTICS_DEDUPE_WINDOW_HOURS * 3600_000;
  assert.ok(Math.abs(cutoff - expected) < 60_000, 'cutoff must be ~now minus the 24h window');
});

test('a click after the window expires counts again', async () => {
  const db = createFakeDb();
  const app = await buildPosterApp(db);
  await click(app, '203.0.113.9');
  // Age the anchor past the window.
  const key = [...db.state.dedupe.keys()][0];
  db.state.dedupe.set(key, Date.now() - (ANALYTICS_DEDUPE_WINDOW_HOURS + 1) * 3600_000);
  const res = await click(app, '203.0.113.9');
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  assert.equal(tagClickUpdates(db).length, 2);
});

test('distinct viewers both count — the counter is not collapsed to one', async () => {
  const db = createFakeDb();
  const app = await buildPosterApp(db);
  const a = await click(app, '203.0.113.9');
  const b = await click(app, '198.51.100.4');
  assert.deepEqual(a.json(), { ok: true, recorded: true });
  assert.deepEqual(b.json(), { ok: true, recorded: true });
  assert.equal(tagClickUpdates(db).length, 2);
  assert.equal(db.state.dedupe.size, 2);
});

test('an authed viewer is keyed by user id, so two users behind one IP both count', async () => {
  const db = createFakeDb();
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
  });
  registerPosterRoutes({ app, db: db as unknown as Pool, resolveAuthenticatedUserId: () => { throw new Error('unused'); } });
  await app.ready();

  const u1 = await click(app, '203.0.113.9', { 'x-test-user': 'user-u1' });
  const u2 = await click(app, '203.0.113.9', { 'x-test-user': 'user-u2' });
  assert.deepEqual(u1.json(), { ok: true, recorded: true });
  assert.deepEqual(u2.json(), { ok: true, recorded: true });
  const keys = dedupeCalls(db).map((c) => c.params[0]);
  assert.deepEqual(keys.sort(), ['user:user-u1', 'user:user-u2']);
  assert.equal(tagClickUpdates(db).length, 2);
});

test('the same authed viewer is deduped even if their IP rotates', async () => {
  const db = createFakeDb();
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
  });
  registerPosterRoutes({ app, db: db as unknown as Pool, resolveAuthenticatedUserId: () => { throw new Error('unused'); } });
  await app.ready();

  const first = await click(app, '203.0.113.9', { 'x-test-user': 'user-u1' });
  const second = await click(app, '198.51.100.4', { 'x-test-user': 'user-u1' });
  assert.deepEqual(first.json(), { ok: true, recorded: true });
  assert.deepEqual(second.json(), { ok: true, recorded: false, reason: 'deduped' });
  assert.equal(tagClickUpdates(db).length, 1);
});

test("the poster creator's own click is not demand and does not increment", async () => {
  const db = createFakeDb();
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
  });
  registerPosterRoutes({ app, db: db as unknown as Pool, resolveAuthenticatedUserId: () => { throw new Error('unused'); } });
  await app.ready();

  const res = await click(app, '203.0.113.9', { 'x-test-user': 'creator-1' });
  assert.deepEqual(res.json(), { ok: true, recorded: false, reason: 'self_click' });
  assert.equal(tagClickUpdates(db).length, 0);
  assert.equal(dedupeCalls(db).length, 0);
});

test('an unknown tag is still a 404 with no counter movement', async () => {
  const db = createFakeDb();
  db.state.posterCreator = null;
  const app = await buildPosterApp(db);
  const res = await click(app, '203.0.113.9');
  assert.equal(res.statusCode, 404);
  assert.equal(tagClickUpdates(db).length, 0);
  assert.equal(dedupeCalls(db).length, 0);
});

// ═══════════════════════════════════════════════════════════════════════════
// POST /listings/:listingId/view
// ═══════════════════════════════════════════════════════════════════════════

test('first anonymous view records one interactions row with a NULL user', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const res = await view(app, '203.0.113.9');
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  const inserts = interactionInserts(db);
  assert.equal(inserts.length, 1);
  assert.equal(inserts[0].params[0], null);
  assert.equal(inserts[0].params[2], 'view');
});

test('no unique-per-call idempotency key is fabricated when the client sends none', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  await view(app, '203.0.113.9');
  // The old `view_${id}_${Date.now()}_${random}` default made every insert
  // unique, so the unique index could never dedupe. The key column stays
  // NULL — the server window is the guarantee.
  assert.equal(interactionInserts(db)[0].params[3], null);
});

test('the same viewer within the window is deduped without an interactions row', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const first = await view(app, '203.0.113.9');
  assert.deepEqual(first.json(), { ok: true, recorded: true });
  const second = await view(app, '203.0.113.9');
  assert.deepEqual(second.json(), { ok: true, recorded: false, reason: 'deduped' });
  // The dedupe is real: no second interactions row for seller analytics
  // to double-count.
  assert.equal(interactionInserts(db).length, 1);
});

test('a view after the window expires counts again', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  await view(app, '203.0.113.9');
  const key = [...db.state.dedupe.keys()][0];
  db.state.dedupe.set(key, Date.now() - (ANALYTICS_DEDUPE_WINDOW_HOURS + 1) * 3600_000);
  const res = await view(app, '203.0.113.9');
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  assert.equal(interactionInserts(db).length, 2);
});

test('a distinct viewer counts — aggregate views are not collapsed', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const a = await view(app, '203.0.113.9');
  const b = await view(app, '198.51.100.4');
  assert.deepEqual(a.json(), { ok: true, recorded: true });
  assert.deepEqual(b.json(), { ok: true, recorded: true });
  assert.equal(interactionInserts(db).length, 2);
});

test('an authed viewer is deduped across IP rotation; a second user still counts', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const first = await view(app, '203.0.113.9', { 'x-test-user': 'user-u1' });
  assert.deepEqual(first.json(), { ok: true, recorded: true });
  const rotated = await view(app, '198.51.100.4', { 'x-test-user': 'user-u1' });
  assert.deepEqual(rotated.json(), { ok: true, recorded: false, reason: 'deduped' });
  const other = await view(app, '203.0.113.9', { 'x-test-user': 'user-u2' });
  assert.deepEqual(other.json(), { ok: true, recorded: true });
  assert.equal(interactionInserts(db).length, 2);
});

test('a client-supplied idempotency key passes through to the insert', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const res = await app.inject({
    method: 'POST',
    url: `/listings/${LISTING}/view`,
    payload: { qualified: true, idempotencyKey: 'pdp_session_abc123' },
    remoteAddress: '203.0.113.9',
  });
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  const insert = interactionInserts(db)[0];
  assert.equal(insert.params[2], 'qualified_detail_view');
  assert.equal(insert.params[3], 'pdp_session_abc123');
});

// ── Traffic source capture (migration 407) ─────────────────────────────────
// The view endpoint accepts a client-declared source, validates it against
// the allow-list, and stores NULL for anything unrecognised — an analytics
// column never rejects a write and never guesses an origin.

test('a known traffic source is stored on the interactions row', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const res = await app.inject({
    method: 'POST',
    url: `/listings/${LISTING}/view`,
    payload: { source: 'search' },
    remoteAddress: '203.0.113.9',
  });
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  const insert = interactionInserts(db)[0];
  assert.match(insert.text, /source/, 'the insert must carry the source column');
  assert.equal(insert.params[4], 'search');
});

test('an unrecognised traffic source is stored as NULL — the write is never rejected', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const res = await app.inject({
    method: 'POST',
    url: `/listings/${LISTING}/view`,
    payload: { source: 'tiktok_dance' },
    remoteAddress: '203.0.113.9',
  });
  // The call succeeds and the view counts; only the origin is unknown.
  assert.deepEqual(res.json(), { ok: true, recorded: true });
  assert.equal(interactionInserts(db)[0].params[4], null);
});

test('an absent traffic source stays NULL — the honest unknown, never a default', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  await view(app, '203.0.113.9');
  assert.equal(interactionInserts(db)[0].params[4], null);
});

test('a unique-index conflict on the client key reports deduped, not recorded', async () => {
  const db = createFakeDb();
  // Simulate the ON CONFLICT DO NOTHING path: a retry carrying the same
  // stable client key beats the window but hits the unique index.
  db.state.interactionsInsertRowCount = 0;
  const app = await buildListingsApp(db);
  const res = await view(app, '203.0.113.9');
  assert.deepEqual(res.json(), { ok: true, recorded: false, reason: 'deduped' });
});

test('a seller viewing their own listing is skipped before any claim', async () => {
  const db = createFakeDb();
  const app = await buildListingsApp(db);
  const res = await view(app, '203.0.113.9', { 'x-test-user': 'seller-1' });
  assert.deepEqual(res.json(), { ok: true, recorded: false, reason: 'self_view' });
  assert.equal(dedupeCalls(db).length, 0);
  assert.equal(interactionInserts(db).length, 0);
});