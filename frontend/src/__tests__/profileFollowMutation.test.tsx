import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountScope, setAccountScope } from '../lib/accountScope';

const mocks = vi.hoisted(() => ({
  follow: vi.fn(), unfollow: vi.fn(), currentUserId: 'viewer-1',
}));
vi.mock('../services/profileApi', () => ({
  followUser: mocks.follow,
  unfollowUser: mocks.unfollow,
  blockUser: vi.fn(), unblockUser: vi.fn(), muteUser: vi.fn(), unmuteUser: vi.fn(),
  restrictUser: vi.fn(), unrestrictUser: vi.fn(), reportUser: vi.fn(),
  fetchFollowers: vi.fn(), fetchFollowing: vi.fn(),
}));
vi.mock('../store/useStore', () => ({
  useStore: Object.assign((selector: (state: { currentUser: { id: string } }) => unknown) => selector({ currentUser: { id: mocks.currentUserId } }), {
    getState: () => ({ currentUser: { id: mocks.currentUserId } }),
  }),
}));
import { recordConfirmedFollow, useFollowMutation } from '../platform/server/useProfileSocialQueries';
import { queryKeys } from '../platform/server/queryKeys';

type Aggregate = { stats: { followerCount: number }; viewer: { isFollowing: boolean } };
let mutate!: (shouldFollow: boolean) => void;
function Probe() {
  const mutation = useFollowMutation('seller-1');
  mutate = mutation.mutate;
  return null;
}
const trees: TestRenderer.ReactTestRenderer[] = [];
const profileKey = queryKeys.user.profile('seller-1');
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

async function mount(initial: Aggregate) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  client.setQueryData(profileKey, initial);
  let tree!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = TestRenderer.create(<QueryClientProvider client={client}><Probe /></QueryClientProvider>);
  });
  trees.push(tree);
  return client;
}

describe('public profile follow projection', () => {
  beforeEach(() => {
    mocks.currentUserId = 'viewer-1';
    setAccountScope('viewer-1');
    mocks.follow.mockReset().mockResolvedValue({ isFollowing: true });
    mocks.unfollow.mockReset().mockResolvedValue({ isFollowing: false });
  });
  afterEach(async () => {
    await act(async () => { trees.splice(0).forEach(tree => tree.unmount()); });
  });

  it('does not change a follower count for a repeated same-state follow request', async () => {
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: true } });
    await act(async () => { mutate(true); await Promise.resolve(); });
    expect(client.getQueryData<Aggregate>(profileKey)).toEqual({
      stats: { followerCount: 7 }, viewer: { isFollowing: true },
    });
  });

  it('applies opposing relationship intents against the current optimistic state', async () => {
    const first = deferred<{ isFollowing: boolean }>();
    const second = deferred<{ isFollowing: boolean }>();
    mocks.follow.mockReturnValueOnce(first.promise);
    mocks.unfollow.mockReturnValueOnce(second.promise);
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: false } });

    await act(async () => { mutate(true); await Promise.resolve(); });
    await act(async () => { mutate(false); await Promise.resolve(); });
    expect(client.getQueryData<Aggregate>(profileKey)).toEqual({
      stats: { followerCount: 7 }, viewer: { isFollowing: false },
    });

    // The second intent is queued behind the first request for this target.
    expect(mocks.unfollow).not.toHaveBeenCalled();
    await act(async () => { first.resolve({ isFollowing: true }); await Promise.resolve(); await Promise.resolve(); });
    expect(mocks.unfollow).toHaveBeenCalledTimes(1);
    await act(async () => { second.resolve({ isFollowing: false }); await Promise.resolve(); });
    // Writes settle in intent order, with the latest relationship visible
    // until the authoritative profile query is invalidated/refetched.
    expect(client.getQueryData<Aggregate>(profileKey)?.viewer.isFollowing).toBe(false);
  });

  it('does not roll back a newer opposing intent when an older request fails', async () => {
    const first = deferred<{ isFollowing: boolean }>();
    const second = deferred<{ isFollowing: boolean }>();
    mocks.follow.mockReturnValueOnce(first.promise);
    mocks.unfollow.mockReturnValueOnce(second.promise);
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: false } });

    await act(async () => { mutate(true); await Promise.resolve(); });
    await act(async () => { mutate(false); await Promise.resolve(); });
    await act(async () => { first.reject(new Error('follow failed')); await Promise.resolve(); });
    expect(client.getQueryData<Aggregate>(profileKey)).toEqual({
      stats: { followerCount: 7 }, viewer: { isFollowing: false },
    });
    await act(async () => { second.resolve({ isFollowing: false }); await Promise.resolve(); });
  });

  it('restores the last confirmed relationship when every queued intent fails', async () => {
    const first = deferred<{ isFollowing: boolean }>();
    const second = deferred<{ isFollowing: boolean }>();
    mocks.follow.mockReturnValueOnce(first.promise);
    mocks.unfollow.mockReturnValueOnce(second.promise);
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: false } });

    await act(async () => { mutate(true); await Promise.resolve(); });
    await act(async () => { mutate(false); await Promise.resolve(); });
    await act(async () => { first.reject(new Error('follow failed')); await Promise.resolve(); await Promise.resolve(); });
    await act(async () => { second.reject(new Error('unfollow failed')); await Promise.resolve(); });
    expect(client.getQueryData<Aggregate>(profileKey)).toEqual({
      stats: { followerCount: 7 }, viewer: { isFollowing: false },
    });
  });

  it('rolls a failed latest intent back to an earlier confirmed write', async () => {
    const second = deferred<{ isFollowing: boolean }>();
    mocks.unfollow.mockReturnValueOnce(second.promise);
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: false } });

    await act(async () => { mutate(true); await Promise.resolve(); });
    await act(async () => { mutate(false); await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(mocks.unfollow).toHaveBeenCalledTimes(1);
    await act(async () => { second.reject(new Error('unfollow failed')); await Promise.resolve(); });
    expect(client.getQueryData<Aggregate>(profileKey)).toEqual({
      stats: { followerCount: 8 }, viewer: { isFollowing: true },
    });
  });

  it('does not restore or invalidate an old account projection after account switch', async () => {
    const request = deferred<{ isFollowing: boolean }>();
    mocks.follow.mockReturnValueOnce(request.promise);
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: false } });
    await act(async () => { mutate(true); await Promise.resolve(); });

    mocks.currentUserId = 'viewer-2';
    setAccountScope('viewer-2');
    const newAccountProfile = { stats: { followerCount: 31 }, viewer: { isFollowing: true } };
    client.setQueryData(profileKey, newAccountProfile);
    await act(async () => { request.reject(new Error('old account request failed')); await Promise.resolve(); });
    expect(client.getQueryData(profileKey)).toEqual(newAccountProfile);
  });

  it('does not send a queued intent after the same account starts a new session', async () => {
    const first = deferred<{ isFollowing: boolean }>();
    mocks.follow.mockReturnValueOnce(first.promise);
    const client = await mount({ stats: { followerCount: 7 }, viewer: { isFollowing: false } });
    await act(async () => { mutate(true); await Promise.resolve(); });
    await act(async () => { mutate(false); await Promise.resolve(); });

    setAccountScope('viewer-1'); // same owner, new generation
    await act(async () => { first.resolve({ isFollowing: true }); await Promise.resolve(); await Promise.resolve(); });
    expect(mocks.unfollow).not.toHaveBeenCalled();
    expect(client.getQueryData<Aggregate>(profileKey)?.stats.followerCount).toBe(7);
  });

  it('uses a seller-surface success as the rollback baseline for a failed profile intent', async () => {
    const request = deferred<{ isFollowing: boolean }>();
    mocks.unfollow.mockReturnValueOnce(request.promise);
    const client = await mount({ stats: { followerCount: 8 }, viewer: { isFollowing: true } });
    await act(async () => { mutate(false); await Promise.resolve(); });
    // A seller-detail follow of the same edge succeeds while this profile
    // intent is pending. It confirms the shared relationship, without writing
    // into the profile cache owned by the profile query.
    recordConfirmedFollow(client, 'seller-1', getAccountScope(), true);
    await act(async () => { request.reject(new Error('profile unfollow failed')); await Promise.resolve(); });
    expect(client.getQueryData<Aggregate>(profileKey)).toEqual({
      stats: { followerCount: 8 }, viewer: { isFollowing: true },
    });
  });
});
