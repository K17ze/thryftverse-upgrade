import assert from "node:assert/strict";
import test from "node:test";

import Fastify, { type FastifyInstance } from "fastify";
import type { Pool } from "pg";

import { registerUserRoutes } from "./users.js";

/**
 * `GET /users/search` is the window behind the People scope of search, the new
 * message recipient picker, the @mention picker and two group-member flows. Its
 * ranking is (match tier, username), so the cursor has to carry both halves —
 * and this file is the only thing that proves it does.
 *
 * The fixture is built so the tiers interleave in username order: an exact
 * match with a late username sits behind a prefix match with an early one. A
 * cursor carrying only the username silently drops the rows in between, which
 * is what this route used to do.
 */

const QUERY = "nik";

interface UserRow {
  id: string;
  username: string;
  display_name: string | null;
  avatar: string | null;
}

const FIXTURE: UserRow[] = [
  user("u-1", "nik", "Nik"),
  user("u-2", "nikola", "Nikola T"),
  user("u-3", "anna", "Nikolai Wears"),
  user("u-4", "anika", "Anika S"),
  user("u-5", "zoe", "Monika"),
];

function user(id: string, username: string, display_name: string | null): UserRow {
  return { id, username, display_name, avatar: null };
}

/**
 * The same tier ladder the SQL CASE builds, and the same ILIKE gate the WHERE
 * clause builds. Keeping them here is what lets the stub answer the statement
 * the route actually wrote instead of a description of it.
 */
function matchTier(row: UserRow, q: string): number {
  const username = row.username.toLowerCase();
  const displayName = (row.display_name ?? "").toLowerCase();
  const needle = q.toLowerCase();
  if (username === needle) return 1;
  if (username.startsWith(needle)) return 2;
  if (displayName.startsWith(needle)) return 3;
  if (username.includes(needle)) return 4;
  return 5;
}

const isPeopleSearchQuery = (text: string) =>
  text.includes("FROM matched m") && text.includes("AS match_tier");

const hasKeysetSeek = (text: string) =>
  text.includes("(m.match_tier, m.username) >");

function answerPeopleSearch(sql: string, params: unknown[]) {
  const seekUsername = params[2] as string | null;
  const seekTier = params[3] as number | null;

  let rows = FIXTURE.filter(
    (row) =>
      row.username.toLowerCase().includes(QUERY)
      || (row.display_name ?? "").toLowerCase().includes(QUERY),
  ).map((row) => ({ ...row, match_tier: matchTier(row, QUERY) }));

  if (hasKeysetSeek(sql) && seekTier !== null && seekUsername !== null) {
    rows = rows.filter(
      (row) =>
        row.match_tier > seekTier
        || (row.match_tier === seekTier && row.username.localeCompare(seekUsername) > 0),
    );
  }

  rows.sort((a, b) =>
    a.match_tier !== b.match_tier
      ? a.match_tier - b.match_tier
      : a.username.localeCompare(b.username),
  );

  // The final bound parameter is the LIMIT, which the route sets to limit + 1
  // so the next page is a finding rather than an inference from a full page.
  const limit = Number(params[params.length - 1]);
  const page = rows.slice(0, limit);
  return { rows: page, rowCount: page.length };
}

function createMockDb(calls: Array<{ sql: string; params: unknown[] }>): Pool {
  const query = async (text: string, params?: unknown[]) => {
    const bound = params ?? [];
    calls.push({ sql: text, params: bound });
    if (isPeopleSearchQuery(text)) return answerPeopleSearch(text, bound);
    return { rows: [], rowCount: 0 };
  };
  return { query } as unknown as Pool;
}

async function createTestApp(db: Pool): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  app.addHook("preHandler", async (request) => {
    const userId = request.headers["x-test-user-id"] as string | undefined;
    if (userId) {
      (request as unknown as { authUser?: { userId: string; role: string; sessionId: string } }).authUser = {
        userId,
        role: "user",
        sessionId: "test-session",
      };
    }
  });

  registerUserRoutes({
    app,
    db,
    readDb: db,
    resolveAuthenticatedUserId: (request, requestedUserId) =>
      (request as unknown as { authUser?: { userId: string } }).authUser?.userId ?? requestedUserId ?? "",
    ensureUserExists: async () => undefined,
    toProfilePayload: () => ({}),
    toPublicProfilePayload: () => ({}),
    queueUserNotification: async () => null,
  });

  await app.ready();
  return app;
}

interface PeopleResponse {
  ok: boolean;
  items?: Array<{ id: string; username: string; isFollowing: boolean }>;
  nextCursor?: string | null;
  error?: string;
}

const decodeCursor = (cursor: string) =>
  JSON.parse(Buffer.from(cursor, "base64").toString("utf-8")) as { tier: number; username: string };

async function search(app: FastifyInstance, query: string, userId = "buyer-1"): Promise<PeopleResponse> {
  const response = await app.inject({
    method: "GET",
    url: `/users/search${query}`,
    headers: { "x-test-user-id": userId },
  });
  return response.json() as PeopleResponse;
}

const peopleCalls = (calls: Array<{ sql: string; params: unknown[] }>) =>
  calls.filter((call) => isPeopleSearchQuery(call.sql));

test("the first page ranks by match tier and offers a cursor that carries it", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await search(app, `?q=${QUERY}&limit=2`);

  assert.equal(body.ok, true);
  assert.deepEqual(body.items?.map((item) => item.username), ["nik", "nikola"]);
  assert.ok(body.nextCursor, "a truncated page must offer a cursor");
  assert.deepEqual(decodeCursor(body.nextCursor!), { tier: 2, username: "nikola" });

  // The probe row is asked for and never serialised.
  const first = peopleCalls(calls)[0]!;
  assert.deepEqual(first.params[4], 3);
  assert.equal(body.items!.length, 2);

  await app.close();
});

test("the cursor resumes across a tier boundary instead of dropping the rows in between", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const first = await search(app, `?q=${QUERY}&limit=2`);
  const second = await search(app, `?q=${QUERY}&limit=2&cursor=${encodeURIComponent(first.nextCursor!)}`);

  // 'anna' (tier 3) and 'anika' (tier 4) both sort below the cursor
  // 'nikola' alphabetically. A username-only cursor — the previous shape —
  // skipped both and served 'zoe' next.
  assert.deepEqual(second.items?.map((item) => item.username), ["anna", "anika"]);
  assert.deepEqual(decodeCursor(second.nextCursor!), { tier: 4, username: "anika" });

  const third = await search(app, `?q=${QUERY}&limit=2&cursor=${encodeURIComponent(second.nextCursor!)}`);
  assert.deepEqual(third.items?.map((item) => item.username), ["zoe"]);
  assert.equal(third.nextCursor, null);

  await app.close();
});

test("the seek key and the ordering are the same pair", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  await search(app, `?q=${QUERY}&limit=2`);
  const sql = peopleCalls(calls)[0]!.sql;

  // This is the whole invariant: a keyset cursor is only valid against the
  // order it was read from. If either half drifts, pages start skipping rows.
  assert.match(sql, /ORDER BY m\.match_tier ASC, m\.username ASC/);
  assert.match(sql, /\(\$3::text IS NULL OR \(m\.match_tier, m\.username\) > \(\$4::int, \$3::text\)\)/);

  await app.close();
});

test("a page that happens to fill the window but has nothing after it stops offering a next page", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await search(app, `?q=${QUERY}&limit=5`);

  assert.equal(body.items?.length, 5);
  assert.equal(body.nextCursor, null, "no probe row means no more matches, not a short page");

  await app.close();
});

test("an unreadable cursor re-reads the first page rather than a slice of nothing", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  const body = await search(app, `?q=${QUERY}&limit=2&cursor=not-a-cursor`);

  assert.deepEqual(body.items?.map((item) => item.username), ["nik", "nikola"]);
  // The seek clause is dropped entirely — the query is not filtered against a
  // half-parsed position.
  assert.equal(hasKeysetSeek(peopleCalls(calls)[0]!.sql), true);
  assert.deepEqual(peopleCalls(calls)[0]!.params.slice(2, 4), [null, null]);

  await app.close();
});

test("people search is scoped to the caller, and an unauthenticated caller gets nothing", async () => {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const app = await createTestApp(createMockDb(calls));

  await search(app, `?q=${QUERY}&limit=2`, "buyer-9");
  // The caller's id is the parameter the follow/blocks/exclusion clauses read.
  assert.equal(peopleCalls(calls)[0]!.params[1], "buyer-9");

  const anonymous = await app.inject({ method: "GET", url: `/users/search?q=${QUERY}` });
  assert.equal(anonymous.statusCode, 401);
  assert.equal(anonymous.json().ok, false);

  await app.close();
});
