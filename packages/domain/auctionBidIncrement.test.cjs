'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./auctionBidIncrement.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

const PROXY = 'backend/api/src/lib/auctionProxyBidding.ts';
const BID_TERMS = 'backend/api/src/routes/auctionBidTerms.ts';
const ROUTES = 'backend/api/src/index.ts';
const LADDER = 'frontend/src/components/auction/AuctionBidLadderPreview.tsx';
const DRAFT = 'frontend/src/components/auction/create/auctionDraft.ts';

/** The boundaries of every declared tier, taken from the table itself. */
function boundaryPrices() {
  return m.BID_INCREMENT_TIERS_GBP.flatMap((tier) => [
    tier.belowGbp - 0.01,
    tier.belowGbp,
    tier.belowGbp + 0.01,
  ]).filter((price) => Number.isFinite(price) && price >= 0);
}

test('the step a bid must clear follows the declared price tiers, not the seller\'s number alone', () => {
  const expected = new Map([
    [0, 2],
    [1, 2],
    [49.99, 2],
    [50, 5],
    [199.99, 5],
    [200, 10],
    [499.99, 10],
    [500, 25],
    [1999.99, 25],
    [2000, 50],
    [250000, 50],
  ]);
  for (const [price, increment] of expected) {
    assert.equal(m.priceScaledBidIncrementGbp(price), increment, `standing price ${price}`);
  }
});

test('a price that is not a usable number is treated as no price at all', () => {
  for (const value of [NaN, undefined, null, -25, '200', Infinity]) {
    assert.equal(m.priceScaledBidIncrementGbp(value), 2, `value ${String(value)}`);
  }
});

test('a tier runs up to its stated ceiling, and the ceiling itself is priced by the next tier', () => {
  m.BID_INCREMENT_TIERS_GBP.forEach((tier, index) => {
    const next = m.BID_INCREMENT_TIERS_GBP[index + 1];
    if (!next || !Number.isFinite(tier.belowGbp)) return;
    assert.equal(
      m.priceScaledBidIncrementGbp(tier.belowGbp - 0.01),
      tier.incrementGbp,
      `the last penny under ${tier.belowGbp} is still priced by this tier`,
    );
    assert.equal(
      m.priceScaledBidIncrementGbp(tier.belowGbp),
      next.incrementGbp,
      `${tier.belowGbp} is not below ${tier.belowGbp}: the next tier prices it`,
    );
  });
});

test('the seller may raise the step above the tier — their choice is honoured', () => {
  assert.equal(m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 100, sellerMinIncrementGbp: 20 }), 20);
  assert.equal(m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 12, sellerMinIncrementGbp: 1000 }), 1000);
});

test('the seller cannot buy the price tier down — their floor is a floor, not a ceiling', () => {
  assert.equal(m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 100, sellerMinIncrementGbp: 1 }), 5);
  assert.equal(m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 30, sellerMinIncrementGbp: 0.5 }), 2);
  assert.equal(m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 4000, sellerMinIncrementGbp: 3 }), 50);
});

test('an absent or unusable seller floor is the app minimum, never "no step"', () => {
  for (const value of [undefined, null, NaN, 0, -1, 'ten']) {
    assert.equal(
      m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 0, sellerMinIncrementGbp: value }),
      2,
      `seller floor ${String(value)}`,
    );
  }
  // At zero price the app minimum is what stands when no tier can lift it.
  assert.equal(m.MIN_ENFORCED_BID_INCREMENT_GBP, 0.01);
  assert.equal(m.resolveEffectiveBidIncrementGbp({ currentBidGbp: 0, sellerMinIncrementGbp: 0.01 }), 2);
});

test('the minimum next bid is the standing price plus the resolved step, to the penny', () => {
  assert.equal(m.resolveMinimumNextBidGbp({ currentBidGbp: 10.11, sellerMinIncrementGbp: 5 }), 15.11);
  assert.equal(m.resolveMinimumNextBidGbp({ currentBidGbp: 49.99, sellerMinIncrementGbp: null }), 51.99);
  assert.equal(m.resolveMinimumNextBidGbp({ currentBidGbp: 50, sellerMinIncrementGbp: null }), 55);
  assert.equal(m.resolveMinimumNextBidGbp({ currentBidGbp: 499.99, sellerMinIncrementGbp: 1 }), 509.99);
  assert.equal(m.resolveMinimumNextBidGbp({ currentBidGbp: 0, sellerMinIncrementGbp: 1 }), 2);
});

test('a lot that has climbed changes what a bid must clear', () => {
  const opening = 499.99;
  assert.equal(m.priceScaledBidIncrementGbp(opening), 10);
  const afterBids = m.resolveMinimumNextBidGbp({ currentBidGbp: opening, sellerMinIncrementGbp: null });
  assert.ok(afterBids > 500, 'the test assumes the lot crosses the £500 tier');
  assert.equal(m.priceScaledBidIncrementGbp(afterBids), 25);
});

test('when the seller chose nothing, the preview and the enforced step are the same number', () => {
  for (const opening of [1, 49, 50, 199, 200, 499, 500, 1999, 2000, 5000]) {
    const chosen = m.defaultSellerBidIncrementGbp(opening);
    assert.equal(chosen, m.priceScaledBidIncrementGbp(opening));
    assert.equal(
      m.resolveEffectiveBidIncrementGbp({ currentBidGbp: opening, sellerMinIncrementGbp: chosen }),
      chosen,
      `opening ${opening}: submitting the previewed default must not change the enforced step`,
    );
  }
});

test('the resolved step is never below the tier for the standing price, and never below the app minimum', () => {
  for (const price of boundaryPrices()) {
    for (const floor of [0, 0.01, 0.5, 2, 5, 25, 1000]) {
      const resolved = m.resolveEffectiveBidIncrementGbp({ currentBidGbp: price, sellerMinIncrementGbp: floor });
      assert.ok(resolved >= m.priceScaledBidIncrementGbp(price), `price ${price} floor ${floor}: tier`);
      assert.ok(resolved >= m.MIN_ENFORCED_BID_INCREMENT_GBP, `price ${price} floor ${floor}: minimum`);
      assert.ok(resolved >= floor, `price ${price} floor ${floor}: seller choice`);
      assert.equal(resolved, Math.round(resolved * 100) / 100, 'money at 2dp');
    }
  }
});

test('the server resolves the same table through this module, not a private copy of it', () => {
  const proxy = read(PROXY);
  assert.match(
    proxy,
    /from '\.\.\/\.\.\/\.\.\/\.\.\/packages\/domain\/auctionBidIncrement\.js'/,
    `${PROXY} no longer resolves the bid step through the shared authority`,
  );
  assert.ok(
    !/const BID_INCREMENT_TIERS_GBP(:[^=]*)?= \[/.test(proxy),
    `${PROXY} still carries its own tier table — the ladder and the enforced step can drift apart again`,
  );
  assert.ok(
    !/function priceScaledBidIncrementGbp\(/.test(proxy),
    `${PROXY} still implements its own band walk`,
  );
  for (const name of ['priceScaledBidIncrementGbp', 'resolveEffectiveBidIncrementGbp', 'resolveMinimumNextBidGbp']) {
    assert.match(proxy, new RegExp(`export (const|function) ${name}\\b`), `${name} is no longer exported by ${PROXY}`);
  }
});

test('the bid-terms projection the bidder\'s sheet reads resolves through the same authority', () => {
  const terms = read(BID_TERMS);
  assert.match(terms, /resolveEffectiveBidIncrementGbp\(/, `${BID_TERMS} no longer resolves the step centrally`);
  assert.ok(
    !/function (priceScaled|effective)BidIncrement/.test(terms),
    `${BID_TERMS} has grown its own increment rule`,
  );
});

test('the create route\'s ceiling on a seller-set step is the number the clients bound against', () => {
  const source = read(ROUTES);
  const at = source.indexOf('minIncrementGbp: z.number()');
  assert.ok(at >= 0, 'the create route no longer validates a seller-set step; this gate is stale');
  const found = source.slice(at, at + 200).match(/\.max\((\d+)\)/);
  assert.ok(found, 'the create route no longer declares a ceiling; this gate is stale');
  assert.equal(m.MAX_SELLER_BID_INCREMENT_GBP, Number(found[1]));
});

test('the seller\'s preview no longer owns a band table of its own', () => {
  const ladder = read(LADDER);
  assert.ok(
    !/function suggestedBidIncrement\(/.test(ladder),
    `${LADDER} still decides the bid step itself — the ladder can promise a step the auction will not enforce`,
  );
  const draft = read(DRAFT);
  assert.match(
    draft,
    /from '\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/packages\/domain\/auctionBidIncrement'/,
    `${DRAFT} does not take the default step from the shared authority`,
  );
  assert.ok(
    !/suggestedIncrementDisplay/.test(draft),
    `${DRAFT} still picks a GBP-denominated band from a display-currency number`,
  );
});
