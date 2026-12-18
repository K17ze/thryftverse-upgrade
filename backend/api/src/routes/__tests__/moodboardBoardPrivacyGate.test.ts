/**
 * Moodboard read-privacy gate — the profile copy's promise held at the data
 * layer on the remaining board-content read paths.
 *
 * The profile surface (commit 12a413e0a) tells private-profile users their
 * "Looks, Boards and follower lists are hidden from people who don't follow
 * you" — and the Boards TAB is withheld client-side. But the board data
 * itself was served ungated: GET /moodboards?creatorId, GET /moodboards/:id
 * and GET /moodboards/:id/comments answered any non-follower of a
 * private-profile creator. A gate the surface honors but the endpoint
 * doesn't is a gate bypass.
 *
 * These tests pin the shared predicate (users.ts canViewPrivateSocialContent
 * — the same one the looks routes run) on the comments read and the honest
 * 404 shape of the detail read:
 *   - owner always sees their own board's comments;
 *   - a public profile is open;
 *   - a private profile hides the board's comments from non-followers;
 *   - followers see them, mirroring the looks gate exactly;
 *   - active members keep the grant the owner extended (membership stands
 *     on its own leg — an accepted invite must not 404 on its own board);
 *   - a gated board answers the same honest 404 the looks routes return for
 *     gated content: 404 + ok:false, no "private" hint, no placeholder.
 *
 * The pool below is an in-memory model of moodboards / users / user_follows
 * / moodboard_members / moodboard_comments. The route applies the real
 * predicate; the model supplies the gate inputs the SQL selects.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';
import { registerPosterRoutes } from '../posters.js';

const BOARD = 'board-gated';
const OWNER = 'user-owner';        // private profile
const PUBLIC_OWNER = 'user-public-owner';
const PUBLIC_BOARD = 'board-open';
const FOLLOWER = 'user-follower';  // follows OWNER
const OUTSIDER = 'user-outsider';  // follows nobody
const MEMBER = 'user-member';      // active 'viewer' member, does NOT follow OWNER

type Row = Record<string, unknown>;

function fakeDb() {
  const users = new Map<string, { private_profile: boolean }>([
    [OWNER, { private_profile: true }],
    [PUBLIC_OWNER, { private_profile: false }],
    [FOLLOWER, { private_profile: false }],
    [OUTSIDER, { private_profile: false }],
    [MEMBER, { private_profile: false }],
  ]);
  const follows = new Set<string>([`${FOLLOWER}:${OWNER}`]);
  const members = new Map<string, string>([
    [`${BOARD}:${MEMBER}`, 'viewer'],
  ]);

  const boards = new Map<string, Row>([
    [BOARD, { id: BOARD, creator_id: OWNER, visibility: 'public', deleted_at: null }],
    [PUBLIC_BOARD, { id: PUBLIC_BOARD, creator_id: PUBLIC_OWNER, visibility: 'public', deleted_at: null }],
  ]);

  const comments: Row[] = [
    {
      id: 'comment-1', board_id: BOARD, author_id: OWNER, item_id: null,
      body: 'owner comment', resolved: false, resolved_by: null, resolved_at: null,
      created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
      author_name: 'Owner', author_avatar: null,
    },
  ];

  const empty = <T extends QueryResultRow>(): QueryResult<T> =>
    ({ rows: [] as T[], rowCount: 0 }) as QueryResult<T>;
  const of = <T extends QueryResultRow>(rows: Row[]): QueryResult<T> =>
    ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

  async function query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> {
    const t = text.replace(/\s+/g, ' ').trim();

    // Comments-route board lookup — board row + the privacy-gate inputs
    // (creator_private from the users row, viewer_follows_creator from the
    // follow edge). Params: [boardId, viewerId|null].
    if (/FROM moodboards m LEFT JOIN users u/.test(t) && /creator_private/.test(t) && !/FROM moodboard_comments/.test(t)) {
      const [boardId, viewerId] = (params ?? []) as [string, string | null];
      const board = boards.get(boardId);
      if (!board || board.deleted_at) return empty<T>();
      const creator = users.get(String(board.creator_id));
      return of<T>([{
        ...board,
        creator_private: creator ? creator.private_profile : null,
        viewer_follows_creator: Boolean(viewerId) && follows.has(`${viewerId}:${board.creator_id}`),
        // The membership join (detail + poster reads carry mm.role).
        viewer_role: viewerId ? members.get(`${boardId}:${viewerId}`) ?? null : null,
      }]);
    }

    // Membership check — active member rows.
    if (/FROM moodboard_members WHERE board_id/.test(t)) {
      const [boardId, userId] = (params ?? []) as [string, string];
      const role = members.get(`${boardId}:${userId}`);
      return role ? of<T>([{ role }]) : empty<T>();
    }

    // Comment list.
    if (/FROM moodboard_comments/.test(t)) {
      const [boardId] = (params ?? []) as [string];
      return of<T>(comments.filter((c) => c.board_id === boardId));
    }

    return empty<T>();
  }

  return { users, follows, members, boards, comments, query };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();
  // Mirrors production optional auth: x-test-user acts as the signed-in
  // viewer; no header → anonymous.
  app.addHook('preHandler', async (request) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) {
      request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
    }
  });
  registerMoodboardRoutes({
    app,
    db: db as unknown as Pool,
    createApiError: (code: string, message: string) => Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? '',
    ensureUserExists: async () => {},
  });
  await app.ready();
  return { app, db };
}

const comments = (app: Awaited<ReturnType<typeof buildApp>>['app'], url: string, userId?: string) =>
  app.inject({
    method: 'GET',
    url,
    ...(userId ? { headers: { 'x-test-user': userId } } : {}),
  });

test('GET /moodboards/:id/comments hides a private-profile owner\'s board comments from non-followers with the honest 404', async () => {
  const { app } = await buildApp();
  try {
    const anon = await comments(app, `/moodboards/${BOARD}/comments`);
    assert.equal(anon.statusCode, 404);
    assert.deepEqual(anon.json(), { ok: false, error: 'Moodboard not found' });

    const outsider = await comments(app, `/moodboards/${BOARD}/comments`, OUTSIDER);
    assert.equal(outsider.statusCode, 404);
    assert.deepEqual(outsider.json(), { ok: false, error: 'Moodboard not found' });

    // The public-profile creator's board stays open to everyone.
    const open = await comments(app, `/moodboards/${PUBLIC_BOARD}/comments`);
    assert.equal(open.statusCode, 200);
    assert.deepEqual((open.json() as { items: unknown[] }).items, []);
  } finally {
    await app.close();
  }
});

// ── GET /posters/:posterId/moodboard — the board data behind a moodboard-type poster ──
// A moodboard poster exposes its board's items to the poster's viewers, so
// the board read policy must hold here too — otherwise the poster is a side
// door around a private profile.

const POSTER = 'poster_mb_1';

test('GET /posters/:posterId/moodboard gates the board data with the same policy — honest 404 for non-followers, full board for followers/owner/members', async () => {
  const db = fakeDb();
  {
    // Script the poster row for the moodboard-content lookup on top of the
    // shared board fake.
    const originalQuery = db.query;
    const dbWithPoster = {
      ...db,
      query: async (raw: string, params?: unknown[]) => {
        const text = raw.replace(/\s+/g, ' ');
        if (/FROM posters WHERE id = \$1/.test(text)) {
          return { rows: [{ content_type: 'moodboard', moodboard_id: BOARD }], rowCount: 1 };
        }
        if (/FROM moodboard_items WHERE moodboard_id = \$1/.test(text)) {
          return {
            rows: [{
              id: 'item-1', listing_id: 'lst-1', media_url: 'https://cdn.test/i.jpg',
              title: 'Item', price_gbp: 5, position_x: 0.5, position_y: 0.5,
              rotation: 0, scale: 1, sort_order: 0,
            }],
            rowCount: 1,
          };
        }
        return originalQuery(raw, params);
      },
    };
    const posterApp = Fastify();
    posterApp.addHook('preHandler', async (request) => {
      const userId = request.headers['x-test-user'] as string | undefined;
      if (userId) {
        request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
      }
    });
    registerPosterRoutes({
      app: posterApp,
      db: dbWithPoster as unknown as Pool,
      resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? '',
    });
    await posterApp.ready();

    const fetchBoard = (userId?: string) =>
      posterApp.inject({
        method: 'GET',
        url: `/posters/${POSTER}/moodboard`,
        ...(userId ? { headers: { 'x-test-user': userId } } : {}),
      });

    // Anonymous + non-follower: the honest 404, same shape as the detail read.
    const anon = await fetchBoard();
    assert.equal(anon.statusCode, 404);
    assert.deepEqual(anon.json(), { ok: false, error: 'Moodboard not found' });

    const outsider = await fetchBoard(OUTSIDER);
    assert.equal(outsider.statusCode, 404);

    // Follower, owner, member: the full board.
    for (const viewer of [FOLLOWER, OWNER, MEMBER]) {
      const res = await fetchBoard(viewer);
      assert.equal(res.statusCode, 200, `viewer ${viewer} must read the board`);
      const body = res.json() as { ok: boolean; moodboard: { id: string; items: unknown[] } };
      assert.equal(body.moodboard.id, BOARD);
      assert.equal(body.moodboard.items.length, 1);
    }

    await posterApp.close();
  }
});

test('GET /moodboards/:id/comments serves the owner and followers; members keep the grant the owner extended', async () => {
  const { app } = await buildApp();
  try {
    // The owner always sees their own board's comments.
    const owner = await comments(app, `/moodboards/${BOARD}/comments`, OWNER);
    assert.equal(owner.statusCode, 200);
    assert.equal((owner.json() as { items: Array<{ id: string }> }).items.length, 1);

    // Followers pass the gate — the same leg the looks gate runs.
    const follower = await comments(app, `/moodboards/${BOARD}/comments`, FOLLOWER);
    assert.equal(follower.statusCode, 200);
    assert.equal((follower.json() as { items: Array<{ id: string }> }).items.length, 1);

    // Active membership is the owner's explicit grant — a member who does
    // not follow keeps access, exactly as the per-board private rule has
    // always honoured.
    const member = await comments(app, `/moodboards/${BOARD}/comments`, MEMBER);
    assert.equal(member.statusCode, 200);
    assert.equal((member.json() as { items: Array<{ id: string }> }).items.length, 1);
  } finally {
    await app.close();
  }
});