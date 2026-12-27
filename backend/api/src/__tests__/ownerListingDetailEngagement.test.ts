import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * GET /listings/:listingId — owner cockpit engagement contract (Round 22).
 *
 * The manage screen's Buyer activity section states the demand top (views)
 * and the sales bottom (unitsSold) beside wishlists/saves/questions/offers.
 * The LIST endpoint already computed both for the owner from the real
 * ledger rows; the DETAIL endpoint — the row the manage screen reads —
 * never carried them, so the cockpit stayed blind to them. This slice adds
 * both facts to the detail engagement block under the same owner gate the
 * list endpoint follows.
 *
 * The handler is inline in index.ts, so it is pinned by source scan — the
 * same convention ownerListingEngagement.test.ts uses.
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
  "app.get('/listings/:listingId'",
  "app.get('/listings/:listingId/questions'",
);

test('views rollup uses the canonical action vocabulary', () => {
  // The same definitions the list endpoint's owner rollup and
  // /seller/analytics/summary use — real ledger rows, never a counter column.
  assert.match(
    handler,
    /action IN \('view', 'qualified_detail_view'\)/,
    'view count must use the canonical view actions (view + qualified_detail_view)',
  );
});

test('unitsSold counts settled orders only — the revenue query\'s status set', () => {
  assert.match(handler, /FROM orders/);
  assert.match(
    handler,
    /status IN \('paid', 'shipped', 'delivered', 'completed'\)/,
    'unitsSold must count settled orders only — the same status set the seller revenue query uses',
  );
});

test('the cockpit facts stay owner-gated at the read itself', () => {
  // The owner identity comes from the authenticated viewer against the
  // row's seller — the same comparison the visibility gate above uses.
  assert.match(
    handler,
    /const isOwnerRead = viewerUserId != null && viewerUserId === row\.seller_id;/,
    'owner identity must be the authenticated viewer against the row seller',
  );
  // Both queries run inside the owner branch — a buyer read pays neither
  // query and carries neither fact.
  assert.match(
    handler,
    /if \(isOwnerRead\) \{[\s\S]*?qualified_detail_view[\s\S]*?\}\)/,
    'the view query must run inside the owner-gated branch',
  );
});

test('the facts fail closed to null, never to zero, off the owner path', () => {
  assert.match(handler, /let viewCount: number \| null = null;/);
  assert.match(handler, /let unitsSold: number \| null = null;/);
});

test('the engagement block emits viewCount and unitsSold additively', () => {
  // Additive: the pre-existing public fields (likes, wishlistCount,
  // collectionSaveCount, activeOfferCount, questionCount,
  // answeredQuestionCount, generatedAt) keep their exact shape.
  assert.match(handler, /viewCount,/);
  assert.match(handler, /unitsSold,/);
  assert.match(handler, /questionCount,/);
  assert.match(handler, /answeredQuestionCount,/);
});
