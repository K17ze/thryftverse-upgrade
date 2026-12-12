'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const m = require('./listingHold.js');

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(REPO_ROOT, rel), 'utf8');

/**
 * Quoted members of a declared list, with line comments stripped — the migration that owns this
 * vocabulary is documented with the very words it lists.
 */
const listMembers = (block) =>
  [...block.replace(/--[^\n]*/g, '').replace(/\/\/[^\n]*/g, '').matchAll(/'([^']+)'/g)]
    .map((match) => match[1]);

test('the hold vocabulary is exactly the column constraint migration 305 declares', () => {
  const migration = read('backend/api/src/db/migrations/305_listing_pause_provenance.sql');
  const constraint = migration.match(/pause_source TEXT\s+CHECK \(pause_source IN \(([\s\S]*?)\)\)/);
  assert.ok(constraint, 'pause_source CHECK constraint must be readable from 305');
  assert.deepEqual(
    [...m.LISTING_HOLD_SOURCES].sort(),
    listMembers(constraint[1]).sort(),
    'a hold reason cannot exist in the column without the clients knowing it',
  );
});

test('resolveListingHoldSource separates "no claim" from an unrecognised claim', () => {
  for (const source of m.LISTING_HOLD_SOURCES) {
    assert.equal(m.resolveListingHoldSource(source), source);
  }
  assert.equal(m.resolveListingHoldSource(' CHECKOUT_RESERVATION '), 'checkout_reservation');
  assert.equal(m.resolveListingHoldSource(null), null);
  assert.equal(m.resolveListingHoldSource(undefined), null);
  assert.equal(m.resolveListingHoldSource(''), null);
  assert.equal(m.resolveListingHoldSource('   '), null);
  // The reservation table's own spellings (migration 382) are not listing provenance.
  assert.equal(m.resolveListingHoldSource('live_lot'), m.UNKNOWN_HOLD_SOURCE);
  assert.equal(m.resolveListingHoldSource(7), m.UNKNOWN_HOLD_SOURCE);
});

test('a hold is claimed from the provenance, never from the status', () => {
  assert.deepEqual(m.listingHoldOf({ status: 'paused', pause_source: 'checkout_reservation' }), {
    source: 'checkout_reservation',
  });
  assert.deepEqual(m.listingHoldOf({ status: 'PAUSED', pauseSource: 'Seller' }), { source: 'seller' });
  // paused with no provenance is a paused listing, not a hold.
  assert.equal(m.listingHoldOf({ status: 'paused' }), null);
  assert.equal(m.listingHoldOf({ status: 'paused', pause_source: null }), null);
  // A provenance left on a row that is not paused is a row this vocabulary cannot trust.
  assert.equal(m.listingHoldOf({ status: 'active', pause_source: 'checkout_reservation' }), null);
  assert.equal(m.listingHoldOf({ status: 'sold', pause_source: 'auction' }), null);
  // 'reserved' is an input alias in listingStatus.js; it is not a hold and never was a status.
  assert.equal(m.listingHoldOf({ status: 'reserved', pause_source: 'checkout_reservation' }), null);
  assert.equal(m.listingHoldOf({ status: 'paused', pause_source: 'warehouse' }), null);
  assert.equal(m.listingHoldOf(null), null);
  // A client row that already went through this resolver is re-readable by it, so the surface that
  // renders the hold never compares a spelling it typed out by hand.
  assert.deepEqual(m.listingHoldOf({ status: 'paused', holdSource: 'checkout_reservation' }), {
    source: 'checkout_reservation',
  });
  assert.equal(m.isCheckoutHeldListing({ status: 'paused', holdSource: 'seller' }), false);
  // A mapped row whose status claim this vocabulary cannot read keeps its hold unclaimed.
  assert.equal(m.listingHoldOf({ status: 'unknown', holdSource: 'auction' }), null);
});

test('only a checkout hold is a buyer-facing "Reserved"', () => {
  assert.equal(m.isCheckoutHeldListing({ status: 'paused', pause_source: 'checkout_reservation' }), true);
  for (const source of ['seller', 'auction', 'coown_asset']) {
    assert.equal(m.isCheckoutHeldListing({ status: 'paused', pause_source: source }), false);
  }
  assert.equal(m.isCheckoutHeldListing({ status: 'active', pause_source: 'checkout_reservation' }), false);
  // The word lives at the same key shape every other unavailability uses. A checkout and an auction
  // are both stated by the row, so both have a word; a seller pause, a co-own hold and an
  // unexplained pause do not, because the row does not say anything a listing surface may claim.
  assert.equal(m.listingHoldLabelKey('checkout_reservation'), 'status.reserved.label');
  assert.equal(m.listingHoldExplanationKey('checkout_reservation'), 'status.reserved.explanation');
  assert.equal(m.listingHoldLabelKey('auction'), 'status.inAuction.label');
  assert.equal(m.listingHoldExplanationKey('auction'), 'status.inAuction.explanation');
  for (const source of ['seller', 'coown_asset', 'warehouse', null, undefined]) {
    assert.equal(m.listingHoldLabelKey(source), null);
    assert.equal(m.listingHoldExplanationKey(source), null);
  }
});

test('an unexplained pause is distinguishable from a hold, so no surface has to guess', () => {
  assert.equal(m.isUnexplainedListingPause({ status: 'paused' }), true);
  assert.equal(m.isUnexplainedListingPause({ status: 'paused', pause_source: 'nonsense' }), true);
  assert.equal(m.isUnexplainedListingPause({ status: 'paused', pause_source: 'seller' }), false);
  assert.equal(m.isUnexplainedListingPause({ status: 'active', pause_source: 'seller' }), false);
});

test('every hold this vocabulary admits has a meaning a surface can say', () => {
  for (const source of m.LISTING_HOLD_SOURCES) {
    assert.equal(typeof m.LISTING_HOLD_MEANING[source], 'string');
    assert.ok(m.LISTING_HOLD_MEANING[source].length > 0);
  }
  assert.deepEqual(Object.keys(m.LISTING_HOLD_MEANING).sort(), [...m.LISTING_HOLD_SOURCES].sort());
});

test('a hold earns a tone in the vocabulary the status surfaces already use', () => {
  // A checkout hold is a transaction in progress: not a warning, not finished.
  assert.equal(m.getListingHoldTone('checkout_reservation'), 'pending');
  // The seller's own pause is the one hold that is the seller's problem to fix.
  assert.equal(m.getListingHoldTone('seller'), 'warning');
  assert.equal(m.getListingHoldTone('auction'), 'pending');
  // A co-own asset hold is not actionable from a listing surface.
  assert.equal(m.getListingHoldTone('coown_asset'), 'muted');
  // No provenance falls back to the tone the pause itself already had.
  assert.equal(m.getListingHoldTone(null), 'warning');
  assert.equal(m.getListingHoldTone('warehouse'), 'warning');
});

test('the read paths that create and clear a hold use exactly this vocabulary', () => {
  const index = read('backend/api/src/index.ts');
  assert.ok(
    index.includes(`SET status = 'paused', pause_source = 'checkout_reservation'`),
    'the checkout hold must stamp the provenance this vocabulary names',
  );
  const offers = read('backend/api/src/routes/listingOffers.ts');
  assert.ok(
    offers.includes(`SET status = 'active', pause_source = NULL`) &&
      offers.includes(`l.pause_source = 'checkout_reservation'`),
    'a reservation restore must clear the provenance and only ever undo its own hold',
  );
  const coOwn = read('backend/api/src/routes/coOwn.ts');
  assert.ok(coOwn.includes(`pause_source = 'coown_asset'`), 'the co-own hold must stamp its provenance');
  const auctions = read('backend/api/src/routes/auctions.ts');
  assert.ok(auctions.includes(`AND pause_source = 'auction'`), 'the auction sweep must only undo its own hold');
});

test('a refused resume is one vocabulary, not six string literals', () => {
  assert.equal(m.LISTING_HOLD_REFUSED_REASON, 'listing_on_checkout_hold');
  assert.equal(m.LISTING_HOLD_REFUSED_CODE, 'LISTING_ON_HOLD');
  assert.equal(m.isListingHoldRefusal(m.LISTING_HOLD_REFUSED_REASON), true);
  assert.equal(m.isListingHoldRefusalCode(m.LISTING_HOLD_REFUSED_CODE), true);
  // A receipt refused for another reason is not a hold, and a hold refusal is never a failure.
  assert.equal(m.isListingHoldRefusal('listing_risk_denied'), false);
  assert.equal(m.isListingHoldRefusalCode('LISTING_NOT_PUBLIC'), false);

  const command = read('backend/api/src/lib/listingCommandService.ts');
  assert.ok(
    command.includes('LISTING_HOLD_REFUSED_REASON') && command.includes('isListingOnCheckoutHold'),
    'the command layer must refuse a held resume through this vocabulary, not its own string',
  );

  const patch = read('backend/api/src/index.ts');
  assert.ok(
    patch.includes('code: LISTING_HOLD_REFUSED_CODE'),
    'the single-row PATCH must answer the same refusal with this code',
  );

  for (const rel of [
    'frontend/src/hooks/inventory/useInventoryActions.ts',
    'frontend/src/screens/ManageListingScreen.tsx',
  ]) {
    const source = read(rel);
    assert.ok(
      source.includes('isListingHoldRefusal') || source.includes('isListingHoldRefusalCode'),
      `${rel} must read the refusal through this vocabulary`,
    );
    assert.ok(
      !source.includes("=== 'LISTING_ON_HOLD'") && !source.includes("=== 'listing_on_checkout_hold'"),
      `${rel} must not compare the raw wire strings itself`,
    );
  }
});
