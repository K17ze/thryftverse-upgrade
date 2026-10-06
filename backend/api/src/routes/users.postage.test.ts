/**
 * PATCH /users/me/postage — bundleDiscountPct validation (W30-G).
 *
 * Registers the real `registerUserRoutes` module against a minimal Fastify
 * app with a fake `pg.Pool`, exercising the actual route logic for the
 * seller's bundle-discount percent (migration 346, users.bundle_discount_pct
 * CHECK 0–50):
 *
 *   - bounds:        51 and -1 are rejected; 0 and 50 are accepted
 *   - non-numeric:   strings and non-integer numbers are rejected
 *   - owner-scope:   the UPDATE binds WHERE id = $1 to the SESSION user —
 *                    a caller cannot set another seller's rate
 *   - unauthenticated: 401 before the route runs
 *   - additive:      the pct lands alongside the other postage fields and
 *                    an empty body is still rejected
 *
 * The production app maps a thrown ZodError to 400 via the index.ts error
 * handler — the same mapping is registered here so assertions reflect the
 * real wire contract, not Fastify's default 500.
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";
import { z } from "zod";
import { registerUserRoutes } from "./users.js";

const ME = "user-seller-me";

const POSTAGE_ROW = {
  postage_carrier_key: "evri",
  postage_free_shipping: false,
  postage_bundle_discount: true,
  bundle_discount_pct: 15,
  combined_postage: false,
};

/** Fake pool — serves the postage SELECT/UPDATE, records every call. */
function fakeDb() {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      if (/UPDATE\s+users/i.test(text)) {
        // Mirror the RETURNING shape — echo whatever `column = $N`
        // assignments the SET clause carried so each field round-trips.
        const row = { ...POSTAGE_ROW } as Record<string, unknown>;
        for (const m of text.matchAll(/(\w+)\s*=\s*\$(\d+)/g)) {
          const [, col, idx] = m;
          row[col] = params?.[Number(idx) - 1];
        }
        return { rows: [row] as unknown as T[], rowCount: 1 } as QueryResult<T>;
      }
      if (/FROM\s+users/i.test(text)) {
        return { rows: [POSTAGE_ROW] as unknown as T[], rowCount: 1 } as QueryResult<T>;
      }
      return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
    },
  };
  return db;
}

async function buildApp() {
  const db = fakeDb();
  const app = Fastify();

  // Production error contract: a thrown ZodError is a client 400.
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      reply.code(400).send({ ok: false, error: "Invalid request payload" });
      return;
    }
    reply.code(500).send({ ok: false, error: "Internal error" });
  });

  // Minimal auth stub — mirrors the production preHandler contract.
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

function patchPostage(payload: unknown, authed = true) {
  return {
    method: "PATCH" as const,
    url: "/users/me/postage",
    headers: { ...(authed ? auth : {}), "content-type": "application/json" },
    payload: JSON.stringify(payload),
  };
}

test("GET /users/me/postage returns the seller's bundleDiscountPct", async () => {
  const { app } = await buildApp();
  try {
    const res = await app.inject({ method: "GET", url: "/users/me/postage", headers: auth });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; postage: { bundleDiscountPct: number } };
    assert.equal(body.ok, true);
    assert.equal(body.postage.bundleDiscountPct, 15);
  } finally {
    await app.close();
  }
});

test("PATCH /users/me/postage accepts a valid pct and binds the write to the session user", async () => {
  const { app, db } = await buildApp();
  try {
    const res = await app.inject(patchPostage({ bundleDiscountPct: 25 }));
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; postage: { bundleDiscountPct: number } };
    assert.equal(body.postage.bundleDiscountPct, 25);

    // Owner-scope is structural: WHERE id = $1 binds the session user —
    // there is no caller-supplied user id anywhere in the write.
    const update = db.calls.find((c) => /UPDATE\s+users/i.test(c.text));
    assert.ok(update, "an UPDATE must have run");
    assert.match(update!.text, /WHERE\s+id\s*=\s*\$1/i);
    assert.match(update!.text, /bundle_discount_pct\s*=\s*\$2/i);
    assert.equal(update!.params?.[0], ME);
    assert.equal(update!.params?.[1], 25);
  } finally {
    await app.close();
  }
});

test("PATCH /users/me/postage accepts the boundary values 0 and 50", async () => {
  for (const pct of [0, 50]) {
    const { app, db } = await buildApp();
    try {
      const res = await app.inject(patchPostage({ bundleDiscountPct: pct }));
      assert.equal(res.statusCode, 200, `pct=${pct} must be accepted`);
      const update = db.calls.find((c) => /UPDATE\s+users/i.test(c.text));
      assert.equal(update?.params?.[1], pct);
    } finally {
      await app.close();
    }
  }
});

test("PATCH /users/me/postage rejects out-of-range pcts with 400 and writes nothing", async () => {
  for (const pct of [-1, 51, 100]) {
    const { app, db } = await buildApp();
    try {
      const res = await app.inject(patchPostage({ bundleDiscountPct: pct }));
      assert.equal(res.statusCode, 400, `pct=${pct} must be rejected`);
      assert.equal(
        db.calls.some((c) => /UPDATE\s+users/i.test(c.text)),
        false,
        "no UPDATE may run after a failed validation",
      );
    } finally {
      await app.close();
    }
  }
});

test("PATCH /users/me/postage rejects non-integer and non-numeric pcts", async () => {
  for (const pct of [10.5, "15", "high", null, true]) {
    const { app, db } = await buildApp();
    try {
      const res = await app.inject(patchPostage({ bundleDiscountPct: pct }));
      assert.equal(res.statusCode, 400, `pct=${JSON.stringify(pct)} must be rejected`);
      assert.equal(db.calls.some((c) => /UPDATE\s+users/i.test(c.text)), false);
    } finally {
      await app.close();
    }
  }
});

test("PATCH /users/me/postage requires auth — an anonymous caller cannot set a rate", async () => {
  const { app, db } = await buildApp();
  try {
    const res = await app.inject(patchPostage({ bundleDiscountPct: 50 }, false));
    assert.equal(res.statusCode, 401);
    assert.equal(db.calls.some((c) => /UPDATE\s+users/i.test(c.text)), false);
  } finally {
    await app.close();
  }
});

test("PATCH /users/me/postage rejects an empty body", async () => {
  const { app, db } = await buildApp();
  try {
    const res = await app.inject(patchPostage({}));
    assert.equal(res.statusCode, 400);
    const body = res.json() as { ok: boolean; error: string };
    assert.equal(body.ok, false);
    assert.equal(db.calls.some((c) => /UPDATE\s+users/i.test(c.text)), false);
  } finally {
    await app.close();
  }
});

test("PATCH /users/me/postage keeps bundleDiscountPct additive with the other postage fields", async () => {
  const { app, db } = await buildApp();
  try {
    const res = await app.inject(
      patchPostage({ bundleDiscount: true, bundleDiscountPct: 20, freeShipping: false }),
    );
    assert.equal(res.statusCode, 200);
    const update = db.calls.find((c) => /UPDATE\s+users/i.test(c.text));
    assert.ok(update);
    assert.match(update!.text, /postage_bundle_discount\s*=\s*\$\d+/i);
    assert.match(update!.text, /bundle_discount_pct\s*=\s*\$\d+/i);
    assert.equal(update!.params?.[0], ME);
    assert.ok(update!.params?.includes(20));
  } finally {
    await app.close();
  }
});

// ── combinedPostage — the W30-A seller opt-in (users.combined_postage) ─────

test("GET /users/me/postage returns the seller's combinedPostage flag", async () => {
  const { app } = await buildApp();
  try {
    const res = await app.inject({ method: "GET", url: "/users/me/postage", headers: auth });
    assert.equal(res.statusCode, 200);
    const body = res.json() as { ok: boolean; postage: { combinedPostage: boolean } };
    assert.equal(body.ok, true);
    assert.equal(body.postage.combinedPostage, false);
  } finally {
    await app.close();
  }
});

test("PATCH /users/me/postage accepts a combinedPostage boolean, owner-scoped", async () => {
  for (const flag of [true, false]) {
    const { app, db } = await buildApp();
    try {
      const res = await app.inject(patchPostage({ combinedPostage: flag }));
      assert.equal(res.statusCode, 200, `combinedPostage=${flag} must be accepted`);
      const body = res.json() as { postage: { combinedPostage: boolean } };
      assert.equal(body.postage.combinedPostage, flag);

      const update = db.calls.find((c) => /UPDATE\s+users/i.test(c.text));
      assert.ok(update, "an UPDATE must have run");
      assert.match(update!.text, /WHERE\s+id\s*=\s*\$1/i);
      assert.match(update!.text, /combined_postage\s*=\s*\$2/i);
      assert.equal(update!.params?.[0], ME);
      assert.equal(update!.params?.[1], flag);
    } finally {
      await app.close();
    }
  }
});

test("PATCH /users/me/postage rejects a non-boolean combinedPostage and writes nothing", async () => {
  for (const flag of ["yes", 1, 0, null]) {
    const { app, db } = await buildApp();
    try {
      const res = await app.inject(patchPostage({ combinedPostage: flag }));
      assert.equal(res.statusCode, 400, `combinedPostage=${JSON.stringify(flag)} must be rejected`);
      assert.equal(db.calls.some((c) => /UPDATE\s+users/i.test(c.text)), false);
    } finally {
      await app.close();
    }
  }
});

test("PATCH /users/me/postage keeps combinedPostage additive with the other postage fields", async () => {
  const { app, db } = await buildApp();
  try {
    const res = await app.inject(
      patchPostage({ bundleDiscountPct: 20, combinedPostage: true, freeShipping: true }),
    );
    assert.equal(res.statusCode, 200);
    const update = db.calls.find((c) => /UPDATE\s+users/i.test(c.text));
    assert.ok(update);
    assert.match(update!.text, /bundle_discount_pct\s*=\s*\$\d+/i);
    assert.match(update!.text, /combined_postage\s*=\s*\$\d+/i);
    assert.match(update!.text, /postage_free_shipping\s*=\s*\$\d+/i);
    assert.equal(update!.params?.[0], ME);
    assert.ok(update!.params?.includes(20));
    assert.ok(update!.params?.includes(true));
  } finally {
    await app.close();
  }
});
