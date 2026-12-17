/**
 * GET /looks?sort=foryou — the rank the parameter names.
 *
 * `foryou` has been in this route's schema since the route existed and ranked
 * nothing: no branch read it and every request fell through to
 * `ORDER BY l.created_at DESC`. A caller asking for the ranked discovery feed
 * was handed the newest looks. This file pins what the lane now is:
 *
 *   engagement = likes + 2 * comments + 3 * saves
 *   score      = 0.7 * 0.5^(ageHours / 168) + 0.1 + 0.6 * engagement / (engagement + 12)
 *
 * What it is required to do, and which test is for which:
 *   - reorder: an older look people engaged with outranks a newer look nobody
 *     has — chronology gets that backwards;
 *   - invent nothing: with no engagement anywhere the lane degenerates to
 *     exactly the order it used to return;
 *   - bound itself: a thousand times the likes does not move a look past a
 *     fresher one with a fraction of the engagement;
 *   - weigh by cost: a save outranks a comment outranks a like, at equal count
 *     and equal age;
 *   - page: the ranked cursor carries the lane's whole ordering key (score,
 *     created_at, id) plus the decay anchor those scores were computed at, so a
 *     walk neither repeats nor skips and a session is not re-scored mid-walk;
 *   - stay fail-closed: the shared visibility gate runs on every ranked row, and
 *     an anonymous caller sees public looks of public profiles only;
 *   - leave the other lanes alone: `sort=recent` is still newest-first with a
 *     timestamp cursor, and a caller's own drafts are never ranked.
 *
 * The pool is an in-memory model of looks / look_likes / look_comments /
 * look_saves. The ranking lives in SQL a fake pool cannot execute, so the pool
 * applies a test-side mirror of the formula — written from the policy, not
 * copied from the query string — and the executed SQL is asserted to carry the
 * formula's legs. Drop a leg from the query and the mirror answers a request the
 * route never made: the ordering assertions fail.
 *
 * Dialect: node:test (scripts/run-unit-tests.mjs classifies by the import).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  encodeLookRankCursor,
  lookRankScoreSql,
  parseLookListCursor,
  registerLookRoutes,
} from '../routes/looks.js';

// ── The formula, restated so the test can read it ──────────────────────────
// These are the constants the route documents and builds its SQL from. They are
// deliberately re-stated rather than imported: the SQL-leg assertions below are
// what prove the query and this mirror are one formula.
const HALF_LIFE_HOURS = 168;
const WEIGHTS = { like: 1, comment: 2, save: 3 };
const FRESHNESS_WEIGHT = 0.7;
const ENGAGEMENT_WEIGHT = 0.6;
const ENGAGEMENT_KNEE = 12;
const FLOOR = 0.1;
const PRECISION = 6;

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

// Fixture, chosen so adjacent positions are separated by at least 0.06 of score
// (the six-decimal cursor compares exactly): no assertion here sits near a
// rounding boundary, and no ordering depends on the millisecond gap between two
// requests.
//
//   look_cold_engaged   30 h  40 likes + 30 saves (130)  0.6185 + 0.1 + 0.5493 = 1.2678
//   look_mid_discussed  20 h  12 comments + 5 saves (39) 0.6445 + 0.1 + 0.4588 = 1.2033
//   look_old_saved     200 h  200 likes          (200)   0.3066 + 0.1 + 0.5660 = 0.9727
//   look_fresh_quiet     4 h  nothing                    0.6885 + 0.1 + 0      = 0.7885
//   look_private_profile 1 h  nothing, private profile — never reachable at all
const AGES = { coldEngaged: 30, midDiscussed: 20, oldSaved: 200, freshQuiet: 4, privateProfile: 1 };

const EXPECTED_RANK = [
  'look_cold_engaged',
  'look_mid_discussed',
  'look_old_saved',
  'look_fresh_quiet',
];

interface UserRow { id: string; private_profile: boolean; }
interface LookRowLike {
  id: string;
  creator_id: string;
  status: 'draft' | 'published' | 'archived';
  visibility: 'public' | 'followers' | 'private';
  created_at: string;
}
interface ActorRow { look_id: string; user_id: string; }
interface LookModel {
  users: UserRow[];
  follows: Array<{ follower_id: string; following_id: string }>;
  looks: LookRowLike[];
  likes: ActorRow[];
  comments: ActorRow[];
  saves: ActorRow[];
}

function engagementModel(): LookModel {
  const look = (id: string, hours: number, creatorId: string): LookRowLike => ({
    id,
    creator_id: creatorId,
    status: 'published',
    visibility: 'public',
    created_at: hoursAgo(hours),
  });
  const many = (n: number, look_id: string, prefix: string): ActorRow[] =>
    Array.from({ length: n }, (_, i) => ({ look_id, user_id: `${prefix}_${i}` }));

  return {
    users: [
      { id: 'creator_a', private_profile: false },
      { id: 'creator_private', private_profile: true },
      { id: 'viewer', private_profile: false },
    ],
    follows: [],
    looks: [
      look('look_fresh_quiet', AGES.freshQuiet, 'creator_a'),
      look('look_cold_engaged', AGES.coldEngaged, 'creator_a'),
      look('look_mid_discussed', AGES.midDiscussed, 'creator_a'),
      look('look_old_saved', AGES.oldSaved, 'creator_a'),
      look('look_private_profile', AGES.privateProfile, 'creator_private'),
    ],
    likes: [
      ...many(40, 'look_cold_engaged', 'liker'),
      ...many(200, 'look_old_saved', 'bigliker'),
    ],
    comments: many(12, 'look_mid_discussed', 'commenter'),
    saves: [
      ...many(30, 'look_cold_engaged', 'saver'),
      ...many(5, 'look_mid_discussed', 'bookmarker'),
    ],
  };
}

function weightedEngagement(lookId: string, model: LookModel): number {
  return model.likes.filter((r) => r.look_id === lookId).length * WEIGHTS.like
    + model.comments.filter((r) => r.look_id === lookId).length * WEIGHTS.comment
    + model.saves.filter((r) => r.look_id === lookId).length * WEIGHTS.save;
}

/** Postgres renders ROUND(numeric, 6) at a fixed six decimal places; matching
 *  that text is what makes a cursor's rank leg compare equal to the value the
 *  next page recomputes. */
function rankScoreOf(look: LookRowLike, model: LookModel, anchorIso: string): string {
  const ageHours = Math.max(0, (Date.parse(anchorIso) - Date.parse(look.created_at)) / 3_600_000);
  const freshness = Math.pow(0.5, ageHours / HALF_LIFE_HOURS);
  const engagement = weightedEngagement(look.id, model);
  return (FRESHNESS_WEIGHT * freshness
    + FLOOR
    + ENGAGEMENT_WEIGHT * (engagement / (engagement + ENGAGEMENT_KNEE))).toFixed(PRECISION);
}

/** The `to_char(... '...US..."Z"')` shape the query returns and the cursor
 *  carries: microseconds, not the millisecond text a JS Date produces. */
const microsecondText = (iso: string) => iso.replace(/\.000Z$/, '.000000Z');

/** The reachable set in publish order — what the lane used to return. */
function chronologicalIds(model: LookModel): string[] {
  return [...model.looks]
    .filter((l) => l.creator_id !== 'creator_private')
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .map((l) => l.id);
}

// ── Harness ──────────────────────────────────────────────────────────────────

type RouteHandler = (request: any, reply: any) => Promise<any>;

function createRouteHarness() {
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, handler: RouteHandler) { handlers.set(`POST ${path}`, handler); },
    patch(path: string, handler: RouteHandler) { handlers.set(`PATCH ${path}`, handler); },
    delete(path: string, handler: RouteHandler) { handlers.set(`DELETE ${path}`, handler); },
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  return { app, handlers };
}

/**
 * The visibility policy, restated from users.ts canViewPrivateSocialContent plus
 * the per-look tier — the same mirror looksSavedRead.test.ts uses, so a query
 * that drops a gate leg leaks here.
 */
function simulateLookAccess(look: LookRowLike, viewerId: string | null, model: LookModel): boolean {
  if (viewerId && look.creator_id === viewerId) return true;
  if (look.status !== 'published') return false;
  const creator = model.users.find((u) => u.id === look.creator_id);
  const creatorPrivate = creator ? creator.private_profile === true : true;
  const follows = Boolean(viewerId) && model.follows.some(
    (f) => f.follower_id === viewerId && f.following_id === look.creator_id,
  );
  if (creatorPrivate && !follows) return false;
  if (look.visibility === 'public') return true;
  if (look.visibility === 'followers') return follows;
  return false;
}

function fullLookRow(look: LookRowLike, model: LookModel) {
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
  };
}

/**
 * Answers the ranked list query, the newest-first list query, and the batch
 * reads enrichLooks makes. `scope` is what the test asked for; the SQL-leg
 * assertions are what prove the route asked for the same thing.
 */
function createLookPool(model: LookModel, scope: { viewerId: string | null; creatorId?: string }) {
  const executed: string[] = [];
  /** The decay anchor each ranked page was bound with. A continuation must be
   *  scored at the instant its session started on, not at a fresh NOW(). */
  const anchors: string[] = [];

  const boundParamFor = (text: string, pattern: RegExp, params: unknown[]): string | null => {
    const match = text.match(pattern);
    if (!match) return null;
    const value = params[Number(match[1]) - 1];
    return value === undefined ? null : String(value);
  };

  const MODEL_TABLES = {
    look_likes: 'likes',
    look_comments: 'comments',
    look_saves: 'saves',
  } as const;

  const countRows = (table: keyof typeof MODEL_TABLES, ids: string[]) => {
    const rowsFor = model[MODEL_TABLES[table]];
    const rows = ids.flatMap((lookId) =>
      rowsFor.some((r) => r.look_id === lookId)
        ? [{ look_id: lookId, count: String(rowsFor.filter((r) => r.look_id === lookId).length) }]
        : [],
    );
    return { rows, rowCount: rows.length };
  };

  const query = async (sql: string, params: unknown[] = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    executed.push(text);

    if (text.includes('AS rank_score')) {
      const anchor = boundParamFor(text, /EXTRACT\(EPOCH FROM \(\$(\d+)::timestamptz - l\.created_at\)/, params);
      if (!anchor) throw new Error('the ranked query bound no decay anchor');
      anchors.push(anchor);

      let rows = model.looks.filter((l) => simulateLookAccess(l, scope.viewerId, model));
      if (scope.creatorId) rows = rows.filter((l) => l.creator_id === scope.creatorId);

      // A publish-time bound (the pre-upgrade ISO cursor) narrows the pool.
      // The order inside the bound is still the rank.
      const bound = boundParamFor(text, /l\.created_at < \$(\d+)::timestamptz/, params);
      if (bound) rows = rows.filter((l) => Date.parse(l.created_at) < Date.parse(bound));

      let page = rows
        .map((look) => ({ look, score: rankScoreOf(look, model, anchor) }))
        // rank DESC, created_at DESC, id DESC — the lane's whole ordering key.
        .sort((a, b) => {
          if (Number(a.score) !== Number(b.score)) return Number(b.score) - Number(a.score);
          if (a.look.created_at !== b.look.created_at) return a.look.created_at < b.look.created_at ? 1 : -1;
          return a.look.id < b.look.id ? 1 : -1;
        });

      // The keyset leg: continue strictly after the cursor's (score, created_at, id).
      const keysetMatch = text.match(/\(rank_score < \$(\d+)::numeric/);
      if (keysetMatch) {
        const at = Number(keysetMatch[1]) - 1;
        const cursorScore = Number(params[at]);
        const cursorCreatedAt = Date.parse(String(params[at + 1]));
        const cursorId = String(params[at + 2]);
        page = page.filter((row) => {
          if (Number(row.score) !== cursorScore) return Number(row.score) < cursorScore;
          const createdAt = Date.parse(row.look.created_at);
          if (createdAt !== cursorCreatedAt) return createdAt < cursorCreatedAt;
          return row.look.id < cursorId;
        });
      }

      const limit = Number(params[params.length - 1]);
      const sliced = page.slice(0, limit);
      return {
        rows: sliced.map((row) => ({
          ...fullLookRow(row.look, model),
          rank_score: row.score,
          rank_created_at: microsecondText(row.look.created_at),
        })),
        rowCount: sliced.length,
      };
    }

    // The newest-first lanes: publish order, timestamp cursor — unchanged.
    if (text.includes('FROM looks l LEFT JOIN users u') && !text.includes('l.id = ANY(')) {
      let rows = model.looks.filter((l) => simulateLookAccess(l, scope.viewerId, model));
      if (scope.creatorId) rows = rows.filter((l) => l.creator_id === scope.creatorId);
      const bound = boundParamFor(text, /l\.created_at < \$(\d+)::timestamptz/, params);
      if (bound) rows = rows.filter((l) => Date.parse(l.created_at) < Date.parse(bound));
      rows = [...rows].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      const limit = Number(params[params.length - 1]);
      const sliced = rows.slice(0, limit);
      return { rows: sliced.map((l) => fullLookRow(l, model)), rowCount: sliced.length };
    }

    // enrichLooks' batch reads. The counts are served for real: the rank and the
    // numbers printed beside the tile must come from the same rows.
    if (text.includes('FROM look_likes WHERE look_id = ANY($1)')) {
      return countRows('look_likes', params[0] as string[]);
    }
    if (text.includes('FROM look_comments WHERE look_id = ANY($1)')) {
      return countRows('look_comments', params[0] as string[]);
    }
    if (text.includes('FROM look_saves WHERE look_id = ANY($1)')) {
      return countRows('look_saves', params[0] as string[]);
    }
    if (
      text.includes('FROM look_tags WHERE look_id = ANY(')
      || text.includes('FROM look_media')
      || text.includes('l.id = ANY(')
      || text.includes('FROM look_likes WHERE user_id = $1')
      || text.includes('FROM look_saves WHERE user_id = $1')
    ) {
      return { rows: [], rowCount: 0 };
    }

    return { rows: [], rowCount: 0 };
  };

  return {
    pool: { query } as unknown as Pool,
    executed,
    anchors,
    rankedQuery: () => executed.find((q) => q.includes('AS rank_score')),
    listQuery: () => executed.find((q) =>
      q.includes('FROM looks l LEFT JOIN users u') && !q.includes('AS rank_score')),
  };
}

function registerLooks(db: Pool) {
  const { app, handlers } = createRouteHarness();
  registerLookRoutes({ app, db, resolveAuthenticatedUserId: () => 'viewer' });
  return handlers;
}

const request = (userId: string | null, query: Record<string, string> = {}) => ({
  authUser: userId ? { userId } : undefined,
  body: {},
  params: {},
  query,
});

const idsOf = (res: any): string[] => res.items.map((i: { id: string }) => i.id);

// ── The rank reorders ────────────────────────────────────────────────────────

test('sort=foryou returns a different order than raw chronology for a seeded engagement set', async () => {
  const model = engagementModel();
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer' });
  const res = await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});
  const ids = idsOf(res);

  assert.ok(rankedQuery(), 'the ranked lane must have run');
  assert.notDeepEqual(
    ids,
    chronologicalIds(model),
    'the rank must not be publish time wearing a new name',
  );
  // Chronology reads fresh_quiet → mid_discussed → cold_engaged → old_saved.
  // The rank reads the engagement instead.
  assert.deepEqual(ids, EXPECTED_RANK);
});

test('engagement outranks recency, and the weights are the cost of the signal', async () => {
  const model = engagementModel();
  const { pool } = createLookPool(model, { viewerId: 'viewer' });
  const res = await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});
  const ids = idsOf(res);

  assert.ok(
    ids.indexOf('look_cold_engaged') < ids.indexOf('look_fresh_quiet'),
    '30 hours of saves and likes beats 4 hours of nothing',
  );
  assert.ok(
    ids.indexOf('look_mid_discussed') < ids.indexOf('look_old_saved'),
    'recent engagement beats a larger count that has aged out',
  );

  // At equal age and equal count: 1 save (weighted 3) > 1 comment (2) > 1 like
  // (1). The order is the effort each one costs the reader, not a preference
  // for one metric over another.
  const twin = engagementModel();
  const sameInstant = hoursAgo(10);
  twin.looks = ['look_twin_like', 'look_twin_comment', 'look_twin_save'].map((id) => ({
    id, creator_id: 'creator_a', status: 'published', visibility: 'public', created_at: sameInstant,
  }));
  twin.likes = [{ look_id: 'look_twin_like', user_id: 'l1' }];
  twin.comments = [{ look_id: 'look_twin_comment', user_id: 'c1' }];
  twin.saves = [{ look_id: 'look_twin_save', user_id: 's1' }];
  const twinPool = createLookPool(twin, { viewerId: 'viewer' });
  const twinRes = await registerLooks(twinPool.pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});
  assert.deepEqual(idsOf(twinRes), ['look_twin_save', 'look_twin_comment', 'look_twin_like']);
});

test('the engagement term saturates: 1000x the likes does not move a look past a fresher one', async () => {
  const model = engagementModel();
  const { pool } = createLookPool(model, { viewerId: 'viewer' });
  const handlers = registerLooks(pool);
  const before = idsOf(await handlers.get('GET /looks')!(request('viewer', { sort: 'foryou' }), {}));
  assert.deepEqual(before, EXPECTED_RANK);

  // 200 likes → 200,000. An unbounded engagement term would put that look
  // first by a mile; the saturating term caps its contribution at 0.6, and its
  // position against look_mid_discussed does not move.
  model.likes = model.likes.filter((r) => r.look_id !== 'look_old_saved')
    .concat(Array.from({ length: 200000 }, (_, i) => ({ look_id: 'look_old_saved', user_id: `v${i}` })));
  const after = idsOf(await handlers.get('GET /looks')!(request('viewer', { sort: 'foryou' }), {}));
  assert.deepEqual(after, EXPECTED_RANK, 'a thousand-fold engagement increase changed no position');
});

test('with no engagement anywhere the lane degenerates to chronological order — the rank invents nothing', async () => {
  const model = engagementModel();
  model.likes = [];
  model.comments = [];
  model.saves = [];
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer' });
  const res = await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});

  assert.ok(rankedQuery(), 'the ranked lane still ran');
  assert.deepEqual(idsOf(res), chronologicalIds(model));
});

test('the counts the rank reads are the counts the tile prints', async () => {
  const model = engagementModel();
  const { pool } = createLookPool(model, { viewerId: 'viewer' });
  const res = await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});
  const cold = res.items.find((i: { id: string }) => i.id === 'look_cold_engaged');
  const discussed = res.items.find((i: { id: string }) => i.id === 'look_mid_discussed');
  const old = res.items.find((i: { id: string }) => i.id === 'look_old_saved');

  assert.equal(cold.likeCount, 40);
  assert.equal(cold.saveCount, 30);
  assert.equal(discussed.commentCount, 12);
  assert.equal(discussed.saveCount, 5);
  assert.equal(old.likeCount, 200);
});

// ── The query is the formula ─────────────────────────────────────────────────

test('the ranked query carries every leg of the documented formula', async () => {
  const model = engagementModel();
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer' });
  await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});
  const sql = rankedQuery()!;

  // Engagement: the same three tables the tiles count, at the stated weights,
  // scoped to the candidate rows rather than summed across the whole table.
  assert.ok(/COALESCE\(look_rank_engagement\.rank_like_count, 0\) \* 1/.test(sql));
  assert.ok(/COALESCE\(look_rank_engagement\.rank_comment_count, 0\) \* 2/.test(sql));
  assert.ok(/COALESCE\(look_rank_engagement\.rank_save_count, 0\) \* 3/.test(sql));
  assert.ok(/FROM look_likes look_rank_likes WHERE look_rank_likes\.look_id = l\.id/.test(sql));
  assert.ok(/FROM look_comments look_rank_comments WHERE look_rank_comments\.look_id = l\.id/.test(sql));
  assert.ok(/FROM look_saves look_rank_saves WHERE look_rank_saves\.look_id = l\.id/.test(sql));

  // Recency: a true half-life at the 168 h horizon the product already applies
  // to looks, reading a bound anchor rather than an unbound NOW().
  assert.ok(
    /POWER\(0\.5::double precision, GREATEST\(0::double precision, EXTRACT\(EPOCH FROM \(\$\d+::timestamptz - l\.created_at\)\)::double precision\) \/ 3600\.0 \/ 168::double precision\)/.test(sql),
    `decay leg missing from: ${sql}`,
  );

  // The saturating knee, the cold-start floor, the two band weights, the
  // tie-break legs, and the fixed precision the cursor compares at.
  assert.ok(/\+ 12::double precision\)/.test(sql));
  assert.ok(/\+ 0\.1::double precision/.test(sql));
  assert.ok(/\(0\.7::double precision \* POWER/.test(sql));
  assert.ok(/\+ 0\.6::double precision \*/.test(sql));
  assert.ok(/::numeric, 6\)/.test(sql));
  assert.ok(/ORDER BY rank_score DESC, created_at DESC, id DESC/.test(sql));
});

test('the ranked query runs the shared visibility gate — with a viewer bound, and without one', async () => {
  const model = engagementModel();
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer' });
  await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {});
  let sql = rankedQuery()!;
  assert.ok(sql.includes('private_profile IS NOT TRUE'), 'the private-profile leg must run');
  assert.ok(sql.includes("l.visibility = 'followers'"), 'the followers tier must run');
  assert.ok(/uf\.follower_id = \$\d+/.test(sql), 'a signed-in ranked query binds the viewer into the gate');

  const guestPool = createLookPool(model, { viewerId: null });
  await registerLooks(guestPool.pool).get('GET /looks')!(request(null, { sort: 'foryou' }), {});
  sql = guestPool.rankedQuery()!;
  assert.ok(sql.includes('private_profile IS NOT TRUE'));
  assert.ok(!/uf\.follower_id = \$\d+/.test(sql), 'an anonymous ranked query binds no viewer');
});

test('a guest ranked page contains only public looks of public profiles', async () => {
  const model = engagementModel();
  model.looks.push(
    { id: 'look_followers_tier', creator_id: 'creator_a', status: 'published', visibility: 'followers', created_at: hoursAgo(10) },
    { id: 'look_private_tier', creator_id: 'creator_a', status: 'published', visibility: 'private', created_at: hoursAgo(11) },
  );
  const { pool } = createLookPool(model, { viewerId: null });
  const res = await registerLooks(pool).get('GET /looks')!(request(null, { sort: 'foryou' }), {});
  const ids = idsOf(res);

  assert.ok(ids.includes('look_cold_engaged'), 'the public pool is still ranked for a guest');
  assert.ok(!ids.includes('look_followers_tier'));
  assert.ok(!ids.includes('look_private_tier'));
  assert.ok(!ids.includes('look_private_profile'), 'a private profile is not reachable through discovery');
});

test('a followers-tier look enters the ranked page exactly when the viewer follows its creator', async () => {
  const model = engagementModel();
  model.looks.push({
    id: 'look_followers_tier', creator_id: 'creator_a', status: 'published',
    visibility: 'followers', created_at: hoursAgo(AGES.coldEngaged),
  });

  const notFollowing = createLookPool(model, { viewerId: 'viewer' });
  const before = idsOf(await registerLooks(notFollowing.pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {}));
  assert.ok(!before.includes('look_followers_tier'), 'unfollowed: the tier holds');

  model.follows = [{ follower_id: 'viewer', following_id: 'creator_a' }];
  const following = createLookPool(model, { viewerId: 'viewer' });
  const after = idsOf(await registerLooks(following.pool).get('GET /looks')!(request('viewer', { sort: 'foryou' }), {}));
  assert.ok(after.includes('look_followers_tier'), 'following: the same row opens');
});

// ── The cursor pages the rank ────────────────────────────────────────────────

test('the ranked lane pages past its first window with a server cursor that neither repeats nor skips', async () => {
  const model = engagementModel();
  const { pool, anchors } = createLookPool(model, { viewerId: 'viewer' });
  const handlers = registerLooks(pool);

  const first = await handlers.get('GET /looks')!(request('viewer', { sort: 'foryou', limit: '2' }), {});
  assert.deepEqual(idsOf(first), ['look_cold_engaged', 'look_mid_discussed']);
  assert.equal(typeof first.nextCursor, 'string');
  // Not a timestamp: the ranked lane's cursor is its own ordering key.
  const firstKey = parseLookListCursor(first.nextCursor);
  assert.equal(firstKey?.kind, 'rank');
  assert.ok(firstKey?.kind === 'rank' && firstKey.id === 'look_mid_discussed',
    'the cursor keys on the row the page actually ended with');

  const second = await handlers.get('GET /looks')!(
    request('viewer', { sort: 'foryou', limit: '2', cursor: first.nextCursor }),
    {},
  );
  assert.deepEqual(idsOf(second), ['look_old_saved', 'look_fresh_quiet']);
  assert.equal(second.nextCursor, null, 'the walk ends when the server says so');
  assert.deepEqual(
    [...idsOf(first), ...idsOf(second)],
    EXPECTED_RANK,
    'the full ranked walk, in rank order, with no repeat and no skip',
  );

  // Both pages were scored at one instant: the continuation reuses the anchor
  // the first page minted instead of re-decaying every row against a new NOW().
  assert.equal(anchors.length, 2);
  assert.equal(anchors[1], anchors[0]);
});

test('a cursor carries the whole rank key, and a key that is not one is refused', () => {
  const key = {
    score: '1.234567',
    createdAt: '2026-03-10T08:00:00.123456Z',
    id: 'look_abc',
    anchor: '2026-03-10T12:00:00.000Z',
  };
  assert.deepEqual(parseLookListCursor(encodeLookRankCursor(key)), { kind: 'rank', ...key });

  // A bare ISO timestamp is the other lanes' shape and stays one.
  assert.deepEqual(parseLookListCursor('2026-03-10T08:00:00.000Z'), {
    kind: 'time',
    at: '2026-03-10T08:00:00.000Z',
  });

  assert.equal(parseLookListCursor(undefined), null);
  assert.equal(parseLookListCursor(''), null);
  assert.equal(parseLookListCursor('nonsense'), null);
  assert.equal(
    parseLookListCursor(Buffer.from('rank|1|2026-03-10T00:00:00Z|look_x').toString('base64url')),
    null,
    'a rank cursor without its anchor is not a key the lane can continue on',
  );
  assert.equal(
    parseLookListCursor(Buffer.from('rank|-1|2026-03-10T00:00:00Z|look_x|2026-03-10T00:00:00Z').toString('base64url')),
    null,
    'the score leg must be the non-negative rounded value the query produced',
  );
  assert.equal(
    parseLookListCursor(Buffer.from('rank|1.000000|not-a-time|look_x|2026-03-10T00:00:00Z').toString('base64url')),
    null,
  );
});

test('an unrecognised cursor is refused at the schema, not paginated as a guess', async () => {
  const model = engagementModel();
  const { pool, rankedQuery, listQuery } = createLookPool(model, { viewerId: 'viewer' });
  const forged = Buffer.from('rank|0.5|not-a-date|look_x|also-not-a-date').toString('base64url');
  await assert.rejects(
    registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou', cursor: forged }), {}),
    /Unrecognised looks cursor/,
  );
  assert.equal(rankedQuery(), undefined);
  assert.equal(listQuery(), undefined);
});

test('a pre-upgrade ISO cursor still bounds a ranked page, and the order inside the bound is the rank', async () => {
  const model = engagementModel();
  // Everything published later than 100 h ago is excluded, leaving only
  // look_old_saved (300 h). It comes back ranked, not time-ordered.
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer' });
  const res = await registerLooks(pool).get('GET /looks')!(
    request('viewer', { sort: 'foryou', cursor: hoursAgo(100) }),
    {},
  );
  assert.ok(rankedQuery(), 'the bounded page is still the ranked lane');
  assert.deepEqual(idsOf(res), ['look_old_saved']);
});

// ── The other lanes are not re-ordered by accident ───────────────────────────

test('sort=recent answers newest-first with a timestamp cursor and no rank legs in the query', async () => {
  const model = engagementModel();
  const { pool, rankedQuery, listQuery } = createLookPool(model, {
    viewerId: 'viewer',
    creatorId: 'creator_a',
  });
  const res = await registerLooks(pool).get('GET /looks')!(
    request('viewer', { sort: 'recent', creatorId: 'creator_a', limit: '2' }),
    {},
  );
  assert.equal(rankedQuery(), undefined, 'sort=recent must not run the ranked query');
  const sql = listQuery()!;
  assert.ok(/ORDER BY l\.created_at DESC/.test(sql));
  assert.ok(!sql.includes('rank_score'), 'no engagement join, no rank columns');
  assert.deepEqual(idsOf(res), ['look_fresh_quiet', 'look_mid_discussed']);
  // The cursor it mints is a timestamp — the shape a catalogue pages on.
  assert.equal(parseLookListCursor(res.nextCursor)?.kind, 'time');
});

test('the default sort is the ranked lane, so a caller that names no order gets the rank', async () => {
  const model = engagementModel();
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer' });
  await registerLooks(pool).get('GET /looks')!(request('viewer', {}), {});
  assert.ok(rankedQuery(), 'an unqualified /looks request is the discovery lane');
});

test('the ranked lane composes with a creatorId scope, and another creator never enters it', async () => {
  const model = engagementModel();
  const { pool, rankedQuery } = createLookPool(model, { viewerId: 'viewer', creatorId: 'creator_a' });
  const res = await registerLooks(pool).get('GET /looks')!(
    request('viewer', { sort: 'foryou', creatorId: 'creator_a' }),
    {},
  );
  assert.ok(/l\.creator_id = \$\d+/.test(rankedQuery()!), 'the scope stays a bound parameter');
  assert.deepEqual(idsOf(res), EXPECTED_RANK);
});

test('a caller reading their own drafts is never ranked — a work queue keeps publish order', async () => {
  const model = engagementModel();
  model.looks = model.looks.map((l) => ({ ...l, status: 'draft' as const }));
  const { pool, rankedQuery, listQuery } = createLookPool(model, { viewerId: 'viewer' });
  await registerLooks(pool).get('GET /looks')!(request('viewer', { sort: 'foryou', status: 'draft' }), {});
  assert.equal(rankedQuery(), undefined, 'the drafts lane must not run the ranked query');
  assert.ok(/ORDER BY l\.created_at DESC/.test(listQuery()!));
});

test('the score expression carries no invented signal — no views, no session state, no follow affinity', async () => {
  // The rank is built from the two signals this product already stores and
  // already prints. Anything else would be a number the reader cannot check.
  // Follow affinity in particular is `sort=following`'s job, not a hidden boost
  // that would make two lanes differ only in degree.
  const scoreSql = lookRankScoreSql(7);
  assert.ok(!/user_follows|look_views|impression|click|dwell|session/i.test(scoreSql),
    `invented signal in the score expression: ${scoreSql}`);
  assert.ok(scoreSql.includes('$7::timestamptz'), 'the anchor is read as a bound parameter');
  assert.ok(/l\.created_at/.test(scoreSql));
});
