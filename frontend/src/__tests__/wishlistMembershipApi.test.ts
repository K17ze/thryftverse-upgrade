import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError, fetchJson } from '../lib/apiClient';
import { fetchWishlistMembership, writeWishlistMembership } from '../services/savedListsApi';

vi.mock('../lib/apiClient', async (load) => ({
  ...await load<typeof import('../lib/apiClient')>(),
  fetchJson: vi.fn(),
}));

const scope = { ownerId: 'owner', generation: 2 };
const request = vi.mocked(fetchJson);
afterEach(() => request.mockReset());

describe('wishlist membership wire contract', () => {
  it('reads the current account and validates the listing and string revision', async () => {
    request.mockResolvedValueOnce({ ok: true, listingId: 'a b', present: false, revision: '0' });
    await expect(fetchWishlistMembership('a b', scope)).resolves.toEqual({ listingId: 'a b', present: false, revision: '0' });
    expect(request).toHaveBeenCalledExactlyOnceWith('/users/me/wishlist/items/a%20b', undefined, {
      accountScope: scope, skipDedup: true,
    });
    request.mockResolvedValueOnce({ ok: true, listingId: 'some-other-listing', present: true, revision: '8' });
    await expect(fetchWishlistMembership('a b', scope)).rejects.toThrow('could not be verified');
  });

  it('preserves a conflict as evidence rather than sending an unconditional second request', async () => {
    request.mockRejectedValueOnce(new ApiRequestError('conflict', 409, {
      code: 'WISHLIST_CONFLICT', item: { listingId: 'one', present: false, revision: '8' },
    }));
    await expect(writeWishlistMembership('one', { present: true, expectedRevision: '7' }, scope)).resolves.toEqual({
      item: { listingId: 'one', present: false, revision: '8' }, conflict: true,
    });
    expect(request).toHaveBeenCalledExactlyOnceWith('/users/me/wishlist/items/one', {
      method: 'PUT', body: '{"present":true,"expectedRevision":"7"}',
    }, { accountScope: scope, maxRetries: 0 });
  });

  it('rejects a successful envelope that fails to advance a revision', async () => {
    request.mockResolvedValueOnce({ ok: true, listingId: 'one', present: true, revision: '7' });
    await expect(writeWishlistMembership('one', { present: true, expectedRevision: '7' }, scope)).rejects.toThrow('could not be verified');
  });
});
