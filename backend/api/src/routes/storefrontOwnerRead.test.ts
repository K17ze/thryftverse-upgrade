import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerStorefrontRoutes } from './storefronts.js';

type Status = 'draft' | 'paused' | 'published';
type Shop = { owner: string; status: Status; pins: Array<{ id: string; rank: number }> };

async function fixture(shops: Shop[]) {
  const calls: Array<{ sql: string; args: unknown[] }> = [];
  const db = {
    async query<T extends QueryResultRow>(sql: string, args: unknown[] = []): Promise<QueryResult<T>> {
      calls.push({ sql, args });
      assert.doesNotMatch(sql, /\b(INSERT|UPDATE|DELETE)\b/);
      let rows: QueryResultRow[] = [];
      if (sql.includes('WHERE seller_id = $1')) {
        const shop = shops.find((item) => item.owner === args[0]);
        if (shop) rows = [{ id: `sf_${shop.owner}`, status: shop.status }];
      } else {
        const shop = shops.find((item) => `sf_${item.owner}` === args[0]);
        assert.ok(shop, 'Every child read must use the authenticated owner’s storefront');
        if (sql.includes('FROM storefronts WHERE id')) {
          rows = [{ id: `sf_${shop.owner}`, seller_id: shop.owner, status: shop.status, revision: 8,
            announcement: `${shop.owner} announcement`, policies: { shipping: 'Dispatch on Fridays' },
            cover_asset_id: null, logo_asset_id: null, published_at: null,
            created_at: '2026-10-13T00:00:00.000Z', updated_at: '2026-10-13T00:00:00.000Z' }];
        } else if (sql.includes('FROM storefront_featured_listings')) {
          assert.match(sql, /WHERE (?:fl\.)?storefront_id = \$1.*ORDER BY (?:fl\.)?rank ASC/s);
          rows = [...shop.pins].sort((a, b) => a.rank - b.rank).map((pin) => ({ listing_id: pin.id }));
        } else assert.match(sql, /FROM storefront_sections/);
      }
      return { rows, rowCount: rows.length } as QueryResult<T>;
    },
  } as unknown as Pool;
  const readDb = { query: async () => { throw new Error('Owner read reached a potentially stale replica'); } } as unknown as Pool;
  const app = Fastify();
  registerStorefrontRoutes({ app, db, readDb, resolveAuthenticatedUserId: (request) => {
    const owner = request.headers['x-test-owner'];
    if (typeof owner !== 'string') throw Object.assign(new Error('Unauthorized'), { statusCode: 401 });
    return owner;
  } });
  await app.ready();
  return { app, calls };
}

test('new owner receives a genuine empty pin order without child queries', async (t) => {
  const { app, calls } = await fixture([]);
  t.after(() => app.close());
  const response = await app.inject({ url: '/storefronts/me', headers: { 'x-test-owner': 'new-owner' } });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json().featuredListingIds, []);
  assert.equal(response.json().storefront.id, null);
  assert.equal(response.json().storefront.sellerId, 'new-owner');
  assert.equal(calls.length, 1);
});

for (const status of ['draft', 'paused', 'published'] as const) {
  test(`owner ${status} read includes persisted pins in rank order from primary`, async (t) => {
    const { app, calls } = await fixture([{ owner: 'alice', status, pins: [{ id: 'coat', rank: 3 }, { id: 'bag', rank: 1 }] }]);
    t.after(() => app.close());
    const response = await app.inject({ url: '/storefronts/me', headers: { 'x-test-owner': 'alice' } });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().storefront.status, status);
    assert.deepEqual(response.json().featuredListingIds, ['bag', 'coat']);
    assert.deepEqual(calls[0].args, ['alice']);
    assert.ok(calls.slice(1).every((call) => call.args[0] === 'sf_alice'));
  });
}

test('owner lookup isolates private pin IDs across accounts', async (t) => {
  const { app } = await fixture([
    { owner: 'alice', status: 'draft', pins: [{ id: 'alice-private', rank: 0 }] },
    { owner: 'bob', status: 'paused', pins: [{ id: 'bob-private', rank: 0 }] },
  ]);
  t.after(() => app.close());
  for (const owner of ['alice', 'bob']) {
    const response = await app.inject({ url: '/storefronts/me?owner=someone-else', headers: { 'x-test-owner': owner } });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().storefront.sellerId, owner);
    assert.deepEqual(response.json().featuredListingIds, [`${owner}-private`]);
  }
});

test('unauthenticated owner request never reaches the database', async (t) => {
  const { app, calls } = await fixture([{ owner: 'alice', status: 'draft', pins: [{ id: 'private', rank: 0 }] }]);
  t.after(() => app.close());
  const response = await app.inject('/storefronts/me');
  assert.equal(response.statusCode, 401);
  assert.equal(calls.length, 0);
  assert.equal(response.json().featuredListingIds, undefined);
});

test('owner pin addition does not expose hidden storefronts through the public projection', async (t) => {
  const app = Fastify();
  const readDb = { query: async () => ({ rows: [{ id: 'hidden', status: 'paused' }], rowCount: 1 }) } as unknown as Pool;
  const db = { query: async () => { throw new Error('Public read must not query private pin order'); } } as unknown as Pool;
  registerStorefrontRoutes({ app, db, readDb, resolveAuthenticatedUserId: () => 'alice' });
  t.after(() => app.close());
  const response = await app.inject('/storefronts/alice');
  assert.equal(response.statusCode, 404);
  assert.equal(response.json().featuredListingIds, undefined);
});
