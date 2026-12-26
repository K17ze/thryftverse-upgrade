/**
 * Collection archive (migration 434 — Pinterest archive_board grammar, OBSERVED via REA).
 *
 * Pins the store discipline the archive feature rests on: the row MOVES between
 * the active and archived lists (never duplicated, never lost), the server call
 * carries exactly the archived flag, the archive stamp is the server's, and a
 * failed archive read leaves the last known list in place instead of raising
 * the collections sync error the active lane owns.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../domain';
import { setAccountScope } from '../lib/accountScope';

const api = vi.hoisted(() => ({
  listCollections: vi.fn(),
  updateCollection: vi.fn(),
}));
vi.mock('../services/collectionsApi', async (original) => ({
  ...await original<typeof import('../services/collectionsApi')>(),
  listCollections: api.listCollections,
  updateCollection: api.updateCollection,
}));
import { useStore } from '../store/useStore';

const user: User = {
  id: 'archive-test-user', username: 'buyer', avatar: '', rating: 0, reviewCount: 0,
  location: '', followers: 0, following: 0, isVerified: false, badges: [], lastSeen: '', listingCount: 0,
};

const remote = (overrides: Record<string, unknown> = {}) => ({
  id: 'collection_remote', name: 'Weekend', description: null, isPrivate: true, itemIds: ['a'],
  coverImages: [], createdAt: '2026-10-17T00:00:00Z', updatedAt: '2026-10-17T00:00:00Z', ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  api.listCollections.mockReset();
  api.updateCollection.mockReset();
  api.listCollections.mockResolvedValue([]);
  api.updateCollection.mockResolvedValue({ ok: true, collectionId: 'collection_remote' });
  setAccountScope(user.id);
  useStore.setState({
    currentUser: user, isAuthenticated: true,
    collections: [{ id: 'collection_remote', name: 'Weekend', itemIds: ['a'], createdAt: 1, updatedAt: 1 }],
    archivedCollections: [],
  });
});

describe('collection archive (migration 434)', () => {
  it('archives a collection: the server call carries only the flag, and the row moves to the archive list', async () => {
    await useStore.getState().archiveCollectionOnApi('collection_remote');

    expect(api.updateCollection).toHaveBeenCalledWith('collection_remote', { archived: true });
    expect(useStore.getState().collections.map((c) => c.id)).toEqual([]);
    const archived = useStore.getState().archivedCollections;
    expect(archived).toHaveLength(1);
    expect(archived[0].id).toBe('collection_remote');
    // The stamp is the server's — a fresh one at archive time, never a guess.
    expect(typeof archived[0].archivedAt).toBe('number');
  });

  it('restores a collection: the flag clears and the row returns without the archive stamp', async () => {
    useStore.setState({
      collections: [],
      archivedCollections: [{ id: 'collection_remote', name: 'Weekend', itemIds: ['a'], archivedAt: 123, createdAt: 1, updatedAt: 1 }],
    });
    await useStore.getState().unarchiveCollectionOnApi('collection_remote');

    expect(api.updateCollection).toHaveBeenCalledWith('collection_remote', { archived: false });
    expect(useStore.getState().archivedCollections).toEqual([]);
    const restored = useStore.getState().collections;
    expect(restored).toHaveLength(1);
    expect(restored[0].id).toBe('collection_remote');
    expect(restored[0].archivedAt).toBeUndefined();
  });

  it('a failed archive leaves the row in the active list — no silent half-move', async () => {
    api.updateCollection.mockRejectedValueOnce(new Error('offline'));
    await expect(useStore.getState().archiveCollectionOnApi('collection_remote')).rejects.toThrow('offline');
    expect(useStore.getState().collections.map((c) => c.id)).toEqual(['collection_remote']);
    expect(useStore.getState().archivedCollections).toEqual([]);
  });

  it('the archive read carries the server stamp and survives a failed fetch by keeping the last known list', async () => {
    api.listCollections.mockResolvedValueOnce([remote({ archivedAt: '2026-10-30T00:00:00Z' })]);
    await useStore.getState().loadArchivedCollectionsFromApi();
    expect(api.listCollections).toHaveBeenCalledWith({ archived: true });
    const archived = useStore.getState().archivedCollections;
    expect(archived[0].archivedAt).toBe(new Date('2026-10-30T00:00:00Z').getTime());

    // A later failed fetch keeps the last known list — the archive lane never
    // blanks a section that was already truthful.
    api.listCollections.mockRejectedValueOnce(new Error('offline'));
    await useStore.getState().loadArchivedCollectionsFromApi();
    expect(useStore.getState().archivedCollections).toEqual(archived);
  });
});