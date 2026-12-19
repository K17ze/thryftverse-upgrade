import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerPosterStoryRoutes } from '../posterStories.js';
import { getRedisClient } from '../../lib/redisClient.js';

type Row = Record<string, unknown>;

// ── Fake ───────────────────────────────────────────────────────────────
// The publish route's query surface only: the board read, the membership
// probe, the replay check, the first-publish checkpoint, the story/poster
// inserts and the board link. Story and poster rows live in maps keyed by
// id so the deterministic-id replay resolves honestly.

function fakeDb() {
  const boards = new Map<string, Row>();
  const stories = new Map<string, Row>();
  const posters = new Map<string, Row>();
  const versions = new Map<string, Row>();
  const calls: Array<{ text: string; params: unknown[] }> = [];

  const result = <T extends QueryResultRow>(rows: Row[] = []): QueryResult<T> =>
    ({ rows: rows.map((row) => ({ ...row })) as T[], rowCount: rows.length }) as QueryResult<T>;

  const snapshotOf = (boardId: string): Row => ({
    title: boards.get(boardId)?.title ?? '',
    description: '', theme: 'theme-linen', visibility: 'public',
    items: [{ id: 'item-a', mediaUrl: 'https://cdn.example.com/a.jpg', sortOrder: 0 }],
  });

  async function query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
    calls.push({ text, params });
    const sql = text.trim();
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return result<T>();

    // Board read (the route's first query).
    if (/SELECT id, creator_id, deleted_at, visibility, published_poster_id FROM moodboards/.test(text)) {
      const row = boards.get(String(params[0]));
      return row ? result<T>([row]) : result<T>();
    }
    // Membership probe (non-creator publishers).
    if (/SELECT role FROM moodboard_members/.test(text)) {
      return result<T>();
    }
    // Replay / concurrent-winner check.
    if (/SELECT creator_id FROM poster_stories WHERE id = \$1/.test(text)) {
      const row = stories.get(String(params[0]));
      return row ? result<T>([{ creator_id: row.creator_id }]) : result<T>();
    }
    // The shared snapshot builder.
    if (/jsonb_agg/.test(text) && /FROM moodboards m/.test(text)) {
      const row = boards.get(String(params[0]));
      return row ? result<T>([{ snapshot: snapshotOf(String(params[0])) }]) : result<T>();
    }
    // The checkpoint's revision read.
    if (/SELECT revision FROM moodboards WHERE id = \$1/.test(text)) {
      const row = boards.get(String(params[0]));
      return row ? result<T>([{ revision: row.revision }]) : result<T>();
    }
    // Version checkpoint insert (DO NOTHING on conflict).
    if (/INSERT INTO moodboard_versions/.test(text)) {
      const [, boardId, revision, snap] = params as [string, string, number, string];
      const existing = [...versions.values()].find(
        (row) => row.board_id === boardId && Number(row.revision) === Number(revision),
      );
      if (existing) return result<T>();
      versions.set(String(params[0]), {
        id: params[0], board_id: boardId, revision,
        snapshot: typeof snap === 'string' ? JSON.parse(snap) : snap,
        source: (params[6] as string | undefined) ?? 'auto',
      });
      return result<T>();
    }
    // Story insert — deterministic id replay.
    if (/INSERT INTO poster_stories/.test(text)) {
      const id = String(params[0]);
      if (stories.has(id)) return result<T>();
      stories.set(id, {
        id, creator_id: params[1], audience: 'public', status: 'active',
        expires_at: params[2], content_type: 'moodboard', moodboard_id: params[3],
      });
      return result<T>([{ id }]);
    }
    // Poster (frame) insert.
    if (/INSERT INTO posters/.test(text)) {
      const id = String(params[0]);
      if (posters.has(id)) return result<T>();
      posters.set(id, { id, creator_id: params[1], story_id: params[2], moodboard_id: params[5] });
      return result<T>([{ id }]);
    }
    // Board link.
    if (/UPDATE moodboards SET published_poster_id = \$1 WHERE id = \$2/.test(text)) {
      const row = boards.get(String(params[1]));
      if (!row) return result<T>();
      row.published_poster_id = params[0];
      return result<T>();
    }
    // Story delete's link clearing.
    if (/UPDATE moodboards SET published_poster_id = NULL/.test(text)) {
      const posterIds = new Set(
        [...posters.values()]
          .filter((row) => row.story_id === params[0])
          .map((row) => String(row.id)),
      );
      for (const row of boards.values()) {
        if (posterIds.has(String(row.published_poster_id))) row.published_poster_id = null;
      }
      return result<T>();
    }
    if (/DELETE FROM poster_stories/.test(text)) {
      stories.delete(String(params[0]));
      return result<T>();
    }

    throw new Error(`Unexpected query: ${text}`);
  }

  return {
    boards, stories, posters, versions, calls, query,
    connect: async () => ({ query, release: () => {} }),
  };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();
  app.addHook('preHandler', async (request) => {
    request.authUser = {
      userId: String(request.headers['x-test-user'] ?? 'owner'), role: 'user', sessionId: 'test',
    };
  });
  registerPosterStoryRoutes({
    app, db: db as unknown as Pool,
    resolveAuthenticatedUserId: (request) => request.authUser!.userId,
  });
  await app.ready();
  return { app, db };
}

const auth = { authorization: 'Bearer test', 'x-test-user': 'owner' };

function seedPublicBoard(db: ReturnType<typeof fakeDb>, extra: Row = {}) {
  db.boards.set('board', {
    id: 'board', creator_id: 'owner', title: 'Public board', description: '',
    visibility: 'public', deleted_at: null, published_poster_id: null,
    revision: 4, ...extra,
  });
}

const publish = (app: FastifyInstance, body: Row, userId = 'owner') => app.inject({
    method: 'POST', url: '/poster-stories/moodboard',
    headers: { authorization: 'Bearer test', 'x-test-user': userId },
    payload: body,
  });

test('moodboard publish as poster — idempotency, private gate, checkpoint (wave 87)', async (t) => {
  await t.test('the same publishKey replays the original story — no duplicate poster', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);

    const first = await publish(app, { moodboardId: 'board', publishKey: 'key-one-12345' });
    assert.equal(first.statusCode, 201);
    const firstBody = first.json();
    assert.equal(firstBody.ok, true);
    assert.ok(firstBody.storyId);

    const second = await publish(app, { moodboardId: 'board', publishKey: 'key-one-12345' });
    // The orchestrator's replay convention: 200 with idempotentReplay — the
    // story exists, nothing new was created.
    assert.equal(second.statusCode, 200);
    const secondBody = second.json();
    assert.equal(secondBody.storyId, firstBody.storyId, 'the replay returns the original story');
    assert.equal(secondBody.idempotentReplay, true);
    assert.equal(db.stories.size, 1, 'exactly one story exists');
  });

  await t.test('a different publishKey is a new intent — a new story', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);

    const first = await publish(app, { moodboardId: 'board', publishKey: 'key-a-12345' });
    const second = await publish(app, { moodboardId: 'board', publishKey: 'key-b-12345' });
    assert.equal(first.statusCode, 201);
    assert.equal(second.statusCode, 201);
    assert.notEqual(first.json().storyId, second.json().storyId);
    assert.equal(db.stories.size, 2);
  });

  await t.test('without a key the legacy path still works (backward compatibility)', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);

    const res = await publish(app, { moodboardId: 'board' });
    assert.equal(res.statusCode, 201);
    assert.equal(res.json().ok, true);
    assert.equal(db.stories.size, 1);
  });

  await t.test('a private board is refused — a public story of gated content is a broken artifact', async () => {
    const { app, db } = await buildApp();
    db.boards.set('board', {
      id: 'board', creator_id: 'owner', title: 'Private board', description: '',
      visibility: 'private', deleted_at: null, published_poster_id: null, revision: 4,
    });

    const res = await publish(app, { moodboardId: 'board', publishKey: 'key-private-123' });
    assert.equal(res.statusCode, 422);
    const body = res.json();
    assert.equal(body.ok, false);
    assert.equal(body.code, 'BOARD_PRIVATE');
    assert.equal(db.stories.size, 0, 'no story was created');
  });

  await t.test('the first publish checkpoints the state that goes live', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);

    const res = await publish(app, { moodboardId: 'board', publishKey: 'key-fp-12345' });
    assert.equal(res.statusCode, 201);
    const checkpoint = [...db.versions.values()].find((row) => row.board_id === 'board');
    assert.ok(checkpoint, 'the first publish writes an auto version');
    assert.equal(checkpoint.source, 'auto');
  });

  await t.test('a re-publish does not add a second checkpoint', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);

    await publish(app, { moodboardId: 'board', publishKey: 'key-fp-12345' });
    // The board now carries a published poster — a second publish is not
    // "first" and must not checkpoint again.
    await publish(app, { moodboardId: 'board', publishKey: 'key-fp-67890' });
    assert.equal(db.versions.size, 1, 'only the first publish checkpoints');
  });

  await t.test('a deleted board is a 404', async () => {
    const { app, db } = await buildApp();
    db.boards.set('board', {
      id: 'board', creator_id: 'owner', title: 'Gone', description: '',
      visibility: 'public', deleted_at: '2026-01-04T00:00:00Z', published_poster_id: null, revision: 4,
    });
    const res = await publish(app, { moodboardId: 'board', publishKey: 'key-gone-1234' });
    assert.equal(res.statusCode, 404);
  });

  await t.test('a non-member cannot publish', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);
    const res = await publish(app, { moodboardId: 'board', publishKey: 'key-str-12345' }, 'stranger');
    assert.equal(res.statusCode, 403);
    assert.equal(db.stories.size, 0);
  });
});

test('story delete clears the moodboard poster link (wave 87)', async (t) => {
  await t.test('deleting a moodboard story nulls the board link', async () => {
    const { app, db } = await buildApp();
    seedPublicBoard(db);
    db.stories.set('story-1', { id: 'story-1', creator_id: 'owner' });
    db.posters.set('poster-1', { id: 'poster-1', story_id: 'story-1' });
    (db.boards.get('board') as Row).published_poster_id = 'poster-1';

    const res = await app.inject({
      method: 'DELETE', url: '/poster-stories/story-1', headers: auth,
    });
    assert.equal(res.statusCode, 200);
    assert.equal(db.stories.has('story-1'), false);
    assert.equal((db.boards.get('board') as Row).published_poster_id, null, 'the link is cleared with the story');
  });
});

after(() => {
  try { getRedisClient().disconnect(); } catch { /* No realtime client was created. */ }
});