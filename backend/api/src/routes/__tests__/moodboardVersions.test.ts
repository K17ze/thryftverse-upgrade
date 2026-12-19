import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';
import { getRedisClient } from '../../lib/redisClient.js';

type Row = Record<string, unknown>;

// ── Fakes ──────────────────────────────────────────────────────────────
// Board/item/comment/version/poster maps with bound predicates, mirroring
// the moodboardItemRestore harness. The restore rewrite (wave 87) is the
// surface under test: id-preserving re-insert, comment re-anchoring, the
// pre-restore checkpoint, the trash view and the story retirement on delete.

function board(id: string, extra: Row = {}): Row {
  return {
    id, creator_id: 'owner', title: 'Saved references', description: '',
    visibility: 'private', cover_image_url: '', theme: 'theme-linen',
    created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z',
    revision: 8, deleted_at: null, updated_by: 'owner',
    curator_name: null, curator_avatar: null, published_poster_id: null,
    ...extra,
  };
}

function item(id: string, boardId: string, extra: Row = {}): Row {
  return {
    id, moodboard_id: boardId, listing_id: null, source_type: 'media',
    source_look_id: null, media_type: 'image', media_url: 'https://cdn.example.com/a.jpg',
    poster_url: '', media_asset_id: null,
    title: 'Item', price_gbp: '0', caption: '', aspect_ratio: '1',
    position_x: '0.5', position_y: '0.5', rotation: '0', scale: '1', sort_order: 0,
    created_at: '2026-01-01T00:00:00Z', revision: 1, deleted_at: null,
    ...extra,
  };
}

function fakeDb() {
  const boards = new Map([['board', board('board')]]);
  const items = new Map<string, Row>();
  const comments = new Map<string, Row>();
  const versions = new Map<string, Row>();
  const posters = new Map<string, Row>();
  const stories = new Map<string, Row>();
  const calls: Array<{ text: string; params: unknown[] }> = [];
  let snapshotState: {
    boards: Map<string, Row>; items: Map<string, Row>;
    comments: Map<string, Row>; versions: Map<string, Row>;
    posters: Map<string, Row>; stories: Map<string, Row>;
  } | undefined;
  let released = 0;

  const result = <T extends QueryResultRow>(rows: Row[] = []): QueryResult<T> =>
    ({ rows: rows.map((row) => ({ ...row })) as T[], rowCount: rows.length }) as QueryResult<T>;

  /** The snapshot document the shared builder's SQL would produce. */
  const snapshotOf = (boardId: string): Row => {
    const boardRow = boards.get(boardId);
    const live = [...items.values()]
      .filter((row) => row.moodboard_id === boardId && row.deleted_at === null)
      .sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
    return {
      title: boardRow?.title ?? '',
      description: boardRow?.description ?? '',
      theme: boardRow?.theme ?? 'theme-linen',
      visibility: boardRow?.visibility ?? 'private',
      items: live.map((row) => ({
        id: row.id,
        listingId: row.listing_id,
        sourceType: row.source_type,
        sourceLookId: row.source_look_id,
        mediaAssetId: row.media_asset_id,
        mediaType: row.media_type,
        mediaUrl: row.media_url,
        posterUrl: row.poster_url,
        title: row.title,
        priceGbp: row.price_gbp,
        caption: row.caption,
        aspectRatio: row.aspect_ratio,
        positionX: row.position_x,
        positionY: row.position_y,
        rotation: row.rotation,
        scale: row.scale,
        sortOrder: Number(row.sort_order),
      })),
    };
  };

  async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    calls.push({ text, params });
    const sql = text.trim();
    if (sql === 'BEGIN') {
      snapshotState = structuredClone({ boards, items, comments, versions, posters, stories });
      return result<T>();
    }
    if (sql === 'ROLLBACK') {
      if (snapshotState) {
        boards.clear(); items.clear(); comments.clear(); versions.clear();
        posters.clear(); stories.clear();
        for (const [id, row] of snapshotState.boards) boards.set(id, row);
        for (const [id, row] of snapshotState.items) items.set(id, row);
        for (const [id, row] of snapshotState.comments) comments.set(id, row);
        for (const [id, row] of snapshotState.versions) versions.set(id, row);
        for (const [id, row] of snapshotState.posters) posters.set(id, row);
        for (const [id, row] of snapshotState.stories) stories.set(id, row);
      }
      snapshotState = undefined;
      return result<T>();
    }
    if (sql === 'COMMIT') { snapshotState = undefined; return result<T>(); }

    // Board lock (requireBoardCapability) — role joined from membership.
    if (/FOR UPDATE OF m/.test(text)) {
      const row = boards.get(String(params[0]));
      if (!row || row.deleted_at !== null) return result<T>();
      return result<T>([{ ...row, role: row.creator_id === params[1] ? 'owner' : null }]);
    }

    // The shared snapshot builder (lib/moodboardSnapshot.ts). Matched on
    // jsonb_agg — the board SELECTS also embed jsonb_build_object (the
    // cover-placeholder subquery), so the generic fragment must not catch them.
    if (/jsonb_agg/.test(text) && /FROM moodboards m/.test(text)) {
      const row = boards.get(String(params[0]));
      if (!row) return result<T>();
      return result<T>([{ snapshot: snapshotOf(String(params[0])) }]);
    }

    // Version reads.
    if (/SELECT snapshot FROM moodboard_versions/.test(text)) {
      const row = versions.get(String(params[0]));
      return row && row.board_id === params[1] ? result<T>([row]) : result<T>();
    }

    // Version inserts — (board_id, revision) unique. The manual route's
    // DO UPDATE relabels + pins and RETURNING *; the auto-checkpoint's
    // DO NOTHING skips silently.
    if (/INSERT INTO moodboard_versions/.test(text)) {
      const [, boardId, revision, snap, label, createdBy] = params as [string, string, number, string, string | null, string | null];
      // The shared helper passes source as a parameter; the manual route
      // spells it as a SQL literal.
      const source = (params[6] as string | undefined)
        ?? text.match(/'(manual|auto|restore)'/)?.[1]
        ?? 'manual';
      const existing = [...versions.values()].find(
        (row) => row.board_id === boardId && Number(row.revision) === Number(revision),
      );
      const doUpdate = /DO UPDATE/.test(text);
      if (existing) {
        if (!doUpdate) return result<T>();
        existing.label = label;
        existing.is_pinned = true;
        return result<T>([existing]);
      }
      const row: Row = {
        id: params[0], board_id: boardId, revision,
        snapshot: typeof snap === 'string' ? JSON.parse(snap) : snap,
        label, created_by: createdBy, source, is_pinned: false,
        created_at: '2026-01-03T00:00:00Z',
      };
      versions.set(String(row.id), row);
      return /RETURNING/.test(text) ? result<T>([row]) : result<T>();
    }

    // Live-item reads (list and by-id).
    if (/SELECT id FROM moodboard_items WHERE moodboard_id = \$1 AND deleted_at IS NULL/.test(text)) {
      const rows = [...items.values()]
        .filter((row) => row.moodboard_id === params[0] && row.deleted_at === null)
        .map((row) => ({ id: row.id }));
      return result<T>(rows);
    }
    if (/FROM moodboard_items/.test(text) && /ORDER BY sort_order/.test(text)) {
      const boardId = params[0];
      const rows = [...items.values()]
        .filter((row) => row.moodboard_id === boardId && row.deleted_at === null)
        .sort((a, b) => Number(a.sort_order) - Number(b.sort_order));
      return result<T>(rows);
    }

    // Item writes.
    if (/UPDATE moodboard_items SET deleted_at = NOW\(\)/.test(text) && /ANY\(\$2::text\[\]\)/.test(text)) {
      const ids = new Set((params[1] as string[]) ?? []);
      let count = 0;
      for (const row of items.values()) {
        if (row.moodboard_id === params[0] && row.deleted_at === null && ids.has(String(row.id))) {
          row.deleted_at = '2026-01-04T00:00:00Z';
          row.revision = Number(row.revision) + 1;
          count += 1;
        }
      }
      return result<T>(count ? [{}] : []);
    }
    if (/UPDATE moodboard_items SET/.test(text) && /deleted_at = NULL/.test(text)) {
      // The id-preserving re-insert: field sync + un-delete.
      const row = items.get(String(params[0]));
      if (!row || row.moodboard_id !== params[1]) return result<T>();
      const assign = (column: string, index: number) => {
        const match = text.match(new RegExp(`${column} = \\$(\\d+)`));
        if (match) row[column] = params[Number(match[1]) - 1];
      };
      row.deleted_at = null;
      assign('listing_id', 2); assign('source_type', 3); assign('source_look_id', 4);
      assign('media_url', 5); assign('poster_url', 6); assign('media_type', 7);
      assign('media_asset_id', 8); assign('title', 9); assign('price_gbp', 10);
      assign('caption', 11); assign('aspect_ratio', 12); assign('position_x', 13);
      assign('position_y', 14); assign('rotation', 15); assign('scale', 16);
      assign('sort_order', 17); assign('revision', 18);
      return result<T>([row]);
    }
    if (/INSERT INTO moodboard_items/.test(text)) {
      const columns = text.match(/INSERT INTO moodboard_items\s*\(([^)]+)\)/)![1].split(',').map((column) => column.trim());
      const row: Row = Object.fromEntries(columns.map((column, index) => [column, params[index]]));
      row.deleted_at = null;
      items.set(String(row.id), row);
      return result<T>();
    }

    // Comment re-anchor (the restore's honesty pass).
    if (/UPDATE moodboard_comments SET item_id = NULL/.test(text)) {
      const ids = new Set((params[1] as string[]) ?? []);
      for (const row of comments.values()) {
        if (row.board_id === params[0] && ids.has(String(row.item_id))) {
          row.item_id = null;
        }
      }
      return result<T>();
    }

    // Board writes.
    if (/UPDATE moodboards SET published_poster_id = NULL/.test(text)) {
      const row = boards.get(String(params[0]));
      if (!row) return result<T>();
      row.published_poster_id = null;
      return result<T>();
    }
    if (/UPDATE moodboards SET title = /.test(text)) {
      const row = boards.get(String(params[5]));
      if (!row) return result<T>();
      row.title = params[0]; row.description = params[1];
      row.theme = params[2]; row.visibility = params[3];
      row.revision = Number(row.revision) + 1;
      row.updated_by = params[4];
      return result<T>([{ revision: row.revision }]);
    }
    if (/UPDATE moodboards SET deleted_at = NOW\(\)/.test(text)) {
      const row = boards.get(String(params[1]));
      if (!row) return result<T>();
      row.deleted_at = '2026-01-04T00:00:00Z';
      row.revision = Number(row.revision) + 1;
      row.updated_by = params[0];
      return result<T>();
    }
    if (/UPDATE moodboards SET deleted_at = NULL/.test(text)) {
      const row = boards.get(String(params[1]));
      if (!row) return result<T>();
      row.deleted_at = null;
      row.revision = Number(row.revision) + 1;
      row.updated_by = params[0];
      return result<T>([row]);
    }

    // Board reads (final echo + list).
    if (/SELECT published_poster_id FROM moodboards/.test(text)) {
      const row = boards.get(String(params[0]));
      return row ? result<T>([{ published_poster_id: row.published_poster_id }]) : result<T>();
    }
    if (/SELECT story_id AS id FROM posters/.test(text)) {
      const row = posters.get(String(params[0]));
      return row ? result<T>([{ id: row.story_id }]) : result<T>();
    }
    if (/DELETE FROM poster_stories/.test(text)) {
      stories.delete(String(params[0]));
      return result<T>();
    }
    if (/SELECT role FROM moodboard_members/.test(text) && /state = 'active'/.test(text)) {
      // Membership probe (the un-trash route's owner check).
      const boardId = params[0];
      const row = boards.get(String(boardId));
      const isCreator = row?.creator_id === params[1];
      return result<T>(isCreator ? [{ role: 'owner' }] : []);
    }
    if (/FROM moodboards m/.test(text) && /WHERE m\.deleted_at IS NOT NULL AND m\.creator_id = \$1/.test(text)) {
      // Trash view.
      const rows = [...boards.values()]
        .filter((row) => row.deleted_at !== null && row.creator_id === params[0])
        .map((row) => ({ ...row, role: null }));
      return result<T>(rows);
    }
    if (/FROM moodboards m/.test(text) && /m\.deleted_at IS NULL/.test(text) && /EXISTS/.test(text)) {
      // The default "my boards" list — live boards the actor owns (the test
      // fixture carries no member boards).
      const rows = [...boards.values()]
        .filter((row) => row.deleted_at === null && row.creator_id === params[0])
        .map((row) => ({ ...row, role: null }));
      return result<T>(rows);
    }
    if (/FROM moodboards m/.test(text)) {
      const row = boards.get(String(params[0]));
      return row ? result<T>([{ ...row, role: null }]) : result<T>();
    }

    throw new Error(`Unexpected query: ${text}`);
  }

  return {
    boards, items, comments, versions, posters, stories, calls, query,
    /** The version standing at a board's revision, if any. */
    versionAt: (boardId: string, revision: number) =>
      [...versions.values()].find(
        (row) => row.board_id === boardId && Number(row.revision) === revision,
      ),
    connect: async () => ({ query, release: () => { released += 1; } }),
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
  return { app, db };
}

const auth = { authorization: 'Bearer test', 'x-test-user': 'owner' };

/** A seeded row, asserted present — the fake's maps are seeded by the test. */
const row = <T extends Row>(map: Map<string, T>, key: string): T => {
  const value = map.get(key);
  assert.ok(value, `${key} must exist`);
  return value;
};

// Seed one board with two live items and one version to restore.
function seed(db: ReturnType<typeof fakeDb>) {
  db.items.set('item-a', item('item-a', 'board', { sort_order: 0, title: 'A' }));
  db.items.set('item-b', item('item-b', 'board', { sort_order: 1, title: 'B' }));
  // A snapshot of the board holding ONLY item-a (item-b added after).
  const snapshot = {
    title: 'Saved references', description: '', theme: 'theme-linen', visibility: 'private',
    items: [{
      id: 'item-a', listingId: null, sourceType: 'media', sourceLookId: null,
      mediaAssetId: null, mediaType: 'image', mediaUrl: 'https://cdn.example.com/a.jpg',
      posterUrl: '', title: 'A', priceGbp: '0', caption: '', aspectRatio: '1',
      positionX: '0.5', positionY: '0.5', rotation: '0', scale: '1', sortOrder: 0,
    }],
  };
  db.versions.set('version-1', {
    id: 'version-1', board_id: 'board', revision: 3, snapshot,
    label: null, created_by: 'owner', source: 'manual', is_pinned: false,
    created_at: '2026-01-02T00:00:00Z',
  });
  return snapshot;
}

test('moodboard version restore — ids, comments, checkpoints (wave 87)', async (t) => {
  const { app, db } = await buildApp();

  await t.test('restore re-inserts snapshot items under their ORIGINAL ids — anchored comments survive', async () => {
    seed(db);
    db.comments.set('c1', { id: 'c1', board_id: 'board', author_id: 'owner', item_id: 'item-a', body: 'on A', resolved: false });

    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/version-1/restore',
      headers: auth,
    });
    assert.equal(res.statusCode, 200);

    // The item kept its id — the comment's anchor still resolves.
    const restored = db.items.get('item-a');
    assert.ok(restored, 'item-a must exist after restore');
    assert.equal(restored.deleted_at, null, 'restored item must be live');
    assert.equal(row(db.comments, 'c1').item_id, 'item-a', 'the anchored comment keeps its anchor');
  });

  await t.test('restore re-anchors comments on items it removes to the board level', async () => {
    seed(db);
    db.comments.set('c2', { id: 'c2', board_id: 'board', author_id: 'owner', item_id: 'item-b', body: 'on B', resolved: false });

    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/version-1/restore',
      headers: auth,
    });
    assert.equal(res.statusCode, 200);

    // item-b (added after the snapshot) is soft-deleted ...
    assert.equal(row(db.items, 'item-b').deleted_at !== null, true, 'item-b must be removed by the restore');
    // ... and its comment survives as a board-level comment, not an orphan.
    assert.equal(row(db.comments, 'c2').item_id, null, 'the removed item\'s comment re-anchors to the board');
  });

  await t.test('restore checkpoints the pre-restore state as an auto version — the confirm copy is true', async () => {
    seed(db);
    // The board is at revision 8; the pre-restore checkpoint lands there.
    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/version-1/restore',
      headers: auth,
    });
    assert.equal(res.statusCode, 200);

    const checkpoint = db.versionAt('board', 8);
    assert.ok(checkpoint, 'a version must exist at the pre-restore revision');
    assert.equal(checkpoint.source, 'auto');
    const checkpointItems = (checkpoint.snapshot as { items: Array<{ id: string }> }).items;
    assert.deepEqual(
      checkpointItems.map((entry) => entry.id).sort(),
      ['item-a', 'item-b'],
      'the checkpoint captures the state the restore overwrote',
    );
  });

  await t.test('restore records the restored state at the new revision', async () => {
    seed(db);
    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/version-1/restore',
      headers: auth,
    });
    assert.equal(res.statusCode, 200);
    const newRevision = Number(row(db.boards, 'board').revision);
    const restoreVersion = db.versionAt('board', newRevision);
    assert.ok(restoreVersion, 'a version must exist at the new revision');
    assert.equal(restoreVersion.source, 'restore');
  });

  await t.test('restore brings a soft-deleted snapshot item back to life under its id', async () => {
    seed(db);
    // item-a was deleted after the snapshot was taken.
    row(db.items, 'item-a').deleted_at = '2026-01-03T00:00:00Z';

    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/version-1/restore',
      headers: auth,
    });
    assert.equal(res.statusCode, 200);
    const restored = row(db.items, 'item-a');
    assert.equal(restored.deleted_at, null, 'the snapshot item is live again');
    assert.equal(restored.id, 'item-a', 'under its original id');
  });

  await t.test('a non-owner cannot restore', async () => {
    seed(db);
    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/version-1/restore',
      headers: { authorization: 'Bearer test', 'x-test-user': 'stranger' },
    });
    assert.equal(res.statusCode, 403);
  });

  await t.test('an unknown version is a 404', async () => {
    seed(db);
    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions/nope/restore',
      headers: auth,
    });
    assert.equal(res.statusCode, 404);
  });
});

test('moodboard trash view and delete retirement (wave 87)', async (t) => {
  const { app, db } = await buildApp();

  await t.test('GET /me/moodboards?trashed=true returns only the owner\'s deleted boards', async () => {
    db.boards.set('trashed', board('trashed', { deleted_at: '2026-01-04T00:00:00Z' }));
    db.boards.set('live', board('live'));
    db.boards.set('someone-elses', board('someone-elses', { creator_id: 'other', deleted_at: '2026-01-04T00:00:00Z' }));

    const res = await app.inject({ method: 'GET', url: '/me/moodboards?trashed=true', headers: auth });
    assert.equal(res.statusCode, 200);
    const ids = (res.json().items as Array<{ id: string }>).map((entry) => entry.id);
    assert.deepEqual(ids, ['trashed'], 'only the owner\'s trashed board is listed');
  });

  await t.test('the default list never carries trashed rows', async () => {
    const res = await app.inject({ method: 'GET', url: '/me/moodboards', headers: auth });
    assert.equal(res.statusCode, 200);
    const ids = (res.json().items as Array<{ id: string }>).map((entry) => entry.id);
    assert.equal(ids.includes('trashed'), false);
    assert.ok(ids.includes('live'));
  });

  await t.test('DELETE /moodboards/:id retires the published poster and clears the link', async () => {
    db.boards.set('published-board', board('published-board', { published_poster_id: 'poster-1' }));
    db.posters.set('poster-1', { id: 'poster-1', story_id: 'story-1' });
    db.stories.set('story-1', { id: 'story-1', creator_id: 'owner' });

    const res = await app.inject({ method: 'DELETE', url: '/moodboards/published-board', headers: auth });
    assert.equal(res.statusCode, 200);

    assert.equal(row(db.boards, 'published-board').deleted_at !== null, true, 'the board is trashed');
    assert.equal(row(db.boards, 'published-board').published_poster_id, null, 'the board link is cleared');
    assert.equal(db.stories.has('story-1'), false, 'the published story is retired with the board');
  });

  await t.test('DELETE /moodboards/:id without a published poster still trashes', async () => {
    db.boards.set('plain', board('plain'));
    const res = await app.inject({ method: 'DELETE', url: '/moodboards/plain', headers: auth });
    assert.equal(res.statusCode, 200);
    assert.equal(row(db.boards, 'plain').deleted_at !== null, true);
  });

  await t.test('a non-owner cannot trash the board', async () => {
    const res = await app.inject({
      method: 'DELETE', url: '/moodboards/board',
      headers: { authorization: 'Bearer test', 'x-test-user': 'stranger' },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(row(db.boards, 'board').deleted_at, null);
  });
});

test('manual version snapshot still answers through the shared builder', async (t) => {
  const { app, db } = await buildApp();

  await t.test('POST /moodboards/:id/versions snapshots the current state', async () => {
    seed(db);
    const res = await app.inject({
      method: 'POST', url: '/moodboards/board/versions',
      headers: auth, payload: {},
    });
    assert.equal(res.statusCode, 200);
    const body = res.json();
    assert.equal(body.boardId, 'board');
    assert.equal(body.revision, 8);
    assert.equal(body.source, 'manual');
    // The snapshot row carries the board's live items.
    const stored = db.versionAt('board', 8);
    assert.ok(stored);
    const storedItems = (stored.snapshot as { items: Array<{ id: string }> }).items;
    assert.deepEqual(storedItems.map((entry) => entry.id).sort(), ['item-a', 'item-b']);
  });
});

after(() => {
  try { getRedisClient().disconnect(); } catch { /* No realtime client was created. */ }
});