import { describe, expect, it, vi } from 'vitest';

const profile = vi.hoisted(() => ({
  fetch: vi.fn(),
  clearSnapshot: vi.fn(async () => undefined),
  setSnapshot: vi.fn(async () => undefined),
}));

vi.mock('../services/profileApi', () => ({
  fetchMyProfile: profile.fetch,
  getBlockedUsers: vi.fn(async () => []),
  getMutedUsers: vi.fn(async () => []),
  getRestrictedUsers: vi.fn(async () => []),
}));
vi.mock('../preferences/authSnapshot', () => ({
  clearStoredAuthSnapshot: profile.clearSnapshot,
  setStoredAuthSnapshot: profile.setSnapshot,
}));
vi.mock('../analytics', () => ({ identifyUser: vi.fn(), resetIdentity: vi.fn(), track: vi.fn() }));

import { getAuthStoreGeneration, useStore } from '../store/useStore';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe('profile hydration session generation', () => {
  it('does not apply a delayed profile response after logout', async () => {
    const response = deferred<never>();
    profile.fetch.mockReturnValue(response.promise);
    useStore.setState({
      currentUser: { id: 'user-a', username: 'user-a', avatar: null },
      isAuthenticated: true,
      userAvatar: null,
      userCover: null,
      twoFactorEnabled: false,
    });

    const generation = getAuthStoreGeneration();
    const pending = useStore.getState().fetchMyProfile();
    useStore.getState().logout();
    expect(getAuthStoreGeneration()).toBe(generation + 1);
    response.resolve({
      username: 'stale-user', avatar: 'stale-avatar', coverPhoto: 'stale-cover', twoFactorEnabled: true,
    } as never);
    await pending;

    expect(useStore.getState().currentUser).toBeNull();
    expect(useStore.getState().userAvatar).toBeNull();
    expect(useStore.getState().userCover).toBeNull();
    expect(useStore.getState().twoFactorEnabled).toBe(false);
  });
});
