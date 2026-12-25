import { describe, expect, it } from 'vitest';
import { translate } from '@/lib/i18n/locales';
import { listingNamespacedKey } from '@/lib/commerce/capabilities';
import type { Listing } from '@/lib/contracts/domain';
import {
  LISTING_STATUS_FILTERS,
  listingStatusOf,
  type ManagedListingStatus,
} from '@/components/seller/listingManagementModel';
import {
  getListingStatusTone,
  listingStatusExplanationKey,
  listingStatusLabelKey,
  resolveListingOwnerActions,
  resolveListingStatus,
  type ResolvedListingStatus,
} from '../../../packages/domain/listingStatus';

/**
 * The seller's shelf used to resolve every non-live status into one local word,
 * "On hold", and offered nothing for it. These guards keep that from coming back:
 * the states a row is in, the words that name them, the colour that follows the
 * meaning, and the verbs the row accepts all come from
 * `packages/domain/listingStatus.js` — the same authority the API's own mapper
 * resolves rows through and the native inventory row reads.
 */

/** Every spelling the contract says a row may arrive with. */
const INCOMING_STATUSES: Array<Listing['status']> = [
  'draft',
  'active',
  'paused',
  'sold',
  'deleted',
  'risk_pending',
  'scheduled',
  'reserved',
  'removed',
  'unknown',
  undefined,
];

/** The states the shared vocabulary can name. 'held' is not among them. */
const STATES_THE_PLATFORM_CAN_NAME: ResolvedListingStatus[] = [
  'draft',
  'active',
  'paused',
  'sold',
  'deleted',
  'risk_pending',
  'scheduled',
  'unknown',
];

const row = (status: Listing['status']): Listing =>
  ({ id: 'l1', title: 'Row', price: 10, status }) as Listing;

describe("the shelf states a listing in the platform's states, not a word it invented", () => {
  it('never produces a state the shared vocabulary does not name', () => {
    for (const status of INCOMING_STATUSES) {
      const resolved = listingStatusOf(row(status));
      expect(STATES_THE_PLATFORM_CAN_NAME).toContain(resolved);
    }
  });

  it('keeps a queued listing, a review hold and a deletion three different facts', () => {
    expect(listingStatusOf(row('scheduled'))).toBe('scheduled');
    expect(listingStatusOf(row('risk_pending'))).toBe('risk_pending');
    expect(listingStatusOf(row('deleted'))).toBe('deleted');
    expect(listingStatusOf(row('scheduled'))).not.toBe(
      listingStatusOf(row('risk_pending')),
    );
  });

  it('resolves the spellings the alias table already decides', () => {
    expect(listingStatusOf(row('reserved'))).toBe('sold');
    expect(listingStatusOf(row('removed'))).toBe('deleted');
    // An unrecognised spelling is a fact about the payload, not permission to
    // invent a state: it reads as 'unknown', which is what the badge then names.
    expect(resolveListingStatus('miscategorised' as never)).toBe('unknown');
  });

  it("reads a sale from the status, and from the flag only when the row has no status", () => {
    // `isSoldListing` is explicit about this: "Derived from the status, never from
    // a flag." A row that states `active` and also sets `isSold` is a payload that
    // contradicts itself, and the status wins — the shelf does not pick which half
    // of a contradiction to believe.
    expect(listingStatusOf({ ...row('active'), isSold: true } as Listing)).toBe(
      'active',
    );
    // A row that carries no status but does state a sale is the one case the flag
    // answers, and it is the shared answer, not a local guess.
    expect(listingStatusOf({ id: 'l1', title: 'Row', price: 10 } as Listing)).toBe(
      'unknown',
    );
    expect(
      listingStatusOf({ id: 'l1', title: 'Row', price: 10, isSold: true } as Listing),
    ).toBe('sold');
  });

  it('follows the shared tone, so colour tracks meaning rather than local taste', () => {
    // A queued listing is real but not live: `pending`, the same tone a draft
    // carries. A review hold is the platform acting on the seller: `warning`.
    expect(getListingStatusTone('scheduled')).toBe('pending');
    expect(getListingStatusTone('draft')).toBe('pending');
    expect(getListingStatusTone('risk_pending')).toBe('warning');
    expect(getListingStatusTone('paused')).toBe('warning');
  });
});

describe("every state the shelf can name has a word in the reader's language", () => {
  const locales = ['en', 'de', 'ja'] as const;

  it('names every state it can render from the shared catalogue', () => {
    for (const status of STATES_THE_PLATFORM_CAN_NAME) {
      // The shared resolver answers in the listing namespace, because native
      // callers hand it to a listing-namespaced translator. This client's tree is
      // rooted, so the qualified path is the one that resolves.
      expect(listingStatusLabelKey(status)).toBe(`status.${status}.label`);
      const path = listingNamespacedKey(listingStatusLabelKey(status));
      expect(path).toBe(`listing.status.${status}.label`);
      for (const locale of locales) {
        const word = translate(locale, path);
        expect(word.length).toBeGreaterThan(0);
        // A key echoing itself is a missing translation, not a label.
        expect(word).not.toBe(path);
      }
    }
  });

  it('explains the two states that need a reason, and only those', () => {
    for (const status of ['scheduled', 'risk_pending'] as const) {
      const path = listingNamespacedKey(listingStatusExplanationKey(status));
      expect(path).not.toBeNull();
      for (const locale of locales) {
        expect(translate(locale, path as string)).not.toBe(path as string);
      }
    }
    // 'paused' has several different causes, and the vocabulary does not guess
    // between them — so no explanation line is offered for it here.
    expect(listingStatusExplanationKey('paused')).toBeNull();
    expect(listingStatusExplanationKey('active')).toBeNull();
  });
});

describe('the verbs a row accepts come from the shared transition table', () => {
  it('offers the schedule verb for a queued row alone', () => {
    const scheduled = resolveListingOwnerActions('scheduled');
    expect(scheduled.canUnschedule).toBe(true);
    expect(scheduled.canActivate).toBe(false);
    expect(scheduled.canPause).toBe(false);
    expect(scheduled.canResume).toBe(false);
    expect(scheduled.canMarkSold).toBe(false);
    expect(scheduled.canDelete).toBe(false);

    for (const status of STATES_THE_PLATFORM_CAN_NAME) {
      if (status === 'scheduled') continue;
      expect(resolveListingOwnerActions(status).canUnschedule).toBe(false);
    }
  });

  it("names that verb, and what it does, in the reader's language", () => {
    const labelKey = 'listing.status.scheduled.actionLabel';
    const outcomeKey = 'listing.status.scheduled.outcome';
    for (const locale of ['en', 'de', 'ja'] as const) {
      expect(translate(locale, labelKey)).not.toBe(labelKey);
      expect(translate(locale, outcomeKey)).not.toBe(outcomeKey);
    }
    // The verb and the outcome are the same statement the native inventory makes
    // for the same command, so the two clients cannot diverge in wording. The
    // pin is the mobile catalogue's own value (frontend en.json — the source of
    // truth the web files are generated from), so this assertion fails loudly if
    // the two ever drift apart again.
    expect(translate('en', labelKey)).toBe('Unschedule');
  });

  it('offers a completed sale to a paused row, because the transition table does', () => {
    // The invented bucket hid this: a paused row resolved to 'held', and 'held'
    // appeared in no verb table at all. `paused → sold` is a real transition the
    // API accepts, so the shelf must not withhold it.
    expect(resolveListingOwnerActions('paused').canMarkSold).toBe(true);
    expect(resolveListingOwnerActions('active').canMarkSold).toBe(true);
    expect(resolveListingOwnerActions('sold').canMarkSold).toBe(false);
  });
});

describe('a filter is an interface, not a domain state', () => {
  it('offers only buckets the resolver itself can answer', () => {
    for (const filter of LISTING_STATUS_FILTERS) {
      if (filter === 'all') continue;
      expect(resolveListingStatus(filter)).toBe(filter);
    }
  });

  it('does not keep a bucket that no listing can be in', () => {
    expect(LISTING_STATUS_FILTERS).not.toContain('held');
    const states: ManagedListingStatus[] = ['scheduled', 'risk_pending'];
    for (const state of states) {
      expect(LISTING_STATUS_FILTERS).not.toContain(state);
    }
  });
});
