// Bidder identity is masked on every public read path — and the mask is only
// a mask if the raw id never rides along beside it.
//
// The auction surfaces mask handles at the source (lib/bidderMask.ts,
// lib/bidderHandle.ts: "a leaked id is what this exists to prevent") and the
// retraction broadcast already states the rule in code: "No bidderId — the
// topic is public and unmasking who dropped out leaks the masked-ledger
// identity." Three paths violated it by shipping the raw `bidder_id` next to
// the masked handle, which any viewer could resolve back to a full identity
// through the public GET /users/:userId/profile — defeating the mask for
// anonymous and third-party viewers alike:
//
//   1. GET /auctions/:auctionId/bids  — ledger rows carried raw bidderId
//   2. GET /auctions/:auctionId       — the bidActivity window did the same
//   3. auction.bid.created            — the per-auction broadcast carried it
//      (auctions.market never did; the retraction emit never did)
//
// The projection contract now: `bidderId` is the bid owner's OWN row only
// (null for everyone else), the public broadcast carries no bidder id at all.
// Client ownership detection compares `row.bidderId === viewerId`, so null
// still resolves as "not you" — no entitled surface loses anything.
//
// This deployment has no database, so like auctionBidLedgerPage.test.ts the
// claim is checked against the route source: the serializer expressions and
// the emitted payload shapes are the contract.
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

test('GET /auctions/:auctionId/bids emits the raw bidder id only to the row owner', () => {
  const handler = sliceBetween(
    "app.get('/auctions/:auctionId/bids'",
    "\napp.post('/auctions/:auctionId/bids'",
    'bid ledger route',
  );

  assert.match(
    handler,
    /bidderId:\s*viewerUserId === row\.bidder_id \? row\.bidder_id : null/,
    'the ledger route ships a raw bidderId to viewers who are not the bidder — the masked handle beside it is defeated by the public profile read',
  );
});

test('GET /auctions/:auctionId bidActivity emits the raw bidder id only to the row owner', () => {
  const handler = sliceBetween(
    "app.get('/auctions/:auctionId', async (request, reply) => {",
    "\napp.get('/auctions/watchlist'",
    'auction detail route',
  );

  assert.match(
    handler,
    /bidderId:\s*viewerUserId === b\.bidder_id \? b\.bidder_id : null/,
    'the detail bid-activity window ships a raw bidderId to viewers who are not the bidder',
  );
});

test('the public auction.bid.created broadcast carries no raw bidder id', () => {
  // The per-auction emit is the first 'auction.bid.created' publish; the
  // slice ends where the auctions.market emit begins.
  const perAuctionEmit = sliceBetween(
    "type: 'auction.bid.created',",
    "topic: 'auctions.market',",
    'per-auction bid broadcast',
  );

  // Property form only (`bidderId,` / `bidderId:`) — the explanatory comment
  // in the payload names the withheld field without emitting it.
  assert.ok(
    !/\bbidderId\s*[,:]/.test(perAuctionEmit),
    'the per-auction bid broadcast carries a raw bidderId on a public topic — the retraction emit documents the rule this breaks',
  );
});

test('the retraction broadcast stays bidder-id-free (regression lock)', () => {
  const retractionEmit = sliceBetween(
    "type: 'auction.bid.retracted',\n      payload: {",
    "topic: 'auctions.market',",
    'per-auction retraction broadcast',
  );

  const payloadBlock = retractionEmit.slice(0, retractionEmit.indexOf('},'));
  assert.ok(
    !/\bbidderId\s*:/.test(payloadBlock),
    'the retraction broadcast regained a raw bidderId',
  );
});

test('the seller-side bid notification keeps the bidder id (entitled surface intact)', () => {
  // The privacy fix must not strip identity where the viewer is entitled:
  // the seller learns who bid through their private notification.
  const notify = sliceBetween(
    "eventType: 'auction_bid',",
    "route: { screen: 'AuctionDetail'",
    'seller bid notification',
  );

  assert.match(
    notify,
    /bidderId,/,
    'the seller-facing bid notification no longer carries the bidder id',
  );
});