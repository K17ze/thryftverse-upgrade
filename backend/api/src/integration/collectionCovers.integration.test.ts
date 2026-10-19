import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import Fastify from 'fastify';
import { Pool } from 'pg';
import { createKysely } from '../lib/kysely.js';
import { registerCollectionRoutes } from '../routes/collections.js';

const databaseUrl = process.env.TEST_DATABASE_URL?.trim();

test('collection routes project persisted stills, preserve membership and isolate owners', {
  skip: process.env.RUN_INTEGRATION_TESTS !== 'true' || !databaseUrl,
}, async () => {
  // One dedicated connection makes every real route query part of the rollback.
  const pool = new Pool({ connectionString: databaseUrl, max: 1 });
  const queryDb = createKysely(pool);
  const app = Fastify();
  const suffix = randomUUID();
  const owner = `cover_owner_${suffix}`;
  const stranger = `cover_other_${suffix}`;
  const ids = ['image', 'video', 'unprocessed', 'draft'].map((kind) => `cover_${kind}_${suffix}`);
  const headers = { 'x-test-user': owner };
  // Authentication is a test boundary; ownership checks and SQL are production code.
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'];
    if (userId === owner || userId === stranger) {
      request.authUser = { userId, role: 'user', sessionId: 'collection-integration' };
    }
  });
  registerCollectionRoutes({ app, db: queryDb, mediaDb: pool, createApiError: (_code, message) => new Error(message) });
  await pool.query('BEGIN');
  try {
    await pool.query('INSERT INTO users (id, username) VALUES ($1, $2), ($3, $4)',
      [owner, `cover_owner_${suffix}`, stranger, `cover_other_${suffix}`]);
    for (const [index, id] of ids.entries()) {
      await pool.query(`INSERT INTO listings (id, seller_id, title, description, price_gbp, status, image_url)
        VALUES ($1, $2, 'Collection media fixture', '', 10, $3, $4)`,
      [id, owner, ['active', 'paused', 'sold', 'draft'][index], `https://media.example.test/legacy-${index}.jpg`]);
      await pool.query(`INSERT INTO listing_images (id, listing_id, image_url, sort_order, media_type, poster_url)
        VALUES ($1, $2, $3, 0, $4, $5)`, [
        `media_${id}`, id, `https://media.example.test/${index === 0 || index === 3 ? `${index}.jpg` : `${index}.mp4`}`,
        index === 0 || index === 3 ? 'image' : 'video', index === 1 ? 'https://media.example.test/poster.jpg' : null,
      ]);
    }
    const created = await app.inject({ method: 'POST', url: '/collections', headers, payload: { name: 'Persisted covers', isPrivate: true } });
    assert.equal(created.statusCode, 201);
    const collectionId = created.json().collection.id as string;
    for (const [index, id] of ids.entries()) {
      // A later-hidden draft can remain filed; its media must not be exposed.
      await pool.query(`INSERT INTO collection_items (collection_id, listing_id, added_at)
        VALUES ($1, $2, NOW() - interval '1 hour' - ($3 * interval '1 second'))`, [collectionId, id, index]);
    }
    const list = await app.inject({ method: 'GET', url: '/collections', headers });
    assert.equal(list.statusCode, 200);
    const row = list.json().collections[0];
    assert.deepEqual(row.itemIds, ids);
    assert.deepEqual(row.coverImages, ['https://media.example.test/0.jpg', 'https://media.example.test/poster.jpg']);
    const detail = await app.inject({ method: 'GET', url: `/collections/${collectionId}`, headers });
    assert.deepEqual(detail.json().collection.coverImages, row.coverImages);
    const otherList = await app.inject({ method: 'GET', url: '/collections', headers: { 'x-test-user': stranger } });
    assert.deepEqual(otherList.json().collections, []);
    const otherDetail = await app.inject({ method: 'GET', url: `/collections/${collectionId}`, headers: { 'x-test-user': stranger } });
    assert.equal(otherDetail.statusCode, 404);
    const removed = await app.inject({ method: 'DELETE', url: `/collections/${collectionId}/items/${ids[0]}`, headers });
    assert.equal(removed.statusCode, 200);
    const refreshed = await app.inject({ method: 'GET', url: `/collections/${collectionId}`, headers });
    assert.deepEqual(refreshed.json().collection.coverImages, ['https://media.example.test/poster.jpg']);
    assert.equal(refreshed.json().collection.itemIds.includes(ids[0]), false);
  } finally {
    await pool.query('ROLLBACK');
    await app.close();
    await queryDb.destroy();
  }
});
