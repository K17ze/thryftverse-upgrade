import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';

/**
 * The listing-offers by-key lookup answered 404 'safe_to_retry' whenever no
 * committed row was visible — the same defect class the bid, Buy Now,
 * co-own-order and seller-launch lookups carried ("absence is never proof";
 * repaired for the auction family in 90de5316b, for the launch lookup and
 * this route in the follow-up wave).
 *
 * Every offer-creation mutation writes its idempotency key ON the offer row
 * itself, inside a transaction AHEAD of a FOR UPDATE lock a concurrent
 * writer can hold past the client's request timeout:
 *
 *   - POST /listings/:listingId/offers (buyer offer, seller private offer)
 *     — locks the listing (FOR UPDATE), validates, inserts the keyed row
 *     and commits; a concurrent offer, checkout or auction launch on the
 *     same listing can hold that lock through the client's timeout, and the
 *     keyed row is invisible until commit.
 *   - POST /offers/:offerId/counter — locks the parent offer (FOR UPDATE)
 *     with the same claim-on-the-row structure.
 *
 * A 404 mid-stall therefore told each client "nothing was committed" while
 * the write could still land. A literal duplicate is separately guarded
 * (one-pending-per-buyer/listing; the parent must still be pending; the
 * (offered_by_user_id, idempotency_key) unique index with its 23505 replay
 * recovery), so the harm this pins is the untruthful answer itself: clients
 * were told an outcome the backend cannot know, and a client that kept its
 * key had just been told it had no reason to.
 *
 * These assertions pin the repaired contract — the payout lookup grammar
 * (payoutRecoveryLookup.test.ts): an invisible row is 'processing'; the
 * route never answers a safe-retry claim from a plain SELECT. The
 * behavioral lock fails against the old source (404 + safe_to_retry).
 */

const listingOffersSource = readFileSync(
  fileURLToPath(new URL('../routes/listingOffers.ts', import.meta.url)),
  'utf8',
);

function sectionBetween(source: string, startSignature: string, endSignature: string, label: string): string {
  const start = source.indexOf(startSignature);
  assert.ok(start >= 0, `the ${label} route must exist`);
  const end = source.indexOf(endSignature, start);
  assert.ok(end > start, `the ${label} route must be followed by the ${endSignature} route`);
  return source.slice(start, end);
}

const OFFER_LOOKUP_SIGNATURE = "app.get('/users/me/offers/lookup-by-key/:idempotencyKey'";
const OFFER_ACCEPT_SIGNATURE = "app.post('/offers/:offerId/accept'";

test('the offers lookup reports an invisible offer as processing, never a safe retry', () => {
  const section = sectionBetween(listingOffersSource, OFFER_LOOKUP_SIGNATURE, OFFER_ACCEPT_SIGNATURE, 'offers by-key lookup');
  assert.match(
    section,
    /status: 'processing' as const/,
    'a missing offer row must keep the caller polling with its key',
  );
  assert.ok(
    !/reply\.code\(404\)/.test(section),
    'a 404 mid-stall tells the client nothing was committed while the offer transaction may still commit',
  );
  assert.ok(
    !/'safe_to_retry'/.test(section),
    'absence of the offer row is never proof that no offer was created',
  );
});

// ── Behavioral lock — the handler's actual answer ───────────────────
//
// The route module is imported INSIDE the test, not at module level: a
// top-level await suspends the file while tests registered after it are
// still unknown, and `--test-force-exit` (the repo's run command) then
// kills the process before the behavioral lock runs — the quirk measured
// at HEAD in auctionBidCoOwnRecoveryLookup.test.ts. Registering the test
// synchronously keeps the standard command honest.

process.env.DATABASE_URL ??= 'postgres://test:test@127.0.0.1:5432/test';

type RouteHandler = (request: any, reply: any) => Promise<any>;

function reply() {
  return {
    statusCode: 200,
    code(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

function emptyDb() {
  return {
    async query() {
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Pool;
}

test('an invisible offer answers 200 processing, not 404 safe_to_retry', async () => {
  const { registerListingOfferRoutes } = await import('../routes/listingOffers.js');
  const handlers = new Map<string, RouteHandler>();
  const app = {
    get(path: string, handler: RouteHandler) { handlers.set(`GET ${path}`, handler); },
    post(path: string, _opts: unknown, handler?: RouteHandler) {
      handlers.set(`POST ${path}`, (handler ?? _opts) as RouteHandler);
    },
    patch() {}, put() {}, delete() {},
    log: { error() {}, warn() {} },
  } as unknown as FastifyInstance;
  registerListingOfferRoutes({
    app,
    db: emptyDb(),
    resolveAuthenticatedUserId: () => 'buyer_1',
    calculatePlatformChargeGbp: () => 0,
    authorizeInternalServiceRequest: () => false,
    enqueueOutboxDrain: async () => {},
  });

  const lookup = handlers.get('GET /users/me/offers/lookup-by-key/:idempotencyKey');
  assert.ok(lookup, 'the offers by-key lookup route is not registered');

  const response = reply();
  const result = await lookup(
    { authUser: { userId: 'buyer_1' }, params: { idempotencyKey: 'offer-key-1234' } },
    response,
  );

  assert.equal(response.statusCode, 200, 'a mid-stall lookup must not answer 404');
  assert.deepEqual(result, { ok: true, status: 'processing' });
});