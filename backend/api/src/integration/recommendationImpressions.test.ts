import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import { Pool } from 'pg';
import type { Redis } from 'ioredis';
import { registerRecommendationRoutes } from '../routes/recommendations.js';

const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

test('viewability persists timestamps, never regresses, and isolates users and serves', {
  skip: process.env.RUN_INTEGRATION_TESTS !== 'true' || !databaseUrl,
}, async () => {
  // A single real connection keeps the temporary fixture table scoped to this
  // test, shadowing the application table without changing persisted records.
  const db = new Pool({ connectionString: databaseUrl, max: 1 });
  const app = Fastify();
  try {
    await db.query(`CREATE TEMP TABLE recommendation_impressions (
      request_id text, user_id text, listing_id text, status text,
      rendered_at timestamptz, viewable_at timestamptz, viewability numeric
    )`);
    await db.query(`INSERT INTO recommendation_impressions
      (request_id, user_id, listing_id, status) VALUES
      ('request-1', 'owner-1', 'listing-1', 'served'),
      ('request-1', 'owner-2', 'listing-1', 'served'),
      ('request-2', 'owner-1', 'listing-1', 'served')`);
    registerRecommendationRoutes({
      app, db, redis: {} as Redis,
      decisionServiceUrl: 'http://unused.invalid', decisionServiceTimeoutMs: 50,
      decisionServiceToken: '', resolveAuthenticatedUserId: () => 'owner-1',
    });
    const confirm = (status: 'rendered' | 'viewable') => app.inject({
      method: 'POST', url: '/recommendations/impressions',
      payload: { requestId: 'request-1', entries: [{ listingId: 'listing-1', status }] },
    });
    const read = async () => (await db.query<{
      status: string; rendered_at: Date | null; viewable_at: Date | null;
    }>(`SELECT status, rendered_at, viewable_at FROM recommendation_impressions
      WHERE request_id = 'request-1' AND user_id = 'owner-1'`)).rows[0]!;

    const rendered = await confirm('rendered');
    assert.equal(rendered.statusCode, 200, rendered.body);
    assert.deepEqual(rendered.json(), { ok: true, updated: 1 });
    const first = await read();
    assert.equal(first.status, 'rendered');
    assert.ok(first.rendered_at instanceof Date);
    assert.equal(first.viewable_at, null);

    const viewable = await confirm('viewable');
    assert.equal(viewable.statusCode, 200, viewable.body);
    const second = await read();
    assert.equal(second.status, 'viewable');
    assert.equal(second.rendered_at?.getTime(), first.rendered_at.getTime());
    assert.ok(second.viewable_at instanceof Date);

    assert.equal((await confirm('viewable')).statusCode, 200);
    assert.equal((await read()).viewable_at?.getTime(), second.viewable_at.getTime());
    assert.equal((await confirm('rendered')).statusCode, 404);
    assert.equal((await read()).status, 'viewable');
    const untouched = await db.query(`SELECT status, rendered_at, viewable_at
      FROM recommendation_impressions WHERE user_id = 'owner-2' OR request_id = 'request-2'`);
    assert.equal(untouched.rowCount, 2);
    assert.ok(untouched.rows.every(row => row.status === 'served'
      && row.rendered_at === null && row.viewable_at === null));
  } finally {
    await app.close();
    await db.end();
  }
});
