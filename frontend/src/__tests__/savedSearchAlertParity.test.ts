/**
 * Saved-search alert parity — the in-app "N new" badge must agree with the
 * server-side alert matcher, and the badge lifecycle must survive a render.
 *
 * Evidence: backend/api/src/routes/savedSearches.ts `matchesSavedSearch`
 * evaluates openToOffers and minSellerRating server-side, but the client
 * matcher evaluated neither — a saved search with either facet got badges
 * counting listings the server would never alert on. And the alert hook
 * stamped `lastCheckedAt = now` on every passive evaluation, which made the
 * "N new" badge self-erasing: the write invalidated the counts the screen had
 * just computed, so the New tab, the banner and every row badge flashed for
 * one commit then died (Depop DEP-053's savedSearchHighlight dot is the
 * reference behaviour — it persists until the search is opened).
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import {
  countNewSavedSearchMatches,
  listingMatchesSearch,
} from '../hooks/useSavedSearchAlerts';
import type { Listing } from '../domain/listing';

function readSrc(filePath: string): string {
  return readFileSync(resolve(__dirname, '..', filePath), 'utf-8');
}

const listing = (overrides: Partial<Listing> = {}): Listing => ({
  id: 'l1',
  title: 'Wool coat',
  brand: 'Burberry',
  size: 'M',
  condition: 'Good',
  price: 120,
  images: [],
  likes: 0,
  sellerId: 'seller-1',
  category: 'coats',
  description: '',
  createdAt: '2026-10-05T10:00:00.000Z',
  ...overrides,
});

const search = (filters: Record<string, unknown>, query = 'wool coat') => ({
  query,
  filters: {
    brands: [],
    sizes: [],
    condition: 'Any' as const,
    sort: 'Recommended' as const,
    ...filters,
  },
});

describe('listingMatchesSearch — server-matcher parity facets', () => {
  it('openToOffers excludes only a bare opt-out (acceptsOffers === false)', () => {
    const s = search({ openToOffers: true });
    // matchesSavedSearch (savedSearches.ts): `accepts_offers === false` is the
    // only exclusion — absent/null is the platform default (accepting).
    expect(listingMatchesSearch(listing({ acceptsOffers: false }), s)).toBe(false);
    expect(listingMatchesSearch(listing({ acceptsOffers: true }), s)).toBe(true);
    expect(listingMatchesSearch(listing({ acceptsOffers: null }), s)).toBe(true);
    expect(listingMatchesSearch(listing({ acceptsOffers: undefined }), s)).toBe(true);
  });

  it('an unset offers facet never filters anything out', () => {
    const s = search({ openToOffers: false });
    expect(listingMatchesSearch(listing({ acceptsOffers: false }), s)).toBe(true);
  });

  it('minSellerRating excludes unrated sellers at EVERY floor, including 0', () => {
    // matchesSavedSearch + browse/search routes: "no rating is not a good
    // rating" — null/absent seller rating fails even a 0 floor.
    const s = search({ minSellerRating: 0 });
    expect(
      listingMatchesSearch(listing({ seller: { id: 's1', username: null, avatar: null, rating: null } }), s),
    ).toBe(false);
    expect(listingMatchesSearch(listing({ seller: null }), s)).toBe(false);
    expect(listingMatchesSearch(listing({ seller: undefined }), s)).toBe(false);
  });

  it('minSellerRating keeps sellers at or above the floor', () => {
    const s = search({ minSellerRating: 4.8 });
    const rated = (rating: number) =>
      listing({ seller: { id: 's1', username: null, avatar: null, rating } });
    expect(listingMatchesSearch(rated(4.9), s)).toBe(true);
    expect(listingMatchesSearch(rated(4.8), s)).toBe(true);
    expect(listingMatchesSearch(rated(4.7), s)).toBe(false);
  });

  it('an absent rating floor never filters anything out', () => {
    const s = search({});
    expect(
      listingMatchesSearch(listing({ seller: { id: 's1', username: null, avatar: null, rating: 1 } }), s),
    ).toBe(true);
  });
});

describe('countNewSavedSearchMatches — badge baseline', () => {
  const matched = [
    listing({ id: 'old', createdAt: '2026-10-01T10:00:00.000Z' }),
    listing({ id: 'new', createdAt: '2026-10-05T10:00:00.000Z' }),
  ];

  it('counts only listings created after lastCheckedAt', () => {
    expect(
      countNewSavedSearchMatches(matched, {
        createdAt: '2026-09-01T00:00:00.000Z',
        lastCheckedAt: '2026-10-03T00:00:00.000Z',
      }),
    ).toBe(1);
  });

  it('falls back to the search createdAt when never checked — matches that existed at save time are not "new"', () => {
    expect(
      countNewSavedSearchMatches(matched, { createdAt: '2026-10-03T00:00:00.000Z' }),
    ).toBe(1);
  });

  it('counts everything when neither timestamp exists', () => {
    expect(countNewSavedSearchMatches(matched, {})).toBe(2);
  });

  it('never counts a listing that cannot prove it is new (no createdAt)', () => {
    expect(
      countNewSavedSearchMatches([listing({ createdAt: undefined })], {
        createdAt: '2026-10-03T00:00:00.000Z',
      }),
    ).toBe(0);
  });
});

describe('saved-search alert lifecycle — source contracts', () => {
  const hookSrc = readSrc('hooks/useSavedSearchAlerts.ts');
  const screenSrc = readSrc('screens/SavedSearchesScreen.tsx');

  it('passive evaluation never stamps lastCheckedAt (the self-erasing bug)', () => {
    // The old effect wrote `lastCheckedAt: now` on every evaluation; the
    // stamp then zeroed the very counts it had just produced. The only
    // writers now are open-the-search and mark-all-seen.
    expect(hookSrc).not.toContain('lastCheckedAt: now');
    expect(hookSrc).toContain('lastMatchCount: result.newMatches');
  });

  it('opening a saved search marks it checked (DEP-053 dot-clears-on-open)', () => {
    expect(screenSrc).toContain('updateSavedSearchMeta(search.id');
    expect(screenSrc).toContain('lastCheckedAt: new Date().toISOString()');
  });

  it('gates the empty state on the first hydrate instead of flashing it', () => {
    expect(screenSrc).toContain('hydrating');
    expect(screenSrc).toContain("accessibilityRole=\"progressbar\"");
  });

  it('keeps the unread dot on the browse saved-search icon (DEP-053)', () => {
    const headerSrc = readSrc('components/browse/BrowseHeader.tsx');
    expect(headerSrc).toContain('useSavedSearchAlerts');
    expect(headerSrc).toContain('SavedSearchAlertDot');
  });
});

describe('Account control truthfulness — source contracts', () => {
  const editSrc = readSrc('screens/EditProfileScreen.tsx');
  const controlSrc = readSrc('screens/AccountControlScreen.tsx');

  it('EditProfile no longer promises deactivate/delete for AccountControl', () => {
    // The row navigates to AccountControl, which has no deactivate or delete
    // action (deletion lives at the settings hub bottom; no /users/me/
    // deactivate endpoint exists). The old subtitle lied about both.
    expect(editSrc).not.toContain('Deactivate or delete your account');
    expect(editSrc).not.toContain('account control and deletion');
  });

  it('AccountControl is the security/data hub its settings subtitle claims', () => {
    // rows.accountControlSubtitle = "Security, sessions, password" — the
    // screen now routes to each owner surface so the promise is true.
    expect(controlSrc).toContain("navigate('ChangePassword')");
    expect(controlSrc).toContain("navigate('TwoFactorSetup')");
    expect(controlSrc).toContain("navigate('AccountSecurity')");
    expect(controlSrc).toContain("navigate('DataExport')");
    expect(controlSrc).toContain('requestMyDataExport');
  });
});
