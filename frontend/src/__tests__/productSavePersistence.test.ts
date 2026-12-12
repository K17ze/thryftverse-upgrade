import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../domain';
import { buildClosetBoards } from '../domain/closet';
import { getAccountScope, setAccountScope } from '../lib/accountScope';
import { useOfflineQueue } from '../lib/offlineQueue';

const api = vi.hoisted(() => ({
  setSavedListItem: vi.fn(), fetchSavedList: vi.fn(), listCollections: vi.fn(), getCollection: vi.fn(),
  fetchWishlistMembership: vi.fn(), writeWishlistMembership: vi.fn(),
  addListingToCollection: vi.fn(), removeListingFromCollection: vi.fn(),
  reorderCollectionItems: vi.fn(),
}));
vi.mock('../services/collectionsApi', async (original) => ({
  ...await original<typeof import('../services/collectionsApi')>(),
  listCollections: api.listCollections,
  getCollection: api.getCollection,
  addListingToCollection: api.addListingToCollection,
  removeListingFromCollection: api.removeListingFromCollection,
  reorderCollectionItems: api.reorderCollectionItems,
}));
vi.mock('../services/savedListsApi', async (original) => ({
  ...await original<typeof import('../services/savedListsApi')>(),
  setSavedListItem: api.setSavedListItem,
  fetchSavedList: api.fetchSavedList,
  fetchWishlistMembership: api.fetchWishlistMembership,
  writeWishlistMembership: api.writeWishlistMembership,
}));
import { useStore } from '../store/useStore';

const user: User = {
  id: 'save-test-user', username: 'buyer', avatar: '', rating: 0, reviewCount: 0,
  location: '', followers: 0, following: 0, isVerified: false, badges: [], lastSeen: '', listingCount: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  api.setSavedListItem.mockReset();
  api.fetchSavedList.mockReset();
  api.fetchSavedList.mockResolvedValue({ itemIds: [], items: [] });
  api.fetchWishlistMembership.mockReset();
  api.fetchWishlistMembership.mockImplementation(async (listingId: string) => ({ listingId, present: false, revision: '0' }));
  api.writeWishlistMembership.mockReset();
  api.writeWishlistMembership.mockImplementation(async (listingId: string, command: { present: boolean; expectedRevision: string }) => ({
    item: { listingId, present: command.present, revision: String(BigInt(command.expectedRevision) + 1n) }, conflict: false,
  }));
  setAccountScope(user.id);
  useOfflineQueue.setState({ queue: [] });
  useStore.setState({ currentUser: user, isAuthenticated: true, wishlist: [], wishlistIntents: [], savedProducts: [] });
});

describe('collection refresh ownership', () => {
  it('coalesces ordinary reads and rereads if a confirmed edit overtakes the list response', async () => {
    const remote = {
      id: 'collection_remote', name: 'Weekend', description: null, isPrivate: true, itemIds: [] as string[],
      createdAt: '2026-10-17T00:00:00Z', updatedAt: '2026-10-17T00:00:00Z',
    };
    const updated = { ...remote, itemIds: ['listing-id'] };
    useStore.setState({ collections: [{ ...remote, description: undefined, createdAt: 1, updatedAt: 1 }] });
    let finish!: (rows: [typeof remote]) => void;
    api.listCollections.mockImplementationOnce(() => new Promise<[typeof remote]>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([updated]);
    api.getCollection.mockResolvedValueOnce(updated);
    const first = useStore.getState().loadCollectionsFromApi();
    const second = useStore.getState().loadCollectionsFromApi();
    expect(api.listCollections).toHaveBeenCalledTimes(1);
    await useStore.getState().addToCollectionOnApi(remote.id, 'listing-id');
    finish([remote]);
    await Promise.all([first, second]);
    expect(api.listCollections).toHaveBeenCalledTimes(2);
    expect(useStore.getState().collections[0].itemIds).toEqual(['listing-id']);
  });

  it('checks an uncertain write with a read started after an existing list request', async () => {
    const remote = {
      id: 'collection_remote', name: 'Weekend', description: null, isPrivate: true, itemIds: [] as string[],
      createdAt: '2026-10-17T00:00:00Z', updatedAt: '2026-10-17T00:00:00Z',
    };
    let finish!: (rows: [typeof remote]) => void;
    api.listCollections.mockImplementationOnce(() => new Promise<[typeof remote]>(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([{ ...remote, itemIds: ['listing-id'] }]);
    const earlier = useStore.getState().loadCollectionsFromApi();
    const checked = useStore.getState().loadCollectionsFromApi({ fresh: true });
    expect(api.listCollections).toHaveBeenCalledTimes(1);
    finish([remote]);
    await Promise.all([earlier, checked]);
    expect(api.listCollections).toHaveBeenCalledTimes(2);
    expect(useStore.getState().collections[0].itemIds).toEqual(['listing-id']);
  });

  it('reads authoritative collection state after a stale-order 409 and does not publish the rejected order', async () => {
    const local={id:'collection_remote',name:'Order',itemIds:['a','b'],createdAt:1,updatedAt:1};
    const server={id:'collection_remote',name:'Order',description:null,isPrivate:true,itemIds:['b','a'],coverImages:[],createdAt:'2026-10-17T00:00:00Z',updatedAt:'2026-10-30T00:00:00Z'};
    useStore.setState({collections:[local]});
    api.reorderCollectionItems.mockRejectedValueOnce(Object.assign(new Error('stale order'),{status:409}));
    api.listCollections.mockResolvedValueOnce([server]);
    await expect(useStore.getState().reorderCollectionOnApi(local.id,['a','b'])).rejects.toThrow('stale order');
    expect(api.listCollections).toHaveBeenCalledTimes(1);
    expect(useStore.getState().collections[0].itemIds).toEqual(['b','a']);
  });
  it('does not apply an in-flight reorder response to the next signed-in account', async () => {
    let finish!:(collection:{id:string;name:string;itemIds:string[];createdAt:string;updatedAt:string})=>void;
    api.reorderCollectionItems.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    useStore.setState({collections:[{id:'collection_remote',name:'Mine',itemIds:['a','b'],createdAt:1,updatedAt:1}]});
    const request=useStore.getState().reorderCollectionOnApi('collection_remote',['b','a']);
    useStore.setState({currentUser:{...user,id:'other-user'},isAuthenticated:true,collections:[{id:'other-collection',name:'Other',itemIds:['x'],createdAt:2,updatedAt:2}]});
    const rejected=expect(request).rejects.toThrow('session changed');
    finish({id:'collection_remote',name:'Mine',itemIds:['b','a'],createdAt:'2026-10-17',updatedAt:'2026-10-30'});
    await rejected;
    expect(useStore.getState().collections.map(c=>c.id)).toEqual(['other-collection']);
  });
  it('hydrates covers without feed listings and replaces them after confirmed removal', async () => {
    const remote = {
      id: 'collection_remote', name: 'Off-feed finds', description: null, isPrivate: true,
      itemIds: ['one', 'two'], coverImages: ['https://media.example.test/one.jpg', 'https://media.example.test/two.jpg'],
      createdAt: '2026-10-17T00:00:00Z', updatedAt: '2026-10-17T00:00:00Z',
    };
    api.listCollections.mockResolvedValueOnce([remote]);
    useStore.setState({ collections: [] });
    await useStore.getState().loadCollectionsFromApi();
    expect(buildClosetBoards(useStore.getState().collections, [])[0].covers).toEqual(remote.coverImages);
    api.removeListingFromCollection.mockResolvedValueOnce(undefined);
    api.getCollection.mockResolvedValueOnce({ ...remote, itemIds: ['two'], coverImages: [remote.coverImages[1]] });
    await useStore.getState().removeFromCollectionOnApi(remote.id, 'one');
    const board = buildClosetBoards(useStore.getState().collections, [])[0];
    expect(board.itemCount).toBe(1);
    expect(board.covers).toEqual([remote.coverImages[1]]);
  });

  it('does not publish a collection mutation acknowledgement after switching accounts', async () => {
    let finish!: () => void;
    api.addListingToCollection.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    api.getCollection.mockResolvedValueOnce({ itemIds: ['one'], coverImages: ['https://media.example.test/one.jpg'] });
    const request = useStore.getState().addToCollectionOnApi('collection_remote', 'one');
    const rejected = expect(request).rejects.toThrow('session changed');
    useStore.setState({ currentUser: null, isAuthenticated: false, collections: [] });
    finish();
    await rejected;
    expect(useStore.getState().collections).toEqual([]);
  });

  it('replaces remote rows without duplication or resurrecting deletions, retaining actual local drafts', async () => {
    const remote = {
      id: 'collection_aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', name: 'Saved finds',
      description: null, isPrivate: true, itemIds: ['one'],
      createdAt: '2026-10-17T00:00:00Z', updatedAt: '2026-10-17T00:00:00Z',
    };
    const local = { id: 'collection_1792195200000_abcdef123', name: 'Device draft', itemIds: [], createdAt: 1, updatedAt: 1 };
    useStore.setState({ collections: [local] });
    api.listCollections.mockResolvedValueOnce([remote]).mockResolvedValueOnce([remote]).mockResolvedValueOnce([]);
    await useStore.getState().loadCollectionsFromApi();
    await useStore.getState().loadCollectionsFromApi();
    expect(useStore.getState().collections.map((collection) => collection.id)).toEqual([remote.id, local.id]);
    await useStore.getState().loadCollectionsFromApi();
    expect(useStore.getState().collections).toEqual([local]);
  });

  it('does not publish collections returned for a previous account', async () => {
    let finish!: (rows: []) => void;
    api.listCollections.mockImplementationOnce(() => new Promise<[]>((resolve) => { finish = resolve; }));
    const request = useStore.getState().loadCollectionsFromApi();
    const rejected = expect(request).rejects.toThrow('session changed');
    useStore.setState({ currentUser: null, isAuthenticated: false, collections: [] });
    finish([]);
    await rejected;
    expect(useStore.getState().collections).toEqual([]);
  });
});

describe('confirmed Saved-list writes', () => {
  it('confirms the changed item without discarding unrelated wishlist entries', async () => {
    useStore.setState({ wishlist: ['earlier'] });
    const change = useStore.getState().toggleWishlist('one');
    expect(useStore.getState().wishlist).toEqual(['one', 'earlier']);
    await expect(change).resolves.toEqual({ state: 'confirmed', present: true });
    expect(useStore.getState().wishlistIntents).toEqual([]);
    expect(useStore.getState().wishlist).toEqual(['one', 'earlier']);
  });

  it('serializes opposing taps and discards the older acknowledgement', async () => {
    let finishAdd!: (value: { item: { listingId: string; present: boolean; revision: string }; conflict: boolean }) => void;
    api.fetchWishlistMembership.mockResolvedValueOnce({ listingId: 'one', present: false, revision: '0' })
      .mockResolvedValueOnce({ listingId: 'one', present: true, revision: '1' });
    api.writeWishlistMembership.mockImplementationOnce(() => new Promise((resolve) => { finishAdd = resolve; }));
    const added = useStore.getState().toggleWishlist('one');
    await vi.waitFor(() => expect(finishAdd).toBeDefined());
    const removed = useStore.getState().toggleWishlist('one');
    expect(useStore.getState().wishlist).toEqual([]);
    expect(api.writeWishlistMembership).toHaveBeenCalledTimes(1);
    finishAdd({ item: { listingId: 'one', present: true, revision: '1' }, conflict: false });
    await expect(added).resolves.toEqual({ state: 'superseded', present: true });
    await expect(removed).resolves.toEqual({ state: 'confirmed', present: false });
    expect(api.writeWishlistMembership).toHaveBeenNthCalledWith(2, 'one', { present: false, expectedRevision: '1' }, expect.anything());
    expect(useStore.getState().wishlist).toEqual([]);
  });

  it('treats repeated double-tap likes as add-only', async () => {
    const added = useStore.getState().setWishlisted('one', true);
    await expect(useStore.getState().setWishlisted('one', true)).resolves.toEqual({ state: 'superseded', present: true });
    await expect(added).resolves.toEqual({ state: 'confirmed', present: true });
    expect(api.writeWishlistMembership).toHaveBeenCalledTimes(1);
    expect(useStore.getState().wishlist).toEqual(['one']);
  });

  it('keeps the latest optimistic intent when a list read started before the tap', async () => {
    let finishWishlist!: (result: { itemIds: string[]; items: [] }) => void;
    api.fetchSavedList.mockImplementationOnce(() => new Promise((resolve) => { finishWishlist = resolve; }));
    const hydration = useStore.getState().hydrateWishlist();
    await vi.waitFor(() => expect(finishWishlist).toBeDefined());
    const change = useStore.getState().toggleWishlist('one');
    expect(api.writeWishlistMembership).not.toHaveBeenCalled();
    finishWishlist({ itemIds: ['server-only'], items: [] });
    await hydration;
    expect(useStore.getState().wishlist).toEqual(['one', 'server-only']);
    await expect(change).resolves.toMatchObject({ state: 'confirmed' });
  });

  it('does not re-add a remotely removed cached heart or replay an old queue verb', async () => {
    useStore.setState({ wishlist: ['cached'] });
    useOfflineQueue.setState({ queue: [{
      id: 'legacy', ownerId: user.id, url: 'https://api.test/users/me/wishlist',
      options: { method: 'POST', body: JSON.stringify({ listingId: 'cached', action: 'add' }) },
      timestamp: 1, retryCount: 0,
    }] });
    await useStore.getState().hydrateWishlist();
    expect(useStore.getState().wishlist).toEqual([]);
    expect(api.writeWishlistMembership).not.toHaveBeenCalled();
    expect(api.setSavedListItem).not.toHaveBeenCalled();
  });

  it('persists the original precondition across a lost response and confirms matching conflict state', async () => {
    api.writeWishlistMembership.mockRejectedValueOnce(new Error('connection dropped'))
      .mockResolvedValueOnce({ item: { listingId: 'one', present: true, revision: '1' }, conflict: true });
    await expect(useStore.getState().toggleWishlist('one')).resolves.toEqual({ state: 'pending', present: true });
    expect(useStore.getState().wishlistIntents[0]).toMatchObject({ listingId: 'one', present: true, expectedRevision: '0' });
    await useStore.getState().syncWishlistChanges();
    expect(api.fetchWishlistMembership).toHaveBeenCalledTimes(1);
    expect(api.writeWishlistMembership).toHaveBeenNthCalledWith(2, 'one', { present: true, expectedRevision: '0' }, expect.anything());
    expect(useStore.getState().wishlistIntents).toEqual([]);
  });

  it('keeps a conflicting change for explicit review and reconnect does not overwrite it', async () => {
    api.writeWishlistMembership.mockResolvedValueOnce({ item: { listingId: 'one', present: false, revision: '2' }, conflict: true });
    await expect(useStore.getState().toggleWishlist('one')).resolves.toEqual({ state: 'conflict', present: true });
    expect(useStore.getState().wishlist).toEqual([]);
    expect(useStore.getState().wishlistIntents[0]).toMatchObject({ conflict: true });
    await useStore.getState().syncWishlistChanges();
    expect(api.writeWishlistMembership).toHaveBeenCalledTimes(1);

    api.fetchWishlistMembership.mockResolvedValueOnce({ listingId: 'one', present: false, revision: '2' });
    await useStore.getState().syncWishlistChanges(true);
    expect(api.writeWishlistMembership).toHaveBeenNthCalledWith(2, 'one', { present: true, expectedRevision: '2' }, expect.anything());
    expect(useStore.getState().wishlist).toEqual(['one']);
    expect(useStore.getState().wishlistIntents).toEqual([]);
  });

  it('keeps the current server membership when the user discards a conflict', async () => {
    api.writeWishlistMembership.mockResolvedValueOnce({ item: { listingId: 'one', present: false, revision: '2' }, conflict: true });
    await expect(useStore.getState().toggleWishlist('one')).resolves.toMatchObject({ state: 'conflict' });
    useStore.getState().dismissWishlistConflicts();
    expect(useStore.getState().wishlist).toEqual([]);
    expect(useStore.getState().wishlistIntents).toEqual([]);
    expect(api.writeWishlistMembership).toHaveBeenCalledTimes(1);
  });

  it('replaces an unsent offline intent with the latest tap', async () => {
    api.fetchWishlistMembership.mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline'));
    await useStore.getState().toggleWishlist('one');
    await useStore.getState().toggleWishlist('one');
    expect(useStore.getState().wishlistIntents).toHaveLength(1);
    expect(useStore.getState().wishlistIntents[0]).toMatchObject({ listingId: 'one', present: false });
    await useStore.getState().syncWishlistChanges();
    expect(api.writeWishlistMembership).toHaveBeenCalledExactlyOnceWith('one', { present: false, expectedRevision: '0' }, expect.anything());
  });

  it('does not publish an old acknowledgement or stall the new account', async () => {
    let finishOld!: (value: { item: { listingId: string; present: boolean; revision: string }; conflict: boolean }) => void;
    api.writeWishlistMembership.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
    const oldChange = useStore.getState().toggleWishlist('old');
    await vi.waitFor(() => expect(finishOld).toBeDefined());
    setAccountScope('other');
    useStore.setState({ currentUser: { ...user, id: 'other' }, wishlist: [], wishlistIntents: [] });
    await expect(useStore.getState().toggleWishlist('new')).resolves.toMatchObject({ state: 'confirmed' });
    finishOld({ item: { listingId: 'old', present: true, revision: '1' }, conflict: false });
    await expect(oldChange).resolves.toMatchObject({ state: 'superseded' });
    expect(useStore.getState().wishlist).toEqual(['new']);
    expect(useStore.getState().wishlistIntents).toEqual([]);
  });

  it('serializes different item saves and publishes only confirmed server state', async () => {
    let finish!: (ids: string[]) => void;
    api.setSavedListItem.mockImplementationOnce(() => new Promise<string[]>((resolve) => { finish = resolve; }))
      .mockResolvedValueOnce(['one', 'two']);
    const first = useStore.getState().setSavedProduct('one', true);
    const second = useStore.getState().setSavedProduct('two', true);
    await Promise.resolve();
    expect(api.setSavedListItem).toHaveBeenCalledTimes(1);
    expect(useStore.getState().savedProducts).toEqual([]);
    finish(['one']);
    await expect(first).resolves.toEqual({ persisted: true });
    await expect(second).resolves.toEqual({ persisted: true });
    expect(useStore.getState().savedProducts).toEqual(['one', 'two']);
  });

  it('keeps saved items on failure and permits a confirmed retry', async () => {
    useStore.setState({ savedProducts: ['one'] });
    api.setSavedListItem.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([]);
    await expect(useStore.getState().setSavedProduct('one', false)).rejects.toThrow('offline');
    expect(useStore.getState().savedProducts).toEqual(['one']);
    await useStore.getState().setSavedProduct('one', false);
    expect(useStore.getState().savedProducts).toEqual([]);
  });

  it('does not adopt a previous account response after sign-out', async () => {
    let finish!: (ids: string[]) => void;
    api.setSavedListItem.mockImplementationOnce(() => new Promise<string[]>((resolve) => { finish = resolve; }));
    const request = useStore.getState().setSavedProduct('one', true);
    const rejected = expect(request).rejects.toThrow('session changed');
    await Promise.resolve();
    useStore.setState({ currentUser: null, isAuthenticated: false, savedProducts: [] });
    finish(['one']);
    await rejected;
    expect(useStore.getState().savedProducts).toEqual([]);
  });

  it('distinguishes a device-only guest save from a persisted account save', async () => {
    useStore.setState({ currentUser: null, isAuthenticated: false });
    await expect(useStore.getState().setSavedProduct('one', true)).resolves.toEqual({ persisted: false });
    expect(useStore.getState().savedProducts).toEqual(['one']);
    expect(api.setSavedListItem).not.toHaveBeenCalled();
  });

  it('serializes compatibility calls with awaited saves', async () => {
    api.setSavedListItem.mockResolvedValueOnce(['one']).mockResolvedValueOnce(['one', 'two']);
    useStore.getState().toggleSavedProduct('one');
    await useStore.getState().setSavedProduct('two', true);
    expect(api.setSavedListItem.mock.calls.map((call) => call.slice(0, 3))).toEqual([
      ['saved', 'one', 'add'], ['saved', 'two', 'add'],
    ]);
    expect(useStore.getState().savedProducts).toEqual(['one', 'two']);
  });

  it('rejects an acknowledgement that does not contain the requested saved state', async () => {
    api.setSavedListItem.mockResolvedValueOnce([]);
    await expect(useStore.getState().setSavedProduct('one', true)).rejects.toThrow('could not be confirmed');
    expect(useStore.getState().savedProducts).toEqual([]);
  });

  it('does not publish a local save as account-confirmed when adoption fails', async () => {
    useStore.setState({ savedProducts: ['local-only'] });
    api.setSavedListItem.mockRejectedValueOnce(new Error('offline'));

    await expect(useStore.getState().hydrateSavedLists()).rejects.toThrow('offline');

    // Failed adoption must not erase the on-device save or claim a canonical
    // server list that includes an unconfirmed listing.
    expect(useStore.getState().savedProducts).toEqual(['local-only']);
  });

  it('requires each local save adoption response to confirm membership', async () => {
    useStore.setState({ savedProducts: ['local-only'] });
    api.setSavedListItem.mockResolvedValueOnce([]);

    await expect(useStore.getState().hydrateSavedLists()).rejects.toThrow('could not be confirmed');
    expect(useStore.getState().savedProducts).toEqual(['local-only']);
  });

  it('returns the freshly hydrated canonical list after adopting local saves', async () => {
    const adoptedListing = {
      id: 'local-only', sellerId: 'seller', avatar: '', rating: 0, reviewCount: 0,
      title: 'Local item', price: 12, images: ['https://example.test/item.jpg'],
    } as unknown as import('../domain').Listing;
    useStore.setState({ savedProducts: ['local-only'] });
    let savedFetchCount = 0;
    api.fetchSavedList.mockImplementation(async (list: string) => {
      if (list === 'wishlist') return { itemIds: [], items: [] };
      savedFetchCount += 1;
      return savedFetchCount === 1
        ? { itemIds: [], items: [] }
        : { itemIds: ['local-only', 'remote-added'], items: [adoptedListing] };
    });
    api.setSavedListItem.mockResolvedValueOnce(['local-only']);

    const result = await useStore.getState().hydrateSavedLists();

    expect(result?.saved.itemIds).toEqual(['local-only', 'remote-added']);
    expect(result?.saved.items).toEqual([adoptedListing]);
    expect(useStore.getState().savedProducts).toEqual(['local-only', 'remote-added']);
    expect(api.fetchSavedList).toHaveBeenCalledTimes(3); // wishlist + initial saved + canonical saved
  });

  it('does not let a saved-list read overwrite a newer write', async () => {
    const revision = useStore.getState().getSavedProductRevision();
    api.setSavedListItem.mockResolvedValueOnce(['one']);
    await useStore.getState().setSavedProduct('one', true);

    expect(useStore.getState().commitSavedProductsFromHydration([], revision, getAccountScope())).toBe(false);
    expect(useStore.getState().savedProducts).toEqual(['one']);
  });
});
