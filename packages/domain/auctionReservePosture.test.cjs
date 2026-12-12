'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./auctionReservePosture.js');
const status = require('./auctionStatus.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const CATALOGUE = JSON.parse(read('frontend/src/i18n/locales/en.json')).commerce.auction;
function catalogueCopy(keyPath) {
  return keyPath.split('.').reduce((node, segment) => (node && node[segment]), CATALOGUE);
}

const OPEN = 'live';
const NOT_OPEN = [
  'upcoming',
  'ended',
  'awaiting_payment',
  'reserve_not_met',
  'payment_expired',
  'second_chance_offered',
  'second_chance',
  'settled',
  'cancelled',
];

test('a floor the seller never set states nothing', () => {
  // resolveAuctionReserveStatus answers 'not_set' rather than 'met' so no client gates a control on a
  // phantom floor. A row that says "reserve not met" about a lot with no reserve is a lie about a fact
  // that does not exist.
  for (const lifecycle of [OPEN, ...NOT_OPEN]) {
    assert.equal(
      m.resolveReservePosturePresentation({ reserveStatus: m.AUCTION_RESERVE_POSTURES.notSet, lifecycle }),
      null,
      `${lifecycle} with no reserve states nothing`,
    );
  }
});

test('a met floor is not news on a row whose subject is the reader’s own standing', () => {
  for (const lifecycle of [OPEN, ...NOT_OPEN]) {
    assert.equal(
      m.resolveReservePosturePresentation({ reserveStatus: m.AUCTION_RESERVE_POSTURES.met, lifecycle }),
      null,
      `${lifecycle} with a met floor states nothing`,
    );
  }
  // The sentence for a met floor does exist, in the frame where a reader is reading the lot’s terms.
  assert.equal(typeof catalogueCopy('rules.reserveMet'), 'string');
});

test('the posture is stated while the lot can still change it', () => {
  const answer = m.resolveReservePosturePresentation({
    reserveStatus: m.AUCTION_RESERVE_POSTURES.notMet,
    lifecycle: OPEN,
  });
  assert.ok(answer, 'a bidder leading a lot under its floor is entitled to know the floor is under them');
  assert.equal(typeof catalogueCopy(answer.labelKey), 'string', 'the answer must name an entry the app ships');
  assert.ok(catalogueCopy(answer.labelKey).length > 0);
});

test('one claim gets one word: the posture reuses the entry the closed lot already uses', () => {
  // "The standing price is below the seller’s floor" is a single claim. Spelling it two ways on two
  // rows of the same board invites a reader to believe they are two different facts.
  assert.equal(
    m.AUCTION_RESERVE_POSTURE_LABEL_KEYS[m.AUCTION_RESERVE_POSTURES.notMet],
    status.AUCTION_STATUS_LABEL_KEYS.reserve_not_met,
  );
  assert.deepEqual(
    Object.keys(m.AUCTION_RESERVE_POSTURE_LABEL_KEYS),
    [m.AUCTION_RESERVE_POSTURES.notMet],
    'the table lists claims a row may make, not postures the wire can carry',
  );
});

test('the ledger row states the posture only for a lot that is taking bids', () => {
  // An unopened lot has an unmet floor by definition, so on a row in a list the line would sit on every
  // scheduled row and train the reader to ignore it where it is news. A closed lot's row already names its
  // outcome. Neither is an argument about a bid panel, where the same fact is about the bid being offered.
  for (const lifecycle of NOT_OPEN) {
    assert.equal(
      m.resolveReservePosturePresentation({ reserveStatus: m.AUCTION_RESERVE_POSTURES.notMet, lifecycle }),
      null,
      `${lifecycle} is not a lot whose floor is still reachable`,
    );
  }
  // The alias the app accepts on input is normalised before the decision, so a cached payload does not
  // get treated as an open lot.
  assert.equal(status.normaliseAuctionStatus('second_chance'), 'second_chance_offered');
});

test('a posture the app cannot read states nothing', () => {
  for (const value of [null, undefined, '', 0, 'unknown', 'MET', 'NOT_MET', {}, 'under']) {
    assert.equal(
      m.resolveReservePosturePresentation({ reserveStatus: value, lifecycle: OPEN }),
      null,
      JSON.stringify(value) + ' claims no posture',
    );
  }
  for (const lifecycle of [null, undefined, '', 'unknown', 0]) {
    assert.equal(
      m.resolveReservePosturePresentation({ reserveStatus: m.AUCTION_RESERVE_POSTURES.notMet, lifecycle }),
      null,
      JSON.stringify(lifecycle) + ' is not a lifecycle that takes bids',
    );
  }
});

test('the bidder’s own row is projected with the posture the other auction rows already carry', () => {
  const source = read('backend/api/src/index.ts');
  const at = source.indexOf("app.get('/users/me/auction-bids'");
  assert.ok(at >= 0, 'the my-bids route was not found — this gate is stale');
  const slice = source.slice(at, at + 20000);
  assert.ok(
    slice.includes('a.reserve_price_gbp'),
    'the my-bids read stopped selecting the floor, so it cannot answer whether the lot would sell',
  );
  assert.ok(
    /resolveAuctionReserveStatus\(\{[\s\S]{0,220}storedReservePriceGbp/.test(slice),
    'the my-bids route re-derives the reserve posture privately instead of using the shared authority',
  );
  assert.ok(
    slice.includes('reserveStatus,') && slice.includes("reserveMet: reserveStatus !== 'not_met'"),
    'the row no longer emits the posture every buyer projection is documented to emit',
  );
  assert.ok(
    !/reservePriceGbp:/.test(slice.slice(slice.indexOf('reserveStatus,'), slice.indexOf('reserveStatus,') + 1200)),
    'the seller’s reserve amount is not a buyer field, on this row or any other',
  );

  const contract = read('packages/contracts/auctions.d.ts');
  assert.ok(
    /export interface AuctionMyBidContract \{[\s\S]{0,2400}?reserveStatus: AuctionReserveStatusContract;[\s\S]{0,200}?reserveMet: boolean;/.test(
      contract,
    ),
    'the contract does not require the posture the producing route computes',
  );
  const validator = read('packages/contracts/auctions.js');
  assert.ok(
    /function assertAuctionMyBid\([\s\S]{0,1800}?memberOf\(auction, 'reserveStatus', AUCTION_RESERVE_STATUSES/.test(validator),
    'the validator does not check the posture the row is contracted to carry',
  );
});

test('the two auction surfaces that state the posture both ask this module or the catalogue', () => {
  const screen = read('frontend/src/screens/MyBidsScreen.tsx');
  assert.ok(
    /resolveReservePosturePresentation\(\{/.test(screen),
    'the bidder’s board stopped asking the shared rule for the posture, so it is deciding it again',
  );
  assert.ok(
    screen.includes("t(auctionCopyKey(reservePosture.labelKey))"),
    'the board is no longer resolving the entry this module names',
  );
  // The word a row states must not also be spelled inside a component: the copy catalogue is the only
  // place a sentence can be reached by a translation.
  const badge = read('frontend/src/components/auction/ReserveStatusBadge.tsx');
  assert.ok(
    !/'Reserve (met|not met)'/.test(badge),
    'the reserve badge spells the posture itself instead of resolving the entry that names it',
  );
  assert.ok(
    badge.includes("'presentation.state.reserveNotMet'") && badge.includes("'presentation.state.reserveMet'"),
    'the badge no longer resolves the pair the catalogue carries',
  );
});

test('the shipped example carries the posture on every auction row it shows', () => {
  const responses = JSON.parse(read('packages/contracts/auctions.responses.json'));
  const page = responses.validMyBidsPage;
  assert.ok(Array.isArray(page.items) && page.items.length > 0, 'the my-bids example vanished');
  for (const item of page.items) {
    assert.ok(
      ['not_set', 'met', 'not_met'].includes(item.auction.reserveStatus),
      `example row ${item.id} carries a posture the contract would reject`,
    );
    assert.equal(
      item.auction.reserveMet,
      item.auction.reserveStatus !== 'not_met',
      `example row ${item.id} states a posture and a flag that contradict each other`,
    );
  }
  // The example is an integrator’s reference: a file whose every row shows only one posture teaches
  // nothing about the others.
  const seen = new Set(page.items.map((item) => item.auction.reserveStatus));
  assert.ok(seen.size > 1, 'the my-bids example shows only one posture');
});
