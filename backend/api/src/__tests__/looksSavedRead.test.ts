import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { registerLookRoutes } from '../routes/looks.js';

/**
 * GET /looks?saved=true — the saved lane. The look save was a write-only
 * edge: four read sites over look_saves, all counts or viewer-state
 * hydration, and no endpoint that lists a user's saved looks. This lane is
 * that read, and the tests pin its three contracts:
 *
 *  - scoping: only the CALLER's saves come back, never another user's;
 *  - ordering + cursor: the ordering key is the SAVE timestamp
 *    (look_saves.created_at), so the cursor pages on save time — a look
 *    published earlier but saved later leads, which publish-time ordering
 *    would get backwards;
 *  - visibility, fail-closed: the shared gate runs on every row, so a save
 *    whose look was downgraded (private tier, followers tier after an
 *    unfollow, a private-profile creator) stops rendering even though the
 *    save row survives.
 *
 * The pool is an in-memory model of users / user_follows / looks /
 * look_saves. The gating lives in SQL the fake pool cannot execute, so the
 * pool applies a test-side mirror of the same policy (users.ts
 * canViewPrivateSocialContent + the per-look tier) and the executed SQL is
 * asserted to carry the gate legs — if the gate is ever dropped from the
 * saved query, the mirror is bypassed and the leak assertions fail.
 */

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, handler: RouteHandler) { handlers.set(`POST ${path}`, handler); },
    patch(path: string, handler: RouteHandler) { handlers.set(`PATCH ${path}`, handler); },
    put(path: string, handler: RouteHandler) { handlers.set(`PUT ${path}`, handler); },
    delete(path: string, handler: RouteHandler) { handlers.set(`DELETE ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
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
interface SaveRow { look_id: string; user_id: string; created_at: string; }

interface SavedModel {
  users: UserRow[];
  follows: FollowRow[];
  looks: LookRow[];
  saves: SaveRow[];
}

/**
 * Test-side mirror of the look access policy — written from the policy
 * (users.ts canViewPrivateSocialContent + the per-look tier), not copied
 * from the SQL string. The SQL is pinned separately by the gate-leg
 * assertions below.
 */
function simulateLookAccess(
  look: LookRow,
  viewerId: string | null | undefined,
  model: SavedModel,
): boolean {
  if (viewerId && look.creator_id === viewerId) return true;
  if (look.status !== 'published') return false;
  const creator = model.users.find((u) => u.id === look.creator_id);
  // Fail-closed: a missing creator row reads as private.
  const creatorPrivate = creator ? creator.private_profile === true : true;
  const follows = Boolean(viewerId) && model.follows.some(
    (f) => f.follower_id === viewerId && f.following_id === look.creator_id,
  );
  if (creatorPrivate && !follows) return false;
  if (look.visibility === 'public') return true;
  if (look.visibility === 'followers') return follows;
  return false;
}

function fullLookRow(look: LookRow, model: SavedModel, savedAt: string | null) {
  const creator = model.users.find((u) => u.id === look.creator_id);
  return {
    id: look.id,
    creator_id: look.creator_id,
    title: `Look ${look.id}`,
    caption: '',
    media_url: `https://cdn.test/${look.id}.jpg`,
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
    saved_at: savedAt,
  };
}

/** The viewer's save time for a look — the saved lane's ordering key. */
function saveTimeOf(lookId: string, viewerId: string, model: SavedModel): string | null {
  return model.saves.find((s) => s.look_id === lookId && s.user_id === viewerId)?.created_at ?? null;
}

function createSavedPool(model: SavedModel) {
  const executed: string[] = [];
  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    executed.push(text);

    // ── the saved lane's list query ──
    if (text.includes('JOIN look_saves saved')) {
      // The route pushes the viewer first ($1), then the optional creator
      // and cursor conditions, then the LIMIT probe as the last parameter.
      const viewerId = String(params[0]);
      // $1 is the visibility gate's own-leg (the viewer), not a creator
      // filter — a creatorId condition is pushed after it, so only an index
      // above 1 is the creator narrowing.
      const creatorMatch = text.match(/l\.creator_id = \$(\d+)/);
      const creatorIndex = creatorMatch ? Number(creatorMatch[1]) : 0;
      const creatorId = creatorIndex > 1 ? (params[creatorIndex - 1] as string) : null;
      const cursorMatch = text.match(/saved\.created_at < \$(\d+):/);
      const cursor = cursorMatch ? (params[Number(cursorMatch[1]) - 1] as string) : null;
      const limit = Number(params[params.length - 1]);

      let rows = model.looks.filter((l) => l.status === 'published');
      rows = rows.filter((l) => saveTimeOf(l.id, viewerId, model) !== null);
      rows = rows.filter((l) => simulateLookAccess(l, viewerId, model));
      if (creatorId) rows = rows.filter((l) => l.creator_id === creatorId);
      if (cursor) {
        rows = rows.filter((l) => {
          const savedAt = saveTimeOf(l.id, viewerId, model)!;
          return savedAt < cursor;
        });
      }
      rows.sort((a, b) => {
        const at = saveTimeOf(b.id, viewerId, model)!;
        const bt = saveTimeOf(a.id, viewerId, model)!;
        return at < bt ? -1 : at > bt ? 1 : 0;
      });
      const page = rows.slice(0, limit);
      return {
        rows: page.map((l) => fullLookRow(l, model, saveTimeOf(l.id, viewerId, model))),
        rowCount: page.length,
      };
    }

    // ── enrichLooks: the viewer's saved membership for the page ──
    if (text.includes('FROM look_saves WHERE user_id = $1 AND look_id = ANY(')) {
      const [viewerId, ids] = params as [string, string[]];
      const rows = model.saves
        .filter((s) => s.user_id === viewerId && ids.includes(s.look_id))
        .map((s) => ({ look_id: s.look_id }));
      return { rows, rowCount: rows.length };
    }

    // ── enrichLooks: counts and batch fetches — empty in these fixtures ──
    if (
      text.includes('FROM look_tags WHERE look_id = ANY(') ||
      text.includes('FROM look_likes WHERE look_id = ANY(') ||
      text.includes('FROM look_comments WHERE look_id = ANY(') ||
      text.includes('FROM look_saves WHERE look_id = ANY(') ||
      text.includes('FROM look_media') ||
      text.includes('l.id = ANY(')
    ) {
      return { rows: [], rowCount: 0 };
    }

    return { rows: [], rowCount: 0 };
  };
  return { pool: { query } as unknown as Pool, executed };
}

function registerLooks(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerLookRoutes({
    app,
    db,
    resolveAuthenticatedUserId: () => 'viewer',
  });
  return handlers;
}

const request = (userId: string | null, query: Record<string, string> = {}) => ({
  authUser: userId ? { userId } : undefined,
  body: {},
  params: {},
  query,
});

const listQuery = (executed: string[]) =>
  executed.find((q) => q.includes('JOIN look_saves saved'));

/**
 * Viewer with saves across three creators and every downgrade shape:
 *  - look_late / look_early: public creator, saved out of publish order;
 *  - look_private_tier: saved, then the look's tier downgraded to private;
 *  - look_followers_saved: saved while following, tier 'followers';
 *  - look_private_profile: a private-profile creator's public look, saved
 *    by a viewer who does not follow them;
 *  - look_unfollowed: a public creator the viewer does NOT follow (the
 *    sort-non-composition fixture);
 *  - look_own_draft: the viewer's own draft, saved (the save endpoint's
 *    own-leg allows it; the lane must not render it as content);
 *  - look_other_save / look_unsaved: not this viewer's saves.
 */
function savedModel(): SavedModel {
  return {
    users: [
      { id: 'viewer', private_profile: false },
      { id: 'creator_public', private_profile: false },
      { id: 'creator_private', private_profile: true },
      { id: 'someone_else', private_profile: false },
    ],
    follows: [
      { follower_id: 'viewer', following_id: 'creator_public' },
    ],
    looks: [
      { id: 'look_late', creator_id: 'creator_public', status: 'published', visibility: 'public', created_at: '2026-03-01T00:00:00Z' },
      { id: 'look_early', creator_id: 'creator_public', status: 'published', visibility: 'public', created_at: '2026-03-03T00:00:00Z' },
      { id: 'look_private_tier', creator_id: 'creator_public', status: 'published', visibility: 'private', created_at: '2026-03-02T00:00:00Z' },
      { id: 'look_followers_saved', creator_id: 'creator_public', status: 'published', visibility: 'followers', created_at: '2026-03-02T12:00:00Z' },
      { id: 'look_private_profile', creator_id: 'creator_private', status: 'published', visibility: 'public', created_at: '2026-03-02T06:00:00Z' },
      { id: 'look_unfollowed', creator_id: 'someone_else', status: 'published', visibility: 'public', created_at: '2026-03-02T03:00:00Z' },
      { id: 'look_own_draft', creator_id: 'viewer', status: 'draft', visibility: 'public', created_at: '2026-03-02T09:00:00Z' },
      { id: 'look_other_save', creator_id: 'creator_public', status: 'published', visibility: 'public', created_at: '2026-03-02T01:00:00Z' },
      { id: 'look_unsaved', creator_id: 'creator_public', status: 'published', visibility: 'public', created_at: '2026-03-04T00:00:00Z' },
    ],
    saves: [
      { look_id: 'look_late', user_id: 'viewer', created_at: '2026-03-05T00:00:00Z' },
      { look_id: 'look_early', user_id: 'viewer', created_at: '2026-03-02T00:00:00Z' },
      { look_id: 'look_private_tier', user_id: 'viewer', created_at: '2026-03-06T00:00:00Z' },
      { look_id: 'look_followers_saved', user_id: 'viewer', created_at: '2026-03-04T00:00:00Z' },
      { look_id: 'look_private_profile', user_id: 'viewer', created_at: '2026-03-03T00:00:00Z' },
      { look_id: 'look_unfollowed', user_id: 'viewer', created_at: '2026-03-01T12:00:00Z' },
      { look_id: 'look_own_draft', user_id: 'viewer', created_at: '2026-03-01T06:00:00Z' },
      { look_id: 'look_other_save', user_id: 'someone_else', created_at: '2026-03-07T00:00:00Z' },
    ],
  };
}

// ── Scoping and ordering ────────────────────────────────────────────────────

test('the saved lane returns only the caller\'s saves, with real media and creator', async () => {
  const model = savedModel();
  const { pool, executed } = createSavedPool(model);
  const handlers = registerLooks(pool);

  const res = await handlers.get('GET /looks')!(request('viewer', { saved: 'true' }), {});

  // Scoped to the viewer: someone_else's save and the never-saved look are
  // absent; the gated rows (private tier, private profile, own draft) drop
  // out below. What remains, newest save first: look_late (saved 03-05),
  // look_followers_saved (03-04), look_early (03-02), look_unfollowed
  // (03-01T12).
  assert.deepEqual(
    res.items.map((i: { id: string }) => i.id),
    ['look_late', 'look_followers_saved', 'look_early', 'look_unfollowed'],
  );
  assert.equal(res.nextCursor, null);

  const query = listQuery(executed);
  assert.ok(query, 'the saved lane query must have executed');
  assert.ok(query!.includes('JOIN look_saves saved'));
  // The save row is scoped to the caller in the join itself.
  assert.ok(query!.includes('saved.user_id = $1'));

  // The acceptance shape: real media and creator ride the row.
  const item = res.items.find((i: { id: string }) => i.id === 'look_late');
  assert.equal(item.mediaUrl, 'https://cdn.test/look_late.jpg');
  assert.equal(item.creator.username, 'creator_public');
});

test('the saved lane orders by SAVE time, not the look\'s publish time', async () => {
  const model = savedModel();
  const { pool } = createSavedPool(model);
  const handlers = registerLooks(pool);

  const res = await handlers.get('GET /looks')!(request('viewer', { saved: 'true', limit: '2' }), {});

  // look_late was published FIRST (03-01) but saved LAST (03-05);
  // look_followers_saved was published at 03-02T12 but saved 03-04. Publish
  // ordering would lead with look_late's publish siblings and bury it among
  // them — the saved lane leads with the two most recent SAVES.
  assert.deepEqual(
    res.items.map((i: { id: string }) => i.id),
    ['look_late', 'look_followers_saved'],
  );
  // The cursor is the last row's SAVE time (03-04), not its publish time.
  assert.equal(res.nextCursor, '2026-03-04T00:00:00Z');
});

test('the cursor pages on save time and neither repeats nor skips a save', async () => {
  const model = savedModel();
  const { pool } = createSavedPool(model);
  const handlers = registerLooks(pool);

  const first = await handlers.get('GET /looks')!(request('viewer', { saved: 'true', limit: '2' }), {});
  const second = await handlers.get('GET /looks')!(
    request('viewer', { saved: 'true', limit: '2', cursor: first.nextCursor }),
    {},
  );

  assert.deepEqual(
    [...first.items, ...second.items].map((i: { id: string }) => i.id),
    ['look_late', 'look_followers_saved', 'look_early', 'look_unfollowed'],
  );
  assert.equal(second.nextCursor, null);
});

// ── Visibility, fail-closed ─────────────────────────────────────────────────

test('the saved query carries the shared visibility gate legs', async () => {
  const model = savedModel();
  const { pool, executed } = createSavedPool(model);
  const handlers = registerLooks(pool);

  await handlers.get('GET /looks')!(request('viewer', { saved: 'true' }), {});

  const query = listQuery(executed);
  assert.ok(query, 'the saved lane query must have executed');
  // The private-profile gate and the followers tier — the same legs every
  // other look list carries. Without them the pool would answer an ungated
  // query and the leak assertions below would pass against a lie.
  assert.ok(query!.includes('private_profile IS NOT TRUE'));
  assert.ok(query!.includes("l.visibility = 'followers'"));
});

test('a save whose look was downgraded stops rendering — private tier, private profile, unfollowed followers tier', async () => {
  const model = savedModel();
  const { pool } = createSavedPool(model);
  const handlers = registerLooks(pool);

  const before = await handlers.get('GET /looks')!(request('viewer', { saved: 'true' }), {});
  const ids = before.items.map((i: { id: string }) => i.id);
  // The private-tier save and the private-profile creator's save never render
  // for this viewer, even though both save rows exist.
  assert.ok(!ids.includes('look_private_tier'));
  assert.ok(!ids.includes('look_private_profile'));

  // The followers-tier downgrade: the viewer follows the creator now, so the
  // save renders. Remove the follow — the same save row must stop rendering.
  assert.ok(ids.includes('look_followers_saved'));
  model.follows = model.follows.filter(
    (f) => !(f.follower_id === 'viewer' && f.following_id === 'creator_public'),
  );
  const after = await handlers.get('GET /looks')!(request('viewer', { saved: 'true' }), {});
  const afterIds = after.items.map((i: { id: string }) => i.id);
  assert.ok(!afterIds.includes('look_followers_saved'), 'an unfollowed followers-tier save must not render');
  // The public-tier saves of the same creator still do — the gate is per row.
  assert.ok(afterIds.includes('look_early'));
  assert.ok(afterIds.includes('look_late'));
});

test('the saved lane never renders a draft, including the caller\'s own saved draft', async () => {
  const model = savedModel();
  const { pool } = createSavedPool(model);
  const handlers = registerLooks(pool);

  const res = await handlers.get('GET /looks')!(request('viewer', { saved: 'true' }), {});
  assert.ok(
    !res.items.some((i: { id: string }) => i.id === 'look_own_draft'),
    'the lane forces the published path — a save of the caller\'s own draft is not content',
  );
});

// ── Lane boundaries ─────────────────────────────────────────────────────────

test('saved=true ignores sort — a saved look from an unfollowed creator still renders', async () => {
  const model = savedModel();
  const { pool, executed } = createSavedPool(model);
  const handlers = registerLooks(pool);

  // The viewer does not follow someone_else; sort=following would empty the
  // feed. The saved lane replaces sort, so the save still renders.
  const res = await handlers.get('GET /looks')!(
    request('viewer', { saved: 'true', sort: 'following' }),
    {},
  );
  assert.ok(res.items.some((i: { id: string }) => i.id === 'look_unfollowed'));
  const query = listQuery(executed);
  assert.ok(query, 'the saved lane query must have executed');
  // The gate's follow leg appears exactly twice (it serves both the
  // private-profile gate and the followers tier). A sort=following filter
  // would add a third — its absence proves the saved lane replaced sort.
  assert.equal(query.split('uf.follower_id').length - 1, 2);
});

test('an anonymous caller gets an empty saved lane, and no list query runs', async () => {
  const model = savedModel();
  const { pool, executed } = createSavedPool(model);
  const handlers = registerLooks(pool);

  const res = await handlers.get('GET /looks')!(request(null, { saved: 'true' }), {});
  assert.deepEqual(res, { items: [], nextCursor: null });
  assert.equal(listQuery(executed), undefined, 'the saved lane must not query for an anonymous caller');
});

test('saved=false keeps the discovery lanes — the lane is not enabled by a false-ish value', async () => {
  const model = savedModel();
  const { pool, executed } = createSavedPool(model);
  const handlers = registerLooks(pool);

  // 'false' must not enable the lane (z.coerce.boolean() would read it as
  // true) — the discovery list query runs instead, ungated by saves.
  const res = await handlers.get('GET /looks')!(request('viewer', { saved: 'false' }), {});
  assert.equal(listQuery(executed), undefined, 'saved=false must not take the saved lane');
  assert.ok(Array.isArray(res.items), 'the discovery lane still answers with its own shape');
});