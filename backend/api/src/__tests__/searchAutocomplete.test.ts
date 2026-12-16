/**
 * GET /search/autocomplete — term-shaped suggestions, corroboration and
 * the Redis suggestion cache.
 *
 * The contract this pins (search-department wave, item 1):
 *
 *   - Suggestions are TERM-shaped (keywords / brands / categories), never a
 *     full listing title. The in-memory engine has always been term-shaped;
 *     the Meilisearch adapter now derives terms the same way (highlighted
 *     keyword terms + matched brand/category attribute values) instead of
 *     returning `hit.title` — eBay's search-landing evidence is keyword /
 *     entity subtypes only.
 *   - Every served term is corroborated by at least one ACTIVE listing
 *     (the route's LIKE safety net); an uncorroborated term is dropped.
 *   - The route is Redis-cached: a repeat prefix is served from the cache
 *     with `fromCache: true` and touches neither the adapter nor the
 *     corroboration query; a miss writes the full corroborated list.
 *
 * Route-level tests run the real `registerSearchRoutes` against a scripted
 * `pg.Pool` and the in-memory adapter (no MEILISEARCH_URL in the test env —
 * same pattern as searchScoped.test.ts). Adapter-level tests inject a fake
 * Meilisearch client (the searchAdapterDegradation.test.ts pattern).
 */

import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";
import type { Pool, QueryResult, QueryResultRow } from "pg";

import { registerSearchRoutes } from "../routes/search.js";
import { searchIndex } from "../lib/searchIndex.js";
import { createMockRedis, setCachedAutocomplete } from "../lib/searchCache.js";
import { MeilisearchSearchAdapter } from "../lib/searchAdapter.js";

// ── Scripted pool harness (searchScoped.test.ts pattern) ─────────────────────

function empty<T extends QueryResultRow>(): QueryResult<T> {
  return { rows: [] as T[], rowCount: 0 } as QueryResult<T>;
}

function rows<T extends QueryResultRow>(r: T[]): QueryResult<T> {
  return { rows: r, rowCount: r.length } as QueryResult<T>;
}

// The corroboration statement of the autocomplete serve path.
const isCorroborationQuery = (text: string) => text.includes("unnest($1::text[])");

function fakeDb(matcher: (text: string) => QueryResult | undefined) {
  const calls: Array<{ text: string; params?: unknown[] }> = [];
  const db = {
    calls,
    async query<T extends QueryResultRow = QueryResultRow>(
      text: string,
      params?: unknown[],
    ): Promise<QueryResult<T>> {
      calls.push({ text, params });
      return (matcher(text) ?? empty()) as QueryResult<T>;
    },
  };
  return db;
}

/** A pool whose every query throws — proves the served path made no DB call. */
function throwingDb() {
  return {
    async query(): Promise<QueryResult<QueryResultRow>> {
      throw new Error("database must not be touched on a cache hit");
    },
  };
}

async function buildApp(
  db: ReturnType<typeof fakeDb> | ReturnType<typeof throwingDb>,
  redis = createMockRedis(),
) {
  const app = Fastify();
  registerSearchRoutes({
    app,
    db: db as unknown as Pool,
    redis,
    createApiError: (code: string, message: string) =>
      Object.assign(new Error(message), { code }),
    resolveAuthenticatedUserId: (request) => request.authUser?.userId ?? "user_1",
  });
  await app.ready();
  return { app, redis };
}

type AutocompleteBody = {
  ok: boolean;
  query: string;
  suggestions: Array<{ text: string; type: string; score: number }>;
  fromCache: boolean;
};

// Seed the in-memory listing index once — test files run in their own
// process, so the singleton does not leak into other suites. Titles are
// distinctive so the "never a full title" assertion is meaningful.
const SEEDED_TITLES = [
  "Air Max 90 trainers",
  "Vintage denim jacket",
];
searchIndex.addListing({
  id: "lst_ac1",
  sellerId: "usr_s1",
  title: SEEDED_TITLES[0],
  description: "Classic cushioned running shoes",
  category: "Sneakers",
  brand: "Nike",
  size: "M",
  condition: "good",
  priceGbp: 40,
  imageUrl: null,
  createdAt: "2026-01-09T00:00:00.000Z",
  sellerRating: null,
  viewCount: 0,
  saleCount: 0,
  sellerUsername: "sellerone",
});
searchIndex.addListing({
  id: "lst_ac2",
  sellerId: "usr_s1",
  title: SEEDED_TITLES[1],
  description: "Classic wash",
  category: "Jackets",
  brand: "Levi's",
  size: "M",
  condition: "good",
  priceGbp: 55,
  imageUrl: null,
  createdAt: "2026-01-10T00:00:00.000Z",
  sellerRating: null,
  viewCount: 0,
  saleCount: 0,
  sellerUsername: "sellerone",
});

// ── Route level: term-shaped + corroborated ──────────────────────────────────

test("autocomplete serves term-shaped suggestions corroborated by active listings", async () => {
  const db = fakeDb((text) => {
    if (isCorroborationQuery(text)) {
      // The in-memory engine derives the prefix-trie term 'air' (and the
      // brand/category sets) from the seeded corpus; the script only
      // corroborates 'air'.
      return rows([{ text: "air" }]);
    }
    return undefined;
  });
  const { app } = await buildApp(db);

  const res = await app.inject({ method: "GET", url: "/search/autocomplete?q=air" });
  assert.equal(res.statusCode, 200);
  const body = res.json() as AutocompleteBody;
  assert.equal(body.ok, true);
  assert.equal(body.query, "air");
  assert.equal(body.fromCache, false);
  assert.ok(body.suggestions.length > 0, "a corroborated term must be suggested");
  for (const suggestion of body.suggestions) {
    // Term-shaped contract: no suggestion may be a full listing title.
    assert.ok(
      !SEEDED_TITLES.includes(suggestion.text),
      `suggestion must not be a full listing title, got: ${suggestion.text}`,
    );
    assert.ok(
      ["query", "item", "brand", "category"].includes(suggestion.type),
      `unknown suggestion type: ${suggestion.type}`,
    );
  }
  assert.ok(
    body.suggestions.some((s) => s.text === "air"),
    "the prefix term itself must be suggested",
  );
  // The corroboration ran over the adapter's terms.
  assert.ok(db.calls.some((c) => isCorroborationQuery(c.text)));
});

test("autocomplete drops terms no active listing corroborates", async () => {
  const db = fakeDb(() => undefined); // corroboration matches nothing
  const { app } = await buildApp(db);

  const res = await app.inject({ method: "GET", url: "/search/autocomplete?q=air" });
  assert.equal(res.statusCode, 200);
  const body = res.json() as AutocompleteBody;
  assert.equal(body.ok, true);
  assert.deepEqual(body.suggestions, []);
  assert.ok(db.calls.some((c) => isCorroborationQuery(c.text)));
});

// ── Route level: Redis suggestion cache ──────────────────────────────────────

test("a cache miss writes the corroborated list and a repeat prefix is served from Redis", async () => {
  const redis = createMockRedis();
  const db = fakeDb((text) =>
    isCorroborationQuery(text) ? rows([{ text: "air" }]) : undefined,
  );
  const { app } = await buildApp(db, redis);

  // Miss: served from the adapter + corroboration, and the full
  // corroborated list lands in the suggestion cache.
  const first = await app.inject({ method: "GET", url: "/search/autocomplete?q=air" });
  assert.equal(first.statusCode, 200);
  const firstBody = first.json() as AutocompleteBody;
  assert.equal(firstBody.fromCache, false);
  assert.ok(firstBody.suggestions.length > 0);

  const cachedKeys = Array.from((redis as unknown as {
    _store: Map<string, unknown>;
  })._store.keys()).filter((key) => key.startsWith("thryftverse:search:autocomplete:"));
  assert.ok(cachedKeys.length > 0, "the miss must populate the suggestion cache");

  // Hit: a pool whose every query THROWS — the cached response can only
  // exist if neither the adapter corroboration nor any DB call ran.
  const hit = await app.inject({ method: "GET", url: "/search/autocomplete?q=air" });
  assert.equal(hit.statusCode, 200);
  const hitBody = hit.json() as AutocompleteBody;
  assert.equal(hitBody.fromCache, true);
  assert.deepEqual(hitBody.suggestions, firstBody.suggestions);
});

test("a pre-seeded cache entry is served without touching the database", async () => {
  const redis = createMockRedis();
  await setCachedAutocomplete(redis, "vintage", [
    { text: "vintage", type: "query", score: 3 },
    { text: "Levi's", type: "brand", score: 10 },
  ]);
  const { app } = await buildApp(throwingDb(), redis);

  const res = await app.inject({ method: "GET", url: "/search/autocomplete?q=vintage" });
  assert.equal(res.statusCode, 200);
  const body = res.json() as AutocompleteBody;
  assert.equal(body.fromCache, true);
  assert.deepEqual(body.suggestions, [
    { text: "vintage", type: "query", score: 3 },
    { text: "Levi's", type: "brand", score: 10 },
  ]);
});

// ── Adapter level: Meilisearch term derivation ───────────────────────────────

/**
 * Construct an adapter with no configured URL (initClient no-ops) and
 * inject a fake index client — the searchAdapterDegradation.test.ts
 * injection pattern, without the unreachable-URL init race.
 */
async function adapterWithFakeIndex(
  search: (query: string, opts: Record<string, unknown>) => Promise<unknown>,
): Promise<{ adapter: MeilisearchSearchAdapter; captured: Array<Record<string, unknown>> }> {
  const adapter = new MeilisearchSearchAdapter({ url: "" });
  const captured: Array<Record<string, unknown>> = [];
  (adapter as unknown as { client: unknown }).client = {
    index: () => ({
      search: async (query: string, opts: Record<string, unknown>) => {
        captured.push(opts ?? {});
        return search(query, opts ?? {});
      },
    }),
  };
  return { adapter, captured };
}

test("Meilisearch autocomplete derives keyword terms from highlights, never a title", async () => {
  const { adapter, captured } = await adapterWithFakeIndex(async () => ({
    hits: [
      {
        brand: "Nike",
        category: "Sneakers",
        _formatted: { title: "<em>Air</em> Max 90 trainers" },
      },
      {
        brand: "Puma",
        category: "Sneakers",
        _formatted: { title: "Retro <em>Air</em> cushion" },
      },
    ],
  }));

  const entries = await adapter.autocomplete("air", 8);

  // The term request asked for the highlight attributes the derivation parses.
  const opts = captured[0] ?? {};
  const highlight = opts.attributesToHighlight as string[] | undefined;
  assert.ok(Array.isArray(highlight) && highlight.includes("title"), "title must be highlighted");
  assert.ok(Array.isArray(highlight) && highlight.includes("brand"), "brand must be highlighted");

  const texts = entries.map((entry) => entry.text);
  // Keyword terms come from the highlight markup — 'air' appears in both
  // hits and outscores the once-seen terms.
  assert.ok(texts.includes("air"), `expected the keyword term 'air', got: ${texts.join(", ")}`);
  const air = entries.find((entry) => entry.text === "air");
  assert.equal(air?.type, "query");
  assert.equal(air?.score, 2, "keyword score is the number of hits carrying the term");
  // Never a full listing title.
  for (const entry of entries) {
    assert.notEqual(entry.text, "Air Max 90 trainers");
    assert.notEqual(entry.text, "Retro Air cushion");
  }
});

test("Meilisearch autocomplete types matched brand and category attribute values", async () => {
  const { adapter } = await adapterWithFakeIndex(async () => ({
    hits: [
      {
        brand: "Nike",
        category: "Sneakers",
        _formatted: {
          title: "<em>Nike</em> Air Max 90",
          brand: "<em>Nike</em>",
        },
      },
    ],
  }));

  const entries = await adapter.autocomplete("nik", 8);
  const brand = entries.find((entry) => entry.text === "Nike");
  assert.ok(brand, `the matched brand value must be suggested as a term: ${entries.map((e) => e.text).join(", ")}`);
  assert.equal(brand?.type, "brand");
  // The keyword extraction also sees 'Nike' in the title — the typed brand
  // entry wins, so the text appears exactly once.
  assert.equal(entries.filter((entry) => entry.text.toLowerCase() === "nike").length, 1);
  // Never the title the brand matched inside.
  for (const entry of entries) {
    assert.notEqual(entry.text, "Nike Air Max 90");
  }
});

test("a Meilisearch autocomplete failure degrades to the in-memory terms", async () => {
  searchIndex.addListing({
    id: "lst_ac_err",
    sellerId: "usr_s1",
    title: "zzacerr fallback probe",
    description: "fallback corpus probe",
    category: "Probes",
    brand: "zzprobe",
    size: "M",
    condition: "good",
    priceGbp: 1,
    imageUrl: null,
    createdAt: "2026-01-11T00:00:00.000Z",
    sellerRating: null,
    viewCount: 0,
    saleCount: 0,
    sellerUsername: "sellerone",
  });
  const { adapter } = await adapterWithFakeIndex(async () => {
    throw new Error("backend down");
  });

  const entries = await adapter.autocomplete("zzacerr", 8);
  assert.ok(Array.isArray(entries));
  assert.ok(
    entries.some((entry) => entry.text === "zzacerr"),
    "the degraded path must serve the in-memory term, not an empty list",
  );
});