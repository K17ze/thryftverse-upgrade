'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const m = require('./listingCapabilities.js');
const { PERSISTED_LISTING_STATUSES } = require('./listingStatus.js');

// A priced, seller-attached listing in whatever state is being tested.
const row = (over) => ({ sellerId: 'seller-1', price: 42, ...over });

test('a hold is read through its provenance, so a checkout never reads as a seller pause', () => {
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', pause_source: 'checkout_reservation' })), 'on_hold');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', holdSource: 'checkout_reservation' })), 'on_hold');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', pause_source: 'auction' })), 'on_hold');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', pause_source: 'coown_asset' })), 'on_hold');
  // The seller's own pause, and a pause that says nothing about why, stay pauses.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', pause_source: 'seller' })), 'paused');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused' })), 'paused');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', pause_source: null })), 'paused');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'paused', pause_source: 'live_lot' })), 'paused');
  // A provenance on a row that is not paused is not a hold.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', pause_source: 'checkout_reservation' })), null);
});

test('every state the schema can hold gets its own answer, not the nearest one', () => {
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active' })), null);
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'sold' })), 'sold');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'draft' })), 'draft');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'deleted' })), 'removed');
  // 'scheduled' is not 'draft': a queued listing becomes buyable on a date its seller set.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'scheduled' })), 'scheduled');
  // 'risk_pending' is not 'status_unknown': it is held by a review the seller cannot lift.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'risk_pending' })), 'under_review');

  // Totality over the vocabulary the schema declares, so a status added to the CHECK constraint
  // cannot arrive here as an unhandled case. listingStatus.test.cjs pins this set to the migration.
  for (const status of PERSISTED_LISTING_STATUSES) {
    const reason = m.resolveListingCapabilityReason(row({ status }));
    assert.ok(reason === null || m.LISTING_CAPABILITY_REASONS.includes(reason), `${status} has no answer`);
  }
});

test('a status a client was handed is resolved before it is branched on', () => {
  // 'reserved' was a branch in the browser client. The schema does not hold it; it is an input alias
  // for a completed sale, and it must never be a state a surface reads.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'reserved' })), 'sold');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'removed' })), 'removed');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'Active' })), null);
  // 'on hold' / 'inactive' / 'live' / 'archived' were private synonym tables in the browser client.
  // The schema declares none of them, and the alias table in listingStatus.js is the one place a
  // retired spelling is admitted. A synonym it does not admit is an unreadable claim, not a pause.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'on hold', pause_source: 'seller' })), 'status_unknown');
  // A row that claims a sale without carrying a status still claims a sale.
  assert.equal(m.resolveListingCapabilityReason(row({ status: undefined, isSold: true })), 'sold');
  assert.equal(m.isSoldListing(row({ status: 'reserved' })), true);
  assert.equal(m.isSoldListing(row({ status: 'active' })), false);
  // Fail-closed: a claim this vocabulary cannot read is never buyable and never guessed.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'live' })), 'status_unknown');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'archived' })), 'status_unknown');
  assert.equal(m.resolveListingCapabilityReason(null), 'status_unknown');
  assert.equal(m.resolveListingCapabilityReason({}), 'status_unknown');
});

test('a price a purchase cannot use is a missing price, including a stored zero', () => {
  // listings.price_gbp is NOT NULL CHECK (price_gbp >= 0); every server-side path treats <= 0 as
  // no price at all (routes/listingOffers.ts:105, routes/sellerHub.ts:619).
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: 0 })), 'missing_price');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: null })), 'missing_price');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: undefined })), 'missing_price');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: '0.00' })), 'missing_price');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: -5 })), 'missing_price');
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: Number.NaN })), 'missing_price');
  // Postgres returns NUMERIC as text, and the API projects price_gbp::text deliberately.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'active', price: '42.50' })), null);
  assert.equal(m.isBuyableListingPrice('0.01'), true);
  assert.equal(m.isBuyableListingPrice('  '), false);
  assert.equal(m.isBuyableListingPrice('£42'), false);
  assert.equal(m.isBuyableListingPrice(true), false);
  // Price and seller only matter once the listing is otherwise on sale.
  assert.equal(m.resolveListingCapabilityReason(row({ status: 'sold', price: 0 })), 'sold');
});

test('a listing whose payload carried no seller is not a listing a purchase can be trusted with', () => {
  assert.equal(m.resolveListingCapabilityReason({ price: 42, status: 'active', sellerId: null }), 'missing_seller');
  assert.equal(m.resolveListingCapabilityReason({ price: 42, status: 'active' }), 'missing_seller');
  assert.equal(m.resolveListingCapabilityReason({ price: 42, status: 'active', seller: { id: 's' } }), null);
  assert.equal(m.resolveListingCapabilityReason({ price: 42, status: 'active', sellerId: '' , seller: null }), 'missing_seller');
});

test('the offer opt-out is a declared state, and an absent flag is not one', () => {
  for (const spelling of ['acceptsOffers', 'openToOffers', 'accepts_offers']) {
    assert.equal(m.isSellerOfferOptOut(row({ status: 'active', [spelling]: false })), true);
    assert.equal(m.isSellerOfferOptOut(row({ status: 'active', [spelling]: true })), false);
    assert.equal(m.isSellerOfferOptOut(row({ status: 'active', [spelling]: null })), false);
    assert.equal(m.isSellerOfferOptOut(row({ status: 'active' })), false);
  }
  // Mixed payloads: whichever spelling arrived decides it.
  assert.equal(m.isSellerOfferOptOut(row({ status: 'active', openToOffers: false, acceptsOffers: true })), true);
});

test('offerability is buyability and the opt-out together, so a facet count cannot advertise a refusal', () => {
  assert.equal(m.isOfferableListing(row({ status: 'active' })), true);
  assert.equal(m.isOfferableListing(row({ status: 'active', openToOffers: false })), false);
  for (const status of ['sold', 'paused', 'draft', 'deleted', 'scheduled', 'risk_pending']) {
    assert.equal(m.isOfferableListing(row({ status })), false, `${status} is not open to offers`);
  }
  assert.equal(m.isOfferableListing(row({ status: 'active', price: 0 })), false);
  assert.equal(m.isListingBuyable(row({ status: 'active' })), true);
  assert.equal(m.isListingBuyable(row({ status: 'paused', pause_source: 'auction' })), false);
});

test('the reason vocabulary is closed, and a near-miss is not a reason', () => {
  assert.ok(m.LISTING_CAPABILITY_REASONS.every((reason) => m.isListingCapabilityReason(reason)));
  for (const near of ['reserve', 'onhold', 'unavailable', 'unknown_status', 'missingPrice', '']) {
    assert.equal(m.isListingCapabilityReason(near), false);
  }
  assert.equal(m.isListingCapabilityReason(null), false);
  assert.equal(m.isListingCapabilityReason(3), false);
});

// ── Visibility reasons: the answer codes the listing detail gate returns ──────────────

test('the visibility codes are the API contract, spelled once', () => {
  // These strings are already on the wire (index.ts's 403 body, and every client that reads it).
  // Renaming one is a contract change, so the exact values are pinned, not the shape.
  assert.deepEqual(m.LISTING_VISIBILITY_REASONS, {
    onHold: 'LISTING_ON_HOLD',
    inAuction: 'LISTING_IN_AUCTION',
    draft: 'LISTING_IS_DRAFT',
    scheduled: 'LISTING_SCHEDULED',
    underReview: 'LISTING_UNDER_REVIEW',
    pausedBySeller: 'LISTING_PAUSED',
    removed: 'LISTING_REMOVED',
    notPublic: 'LISTING_NOT_PUBLIC',
  });
  assert.deepEqual([...m.LISTING_VISIBILITY_REASON_VALUES].sort(), Object.values(m.LISTING_VISIBILITY_REASONS).sort());
  assert.ok(m.LISTING_VISIBILITY_REASON_VALUES.every((code) => m.isListingVisibilityReason(code)));
  for (const near of ['LISTING_ONHOLD', 'LISTING_HOLD', 'listing_on_hold', 'LISTING_', '']) {
    assert.equal(m.isListingVisibilityReason(near), false);
  }
  assert.equal(m.isListingVisibilityReason(null), false);
});

test('a hold is answered from its provenance, and only an unexplained pause is the seller\'s', () => {
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused', pause_source: 'checkout_reservation' })), 'LISTING_ON_HOLD');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused', holdSource: 'auction' })), 'LISTING_IN_AUCTION');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused', pause_source: 'seller' })), 'LISTING_PAUSED');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused' })), 'LISTING_PAUSED');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused', pause_source: null })), 'LISTING_PAUSED');
  // A provenance this vocabulary has never heard of is not a hold (listingHold.js), so the pause keeps
  // the answer it has always carried. A co-own hold is a real hold whose reason belongs to the co-own
  // market rather than to the listing row, so it takes the fail-closed answer instead.
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused', pause_source: 'warehouse' })), 'LISTING_PAUSED');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'paused', pause_source: 'coown_asset' })), 'LISTING_NOT_PUBLIC');
  // A provenance left on a row that is not paused is not a hold (listingHold.js), so it cannot answer
  // with a hold's code either.
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'draft', pause_source: 'auction' })), 'LISTING_IS_DRAFT');
});

test('every state the gate can be reached with names its own reason', () => {
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'draft' })), 'LISTING_IS_DRAFT');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'scheduled' })), 'LISTING_SCHEDULED');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'risk_pending' })), 'LISTING_UNDER_REVIEW');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'deleted' })), 'LISTING_REMOVED');
  assert.equal(m.resolveListingVisibilityReason(row({ status: 'on hold', pause_source: 'seller' })), 'LISTING_NOT_PUBLIC');
  assert.equal(m.resolveListingVisibilityReason(null), 'LISTING_NOT_PUBLIC');
  assert.equal(m.resolveListingVisibilityReason({}), 'LISTING_NOT_PUBLIC');

  // Totality: the gate must be able to answer with a named code for every state the schema holds,
  // and never with anything outside the vocabulary.
  for (const status of PERSISTED_LISTING_STATUSES) {
    assert.ok(m.isListingVisibilityReason(m.resolveListingVisibilityReason(row({ status }))), `${status} has no answer`);
  }
});

test('the gate never refuses a listing the app would have let you buy', () => {
  // The two vocabularies answer different questions — "can this be bought" and "why did this refuse
  // to open" — and they may not contradict each other. A listing that is not publicly viewable must
  // never be one the product page would have put a Buy control on.
  const publiclyViewable = ['active', 'sold'];
  for (const status of PERSISTED_LISTING_STATUSES) {
    if (publiclyViewable.includes(status)) continue;
    for (const pauseSource of [undefined, null, 'seller', 'checkout_reservation', 'auction', 'coown_asset', 'nonsense']) {
      const subject = row({ status, pause_source: pauseSource });
      const reason = m.resolveListingCapabilityReason(subject);
      assert.notEqual(reason, null, `${status}/${pauseSource} is buyable but cannot be opened`);
      assert.ok(m.isListingVisibilityReason(m.resolveListingVisibilityReason(subject)));
    }
  }
});

test('the API answers a 403 from this vocabulary instead of restating it', () => {
  const REPO_ROOT = require('node:path').resolve(__dirname, '..', '..');
  const gate = require('node:fs').readFileSync(
    require('node:path').join(REPO_ROOT, 'backend', 'api', 'src', 'index.ts'),
    'utf8',
  );
  assert.ok(
    gate.includes('resolveListingVisibilityReason('),
    'the listing detail gate must name its reason through the shared vocabulary',
  );
  assert.ok(
    !/const nonPublicReasonCode = \(\(\) =>/.test(gate),
    'the gate must not keep a private second copy of the reason decision',
  );
});
