/**
 * GET /moodboards/:moodboardId/related — continuation-rail contract tests.
 *
 * Registers the real `registerMoodboardRoutes` module against a minimal
 * Fastify app with a stateful fake `pg.Pool`, exercising the actual route
 * logic:
 *
 *   - Related = public boards sharing real moodboard_items listing
 *     overlap OR the same curator — ranked overlap-first, then same
 *     curator, then updated_at. The source board, private boards and
 *     deleted boards are excluded.
 *   - Same visibility gate as the detail read: a private source board
 *     404s for non-members and answers for members/creator.
 *   - Same {items, hasMore, nextOffset} page contract as the list routes
 *     (limit+1 fetch keeps hasMore truthful without a COUNT), with each
 *     board's items batch-loaded for the collage thumbs.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';

const ME = 'user-me';
const SRC = 'board-src';

const auth = { authorization: 'Bearer test', 'content-type': 'application/json' };

type Row = Record<string, unknown>;

function boardRow(id: string, creatorId: string, visibility = 'public', extra: Row = {}): Row {
  return {
    id,
    creator_id: creatorId,
    title: `Board ${id}`,
    description: '',
    visibility,
    cover_image_url: '',
    theme: 'theme-linen',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    revision: 0,
    deleted_at: null,
    updated_by: null,
    curator_name: null,
    curator_avatar: null,
    ...extra,
  };
}

let sortCounter = 0;
function itemRow(boardId: string, listingId: string): Row {
  return {
    id: `${boardId}-item-${sortCounter++}`,
    moodboard_id: boardId,
    listing_id: listingId,
    source_type: 'listing',
    source_look_id: null,
    media_type: 'image',
    media_url: `https://cdn.example.com/${listingId}.jpg`,
    poster_url: '',
    aspect_ratio: 1,
    media_asset_id: null,
    title: listingId,
    price_gbp: 10,
    caption: '',
    position_x: 0.5,
    position_y: 0.5,
    rotation: 0,
    scale: 1,
    sort_order: sortCounter,
    created_at: '2026-01-01T00:00:00.000Z',
    revision: 0,
    deleted_at: null,
  };
}

function fakeDb() {
  const calls: Array<{ text: string; params?: unknown[] }> = [];

  const boards = new Map<string, Row>([
    [SRC, boardRow(SRC, 'u-a')],
    // Two shared listings — top of the ranking.
    ['board-hi', boardRow('board-hi', 'u-b', 'public', { updated_at: '2026-01-05T00:00:00.000Z' })],
    // One shared listing — second.
    ['board-lo', boardRow('board-lo', 'u-c', 'public', { updated_at: '2026-01-06T00:00:00.000Z' })],
    // Same curator, no overlap — ranks after overlap boards.
    ['board-curator', boardRow('board-curator', 'u-a', 'public', { updated_at: '2026-01-07T00:00:00.000Z' })],
    // No overlap, different curator — must not surface.
    ['board-none', boardRow('board-none', 'u-d')],
    // Same curator but private — must not surface.
    ['board-private-rel', boardRow('board-private-rel', 'u-a', 'private')],
    // Overlap but trashed — must not surface.
    ['board-deleted', boardRow('board-deleted', 'u-b', 'public', { deleted_at: '2026-01-08T00:00:00.000Z' })],
    // Private source board for the visibility-gate tests.
    ['board-private-src', boardRow('board-private-src', 'u-z', 'private')],
  ]);

  const itemRows: Row[] = [
    itemRow(SRC, 'lst-1'),
    itemRow(SRC, 'lst-2'),
    itemRow('board-hi', 'lst-1'),
    itemRow('board-hi', 'lst-2'),
    itemRow('board-hi', 'lst-3'),
    itemRow('board-lo', 'lst-2'),
    itemRow('board-none', 'lst-9'),
    itemRow('board-deleted', 'lst-1'),
    itemRow('board-private-src', 'lst-1'),
  ];

  const members = new Map<string, string>([
    [`board-private-src:${ME}`, 'viewer'],
  ]);

  const empty = <T extends QueryResultRow>(): QueryResult<T> =>
    ({ rows: [] as T[], rowCount: 0 }) as QueryResult<T>;
  const of = <T extends QueryResultRow>(rows: Row[]): QueryResult<T> =>
    ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

  async function query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    calls.push({ text, params });
    const t = text.replace(/\s+/g, ' ');

    // Source-board lookup — detail-read shape incl. viewer_role join.
    if (/mm\.role AS viewer_role/.test(t) && /WHERE m\.id = \$1/.test(t)) {
      const [boardId, viewerId] = params as [string, string | null];
      const board = boards.get(boardId);
      if (!board || board.deleted_at) return empty<T>();
      const role = viewerId ? members.get(`${boardId}:${viewerId}`) ?? null : null;
      return of<T>([{ ...board, viewer_role: role }]);
    }

    // Related select — the overlap-join query (params: source id, source
    // creator, limit+1, offset). The fake recomputes the same semantics
    // in JS so the assertions exercise the route's contract, not the SQL.
    if (/overlap_count/.test(t)) {
      const [boardId, creatorId, limitPlus, offset] = params as [
        string,
        string,
        number,
        number,
      ];
      const srcListingIds = new Set(
        itemRows
          .filter((i) => i.moodboard_id === boardId && !i.deleted_at && i.listing_id)
          .map((i) => String(i.listing_id)),
      );
      const overlapOf = (id: string) =>
        itemRows.filter(
          (i) =>
            i.moodboard_id === id &&
            !i.deleted_at &&
            i.listing_id &&
            srcListingIds.has(String(i.listing_id)),
        ).length;

      const ranked = [...boards.values()]
        .filter(
          (b) =>
            b.id !== boardId &&
            !b.deleted_at &&
            b.visibility === 'public' &&
            (b.creator_id === creatorId || overlapOf(String(b.id)) > 0),
        )
        .sort((a, b) => {
          const d = overlapOf(String(b.id)) - overlapOf(String(a.id));
          if (d !== 0) return d;
          const sc = Number(b.creator_id === creatorId) - Number(a.creator_id === creatorId);
          if (sc !== 0) return sc;
          return String(b.updated_at).localeCompare(String(a.updated_at));
        });
      const page = ranked.slice(Number(offset), Number(offset) + Number(limitPlus));
      return of<T>(page);
    }

    // Batch items for the returned boards (collage thumbs).
    if (/FROM moodboard_items/.test(t) && /moodboard_id = ANY/.test(t)) {
      const ids = params?.[0] as string[];
      return of<T>(
        itemRows.filter((i) => ids.includes(String(i.moodboard_id)) && !i.deleted_at),
      );
    }

    return empty<T>();
  }

  const client = { query, release() {} };
  return { calls, query, connect: async () => client };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();

  // Mirrors the production preHandler contract: no Authorization → 401,
  // otherwise request.authUser is populated before the handler runs. The
  // `x-test-user` header lets a test act as a different actor.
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

test('GET /related ranks overlap-first then same curator, and never surfaces the source, private or trashed boards', async () => {
  const { app } = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: `/moodboards/${SRC}/related`,
      headers: auth,
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<{ id: string; items: unknown[] }>; hasMore: boolean; nextOffset: number | null };
    assert.deepEqual(
      body.items.map((b) => b.id),
      ['board-hi', 'board-lo', 'board-curator'],
    );
    assert.equal(body.hasMore, false);
    assert.equal(body.nextOffset, null);
    // Each board carries its real items for the rail's collage thumbs.
    const hi = body.items.find((b) => b.id === 'board-hi');
    assert.equal(hi?.items.length, 3);
  } finally {
    await app.close();
  }
});

test('GET /related paginates with the list contract (limit+1 → truthful hasMore/nextOffset)', async () => {
  const { app } = await buildApp();
  try {
    const res = await app.inject({
      method: 'GET',
      url: `/moodboards/${SRC}/related?limit=1`,
      headers: auth,
    });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { items: Array<{ id: string }>; hasMore: boolean; nextOffset: number | null };
    assert.deepEqual(body.items.map((b) => b.id), ['board-hi']);
    assert.equal(body.hasMore, true);
    assert.equal(body.nextOffset, 1);

    const page2 = await app.inject({
      method: 'GET',
      url: `/moodboards/${SRC}/related?limit=1&offset=1`,
      headers: auth,
    });
    const body2 = page2.json() as { items: Array<{ id: string }>; hasMore: boolean; nextOffset: number | null };
    assert.deepEqual(body2.items.map((b) => b.id), ['board-lo']);
    assert.equal(body2.hasMore, true);
    assert.equal(body2.nextOffset, 2);
  } finally {
    await app.close();
  }
});

test('GET /related mirrors the detail visibility gate — private source 404s for non-members, answers for members', async () => {
  const { app } = await buildApp();
  try {
    const denied = await app.inject({
      method: 'GET',
      url: '/moodboards/board-private-src/related',
      headers: { ...auth, 'x-test-user': 'user-stranger' },
    });
    assert.equal(denied.statusCode, 404);
    assert.equal((denied.json() as { ok: boolean }).ok, false);

    // ME holds an active 'viewer' membership on board-private-src.
    const allowed = await app.inject({
      method: 'GET',
      url: '/moodboards/board-private-src/related',
      headers: auth,
    });
    assert.equal(allowed.statusCode, 200);
    const body = allowed.json() as { items: Array<{ id: string }> };
    // Only public boards surface: board-hi and board-src both share
    // lst-1 (recency orders them); the trashed board-deleted and the
    // no-signal pool stay out.
    assert.deepEqual(body.items.map((b) => b.id), ['board-hi', 'board-src']);
  } finally {
    await app.close();
  }
});
