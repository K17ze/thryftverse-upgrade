/**
 * sellerWorkOrdering — contract coverage for sort=work on
 * GET /users/:userId/orders.
 *
 * The Seller Hub order rail must lead with the earliest confirmed dispatch
 * deadline, which only the server can guarantee across the seller's whole
 * order set — a client re-sort of the first six recency-ordered rows can
 * leave the most overdue shipment below the fold. The endpoint therefore
 * owns the work ordering:
 *
 *  1. sort=work buckets dispatchable statuses (paid/processing/preparing)
 *     ahead of other in-flight orders and settled history.
 *  2. Within the dispatch bucket the effective ship-by orders ascending —
 *     the same extension-folded precedence the row projection applies.
 *  3. The (created_at, id) cursor cannot paginate a non-created_at ordering,
 *     so the contract is first-page-only: cursor/createdBefore and non-seller
 *     roles are rejected with 400, not silently mis-ordered.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const here = path.dirname(fileURLToPath(import.meta.url));
const index = readFileSync(path.resolve(here, "..", "index.ts"), "utf8").replace(/\s+/g, " ");

const listOrdersSection = index.slice(
  index.indexOf("app.get('/users/:userId/orders'"),
  index.indexOf("app.get('/orders/:orderId/protection'"),
);
assert.ok(listOrdersSection.length > 0, "GET /users/:userId/orders section must be locatable");

test("sort=work is declared on the list contract and gated to sellers", () => {
  assert.ok(
    listOrdersSection.includes("sort: z.enum(['recent', 'work']).default('recent')"),
    "the query schema must declare sort with a 'work' mode",
  );
  assert.ok(
    listOrdersSection.includes("sort=work is only valid for role=seller"),
    "non-seller roles must be rejected for sort=work",
  );
  assert.ok(
    listOrdersSection.includes("sort=work does not support cursor pagination"),
    "cursor pagination must be rejected for sort=work",
  );
});

test("sort=work orders the dispatch queue by effective ship-by", () => {
  assert.ok(
    listOrdersSection.includes("workOrderClause"),
    "the work ordering must be a named clause applied to the query",
  );
  assert.ok(
    listOrdersSection.includes("WHEN LOWER(o.status) IN ('paid', 'processing', 'preparing') THEN 0"),
    "dispatchable statuses must lead the work ordering",
  );
  assert.ok(
    listOrdersSection.includes("('delivered', 'completed', 'cancelled', 'refunded', 'returned') THEN 2"),
    "settled history must rank last in the work ordering",
  );
  assert.ok(
    listOrdersSection.includes("dispatch_sla_days || ' days'"),
    "the deadline key must derive ship-by from the seller's SLA snapshot",
  );
  assert.ok(
    listOrdersSection.includes("ext.proposed_ship_by"),
    "an accepted dispatch extension must take precedence in the deadline key",
  );
});
