import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';
import type { Listing } from '../domain';
import {
  liveAuctionMsRemaining,
  countLiveAuctions,
  filterLiveAuctionsSoonest,
  formatEndsInDuration,
  resolveSavedSignalKind,
} from '../components/saved/savedItemSignals';

// ── Pure signal derivations ─────────────────────────────────────────────────

const NOW = Date.parse('2026-10-14T12:00:00Z');
const iso = (ms: number) => new Date(NOW + ms).toISOString();

describe('savedItemSignals — liveAuctionMsRemaining', () => {
  it('returns null when auctionEndsAt is absent, empty, or unparseable', () => {
    expect(liveAuctionMsRemaining({}, NOW)).toBeNull();
    expect(liveAuctionMsRemaining({ auctionEndsAt: null }, NOW)).toBeNull();
    expect(liveAuctionMsRemaining({ auctionEndsAt: '' }, NOW)).toBeNull();
    expect(liveAuctionMsRemaining({ auctionEndsAt: 'not-a-date' }, NOW)).toBeNull();
  });

  it('returns null for ended auctions — never claims "ending soon" post-mortem', () => {
    expect(liveAuctionMsRemaining({ auctionEndsAt: iso(-1) }, NOW)).toBeNull();
    expect(liveAuctionMsRemaining({ auctionEndsAt: iso(-60_000) }, NOW)).toBeNull();
    expect(liveAuctionMsRemaining({ auctionEndsAt: iso(0) }, NOW)).toBeNull();
  });

  it('returns the remaining ms for genuinely live auctions', () => {
    expect(liveAuctionMsRemaining({ auctionEndsAt: iso(3_600_000) }, NOW)).toBe(3_600_000);
  });
});

describe('savedItemSignals — countLiveAuctions / filterLiveAuctionsSoonest', () => {
  const items = [
    { id: 'fixed', auctionEndsAt: null },
    { id: 'soon', auctionEndsAt: iso(30 * 60_000) },
    { id: 'later', auctionEndsAt: iso(2 * 3_600_000) },
    { id: 'ended', auctionEndsAt: iso(-5_000) },
  ];

  it('counts only items with a live auction clock', () => {
    expect(countLiveAuctions(items, NOW)).toBe(2);
  });

  it('filters to live auctions and orders soonest-first', () => {
    const result = filterLiveAuctionsSoonest(items, NOW);
    expect(result.map((i) => i.id)).toEqual(['soon', 'later']);
  });

  it('returns an empty list when no item carries the field — honest, not fabricated', () => {
    const noAuctions: Array<{ id: string; auctionEndsAt?: string | null }> = [
      { id: 'a' },
      { id: 'b' },
    ];
    expect(filterLiveAuctionsSoonest(noAuctions, NOW)).toEqual([]);
    expect(countLiveAuctions(noAuctions, NOW)).toBe(0);
  });
});

describe('savedItemSignals — formatEndsInDuration', () => {
  it('formats minutes under an hour', () => {
    expect(formatEndsInDuration(42 * 60_000)).toBe('42m');
  });

  it('floors sub-minute remainders to a truthful minimum of 1m', () => {
    expect(formatEndsInDuration(30_000)).toBe('1m');
  });

  it('formats hours with minutes under two days', () => {
    expect(formatEndsInDuration((5 * 60 + 12) * 60_000)).toBe('5h 12m');
  });

  it('formats day-scale remainders compactly', () => {
    expect(formatEndsInDuration((3 * 1440 + 4 * 60) * 60_000)).toBe('3d 4h');
    expect(formatEndsInDuration(2 * 1440 * 60_000)).toBe('2d');
  });
});

describe('savedItemSignals — resolveSavedSignalKind', () => {
  it('never claims a signal on sold items (sold scrim owns that state)', () => {
    expect(
      resolveSavedSignalKind(
        { isSold: true, status: 'sold', auctionEndsAt: iso(3_600_000) },
        NOW,
      ),
    ).toBeNull();
  });

  it('prefers a live auction clock over a hold', () => {
    expect(
      resolveSavedSignalKind(
        { status: 'paused', holdSource: 'checkout_reservation', auctionEndsAt: iso(3_600_000) },
        NOW,
      ),
    ).toBe('endingSoon');
  });

  it('claims "Reserved" only from the checkout provenance that earns it', () => {
    expect(
      resolveSavedSignalKind({ status: 'paused', holdSource: 'checkout_reservation' }, NOW),
    ).toBe('reserved');
    // A status spelling no migration admits cannot produce the claim on its own.
    expect(resolveSavedSignalKind({ status: 'reserved' }, NOW)).toBeNull();
    // Every other pause is honestly "paused" — the app may not invent a reason for it.
    for (const holdSource of ['seller', 'auction', 'coown_asset', null] as const) {
      expect(resolveSavedSignalKind({ status: 'paused', holdSource }, NOW)).toBe('paused');
    }
    // A provenance on a row that is not paused is not a hold.
    expect(resolveSavedSignalKind({ status: 'active', holdSource: 'checkout_reservation' }, NOW))
      .toBeNull();
  });

  it('returns null for ordinary active items — no invented badges', () => {
    expect(resolveSavedSignalKind({ status: 'active' }, NOW)).toBeNull();
    expect(resolveSavedSignalKind({}, NOW)).toBeNull();
    expect(resolveSavedSignalKind({ status: 'draft' }, NOW)).toBeNull();
  });
});

// ── useClosetData — saved-list truthfulness ─────────────────────────────────
//
// The saved surface's honesty contract:
//  - a failed hydrate with no cached items is an ERROR state, not "empty";
//  - a failed hydrate with cached items keeps the last-good copy visible
//    and flags the failure so the banner can say "couldn't refresh";
//  - `savedListsLoaded` gates the empty state so the first fetch renders
//    the skeleton rather than flashing a false "No saved products yet".

const harness = vi.hoisted(() => ({
  storeState: {
    wishlist: [] as string[],
    wishlistIntents: [] as Array<{ id: string; listingId: string; present: boolean; conflict?: boolean }>,
    savedProducts: [] as string[],
    getSavedProductRevision: vi.fn(() => 0),
    commitSavedProductsFromHydration: vi.fn((itemIds: string[]) => {
      harness.storeState.savedProducts = itemIds;
      return true;
    }),
    currentUser: null as { id: string } | null,
    isAuthenticated: false,
    hydrateWishlist: vi.fn(async (): Promise<{ itemIds: string[]; items: Listing[] }> => ({ itemIds: [], items: [] })),
    hydrateSavedLists: vi.fn(async (): Promise<{ saved: { itemIds: string[]; items: Listing[] }; wishlist: { itemIds: string[]; items: Listing[] } } | undefined> => undefined),
    syncWishlistChanges: vi.fn(async (_includeConflicts?: boolean): Promise<void> => undefined),
    dismissWishlistConflicts: vi.fn(),
    collections: [] as Array<{ id: string; name: string; itemIds: string[] }>,
    outfits: [] as Array<{ id: string; name: string; itemIds: string[] }>,
    loadCollectionsFromApi: vi.fn(async () => undefined),
  },
  backendData: {
    listings: [] as Listing[],
    isSyncing: false,
    lastError: null as string | null,
    refreshListings: vi.fn(async () => undefined),
    hasMore: false,
    isLoadingMore: false,
    loadMoreListings: vi.fn(async () => undefined),
    source: 'api' as const,
  },
}));

vi.mock('../store/useStore', () => {
  const useStore = Object.assign(
    (selector: (s: typeof harness.storeState) => unknown) => selector(harness.storeState),
    {
      setState: (partial: Partial<typeof harness.storeState>) => {
        Object.assign(harness.storeState, partial);
      },
      getState: () => harness.storeState,
    },
  );
  return { useStore };
});

vi.mock('../context/BackendDataContext', () => ({
  useBackendData: () => harness.backendData,
}));

vi.mock('../services/savedListsApi', () => ({
  fetchSavedList: vi.fn(),
  setSavedListItem: vi.fn(),
}));
import { fetchSavedList } from '../services/savedListsApi';
import { getAccountScope, setAccountScope } from '../lib/accountScope';
import { useClosetData } from '../hooks/closet/useClosetData';

const mockedFetchSavedList = vi.mocked(fetchSavedList);
const mockedHydrateWishlist = vi.mocked(harness.storeState.hydrateWishlist);

const makeListing = (id: string, extra: Partial<Listing> = {}): Listing =>
  ({
    id,
    sellerId: `seller-${id}`,
    title: `Listing ${id}`,
    price: 100,
    images: [],
    ...extra,
  }) as unknown as Listing;

const savedListResult = (items: Listing[]) => ({
  itemIds: items.map((l) => l.id),
  items,
});

type HookResult = ReturnType<typeof useClosetData>;

let latest: HookResult;
const Probe = (props: Parameters<typeof useClosetData>[0]) => {
  latest = useClosetData(props);
  return null;
};

const defaultParams = {
  activeTab: 'SAVED' as const,
  searchQuery: '',
  sortBy: 'Default' as const,
  showPriceDropsOnly: false,
  endingSoonOnly: false,
  activeBrand: null,
};

const mount = async (
  props: Parameters<typeof useClosetData>[0] = defaultParams,
) => {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<Probe {...props} />);
  });
  return renderer;
};

const resetHarness = () => {
  vi.clearAllMocks();
  harness.storeState.wishlist = [];
  harness.storeState.wishlistIntents = [];
  harness.storeState.savedProducts = [];
  harness.storeState.getSavedProductRevision.mockReturnValue(0);
  harness.storeState.commitSavedProductsFromHydration.mockClear();
  harness.storeState.currentUser = null;
  harness.storeState.isAuthenticated = false;
  harness.storeState.hydrateSavedLists.mockReset();
  harness.storeState.hydrateSavedLists.mockResolvedValue(undefined);
  setAccountScope(null);
  harness.storeState.collections = [];
  harness.storeState.outfits = [];
  harness.backendData.listings = [];
  harness.backendData.lastError = null;
};

describe('useClosetData — saved-list sync truthfulness', () => {
  beforeEach(resetHarness);

  it('flags an error (not "empty") when the saved hydrate fails with nothing cached', async () => {
    mockedFetchSavedList.mockRejectedValue(new Error('network down'));

    await mount();

    expect(latest.savedListsLoaded).toBe(true);
    expect(latest.savedListsError).toBe(true);
    expect(latest.filteredSaved).toEqual([]);
    expect(latest.filteredWishlist).toEqual([]);
  });

  it('hydrates items and clears the error flag on success', async () => {
    mockedFetchSavedList.mockResolvedValue(savedListResult([makeListing('s1'), makeListing('s2')]));
    mockedHydrateWishlist.mockImplementationOnce(async () => {
      const result = savedListResult([makeListing('w1')]);
      harness.storeState.wishlist = result.itemIds;
      return result;
    });

    await mount();

    expect(latest.savedListsError).toBe(false);
    expect(latest.savedItems.map((l) => l.id)).toEqual(['s1', 's2']);
    expect(latest.wishlistItems.map((l) => l.id)).toEqual(['w1']);
    expect(harness.storeState.savedProducts).toEqual(['s1', 's2']);
    expect(harness.storeState.wishlist).toEqual(['w1']);
    expect(mockedHydrateWishlist).toHaveBeenCalledOnce();
    expect(mockedFetchSavedList).toHaveBeenCalledWith('saved', getAccountScope());
  });

  it('keeps the last-good hydrated copy visible when a refresh fails', async () => {
    mockedFetchSavedList.mockImplementation(async (list) =>
      list === 'saved' ? savedListResult([makeListing('s1')]) : savedListResult([]),
    );

    await mount();
    expect(latest.savedItems.map((l) => l.id)).toEqual(['s1']);
    expect(latest.savedListsError).toBe(false);

    // Next refresh fails — the stale copy must stay on screen, flagged.
    mockedFetchSavedList.mockRejectedValue(new Error('offline'));
    await act(async () => {
      await latest.handleRefresh();
    });

    expect(latest.savedListsError).toBe(true);
    expect(latest.savedItems.map((l) => l.id)).toEqual(['s1']);
  });

  it('does not apply a saved-list response after the account scope changes', async () => {
    setAccountScope('account-a');
    harness.storeState.currentUser = { id: 'account-a' };
    harness.storeState.isAuthenticated = true;
    let resolveWishlist!: (value: ReturnType<typeof savedListResult>) => void;
    const pendingWishlist = new Promise<ReturnType<typeof savedListResult>>((resolve) => { resolveWishlist = resolve; });
    mockedHydrateWishlist.mockReturnValueOnce(pendingWishlist);
    mockedFetchSavedList.mockResolvedValue(savedListResult([makeListing('saved-a')]));

    await act(async () => { TestRenderer.create(<Probe {...defaultParams} />); });
    setAccountScope('account-b');
    resolveWishlist(savedListResult([makeListing('wishlist-a')]));
    await act(async () => { await pendingWishlist; });

    expect(latest.wishlistItems).toEqual([]);
    expect(latest.savedItems).toEqual([]);
    expect(harness.storeState.savedProducts).toEqual([]);
  });

  it('keeps local saves when account reconciliation fails during mount and retries through the same owner', async () => {
    setAccountScope('account-a');
    harness.storeState.currentUser = { id: 'account-a' };
    harness.storeState.isAuthenticated = true;
    harness.storeState.savedProducts = ['local-only'];
    harness.storeState.hydrateSavedLists.mockRejectedValueOnce(new Error('adoption not confirmed'));

    await mount();

    expect(latest.savedListsError).toBe(true);
    expect(harness.storeState.savedProducts).toEqual(['local-only']);
    expect(mockedFetchSavedList).not.toHaveBeenCalled();

    harness.storeState.hydrateSavedLists.mockResolvedValueOnce({
      saved: savedListResult([makeListing('local-only')]),
      wishlist: savedListResult([]),
    });
    await act(async () => { await latest.handleRefresh(); });

    expect(latest.savedListsError).toBe(false);
    expect(latest.savedItems.map((item) => item.id)).toEqual(['local-only']);
    expect(harness.storeState.savedProducts).toEqual(['local-only']);
    expect(harness.storeState.hydrateSavedLists).toHaveBeenCalledTimes(2);
  });

  it('does not overwrite a save made while authenticated list reconciliation is in flight', async () => {
    setAccountScope('account-a');
    harness.storeState.currentUser = { id: 'account-a' };
    harness.storeState.isAuthenticated = true;
    let resolveReconcile!: (value: { saved: { itemIds: string[]; items: Listing[] }; wishlist: { itemIds: string[]; items: Listing[] } }) => void;
    harness.storeState.hydrateSavedLists.mockReturnValueOnce(new Promise((resolve) => { resolveReconcile = resolve; }));

    await act(async () => { TestRenderer.create(<Probe {...defaultParams} />); });
    harness.storeState.savedProducts = ['new-save'];
    resolveReconcile({ saved: savedListResult([makeListing('old-server-item')]), wishlist: savedListResult([]) });
    await act(async () => { await Promise.resolve(); });

    expect(harness.storeState.savedProducts).toEqual(['new-save']);
    expect(latest.savedItems).toEqual([]);
  });

  it('serializes wishlist retry actions and forwards the explicit conflict choice', async () => {
    harness.storeState.wishlistIntents = [{ id: 'intent-1', listingId: 'w1', present: true, conflict: true }];
    let resolveSync!: () => void;
    const pendingSync = new Promise<void>((resolve) => { resolveSync = resolve; });
    harness.storeState.syncWishlistChanges.mockReturnValueOnce(pendingSync);
    await mount({ ...defaultParams, activeTab: 'WISHLIST' });

    let first!: Promise<void>;
    await act(async () => {
      first = latest.syncWishlistChanges(true);
      await Promise.resolve();
    });
    expect(latest.wishlistSyncing).toBe(true);
    await latest.syncWishlistChanges(false);
    expect(harness.storeState.syncWishlistChanges).toHaveBeenCalledTimes(1);
    expect(harness.storeState.syncWishlistChanges).toHaveBeenCalledWith(true);
    resolveSync();
    await act(async () => { await first; });
    expect(latest.wishlistSyncing).toBe(false);
  });

  it('exposes the explicit keep-current conflict resolution action', async () => {
    await mount({ ...defaultParams, activeTab: 'WISHLIST' });
    latest.dismissWishlistConflicts();
    expect(harness.storeState.dismissWishlistConflicts).toHaveBeenCalledOnce();
  });
});

describe('useClosetData — ending-soon segment', () => {
  beforeEach(resetHarness);

  it('counts only items carrying a live auctionEndsAt', async () => {
    const soon = new Date(Date.now() + 30 * 60_000).toISOString();
    const later = new Date(Date.now() + 2 * 3_600_000).toISOString();
    const ended = new Date(Date.now() - 60_000).toISOString();
    mockedFetchSavedList.mockImplementation(async (list) =>
      list === 'saved'
        ? savedListResult([
            makeListing('fixed'),
            makeListing('auction-ended', { auctionEndsAt: ended }),
            makeListing('auction-later', { auctionEndsAt: later }),
            makeListing('auction-soon', { auctionEndsAt: soon }),
          ])
        : savedListResult([]),
    );

    await mount();

    expect(latest.savedEndingSoonCount).toBe(2);
    expect(latest.wishlistEndingSoonCount).toBe(0);
  });

  it('narrows the grid to live auctions soonest-first when endingSoonOnly is set', async () => {
    const soon = new Date(Date.now() + 30 * 60_000).toISOString();
    const later = new Date(Date.now() + 2 * 3_600_000).toISOString();
    mockedFetchSavedList.mockImplementation(async (list) =>
      list === 'saved'
        ? savedListResult([
            makeListing('fixed'),
            makeListing('auction-later', { auctionEndsAt: later }),
            makeListing('auction-soon', { auctionEndsAt: soon }),
          ])
        : savedListResult([]),
    );

    await mount({ ...defaultParams, endingSoonOnly: true });

    expect(latest.filteredSaved.map((l) => l.id)).toEqual([
      'auction-soon',
      'auction-later',
    ]);
  });
});
