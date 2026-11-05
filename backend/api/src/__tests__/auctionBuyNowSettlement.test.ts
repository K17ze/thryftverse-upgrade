import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * P0 regression pin: an auction Buy Now is a sale whose winner still owes
 * money. The handler is inline in index.ts (it needs a live Postgres pool to
 * execute), so — like the SELLER_AWAY / SELLER_RESTRICTED pins — this test
 * reads the source and asserts the two properties whose absence made the
 * purchase unpayable:
 *
 *  1. the auction row enters 'awaiting_payment'; POST /auctions/:id/payment
 *     hard-409s every other status, so a bare 'ended' left the winner with no
 *     route to pay the order Buy Now had just created.
 *  2. the order is backed by an active 'auction'-source
 *     listing_checkout_reservations row; without it settlePaymentIntent()
 *     refuses the created→paid transition and takes the orphaned-capture
 *     branch (migration 071's trigger raises
 *     LISTING_CHECKOUT_RESERVATION_MISSING on that same transition).
 *
 * It also pins reserve confidentiality: eBay never discloses the seller's
 * reserved amount, and this app's own create flow labels it "Confidential".
 * Only the seller may read the amount; buyers keep `reserveStatus`.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const indexSource = fs.readFileSync(path.join(here, '..', 'index.ts'), 'utf8');

function sliceHandler(startMarker: string, endMarker: string): string {
  const start = indexSource.indexOf(startMarker);
  assert.ok(start >= 0, `handler not found: ${startMarker}`);
  const end = indexSource.indexOf(endMarker, start);
  return indexSource.slice(start, end > start ? end : indexSource.length);
}

const buyNowHandler = sliceHandler(
  "app.post('/auctions/:auctionId/buy-now'",
  "\napp.get('/auctions/:auctionId'",
);

test('Buy Now moves the auction to awaiting_payment, not a terminal ended', () => {
  assert.match(
    buyNowHandler,
    /UPDATE auctions[\s\S]*?SET[\s\S]*?status = 'awaiting_payment'/,
    'the winner-pay route only accepts awaiting_payment/payment_expired',
  );
  assert.doesNotMatch(
    buyNowHandler,
    /status = 'ended'/,
    "a bare 'ended' is refused by POST /auctions/:id/payment",
  );
});

test('Buy Now provisions the active auction reservation the settle path requires', () => {
  const orderInsert = buyNowHandler.indexOf('INSERT INTO orders');
  const reservationInsert = buyNowHandler.indexOf('INSERT INTO listing_checkout_reservations');
  assert.ok(orderInsert >= 0, 'buy-now handler no longer creates its order');
  assert.ok(
    reservationInsert > orderInsert,
    'the reservation must bind the order id Buy Now just created',
  );

  const amlMonitor = buyNowHandler.indexOf('if (amlAssessment.shouldCreateAlert)', reservationInsert);
  assert.ok(amlMonitor > reservationInsert, 'unexpected buy-now handler layout');
  const statement = buyNowHandler.slice(reservationInsert, amlMonitor);
  assert.match(statement, /source, status, expires_at/);
  assert.match(statement, /'auction', 'active'/);
  assert.match(
    statement,
    /ON CONFLICT \(order_id\) DO UPDATE/,
    'a retried write must re-arm the same reservation, not duplicate it',
  );
  // A stored success must never exist for a purchase whose reservation failed:
  // the idempotent replay would then hand the client an unpayable order.
  assert.ok(
    reservationInsert < buyNowHandler.indexOf('storeIdempotencyResponse('),
    'reservation must be written before the idempotent success response is stored',
  );
});

test('Buy Now keeps the auction row lock and idempotency claim it always used', () => {
  assert.match(buyNowHandler, /FROM auctions\s+WHERE id = \$1\s+FOR UPDATE/);
  assert.match(buyNowHandler, /claimIdempotency\(client,/);
  assert.match(buyNowHandler, /const scopedKey = `buy_now:\$\{idempotencyKey\}`/);
});

test('reservePriceGbp is never emitted unconditionally', () => {
  assert.doesNotMatch(
    indexSource,
    /reservePriceGbp: row\.reserve_price_gbp/,
    'the raw auction floor must never flow straight into a response DTO',
  );
  const sellerGatedSites = indexSource.match(
    /reservePriceGbp: viewerUserId(?: !== null)? && row\.seller_id === viewerUserId/g,
  ) ?? [];
  assert.ok(
    sellerGatedSites.length >= 4,
    `expected every auction DTO site to gate the reserve amount on the seller, found ${sellerGatedSites.length}`,
  );
  // The public signal clients read must survive the confidentiality change.
  assert.ok(
    (indexSource.match(/reserveStatus,/g) ?? []).length >= 2,
    'reserveStatus must remain in the list and detail payloads',
  );
  assert.match(indexSource, /resolveAuctionReserveStatus\(\{[\s\S]*?storedReservePriceGbp/);
});
