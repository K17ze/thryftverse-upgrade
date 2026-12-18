/**
 * Moodboard look-source read contract — the re-resolve decision (looks
 * backlog item 4).
 *
 * Look-sourced board items RE-RESOLVE against their live source row at read
 * time (the look is the source of truth): creator edits propagate, and a
 * source that is gone or downgraded to a tier the viewer cannot pass
 * degrades honestly — empty media + `sourceUnavailable` — instead of
 * rendering a stale snapshot the viewer has no right to see.
 *
 * Registers the real `registerMoodboardRoutes` against a stateful fake
 * `pg.Pool` and exercises GET /moodboards/:id (the board read every viewer
 * and the editor go through):
 *   - live media + title win over the add-time snapshot;
 *   - the source creator's attribution rides the item;
 *   - a deleted source look never renders (looks are hard-deleted);
 *   - an invisible source look (private tier / private profile) degrades
 *     for a viewer who cannot access it and stays live for one who can.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { registerMoodboardRoutes } from '../moodboards.js';

const CURATOR = 'user-curator';
const CREATOR = 'user-creator';
const FOLLOWER = 'user-follower';
const BOARD = 'board-x';
const ITEM = 'item-look';
const LOOK = 'look-a';

type Row = Record<string, unknown>;

interface SeededItem extends Row {
  media_url?: string;
}

function fakeDb() {
  const users = new Map<string, Row>([
    [CURATOR, { id: CURATOR, display_name: 'Curator', avatar: null, private_profile: false }],
    [CREATOR, { id: CREATOR, display_name: 'Creator', avatar: 'https://cdn.example.com/creator.png', private_profile: false }],
    [FOLLOWER, { id: FOLLOWER, display_name: 'Follower', avatar: null, private_profile: false }],
  ]);
  const follows = new Set<string>([`${FOLLOWER}:${CREATOR}`]);

  const board: Row = {
    id: BOARD,
    creator_id: CURATOR,
    title: 'Curated looks',
    description: '',
    visibility: 'public',
    cover_image_url: '',
    theme: 'theme-linen',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    revision: 1,
    deleted_at: null,
    updated_by: null,
    curator_name: 'Curator',
    curator_avatar: null,
  };

  // The look's live row — mutable between the add and the read, exactly
  // like production where the creator edits or unpublishes after curation.
  const looks = new Map<string, Row>([
    [LOOK, {
      id: LOOK,
      creator_id: CREATOR,
      status: 'published',
      visibility: 'public',
      title: 'Original title',
      media_url: 'https://cdn.example.com/original.jpg',
      media_type: 'image',
      poster_url: null,
    }],
  ]);

  // The board's look-sourced item — carries the ADD-TIME snapshot, which a
  // correct read must never render once the source has moved on.
  const items = new Map<string, Row>([
    [ITEM, {
      id: ITEM,
      moodboard_id: BOARD,
      listing_id: null,
      source_type: 'look',
      source_look_id: LOOK,
      media_type: 'image',
      media_url: 'https://cdn.example.com/snapshot-at-add-time.jpg',
      poster_url: '',
      aspect_ratio: 1,
      media_asset_id: null,
      title: 'Snapshot title',
      price_gbp: 0,
      caption: '',
      position_x: 0.5,
      position_y: 0.5,
      rotation: 0,
      scale: 1,
      sort_order: 0,
      created_at: '2026-01-01T00:00:00.000Z',
      revision: 1,
      deleted_at: null,
      item_media: null,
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
    const t = text.trim();
    if (/^(BEGIN|COMMIT|ROLLBACK)/.test(t)) return empty<T>();

    // GET /moodboards/:id — board row + viewer role join + the privacy-gate
    // inputs the route's access predicate reads (creator_private from the
    // creator's users row, viewer_follows_creator from the follow edge).
    if (/mm\.role AS viewer_role/.test(text)) {
      const boardId = String(params?.[0]);
      const viewer = (params?.[1] as string | null) ?? null;
      if (boardId !== board.id || board.deleted_at) return empty<T>();
      const creator = users.get(String(board.creator_id));
      return of<T>([{
        ...board,
        viewer_role: null,
        creator_private: creator ? creator.private_profile : null,
        viewer_follows_creator: Boolean(viewer) && follows.has(`${viewer}:${board.creator_id}`),
      }]);
    }

    // The board's item read.
    if (/FROM moodboard_items\s+WHERE moodboard_id = \$1/.test(text)) {
      const rows = [...items.values()].filter(
        (item) => item.moodboard_id === params?.[0] && item.deleted_at === null,
      );
      return of<T>(rows);
    }

    // resolveVisibleLookSources — the batch visibility query. The fake
    // returns raw joined rows; the ROUTE applies the visibility policy.
    if (/FROM looks l/.test(text)) {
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
            creator_name: creator?.display_name ?? null,
            creator_avatar: creator?.avatar ?? null,
            viewer_follows_creator:
              Boolean(viewer) && follows.has(`${viewer}:${look.creator_id}`),
          };
        });
      return of<T>(rows);
    }

    return empty<T>();
  }

  return { users, follows, looks, items, board, query };
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();
  // Mirrors production: anonymous callers carry no authUser; the
  // `x-test-user` header acts as a signed-in viewer.
  app.addHook('preHandler', async (request, reply) => {
    const userId = request.headers['x-test-user'] as string | undefined;
    if (userId) {
      request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
    }
    void reply;
  });
  registerMoodboardRoutes({
    app,
    db: db as unknown as Pool,
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? '',
    ensureUserExists: async () => {},
  });
  await app.ready();
  return { app, db };
}

const getBoard = (app: Awaited<ReturnType<typeof buildApp>>['app'], userId?: string) =>
  app.inject({
    method: 'GET',
    url: `/moodboards/${BOARD}`,
    ...(userId ? { headers: { 'x-test-user': userId } } : {}),
  });

type MappedItem = {
  sourceType: string;
  sourceLookId: string | null;
  imageUri: string;
  videoUri: string;
  mediaType: string;
  title: string;
  sourceCreator: { id: string; name: string | null; avatar: string | null } | null;
  sourceUnavailable: boolean;
};

const firstItem = (body: { items: MappedItem[] }): MappedItem => {
  assert.equal(body.items.length, 1);
  return body.items[0];
};

test('GET /moodboards/:id re-resolves a look item against the live source', async () => {
  const { app, db } = await buildApp();
  try {
    // The creator edited the look after it was curated: new media, new title.
    db.looks.get(LOOK)!.media_url = 'https://cdn.example.com/edited.jpg';
    db.looks.get(LOOK)!.title = 'Edited title';

    const res = await getBoard(app);
    assert.equal(res.statusCode, 200);
    const item = firstItem(res.json() as { items: MappedItem[] });
    assert.equal(item.sourceType, 'look');
    assert.equal(item.sourceLookId, LOOK);
    // The LIVE media wins — the add-time snapshot never renders.
    assert.equal(item.imageUri, 'https://cdn.example.com/edited.jpg');
    assert.equal(item.title, 'Edited title');
    assert.equal(item.sourceUnavailable, false);
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id carries the source creator attribution on look items', async () => {
  const { app } = await buildApp();
  try {
    const res = await getBoard(app);
    assert.equal(res.statusCode, 200);
    const item = firstItem(res.json() as { items: MappedItem[] });
    assert.deepEqual(item.sourceCreator, {
      id: CREATOR,
      name: 'Creator',
      avatar: 'https://cdn.example.com/creator.png',
    });
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id degrades a deleted source look honestly — never a stale tile', async () => {
  const { app, db } = await buildApp();
  try {
    // Looks are hard-deleted; the item row survives (no FK cascade).
    db.looks.delete(LOOK);

    const res = await getBoard(app);
    assert.equal(res.statusCode, 200);
    const item = firstItem(res.json() as { items: MappedItem[] });
    assert.equal(item.sourceUnavailable, true);
    assert.equal(item.imageUri, '');
    assert.equal(item.videoUri, '');
    assert.equal(item.sourceCreator, null);
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id hides a source look downgraded below the viewer tier', async () => {
  const { app, db } = await buildApp();
  try {
    // The creator moved the look to the followers tier after curation.
    db.looks.get(LOOK)!.visibility = 'followers';

    // An anonymous / non-following viewer: the source is invisible, so the
    // item degrades instead of rendering media they cannot access.
    const anon = await getBoard(app);
    assert.equal(anon.statusCode, 200);
    const anonItem = firstItem(anon.json() as { items: MappedItem[] });
    assert.equal(anonItem.sourceUnavailable, true);
    assert.equal(anonItem.imageUri, '');

    // The follower still passes the gate — the live media renders.
    const followed = await getBoard(app, FOLLOWER);
    assert.equal(followed.statusCode, 200);
    const followedItem = firstItem(followed.json() as { items: MappedItem[] });
    assert.equal(followedItem.sourceUnavailable, false);
    assert.equal(followedItem.imageUri, 'https://cdn.example.com/original.jpg');
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id hides a private-tier source look from every non-creator viewer', async () => {
  const { app, db } = await buildApp();
  try {
    // The private tier is creator-only — even a follower cannot pass it.
    db.looks.get(LOOK)!.visibility = 'private';

    const anon = await getBoard(app);
    assert.equal(anon.statusCode, 200);
    const anonItem = firstItem(anon.json() as { items: MappedItem[] });
    assert.equal(anonItem.sourceUnavailable, true);
    assert.equal(anonItem.imageUri, '');

    const followed = await getBoard(app, FOLLOWER);
    assert.equal(followed.statusCode, 200);
    const followedItem = firstItem(followed.json() as { items: MappedItem[] });
    assert.equal(followedItem.sourceUnavailable, true);
    assert.equal(followedItem.imageUri, '');
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id withholds a private-profile curator\'s board from non-followers and answers followers — mirroring the looks gate exactly', async () => {
  const { app, db } = await buildApp();
  try {
    // The board curator turns their profile private: the board follows the
    // looks rule — hidden from non-followers, visible to followers.
    (db.users.get(CURATOR) as Row).private_profile = true;
    db.follows.add(`${FOLLOWER}:${CURATOR}`);

    const anon = await getBoard(app);
    assert.equal(anon.statusCode, 404);
    assert.equal((anon.json() as { ok: boolean }).ok, false);

    const outsider = await getBoard(app, 'user-outsider');
    assert.equal(outsider.statusCode, 404);

    // FOLLOWER follows CURATOR — the follower leg of canViewPrivateSocialContent.
    const followed = await getBoard(app, FOLLOWER);
    assert.equal(followed.statusCode, 200);

    // The owner always sees their own board.
    const owner = await getBoard(app, CURATOR);
    assert.equal(owner.statusCode, 200);
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id keeps item-level look visibility independent — a visible board never leaks an invisible look', async () => {
  const { app, db } = await buildApp();
  try {
    // The board curator goes private; the LOOK belongs to a different
    // private-profile creator the board viewer does NOT follow.
    (db.users.get(CURATOR) as Row).private_profile = true;
    db.follows.add(`${FOLLOWER}:${CURATOR}`);
    const LOOK_CREATOR = 'user-look-private';
    db.users.set(LOOK_CREATOR, {
      id: LOOK_CREATOR, display_name: 'Look private', avatar: null, private_profile: true,
    });
    db.looks.get(LOOK)!.creator_id = LOOK_CREATOR;

    // The follower passes the BOARD gate (follows CURATOR) but must not
    // receive the look's media — item-level visibility composes on top.
    const followed = await getBoard(app, FOLLOWER);
    assert.equal(followed.statusCode, 200);
    const item = firstItem(followed.json() as { items: MappedItem[] });
    assert.equal(item.sourceUnavailable, true);
    assert.equal(item.imageUri, '');
    assert.equal(item.videoUri, '');

    // A viewer who follows BOTH creators sees the live look.
    db.follows.add(`${FOLLOWER}:${LOOK_CREATOR}`);
    const both = await getBoard(app, FOLLOWER);
    assert.equal(both.statusCode, 200);
    const bothItem = firstItem(both.json() as { items: MappedItem[] });
    assert.equal(bothItem.sourceUnavailable, false);
    assert.equal(bothItem.imageUri, 'https://cdn.example.com/original.jpg');
  } finally {
    await app.close();
  }
});

test('GET /moodboards/:id keeps the curator\'s own look live at any tier', async () => {
  const { app, db } = await buildApp();
  try {
    // The board curator's own look, downgraded to the private tier — the
    // owner-leg of the policy keeps it accessible to its creator.
    db.looks.get(LOOK)!.creator_id = CURATOR;
    db.looks.get(LOOK)!.visibility = 'private';

    const res = await getBoard(app, CURATOR);
    assert.equal(res.statusCode, 200);
    const item = firstItem(res.json() as { items: MappedItem[] });
    assert.equal(item.sourceUnavailable, false);
    assert.equal(item.imageUri, 'https://cdn.example.com/original.jpg');
  } finally {
    await app.close();
  }
});