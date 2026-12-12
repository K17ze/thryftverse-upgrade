import { describe, expect, it } from 'vitest';

import {
  LISTING_VISIBILITY_REASONS,
} from '../../../packages/domain/listingCapabilities';
import {
  LISTING_HOLD_SOURCES,
  listingHoldExplanationKey,
  listingHoldLabelKey,
} from '../../../packages/domain/listingHold';
import {
  PERSISTED_LISTING_STATUSES,
  listingStatusLabelKey,
  listingStatusExplanationKey,
} from '../../../packages/domain/listingStatus';
import { namespaceT } from '../i18n/i18n';

/**
 * A state vocabulary is only finished when its words exist.
 *
 * Three surfaces ask the shared listing vocabulary for a *key path* and hand it straight to the
 * translator: the seller's inventory row (`InventoryRow.tsx`), the listing editor
 * (`editListingViewModels.ts`, `ManageListingScreen.tsx`) and the product page's action dock
 * (`CommerceActionDock.tsx`). A key path the catalogue does not hold is not a silent gap — i18next
 * answers a missing key with the key itself, so the seller reads `status.inAuction.label` inside a
 * badge where a word was meant to be. The vocabulary decides which states have words and which
 * deliberately do not; this checks that the catalogue agrees with it.
 */
const tl = namespaceT('listing');

/** A translated string, never the key path that asked for it. */
function expectResolved(key: string): void {
  const value = tl(key);
  expect(value, `${key} renders as its own key path`).toBeTypeOf('string');
  expect(value.length, `${key} resolves to nothing`).toBeGreaterThan(0);
  expect(value).not.toBe(key);
  expect(value).not.toBe(`listing:${key}`);
}

describe('listing state vocabulary resolves to real words', () => {
  it('the check can fail: a key the catalogue does not hold renders as itself', () => {
    // Proves the assertions above are doing work. i18next answers an unheld key with the key path,
    // which is exactly the defect a state vocabulary acquires when a resolver is extended and the
    // catalogue is not — a badge that prints `status.someNewState.label`.
    expect(tl('status.notARealState.label')).toBe('status.notARealState.label');
  });

  it('names every status the schema can hold', () => {
    for (const status of PERSISTED_LISTING_STATUSES) {
      expectResolved(listingStatusLabelKey(status));
    }
    // The fail-closed label a surface falls back to for a value the schema cannot hold.
    expectResolved(listingStatusLabelKey('warehouse'));
    expectResolved(listingStatusLabelKey(null));
  });

  it('explains only the states it claims to explain', () => {
    // A hold and a queue need a sentence because each has a cause and an end. A pause, a draft, a sale
    // and a removal are stated by their labels.
    expect(listingStatusExplanationKey('risk_pending')).toBe('status.risk_pending.explanation');
    expect(listingStatusExplanationKey('scheduled')).toBe('status.scheduled.explanation');
    for (const status of ['active', 'paused', 'draft', 'sold', 'deleted']) {
      expect(listingStatusExplanationKey(status)).toBeNull();
    }
    for (const status of ['risk_pending', 'scheduled']) {
      expectResolved(listingStatusExplanationKey(status) as string);
    }
  });

  it('gives a word to the holds the row actually states, and none to the ones it does not', () => {
    // A checkout hold and an auction hold are both written into `listings.pause_source` by a named
    // path, so both have a label and an explanation. A seller pause, a co-own hold and an
    // unrecognised provenance are labelled by the status instead — the row states no cause for them.
    expect(listingHoldLabelKey('checkout_reservation')).toBe('status.reserved.label');
    expect(listingHoldExplanationKey('checkout_reservation')).toBe('status.reserved.explanation');
    expect(listingHoldLabelKey('auction')).toBe('status.inAuction.label');
    expect(listingHoldExplanationKey('auction')).toBe('status.inAuction.explanation');
    expectResolved('status.reserved.label');
    expectResolved('status.reserved.explanation');
    expectResolved('status.inAuction.label');
    expectResolved('status.inAuction.explanation');

    for (const source of LISTING_HOLD_SOURCES) {
      const labelKey = listingHoldLabelKey(source);
      const explanationKey = listingHoldExplanationKey(source);
      if (labelKey !== null) expectResolved(labelKey);
      if (explanationKey !== null) expectResolved(explanationKey);
    }
    for (const source of ['seller', 'coown_asset', 'warehouse', null, undefined]) {
      expect(listingHoldLabelKey(source)).toBeNull();
      expect(listingHoldExplanationKey(source)).toBeNull();
    }
  });

  it('states the two holds a product page distinguishes, in words a buyer can act on', () => {
    // The API answers these two codes for these two provenances, and the product page renders them.
    // A reservation ends when the checkout ends; an auction lot is being sold by a different route.
    expect(LISTING_VISIBILITY_REASONS.onHold).toBe('LISTING_ON_HOLD');
    expect(LISTING_VISIBILITY_REASONS.inAuction).toBe('LISTING_IN_AUCTION');
    const reserved = tl('status.reserved.explanation');
    const auctioned = tl('status.inAuction.explanation');
    expect(reserved).not.toBe(auctioned);
    expect(auctioned).not.toMatch(/seller/i);
    expect(tl('status.inAuction.label')).not.toBe(tl('status.paused.label'));
  });
});
