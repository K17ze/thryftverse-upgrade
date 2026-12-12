'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./auctionBidLedger.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const PROXY = 'backend/api/src/lib/auctionProxyBidding.ts';
const ROUTES = 'backend/api/src/index.ts';

const CATALOGUE = JSON.parse(read('frontend/src/i18n/locales/en.json')).commerce.auction;
function catalogueCopy(keyPath) {
  return keyPath.split('.').reduce((node, segment) => (node && node[segment]), CATALOGUE);
}

/** The reasons the bidder's own route accepts, straight from the authority that validates them. */
function backendBidderReasons() {
  const source = read(PROXY);
  const found = source.match(/export const BID_RETRACTION_REASONS = \[([\s\S]*?)\] as const/);
  assert.ok(found, 'BID_RETRACTION_REASONS was not found in ' + PROXY + ' — the authority moved; update this gate');
  return [...found[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

function backendSellerCancelReason() {
  const source = read(PROXY);
  const found = source.match(/export const SELLER_BID_CANCEL_REASON = '([^']+)'/);
  assert.ok(found, 'SELLER_BID_CANCEL_REASON was not found in ' + PROXY);
  return found[1];
}

/** The reason values both clients type the wire through. */
function contractBidderReasons() {
  const source = read('packages/contracts/auctions.d.ts');
  const found = source.match(/export type AuctionBidRetractionReasonContract =([\s\S]*?);/);
  assert.ok(found, 'AuctionBidRetractionReasonContract was not found in packages/contracts/auctions.d.ts');
  return [...found[1].matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

/** The ledger route's declared ceiling on one read. */
function backendLedgerRowBound() {
  const source = read(ROUTES);
  const at = source.indexOf("app.get('/auctions/:auctionId/bids'");
  assert.ok(at >= 0, 'the bid-ledger route was not found in ' + ROUTES);
  const found = source.slice(at, at + 1600).match(/limit:[\s\S]{0,120}?\.max\((\d+)\)/);
  assert.ok(found, 'the bid-ledger route no longer declares a limit ceiling; this gate is stale');
  return Number(found[1]);
}

/** The window the auction detail itself carries, which is not the ledger. */
function backendDetailBidWindow() {
  const source = read(ROUTES);
  const at = source.indexOf('const bidsResult = await db.query<');
  assert.ok(at >= 0, 'the detail serve bid window was not found in ' + ROUTES);
  const found = source.slice(at, at + 1400).match(/LIMIT (\d+)/);
  assert.ok(found, 'the detail serve no longer bounds its bid window with a literal LIMIT');
  return Number(found[1]);
}

test('a withdrawn bid says who withdrew it, and the reasons come from the routes that write them', () => {
  const bidderReasons = backendBidderReasons();
  assert.ok(bidderReasons.length >= 3, 'the authority lists no bidder reasons; this gate is stale');

  // The published contract is the type both clients read the value through. If it drifts from the
  // list the route validates against, one of them is accepting a value the other cannot name.
  assert.deepEqual(
    contractBidderReasons().slice().sort(),
    bidderReasons.slice().sort(),
    'the retraction-reason contract no longer matches the reasons the backend validates',
  );

  for (const reason of bidderReasons) {
    const record = m.resolveBidRetractionRecord(reason);
    assert.equal(record.actor, m.BID_RETRACTION_ACTORS.bidder, `${reason} is stored by the bidder's own route`);
    assert.equal(record.labelKey, 'bidHistory.retracted');
    assert.equal(typeof record.reasonKey, 'string', `${reason} must name the reason the bidder chose`);
  }

  // The seller's cancellation is not the bidder's reason. It is the only record whose actor is the
  // whole explanation, so it carries no reason of its own.
  const sellerReason = backendSellerCancelReason();
  assert.equal(sellerReason, m.SELLER_BID_CANCEL_REASON, 'the value the seller route stores changed shape');
  assert.ok(!bidderReasons.includes(sellerReason), 'the seller cancel is not a reason a bidder may submit');

  const seller = m.resolveBidRetractionRecord(sellerReason);
  assert.equal(seller.actor, m.BID_RETRACTION_ACTORS.seller);
  assert.equal(seller.reasonKey, null, 'the seller cancel carries no separate reason to state');
  assert.notEqual(seller.labelKey, 'bidHistory.retracted', 'a bid the seller removed must not read as the bidder retracting');
});

test('a reason the app has no reading for is a withdrawal, not a retraction the bidder chose', () => {
  // The column is typed `string | null` on the wire contract precisely because it is written by two
  // routes with two actors. A value outside both — a reason the backend grows later, a value from a
  // deployment the client predates — must not be dressed in the invented phrase the surface used to
  // fall back to, and must not borrow the bidder's actor by default.
  for (const reason of ['something_new', 'RETRACTED_BY_STAFF', null, undefined, '', 0, {}]) {
    const record = m.resolveBidRetractionRecord(reason);
    assert.equal(record.actor, m.BID_RETRACTION_ACTORS.unknown, `${JSON.stringify(reason)} claims no actor`);
    assert.equal(record.reasonKey, null, 'no reason may be stated for a value the app cannot read');
    assert.equal(record.labelKey, 'bidHistory.withdrawn');
  }
});

test('the ledger read the surface uses is the one the server bounds, not the detail window', () => {
  const bound = backendLedgerRowBound();
  assert.equal(
    m.AUCTION_BID_LEDGER_ROW_BOUND,
    bound,
    'the client calls ' + m.AUCTION_BID_LEDGER_ROW_BOUND + ' rows the full history while the route now caps a read at ' + bound,
  );

  // The detail serve's window is a preview of the ledger, not the ledger. If it ever grew to the
  // ledger's bound this gate would be telling the truth about a different design, so the difference is
  // asserted rather than assumed.
  const window = backendDetailBidWindow();
  assert.ok(window < bound, `the detail window (${window}) is no longer narrower than the ledger read (${bound})`);

  // Both clients' completeness claim is a claim about the limit they asked for, so the limit they ask for
  // has to be the bound this module names. A client that quietly asked for less would keep saying
  // "complete" about a read that stopped early.
  const nativeRead = read('frontend/src/hooks/auctiondetail/useAuctionBidLedger.ts');
  assert.ok(
    /listAuctionBids\([^)]*\{[^}]*limit:\s*AUCTION_BID_LEDGER_ROW_BOUND/.test(nativeRead),
    'the native ledger no longer asks the route for its bound, so it cannot measure its own read',
  );
  const webRead = read('web/src/lib/hooks/auction-queries.ts');
  assert.ok(
    /fetchAuctionBids\([^)]*\{[^}]*limit:\s*AUCTION_BID_LEDGER_ROW_BOUND/.test(webRead),
    'the web ledger no longer asks the route for its bound, so it cannot measure its own read',
  );
});

test('a ledger measures itself against its own read, never against the standing bid count', () => {
  const bound = m.AUCTION_BID_LEDGER_ROW_BOUND;

  // A read shorter than the limit it asked for is the whole history: the route applies
  // `WHERE auction_id = $1 ORDER BY … LIMIT n` over every row the lot has, so a short response is the
  // server having run out of rows, not the client having stopped early.
  const whole = m.resolveBidLedgerCoverage({ requested: bound, returned: 12 });
  assert.equal(whole.state, m.BID_LEDGER_COVERAGE_STATES.complete);
  assert.equal(whole.shown, 12);

  // Exactly as many rows as were asked for: there may be more, and only this state may say
  // "the most recent N".
  const capped = m.resolveBidLedgerCoverage({ requested: bound, returned: bound });
  assert.equal(capped.state, m.BID_LEDGER_COVERAGE_STATES.bounded);
  assert.equal(capped.shown, bound);

  // This is the gate the previous version of this module could not pass. A lot with 250 bid rows of
  // which 30 are standing returns 200 rows for a standing count of 30, and comparing rows to a count on
  // the other axis reported that truncated read as the complete ledger.
  const truncatedAgainstStandingCount = m.resolveBidLedgerCoverage({ requested: bound, returned: bound });
  assert.equal(truncatedAgainstStandingCount.state, m.BID_LEDGER_COVERAGE_STATES.bounded);
  assert.notEqual(truncatedAgainstStandingCount.state, m.BID_LEDGER_COVERAGE_STATES.complete);

  // A surface painting a seed while its read is in flight holds rows and knows nothing. It is not
  // bounded by a limit it has not asked for yet, and it must not borrow the wording of one.
  assert.equal(m.resolveBidLedgerCoverage({ returned: 20 }).state, m.BID_LEDGER_COVERAGE_STATES.unknown);
  assert.equal(m.resolveBidLedgerCoverage({ requested: bound }).state, m.BID_LEDGER_COVERAGE_STATES.unknown);
  assert.equal(m.resolveBidLedgerCoverage().state, m.BID_LEDGER_COVERAGE_STATES.unknown);

  // A request for fewer rows than the server allows bounds at that request, not at the server's bound:
  // "the most recent 50" is true and "the most recent 200" would not be.
  assert.equal(m.resolveBidLedgerCoverage({ requested: 50, returned: 50 }).shown, 50);

  // Rows are never negative: a caller with nothing loaded states zero, not a number that would make a
  // negative list sound like a full one.
  assert.equal(m.resolveBidLedgerCoverage({ requested: bound, returned: -3 }).shown, 0);
  assert.equal(m.resolveBidLedgerCoverage({ requested: bound, returned: -3 }).state, m.BID_LEDGER_COVERAGE_STATES.complete);
});

test('a page that says whether it continues is the answer, and the row count is only a fallback', () => {
  const bound = m.AUCTION_BID_LEDGER_ROW_BOUND;

  // The route reads one row past its page precisely to be able to answer this. Where it answered, that
  // answer outranks any arithmetic on the page length — including arithmetic that would have called the
  // same page complete.
  const shortButContinuing = m.resolveBidLedgerCoverage({ requested: bound, returned: 12, hasMore: true });
  assert.equal(shortButContinuing.state, m.BID_LEDGER_COVERAGE_STATES.bounded);
  assert.equal(shortButContinuing.shown, 12, 'the claim states how far this reading reaches, not the limit it asked for');

  // And the other direction: a page that fills the limit and says nothing follows IS the whole ledger.
  // Inferring "bounded" from the row count alone would keep offering a continuation to a reader who had
  // already read every row.
  const fullAndEnded = m.resolveBidLedgerCoverage({ requested: bound, returned: bound, hasMore: false });
  assert.equal(fullAndEnded.state, m.BID_LEDGER_COVERAGE_STATES.complete);

  // A walked reading has no meaningful `requested`: the limit named its first page, not the total the
  // reader now holds. The stated answer is what bounds it.
  const walked = m.resolveBidLedgerCoverage({ returned: bound + 60, hasMore: true });
  assert.equal(walked.state, m.BID_LEDGER_COVERAGE_STATES.bounded);
  assert.equal(walked.shown, bound + 60);
  assert.equal(m.resolveBidLedgerCoverage({ returned: bound + 60, hasMore: false }).state, m.BID_LEDGER_COVERAGE_STATES.complete);

  // Not an answer: a page that only holds rows. A first frame painted from a preview is not bounded by a
  // limit it never asked for, and the row-count fallback is left exactly where it was sound — about a
  // single page that was actually asked for.
  assert.equal(m.resolveBidLedgerCoverage({ returned: 20 }).state, m.BID_LEDGER_COVERAGE_STATES.unknown);
  assert.equal(m.resolveBidLedgerCoverage({ requested: bound, returned: bound }).state, m.BID_LEDGER_COVERAGE_STATES.bounded);
});

test('the standing bid is the one the auction’s own price names, not the newest row on screen', () => {
  const live = (id, amountGbp) => ({ id, amountGbp, retractedAt: null });
  const struck = (id, amountGbp) => ({ id, amountGbp, retractedAt: '2026-11-02T10:00:00.000Z' });

  // The engine's ordering is the retract route's: un-withdrawn rows, highest amount, then id.
  const named = m.resolveStandingBid({
    rows: [struck(9, 40), live(7, 25), live(6, 30)],
    liveCount: 2,
    standingPriceGbp: 30,
  });
  assert.equal(named.state, m.STANDING_BID_STATES.named);
  assert.equal(named.row.id, 6);

  // The recency order of a window is not the standing order. A stale window puts the newest row first;
  // naming it would tell the reader the wrong person holds the lot.
  const staleWindow = m.resolveStandingBid({
    rows: [live(11, 25), live(10, 30)],
    liveCount: 2,
    standingPriceGbp: 30,
  });
  assert.equal(staleWindow.row.id, 10, 'the row carrying the stated price wins over the row listed first');

  // A row that no longer holds the price — a bid retracted since this read — is not a leader, and the
  // surface is told it cannot name one rather than being handed the highest row it happens to hold.
  const movedOn = m.resolveStandingBid({
    rows: [live(12, 25), struck(13, 40)],
    liveCount: 1,
    standingPriceGbp: 35,
  });
  assert.equal(movedOn.state, m.STANDING_BID_STATES.unbackable);
  assert.equal(movedOn.row, null);

  // The lot states standing bids that this read does not contain at all: the window was truncated, or
  // every row it holds was withdrawn after the count was taken.
  assert.equal(
    m.resolveStandingBid({ rows: [struck(1, 20), struck(2, 25)], liveCount: 3, standingPriceGbp: 15 }).state,
    m.STANDING_BID_STATES.unbackable,
  );
  assert.equal(m.resolveStandingBid({ rows: [], liveCount: 4, standingPriceGbp: 60 }).state, m.STANDING_BID_STATES.unbackable);

  // A full retraction: the history still holds rows and the lot states no standing bid. This is not the
  // same answer as "I cannot tell", and the two must not share a branch.
  const none = m.resolveStandingBid({ rows: [struck(1, 20), struck(2, 25)], liveCount: 0, standingPriceGbp: 0 });
  assert.equal(none.state, m.STANDING_BID_STATES.noneStanding);
  assert.equal(none.row, null);

  // A count that is negative or not a number is the lot stating nothing, so it cannot be read as a
  // zero. Only a stated zero may answer "no standing bid".
  for (const liveCount of [null, undefined, -2, 'three']) {
    assert.equal(
      m.resolveStandingBid({ rows: [struck(1, 20)], liveCount, standingPriceGbp: 20 }).state,
      m.STANDING_BID_STATES.unbackable,
      `${JSON.stringify(liveCount)} is not the lot stating a count`,
    );
  }

  // The price is money: two NUMERIC columns that state the same bid compare to the cent, and a price
  // that is not a number at all backs no row. A numeric string is read as the number the route's own
  // `Number(row.current_bid_gbp)` produced, because that is what arrived.
  assert.equal(
    m.resolveStandingBid({ rows: [live(3, 19.999999)], liveCount: 1, standingPriceGbp: 20 }).state,
    m.STANDING_BID_STATES.named,
  );
  for (const standingPriceGbp of [null, undefined, NaN, 'twenty']) {
    assert.equal(
      m.resolveStandingBid({ rows: [live(3, 20)], liveCount: 1, standingPriceGbp }).state,
      m.STANDING_BID_STATES.unbackable,
      `${JSON.stringify(standingPriceGbp)} is not a price a row can be matched to`,
    );
  }

  // Same amount, different rows: the engine breaks the tie by id, so the answer is stable whatever
  // order the read arrived in.
  for (const rows of [[live(4, 30), live(5, 30)], [live(5, 30), live(4, 30)]]) {
    assert.equal(m.resolveStandingBid({ rows, liveCount: 2, standingPriceGbp: 30 }).row.id, 5);
  }
});

test('a row says whose it is, and the declared answer outranks the inferred one', () => {
  // Both clients read the same two projections: the detail declares `isViewer`, the standalone ledger
  // route does not. Neither may be ignored — the declared answer is authoritative where it exists, and
  // the identity comparison is what keeps the reader's own rows marked on the read that omits the flag.
  assert.equal(m.isBidRowOwnedBy({ isViewer: true, bidderId: 'other' }, 'viewer'), true, 'a declared row stays the reader’s even when the ids disagree');
  assert.equal(m.isBidRowOwnedBy({ isViewer: false, bidderId: 'viewer' }, 'viewer'), true, 'the ledger read does not project the flag; the identity comparison is the only answer it has');
  assert.equal(m.isBidRowOwnedBy({ bidderId: 'other' }, 'viewer'), false);
  assert.equal(m.isBidRowOwnedBy({ isViewer: undefined, bidderId: 'viewer' }, 'viewer'), true);

  // A guest reading the ledger has no rows of their own. Without this the empty string would match a
  // row with an empty bidder id, and a surface would mark someone else's bid "You".
  for (const viewerId of [null, undefined, '']) {
    assert.equal(m.isBidRowOwnedBy({ bidderId: viewerId }, viewerId), false, `${JSON.stringify(viewerId)} is not an identity`);
    assert.equal(m.isBidRowOwnedBy({ isViewer: true, bidderId: 'other' }, viewerId), true, 'the projection still says whose row it is');
  }

  assert.equal(m.isBidRowOwnedBy(undefined, 'viewer'), false);
  assert.equal(m.isBidRowOwnedBy(null, 'viewer'), false);
});

test('every word these records name is copy the shipped catalogue actually has', () => {
  const entryFor = (keyPath) => {
    const direct = catalogueCopy(keyPath);
    if (typeof direct === 'string') return { forms: [direct], takesCount: false };
    const one = catalogueCopy(`${keyPath}_one`);
    const other = catalogueCopy(`${keyPath}_other`);
    if (typeof one === 'string' && typeof other === 'string') return { forms: [one, other], takesCount: true };
    return null;
  };

  const seen = new Set();
  for (const value of [
    ...Object.keys({
      wrong_amount: 1,
      description_changed: 1,
      seller_unreachable: 1,
      [m.SELLER_BID_CANCEL_REASON]: 1,
      unrecognised: 1,
    }),
  ]) {
    const record = m.resolveBidRetractionRecord(value);
    for (const key of [record.labelKey, record.reasonKey]) {
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const copy = catalogueCopy(key);
      assert.equal(typeof copy, 'string', `${key} is named by the module but the catalogue has no body for it`);
      assert.ok(copy.trim().length > 0, `${key} resolves to empty copy`);
    }
  }

  // The bounded claim counts rows, so it needs the plural forms rather than one sentence, and it must
  // take the number it is describing.
  const coverageKey = 'bidHistory.coverage.bounded';
  const entry = entryFor(coverageKey);
  assert.ok(entry, `${coverageKey} has no copy`);
  assert.ok(entry.takesCount, `${coverageKey} states how many rows are on screen, so it needs plural forms`);
  for (const form of entry.forms) {
    assert.ok(form.includes('{{count}}'), `${coverageKey} must carry the count, found ${JSON.stringify(form)}`);
  }
});

test('the ledger reports a withdrawal in its own words, not the retract sheet quoted back', () => {
  // `retract.reason.*` is the wording of a choice a bidder is making now; a history row reports an
  // event that already happened. The two blocks describe the same three facts, and the defect this
  // guards against is a future consolidation merging them — one sentence serving both would either
  // speak as the bidder inside a record or strip the record of the reason it exists to carry.
  const retractChoices = Object.values(CATALOGUE.retract.reason);
  assert.ok(retractChoices.length >= 3, 'the retract sheet lost the wording of its own choices');

  const ledgerReasons = [];
  for (const value of ['wrong_amount', 'description_changed', 'seller_unreachable']) {
    const key = m.resolveBidRetractionRecord(value).reasonKey;
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${key} is named by the module but the catalogue has no body for it`);
    ledgerReasons.push(copy);
  }

  for (const copy of ledgerReasons) {
    assert.ok(
      !retractChoices.includes(copy),
      `${JSON.stringify(copy)} is shared between the choice being made and the record of it`,
    );
  }

  // The record label is a statement about what happened to the bid, and it is not the same string as
  // any reason: a row that only says "wrong amount" does not say the bid was withdrawn.
  const labels = [
    'bidHistory.retracted',
    'bidHistory.removedBySeller',
    'bidHistory.withdrawn',
  ].map((key) => {
    const copy = catalogueCopy(key);
    assert.equal(typeof copy, 'string', `${key} has no copy`);
    assert.ok(!ledgerReasons.includes(copy), `${key} would name the record only as a reason`);
    return copy;
  });
  assert.equal(new Set(labels).size, labels.length, 'the three records a withdrawal can be are three different statements');
});
