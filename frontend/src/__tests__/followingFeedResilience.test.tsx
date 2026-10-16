import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../domain';

const mocks = vi.hoisted(() => ({
  currentUser: { id: 'buyer-1' } as { id: string } | null,
  following: vi.fn(), listings: vi.fn(),
}));
vi.mock('../store/useStore', () => ({
  useStore: Object.assign((selector: (state: typeof mocks) => unknown) => selector(mocks), {
    getState: () => mocks,
  }),
}));
vi.mock('../services/profileApi', () => ({ fetchFollowing: mocks.following }));
vi.mock('../services/listingsApi', () => ({ fetchUserListingsFromApi: mocks.listings }));
vi.mock('../services/listingMapper', () => ({ mapBackendListings: (rows: Listing[]) => rows }));
import { useFollowingFeed } from '../hooks/useFollowingFeed';

let latest!: ReturnType<typeof useFollowingFeed>;
const trees: TestRenderer.ReactTestRenderer[] = [];
function Probe() { latest = useFollowingFeed(); return null; }
const followPage = (...ids: string[]) => ({
  items: ids.map(id => ({ id, username: id, avatar: null, displayName: null })), nextCursor: null,
});
const row = (id: string, sellerId = 'seller-1'): Listing => ({
  id, sellerId, title: id, category: 'clothing', brand: null, size: null,
  condition: 'Good', price: 20, images: [], likes: 0, description: '',
  createdAt: '2026-10-15T12:00:00Z',
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: TestRenderer.ReactTestRenderer;
  const render = () => <QueryClientProvider client={client}><Probe /></QueryClientProvider>;
  await act(async () => { tree = TestRenderer.create(render()); });
  trees.push(tree);
  return { tree, render };
}
const ids = () => latest.listings.map(item => item.id);

describe('Following feed recovery and account isolation', () => {
  beforeEach(() => {
    mocks.currentUser = { id: 'buyer-1' };
    mocks.following.mockReset().mockResolvedValue(followPage('seller-1'));
    mocks.listings.mockReset().mockResolvedValue({ items: [row('kept')] });
  });
  afterEach(async () => { await act(async () => { trees.splice(0).forEach(tree => tree.unmount()); }); });

  it('keeps content and membership on refresh failure, exposes safe copy, and recovers', async () => {
    await mount();
    mocks.following.mockRejectedValueOnce(new Error('http://private.test/buyer-1?token=secret'));
    await act(async () => { await latest.refresh(); });
    expect(ids()).toEqual(['kept']);
    expect(latest.hasFollowing).toBe(true);
    expect(latest.error).toBeTruthy();
    expect(latest.error).not.toMatch(/http|secret|buyer-1/);
    expect(latest.isRefreshing).toBe(false);
    await act(async () => { await latest.refresh(); });
    expect(latest.error).toBeNull();
  });

  it('retains failed-seller inventory while removing unfollowed and confirmed empty shops', async () => {
    mocks.following.mockResolvedValueOnce(followPage('seller-1', 'seller-2', 'seller-3'));
    mocks.listings.mockImplementation(async (id: string) => ({ items: [row(`old-${id}`, id)] }));
    await mount();
    mocks.following.mockResolvedValueOnce(followPage('seller-1', 'seller-2'));
    mocks.listings.mockImplementation(async (id: string) => {
      if (id === 'seller-1') throw new Error('unavailable');
      return { items: [] };
    });
    await act(async () => { await latest.refresh(); });
    expect(ids()).toEqual(['old-seller-1']);
    expect(latest.followingUsers.map(user => user.id)).toEqual(['seller-1', 'seller-2']);
    expect(latest.error).toContain('Some sellers');
  });

  it('treats all-seller failure as a recoverable error, not an empty successful feed', async () => {
    mocks.listings.mockRejectedValue(new Error('unavailable'));
    await mount();
    expect(ids()).toEqual([]);
    expect(latest.hasFollowing).toBe(true);
    expect(latest.error).toBeTruthy();
    expect(latest.isLoading).toBe(false);
  });

  it('prevents a slower same-account refresh from overwriting a newer request or its loading flag', async () => {
    await mount();
    const old = deferred<ReturnType<typeof followPage>>();
    const recent = deferred<ReturnType<typeof followPage>>();
    mocks.following.mockReturnValueOnce(old.promise).mockReturnValueOnce(recent.promise);
    let pendingOld!: Promise<void>;
    let pendingRecent!: Promise<void>;
    act(() => { pendingOld = latest.refresh(); pendingRecent = latest.refresh(); });
    await act(async () => { old.reject(new Error('old failure')); await pendingOld; });
    expect(latest.isRefreshing).toBe(true);
    expect(latest.error).toBeNull();
    await act(async () => { recent.resolve(followPage()); await pendingRecent; });
    expect(ids()).toEqual([]);
    expect(latest.hasFollowing).toBe(false);
    expect(latest.isRefreshing).toBe(false);
  });

  it('rejects old-account inventory resolving after account change and clears state on logout', async () => {
    const old = deferred<{ items: Listing[] }>();
    mocks.listings.mockReturnValueOnce(old.promise);
    const { tree, render } = await mount();
    mocks.currentUser = { id: 'buyer-2' };
    mocks.following.mockResolvedValue(followPage('seller-2'));
    mocks.listings.mockResolvedValue({ items: [row('new-account', 'seller-2')] });
    await act(async () => { tree.update(render()); });
    expect(ids()).toEqual(['new-account']);
    await act(async () => { old.resolve({ items: [row('old-account')] }); });
    expect(ids()).toEqual(['new-account']);
    mocks.currentUser = null;
    await act(async () => { tree.update(render()); });
    expect(ids()).toEqual([]);
    expect(latest.followingUsers).toEqual([]);
    expect(latest.isLoading).toBe(false);
    expect(latest.isRefreshing).toBe(false);
    expect(latest.error).toBeNull();
  });
});
