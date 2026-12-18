import assert from 'node:assert/strict';
import test from 'node:test';
import Fastify from 'fastify';
import type { Pool, QueryResult, QueryResultRow } from 'pg';
import { ZodError } from 'zod';
import { registerMoodboardRoutes } from '../moodboards.js';

type Row = Record<string, unknown>;
type Page = {
  items: Array<{ id: string; creatorId: string; curator: string | null; isPublic: boolean; deletedAt: null }>;
  hasMore: boolean;
  nextOffset: number | null;
};

function board(id: string, creatorId: string, extra: Row = {}): Row {
  return {
    id, creator_id: creatorId, title: 'Summer capsule', description: '',
    visibility: 'public', cover_image_url: '', theme: 'theme-linen',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-02T00:00:00.000Z',
    revision: 0, deleted_at: null, updated_by: null,
    curator_name: null, curator_avatar: null,
    ...extra,
  };
}

// The privacy model for the gate tests — the shared predicate (users.ts
// canViewPrivateSocialContent): a private-profile creator's boards are
// hidden from non-followers. Written from the policy, not the SQL string.
const HIDDEN_CREATOR = 'creator-hidden';
const FAN = 'viewer-fan';
const SELF = 'viewer-self';

function boardAccessible(
  b: Row,
  viewerId: string | null,
  users: Map<string, boolean>,
  follows: Set<string>,
): boolean {
  if (viewerId && b.creator_id === viewerId) return true;
  const privateProfile = users.has(String(b.creator_id))
    ? users.get(String(b.creator_id)) === true
    : true; // fail-closed: a missing creator row reads as private
  const followsViewer = Boolean(viewerId) && follows.has(`${viewerId}:${b.creator_id}`);
  if (privateProfile && !followsViewer) return false;
  return b.visibility === 'public';
}

// The existing moodboard route harness uses a stateful pg fake. Evaluate
// bound predicates here so missing filters change the injected response.
async function buildApp() {
  const calls: Array<{ text: string; params: unknown[] }> = [];
  const boards = [
    board('board-a', 'creator-a'),
    board('board-b', 'creator-a'),
    board('board-c', 'creator-a', { title: 'Winter capsule', theme: 'theme-noir' }),
    board('board-other', 'creator-b', { updated_at: '2026-01-03T00:00:00.000Z' }),
    board('board-private', 'creator-a', { visibility: 'private' }),
    board('board-deleted', 'creator-a', { deleted_at: '2026-01-04T00:00:00.000Z' }),
    // Public boards of a PRIVATE-PROFILE creator — gated from non-followers.
    board('board-hidden-1', HIDDEN_CREATOR, { updated_at: '2026-01-05T00:00:00.000Z' }),
    board('board-hidden-2', HIDDEN_CREATOR, { updated_at: '2026-01-06T00:00:00.000Z' }),
  ];
  // Creator privacy flags + follow edges for the gate mirror.
  const users = new Map<string, boolean>([
    ['creator-a', false],
    ['creator-b', false],
    [HIDDEN_CREATOR, true],
  ]);
  const follows = new Set<string>([`${FAN}:${HIDDEN_CREATOR}`]);
  const db = {
    async query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<QueryResult<T>> {
      calls.push({ text, params });
      let rows: Row[] = [];
      if (/FROM moodboards m/.test(text)) {
        const bound = (pattern: RegExp) => {
          const match = text.match(pattern);
          return match ? params[Number(match[1]) - 1] : undefined;
        };
        // "AND m.creator_id = $n" is the creatorId FILTER; the gate's
        // own-leg is "m.creator_id = $n OR" inside parentheses and must
        // not be mistaken for the filter.
        const creatorId = bound(/AND m\.creator_id = \$(\d+)/);
        const theme = bound(/m\.theme = \$(\d+)/);
        const search = bound(/m\.title ILIKE \$(\d+)/);
        const viewerMatch = text.match(/uf\.follower_id = \$(\d+)/);
        const viewerId = viewerMatch ? (params[Number(viewerMatch[1]) - 1] as string | null) ?? null : null;
        const needle = typeof search === 'string' ? search.slice(1, -1).toLowerCase() : undefined;
        rows = boards.filter((b) =>
          (!/m\.visibility = 'public'/.test(text) || b.visibility === 'public') &&
          (!/m\.deleted_at IS NULL/.test(text) || b.deleted_at === null) &&
          (creatorId === undefined || b.creator_id === creatorId) &&
          (theme === undefined || b.theme === theme) &&
          (needle === undefined || `${b.title} ${b.description}`.toLowerCase().includes(needle)) &&
          // The privacy mirror applies whenever the executed SQL carries
          // the shared gate leg — if the route ever drops the gate, the
          // mirror is bypassed and the leak assertions fail.
          (!/private_profile IS NOT TRUE/.test(text) || boardAccessible(b, viewerId, users, follows)),
        ).sort((a, b) =>
          String(b.updated_at).localeCompare(String(a.updated_at)) ||
          (/m\.id DESC/.test(text) ? String(b.id).localeCompare(String(a.id)) : 0),
        );
        const limit = Number(bound(/LIMIT \$(\d+)/));
        const offset = Number(bound(/OFFSET \$(\d+)/));
        rows = rows.slice(offset, offset + limit);
      }
      return { rows: rows as T[], rowCount: rows.length } as QueryResult<T>;
    },
  };
  const app = Fastify();
  app.setErrorHandler((error, _request, reply) => {
    reply.code(error instanceof ZodError ? 400 : 500).send({
      error: error instanceof Error ? error.message : 'Internal server error',
    });
  });
  // Optional auth, mirroring production: no Authorization header → the
  // handler sees no authUser (anonymous). x-test-user picks the actor.
  app.addHook('preHandler', async (request) => {
    if (request.headers.authorization) {
      const userId = (request.headers['x-test-user'] as string | undefined) ?? SELF;
      request.authUser = { userId, role: 'user', sessionId: 's1' } as never;
    }
  });
  registerMoodboardRoutes({
    app,
    db: db as unknown as Pool,
    createApiError: (code, message) => Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: () => { throw new Error('Public list must not require authentication'); },
    ensureUserExists: async () => { throw new Error('Public list must not create a user'); },
  });
  await app.ready();
  return { app, calls };
}

const authed = (userId: string) => ({ authorization: 'Bearer test', 'x-test-user': userId });

test('public moodboards without a creator filter retain defaults and exclude private/deleted boards', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());
  const response = await app.inject('/moodboards');
  assert.equal(response.statusCode, 200);
  const page = response.json<Page>();
  assert.deepEqual(page.items.map((b) => b.id), ['board-other', 'board-a', 'board-b', 'board-c']);
  assert.ok(page.items.every((b) => b.isPublic && b.deletedAt === null));
  assert.ok(page.items.every((b) => b.curator === null), 'missing curator identity must not expose an internal creator ID as a name');
  assert.equal(page.hasMore, false);
  assert.equal(page.nextOffset, null);
  assert.deepEqual(calls[0].params, [25, 0]);
});

test('creator-filtered public list trims the identity and never returns private/deleted or other-creator boards', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());
  const response = await app.inject('/moodboards?creatorId=%20creator-a%20');
  assert.equal(response.statusCode, 200);
  const page = response.json<Page>();
  assert.deepEqual(page.items.map((b) => b.id), ['board-c', 'board-b', 'board-a']);
  assert.ok(page.items.every((b) => b.creatorId === 'creator-a' && b.isPublic && b.deletedAt === null));
  assert.deepEqual(calls[0].params, ['creator-a', 25, 0]);
  assert.deepEqual(Object.keys(page).sort(), ['hasMore', 'items', 'nextOffset']);
});

test('creator filtering composes with search/theme and pagination through correctly bound parameters', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());
  const response = await app.inject('/moodboards?creatorId=creator-a&q=Summer&theme=theme-linen&limit=1&offset=1');
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json<Page>().items.map((b) => b.id), ['board-a']);
  assert.equal(response.json<Page>().hasMore, false);
  assert.equal(response.json<Page>().nextOffset, null);
  assert.deepEqual(calls[0].params, ['%Summer%', 'theme-linen', 'creator-a', 2, 1]);
});

test('filtered pages remain ordered and complete across equal update timestamps', async (t) => {
  const { app } = await buildApp();
  t.after(() => app.close());
  const ids: string[] = [];
  for (let offset = 0; offset < 3; offset++) {
    const response = await app.inject(`/moodboards?creatorId=creator-a&limit=1&offset=${offset}`);
    assert.equal(response.statusCode, 200);
    const page = response.json<Page>();
    ids.push(...page.items.map((b) => b.id));
    assert.equal(page.hasMore, offset < 2);
    assert.equal(page.nextOffset, offset < 2 ? offset + 1 : null);
  }
  assert.deepEqual(ids, ['board-c', 'board-b', 'board-a']);
  const beyond = await app.inject('/moodboards?creatorId=creator-a&limit=1&offset=3');
  assert.deepEqual(beyond.json(), { items: [], hasMore: false, nextOffset: null });
});

test('unknown and SQL-looking creator identities yield empty pages without interpolating the identity', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());
  for (const creatorId of ['creator-missing', "creator-a' OR 1=1 --"]) {
    const start = calls.length;
    const response = await app.inject(`/moodboards?creatorId=${encodeURIComponent(creatorId)}`);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), { items: [], hasMore: false, nextOffset: null });
    assert.deepEqual(calls[start].params, [creatorId, 25, 0]);
    assert.ok(!calls[start].text.includes(creatorId));
  }
});

// ── Privacy gate — the profile copy's promise, held at the data layer ──
// A private-profile creator's boards are hidden from non-followers on every
// read path; the list is the widest of them (explore, search, direct link).

test('the public list hides a private-profile creator\'s boards from anonymous and non-follower viewers and pins the gate in SQL', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const anon = await app.inject('/moodboards');
  assert.equal(anon.statusCode, 200);
  const anonIds = anon.json<Page>().items.map((b) => b.id);
  assert.ok(
    !anonIds.some((id) => id.startsWith('board-hidden-')),
    `anonymous viewers must not enumerate a private-profile creator's boards, got ${anonIds.join(', ')}`,
  );
  assert.ok(anonIds.includes('board-other'), 'public-profile creators stay visible to everyone');

  const outsider = await app.inject({ url: '/moodboards', headers: authed('viewer-outsider') });
  assert.equal(outsider.statusCode, 200);
  const outsiderIds = outsider.json<Page>().items.map((b) => b.id);
  assert.ok(
    !outsiderIds.some((id) => id.startsWith('board-hidden-')),
    `non-followers must not enumerate a private-profile creator's boards, got ${outsiderIds.join(', ')}`,
  );

  // The executed SQL must carry the shared gate leg in BOTH forms — if the
  // gate is ever dropped, the mirror is bypassed and the assertions above
  // fail.
  for (const call of calls.filter((c) => /FROM moodboards m/.test(c.text))) {
    assert.ok(
      call.text.includes('private_profile IS NOT TRUE'),
      'the list query must carry the private-profile gate leg',
    );
  }
  const anonCall = calls[0];
  assert.ok(
    !anonCall.text.includes('user_follows'),
    'the anonymous form binds no viewer slot',
  );
  assert.deepEqual(anonCall.params, [25, 0]);
});

test('the public list serves a private-profile creator\'s boards to followers and to the owner', async (t) => {
  const { app } = await buildApp();
  t.after(() => app.close());

  // user-fan follows the private creator — the follower leg of the policy.
  const fan = await app.inject({ url: '/moodboards', headers: authed(FAN) });
  assert.equal(fan.statusCode, 200);
  const fanIds = fan.json<Page>().items.map((b) => b.id);
  assert.ok(fanIds.includes('board-hidden-1') && fanIds.includes('board-hidden-2'));

  // The owner always sees their own boards.
  const owner = await app.inject({ url: '/moodboards', headers: authed(HIDDEN_CREATOR) });
  assert.equal(owner.statusCode, 200);
  const ownerIds = owner.json<Page>().items.map((b) => b.id);
  assert.ok(ownerIds.includes('board-hidden-1') && ownerIds.includes('board-hidden-2'));
});

test('the creator-filtered list composes with the gate — empty for non-followers, full for followers', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());

  const outsider = await app.inject({
    url: `/moodboards?creatorId=${HIDDEN_CREATOR}`,
    headers: authed('viewer-outsider'),
  });
  assert.equal(outsider.statusCode, 200);
  assert.deepEqual(outsider.json(), { items: [], hasMore: false, nextOffset: null });

  const fan = await app.inject({
    url: `/moodboards?creatorId=${HIDDEN_CREATOR}`,
    headers: authed(FAN),
  });
  assert.equal(fan.statusCode, 200);
  assert.deepEqual(
    fan.json<Page>().items.map((b) => b.id).sort(),
    ['board-hidden-1', 'board-hidden-2'],
  );

  // The authenticated form binds the viewer and carries both gate legs.
  const fanCall = calls.find((c) => c.params.includes(FAN));
  assert.ok(fanCall);
  assert.ok(fanCall!.text.includes('private_profile IS NOT TRUE'));
  assert.ok(fanCall!.text.includes('user_follows'));
});

test('empty, whitespace-only and oversized creator identities fail validation before querying', async (t) => {
  const { app, calls } = await buildApp();
  t.after(() => app.close());
  for (const creatorId of ['', '   ', 'a'.repeat(121)]) {
    const response = await app.inject(`/moodboards?creatorId=${encodeURIComponent(creatorId)}`);
    assert.equal(response.statusCode, 400);
  }
  assert.equal(calls.length, 0);
  const boundary = await app.inject(`/moodboards?creatorId=${'a'.repeat(120)}`);
  assert.equal(boundary.statusCode, 200);
});
