/**
 * Saved searches must persist the FULL filter set they were saved with.
 *
 * The filter sheet gained two facets this campaign — "open to offers" and a
 * seller-rating floor — but the saved-search round-trip mapped filters field by
 * field, so both were silently dropped: the row was saved, the sheet said "Saved",
 * and replaying it (or the server's alert matcher) applied a wider search than the
 * buyer had chosen.
 *
 * This test covers the two halves the client owns: the write reaches the API with
 * both facets, and a server row hydrates back with them intact — including the
 * strict null-vs-absent distinction the rating floor relies on.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  upsert: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  setAlerts: vi.fn(),
}));

vi.mock('../services/savedSearchesApi', () => ({
  listSavedSearches: h.list,
  upsertSavedSearch: h.upsert,
  deleteSavedSearch: h.remove,
  setSavedSearchAlertsEnabled: h.setAlerts,
}));

import { useStore } from '../store/useStore';
import { setAccountScope } from '../lib/accountScope';

const remoteRow = (overrides: Record<string, unknown> = {}) => ({
  id: 'saved-1',
  query: 'wool coat',
  filters: {
    brands: ['Burberry'],
    sizes: [],
    condition: 'Any',
    sort: 'Recommended',
    minPrice: 20,
    maxPrice: 200,
    openToOffers: true,
    minSellerRating: 4.8,
  },
  alertsEnabled: true,
  lastNotifiedAt: null,
  createdAt: '2026-10-01T10:00:00.000Z',
  updatedAt: '2026-10-01T10:00:00.000Z',
  ...overrides,
});

describe('saved search filter round-trip', () => {
  beforeEach(() => {
    h.upsert.mockReset();
    h.list.mockReset();
    h.remove.mockReset();
    h.setAlerts.mockReset();
    h.upsert.mockImplementation(async () => remoteRow());
    h.list.mockResolvedValue([]);
    // Hydration is account-scoped (it refuses to adopt rows from the previous
    // account), so the test has to establish an owner before hydrating.
    setAccountScope('user-1');
    useStore.setState({ savedSearches: [] });
  });

  it('writes the offer and rating facets to the server', async () => {
    useStore.getState().addSavedSearch({
      query: 'wool coat',
      filters: {
        brands: ['Burberry'],
        sizes: [],
        condition: 'Any',
        sort: 'Recommended',
        minPrice: 20,
        maxPrice: 200,
        openToOffers: true,
        minSellerRating: 4.8,
      },
      alertsEnabled: true,
    });

    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledOnce());
    const payload = h.upsert.mock.calls[0][0];
    expect(payload.filters.openToOffers).toBe(true);
    expect(payload.filters.minSellerRating).toBe(4.8);
  });

  it('hydrates both facets back from the server row', async () => {
    h.list.mockResolvedValue([remoteRow()]);
    await useStore.getState().hydrateSavedSearches();

    const [saved] = useStore.getState().savedSearches;
    expect(saved.filters.openToOffers).toBe(true);
    expect(saved.filters.minSellerRating).toBe(4.8);
  });

  it('keeps an unfloored save unfloored instead of inventing a 0 floor', async () => {
    // 0 would mean "exclude every unrated seller" — a constraint the buyer never
    // set. Absence must survive as absence.
    h.list.mockResolvedValue([
      remoteRow({
        id: 'saved-2',
        filters: { brands: [], sizes: [], condition: 'Any', sort: 'Recommended', openToOffers: false },
      }),
    ]);
    await useStore.getState().hydrateSavedSearches();

    const [saved] = useStore.getState().savedSearches;
    expect(saved.filters.minSellerRating).toBeUndefined();
    expect(saved.filters.openToOffers).toBe(false);
  });
});
