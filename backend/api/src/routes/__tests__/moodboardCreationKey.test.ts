/**
 * Moodboard authoring-session creation key — migration 371 / task T3 (R4).
 *
 * Registers the real `registerMoodboardRoutes` against Fastify with a
 * stateful fake `pg.Pool`, exercising the actual create + recovery paths:
 *
 *   POST /moodboards                              — create with creationKey
 *   GET  /me/moodboards/by-creation-key/:key      — orphan recovery
 *
 * Covered invariants:
 *   - Three same-key creates replay the originally committed board — one
 *     moodboards row, one owner membership, identical response ids. This is
 *     the dropped-response retry contract: the create route itself dedupes,
 *     not only the lookup endpoint.
 *   - The transactional ON CONFLICT DO NOTHING + follow-up SELECT resolves
 *     a concurrent same-key winner when the pre-insert replay check missed
 *     (the race window the early SELECT cannot see).
 *   - The by-creation-key lookup recovers an orphaned board and is
 *     creator-scoped: another user's key resolves to 404.
 *   - Keyless creates (older clients, non-editor flows) keep minting
 *     distinct boards — the dedupe is opt-in per request.
 */

import assert from 'node:assert/strict';
import { test, afterAll } from 'vitest';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';
import { getRedisClient } from '../../lib/redisClient.js';

const ME = 'user-me';
const OTHER = 'user-other';

const auth = { authorization: 'Bearer test', 'content-type': 'application/json' };
const asOther = { ...auth, 'x-test-user': OTHER };

type Row = Record<string, unknown>;

function fakeDb() {
  const boards = new Map<string, Row>();
  const memberInserts: Array<{ boardId: string; userId: string }> = [];
  /** Force the pre-insert replay SELECT to miss N times — the race window
   *  where a same-key commit lands between the check and the INSERT. */
  let replayMisses = 0;

  const empty = <T extends QueryResultRow>(): QueryResult<T> =>
    ({ rows: [] as T[], rowCount: 0 }) as QueryResult<T>;
  const of = <T extends QueryResultRow>(rows: Row[]): QueryResult<T> =>
    ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

  function boardRow(b: Row): Row {
    // MOODBOARD_SELECT_COLUMNS projection — plus creation_key, which the
    // WHERE clause reads even though the SELECT list does not surface it.
    return {
      id: b.id,
      creator_id: b.creator_id,
      title: b.title,
      description: b.description,
      visibility: b.visibility,
      cover_image_url: b.cover_image_url,
      theme: b.theme,
      created_at: b.created_at,
      updated_at: b.updated_at,
      revision: b.revision,
      deleted_at: b.deleted_at,
      updated_by: b.updated_by ?? null,
      curator_name: null,
      curator_avatar: null,
      cover_media: null,
      creation_key: b.creation_key,
    };
  }

  const findByKey = (creatorId: string, key: string) =>
    [...boards.values()].find(
      (b) => b.creator_id === creatorId && b.creation_key === key && !b.deleted_at,
    );

  async function query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    const t = text.trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(t)) return empty<T>();

    // Pre-insert replay check AND the by-creation-key recovery lookup share
    // this shape: joined board row filtered on (creator_id, creation_key).
    if (/FROM moodboards m/.test(t) && /LEFT JOIN users/.test(t) && /creation_key = \$2/.test(t)) {
      // Armed only inside race tests — forces the pre-insert replay check
      // to miss so the ON CONFLICT winner-lookup branch is exercised.
      if (replayMisses > 0) {
        replayMisses -= 1;
        return empty<T>();
      }
      const board = findByKey(String(params?.[0]), String(params?.[1]));
      return board ? of<T>([boardRow(board)]) : empty<T>();
    }

    // INSERT ... ON CONFLICT (creator_id, creation_key) DO NOTHING — the
    // partial unique index only guards non-null keys on live rows.
    if (/INSERT INTO moodboards/.test(t)) {
      const [id, creatorId, title, description, visibility, cover, theme, creationKey, now] =
        params as [string, string, string, string, string, string, string, string | null, Date];
      if (creationKey !== null && findByKey(creatorId, creationKey)) {
        return empty<T>(); // speculative insert lost — index skipped it
      }
      boards.set(id, {
        id,
        creator_id: creatorId,
        title,
        description,
        visibility,
        cover_image_url: cover,
        theme,
        creation_key: creationKey,
        created_at: now.toISOString(),
        updated_at: now.toISOString(),
        revision: 0,
        deleted_at: null,
        updated_by: null,
      });
      return of<T>([{ id }]);
    }

    if (/INSERT INTO moodboard_members/.test(t)) {
      memberInserts.push({ boardId: String(params?.[0]), userId: String(params?.[1]) });
      return empty<T>();
    }

    // In-transaction winner lookup after ON CONFLICT skipped the insert.
    if (/^SELECT id FROM moodboards/.test(t) && /creation_key = \$2/.test(t)) {
      const board = findByKey(String(params?.[0]), String(params?.[1]));
      return board ? of<T>([{ id: board.id }]) : empty<T>();
    }

    // Post-commit canonical fetch by board id.
    if (/FROM moodboards m/.test(t) && /WHERE m\.id = \$1/.test(t)) {
      const board = boards.get(String(params?.[0]));
      return board ? of<T>([boardRow(board)]) : empty<T>();
    }

    if (/FROM moodboard_items/.test(t)) return empty<T>();

    return empty<T>();
  }

  const client = { query, release() {} };
  return {
    boards,
    memberInserts,
    query,
    connect: async () => client,
    /** Arm the replay SELECT to miss the next N times. */
    missReplay(times: number) { replayMisses = times; },
    /** Directly commit a winner row (a same-key commit already landed). */
    commitWinner(creatorId: string, key: string, id = 'winner-board') {
      boards.set(id, {
        id,
        creator_id: creatorId,
        title: 'Committed board',
        description: '',
        visibility: 'private',
        cover_image_url: '',
        theme: 'theme-linen',
        creation_key: key,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
        revision: 0,
        deleted_at: null,
        updated_by: null,
      });
      return id;
    },
  };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();

  // Same auth contract as the other route tests: Authorization gates entry,
  // x-test-user switches the actor.
  app.addHook('preHandler', async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: 'Unauthorized' });
      return reply;
    }
    const userId = (request.headers['x-test-user'] as string | undefined) ?? ME;
    request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
  });

  registerMoodboardRoutes({
    app,
    db: db as unknown as Pool,
    createApiError: (code: string, message: string, details?: Record<string, unknown>) =>
      Object.assign(new Error(message), { code, details }),
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? ME,
    ensureUserExists: async () => {},
  });

  await app.ready();
  return { app, db };
}

afterAll(() => {
  try {
    getRedisClient().disconnect();
  } catch {
    // No client was ever created — nothing to close.
  }
});

const postBoard = (
  app: Awaited<ReturnType<typeof buildApp>>['app'],
  payload: Record<string, unknown>,
  headers: Record<string, string> = auth,
) => app.inject({ method: 'POST', url: '/moodboards', headers, payload });

test('three same-key creates replay one board — one row, one owner membership', { timeout: 20000 }, async () => {
  const { app, db } = await buildApp();
  try {
    const key = 'mbcreate-session-1';
    const ids: string[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await postBoard(app, { title: 'Untitled', theme: 'theme-linen', creationKey: key });
      assert.equal(res.statusCode, 200);
      ids.push((res.json() as { id: string }).id);
    }
    // Every retry returns the originally committed board.
    assert.equal(new Set(ids).size, 1);
    assert.equal(db.boards.size, 1);
    // Exactly one owner membership — retries must not accumulate rows.
    assert.equal(db.memberInserts.length, 1);
    assert.equal(db.memberInserts[0].boardId, ids[0]);
    assert.equal(db.memberInserts[0].userId, ME);
  } finally {
    await app.close();
  }
});

test('a concurrent same-key commit is adopted via the ON CONFLICT winner lookup', async () => {
  const { app, db } = await buildApp();
  try {
    const key = 'mbcreate-race';
    // A winner committed between this request's replay check and its INSERT:
    // the pre-check misses (armed), the index skips the speculative insert,
    // and the follow-up SELECT must resolve the winner's board.
    const winnerId = db.commitWinner(ME, key);
    db.missReplay(1);

    const res = await postBoard(app, { title: 'Untitled', theme: 'theme-linen', creationKey: key });
    assert.equal(res.statusCode, 200);
    assert.equal((res.json() as { id: string }).id, winnerId);
    // The losing request minted no row and no second membership.
    assert.equal(db.boards.size, 1);
    assert.equal(db.memberInserts.length, 0);
  } finally {
    await app.close();
  }
});

test('GET by-creation-key recovers an orphaned board; another user gets 404', async () => {
  const { app } = await buildApp();
  try {
    const key = 'mbcreate-orphan';
    const created = await postBoard(app, { title: 'Untitled', theme: 'theme-linen', creationKey: key });
    const createdId = (created.json() as { id: string }).id;

    const recovered = await app.inject({
      method: 'GET',
      url: `/me/moodboards/by-creation-key/${encodeURIComponent(key)}`,
      headers: auth,
    });
    assert.equal(recovered.statusCode, 200);
    const body = recovered.json() as Record<string, unknown>;
    assert.equal(body.id, createdId);
    assert.equal(body.creatorId, ME);

    // Creator-scoped: the same key under another identity is a plain 404.
    const other = await app.inject({
      method: 'GET',
      url: `/me/moodboards/by-creation-key/${encodeURIComponent(key)}`,
      headers: asOther,
    });
    assert.equal(other.statusCode, 404);

    // Unknown key is a 404, not a fabricated board.
    const missing = await app.inject({
      method: 'GET',
      url: '/me/moodboards/by-creation-key/mbcreate-never-committed',
      headers: auth,
    });
    assert.equal(missing.statusCode, 404);
  } finally {
    await app.close();
  }
});

test('keyless creates still mint distinct boards; a different key mints a second board', async () => {
  const { app, db } = await buildApp();
  try {
    const first = await postBoard(app, { title: 'One', theme: 'theme-linen' });
    const second = await postBoard(app, { title: 'Two', theme: 'theme-linen' });
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.notEqual(
      (first.json() as { id: string }).id,
      (second.json() as { id: string }).id,
    );

    const third = await postBoard(app, {
      title: 'Three',
      theme: 'theme-linen',
      creationKey: 'mbcreate-distinct',
    });
    assert.equal(third.statusCode, 200);
    assert.equal(db.boards.size, 3);
    assert.equal(db.memberInserts.length, 3);
  } finally {
    await app.close();
  }
});
