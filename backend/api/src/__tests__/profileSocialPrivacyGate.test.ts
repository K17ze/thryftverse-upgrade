import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerUserRoutes } from '../routes/users.js';
import { registerLookRoutes, lookVisibilityConditionSql } from '../routes/looks.js';

/**
 * Private-profile social-content gating (P0/P1 privacy audit).
 *
 * The profile aggregate already gated Looks counts and flagged
 * viewer.canViewSocialContent — but GET /looks?creatorId, look detail,
 * follow-counts, followers and following checked only per-look visibility or
 * nothing at all, so a non-follower of a private profile could list and open
 * every "public" look and read the raw follow graph. These tests pin the one
 * predicate (users.ts canViewPrivateSocialContent) across every surface:
 * self OR follower OR public-profile rules, fail-closed.
 *
 * The pool below is an in-memory model of users / user_follows / looks. For
 * look lists the gating lives in SQL the fake pool cannot execute, so the
 * pool applies a test-side mirror of the same policy and the executed SQL is
 * asserted to carry the gate legs — if the gate is ever dropped from the
 * query, the mirror is bypassed and the leak assertions fail.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    post(path: string, handler: RouteHandler) { handlers.set(`POST ${path}`, handler); },
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    patch(path: string, handler: RouteHandler) { handlers.set(`PATCH ${path}`, handler); },
    put(path: string, handler: RouteHandler) { handlers.set(`PUT ${path}`, handler); },
    delete(path: string, handler: RouteHandler) { handlers.set(`DELETE ${path}`, handler); },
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
interface FollowRow { follower_id: string; following_id: string; created_at: string; }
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
 * canViewPrivateSocialContent + the per-look tier). Written from the policy,
 * not copied from the SQL string — the SQL is pinned separately by the
 * lookVisibilityConditionSql tests and by the gate-leg assertions below.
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

function fullLookRow(look: LookRow, model: PrivacyModel) {
  const creator = model.users.find((u) => u.id === look.creator_id);
  return {
    id: look.id,
    creator_id: look.creator_id,
    title: 'Look',
    caption: '',
    media_url: 'https://cdn.test/look.jpg',
    media_type: 'image',
    poster_url: null,
    download_media_url: null,
    composition_document: null,
    status: look.status,
    visibility: look.visibility,
    created_at: look.created_at,
    updated_at: look.created_at,
    creator_username: creator?.id ?? null,
    creator_avatar: null,
    creator_verified: null,
    source_look_id: null,
    media_asset_id: null,
    cover_media: null,
  };
}

function createPrivacyPool(model: PrivacyModel) {
  const executed: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    executed.push(text);

    // ── users.ts: privacy-gate loader (follow-counts / followers / following)
    if (text.startsWith('SELECT u.private_profile') && text.includes('AS is_following')) {
      const [targetId, viewerId] = params as [string, string | null];
      const user = model.users.find((u) => u.id === targetId);
      if (!user) return { rows: [], rowCount: 0 };
      const isFollowing = model.follows.some(
        (f) => f.follower_id === viewerId && f.following_id === user.id
      );
      return { rows: [{ private_profile: user.private_profile, is_following: isFollowing }], rowCount: 1 };
    }

    // ── users.ts: follow-counts
    if (text.startsWith('SELECT (SELECT COUNT(*)::text FROM user_follows')) {
      const [userId] = params as [string];
      const followers = model.follows.filter((f) => f.following_id === userId).length;
      const following = model.follows.filter((f) => f.follower_id === userId).length;
      return { rows: [{ followers: String(followers), following: String(following) }], rowCount: 1 };
    }

    // ── users.ts: followers / following rosters
    if (text.includes('FROM user_follows f')) {
      const [userId] = params as [string];
      const isFollowersList = text.includes('JOIN users u ON u.id = f.follower_id');
      const hasCursor = text.includes('f.created_at <');
      const cursor = hasCursor ? String(params[1]) : null;
      const rows = model.follows
        .filter((f) => (isFollowersList ? f.following_id === userId : f.follower_id === userId))
        .filter((f) => (cursor ? f.created_at < cursor : true))
        .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
        .map((f) => {
          const otherId = isFollowersList ? f.follower_id : f.following_id;
          const other = model.users.find((u) => u.id === otherId);
          return {
            id: otherId,
            username: otherId,
            display_name: null,
            avatar: null,
            created_at: f.created_at,
          };
        });
      return { rows, rowCount: rows.length };
    }

    // ── users.ts: viewer isFollowing resolution for roster rows
    if (text.startsWith('SELECT following_id FROM user_follows')) {
      const [viewerId, ids] = params as [string, string[]];
      const rows = model.follows
        .filter((f) => f.follower_id === viewerId && ids.includes(f.following_id))
        .map((f) => ({ following_id: f.following_id }));
      return { rows, rowCount: rows.length };
    }

    // ── users.ts: profile aggregate — target user row
    if (text.startsWith('SELECT u.id, u.username, u.email')) {
      const [userId] = params as [string];
      const user = model.users.find((u) => u.id === userId);
      if (!user) return { rows: [], rowCount: 0 };
      return {
        rows: [{
          id: user.id,
          username: user.id,
          email: null,
          display_name: null,
          bio: null,
          location: null,
          website: null,
          phone: null,
          avatar: null,
          cover_photo: null,
          cover_video: null,
          role: 'user',
          email_verified_at: null,
          two_factor_enabled: false,
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
          private_profile: user.private_profile,
          holiday_mode: false,
          holiday_mode_until: null,
          away_message: null,
        }],
        rowCount: 1,
      };
    }

    // ── users.ts: block states — nobody blocks anybody in these fixtures
    if (text.includes('AS viewer_blocked')) {
      return {
        rows: [{ viewer_blocked: false, target_blocked: false, viewer_muted: false, viewer_restricted: false }],
        rowCount: 1,
      };
    }

    // ── users.ts: aggregate follow check
    if (text.startsWith('SELECT id FROM user_follows')) {
      const [followerId, followingId] = params as [string, string];
      const hit = model.follows.some((f) => f.follower_id === followerId && f.following_id === followingId);
      return { rows: hit ? [{ id: 'uf_1' }] : [], rowCount: hit ? 1 : 0 };
    }

    // ── users.ts: aggregate stats — social counts come from the model
    if (text.includes('AS active_listings')) {
      const [userId] = params as [string];
      return {
        rows: [{
          active_listings: '0',
          sold_listings: '0',
          published_looks: String(model.looks.filter((l) => l.creator_id === userId && l.status === 'published').length),
          followers: String(model.follows.filter((f) => f.following_id === userId).length),
          following: String(model.follows.filter((f) => f.follower_id === userId).length),
          review_count: '0',
          avg_rating: null,
        }],
        rowCount: 1,
      };
    }

    // ── users.ts: trust evidence / compliance / storefront — no rows
    if (text.startsWith('SELECT code FROM seller_trust_evidence')) return { rows: [], rowCount: 0 };
    if (text.startsWith('SELECT trader_type')) return { rows: [], rowCount: 0 };
    if (text.startsWith('SELECT id, announcement, policies FROM storefronts')) return { rows: [], rowCount: 0 };

    // ── looks.ts: access-control row (detail + like/save/comment gates)
    if (text.includes('AS creator_private')) {
      const [viewerId, lookId] = params as [string | null, string];
      const look = model.looks.find((l) => l.id === lookId);
      if (!look) return { rows: [], rowCount: 0 };
      const creator = model.users.find((u) => u.id === look.creator_id);
      const viewerFollows = viewerId !== null && viewerId !== undefined && model.follows.some(
        (f) => f.follower_id === viewerId && f.following_id === look.creator_id
      );
      return {
        rows: [{
          id: look.id,
          creator_id: look.creator_id,
          status: look.status,
          visibility: look.visibility,
          creator_private: creator ? creator.private_profile : null,
          viewer_follows_creator: viewerFollows,
        }],
        rowCount: 1,
      };
    }

    // ── looks.ts: related-looks query — gated like every list
    if (text.includes('AS related_overlap')) {
      return { rows: [], rowCount: 0 };
    }

    // ── looks.ts: repost source-look attribution — no source looks in fixtures
    if (text.includes('FROM looks l LEFT JOIN users u') && text.includes('l.id = ANY(')) {
      return { rows: [], rowCount: 0 };
    }

    // ── looks.ts: full look row (detail projection after the access check)
    if (text.includes('FROM looks l LEFT JOIN users u') && text.includes('WHERE l.id = $1 LIMIT 1')) {
      const [lookId] = params as [string];
      const look = model.looks.find((l) => l.id === lookId);
      if (!look) return { rows: [], rowCount: 0 };
      return { rows: [fullLookRow(look, model)], rowCount: 1 };
    }

    // ── looks.ts: source creator for the related-looks exclusion
    if (text.startsWith('SELECT creator_id FROM looks')) {
      const [lookId] = params as [string];
      const look = model.looks.find((l) => l.id === lookId);
      return { rows: look ? [{ creator_id: look.creator_id }] : [], rowCount: look ? 1 : 0 };
    }

    // ── looks.ts: the list query (creator tab / global feed)
    if (text.includes('FROM looks l LEFT JOIN users u')) {
      // The gate must be present in the query; without it the pool would be
      // answering an ungated query and the leak assertions below fail.
      const gated = text.includes('private_profile IS NOT TRUE')
        && text.includes("l.visibility = 'followers'");
      const viewerMatch = text.match(/uf\.follower_id = \$(\d+)/);
      const viewerId = viewerMatch ? (params[Number(viewerMatch[1]) - 1] as string | null) : null;
      const creatorMatch = text.match(/l\.creator_id = \$(\d+)/);
      const creatorId = creatorMatch ? (params[Number(creatorMatch[1]) - 1] as string) : null;
      const rows = model.looks
        .filter((l) => (creatorId ? l.creator_id === creatorId : true))
        .filter((l) => l.status === 'published')
        .filter((l) => (gated ? simulateLookAccess(l, viewerId, model) : true))
        .map((l) => fullLookRow(l, model));
      return { rows, rowCount: rows.length };
    }

    return { rows: [], rowCount: 0 };
  };
  return { pool: { query } as unknown as Pool, executed };
}

function registerUsers(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerUserRoutes({
    app,
    db,
    readDb: db,
    resolveAuthenticatedUserId: () => 'user_1',
    ensureUserExists: async () => {},
    toProfilePayload: (row) => row as unknown as Record<string, unknown>,
    toPublicProfilePayload: (row) => row as unknown as Record<string, unknown>,
    queueUserNotification: async () => null,
  });
  return handlers;
}

function registerLooks(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerLookRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'user_1',
  });
  return handlers;
}

const request = (userId: string | null, params: Record<string, string> = {}, query: Record<string, string> = {}) => ({
  authUser: userId ? { userId } : undefined,
  body: {},
  params,
  query,
});

/** Private creator with real social graph; stranger views, follower views. */
function privacyModel(): PrivacyModel {
  return {
    users: [
      { id: 'creator', private_profile: true },
      { id: 'stranger', private_profile: false },
      { id: 'follower', private_profile: false },
      { id: 'public_creator', private_profile: false },
      // Follows nobody — the clean non-follower of every creator.
      { id: 'outsider', private_profile: false },
    ],
    follows: [
      { follower_id: 'follower', following_id: 'creator', created_at: '2026-02-01T00:00:00Z' },
      { follower_id: 'stranger', following_id: 'public_creator', created_at: '2026-02-02T00:00:00Z' },
      { follower_id: 'creator', following_id: 'outsider', created_at: '2026-02-03T00:00:00Z' },
    ],
    looks: [
      { id: 'look_public', creator_id: 'creator', status: 'published', visibility: 'public', created_at: '2026-03-01T00:00:00Z' },
      { id: 'look_private_tier', creator_id: 'creator', status: 'published', visibility: 'private', created_at: '2026-03-02T00:00:00Z' },
      { id: 'look_open_public', creator_id: 'public_creator', status: 'published', visibility: 'public', created_at: '2026-03-03T00:00:00Z' },
      { id: 'look_open_followers', creator_id: 'public_creator', status: 'published', visibility: 'followers', created_at: '2026-03-04T00:00:00Z' },
    ],
  };
}

// ── lookVisibilityConditionSql — the SQL mirror of the policy ───────────────

test('lookVisibilityConditionSql pins every gate leg for an authenticated viewer', () => {
  const sql = lookVisibilityConditionSql(3);
  // Own leg — the viewer's own looks are always included.
  assert.ok(sql.includes('l.creator_id = $3 OR'));
  // Private-profile gate, fail-closed on a missing creator row.
  assert.ok(sql.includes('u.id IS NOT NULL AND u.private_profile IS NOT TRUE'));
  // The follow leg serves both the gate and the followers tier.
  assert.equal(sql.split('uf.follower_id = $3').length - 1, 2);
  // Per-look tier: public = anyone, followers = followers only.
  assert.ok(sql.includes("l.visibility = 'public'"));
  assert.ok(sql.includes("(l.visibility = 'followers' AND EXISTS"));
  // No anonymous FALSE leg leaks into the authenticated form.
  assert.ok(!sql.includes('FALSE'));
});

test('lookVisibilityConditionSql drops the viewer legs for anonymous callers', () => {
  const sql = lookVisibilityConditionSql(null);
  assert.ok(!sql.includes('$'));
  assert.ok(!sql.includes('l.creator_id ='));
  assert.ok(sql.includes('FALSE'));
  assert.ok(sql.includes('u.id IS NOT NULL AND u.private_profile IS NOT TRUE'));
  assert.ok(sql.includes("l.visibility = 'public'"));
});

// ── Profile aggregate — the gated projection the other surfaces mirror ──────

test('aggregate zeroes social counts and flags canViewSocialContent false for a non-follower of a private profile', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const reply = createReply();
  const res = await handlers.get('GET /users/:userId/profile')!(
    request('stranger', { userId: 'creator' }), reply
  );
  assert.equal(res.ok, true);
  assert.equal(res.viewer.canViewSocialContent, false);
  assert.equal(res.stats.followerCount, 0);
  assert.equal(res.stats.followingCount, 0);
  assert.equal(res.stats.publishedLookCount, 0);
  // Commerce-obligated counts are never gated.
  assert.equal(res.stats.activeListingCount, 0);
});

test('aggregate keeps real counts and canViewSocialContent true for a follower of a private profile', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const res = await handlers.get('GET /users/:userId/profile')!(
    request('follower', { userId: 'creator' }), createReply()
  );
  assert.equal(res.viewer.canViewSocialContent, true);
  assert.equal(res.stats.followerCount, 1);
  assert.equal(res.stats.publishedLookCount, 2);
});

test('aggregate keeps real counts for a public profile viewed by a non-follower', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const res = await handlers.get('GET /users/:userId/profile')!(
    request('outsider', { userId: 'public_creator' }), createReply()
  );
  assert.equal(res.viewer.canViewSocialContent, true);
  assert.equal(res.stats.followerCount, 1);
});

// ── follow-counts / followers / following — the raw-graph bypass ────────────

test('follow-counts returns the gated projection for a non-follower of a private profile', async () => {
  const model = privacyModel();
  const { pool, executed } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const res = await handlers.get('GET /users/:userId/follow-counts')!(
    request('stranger', { userId: 'creator' }), createReply()
  );
  assert.deepEqual(res, { ok: true, followerCount: 0, followingCount: 0 });
  // Fail-closed: the gated projection never reads the follow graph.
  assert.ok(!executed.some((q) => q.startsWith('SELECT (SELECT COUNT(*)::text FROM user_follows')));
});

test('follow-counts returns real counts for a follower of a private profile', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const res = await handlers.get('GET /users/:userId/follow-counts')!(
    request('follower', { userId: 'creator' }), createReply()
  );
  // creator: 1 follower (follower), 1 following (public_creator).
  assert.deepEqual(res, { ok: true, followerCount: 1, followingCount: 1 });
});

test('follow-counts returns real counts for a public profile and for self', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const publicRes = await handlers.get('GET /users/:userId/follow-counts')!(
    request('stranger', { userId: 'public_creator' }), createReply()
  );
  assert.deepEqual(publicRes, { ok: true, followerCount: 1, followingCount: 0 });
  const selfRes = await handlers.get('GET /users/:userId/follow-counts')!(
    request('creator', { userId: 'creator' }), createReply()
  );
  assert.deepEqual(selfRes, { ok: true, followerCount: 1, followingCount: 1 });
});

test('followers roster is gated for a non-follower of a private profile', async () => {
  const model = privacyModel();
  const { pool, executed } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const res = await handlers.get('GET /users/:userId/followers')!(
    request('stranger', { userId: 'creator' }), createReply()
  );
  assert.deepEqual(res, { items: [], nextCursor: null });
  assert.ok(!executed.some((q) => q.includes('FROM user_follows f')));
});

test('followers roster is visible to a follower of a private profile', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const res = await handlers.get('GET /users/:userId/followers')!(
    request('follower', { userId: 'creator' }), createReply()
  );
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].id, 'follower');
  assert.equal(res.items[0].isFollowing, false);
});

test('following roster is gated for a non-follower and visible to a follower', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerUsers(pool);
  const gated = await handlers.get('GET /users/:userId/following')!(
    request('stranger', { userId: 'creator' }), createReply()
  );
  assert.deepEqual(gated, { items: [], nextCursor: null });
  const open = await handlers.get('GET /users/:userId/following')!(
    request('follower', { userId: 'creator' }), createReply()
  );
  // creator follows outsider in the fixture.
  assert.equal(open.items.length, 1);
  assert.equal(open.items[0].id, 'outsider');
});

// ── Looks list + detail — the P0 bypass ─────────────────────────────────────

test('look list is empty for a non-follower of a private creator, and the query carries the gate', async () => {
  const model = privacyModel();
  const { pool, executed } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const res = await handlers.get('GET /looks')!(
    request('stranger', {}, { creatorId: 'creator' }), createReply()
  );
  assert.deepEqual(res.items, []);
  assert.equal(res.nextCursor, null);
  const listQuery = executed.find((q) => q.includes('FROM looks l LEFT JOIN users u') && !q.includes('AS creator_private'));
  assert.ok(listQuery, 'the list query must have executed');
  assert.ok(listQuery!.includes('private_profile IS NOT TRUE'));
  assert.ok(listQuery!.includes("l.visibility = 'followers'"));
});

test('look list shows a private creator\'s public-tier looks to a follower — what the aggregate promises', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const res = await handlers.get('GET /looks')!(
    request('follower', {}, { creatorId: 'creator' }), createReply()
  );
  // The gate passes for the follower; the private tier stays creator-only.
  assert.deepEqual(res.items.map((i: { id: string }) => i.id), ['look_public']);
});

test('look list hides a private creator\'s looks from anonymous viewers', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const res = await handlers.get('GET /looks')!(
    request(null, {}, { creatorId: 'creator' }), createReply()
  );
  assert.deepEqual(res.items, []);
});

test('look list keeps public looks of public creators for everyone', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const anon = await handlers.get('GET /looks')!(
    request(null, {}, { creatorId: 'public_creator' }), createReply()
  );
  assert.deepEqual(anon.items.map((i: { id: string }) => i.id), ['look_open_public']);
  const outsider = await handlers.get('GET /looks')!(
    request('outsider', {}, { creatorId: 'public_creator' }), createReply()
  );
  assert.deepEqual(outsider.items.map((i: { id: string }) => i.id), ['look_open_public']);
});

test('look detail 404s for a non-follower of a private creator', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const reply = createReply();
  const res = await handlers.get('GET /looks/:lookId')!(
    request('stranger', { lookId: 'look_public' }), reply
  );
  assert.equal(reply.statusCode, 404);
  assert.equal(res.ok, false);
});

test('look detail opens for a follower of a private creator', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const reply = createReply();
  const res = await handlers.get('GET /looks/:lookId')!(
    request('follower', { lookId: 'look_public' }), reply
  );
  assert.equal(reply.statusCode, 200);
  assert.equal(res.ok, true);
  assert.equal(res.look.id, 'look_public');
});

test('look detail opens for the creator on their own private-tier look', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const reply = createReply();
  const res = await handlers.get('GET /looks/:lookId')!(
    request('creator', { lookId: 'look_private_tier' }), reply
  );
  assert.equal(reply.statusCode, 200);
  assert.equal(res.look.id, 'look_private_tier');
});

// ── The 'followers' visibility tier — implemented, not dead ─────────────────
// Decision recorded: the tier stays in the vocabulary and is honoured
// honestly — followers may access visibility='followers' looks, everyone
// else may not. Removing it would require a migration to remap existing
// rows plus contract changes; implementing it is the surgical, honest fix.

test('followers-tier looks are unreachable by non-followers even on a public profile', async () => {
  const model = privacyModel();
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);

  const anonDetail = createReply();
  const anonRes = await handlers.get('GET /looks/:lookId')!(
    request(null, { lookId: 'look_open_followers' }), anonDetail
  );
  assert.equal(anonDetail.statusCode, 404);
  assert.equal(anonRes.ok, false);

  const outsiderDetail = createReply();
  const outsiderRes = await handlers.get('GET /looks/:lookId')!(
    request('outsider', { lookId: 'look_open_followers' }), outsiderDetail
  );
  assert.equal(outsiderDetail.statusCode, 404);
  assert.equal(outsiderRes.ok, false);

  const list = await handlers.get('GET /looks')!(
    request('outsider', {}, { creatorId: 'public_creator' }), createReply()
  );
  assert.deepEqual(list.items.map((i: { id: string }) => i.id), ['look_open_public']);
});

test('followers-tier looks are visible to followers of the creator', async () => {
  const model = privacyModel();
  // stranger follows public_creator in the fixture — the tier is about the
  // follow edge, not about the creator's profile privacy.
  const { pool } = createPrivacyPool(model);
  const handlers = registerLooks(pool);

  const followerDetail = createReply();
  const res = await handlers.get('GET /looks/:lookId')!(
    request('stranger', { lookId: 'look_open_followers' }), followerDetail
  );
  assert.equal(followerDetail.statusCode, 200);
  assert.equal(res.ok, true);

  const list = await handlers.get('GET /looks')!(
    request('stranger', {}, { creatorId: 'public_creator' }), createReply()
  );
  assert.deepEqual(list.items.map((i: { id: string }) => i.id).sort(), ['look_open_followers', 'look_open_public']);
});

// ── Related looks — the same gate on the side door ──────────────────────────

test('related-looks query carries the same privacy gate', async () => {
  const model = privacyModel();
  const { pool, executed } = createPrivacyPool(model);
  const handlers = registerLooks(pool);
  const res = await handlers.get('GET /looks/:lookId/related')!(
    request('stranger', { lookId: 'look_open_public' }), createReply()
  );
  assert.deepEqual(res.items, []);
  const relatedQuery = executed.find((q) => q.includes('AS related_overlap'));
  assert.ok(relatedQuery, 'the related query must have executed');
  assert.ok(relatedQuery!.includes('private_profile IS NOT TRUE'));
  assert.ok(relatedQuery!.includes("l.visibility = 'followers'"));
});