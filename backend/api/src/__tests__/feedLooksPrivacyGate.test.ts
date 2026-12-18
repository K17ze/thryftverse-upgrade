import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerFeedRoutes } from '../routes/feed.js';

/**
 * Feed privacy gate — the P0 back door around the private-profile policy.
 *
 * The looks routes already gate GET /looks, look detail and related looks
 * with the shared SQL mirror (looks.ts lookVisibilityConditionSql, which
 * mirrors users.ts canViewPrivateSocialContent). The feeds selected looks
 * with only status='published', so a private-profile creator's public-tier
 * looks — and every followers-tier and private-tier look in the system —
 * leaked into /feed/looks, /feed/home, /feed/following and /feed/discover.
 *
 * These tests pin the mirror on every feed looks selection: the executed SQL
 * must carry the gate legs, and the pool answers look rows through a
 * test-side mirror of the same policy (users.ts + the per-look tier). If the
 * gate is ever dropped from a feed query, the mirror is bypassed and the
 * leak assertions below fail.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

function createReply() {
  return {
    statusCode: 200,
    code(statusCode: number) { this.statusCode = statusCode; return this; },
    send(payload: unknown) { return payload; },
  };
}

interface UserRow { id: string; private_profile: boolean; }
interface FollowRow { follower_id: string; following_id: string; }
interface LookRow {
  id: string;
  creator_id: string;
  status: 'draft' | 'published' | 'archived';
  visibility: 'public' | 'followers' | 'private';
  created_at: string;
}

interface PrivacyModel {
  users: UserRow[];
  follows: FollowRow[];
  looks: LookRow[];
}

/**
 * Test-side mirror of the look access policy (users.ts
 * canViewPrivateSocialContent + the per-look tier) — the same policy
 * profileSocialPrivacyGate.test.ts pins. Written from the policy, not
 * copied from the SQL string; the SQL is pinned by the gate-leg assertions.
 */
function simulateLookAccess(
  look: LookRow,
  viewerId: string | null | undefined,
  model: PrivacyModel
): boolean {
  if (viewerId && look.creator_id === viewerId) return true;
  if (look.status !== 'published') return false;
  const creator = model.users.find((u) => u.id === look.creator_id);
  // Fail-closed: a missing creator row reads as private.
  const creatorPrivate = creator ? creator.private_profile === true : true;
  const follows = Boolean(viewerId) && model.follows.some(
    (f) => f.follower_id === viewerId && f.following_id === look.creator_id
  );
  if (creatorPrivate && !follows) return false;
  if (look.visibility === 'public') return true;
  if (look.visibility === 'followers') return follows;
  return false;
}

const hoursAgo = (h: number) => new Date(Date.now() - h * 60 * 60 * 1000).toISOString();

function feedPrivacyModel(): PrivacyModel {
  return {
    users: [
      { id: 'creator', private_profile: true },
      { id: 'public_creator', private_profile: false },
      { id: 'follower', private_profile: false },
      { id: 'outsider', private_profile: false },
    ],
    follows: [
      { follower_id: 'follower', following_id: 'creator' },
      { follower_id: 'follower', following_id: 'public_creator' },
    ],
    looks: [
      // Private profile — reachable only by followers (public tier) and the creator.
      { id: 'look_private_pub', creator_id: 'creator', status: 'published', visibility: 'public', created_at: hoursAgo(1) },
      { id: 'look_private_followers', creator_id: 'creator', status: 'published', visibility: 'followers', created_at: hoursAgo(2) },
      { id: 'look_private_tier', creator_id: 'creator', status: 'published', visibility: 'private', created_at: hoursAgo(3) },
      // Public profile — the followers tier is the follow edge, not profile privacy.
      { id: 'look_open_public', creator_id: 'public_creator', status: 'published', visibility: 'public', created_at: hoursAgo(4) },
      { id: 'look_open_followers', creator_id: 'public_creator', status: 'published', visibility: 'followers', created_at: hoursAgo(5) },
    ],
  };
}

const isFeedLooksQuery = (text: string) =>
  text.includes('FROM looks l LEFT JOIN users u');

const isFollowingLooksQuery = (text: string) =>
  isFeedLooksQuery(text) &&
  text.includes('JOIN user_follows uf ON uf.following_id = l.creator_id');

function createFeedPrivacyPool(model: PrivacyModel) {
  const executed: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    executed.push(text);

    if (isFeedLooksQuery(text)) {
      // The gate must be present in the query; without it the pool would be
      // answering an ungated query and the leak assertions below fail.
      const gated = text.includes('private_profile IS NOT TRUE')
        && text.includes("l.visibility = 'followers'");
      const viewerMatch = text.match(/uf\.follower_id = \$(\d+)/);
      const viewerId = viewerMatch ? (params[Number(viewerMatch[1]) - 1] as string | null) : null;

      const rows = model.looks
        .filter((l) => l.status === 'published')
        .filter((l) => {
          if (!isFollowingLooksQuery(text)) return true;
          // /feed/following joins the follow graph — only followed creators.
          return Boolean(viewerId) && model.follows.some(
            (f) => f.follower_id === viewerId && f.following_id === l.creator_id
          );
        })
        .filter((l) => (gated ? simulateLookAccess(l, viewerId, model) : true))
        .map((l) => ({
          id: l.id,
          creator_id: l.creator_id,
          title: `Look ${l.id}`,
          media_url: `https://cdn.test/${l.id}.jpg`,
          cover_media: null,
          created_at: l.created_at,
        }));
      return { rows, rowCount: rows.length };
    }

    // Everything else (listings, posters, moodboards, identity decoration,
    // promotion serving) stays empty — the fixture is looks-only.
    return { rows: [], rowCount: 0 };
  };
  return { pool: { query } as unknown as Pool, executed };
}

function registerFeeds(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerFeedRoutes({ app, db, readDb: db });
  return handlers;
}

const request = (userId: string | null, query: Record<string, unknown> = {}) => ({
  authUser: userId ? { userId } : undefined,
  query,
  body: {},
  params: {},
  log: { error() {}, warn() {} },
});

/** Every executed feed looks query must carry both gate legs. */
function assertLooksQueriesGated(executed: string[], label: string) {
  const looksQueries = executed.filter(isFeedLooksQuery);
  assert.ok(looksQueries.length > 0, `${label}: a looks query must have executed`);
  for (const q of looksQueries) {
    assert.ok(
      q.includes('private_profile IS NOT TRUE'),
      `${label}: the looks query must carry the private-profile gate`
    );
    assert.ok(
      q.includes("l.visibility = 'followers'"),
      `${label}: the looks query must carry the per-look tier legs`
    );
  }
}

// /feed/home prefixes ids ("look:<id>"), /feed/following carries
// activityType/entityId, /feed/discover and /feed/looks carry the bare id.
const lookIdsOf = (items: Array<{ type?: string; activityType?: string; id?: string; entityId?: string; data?: { id?: string } }>) =>
  items
    .filter((i) => i.type === 'look' || i.activityType === 'look')
    .map((i) => i.data?.id ?? i.entityId ?? i.id ?? '');

// ── GET /feed/looks ──────────────────────────────────────────────────────────

test('the looks feed hides a private creator\'s looks from non-followers and pins the gate in SQL', async () => {
  const model = feedPrivacyModel();
  const { pool, executed } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const anon = await handlers.get('GET /feed/looks')!(request(null), createReply());
  assert.deepEqual(anon.items.map((i: { id: string }) => i.id), ['look_open_public']);

  const outsider = await handlers.get('GET /feed/looks')!(request('outsider'), createReply());
  assert.deepEqual(outsider.items.map((i: { id: string }) => i.id), ['look_open_public']);

  assertLooksQueriesGated(executed, '/feed/looks');
});

test('the looks feed serves followers-tier and public-tier looks to followers, never the private tier', async () => {
  const model = feedPrivacyModel();
  const { pool } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const res = await handlers.get('GET /feed/looks')!(request('follower'), createReply());
  const ids = res.items.map((i: { id: string }) => i.id).sort();
  // The follower follows both creators: public + followers tiers pass,
  // the private tier stays creator-only.
  assert.deepEqual(ids, [
    'look_open_followers',
    'look_open_public',
    'look_private_followers',
    'look_private_pub',
  ]);
  assert.ok(!ids.includes('look_private_tier'), 'private-tier looks are creator-only');
});

// ── GET /feed/home ───────────────────────────────────────────────────────────

test('the home feed leaks zero looks of a private creator to a non-follower', async () => {
  const model = feedPrivacyModel();
  const { pool, executed } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const res = await handlers.get('GET /feed/home')!(request('outsider'), createReply());
  const ids = lookIdsOf(res.items);
  assert.ok(
    !ids.some((id) => id.startsWith('look_private_')),
    `home feed must not carry private creator looks, got ${ids.join(', ')}`
  );
  assert.ok(ids.includes('look_open_public'), 'public looks stay visible to everyone');
  assertLooksQueriesGated(executed, '/feed/home');
});

test('the home feed gives followers the followers tier and withholds the private tier', async () => {
  const model = feedPrivacyModel();
  const { pool } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const res = await handlers.get('GET /feed/home')!(request('follower'), createReply());
  const ids = lookIdsOf(res.items).sort();
  assert.deepEqual(ids, [
    'look_open_followers',
    'look_open_public',
    'look_private_followers',
    'look_private_pub',
  ]);
});

// ── GET /feed/following ──────────────────────────────────────────────────────

test('the following feed excludes private-tier looks even from the creator\'s followers', async () => {
  const model = feedPrivacyModel();
  const { pool, executed } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const res = await handlers.get('GET /feed/following')!(request('follower'), createReply());
  const ids = lookIdsOf(res.items).sort();
  // follower follows creator + public_creator: public and followers tiers pass,
  // the private tier stays creator-only.
  assert.deepEqual(ids, [
    'look_open_followers',
    'look_open_public',
    'look_private_followers',
    'look_private_pub',
  ]);
  assertLooksQueriesGated(executed, '/feed/following');
});

// ── GET /feed/discover ───────────────────────────────────────────────────────

test('discovery leaks zero looks of a private creator to a non-follower and pins the gate in SQL', async () => {
  const model = feedPrivacyModel();
  const { pool, executed } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const res = await handlers.get('GET /feed/discover')!(request(null), createReply());
  const ids = lookIdsOf(res.items);
  assert.ok(
    !ids.some((id) => id.startsWith('look_private_')),
    `discovery must not carry private creator looks, got ${ids.join(', ')}`
  );
  assert.ok(ids.includes('look_open_public'), 'public looks stay visible to anonymous callers');
  assertLooksQueriesGated(executed, '/feed/discover');
});

test('discovery gives followers the followers tier and withholds the private tier', async () => {
  const model = feedPrivacyModel();
  const { pool } = createFeedPrivacyPool(model);
  const handlers = registerFeeds(pool);

  const res = await handlers.get('GET /feed/discover')!(request('follower'), createReply());
  const ids = lookIdsOf(res.items).sort();
  assert.deepEqual(ids, [
    'look_open_followers',
    'look_open_public',
    'look_private_followers',
    'look_private_pub',
  ]);
});

// ── GET /feed/discover — moodboards ──────────────────────────────────────────
// The boards half of the same policy: a private-profile creator's boards are
// hidden from discovery for non-followers (the profile copy: "Looks, Boards
// and follower lists are hidden from people who don't follow you"). The
// discover moodboard selection must carry the shared gate leg, and trashed
// boards must never surface.

interface BoardRow {
  id: string;
  creator_id: string;
  title: string;
  deleted_at: string | null;
  created_at: string;
}

const isDiscoverMoodboardsQuery = (text: string) =>
  text.includes('FROM moodboards m') && text.includes('moodboard_items');

function createBoardPool(model: PrivacyModel, boards: BoardRow[]) {
  const executed: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    executed.push(text);

    if (isDiscoverMoodboardsQuery(text)) {
      const gated = text.includes('private_profile IS NOT TRUE');
      const viewerMatch = text.match(/uf\.follower_id = \$(\d+)/);
      const viewerId = viewerMatch ? (params[Number(viewerMatch[1]) - 1] as string | null) : null;

      const rows = boards
        .filter((b) => !b.deleted_at)
        .filter((b) => {
          if (!gated) return true;
          // Test-side mirror of canViewPrivateSocialContent for boards.
          if (viewerId && b.creator_id === viewerId) return true;
          const creator = model.users.find((u) => u.id === b.creator_id);
          const creatorPrivate = creator ? creator.private_profile === true : true;
          const follows = Boolean(viewerId) && model.follows.some(
            (f) => f.follower_id === viewerId && f.following_id === b.creator_id
          );
          return !creatorPrivate || follows;
        })
        .map((b) => ({
          id: b.id,
          creator_id: b.creator_id,
          title: b.title,
          description: '',
          cover_image_url: '',
          cover_media: null,
          theme: 'theme-linen',
          created_at: b.created_at,
          updated_at: b.created_at,
          item_count: '2',
        }));
      return { rows, rowCount: rows.length };
    }

    // Everything else (listings, looks, posters, identity decoration,
    // promotion serving) stays empty — the fixture is boards-only.
    return { rows: [], rowCount: 0 };
  };
  return { pool: { query } as unknown as Pool, executed };
}

const moodboardIdsOf = (items: Array<{ type?: string; id?: string }>) =>
  items.filter((i) => i.type === 'moodboard').map((i) => i.id ?? '');

test('discovery hides a private creator\'s boards from non-followers, serves followers, and pins the gate + deleted_at in SQL', async () => {
  const model = feedPrivacyModel();
  const boards: BoardRow[] = [
    { id: 'board_hidden', creator_id: 'creator', title: 'Private creator board', deleted_at: null, created_at: hoursAgo(1) },
    { id: 'board_open', creator_id: 'public_creator', title: 'Open board', deleted_at: null, created_at: hoursAgo(2) },
    { id: 'board_trashed', creator_id: 'public_creator', title: 'Trashed board', deleted_at: hoursAgo(0.5), created_at: hoursAgo(3) },
  ];
  const { pool, executed } = createBoardPool(model, boards);
  const handlers = registerFeeds(pool);

  const anon = await handlers.get('GET /feed/discover')!(request(null), createReply());
  assert.deepEqual(moodboardIdsOf(anon.items), ['board_open']);

  const outsider = await handlers.get('GET /feed/discover')!(request('outsider'), createReply());
  assert.ok(
    !moodboardIdsOf(outsider.items).includes('board_hidden'),
    `discovery must not carry a private creator's boards, got ${moodboardIdsOf(outsider.items).join(', ')}`,
  );

  const follower = await handlers.get('GET /feed/discover')!(request('follower'), createReply());
  assert.deepEqual(moodboardIdsOf(follower.items).sort(), ['board_hidden', 'board_open']);

  // The gate legs must be present in the executed moodboard SQL — without
  // them the pool answers an ungated query and the leak assertions fail.
  const boardQueries = executed.filter(isDiscoverMoodboardsQuery);
  assert.ok(boardQueries.length > 0, 'a moodboards query must have executed');
  for (const q of boardQueries) {
    assert.ok(q.includes('private_profile IS NOT TRUE'), 'the moodboards query must carry the private-profile gate');
    assert.ok(q.includes('m.deleted_at IS NULL'), 'the moodboards query must exclude trashed boards');
  }
});