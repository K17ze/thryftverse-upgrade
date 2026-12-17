import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';
import { getRedisClient } from '../../lib/redisClient.js';

type Row = Record<string, unknown>;

function board(id: string, extra: Row = {}): Row {
  return {
    id, creator_id: 'owner', title: 'Saved references', description: '',
    visibility: 'private', cover_image_url: '', theme: 'theme-linen',
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
    revision: 8, deleted_at: null, updated_by: 'owner',
    curator_name: null, curator_avatar: null, ...extra,
  };
}

function item(id: string, extra: Row = {}): Row {
  return {
    id, moodboard_id: 'board', listing_id: null, source_type: 'media',
    source_look_id: null, media_type: 'video', media_url: 'https://cdn.example.com/clip.mp4',
    poster_url: 'https://cdn.example.com/poster.jpg', media_asset_id: 'verified-asset',
    title: 'Movement study', price_gbp: '0', caption: 'Fabric in motion', aspect_ratio: '0.5625',
    position_x: '0.25', position_y: '0.7', rotation: '-12', scale: '1.3', sort_order: 4,
    created_at: '2026-01-01T00:00:00Z', revision: 5, deleted_at: '2026-01-02T00:00:00Z',
    ...extra,
  };
}

// Exercise the injected route against mutable rows, including rollback.
// Bound board/item predicates decide which rows can be read or changed.
function fakeDb() {
  const boards = new Map([
    ['board', board('board')],
    ['public', board('public', { visibility: 'public' })],
    ['deleted', board('deleted', { deleted_at: '2026-01-03T00:00:00Z' })],
  ]);
  const items = new Map([
    ['video', item('video')],
    ['no-poster', item('no-poster', { poster_url: '' })],
    ['look', item('look', { source_type: 'look', source_look_id: 'look-source', media_asset_id: null })],
    ['listing', item('listing', { source_type: 'listing', listing_id: 'listing-source', media_type: 'image' })],
    ['other-item', item('other-item', { moodboard_id: 'public' })],
  ]);
  // The look-sourced item's live source row — the restore echo re-resolves
  // it (the re-resolve read contract), so the fake answers the visibility
  // join with the same media the snapshot carries.
  const looks = new Map([
    ['look-source', {
      id: 'look-source', creator_id: 'owner', status: 'published', visibility: 'public',
      title: 'Movement study', media_url: 'https://cdn.example.com/clip.mp4',
      media_type: 'video', poster_url: 'https://cdn.example.com/poster.jpg',
    }],
  ]);
  const lookCreators = new Map([
    ['owner', { display_name: 'Owner', avatar: null, private_profile: false }],
  ]);
  const members = new Map([['editor', 'editor'], ['viewer', 'viewer'], ['commenter', 'commenter']]);
  const calls: Array<{ text: string; params: unknown[] }> = [];
  let failBoardUpdate = false;
  let snapshot: { boards: Map<string, Row>; items: Map<string, Row> } | undefined;
  let released = 0;
  const result = <T extends QueryResultRow>(rows: Row[] = []): QueryResult<T> =>
    ({ rows: rows.map((row) => ({ ...row })) as T[], rowCount: rows.length }) as QueryResult<T>;
  async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    calls.push({ text, params });
    const sql = text.trim();
    if (sql === 'BEGIN') {
      snapshot = structuredClone({ boards, items });
      return result<T>();
    }
    if (sql === 'ROLLBACK') {
      if (snapshot) {
        boards.clear(); items.clear();
        for (const [id, row] of snapshot.boards) boards.set(id, row);
        for (const [id, row] of snapshot.items) items.set(id, row);
      }
      snapshot = undefined;
      return result<T>();
    }
    if (sql === 'COMMIT') { snapshot = undefined; return result<T>(); }
    if (/FOR UPDATE OF m/.test(text)) {
      const row = boards.get(String(params[0]));
      if (!row || (/m\.deleted_at IS NULL/.test(text) && row.deleted_at !== null)) return result<T>();
      return result<T>([{ ...row, role: members.get(String(params[1])) ?? null }]);
    }
    if (/FROM upload_finalizations uf/.test(text)) {
      return result<T>([{
        owner_id: 'owner', status: 'finalized', public_url: 'https://cdn.example.com/clip.mp4',
        media_asset_id: 'verified-asset', media_kind: 'video', width: 1080, height: 1920,
        canonical_url: null,
      }]);
    }
    if (/FROM looks l/.test(text)) {
      // resolveVisibleLookSources — raw joined rows; the route applies the
      // visibility policy. No follow edges exist in this fake.
      const ids = (params[1] as string[] | undefined) ?? [];
      const rows = ids
        .map((id) => looks.get(id))
        .filter((look) => look != null)
        .map((look) => {
          const creator = lookCreators.get(String(look.creator_id));
          return {
            ...look,
            creator_private: creator?.private_profile ?? null,
            creator_name: creator?.display_name ?? null,
            creator_avatar: creator?.avatar ?? null,
            viewer_follows_creator: false,
          };
        });
      return result<T>(rows);
    }
    if (/(MAX|MIN)\(sort_order\)/.test(text)) {
      // Model PostgreSQL's aggregate-lock rejection at execution, and
      // require the board lock before reading a mutable layer boundary.
      if (/FOR UPDATE/.test(text)) throw new Error('FOR UPDATE is not allowed with aggregate functions');
      if (!calls.some((call) => /FOR UPDATE OF m/.test(call.text))) throw new Error('Board must be locked before reading layer boundary');
      const live = [...items.values()].filter((row) => row.moodboard_id === params[0] && row.deleted_at === null);
      const orders = live.map((row) => Number(row.sort_order));
      const value = /MAX\(/.test(text) ? (orders.length ? Math.max(...orders) : -1) : (orders.length ? Math.min(...orders) : 0);
      return result<T>([{ [/AS boundary_sort/.test(text) ? 'boundary_sort' : /MAX\(/.test(text) ? 'max_sort' : 'min_sort']: value }]);
    }
    if (/INSERT INTO moodboard_items/.test(text)) {
      const columns = text.match(/INSERT INTO moodboard_items\s*\(([^)]+)\)/)![1].split(',').map((column) => column.trim());
      const row: Row = Object.fromEntries(columns.map((column, index) => [column, params[index]]));
      row.deleted_at = null;
      items.set(String(row.id), row);
      return result<T>();
    }
    if (/SELECT[\s\S]*FROM moodboard_items/.test(text)) {
      const row = items.get(String(params[0]));
      return row && (!/moodboard_id = \$2/.test(text) || row.moodboard_id === params[1])
        ? result<T>([row]) : result<T>();
    }
    if (/UPDATE moodboard_items/.test(text)) {
      const bound = (pattern: RegExp) => {
        const match = text.match(pattern);
        return match ? params[Number(match[1]) - 1] : undefined;
      };
      const id = bound(/\bWHERE id = \$(\d+)/) ?? bound(/\bAND id = \$(\d+)/);
      const boardId = bound(/moodboard_id = \$(\d+)/);
      const row = items.get(String(id));
      if (!row || (boardId !== undefined && row.moodboard_id !== boardId)
        || (/deleted_at IS NOT NULL/.test(text) && row.deleted_at === null)
        || (/deleted_at IS NULL/.test(text) && row.deleted_at !== null)) return result<T>();
      if (/SET deleted_at = NULL/.test(text)) row.deleted_at = null;
      if (/SET deleted_at = NOW\(\)/.test(text)) row.deleted_at = '2026-01-04T00:00:00Z';
      for (const field of ['sort_order', 'position_x', 'position_y', 'rotation', 'scale']) {
        const value = bound(new RegExp(`${field} = \\$(\\d+)`));
        if (value !== undefined) row[field] = value;
      }
      row.revision = Number(row.revision) + 1;
      return result<T>([row]);
    }
    if (/UPDATE moodboards/.test(text)) {
      if (failBoardUpdate) throw new Error('Database write failed');
      const row = boards.get(String(params[1]));
      if (!row) return result<T>();
      if (/cover_image_url = \$1/.test(text)) {
        row.cover_image_url = params[0];
        return result<T>([row]);
      }
      row.revision = Number(row.revision) + 1;
      row.updated_by = params[0];
      return result<T>([{ revision: row.revision }]);
    }
    throw new Error(`Unexpected query: ${text}`);
  }
  return {
    boards, items, members, calls, query,
    connect: async () => ({ query, release: () => { released += 1; } }),
    failNextBoardUpdate: () => { failBoardUpdate = true; },
    released: () => released,
  };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) return reply.code(401).send({ error: 'Unauthorized' });
    request.authUser = {
      userId: String(request.headers['x-test-user'] ?? 'owner'), role: 'user', sessionId: 'test',
    };
  });
  registerMoodboardRoutes({
    app, db: db as unknown as Pool,
    createApiError: (code, message) => Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: (request) => request.authUser!.userId,
    ensureUserExists: async () => {},
  });
  await app.ready();
  const restore = (itemId = 'video', boardId = 'board', userId = 'owner', payload?: Row) => app.inject({
    method: 'POST', url: `/moodboards/${boardId}/items/${itemId}/restore`,
    headers: { authorization: 'Bearer test', 'x-test-user': userId }, ...(payload ? { payload } : {}),
  });
  return { app, db, restore };
}

after(() => {
  try { getRedisClient().disconnect(); } catch { /* No realtime client was created. */ }
});

test('owner and editor restore each source row without replacing identity, media or placement', async (t) => {
  const { app, db, restore } = await buildApp();
  t.after(() => app.close());
  for (const [id, actor] of [['video', 'owner'], ['look', 'editor'], ['listing', 'owner']]) {
    const original = { ...db.items.get(id)! };
    const response = await restore(id, 'board', actor, { mediaUrl: 'https://untrusted.invalid/replacement', itemId: 'fabricated' });
    assert.equal(response.statusCode, 200);
    const restored = db.items.get(id)!;
    assert.deepEqual(restored, { ...original, deleted_at: null, revision: Number(original.revision) + 1 });
    const body = response.json();
    assert.equal(body.id, original.id);
    assert.equal(body.listingId, original.listing_id ?? '');
    assert.equal(body.sourceLookId, original.source_look_id);
    assert.equal(body.mediaAssetId, original.media_asset_id);
    assert.equal(body.addedAt, original.created_at);
    assert.deepEqual(body.position, { x: 0.25, y: 0.7, rotation: -12, scale: 1.3 });
    assert.equal(body.imageUri, original.media_type === 'video' ? original.poster_url : original.media_url);
    assert.equal(body.videoUri, original.media_type === 'video' ? original.media_url : '');
  }
  assert.equal(db.boards.get('board')!.revision, 11);
  assert.equal(db.items.size, 5);
  assert.equal(db.released(), 3);
});

test('repeated restore returns the same item and leaves row and board revisions unchanged', async (t) => {
  const { app, db, restore } = await buildApp();
  t.after(() => app.close());
  const first = await restore();
  const boardRevision = db.boards.get('board')!.revision;
  const second = await restore();
  assert.equal(second.statusCode, 200);
  assert.deepEqual(second.json(), first.json());
  assert.equal(db.items.get('video')!.revision, 6);
  assert.equal(db.boards.get('board')!.revision, boardRevision);
  assert.equal(db.items.size, 5);
});

test('video with no poster keeps a playback URL and never projects it as an image', async (t) => {
  const { app, restore } = await buildApp();
  t.after(() => app.close());
  const response = await restore('no-poster');
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().imageUri, '');
  assert.equal(response.json().videoUri, 'https://cdn.example.com/clip.mp4');
});

test('adding a verified video without a poster does not assign a video URL as the board cover', async (t) => {
  const { app, db } = await buildApp();
  t.after(() => app.close());
  const response = await app.inject({
    method: 'POST', url: '/moodboards/board/items',
    headers: { authorization: 'Bearer test' }, payload: { mediaFinalizationId: 'verified-receipt' },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().imageUri, '');
  assert.equal(response.json().videoUri, 'https://cdn.example.com/clip.mp4');
  assert.equal(db.boards.get('board')!.cover_image_url, '');
});

test('missing, deleted and cross-board targets cannot restore or reveal another item', async (t) => {
  const { app, db, restore } = await buildApp();
  t.after(() => app.close());
  const initial = structuredClone([...db.items]);
  for (const [itemId, boardId] of [['video', 'missing'], ['video', 'deleted'], ['missing', 'board'], ['other-item', 'board']]) {
    const response = await restore(itemId, boardId);
    assert.equal(response.statusCode, 404);
    assert.equal(response.json().ok, false);
  }
  assert.deepEqual([...db.items], initial);
  assert.equal(db.boards.get('board')!.revision, 8);
});

test('authentication, read-only members and private-board outsiders cannot write', async (t) => {
  const { app, db, restore } = await buildApp();
  t.after(() => app.close());
  const unauthenticated = await app.inject({ method: 'POST', url: '/moodboards/board/items/video/restore' });
  assert.equal(unauthenticated.statusCode, 401);
  assert.equal(db.calls.length, 0);
  for (const actor of ['viewer', 'commenter']) {
    assert.equal((await restore('video', 'board', actor)).statusCode, 403);
  }
  const outside = await restore('video', 'board', 'outsider');
  const missing = await restore('video', 'missing', 'outsider');
  assert.equal(outside.statusCode, 404);
  assert.deepEqual(outside.json(), missing.json());
  assert.equal((await restore('other-item', 'public', 'outsider')).statusCode, 403);
  assert.equal(db.items.get('video')!.deleted_at, '2026-01-02T00:00:00Z');
  assert.equal(db.boards.get('board')!.revision, 8);
});

test('board update failure rolls back the item restore and releases the connection', async (t) => {
  const { app, db, restore } = await buildApp();
  t.after(() => app.close());
  const original = { ...db.items.get('video')! };
  db.failNextBoardUpdate();
  const response = await restore();
  assert.equal(response.statusCode, 500);
  assert.deepEqual(db.items.get('video'), original);
  assert.equal(db.boards.get('board')!.revision, 8);
  assert.equal(db.released(), 1);
});

test('creator without membership and active editor can transform, reorder and remove the original canvas row', async (t) => {
  for (const actor of ['owner', 'editor']) {
    const { app, db, restore } = await buildApp();
    t.after(() => app.close());
    assert.equal((await restore('video', 'board', actor)).statusCode, 200);
    const listing = db.items.get('listing')!;
    listing.deleted_at = null;
    listing.sort_order = 10;
    const look = db.items.get('look')!;
    look.deleted_at = null;
    look.sort_order = -2;
    const mutate = (suffix: string, method: 'PATCH' | 'DELETE', payload?: Row) => app.inject({
      method, url: `/moodboards/board/items/video${suffix}`,
      headers: { authorization: 'Bearer test', 'x-test-user': actor }, ...(payload ? { payload } : {}),
    });
    const moved = await mutate('', 'PATCH', { positionX: 0.8, positionY: 0.2, rotation: 18, scale: 0.9 });
    assert.equal(moved.statusCode, 200);
    assert.equal(db.items.get('video')!.position_x, 0.8);
    assert.equal(db.items.get('video')!.position_y, 0.2);
    assert.equal(db.items.get('video')!.rotation, 18);
    assert.equal(db.items.get('video')!.scale, 0.9);
    assert.equal((await mutate('/reorder', 'PATCH', { direction: 'front' })).statusCode, 200);
    assert.equal(db.items.get('video')!.sort_order, 11);
    assert.equal((await mutate('/reorder', 'PATCH', { direction: 'back' })).statusCode, 200);
    assert.equal(db.items.get('video')!.sort_order, -3);
    assert.equal((await mutate('', 'DELETE')).statusCode, 200);
    assert.equal(db.items.get('video')!.deleted_at, '2026-01-04T00:00:00Z');
    assert.equal(db.items.get('video')!.media_asset_id, 'verified-asset');
    assert.equal(db.items.get('video')!.revision, 10);
    assert.equal(db.boards.get('board')!.revision, 13);
    assert.equal(db.items.size, 5);
  }
});

test('canvas transforms, layering and removal reject read-only roles and conceal private boards', async (t) => {
  const { app, db } = await buildApp();
  t.after(() => app.close());
  const actions: Array<{ suffix: string; method: 'PATCH' | 'DELETE'; payload?: Row }> = [
    { suffix: '', method: 'PATCH', payload: { positionX: 0.1 } },
    { suffix: '/reorder', method: 'PATCH', payload: { direction: 'front' } },
    { suffix: '', method: 'DELETE' },
  ];
  const initial = structuredClone([...db.items]);
  for (const action of actions) {
    for (const [actor, boardId, expected] of [
      ['viewer', 'board', 403], ['commenter', 'board', 403],
      ['outsider', 'board', 404], ['outsider', 'missing', 404], ['outsider', 'public', 403],
    ] as const) {
      const response = await app.inject({
        method: action.method, url: `/moodboards/${boardId}/items/video${action.suffix}`,
        headers: { authorization: 'Bearer test', 'x-test-user': actor },
        ...(action.payload ? { payload: action.payload } : {}),
      });
      assert.equal(response.statusCode, expected);
      assert.equal(response.json().ok, false);
      if (expected === 404) assert.equal(response.json().error, 'Moodboard not found');
    }
  }
  assert.deepEqual([...db.items], initial);
  assert.equal(db.boards.get('board')!.revision, 8);
});

test('missing, cross-board and deleted items cannot report successful transform, reorder or removal', async (t) => {
  const { app, db } = await buildApp();
  t.after(() => app.close());
  const initial = structuredClone([...db.items]);
  for (const itemId of ['missing', 'other-item', 'video']) {
    for (const [method, suffix, payload] of [
      ['PATCH', '', { positionX: 0.9 }], ['PATCH', '/reorder', { direction: 'back' }], ['DELETE', '', undefined],
    ] as const) {
      const response = await app.inject({
        method, url: `/moodboards/board/items/${itemId}${suffix}`,
        headers: { authorization: 'Bearer test' }, ...(payload ? { payload } : {}),
      });
      assert.equal(response.statusCode, 404);
      assert.equal(response.json().error, 'Item not found');
    }
  }
  assert.deepEqual([...db.items], initial);
  assert.equal(db.boards.get('board')!.revision, 8);
});
