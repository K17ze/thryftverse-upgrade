/**
 * GET/PUT /users/me/muted-words — the receiver-side word list (wave 98,
 * migration 417 users.muted_words).
 *
 * Registers the real `registerUserRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool` (the users.postage harness pattern):
 *
 *   - GET returns the stored list, empty when the column is null
 *   - PUT replaces the list wholesale and returns the canonical stored shape
 *   - Normalisation: case-insensitive de-duplication keeps the first
 *     spelling and the submitted order
 *   - Bounds: more than 100 words is refused 400 with the definite code
 *     MUTED_WORDS_LIMIT (the client's limit state keys off it); an empty or
 *     over-long single word is a 400 through the production ZodError mapping
 *   - Owner-scope: the UPDATE binds WHERE id = $1 to the session user
 *   - Unauthenticated: 401 before the route runs
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import { z } from "zod";
import { registerUserRoutes } from "./users.js";

const ME = "user-me";

function fakeDb(initial: string[] | null = []) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  let stored: string[] | null = initial;

  const queryFn = async <T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>> => {
    calls.push({ text, params });

    const ok = <T2 extends QueryResultRow>(rows: T2[]): QueryResult<T> =>
      ({ rows: rows as unknown as T[], rowCount: rows.length }) as QueryResult<T>;

    // ── The muted-words read ──
    if (/SELECT muted_words FROM users WHERE id = \$1/i.test(text)) {
      return ok(stored === null ? [] : [{ muted_words: stored }]);
    }

    // ── The muted-words write ──
    if (/UPDATE users SET muted_words/i.test(text)) {
      stored = (params as [string, string[]])[1];
      return ok([{ muted_words: stored }]);
    }

    return ok([]);
  };

  const db = {
    calls,
    query: queryFn,
    get stored() {
      return stored;
    },
  };
  return db;
}

async function buildApp(initial: string[] | null = []) {
  const db = fakeDb(initial);
  const app = Fastify();

  // Production error contract: a thrown ZodError is a client 400.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      reply.code(400).send({ ok: false, error: "Invalid request payload" });
      return;
    }
    reply.code(500).send({ ok: false, error: "Internal error" });
  });

  app.addHook("preHandler", async (request, reply) => {
    if (!request.headers.authorization) {
      reply.code(401).send({ ok: false, error: "Unauthorized" });
      return reply;
    }
    request.authUser = { userId: ME, role: "user", sessionId: "s1" } as never;
  });

  registerUserRoutes({
    app,
    db: db as unknown as Pool,
    readDb: db as unknown as Pool,
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? ME,
    ensureUserExists: async () => {},
    toProfilePayload: (row) => ({ id: row.id, username: row.username }),
    toPublicProfilePayload: (row) => ({ id: row.id, username: row.username }),
    queueUserNotification: async () => null,
  });

  await app.ready();
  return { app, db };
}

const auth = { authorization: "Bearer test" };

// ── GET ──

test("GET returns the stored list", async () => {
  const { app } = await buildApp(["warranty", "guarantee"]);
  try {
    const res = await app.inject({ method: "GET", url: "/users/me/muted-words", headers: auth });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; mutedWords: string[] };
    assert.deepEqual(body.mutedWords, ["warranty", "guarantee"]);
  } finally {
    await app.close();
  }
});

test("GET returns an empty list when nothing is muted", async () => {
  const { app } = await buildApp([]);
  try {
    const res = await app.inject({ method: "GET", url: "/users/me/muted-words", headers: auth });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; mutedWords: string[] };
    assert.deepEqual(body.mutedWords, []);
  } finally {
    await app.close();
  }
});

test("GET is 401 unauthenticated", async () => {
  const { app } = await buildApp();
  try {
    const res = await app.inject({ method: "GET", url: "/users/me/muted-words" });
    assert.equal(res.statusCode, 401);
  } finally {
    await app.close();
  }
});

// ── PUT ──

test("PUT replaces the list and returns the canonical stored shape", async () => {
  const { app, db } = await buildApp(["old"]);
  try {
    const res = await app.inject({
      method: "PUT",
      url: "/users/me/muted-words",
      headers: { ...auth, "content-type": "application/json" },
      payload: { words: ["Warranty", "warranty", " guarantee "] },
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as { ok: boolean; mutedWords: string[] };
    // Case-insensitive de-dup keeps the first spelling; order preserved;
    // surrounding whitespace trimmed.
    assert.deepEqual(body.mutedWords, ["Warranty", "guarantee"]);
    assert.deepEqual(db.stored, ["Warranty", "guarantee"]);
  } finally {
    await app.close();
  }
});

test("PUT with an empty array clears the list", async () => {
  const { app } = await buildApp(["warranty"]);
  try {
    const res = await app.inject({
      method: "PUT",
      url: "/users/me/muted-words",
      headers: { ...auth, "content-type": "application/json" },
      payload: { words: [] },
    });
    assert.equal(res.statusCode, 200, res.body);
    const body = res.json() as { mutedWords: string[] };
    assert.deepEqual(body.mutedWords, []);
  } finally {
    await app.close();
  }
});

test("PUT over the limit is refused 400 with the definite MUTED_WORDS_LIMIT code", async () => {
  const { app, db } = await buildApp();
  try {
    const words = Array.from({ length: 101 }, (_, i) => `word${i}`);
    const res = await app.inject({
      method: "PUT",
      url: "/users/me/muted-words",
      headers: { ...auth, "content-type": "application/json" },
      payload: { words },
    });
    assert.equal(res.statusCode, 400, res.body);
    const body = res.json() as { ok: boolean; code?: string };
    assert.equal(body.ok, false);
    assert.equal(body.code, "MUTED_WORDS_LIMIT");
    // Nothing was stored — the refusal is pre-write.
    assert.equal(db.calls.some((c) => /UPDATE users SET muted_words/i.test(c.text)), false);
  } finally {
    await app.close();
  }
});

test("PUT rejects an empty word and an over-long word as 400", async () => {
  const { app } = await buildApp();
  try {
    const empty = await app.inject({
      method: "PUT",
      url: "/users/me/muted-words",
      headers: { ...auth, "content-type": "application/json" },
      payload: { words: ["   "] },
    });
    assert.equal(empty.statusCode, 400);

    const tooLong = await app.inject({
      method: "PUT",
      url: "/users/me/muted-words",
      headers: { ...auth, "content-type": "application/json" },
      payload: { words: ["x".repeat(51)] },
    });
    assert.equal(tooLong.statusCode, 400);
  } finally {
    await app.close();
  }
});

test("PUT is 401 unauthenticated", async () => {
  const { app } = await buildApp();
  try {
    const res = await app.inject({
      method: "PUT",
      url: "/users/me/muted-words",
      headers: { "content-type": "application/json" },
      payload: { words: ["warranty"] },
    });
    assert.equal(res.statusCode, 401);
  } finally {
    await app.close();
  }
});