import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { User } from '../domain';
import { buildClosetBoards } from '../domain/closet';

const api = vi.hoisted(() => ({
  setSavedListItem: vi.fn(), listCollections: vi.fn(), getCollection: vi.fn(),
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
}));
import { useStore } from '../store/useStore';

const user: User = {
  id: 'save-test-user', username: 'buyer', avatar: '', rating: 0, reviewCount: 0,
  location: '', followers: 0, following: 0, isVerified: false, badges: [], lastSeen: '', listingCount: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  useStore.setState({ currentUser: user, isAuthenticated: true, savedProducts: [] });
});

describe('collection refresh ownership', () => {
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
});
