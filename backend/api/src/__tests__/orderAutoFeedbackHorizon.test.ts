/**
 * orderAutoFeedbackHorizon — the read-side disclosure of the auto-feedback
 * rule, and the dispatch-extension replay finding.
 *
 *  1. GET /orders/:orderId and the GET /users/:userId/orders list rows both
 *     project `autoFeedbackAt` through the ONE definition the buyer-silence
 *     sweep's rule lives in (lib/autoFeedback.ts autoFeedbackHorizonSql) —
 *     the sweep's own anchor, window and no-review guard — so a surface can
 *     disclose the horizon the sweep will act on instead of a client guessing
 *     one from deliveredAt. The window is bound from the configured policy
 *     value the sweep's own policy carries (config.autoFeedbackWindowDays),
 *     never a literal in either route.
 *  2. The projection is fail-closed and additive: null when the order cannot
 *     earn it (not a reviewable status, a review row exists, no anchor), and
 *     the sweep's evaluation is untouched by the read.
 *  3. The dispatch-extension respond replay finding: the route locks the
 *     order FOR UPDATE and reads the extension only while it is 'pending',
 *     so a replay of a committed response 404s — it cannot duplicate the
 *     response — which is why the client resolves an unknown outcome through
 *     the order read (its natural read-back) and not through a replay.
 *     No server guard is needed for the replay; the guards that exist are
 *     pinned here so the finding cannot silently rot.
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
const autoFeedbackLib = repoSrc("lib/autoFeedback.ts");

/** The GET /orders/:orderId handler body (up to the orders list route). */
const getOrderSection = index.slice(
  index.indexOf("app.get('/orders/:orderId',"),
  index.indexOf("app.get('/users/:userId/orders'"),
);
assert.ok(getOrderSection.length > 0, "GET /orders/:orderId section must be locatable");

/** GET /users/:userId/orders handler body (up to the buyer-protection route). */
const listOrdersSection = index.slice(
  index.indexOf("app.get('/users/:userId/orders'"),
  index.indexOf("app.get('/orders/:orderId/protection'"),
);
assert.ok(listOrdersSection.length > 0, "GET /users/:userId/orders section must be locatable");

/** POST /orders/:orderId/dispatch-extension/respond handler body. */
const respondSection = index.slice(
  index.indexOf("app.post('/orders/:orderId/dispatch-extension/respond',"),
  index.indexOf("app.post('/orders/:orderId/refund',"),
);
assert.ok(respondSection.length > 0, "dispatch-extension respond section must be locatable");

// ── The shared definition ───────────────────────────────────────────────────

test("lib/autoFeedback.ts defines the horizon projection from the sweep's own rule", () => {
  assert.ok(
    autoFeedbackLib.includes("export function autoFeedbackHorizonSql"),
    "the horizon projection must be an exported fragment, not route-local SQL",
  );
  // The sweep's anchor: delivered_at, falling back to updated_at — the same
  // expression evaluateBuyerSilence's candidate select uses.
  assert.ok(
    autoFeedbackLib.includes("COALESCE(${orderAlias}.delivered_at, ${orderAlias}.updated_at)"),
    "the projection must anchor on COALESCE(delivered_at, updated_at) — the sweep's anchor",
  );
  // The sweep's reviewable statuses.
  assert.ok(
    autoFeedbackLib.includes("WHEN ${orderAlias}.status IN ('delivered', 'completed')"),
    "the projection must fire only on the sweep's reviewable statuses",
  );
  // The sweep's own no-review guard — a buyer review written between sweeps
  // wins, so the horizon is not disclosed once one exists. (Asserted as the
  // fragment's contiguous source pieces: the fragment is an array join, so
  // the guard's clauses sit in separate literals.)
  assert.ok(
    autoFeedbackLib.includes("AND NOT EXISTS (")
      && autoFeedbackLib.includes("SELECT 1 FROM order_reviews rv WHERE rv.order_id = ${orderAlias}.id"),
    "the projection must carry the sweep's NOT EXISTS review guard",
  );
  // The window arrives bound, never literal: one constant (the configured
  // policy the sweep's policy carries), two consumers.
  assert.ok(
    autoFeedbackLib.includes("make_interval(days => ${windowDaysParam}::int)"),
    "the window must be a bound parameter, never a literal in the fragment",
  );
  assert.ok(
    !/windowDays\s*[:=]\s*14/.test(autoFeedbackLib.slice(
      autoFeedbackLib.indexOf("export function autoFeedbackHorizonSql"),
      autoFeedbackLib.indexOf("export function autoFeedbackHorizonSql") + 900,
    )),
    "the fragment must not hardcode a 14-day window of its own",
  );
});

test("the sweep's evaluation is untouched by the projection", () => {
  // The read adds a projection; it does not rewrite the rule. The sweep still
  // computes its own cutoff from the policy window and still inserts on the
  // UNIQUE(order_id) guard.
  assert.ok(
    autoFeedbackLib.includes("const cutoff = new Date(")
      && autoFeedbackLib.includes("now.getTime() - policy.windowDays * 24 * 60 * 60 * 1000"),
    "evaluateBuyerSilence must keep computing its own cutoff from the policy window",
  );
  assert.ok(
    autoFeedbackLib.includes("ON CONFLICT (order_id) DO NOTHING"),
    "the sweep's insert guard must remain",
  );
});

// ── GET /orders/:orderId — the horizon projection ───────────────────────────

test("GET /orders/:orderId projects the horizon through the shared fragment", () => {
  assert.ok(
    getOrderSection.includes(
      "${autoFeedbackHorizonSql({ orderAlias: 'o', windowDaysParam: '$2' })} AS auto_feedback_at",
    ),
    "the detail query must project the shared fragment, not a local reading of it",
  );
  assert.ok(
    getOrderSection.includes("[orderId, config.autoFeedbackWindowDays]"),
    "the detail query must bind the configured window the sweep's policy carries",
  );
  assert.ok(
    getOrderSection.includes("auto_feedback_at: Date | null;"),
    "the row type must declare the projection so the response cannot invent it",
  );
});

test("GET /orders/:orderId ships the horizon as ISO-8601", () => {
  assert.ok(
    getOrderSection.includes("autoFeedbackAt: row.auto_feedback_at")
      && getOrderSection.includes("new Date(row.auto_feedback_at).toISOString()"),
    "the horizon must ship ISO-8601 — raw Postgres ::text parses as NaN on Hermes",
  );
  assert.ok(
    getOrderSection.includes(": null,")
      && /autoFeedbackAt: row\.auto_feedback_at\s*\?\s*new Date\(row\.auto_feedback_at\)\.toISOString\(\)\s*:\s*null,/.test(getOrderSection),
    "an absent horizon stays null — fail-closed, never a default window",
  );
});

// ── GET /users/:userId/orders — the same answer on list rows ────────────────

test("GET /users/:userId/orders projects the same horizon on list rows", () => {
  assert.ok(
    listOrdersSection.includes("AS auto_feedback_at"),
    "the list query must project the horizon — list rows and the detail page state one answer",
  );
  assert.ok(
    listOrdersSection.includes("autoFeedbackHorizonSql"),
    "the list projection must go through the shared fragment, not a second copy of the rule",
  );
  assert.ok(
    listOrdersSection.includes("[...params, config.autoFeedbackWindowDays, limit + 1]"),
    "the list query must bind the configured window before the LIMIT parameter",
  );
  assert.ok(
    listOrdersSection.includes("auto_feedback_at: Date | null;"),
    "the list row type must declare the projection",
  );
  assert.ok(
    /autoFeedbackAt: row\.auto_feedback_at\s*\?\s*new Date\(row\.auto_feedback_at\)\.toISOString\(\)\s*:\s*null,/.test(listOrdersSection),
    "list rows must serialize the horizon ISO-8601 or null",
  );
});

test("the horizon parameter is spliced before the LIMIT placeholder it precedes", () => {
  // The list query builds its placeholders through paramIdx. The window param
  // must be allocated BEFORE the template literal splices LIMIT $${paramIdx},
  // and the params array must carry it in that position — a mis-numbered
  // parameter would fail every list request, not just this projection.
  const windowIdx = listOrdersSection.indexOf("const autoFeedbackWindowParam = `$${paramIdx}`;");
  const limitIdx = listOrdersSection.indexOf("LIMIT $${paramIdx}");
  assert.ok(windowIdx > -1, "the window parameter placeholder must be allocated");
  assert.ok(limitIdx > windowIdx, "the LIMIT placeholder must be spliced after the window parameter");
  const incrementIdx = listOrdersSection.indexOf("paramIdx += 1;", windowIdx);
  assert.ok(incrementIdx > -1 && incrementIdx < limitIdx, "paramIdx must advance before the LIMIT splice");
});

// ── Dispatch-extension respond — the replay finding ─────────────────────────
//
// The client classifies a lost response as unknown and resolves it through
// the order read, not a replay. That is only safe because the route cannot
// duplicate a committed response: it locks the order, and it reads the
// extension only while the extension is 'pending' — a second response to an
// already-answered extension finds nothing and 404s. The guards are pinned
// here; if one is ever relaxed, this finding is no longer true and the test
// fails before the client's read-back assumption rots.

test("dispatch-extension respond locks the order and reads only a pending extension", () => {
  assert.ok(
    respondSection.includes("FROM orders WHERE id = $1 LIMIT 1 FOR UPDATE"),
    "the respond route must lock the order row before answering",
  );
  assert.ok(
    respondSection.includes("FROM order_dispatch_extensions")
      && respondSection.includes("AND status = 'pending'"),
    "the extension read must filter on 'pending' — an answered extension is not re-readable",
  );
  assert.ok(
    respondSection.includes("WHERE order_id = $1 AND status = 'pending'"),
    "the pending filter must apply to the order's extensions",
  );
  // A replay of a committed response therefore 404s ("No pending dispatch
  // extension for this order") rather than re-responding.
  assert.ok(
    respondSection.includes("No pending dispatch extension for this order"),
    "a replay against an answered extension must 404, not duplicate the response",
  );
});

test("dispatch-extension respond is status-guarded — a replay cannot move a shipped order's clock", () => {
  assert.ok(
    respondSection.includes("if (order.status !== 'paid')"),
    "the route must refuse once the order left 'paid'",
  );
  assert.ok(
    respondSection.includes("ORDER_EXTENSION_STALE"),
    "the refusal must carry its truth code",
  );
  // The response write targets the locked extension row by id and stamps the
  // response columns — a second pass over the same extension is impossible
  // because the row is no longer 'pending'.
  assert.ok(
    respondSection.includes("SET status = $2, responded_by = $3, responded_at = NOW()")
      && respondSection.includes("WHERE id = $1"),
    "the response write must target the single locked extension row by id",
  );
});
