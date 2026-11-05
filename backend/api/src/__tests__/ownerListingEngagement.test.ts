import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * GET /users/:userId/listings — owner engagement rollup contract.
 *
 * The seller inventory surface (InventoryRow) renders per-row metrics from
 * `item.engagement`: views, saves (wishlist), likes. The rollup previously
 * emitted wishlist/collection/offer counts but never `views`, so the eye
 * metric pinned at 0 for every row. The manage-row contract also needs
 * flat `viewCount`/`watcherCount`/`unitsSold`/`coverMediaUrl` fields.
 *
 * All four counters are real reads:
 *   views    = interactions.action IN ('view','qualified_detail_view')
 *   watchers = interactions.action IN ('save','wishlist'), distinct users
 *   unitsSold= orders.status IN settled set
 *   coverMediaUrl = resolved cover image (same value as imageUrl)
 * — the canonical vocabularies /seller/analytics/summary already uses.
 * The rollup stays owner-gated: public storefront viewers get nulls, never
 * another user's engagement numbers.
 *
 * The handler is inline in index.ts, so it is pinned by source scan — the
 * same convention sellerReachDistribution.test.ts uses.
 */

const indexSource = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.ts'),
  'utf8',
);

function sliceHandler(source: string, startMarker: string, endMarker: string): string {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `handler not found: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end > start ? end : source.length);
}

const handler = sliceHandler(
  indexSource,
  "app.get('/users/:userId/listings'",
  "\napp.post('/listing-images'",
);

test('owner engagement rollup counts views with the canonical action vocabulary', () => {
  // The rollup must read interactions directly — the same ledger
  // /seller/analytics/summary uses — not a fabricated counter column.
  assert.match(
    handler,
    /action IN \('view', 'qualified_detail_view'\)/,
    'view rollup must use the canonical view actions (view + qualified_detail_view)',
  );
});

test('watcher rollup counts distinct users across save+wishlist actions', () => {
  assert.match(
    handler,
    /COUNT\(DISTINCT user_id\) FILTER \(WHERE action IN \('save', 'wishlist'\)\).*watcher_count/s,
    'watcher rollup must be distinct users across save+wishlist — canonical watcher definition',
  );
});

test('wishlistCount keeps its existing distinct-user wishlist semantics', () => {
  assert.match(
    handler,
    /COUNT\(DISTINCT user_id\) FILTER \(WHERE action = 'wishlist'\).*wishlist_count/s,
    'wishlistCount semantics changed — keep distinct users on the wishlist action only',
  );
});

test('unitsSold is a real settled-order count, not a status guess', () => {
  assert.match(handler, /FROM orders/);
  assert.match(
    handler,
    /status IN \('paid', 'shipped', 'delivered', 'completed'\)/,
    'unitsSold must count settled orders only — the same status set the seller revenue query uses',
  );
});

test('engagement object emits views, watcherCount and unitsSold additively', () => {
  assert.match(handler, /views:\s*engagementByListing/);
  assert.match(handler, /watcherCount:\s*engagementByListing/);
  assert.match(handler, /unitsSold:\s*engagementByListing/);
});

test('flat manage-row fields are emitted and stay null for non-owner viewers', () => {
  // Flat fields must read through engagementByListing so the owner-only
  // gate below keeps them null on the public storefront surface.
  assert.match(handler, /viewCount:\s*engagementByListing\.get\(row\.id\)\?\.viewCount \?\? null/);
  assert.match(handler, /watcherCount:\s*engagementByListing\.get\(row\.id\)\?\.watcherCount \?\? null/);
  assert.match(handler, /unitsSold:\s*engagementByListing\.get\(row\.id\)\?\.unitsSold \?\? null/);
  assert.match(handler, /coverMediaUrl:/);
});

test('engagement rollup stays owner-gated', () => {
  assert.match(
    handler,
    /if \(viewerIsOwner && listingIds\.length > 0\)/,
    'the engagement rollup must only run for the owner/admin viewer',
  );
  // The public-status scope guard must still precede the rollup — a
  // storefront fetch can never receive drafts, and engagement stays null.
  assert.match(
    handler,
    /const viewerIsOwner = viewerUserId === userId \|\| request\.authUser\?\.role === 'admin';/,
    'only the matching owner or an admin can enable the private rollup',
  );
  assert.match(handler, /buildUserListingQuery\(userId, viewerIsOwner, input\)/);
});
