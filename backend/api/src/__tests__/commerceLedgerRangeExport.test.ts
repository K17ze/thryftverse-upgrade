/**
 * commerceLedgerRangeExport — regression coverage for the range-parameterized
 * commerce ledger read (GET /users/:userId/transactions), the leg the
 * full-range export walks (wave 102):
 *
 *  1. The route stays owner-gated before any ledger row is read — the 401
 *     and 403 verdicts precede the first ledger query.
 *  2. `from`/`to` are real calendar days and an inverted range is a 400,
 *     never a 500: '2026-02-30' matches the date shape but V8's Date rolls
 *     it over, so the shape check alone would bind a day that does not exist.
 *  3. The range and category conditions are built ONCE and applied to both
 *     the page query AND the count — a filter that narrowed only the rows
 *     would leave `total` describing the whole ledger while the pages
 *     describe the range, and the export loop would paginate against a count
 *     it could never reach.
 *  4. The five category predicates mirror the surface's row classifier
 *     (line_type containment OR source_type equality), and 'other' is the
 *     exact negation of the five — one classification, both ends.
 *  5. The account's date span is computed WITHOUT the read's conditions —
 *     a year selector built from the filtered page would vanish the years
 *     the filter removed.
 *  6. The per-page bound (max 200) stays: the export's own cap is a
 *     client-side, disclosed walk bound — the endpoint never grows an
 *     unbounded page.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, "..");
const repoSrc = (rel: string) =>
  readFileSync(path.join(srcRoot, rel), "utf8").replace(/\s+/g, " ");

const index = repoSrc("index.ts");

/** The GET /users/:userId/transactions handler body (up to market-history). */
const routeSection = index.slice(
  index.indexOf("app.get('/users/:userId/transactions'"),
  index.indexOf("app.get('/users/:userId/market-history'"),
);
assert.ok(routeSection.length > 0, "GET /users/:userId/transactions section must be locatable");

// ── Owner gate ───────────────────────────────────────────────────────────────

test("the route is owner-gated before any ledger row is read", () => {
  const unauthorized = routeSection.indexOf("Unauthorized");
  const forbidden = routeSection.indexOf("Access denied");
  const firstLedgerQuery = routeSection.indexOf("FROM ledger_entries");
  assert.ok(unauthorized > -1 && forbidden > -1 && firstLedgerQuery > -1, "gate and query must all be present");
  assert.ok(
    unauthorized < firstLedgerQuery && forbidden < firstLedgerQuery,
    "the 401 and 403 verdicts must precede the ledger query — a stranger never reaches ledger_entries",
  );
});

// ── Range validation ─────────────────────────────────────────────────────────

test("from/to are real calendar days and an inverted range is a 400", () => {
  // The day is verified by round-trip, not by shape alone: V8 rolls
  // '2026-02-30' over to March instead of rejecting it.
  assert.ok(
    routeSection.includes("isRealCalendarDay")
      && routeSection.includes("getUTCDate() === d"),
    "the route must verify the day by round-trip",
  );
  assert.ok(
    routeSection.includes("`from` must be before `to`"),
    "an inverted range must answer a 400 with the reason stated",
  );
  assert.ok(
    routeSection.includes("Invalid query"),
    "a malformed range or category answers a 400, never a 500",
  );
});

test("the range predicates are half-open on the entry clock", () => {
  // [from, to): an inclusive start and an exclusive end — a full year is
  // 01-01 → 01-01 with no edge double-count.
  assert.ok(
    routeSection.includes("le.created_at >= ") && routeSection.includes("le.created_at < "),
    "the range must bind an inclusive lower bound and an exclusive upper bound",
  );
});

// ── One condition set, both queries ──────────────────────────────────────────

test("the range and category conditions apply to the page query AND the count", () => {
  // A single `whereSql` built once is the only way the two queries can agree:
  // if the count query carried its own WHERE (or none), `total` would
  // describe a different ledger than the rows beside it.
  const whereUses = routeSection.split("${whereSql}").length - 1;
  assert.ok(
    whereUses >= 2,
    `the shared where clause must appear in both the page query and the count (found ${whereUses})`,
  );
  assert.ok(
    routeSection.includes("const whereSql = conditionSql.length > 0"),
    "the condition set must be built once, from the same list both queries read",
  );
});

// ── Category predicates ──────────────────────────────────────────────────────

test("the five category predicates mirror the surface's row classifier", () => {
  // Each named category is (line_type containment OR source_type equality),
  // exactly the rules commerceLedgerViewModels.resolveCommerceLedgerCategory
  // renders labels with.
  const expected = [
    "(le.line_type LIKE '%refund%' OR le.source_type = 'refund')",
    "(le.line_type LIKE '%withdrawal%' OR le.source_type = 'withdrawal')",
    "(le.line_type LIKE '%seller_payable%' OR le.source_type = 'sale')",
    "(le.line_type LIKE '%buyer_spend%' OR le.source_type = 'purchase')",
    "(le.line_type LIKE '%payout%' OR le.source_type = 'payout')",
  ];
  for (const predicate of expected) {
    assert.ok(routeSection.includes(predicate), `missing category predicate: ${predicate}`);
  }
  // 'other' is the exact negation of the five — every entry no named category
  // claims, never a hand-picked list that drifts.
  assert.ok(
    routeSection.includes("NOT (${Object.values(CATEGORY_PREDICATES).join(' OR ')})"),
    "'other' must be the negation of the same five predicates, not a separate list",
  );
});

// ── Span ─────────────────────────────────────────────────────────────────────

test("the account's date span is computed without the read's conditions", () => {
  const spanStart = routeSection.indexOf("MIN(le.created_at)");
  assert.ok(spanStart > -1, "the span query must exist");
  const spanQuery = routeSection.slice(spanStart, routeSection.indexOf("spanResult.rows", spanStart));
  assert.ok(
    !spanQuery.includes("${whereSql}"),
    "the span must survive the active filters — a year selector built from the filtered page would vanish the years the filter removed",
  );
  assert.ok(
    routeSection.includes("span: { oldest: span.oldest, newest: span.newest }"),
    "the span must travel in the response",
  );
});

// ── Per-page bound ───────────────────────────────────────────────────────────

test("the per-page bound stays — the endpoint never grows an unbounded page", () => {
  assert.ok(
    routeSection.includes("max(200)"),
    "the page limit keeps its max(200); the export's own cap is a disclosed client-side walk bound",
  );
});