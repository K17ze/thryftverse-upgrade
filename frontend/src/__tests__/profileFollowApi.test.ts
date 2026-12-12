import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAccountScope, setAccountScope } from '../lib/accountScope';

const mocks = vi.hoisted(() => ({ fetchJson: vi.fn() }));
vi.mock('../lib/apiClient', () => ({ ApiRequestError: class ApiRequestError extends Error {}, fetchJson: mocks.fetchJson }));
import { followUser, unfollowUser } from '../services/profileApi';

describe('profile follow writes', () => {
  afterEach(() => setAccountScope(null));

  it('uses the captured account scope and bypasses offline replay for follow and unfollow', async () => {
    setAccountScope('viewer-1');
    const scope = getAccountScope();
    mocks.fetchJson.mockReset().mockResolvedValue({ ok: true, isFollowing: true });

    await followUser('seller-1', scope);
    await unfollowUser('seller-1', scope);

    expect(mocks.fetchJson).toHaveBeenNthCalledWith(
      1,
      '/users/seller-1/follow',
      { method: 'POST' },
      { accountScope: scope, immediateWrite: true },
    );
    expect(mocks.fetchJson).toHaveBeenNthCalledWith(
      2,
      '/users/seller-1/follow',
      { method: 'DELETE' },
      { accountScope: scope, immediateWrite: true },
    );
  });
});
