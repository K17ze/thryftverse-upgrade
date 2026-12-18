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
 * Two later side doors on the same policy are locked here as well:
 *   - GET /moodboards/:id/operations (the op-log catchup read) must answer
 *     the board read's ONE access predicate — its item.add payloads carry
 *     declared mediaUrl/title/caption + source ids, so a visibility-only
 *     check leaked a private-profile creator's public board log while the
 *     detail read 404'd, AND 404'd the active members the route's own
 *     contract (and the client's conflict-catchup) depends on;
 *   - GET /posters/:posterId/moodboard gates the board but its ITEMS ride
 *     the same re-resolve seam as every /moodboards read: a look source
 *     since deleted or downgraded degrades honestly (empty mediaUrl +
 *     sourceUnavailable), never the add-time snapshot.
 *
 * The pool below is an in-memory model of moodboards / users / user_follows
 * / moodboard_members / moodboard_comments / moodboard_operations / looks.
 * The route applies the real predicate; the model supplies the gate inputs
 * the SQL selects.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';
import { registerPosterRoutes } from '../posters.js';

const BOARD = 'board-gated';
const PRIVATE_BOARD = 'board-private'; // private board on the private-profile owner
const OWNER = 'user-owner';        // private profile
const PUBLIC_OWNER = 'user-public-owner';
const PUBLIC_BOARD = 'board-open';
const FOLLOWER = 'user-follower';  // follows OWNER
const OUTSIDER = 'user-outsider';  // follows nobody
const MEMBER = 'user-member';      // active member (viewer on BOARD, editor on PRIVATE_BOARD), does NOT follow OWNER
const POSTER = 'poster_mb_1';
const POSTER_LOOK = 'look-poster-1';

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
    [`${PRIVATE_BOARD}:${MEMBER}`, 'editor'],
  ]);

  const boards = new Map<string, Row>([
    [BOARD, { id: BOARD, creator_id: OWNER, visibility: 'public', deleted_at: null }],
    [PUBLIC_BOARD, { id: PUBLIC_BOARD, creator_id: PUBLIC_OWNER, visibility: 'public', deleted_at: null }],
    [PRIVATE_BOARD, { id: PRIVATE_BOARD, creator_id: OWNER, visibility: 'private', deleted_at: null }],
  ]);

  const comments: Row[] = [
    {
      id: 'comment-1', board_id: BOARD, author_id: OWNER, item_id: null,
      body: 'owner comment', resolved: false, resolved_by: null, resolved_at: null,
      created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
      author_name: 'Owner', author_avatar: null,
    },
  ];

  // The boards' op logs — the item.add payload carries the DECLARED
  // media/title/source fields verbatim, which is why its read gate matters.
  const operations: Row[] = [
    {
      id: 'op-1', board_id: BOARD, actor_id: OWNER, client_operation_id: 'cop-1',
      base_revision: 0, applied_revision: 1, operation_type: 'item.add', item_id: null,
      payload: { mediaUrl: 'https://cdn.test/declared.jpg', title: 'Declared title', lookId: 'look-x', listingId: 'lst-x' },
      created_at: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'op-2', board_id: PRIVATE_BOARD, actor_id: MEMBER, client_operation_id: 'cop-2',
      base_revision: 0, applied_revision: 1, operation_type: 'board.rename', item_id: null,
      payload: { title: 'Renamed' },
      created_at: '2026-01-01T00:01:00.000Z',
    },
  ];

  // The live looks the shared item-read seam re-resolves — mutable between
  // the add and the read, exactly like production.
  const looks = new Map<string, Row>([
    [POSTER_LOOK, {
      id: POSTER_LOOK, creator_id: PUBLIC_OWNER, status: 'published', visibility: 'public',
      title: 'Live title', media_url: 'https://cdn.test/live.jpg', media_type: 'image', poster_url: null,
    }],
  ]);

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

    // Ops-log read (GET /moodboards/:id/operations) — ops applied after
    // `since`. Params: [boardId, since].
    if (/FROM moodboard_operations/.test(t)) {
      const [boardId, since] = (params ?? []) as [string, number];
      return of<T>(
        operations.filter(
          (op) => op.board_id === boardId && Number(op.applied_revision) > Number(since),
        ),
      );
    }

    // Comment list.
    if (/FROM moodboard_comments/.test(t)) {
      const [boardId] = (params ?? []) as [string];
      return of<T>(comments.filter((c) => c.board_id === boardId));
    }

    // resolveVisibleLookSources — the batch look-visibility query the shared
    // item-read seam runs (moodboard detail AND the poster moodboard read).
    // The fake returns the raw joined rows; the ROUTE applies the one
    // look-visibility policy.
    if (/FROM looks l/.test(t)) {
      const viewer = (params?.[0] as string | null) ?? null;
      const ids = (params?.[1] as string[] | undefined) ?? [];
      const rows = ids
        .map((id) => looks.get(id))
        .filter((look): look is Row => look != null)
        .map((look) => {
          const creator = users.get(String(look.creator_id));
          return {
            ...look,
            creator_private: creator ? creator.private_profile : null,
            creator_name: null,
            creator_avatar: null,
            viewer_follows_creator:
              Boolean(viewer) && follows.has(`${viewer}:${look.creator_id}`),
          };
        });
      return of<T>(rows);
    }

    return empty<T>();
  }

  return { users, follows, members, boards, comments, operations, looks, query };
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

// ── GET /moodboards/:id/operations — the op-log catchup read ──
// The op log carries the board's edit history: item.add payloads hold the
// declared mediaUrl/title/caption + source ids verbatim. Its gate is the
// board read's ONE access predicate — a visibility-only check both leaked
// a private-profile creator's public board log to everyone (while the
// detail read 404'd) and 404'd the active members the route's own contract
// and the client's conflict-catchup depend on.

test('GET /moodboards/:id/operations gates the op log with the board-read predicate — private-profile boards withheld, members keep the grant', async () => {
  const { app } = await buildApp();
  try {
    const opsGet = (url: string, userId?: string) =>
      app.inject({
        method: 'GET',
        url,
        ...(userId ? { headers: { 'x-test-user': userId } } : {}),
      });

    // The private-profile owner's PUBLIC board: the detail read answers a
    // non-follower an honest 404, so the op log must too — the declared
    // payload never becomes a side door around the board read.
    const anon = await opsGet(`/moodboards/${BOARD}/operations?since=0`);
    assert.equal(anon.statusCode, 404);
    assert.deepEqual(anon.json(), { ok: false, error: 'Moodboard not found' });

    const outsider = await opsGet(`/moodboards/${BOARD}/operations?since=0`, OUTSIDER);
    assert.equal(outsider.statusCode, 404);

    // A follower of the private-profile creator passes the gate — the same
    // leg the detail read runs — and reads the log with its payload.
    const follower = await opsGet(`/moodboards/${BOARD}/operations?since=0`, FOLLOWER);
    assert.equal(follower.statusCode, 200);
    const followerBody = follower.json() as { items: Array<{ id: string }> };
    assert.equal(followerBody.items.length, 1);
    assert.equal(followerBody.items[0].id, 'op-1');

    // The owner always reads their own log.
    const owner = await opsGet(`/moodboards/${BOARD}/operations?since=0`, OWNER);
    assert.equal(owner.statusCode, 200);

    // `since` still filters — ops at or below the base revision stay out.
    const caughtUp = await opsGet(`/moodboards/${BOARD}/operations?since=1`, FOLLOWER);
    assert.equal(caughtUp.statusCode, 200);
    assert.equal((caughtUp.json() as { items: unknown[] }).items.length, 0);

    // A PRIVATE board's log: the member leg. The conflict-catchup caller is
    // the board's own editor — an accepted member must not 404 on their own
    // board's log (the old visibility-only check 404'd members here despite
    // the route's documented contract).
    const member = await opsGet(`/moodboards/${PRIVATE_BOARD}/operations?since=0`, MEMBER);
    assert.equal(member.statusCode, 200);
    assert.equal((member.json() as { items: Array<{ id: string }> }).items.length, 1);

    // Non-members still cannot read a private board's log.
    const gated = await opsGet(`/moodboards/${PRIVATE_BOARD}/operations?since=0`, OUTSIDER);
    assert.equal(gated.statusCode, 404);
    const anonPrivate = await opsGet(`/moodboards/${PRIVATE_BOARD}/operations?since=0`);
    assert.equal(anonPrivate.statusCode, 404);
  } finally {
    await app.close();
  }
});

// ── GET /posters/:posterId/moodboard — the item-level re-resolve ──
// The board gate alone is not the whole contract: the poster's items ride
// the same re-resolve seam as every /moodboards read, so a look source
// since deleted or downgraded degrades honestly through the poster wire —
// empty mediaUrl + sourceUnavailable — instead of leaking the add-time
// snapshot media URL the item row still carries.

test('GET /posters/:posterId/moodboard degrades a since-invisible look source instead of leaking its snapshot media', async () => {
  const db = fakeDb();
  // Script the poster row + one look-sourced item carrying the ADD-TIME
  // snapshot on top of the shared board fake.
  const originalQuery = db.query;
  const dbWithLooks = {
    ...db,
    query: async (raw: string, params?: unknown[]) => {
      const text = raw.replace(/\s+/g, ' ');
      if (/FROM posters WHERE id = \$1/.test(text)) {
        return { rows: [{ content_type: 'moodboard', moodboard_id: PUBLIC_BOARD }], rowCount: 1 };
      }
      if (/FROM moodboard_items WHERE moodboard_id = \$1/.test(text)) {
        return {
          rows: [{
            id: 'item-look-poster', moodboard_id: PUBLIC_BOARD, listing_id: null,
            source_type: 'look', source_look_id: POSTER_LOOK, media_type: 'image',
            media_url: 'https://cdn.test/snapshot-at-add-time.jpg', poster_url: '',
            aspect_ratio: 1, media_asset_id: null, title: 'Snapshot title',
            price_gbp: 5, caption: '', position_x: 0.5, position_y: 0.5,
            rotation: 0, scale: 1, sort_order: 0,
            created_at: '2026-01-01T00:00:00.000Z', revision: 1, deleted_at: null,
            item_media: null,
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
    db: dbWithLooks as unknown as Pool,
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? '',
  });
  await posterApp.ready();

  type PosterItem = { mediaUrl: string; title: string; sourceUnavailable: boolean };
  const fetchItem = async (): Promise<PosterItem> => {
    const res = await posterApp.inject({ method: 'GET', url: `/posters/${POSTER}/moodboard` });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; moodboard: { items: PosterItem[] } };
    assert.equal(body.moodboard.items.length, 1);
    return body.moodboard.items[0];
  };

  try {
    // The look is public and published — the LIVE media and title win over
    // the add-time snapshot (the look is the source of truth).
    const live = await fetchItem();
    assert.equal(live.sourceUnavailable, false);
    assert.equal(live.mediaUrl, 'https://cdn.test/live.jpg');
    assert.equal(live.title, 'Live title');

    // The creator downgrades the look to the private tier after curation —
    // the poster viewer must get the honest degradation, never the snapshot
    // media URL the item row still carries.
    db.looks.get(POSTER_LOOK)!.visibility = 'private';
    const degraded = await fetchItem();
    assert.equal(degraded.sourceUnavailable, true);
    assert.equal(degraded.mediaUrl, '');

    // The source is hard-deleted — the same degradation.
    db.looks.delete(POSTER_LOOK);
    const deleted = await fetchItem();
    assert.equal(deleted.sourceUnavailable, true);
    assert.equal(deleted.mediaUrl, '');
  } finally {
    await posterApp.close();
  }
});