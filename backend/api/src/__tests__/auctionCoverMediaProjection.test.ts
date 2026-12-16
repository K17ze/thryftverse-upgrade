// The auction card family's placeholder grammar rides the wire now: every
// auction card read (home rails, board list, watchlist, my-bids, detail)
// emits `coverMedia` — the blurhash/LQIP/authored-focal/rendition ladder
// of the media row that owns the row's imageUrl — resolved through the
// SAME source of truth the discovery feed serves
// (lib/media/listingMediaProjection.loadListingMedia). Before this the
// grids could only flash empty/gray while the feed flashed the image's
// own blur.
//
// The pure projection itself is locked by mediaContract.test.ts
// (projectListingCoverMedia). This deployment has no database, so like
// bidderIdentityPrivacy.test.ts the route-level claim is checked against
// the route source: the media load is ONE batched call per route (no
// per-row N+1) and every mapped row emits the projection.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const indexSource = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.ts'),
  'utf8',
);

function sliceBetween(startMarker: string, endMarker: string, label: string): string {
  const start = indexSource.indexOf(startMarker);
  assert.ok(start >= 0, `marker not found for ${label}: ${startMarker}`);
  const end = indexSource.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `end marker not found for ${label}: ${endMarker}`);
  return indexSource.slice(start, end);
}

/** Every auction card read must batch its media load exactly once. */
function assertBatchedMediaLoad(handler: string, label: string) {
  const calls = handler.match(/loadListingMedia\(/g) ?? [];
  assert.equal(
    calls.length,
    1,
    `${label} must resolve cover media through exactly one loadListingMedia batch — ` +
      `a per-row call is an N+1 on every page`,
  );
  assert.match(
    handler,
    /loadListingMedia\(db, (railListingIds|pageListingIds)\)/,
    `${label} must feed the batched load the listing ids collected from the page rows`,
  );
}

test('GET /auctions/home projects cover media onto every rail row', () => {
  const handler = sliceBetween(
    "app.get('/auctions/home'",
    "app.get('/auctions/facets'",
    'auction home route',
  );
  assertBatchedMediaLoad(handler, 'GET /auctions/home');
  assert.match(
    handler,
    /coverMedia: projectListingCoverMedia\(coverMediaByListing\.get\(row\.listing_id\), row\.image_url\)/,
    'the home mapRow must emit the cover projection of the media row owning the projected imageUrl',
  );
  // The category rail tile rides the representative item's own projection.
  assert.match(
    handler,
    /representativeCoverMedia: repItem\?\.coverMedia \?\? null/,
    'categoryWorlds must carry the representative item\'s cover projection (fail-closed null)',
  );
});

test('GET /auctions projects cover media onto every list row', () => {
  const handler = sliceBetween(
    "app.get('/auctions', async (request, reply) => {",
    "app.post('/auctions', async (request, reply) => {",
    'auction list route',
  );
  assertBatchedMediaLoad(handler, 'GET /auctions');
  assert.match(
    handler,
    /coverMedia: projectListingCoverMedia\(coverMediaByListing\.get\(row\.listing_id\), row\.image_url\)/,
    'the board list mapper must emit the cover projection',
  );
});

test('GET /auctions/watchlist projects cover media onto every row', () => {
  const handler = sliceBetween(
    "app.get('/auctions/watchlist'",
    "app.post('/auctions/:auctionId/watch'",
    'auction watchlist route',
  );
  assertBatchedMediaLoad(handler, 'GET /auctions/watchlist');
  assert.match(
    handler,
    /coverMedia: projectListingCoverMedia\(coverMediaByListing\.get\(row\.listing_id\), row\.image_url\)/,
    'the watchlist mapper must emit the cover projection',
  );
});

test('GET /users/me/auction-bids projects cover media onto the nested auction card', () => {
  const handler = sliceBetween(
    "app.get('/users/me/auction-bids'",
    'registerAuctionLifecycleRoutes({ app, db, queueUserNotification })',
    'my-bids route',
  );
  assertBatchedMediaLoad(handler, 'GET /users/me/auction-bids');
  // The listing_id is nullable on this row — the projection stays
  // fail-closed rather than guessing a map key.
  assert.match(
    handler,
    /coverMedia: projectListingCoverMedia\(\s*row\.listing_id \? coverMediaByListing\.get\(row\.listing_id\) : undefined,\s*row\.image_url,?\s*\)/,
    'the my-bids nested auction must emit the cover projection (nullable listing_id guarded)',
  );
});

test('GET /auctions/:auctionId emits the same cover projection as its list siblings', () => {
  const handler = sliceBetween(
    "app.get('/auctions/:auctionId', async (request, reply) => {",
    "app.get('/auctions/watchlist'",
    'auction detail route',
  );
  // The detail read already loads the full ladder (mediaItems); the cover
  // projection is the card-family field layered on the same media.
  assert.match(
    handler,
    /coverMedia: projectListingCoverMedia\(\s*auctionMedia,\s*auctionMedia\[0\] \? listingMediaImageUrl\(auctionMedia\[0\]\) : row\.image_url,\s*\)/,
    'the detail route must emit coverMedia projected against its own imageUrl',
  );
});

test('the identity-privacy masking survives the media addition (regression lock)', () => {
  // 1acf78fb's owner-only winner-id masking is the rule the media fields
  // were added beside — a projection that regressed it would leak the
  // masked-ledger identity. The home and list mappers keep the exact
  // entitled-read expression.
  const maskingPattern =
    /winnerBidderId:\s*row\.auction_winner_id !== null &&\s*viewerUserId !== null &&\s*\(row\.auction_winner_id === viewerUserId \|\| row\.seller_id === viewerUserId\)\s*\?\s*row\.auction_winner_id\s*:\s*null,/;

  const home = sliceBetween(
    "app.get('/auctions/home'",
    "app.get('/auctions/facets'",
    'auction home route',
  );
  assert.match(
    home,
    maskingPattern,
    'GET /auctions/home lost the owner-only winner-id masking beside the coverMedia addition',
  );

  const list = sliceBetween(
    "app.get('/auctions', async (request, reply) => {",
    "app.post('/auctions', async (request, reply) => {",
    'auction list route',
  );
  assert.match(
    list,
    maskingPattern,
    'GET /auctions lost the owner-only winner-id masking beside the coverMedia addition',
  );
});