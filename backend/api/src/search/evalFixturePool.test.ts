/**
 * Categorical word-boundary legs (W33) — regression tests for the
 * substring-overmatch fix in `computeSearchResults`.
 *
 * Drives the REAL `computeSearchResults` SQL through the search-eval
 * fixture pool, so the emitted SQL shape and the JS semantic mirror are
 * exercised together (the fixture throws on any query shape it doesn't
 * recognise — a leg change that the mirror doesn't track fails loudly).
 *
 * Covered:
 *   - 'men' no longer infix-matches category 'women'
 *   - 'tote' no longer infix-matches brand 'Toteme'
 *   - plural tolerance keeps 'bag' → 'bags' honest
 *   - multi-word phrases still boundary-match ('max mara',
 *     'north face' ⊂ 'The North Face', 'h&m' ⊂ 'H&M')
 *   - regex metacharacters in q are escaped ('.*' cannot match all)
 *   - title/description keep substring (infix) matching
 */

import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";

import { computeSearchResults } from "../routes/searchExtended.js";
import { createSearchEvalFixturePool } from "./evalFixturePool.js";

const pool = createSearchEvalFixturePool() as unknown as Pool;

interface ResultItem {
  id: string;
  brand: string | null;
  category: string | null;
}

const search = async (q: string) => {
  const out = await computeSearchResults(
    pool,
    q,
    24,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    "relevance",
    1,
    "test-policy",
    false,
  );
  return { ...out, items: out.items as ResultItem[] };
};

test("'men' surfaces only men-category rows — 'women' is not an infix hit", async () => {
  const out = await search("men");
  assert.equal(out.total, 9);
  assert.ok(
    out.items.every((i) => i.category === "men"),
    `expected only men-category rows, got ${JSON.stringify(
      out.items.map((i) => ({ id: i.id, category: i.category })),
    )}`,
  );
});

test("'tote' no longer reaches brand 'Toteme'", async () => {
  const out = await search("tote");
  assert.equal(out.total, 1);
  assert.equal(out.items[0]?.id, "evl_ferragamo_tote");
});

test("plural tolerance: 'bag' still reaches category 'bags'", async () => {
  const out = await search("bag");
  assert.deepEqual(
    out.items.map((i) => i.id).sort(),
    ["evl_chanel_flap", "evl_ferragamo_tote"],
  );
});

test("multi-word brand phrases still boundary-match", async () => {
  const maxMara = await search("max mara");
  assert.ok(maxMara.items.some((i) => i.id === "evl_maxmara_coat"));

  // Infix-at-boundary is preserved: the phrase 'north face' sits on
  // word boundaries inside brand 'The North Face'.
  const northFace = await search("north face");
  assert.ok(northFace.items.some((i) => i.id === "evl_tnf_puffer"));
});

test("punctuation-bearing brand 'h&m' still matches 'H&M'", async () => {
  const out = await search("h&m");
  assert.ok(out.items.some((i) => i.id === "evl_hm_shirt"));
});

test("regex metacharacters in q are escaped — '.*' matches nothing", async () => {
  const out = await search(".*");
  assert.equal(out.total, 0);
  assert.equal(out.items.length, 0);
});

test("long-text columns keep substring matching on the fallback leg", async () => {
  // 'uptse' is an infix of the title word 'Nuptse' — not a lexeme, not
  // a boundary hit — so only the title substring leg can reach the row.
  const out = await search("uptse");
  assert.equal(out.fallback, true);
  assert.ok(out.items.some((i) => i.id === "evl_tnf_puffer"));
});
