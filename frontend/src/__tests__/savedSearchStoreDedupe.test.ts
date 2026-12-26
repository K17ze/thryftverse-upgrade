/**
 * Store-level saved-search dedupe — the bug this campaign fixed.
 *
 * `addSavedSearch` used to dedupe on the query alone, so saving "nike" with
 * size M and then "nike" with size L collapsed into ONE row: the second save
 * overwrote the first row's filters, destroying the first alert while the
 * search surfaces' full-selection "is saved" check still reported the M
 * variant unsaved. savedSearchIdentity.test.ts pins the identity functions;
 * this file pins the store behaviour they feed — the actual regression
 * surface a user hits.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  upsert: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  setAlerts: vi.fn(),
  setPin: vi.fn(),
}));

vi.mock('../services/savedSearchesApi', () => ({
  listSavedSearches: h.list,
  upsertSavedSearch: h.upsert,
  deleteSavedSearch: h.remove,
  setSavedSearchAlertsEnabled: h.setAlerts,
  setSavedSearchPinned: h.setPin,
}));

import { useStore } from '../store/useStore';
import { useOfflineQueue } from '../lib/offlineQueue';
import { setAccountScope } from '../lib/accountScope';

const baseFilters = {
  brands: ['Nike'],
  sizes: ['M'],
  condition: 'Any' as const,
  sort: 'Recommended' as const,
};

function savedSearch(overrides: Record<string, unknown> = {}) {
  return {
    query: 'nike',
    filters: { ...baseFilters },
    alertsEnabled: true,
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

describe('useStore.addSavedSearch — full-selection dedupe', () => {
  beforeEach(() => {
    h.upsert.mockReset();
    h.list.mockReset();
    h.remove.mockReset();
    h.setAlerts.mockReset();
    h.setPin.mockReset();
    // Echo the caller's id back — the store adopts remote.id only when the
    // server resolves a different canonical row, which is not what these
    // cases exercise.
    h.upsert.mockImplementation(async (input: { id?: string; query: string; filters?: Record<string, unknown>; alertsEnabled?: boolean }) => ({
      id: input.id ?? 'remote-generated',
      query: input.query,
      filters: input.filters ?? {},
      alertsEnabled: input.alertsEnabled ?? true,
      lastNotifiedAt: null,
      createdAt: '2026-10-30T00:00:00.000Z',
      updatedAt: '2026-10-30T00:00:00.000Z',
    }));
    h.list.mockResolvedValue([]);
    setAccountScope('user-1');
    useOfflineQueue.setState({ queue: [], deadLetterQueue: [], isProcessing: false, activeOwnerId: 'user-1' });
    useStore.setState({ savedSearches: [] });
  });

  it('keeps facet variants as separate rows — "nike"·M and "nike"·L are different searches', () => {
    useStore.getState().addSavedSearch(savedSearch());
    useStore.getState().addSavedSearch(
      savedSearch({ filters: { ...baseFilters, sizes: ['L'] } }),
    );

    const searches = useStore.getState().savedSearches;
    expect(searches).toHaveLength(2);
    expect(searches.map((s) => s.filters.sizes)).toEqual([['L'], ['M']]);
    expect(new Set(searches.map((s) => s.id)).size).toBe(2);
  });

  it('the offer and rating facets count toward identity — they are not dedupe-invisible', () => {
    useStore.getState().addSavedSearch(savedSearch());
    useStore.getState().addSavedSearch(
      savedSearch({ filters: { ...baseFilters, openToOffers: true } }),
    );
    useStore.getState().addSavedSearch(
      savedSearch({ filters: { ...baseFilters, minSellerRating: 4.8 } }),
    );

    // Query-only dedupe would have collapsed all three into one row and
    // destroyed two alerts; the full-selection signature keeps them apart.
    const searches = useStore.getState().savedSearches;
    expect(searches).toHaveLength(3);
    expect(searches.map((s) => s.filters.openToOffers ?? false)).toContain(true);
    expect(searches.map((s) => s.filters.minSellerRating ?? null)).toContain(4.8);
  });

  it('a repeat save of the same query+filters updates in place rather than appending', () => {
    useStore.getState().addSavedSearch(savedSearch({ alertsEnabled: false }));
    const [first] = useStore.getState().savedSearches;

    useStore.getState().addSavedSearch(savedSearch({ alertsEnabled: true }));

    const searches = useStore.getState().savedSearches;
    expect(searches).toHaveLength(1);
    expect(searches[0].id).toBe(first.id);
    expect(searches[0].createdAt).toBe(first.createdAt);
    expect(searches[0].alertsEnabled).toBe(true);
  });

  it('query normalization folds case and whitespace into the same search', () => {
    useStore.getState().addSavedSearch(savedSearch({ query: '  NIKE Air ' }));
    useStore.getState().addSavedSearch(savedSearch({ query: 'nike air' }));

    expect(useStore.getState().savedSearches).toHaveLength(1);
  });

  it('facet array order is not identity — ["Nike","Adidas"] equals ["Adidas","Nike"]', () => {
    useStore.getState().addSavedSearch(
      savedSearch({ filters: { ...baseFilters, brands: ['Nike', 'Adidas'] } }),
    );
    useStore.getState().addSavedSearch(
      savedSearch({ filters: { ...baseFilters, brands: ['Adidas', 'Nike'] } }),
    );

    expect(useStore.getState().savedSearches).toHaveLength(1);
  });

  it('absent facets equal explicit defaults — sparse and fully-specified filters dedupe', () => {
    useStore.getState().addSavedSearch(
      savedSearch({ filters: { brands: ['Nike'], sizes: ['M'], condition: 'Any', sort: 'Recommended' } }),
    );
    useStore.getState().addSavedSearch(
      savedSearch({
        filters: {
          brands: ['Nike'],
          sizes: ['M'],
          condition: 'Any',
          sort: 'Recommended',
          minPrice: null,
          maxPrice: null,
          category: null,
          openToOffers: false,
          minSellerRating: null,
        } as never,
      }),
    );

    expect(useStore.getState().savedSearches).toHaveLength(1);
  });

  it('the same filters under a different query stay separate searches', () => {
    useStore.getState().addSavedSearch(savedSearch({ query: 'nike' }));
    useStore.getState().addSavedSearch(savedSearch({ query: 'adidas' }));

    expect(useStore.getState().savedSearches).toHaveLength(2);
  });

  it('a dedupe hit syncs the existing row id to the server — never mints a duplicate remote row', async () => {
    useStore.getState().addSavedSearch(savedSearch());
    const [first] = useStore.getState().savedSearches;
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledTimes(1));
    h.upsert.mockClear();

    useStore.getState().addSavedSearch(savedSearch({ alertsEnabled: false }));
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledTimes(1));

    expect(h.upsert).toHaveBeenCalledTimes(1);
    expect(h.upsert.mock.calls[0][0].id).toBe(first.id);
    expect(h.upsert.mock.calls[0][0].query).toBe('nike');
    expect(h.upsert.mock.calls[0][0].filters.sizes).toEqual(['M']);
  });

  it('keeps and backfills an offline facet variant when the same query already exists remotely', async () => {
    const local = { ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z' };
    useStore.setState({ savedSearches: [local] });
    h.list.mockResolvedValueOnce([{
      id: 'remote-l', query: 'NIKE', filters: { ...baseFilters, sizes: ['L'] },
      alertsEnabled: true, createdAt: '2026-10-02T00:00:00Z',
    }]);

    await useStore.getState().hydrateSavedSearches();

    expect(useStore.getState().savedSearches.map((s) => s.filters.sizes)).toEqual([['L'], ['M']]);
    expect(h.upsert).toHaveBeenCalledOnce();
    expect(h.upsert).toHaveBeenCalledWith(expect.objectContaining({ id: 'local-m', filters: expect.objectContaining({ sizes: ['M'] }) }));
  });

  it('merges the same full selection from another device and retains local read metadata', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z',
      lastCheckedAt: '2026-11-01T00:00:00Z', lastMatchCount: 3,
    }] });
    const listResponse = deferred<unknown[]>();
    h.list.mockReturnValueOnce(listResponse.promise);
    const hydration = useStore.getState().hydrateSavedSearches();
    useStore.getState().updateSavedSearchMeta('local-m', {
      lastCheckedAt: '2026-11-03T00:00:00Z', lastMatchCount: 5,
    });
    listResponse.resolve([{
      id: 'remote-m', query: ' NIKE ', filters: { ...baseFilters },
      alertsEnabled: true, createdAt: '2026-10-02T00:00:00Z',
    }]);
    await hydration;

    expect(useStore.getState().savedSearches).toHaveLength(1);
    expect(useStore.getState().savedSearches[0]).toMatchObject({
      id: 'remote-m', lastCheckedAt: '2026-11-03T00:00:00Z', lastMatchCount: 5,
    });
    expect(h.upsert).not.toHaveBeenCalled();
  });

  it('does not let an older hydration overwrite a completed alert toggle', async () => {
    const listResponse = deferred<unknown[]>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.list.mockReturnValueOnce(listResponse.promise);
    h.setAlerts.mockResolvedValueOnce({});

    const hydration = useStore.getState().hydrateSavedSearches();
    await useStore.getState().toggleSavedSearchAlerts('remote-m');
    listResponse.resolve([{
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-10-01T00:00:00Z',
    }]);
    await hydration;

    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(false);
  });

  it('ignores hydration started after an optimistic toggle but before its response', async () => {
    const mutationResponse = deferred<unknown>();
    const listResponse = deferred<unknown[]>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.setAlerts.mockReturnValueOnce(mutationResponse.promise);
    h.list.mockReturnValueOnce(listResponse.promise);

    const toggle = useStore.getState().toggleSavedSearchAlerts('remote-m');
    const hydration = useStore.getState().hydrateSavedSearches();
    listResponse.resolve([{
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-10-01T00:00:00Z',
    }]);
    await hydration;
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(false);

    mutationResponse.resolve({});
    await toggle;
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(false);
  });

  it('does not resurrect a search deleted while hydration is in flight', async () => {
    const listResponse = deferred<unknown[]>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z',
    }] });
    h.list.mockReturnValueOnce(listResponse.promise);
    h.remove.mockResolvedValueOnce(undefined);

    const hydration = useStore.getState().hydrateSavedSearches();
    await useStore.getState().removeSavedSearch('remote-m');
    listResponse.resolve([{
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-10-01T00:00:00Z',
    }]);
    await hydration;

    expect(useStore.getState().savedSearches).toEqual([]);
  });

  it('ignores hydration started after optimistic delete but before its response', async () => {
    const mutationResponse = deferred<void>();
    const listResponse = deferred<unknown[]>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z',
    }] });
    h.remove.mockReturnValueOnce(mutationResponse.promise);
    h.list.mockReturnValueOnce(listResponse.promise);

    const removal = useStore.getState().removeSavedSearch('remote-m');
    const hydration = useStore.getState().hydrateSavedSearches();
    listResponse.resolve([{
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-10-01T00:00:00Z',
    }]);
    await hydration;
    expect(useStore.getState().savedSearches).toEqual([]);

    mutationResponse.resolve();
    await removal;
    expect(useStore.getState().savedSearches).toEqual([]);
  });

  it('releases the pending gate after a failed toggle rollback', async () => {
    const mutationResponse = deferred<unknown>();
    const staleListResponse = deferred<unknown[]>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.setAlerts.mockReturnValueOnce(mutationResponse.promise);
    h.list.mockReturnValueOnce(staleListResponse.promise).mockResolvedValueOnce([{
      id: 'remote-m', query: 'nike refreshed', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-10-01T00:00:00Z',
    }]);

    const toggle = useStore.getState().toggleSavedSearchAlerts('remote-m');
    const staleHydration = useStore.getState().hydrateSavedSearches();
    staleListResponse.resolve([{
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-10-01T00:00:00Z',
    }]);
    await staleHydration;
    mutationResponse.reject(new Error('network unavailable'));
    await expect(toggle).rejects.toThrow('network unavailable');
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(true);

    await useStore.getState().hydrateSavedSearches();
    expect(useStore.getState().savedSearches[0].query).toBe('nike refreshed');
  });

  it('adopts the server canonical ID returned while backfilling a local search', async () => {
    const backfill = deferred<{
      id: string; query: string; filters: Record<string, unknown>; alertsEnabled: boolean;
      lastNotifiedAt: null; createdAt: string; updatedAt: string;
    }>();
    const local = {
      ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z',
      lastCheckedAt: '2026-11-01T00:00:00Z', lastMatchCount: 2,
    };
    useStore.setState({ savedSearches: [local] });
    h.list.mockResolvedValueOnce([{
      id: 'remote-l', query: 'nike', filters: { ...baseFilters, sizes: ['L'] },
      alertsEnabled: true, createdAt: '2026-10-02T00:00:00Z',
    }]);
    h.upsert.mockReturnValueOnce(backfill.promise);

    const hydration = useStore.getState().hydrateSavedSearches();
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledOnce());
    backfill.resolve({
      id: 'canonical-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    await hydration;

    const adopted = useStore.getState().savedSearches.find((search) => search.filters.sizes[0] === 'M');
    expect(adopted).toMatchObject({
      id: 'canonical-m', lastCheckedAt: '2026-11-01T00:00:00Z', lastMatchCount: 2,
    });
  });

  it('keeps a newer local alert toggle when a backfill response arrives late', async () => {
    const backfill = deferred<{
      id: string; query: string; filters: Record<string, unknown>; alertsEnabled: boolean;
      lastNotifiedAt: null; createdAt: string; updatedAt: string;
    }>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.list.mockResolvedValueOnce([{
      id: 'remote-l', query: 'nike', filters: { ...baseFilters, sizes: ['L'] },
      alertsEnabled: true, createdAt: '2026-10-02T00:00:00Z',
    }]);
    h.upsert.mockReturnValueOnce(backfill.promise);
    h.setAlerts.mockResolvedValueOnce({});

    const hydration = useStore.getState().hydrateSavedSearches();
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledOnce());
    const toggle = useStore.getState().toggleSavedSearchAlerts('local-m');
    backfill.resolve({
      id: 'canonical-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    await Promise.all([hydration, toggle]);

    expect(h.upsert).toHaveBeenCalledOnce();
    expect(useStore.getState().savedSearches.find((search) => search.filters.sizes[0] === 'M')).toMatchObject({
      id: 'local-m', alertsEnabled: false,
    });
  });

  it('serializes same-search toggles in request order so the last intent commits last', async () => {
    const firstResponse = deferred<{
      id: string; query: string; filters: Record<string, unknown>; alertsEnabled: boolean;
      lastNotifiedAt: null; createdAt: string; updatedAt: string;
    }>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.setAlerts.mockReturnValueOnce(firstResponse.promise).mockResolvedValueOnce({ id: 'remote-m' });

    const first = useStore.getState().toggleSavedSearchAlerts('remote-m');
    const second = useStore.getState().toggleSavedSearchAlerts('remote-m');
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(true);
    await vi.waitFor(() => expect(h.setAlerts).toHaveBeenCalledTimes(1));
    expect(h.setAlerts).toHaveBeenCalledTimes(1);
    expect(h.setAlerts).toHaveBeenNthCalledWith(1, 'remote-m', false);

    firstResponse.resolve({
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: false,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    await Promise.all([first, second]);
    expect(h.setAlerts).toHaveBeenCalledTimes(2);
    expect(h.setAlerts).toHaveBeenNthCalledWith(2, 'remote-m', true);
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(true);
  });

  it('does not send a queued same-search write after the account changes', async () => {
    const firstResponse = deferred<{
      id: string; query: string; filters: Record<string, unknown>; alertsEnabled: boolean;
      lastNotifiedAt: null; createdAt: string; updatedAt: string;
    }>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.setAlerts.mockReturnValueOnce(firstResponse.promise).mockResolvedValueOnce({ id: 'remote-m' });

    const first = useStore.getState().toggleSavedSearchAlerts('remote-m');
    const queued = useStore.getState().toggleSavedSearchAlerts('remote-m');
    await vi.waitFor(() => expect(h.setAlerts).toHaveBeenCalledTimes(1));
    setAccountScope('user-2');
    firstResponse.resolve({
      id: 'remote-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: false,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });

    await Promise.allSettled([first, queued]);
    expect(h.setAlerts).toHaveBeenCalledTimes(1);
    expect(h.setAlerts).toHaveBeenCalledWith('remote-m', false);
  });

  it('does not roll back a failed toggle over a later save intent', async () => {
    const toggleResponse = deferred<unknown>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.setAlerts.mockReturnValueOnce(toggleResponse.promise);

    const toggle = useStore.getState().toggleSavedSearchAlerts('remote-m');
    useStore.getState().addSavedSearch(savedSearch({ alertsEnabled: true }));
    toggleResponse.reject(new Error('toggle failed'));
    await expect(toggle).rejects.toThrow('toggle failed');
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledOnce());

    expect(useStore.getState().savedSearches).toHaveLength(1);
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(true);
  });

  it('uses the pre-save confirmed value when a failed save is followed by a failed toggle', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.upsert.mockRejectedValueOnce(new Error('save failed'));
    h.setAlerts.mockRejectedValueOnce(new Error('toggle failed'));

    useStore.getState().addSavedSearch(savedSearch({ alertsEnabled: false }));
    const toggle = useStore.getState().toggleSavedSearchAlerts('remote-m');
    await expect(toggle).rejects.toThrow('toggle failed');

    expect(h.upsert).toHaveBeenCalledOnce();
    expect(h.setAlerts).toHaveBeenCalledWith('remote-m', true);
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(true);
  });

  it('does not restore a deleted row over a later same-search re-save when delete fails', async () => {
    const deleteResponse = deferred<void>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.remove.mockReturnValueOnce(deleteResponse.promise);

    const removal = useStore.getState().removeSavedSearch('remote-m');
    useStore.getState().addSavedSearch(savedSearch());
    deleteResponse.reject(new Error('delete failed'));
    await expect(removal).rejects.toThrow('delete failed');
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledOnce());

    expect(useStore.getState().savedSearches).toHaveLength(1);
    expect(useStore.getState().savedSearches[0].query).toBe('nike');
  });

  it('rolls back two failed queued toggles to the last confirmed server value', async () => {
    const firstResponse = deferred<unknown>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.setAlerts.mockReturnValueOnce(firstResponse.promise)
      .mockRejectedValueOnce(new Error('second toggle failed'));

    const first = useStore.getState().toggleSavedSearchAlerts('remote-m');
    const second = useStore.getState().toggleSavedSearchAlerts('remote-m');
    firstResponse.reject(new Error('first toggle failed'));
    await Promise.allSettled([first, second]);

    expect(h.setAlerts).toHaveBeenCalledTimes(2);
    expect(useStore.getState().savedSearches[0].alertsEnabled).toBe(true);
  });

  it('uses the adopted canonical ID and rolls back by search identity', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: true,
    }] });
    h.upsert.mockResolvedValueOnce({
      id: 'canonical-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    useStore.getState().addSavedSearch(savedSearch());
    await vi.waitFor(() => expect(useStore.getState().savedSearches[0].id).toBe('canonical-m'));
    h.setAlerts.mockRejectedValueOnce(new Error('toggle failed'));

    await expect(useStore.getState().toggleSavedSearchAlerts('canonical-m')).rejects.toThrow('toggle failed');

    expect(h.setAlerts).toHaveBeenCalledWith('canonical-m', false);
    expect(useStore.getState().savedSearches[0]).toMatchObject({ id: 'canonical-m', alertsEnabled: true });
  });

  it('uses the latest hydrated server alert value when a later toggle fails', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z', alertsEnabled: false,
    }] });
    h.setAlerts.mockResolvedValueOnce({
      id: 'canonical-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    await useStore.getState().toggleSavedSearchAlerts('local-m');
    h.list.mockResolvedValueOnce([{
      id: 'canonical-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: false,
      createdAt: '2026-10-01T00:00:00Z',
    }]);
    await useStore.getState().hydrateSavedSearches();
    h.setAlerts.mockRejectedValueOnce(new Error('toggle failed'));

    await expect(useStore.getState().toggleSavedSearchAlerts('canonical-m')).rejects.toThrow('toggle failed');

    expect(h.setAlerts).toHaveBeenCalledWith('canonical-m', true);
    expect(useStore.getState().savedSearches[0]).toMatchObject({ id: 'canonical-m', alertsEnabled: false });
  });

  it('orders delete after an already-sent backfill and deletes its canonical server ID', async () => {
    const backfill = deferred<{
      id: string; query: string; filters: Record<string, unknown>; alertsEnabled: boolean;
      lastNotifiedAt: null; createdAt: string; updatedAt: string;
    }>();
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'local-m', createdAt: '2026-10-01T00:00:00Z',
    }] });
    h.list.mockResolvedValueOnce([{
      id: 'remote-l', query: 'nike', filters: { ...baseFilters, sizes: ['L'] },
      alertsEnabled: true, createdAt: '2026-10-02T00:00:00Z',
    }]);
    h.upsert.mockReturnValueOnce(backfill.promise);
    h.remove.mockResolvedValueOnce(undefined);

    const hydration = useStore.getState().hydrateSavedSearches();
    await vi.waitFor(() => expect(h.upsert).toHaveBeenCalledOnce());
    const removal = useStore.getState().removeSavedSearch('local-m');
    expect(h.remove).not.toHaveBeenCalled();
    backfill.resolve({
      id: 'canonical-m', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      lastNotifiedAt: null, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z',
    });
    await Promise.all([hydration, removal]);

    expect(h.upsert).toHaveBeenCalledOnce();
    expect(h.remove).toHaveBeenCalledOnce();
    expect(h.remove).toHaveBeenCalledWith('canonical-m');
    expect(useStore.getState().savedSearches.map((search) => search.id)).toEqual(['remote-l']);
  });

  it('ignores an older response when a newer hydration has already completed', async () => {
    const olderResponse = deferred<unknown[]>();
    h.list.mockReturnValueOnce(olderResponse.promise).mockResolvedValueOnce([{
      id: 'remote-new', query: 'adidas', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-11-02T00:00:00Z',
    }]);

    const olderHydration = useStore.getState().hydrateSavedSearches();
    await useStore.getState().hydrateSavedSearches();
    olderResponse.resolve([{
      id: 'remote-old', query: 'nike', filters: { ...baseFilters }, alertsEnabled: true,
      createdAt: '2026-11-01T00:00:00Z',
    }]);
    await olderHydration;

    expect(useStore.getState().savedSearches.map((search) => search.id)).toEqual(['remote-new']);
  });

  it('retains server plural, alias and future facets and distinguishes plural facet variants', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch({ filters: {
        ...baseFilters, conditions: ['New'], categories: ['shoes'], includeSold: false,
        futureFacet: { finish: 'matte' },
      } }),
      id: 'local-new-shoes', createdAt: '2026-10-01T00:00:00Z',
    } as never] });
    h.list.mockResolvedValueOnce([{
      id: 'remote-used-coats', query: 'nike', filters: {
        ...baseFilters, conditions: ['Used'], categories: ['coats'], includeSold: true,
        priceMin: 25, priceMax: 90, futureFacet: { finish: 'gloss' },
      },
      alertsEnabled: true, createdAt: '2026-10-02T00:00:00Z',
    }]);

    await useStore.getState().hydrateSavedSearches();

    const searches = useStore.getState().savedSearches;
    expect(searches).toHaveLength(2);
    const remote = searches.find((search) => search.id === 'remote-used-coats');
    expect(remote?.filters).toMatchObject({
      conditions: ['Used'], categories: ['coats'], includeSold: true,
      priceMin: 25, priceMax: 90, minPrice: 25, maxPrice: 90,
      futureFacet: { finish: 'gloss' },
    });
    expect(searches.find((search) => search.id === 'local-new-shoes')?.filters).toMatchObject({
      conditions: ['New'], categories: ['shoes'], futureFacet: { finish: 'matte' },
    });
  });

  // Migration 432 (eBay PinSearchMutation grammar, OBSERVED via REA) — the
  // pin mutation follows the alerts toggle's offline discipline exactly:
  // optimistic flip, server-confirmed value wins, rollback on failure, and a
  // pin write never touches the alert state.
  it('toggleSavedSearchPin flips optimistically and confirms the server row — alerts untouched', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z',
      alertsEnabled: true, isPinned: false, syncStatus: 'confirmed',
    }] });
    h.setPin.mockResolvedValueOnce({ id: 'remote-m', isPinned: true });

    const result = await useStore.getState().toggleSavedSearchPin('remote-m');

    expect(result.status).toBe('confirmed');
    expect(h.setPin).toHaveBeenCalledWith('remote-m', true);
    expect(h.setAlerts).not.toHaveBeenCalled();
    const row = useStore.getState().savedSearches[0];
    expect(row.isPinned).toBe(true);
    expect(row.alertsEnabled).toBe(true);
    expect(row.syncStatus).toBe('confirmed');
  });

  it('a failed pin rolls back to the server pin state', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z',
      alertsEnabled: true, isPinned: false, syncStatus: 'confirmed',
    }] });
    h.setPin.mockRejectedValueOnce(new Error('pin failed'));

    await expect(useStore.getState().toggleSavedSearchPin('remote-m')).rejects.toThrow('pin failed');

    const row = useStore.getState().savedSearches[0];
    expect(row.isPinned).toBe(false);
    expect(row.syncStatus).toBe('confirmed');
  });

  it('an unpin carries the previous pinned state through rollback', async () => {
    useStore.setState({ savedSearches: [{
      ...savedSearch(), id: 'remote-m', createdAt: '2026-10-01T00:00:00Z',
      alertsEnabled: true, isPinned: true, syncStatus: 'confirmed',
    }] });
    h.setPin.mockRejectedValueOnce(new Error('pin failed'));

    await expect(useStore.getState().toggleSavedSearchPin('remote-m')).rejects.toThrow('pin failed');

    expect(h.setPin).toHaveBeenCalledWith('remote-m', false);
    const row = useStore.getState().savedSearches[0];
    expect(row.isPinned).toBe(true);
  });
});
