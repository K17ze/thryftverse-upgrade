import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, PoolClient, QueryResult, QueryResultRow } from 'pg';
import { registerUserRoutes } from './users.js';

const ME = 'user-wishlist-test';
const LISTING = 'listing-wishlist-test';

function fakeDb() {
  const revisions = new Map<string, { revision: bigint; versioned: boolean }>();
  const present = new Set<string>();
  const calls: string[] = [];
  const query = async <T extends QueryResultRow = QueryResultRow>(text: string, params: unknown[] = []) => {
    calls.push(text);
    const key = `${params[0]}:${params[1]}`;
    let rows: unknown[] = [];
    let rowCount = 0;
    if (/pg_advisory_xact_lock/i.test(text) || /^(BEGIN|COMMIT|ROLLBACK)$/i.test(text.trim())) {
      // Transaction and lock statements are captured to assert serialization.
    } else if (/SELECT id FROM listings/i.test(text)) {
      rows = [{ id: String(params[0]) }]; rowCount = 1;
    } else if (/INSERT INTO user_wishlist_revisions/i.test(text)) {
      if (!revisions.has(key)) revisions.set(key, { revision: 0n, versioned: false });
    } else if (/SELECT versioned FROM user_wishlist_revisions/i.test(text)) {
      const state = revisions.get(key);
      rows = state ? [{ versioned: state.versioned }] : [];
      rowCount = rows.length;
    } else if (/SELECT \$2::text AS listing_id/i.test(text)) {
      const state = revisions.get(key);
      rows = [{ listing_id: String(params[1]), revision: String(state?.revision ?? 0n), versioned: state?.versioned ?? false, present: present.has(key) }]; rowCount = 1;
    } else if (/INSERT INTO user_saved_listings/i.test(text)) {
      present.add(key);
    } else if (/DELETE FROM user_saved_listings/i.test(text)) {
      present.delete(key);
    } else if (/UPDATE user_wishlist_revisions/i.test(text)) {
      const state = revisions.get(key)!;
      state.revision += 1n;
      state.versioned = true;
      rows = [{ revision: String(state.revision) }]; rowCount = 1;
    } else if (/SELECT listing_id FROM user_saved_listings/i.test(text)) {
      rows = [...present].filter((entry) => entry.startsWith(`${params[0]}:`)).map((entry) => ({ listing_id: entry.slice(String(params[0]).length + 1) }));
      rowCount = rows.length;
    }
    return { rows, rowCount } as unknown as QueryResult<T>;
  };
  const client = { query, release() {} } as unknown as PoolClient;
  const pool = { query, connect: async () => client };
  return { pool: pool as unknown as Pool, calls };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    request.authUser = { userId: ME, role: 'user', sessionId: 'wishlist-test' } as never;
  });
  registerUserRoutes({
    app,
    db: db.pool,
    readDb: db.pool,
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? ME,
    ensureUserExists: async () => {},
    toProfilePayload: (row) => ({ id: row.id }),
    toPublicProfilePayload: (row) => ({ id: row.id }),
    queueUserNotification: async () => null,
  });
  await app.ready();
  return { app, ...db };
}

const auth = { authorization: 'Bearer test' };
const itemPath = `/users/me/wishlist/items/${LISTING}`;

test('wishlist revision starts at zero, advances on no-op versioned writes, and returns stale state', async () => {
  const { app, calls } = await buildApp();
  try {
    const initial = await app.inject({ method: 'GET', url: itemPath, headers: auth });
    assert.deepEqual(initial.json(), { ok: true, listingId: LISTING, present: false, revision: '0' });

    const add = await app.inject({ method: 'PUT', url: itemPath, headers: auth, payload: { present: true, expectedRevision: '0' } });
    assert.deepEqual(add.json(), { ok: true, listingId: LISTING, present: true, revision: '1' });

    const noOp = await app.inject({ method: 'PUT', url: itemPath, headers: auth, payload: { present: true, expectedRevision: '1' } });
    assert.deepEqual(noOp.json(), { ok: true, listingId: LISTING, present: true, revision: '2' });

    const stale = await app.inject({ method: 'PUT', url: itemPath, headers: auth, payload: { present: false, expectedRevision: '1' } });
    assert.equal(stale.statusCode, 409);
    assert.deepEqual(stale.json(), {
      ok: false, code: 'WISHLIST_CONFLICT',
      item: { listingId: LISTING, present: true, revision: '2' },
      error: 'This wishlist item changed elsewhere. Refresh it before saving again.',
    });
    assert.ok(calls.some((sql) => /pg_advisory_xact_lock/i.test(sql)));
  } finally {
    await app.close();
  }
});

test('legacy wishlist writes work before versioning and are fenced afterward', async () => {
  const { app } = await buildApp();
  try {
    const legacy = (action: 'add' | 'remove') => app.inject({
      method: 'POST', url: '/users/me/wishlist', headers: auth,
      payload: { listingId: LISTING, action },
    });
    assert.equal((await legacy('add')).statusCode, 200);
    assert.equal((await app.inject({ method: 'PUT', url: itemPath, headers: auth, payload: { present: true, expectedRevision: '0' } })).statusCode, 200);
    const fenced = await legacy('remove');
    assert.equal(fenced.statusCode, 409);
    assert.equal(fenced.json().code, 'WISHLIST_VERSION_REQUIRED');
    const savedBookmark = await app.inject({
      method: 'POST', url: '/users/me/saved', headers: auth,
      payload: { listingId: LISTING, action: 'add' },
    });
    assert.equal(savedBookmark.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('a newer remove fences an older add even when the item was already absent', async () => {
  const { app } = await buildApp();
  try {
    const put = (present: boolean) => app.inject({
      method: 'PUT', url: itemPath, headers: auth, payload: { present, expectedRevision: '0' },
    });
    const newer = await put(false);
    assert.deepEqual(newer.json(), { ok: true, listingId: LISTING, present: false, revision: '1' });
    const delayed = await put(true);
    assert.equal(delayed.statusCode, 409);
    assert.deepEqual(delayed.json().item, { listingId: LISTING, present: false, revision: '1' });
    const membership = await app.inject({ method: 'GET', url: itemPath, headers: auth });
    assert.deepEqual(membership.json(), { ok: true, listingId: LISTING, present: false, revision: '1' });
  } finally {
    await app.close();
  }
});

test('revision input must be a canonical decimal within PostgreSQL bigint range', async () => {
  const { app } = await buildApp();
  try {
    for (const expectedRevision of ['-1', '01', '1.5', '9223372036854775808']) {
      const res = await app.inject({ method: 'PUT', url: itemPath, headers: auth, payload: { present: true, expectedRevision } });
      assert.equal(res.statusCode, 400, expectedRevision);
    }
  } finally {
    await app.close();
  }
});
