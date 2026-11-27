import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../domain';

const mocks = vi.hoisted(() => ({
  currentUser: { id: 'buyer-1' } as { id: string } | null,
  following: vi.fn(), window: vi.fn(),
}));
vi.mock('../store/useStore', () => ({
  useStore: Object.assign((selector: (state: typeof mocks) => unknown) => selector(mocks), {
    getState: () => mocks,
  }),
}));
vi.mock('../services/profileApi', () => ({ fetchFollowing: mocks.following }));
vi.mock('../services/marketApi', () => ({ fetchFollowingListingWindow: mocks.window }));
vi.mock('../services/listingMapper', () => ({ mapBackendListings: (rows: Listing[]) => rows }));
import { useFollowingFeed } from '../hooks/useFollowingFeed';

let latest!: ReturnType<typeof useFollowingFeed>;
const trees: TestRenderer.ReactTestRenderer[] = [];
function Probe() { latest = useFollowingFeed(); return null; }

/** One window of the server-composed feed, shaped exactly as the service returns it. */
const feedWindow = (ids: string[], nextCursor: string | null = null) => ({
  items: ids.map((id) => row(id)),
  hasMore: nextCursor !== null,
  nextCursor,
});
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
let followSeller!: (sellerId: string) => Promise<unknown>;
/** Stands in for the app's follow mutation: the same mutation key the Home feed
 *  listens for (`useFollowMutation` uses ['social', 'follow', userId]). */
function FollowProbe() {
  const mutation = useMutation({
    mutationKey: ['social', 'follow', 'pending'],
    mutationFn: async (sellerId: string) => ({ ok: true, sellerId }),
  });
  followSeller = (sellerId: string) => mutation.mutateAsync(sellerId);
  return null;
}

async function mount(options: { follow?: boolean } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let tree!: TestRenderer.ReactTestRenderer;
  const render = () => (
    <QueryClientProvider client={client}>
      <Probe />
      {options.follow ? <FollowProbe /> : null}
    </QueryClientProvider>
  );
  await act(async () => { tree = TestRenderer.create(render()); });
  trees.push(tree);
  return { tree, render, client };
}
const ids = () => latest.listings.map(item => item.id);
/** Every window request the hook made, in order. */
const requests = () => mocks.window.mock.calls.map(call => call[0] as { limit: number; cursor?: string | null });
/** The exact value HomeScreen feeds its empty-state decision. */
const claimsNoSellers = () => latest.membershipKnown && !latest.hasFollowing;

describe('Following feed window and account isolation', () => {
  beforeEach(() => {
    mocks.currentUser = { id: 'buyer-1' };
    mocks.following.mockReset().mockResolvedValue(followPage('seller-1'));
    mocks.window.mockReset().mockResolvedValue(feedWindow(['kept']));
  });
  afterEach(async () => { await act(async () => { trees.splice(0).forEach(tree => tree.unmount()); }); });

  it('continues from the cursor the server handed back and never invents one', async () => {
    mocks.window
      .mockResolvedValueOnce(feedWindow(['a1', 'a2'], 'CURSOR_1'))
      .mockResolvedValueOnce(feedWindow(['a2', 'a3'], 'CURSOR_2'))
      .mockResolvedValueOnce(feedWindow(['a3']));

    await mount();
    expect(ids()).toEqual(['a1', 'a2']);
    expect(latest.hasMore).toBe(true);
    expect(requests()[0]!.limit).toBe(24);
    expect(requests()[0]!.cursor).toBeNull();

    await act(async () => { await latest.loadNextPage(); });
    // The cursor is carried back untouched, and a row the keyset hands back a
    // second time is not rendered twice.
    expect(requests()[1]!.cursor).toBe('CURSOR_1');
    expect(ids()).toEqual(['a1', 'a2', 'a3']);
    expect(latest.hasMore).toBe(true);

    await act(async () => { await latest.loadNextPage(); });
    expect(requests()[2]!.cursor).toBe('CURSOR_2');
    expect(ids()).toEqual(['a1', 'a2', 'a3']);
    expect(latest.hasMore).toBe(false);
    expect(latest.isLoadingMore).toBe(false);

    // A feed the server has ended must stop asking, not spin on the backend.
    await act(async () => { await latest.loadNextPage(); });
    expect(mocks.window).toHaveBeenCalledTimes(3);
  });

  it('keeps the loaded feed on a failed continuation and retries the same window', async () => {
    mocks.window
      .mockResolvedValueOnce(feedWindow(['a1', 'a2'], 'CURSOR_1'))
      .mockRejectedValueOnce(new Error('http://private.test/feed/following/listings?token=secret'));

    await mount();
    await act(async () => { await latest.loadNextPage(); });

    expect(ids()).toEqual(['a1', 'a2']);
    expect(latest.loadMoreError).toBeTruthy();
    expect(latest.loadMoreError).not.toMatch(/http|secret|token/);
    expect(latest.error).toBeNull();
    expect(latest.isLoading).toBe(false);
    // Still continuable: the window that failed is the window a retry re-reads.
    expect(latest.hasMore).toBe(true);

    // Scrolling does not re-issue it. Behind a feed the user is reading, a
    // dropped connection plus an end-reached callback is otherwise a request
    // loop that cannot succeed until the user asks.
    const callsAfterFailure = mocks.window.mock.calls.length;
    await act(async () => { await latest.loadNextPage(); });
    await act(async () => { await latest.loadNextPage(); });
    expect(mocks.window.mock.calls.length).toBe(callsAfterFailure);

    mocks.window.mockResolvedValueOnce(feedWindow(['a3'], null));
    await act(async () => { await latest.retryPage(); });
    expect(requests()[2]!.cursor).toBe('CURSOR_1');
    expect(ids()).toEqual(['a1', 'a2', 'a3']);
    expect(latest.loadMoreError).toBeNull();
  });

  it('replaces the window on refresh so unfollowed sellers’ rows cannot linger', async () => {
    mocks.window
      .mockResolvedValueOnce(feedWindow(['old-1', 'old-2'], 'CURSOR_1'))
      .mockResolvedValueOnce(feedWindow(['new-1']));

    await mount();
    await act(async () => { await latest.refresh(); });

    expect(ids()).toEqual(['new-1']);
    expect(requests()[1]).toEqual({ limit: 24, cursor: null });
    expect(latest.hasMore).toBe(false);
  });

  it('keeps content and membership on refresh failure, exposes safe copy, and recovers', async () => {
    await mount();
    mocks.window.mockRejectedValueOnce(new Error('http://private.test/feed?token=secret'));
    await act(async () => { await latest.refresh(); });
    expect(ids()).toEqual(['kept']);
    expect(latest.hasFollowing).toBe(true);
    expect(latest.error).toBeTruthy();
    expect(latest.error).not.toMatch(/http|secret|private\.test/);
    expect(latest.isRefreshing).toBe(false);
    await act(async () => { await latest.refresh(); });
    expect(latest.error).toBeNull();
  });

  it('treats a failed first window as a recoverable error, not an empty successful feed', async () => {
    mocks.window.mockRejectedValue(new Error('unavailable'));
    await mount();
    expect(ids()).toEqual([]);
    expect(latest.hasFollowing).toBe(true);
    expect(latest.error).toBeTruthy();
    expect(latest.isLoading).toBe(false);
  });

  it('does not claim the account follows nobody when the follow list could not be read', async () => {
    mocks.following.mockRejectedValueOnce(new Error('http://private.test/following?token=secret'));
    await mount();
    expect(ids()).toEqual(['kept']);
    expect(latest.membershipKnown).toBe(false);
    expect(latest.hasFollowing).toBe(false);
    // Unknown is not empty: the "follow sellers" empty state is not permitted.
    expect(claimsNoSellers()).toBe(false);
  });

  it('reports a genuinely empty follow graph as no sellers', async () => {
    mocks.following.mockResolvedValueOnce(followPage());
    await mount();
    expect(latest.membershipKnown).toBe(true);
    expect(latest.hasFollowing).toBe(false);
    expect(claimsNoSellers()).toBe(true);
  });

  it('re-reads membership after a follow mutation and keeps the feed windowed', async () => {
    const { tree, render } = await mount({ follow: true });
    expect(latest.hasFollowing).toBe(true);

    mocks.following.mockResolvedValueOnce(followPage('seller-1', 'seller-2'));
    mocks.window.mockResolvedValueOnce(feedWindow(['fresh']));

    await act(async () => { await followSeller('seller-2'); });
    await act(async () => { tree.update(render()); });

    expect(latest.followingUsers.map(user => user.id)).toEqual(['seller-1', 'seller-2']);
    expect(ids()).toEqual(['fresh']);
    // One window request for the refresh — not one request per followed seller.
    expect(mocks.window).toHaveBeenCalledTimes(2);
    expect(requests()[1]).toEqual({ limit: 24, cursor: null });
  });

  it('prevents a slower same-account refresh from overwriting a newer request or its loading flag', async () => {
    await mount();
    const old = deferred<ReturnType<typeof feedWindow>>();
    const recent = deferred<ReturnType<typeof feedWindow>>();
    mocks.window.mockReturnValueOnce(old.promise).mockReturnValueOnce(recent.promise);
    let pendingOld!: Promise<void>;
    let pendingRecent!: Promise<void>;
    act(() => { pendingOld = latest.refresh(); pendingRecent = latest.refresh(); });
    await act(async () => { old.reject(new Error('old failure')); await pendingOld; });
    expect(latest.isRefreshing).toBe(true);
    expect(latest.error).toBeNull();
    await act(async () => { recent.resolve(feedWindow(['newer'])); await pendingRecent; });
    expect(ids()).toEqual(['newer']);
    expect(latest.isRefreshing).toBe(false);
  });

  it('rejects an old-account window resolving after account change and clears state on logout', async () => {
    const slow = deferred<ReturnType<typeof feedWindow>>();
    mocks.window.mockReturnValueOnce(slow.promise);
    const { tree, render } = await mount();
    mocks.currentUser = { id: 'buyer-2' };
    mocks.following.mockResolvedValue(followPage('seller-2'));
    mocks.window.mockResolvedValue(feedWindow(['new-account']));
    await act(async () => { tree.update(render()); });
    expect(ids()).toEqual(['new-account']);
    await act(async () => { slow.resolve(feedWindow(['old-account'])); });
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
