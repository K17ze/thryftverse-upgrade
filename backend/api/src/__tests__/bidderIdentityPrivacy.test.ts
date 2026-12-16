// Bidder identity is masked on every public read path — and the mask is only
// a mask if the raw id never rides along beside it.
//
// The auction surfaces mask handles at the source (lib/bidderHandle.ts — the
// one canonical mask module: "a leaked id is what this exists to prevent") and the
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

// ── The auction notification family's actor identity (one rule, three emitters) ──
//
// The family has two reader classes and one rule: identity rides only with
// the ENTITLED reader.
//
//   auction_bid    → the SELLER, the auction owner — entitled (locked above:
//                    the private payload keeps the bidder id).
//   auction_outbid → the displaced bidder — a THIRD PARTY to the new leader.
//   live_outbid    → the displaced party — the same third-party class.
//
// Third parties get no actor: the masked bid ledger, the scrubbed public
// bid broadcast and the "Someone outbid you" copy all promise the same
// anonymity, and a raw actor id on their private row resolves back to a
// full identity through the public GET /users/:userId/profile — the exact
// channel lib/bidderHandle.ts exists to prevent. live_outbid used to carry
// `actorUserId: proxyPlan.leadingBidderId`, which disagreed with its own
// sibling emitter and named the outbidder in the row's a11y label while the
// body said "Someone". These locks fail if either outbid emitter grows an
// actor id or a bidder id again.
//
// No-database discipline as above — the emitted call shapes are the contract;
// the runtime emission is locked in liveLotTiming.test.ts's live_outbid suite.

const streamingSource = fs.readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..', 'routes', 'streaming.ts',
  ),
  'utf8',
);

test('the outbid notifications carry no actor identity to third parties', () => {
  // auctions engine — the displaced bidder's row. The slice covers the
  // queued call's payload and options; the entitlement comment above the
  // call names the withheld fields without emitting them.
  const outbidNotify = sliceBetween(
    "eventType: 'auction_outbid',",
    "route: { screen: 'AuctionDetail', params: { auctionId, openBidSheet: true } },",
    'auction_outbid notification',
  );

  assert.ok(
    !/\bactorUserId\s*[,:]/.test(outbidNotify),
    'the auction_outbid notification grew an actorUserId for a third-party recipient',
  );
  assert.ok(
    !/\bbidderId\s*[,:]/.test(outbidNotify),
    'the auction_outbid notification grew a bidderId for a third-party recipient',
  );

  // live-lot engine — the displaced party's row.
  const liveOutbidNotify = sliceIn(
    streamingSource,
    'eventType: "live_outbid",',
    'metadata: { source: "live_outbid_route" },',
    'live_outbid notification',
  );

  assert.ok(
    !/\bactorUserId\s*[,:]/.test(liveOutbidNotify),
    'the live_outbid notification grew an actorUserId for a third-party recipient — the family must not disagree with auction_outbid',
  );
  assert.ok(
    !/\bbidderId\s*[,:]/.test(liveOutbidNotify),
    'the live_outbid notification grew a bidderId for a third-party recipient',
  );
});

// ── Winner / second-chance identity class (857faa40 covered the ledger) ──
//
// The masked ledger only holds if the winner/second-chance identity never
// rides along beside it: every projection read now emits the hasWinner
// FACT publicly and the raw id only to entitled viewers (the winner and
// the seller), and every public realtime payload carries no identity id
// at all. Same no-database discipline as above — the serializer
// expressions and payload shapes are the contract.

const routesSource = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'routes', 'auctions.ts'),
  'utf8',
);
const sweepSource = fs.readFileSync(
  path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '..', 'workers', 'handlers', 'auctionSweepHandler.ts',
  ),
  'utf8',
);

function sliceIn(
  source: string,
  startMarker: string,
  endMarker: string,
  label: string,
): string {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `marker not found for ${label}: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `end marker not found for ${label}: ${endMarker}`);
  return source.slice(start, end);
}

test('GET /auctions/:auctionId masks the winner and second-chance ids to third parties', () => {
  const handler = sliceBetween(
    "app.get('/auctions/:auctionId', async (request, reply) => {",
    "\napp.get('/auctions/watchlist'",
    'auction detail route',
  );

  // The public fact is emitted for every viewer...
  assert.match(
    handler,
    /hasWinner: row\.winner_bidder_id !== null/,
    'the detail read no longer emits the public hasWinner fact',
  );
  // ...and the raw winner id is gated on entitlement (winner or seller).
  assert.match(
    handler,
    /winnerBidderId:\s+viewerIsWinner \|\| viewerIsSellerForIdentity\s+\? row\.winner_bidder_id : null/,
    'the detail read serves the raw winner id to viewers who are not the winner or the seller',
  );
  // Second-chance recipient id — recipient/seller only — plus the flag
  // that lets clients branch on recipient-ness without the id.
  assert.match(
    handler,
    /secondChanceOfferedTo:\s+viewerIsSecondChanceRecipient \|\| viewerIsSellerForIdentity\s+\? row\.second_chance_offered_to\s+: null/,
    'the detail read serves the second-chance recipient id to viewers who are not the recipient or the seller',
  );
  assert.match(
    handler,
    /viewerIsSecondChanceRecipient,/,
    'the detail read no longer emits the viewerIsSecondChanceRecipient flag',
  );
  // The entitled internals must not have been masked by accident: the
  // lifecycle resolver and the viewerState check still read the raw column.
  assert.match(
    handler,
    /winnerBidderId: row\.winner_bidder_id,/,
    'the canonical lifecycle resolver no longer reads the raw winner column',
  );
  assert.match(
    handler,
    /row\.winner_bidder_id === viewerUserId/,
    'the viewerState winner branch no longer compares the raw winner column',
  );
});

test('the home, list, watchlist and my-bids rows mask the winner id to third parties', () => {
  const entitledWinnerMask =
    /winnerBidderId:\s+row\.auction_winner_id !== null\s+&&\s+viewerUserId !== null\s+&&\s+\(row\.auction_winner_id === viewerUserId \|\| row\.seller_id === viewerUserId\)\s+\? row\.auction_winner_id\s+: null/;

  const home = sliceBetween(
    "app.get('/auctions/home'",
    "\napp.get('/auctions/facets'",
    'auctions home route',
  );
  assert.match(home, /hasWinner: row\.auction_winner_id !== null/, 'the home rails no longer emit hasWinner');
  assert.match(home, entitledWinnerMask, 'a home rail serves the raw winner id to third parties');

  const list = sliceBetween(
    "app.get('/auctions', async (request, reply) => {",
    "\napp.post('/auctions', async (request, reply) => {",
    'auctions list route',
  );
  assert.match(list, /hasWinner: row\.auction_winner_id !== null/, 'the list rows no longer emit hasWinner');
  assert.match(list, entitledWinnerMask, 'the list serves the raw winner id to third parties');

  const watchlist = sliceBetween(
    "app.get('/auctions/watchlist'",
    "\napp.post('/auctions/:auctionId/watch'",
    'auctions watchlist route',
  );
  assert.match(watchlist, /hasWinner: row\.winner_bidder_id !== null/, 'the watchlist rows no longer emit hasWinner');
  assert.match(
    watchlist,
    /winnerBidderId:\s+row\.winner_bidder_id !== null\s+&&\s+viewerUserId !== null\s+&&\s+\(row\.winner_bidder_id === viewerUserId \|\| row\.seller_id === viewerUserId\)\s+\? row\.winner_bidder_id\s+: null/,
    'the watchlist serves the raw winner id to a watcher who did not win',
  );

  const myBids = sliceBetween(
    "app.get('/users/me/auction-bids'",
    "\napp.get('/users/:userId/co-own/holdings'",
    'my auction bids route',
  );
  assert.match(myBids, /hasWinner: row\.winner_bidder_id !== null/, 'the my-bids rows no longer emit hasWinner');
  assert.match(
    myBids,
    /winnerBidderId:\s+row\.winner_bidder_id === bidderId \? row\.winner_bidder_id : null/,
    'a lost my-bids row serves the raw winner id to a bidder who did not win',
  );
});

test('the buy-now lookup echo serves the raw winner id only to the winning buyer', () => {
  const route = sliceIn(
    routesSource,
    "app.get('/users/me/auction-purchases/lookup-by-key/:idempotencyKey'",
    "\napp.post('/auctions/:auctionId/cancel'",
    'buy-now lookup route',
  );
  assert.match(
    route,
    /winnerBidderId: row\.winner_bidder_id === buyerId \? row\.winner_bidder_id : null/,
    'the buy-now lookup serves the raw winner id without the entitlement check',
  );
});

test('the second-chance decline echo reports the advance, never the next recipient', () => {
  const route = sliceIn(
    routesSource,
    "app.post('/auctions/:auctionId/second-chance/decline'",
    "app.post('/auctions/:auctionId/accept-highest-bid'",
    'second-chance decline route',
  );
  assert.ok(
    !/secondChanceOfferedTo: advance\.offeredToBidderId/.test(route),
    'the decline echo names the next recipient to the user who just declined — an enumeration channel',
  );
  assert.match(
    route,
    /secondChanceOfferedTo: null,/,
    'the decline echo no longer reports a null recipient',
  );
});

test('the public settlement and payment-window broadcasts carry no identity ids', () => {
  // Property form only (`winnerBidderId:` / `buyerId:`) — the explanatory
  // comments in the payloads name the withheld field without emitting it.
  const indexEmits = [
    sliceBetween(
      "type: 'auction.settled',",
      "'Failed to publish auction settlement event after webhook'",
      'webhook settlement broadcast',
    ),
    sliceBetween(
      "type: 'auction.buy_now.completed',",
      "topic: 'auctions.market',",
      'per-auction buy-now broadcast',
    ),
  ];
  for (const emit of indexEmits) {
    assert.ok(
      !/\bwinnerBidderId\s*:/.test(emit) && !/\bbuyerId\s*[,:]/.test(emit),
      'a public auction broadcast regained a winner/buyer identity id',
    );
  }

  const routesEmits = [
    sliceIn(
      routesSource,
      "type: 'auction.settled',",
      "'Failed to publish auction settlement event'",
      'settlement-effects broadcast',
    ),
    ...routesSource
      .split("type: 'auction.awaiting_payment',")
      .slice(1)
      .map((chunk) => chunk.slice(0, chunk.indexOf('seq: true,') + 'seq: true,'.length)),
  ];
  for (const emit of routesEmits) {
    assert.ok(
      !/\bwinnerBidderId\s*:/.test(emit),
      'a public awaiting-payment/settled broadcast regained the raw winner id',
    );
  }
});

test('the sweep broadcasts stay identity-free (regression lock)', () => {
  const secondChanceOffer = sliceIn(
    sweepSource,
    "type: 'auction.second_chance_offered',",
    "seq: true,",
    'second-chance offer broadcast',
  );
  assert.ok(
    !/\bsecondChanceBidderId\s*:/.test(secondChanceOffer),
    'the public second-chance broadcast regained the recipient id',
  );

  const awaitingPayment = sliceIn(
    sweepSource,
    "type: 'auction.awaiting_payment',",
    "seq: true,",
    'sweep awaiting-payment broadcast',
  );
  assert.ok(
    !/\bwinnerBidderId\s*:/.test(awaitingPayment),
    'the public awaiting-payment broadcast regained the raw winner id',
  );

  // The entitled private deliveries keep their identities: the winner and
  // seller notifications are how those two learn who/what without the
  // public read carrying it.
  assert.match(
    sweepSource,
    /userId: next\.bidder_id,/,
    'the second-chance recipient notification no longer addresses the recipient',
  );
  assert.match(
    sweepSource,
    /userId: top!\.bidder_id,/,
    'the sweep winner notification no longer addresses the winner',
  );
});