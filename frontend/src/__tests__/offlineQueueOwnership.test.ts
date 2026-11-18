import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountScope, setAccountScope } from '../lib/accountScope';

const network = vi.hoisted(() => ({ getNetworkStateAsync: vi.fn() }));
vi.mock('expo-network', () => network);
vi.mock('../lib/sentry', () => ({ Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() } }));

import {
  isNonReplayableCollectionCreate,
  isNonReplayableLegacyWrite,
  selectDeadLetterCount,
  selectPendingCount,
  useOfflineQueue,
} from '../lib/offlineQueue';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

beforeEach(() => {
  setAccountScope('account-a');
  useOfflineQueue.setState({ queue: [], deadLetterQueue: [], isProcessing: false });
  network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: true });
});
afterEach(() => setAccountScope(null));

describe('owner-bound offline replay', () => {
  it('identifies only POSTs to the collection create endpoint across API base prefixes', () => {
    expect(isNonReplayableCollectionCreate({
      url: 'https://api.test/api/v1/collections?source=legacy', options: { method: 'post' },
    })).toBe(true);
    expect(isNonReplayableCollectionCreate({ url: '/api/v1/collections/', options: { method: 'POST' } })).toBe(true);
    expect(isNonReplayableCollectionCreate({ url: '/api/v1/collections/collection-1/items', options: { method: 'POST' } })).toBe(false);
    expect(isNonReplayableCollectionCreate({ url: '/api/v1/collections', options: { method: 'PATCH' } })).toBe(false);
    expect(isNonReplayableCollectionCreate({ url: '/api/v1/not-collections', options: { method: 'POST' } })).toBe(false);
  });

  it('identifies only the legacy raw wishlist POST as a review-only write', () => {
    expect(isNonReplayableLegacyWrite({
      url: 'https://api.test/api/v1/users/me/wishlist?source=legacy', options: { method: 'post' },
    })).toBe(true);
    expect(isNonReplayableLegacyWrite({ url: '/api/v1/users/me/wishlist/', options: { method: 'POST' } })).toBe(true);
    expect(isNonReplayableLegacyWrite({ url: '/api/v1/users/me/wishlist/item-1', options: { method: 'POST' } })).toBe(false);
    expect(isNonReplayableLegacyWrite({ url: '/api/v1/users/me/wishlist', options: { method: 'PATCH' } })).toBe(false);
    expect(isNonReplayableLegacyWrite({ url: '/api/v1/users/other/wishlist', options: { method: 'POST' } })).toBe(false);
  });

  it('quarantines an owned legacy wishlist POST without replay and keeps it review-only', async () => {
    const legacyWishlist = { id: 'legacy-wishlist', ownerId: 'account-a',
      url: 'https://api.test/api/v1/users/me/wishlist',
      options: { method: 'POST', body: '{"listingId":"item-1"}' }, timestamp: 0, retryCount: 0 };
    const otherOwner = { ...legacyWishlist, id: 'other-owner-wishlist', ownerId: 'account-b' };
    useOfflineQueue.setState({ queue: [legacyWishlist, otherOwner] });
    const send = vi.fn(async () => new Response('{}'));

    await useOfflineQueue.getState().flushQueue(send);

    expect(send).not.toHaveBeenCalled();
    expect(useOfflineQueue.getState().queue).toEqual([otherOwner]);
    expect(useOfflineQueue.getState().deadLetterQueue).toEqual([
      expect.objectContaining({
        ...legacyWishlist,
        lastError: expect.stringContaining('Check your wishlist'),
      }),
    ]);
    useOfflineQueue.getState().retryDeadLetter(legacyWishlist.id);
    useOfflineQueue.getState().retryAllDeadLetters();
    expect(useOfflineQueue.getState().deadLetterQueue.map((item) => item.id)).toEqual([legacyWishlist.id]);
    expect(useOfflineQueue.getState().queue).toEqual([otherOwner]);
    expect(send).not.toHaveBeenCalled();
  });

  it('moves owned legacy collection creates to review before checking connectivity', async () => {
    const queue = useOfflineQueue.getState();
    const collection = { id: 'legacy-create', ownerId: 'account-a', url: 'https://api.test/api/v1/collections',
      options: { method: 'POST', body: '{"name":"Autumn"}' }, timestamp: 0, retryCount: 0 };
    const ordinary = { id: 'ordinary', ownerId: 'account-a', url: 'https://api.test/api/v1/saved-searches',
      options: { method: 'POST', body: '{}' }, timestamp: 1, retryCount: 0 };
    const otherOwnerCollection = { ...collection, id: 'other-owner-create', ownerId: 'account-b' };
    useOfflineQueue.setState({ queue: [collection, ordinary, otherOwnerCollection] });
    network.getNetworkStateAsync.mockResolvedValueOnce({ isInternetReachable: false });

    const send = vi.fn(async () => new Response('{}'));
    await queue.flushQueue(send);

    expect(send).not.toHaveBeenCalled();
    expect(useOfflineQueue.getState().queue).toEqual([ordinary, otherOwnerCollection]);
    expect(useOfflineQueue.getState().deadLetterQueue).toEqual([
      expect.objectContaining({
        ...collection,
        lastError: expect.stringContaining('Check your collections'),
      }),
    ]);
  });

  it('still replays ordinary collection child requests', async () => {
    const queue = useOfflineQueue.getState();
    queue.pushToQueue('https://api.test/api/v1/collections/collection-1/items', { method: 'POST', body: '{}' });
    const send = vi.fn(async () => new Response('{}'));

    await queue.flushQueue(send);

    expect(send).toHaveBeenCalledOnce();
    expect(useOfflineQueue.getState().queue).toHaveLength(0);
    expect(useOfflineQueue.getState().deadLetterQueue).toHaveLength(0);
  });

  it('keeps legacy collection creates in review during single and retry-all actions', async () => {
    const collection = { id: 'legacy-create', ownerId: 'account-a', url: 'https://api.test/api/v1/collections',
      options: { method: 'POST', body: '{}' }, timestamp: 0, retryCount: 0 };
    const ordinary = { id: 'ordinary', ownerId: 'account-a', url: 'https://api.test/action',
      options: { method: 'POST', body: '{}' }, timestamp: 1, retryCount: 9 };
    const otherOwner = { id: 'other-owner', ownerId: 'account-b', url: 'https://api.test/action',
      options: { method: 'POST', body: '{}' }, timestamp: 2, retryCount: 9 };
    useOfflineQueue.setState({ deadLetterQueue: [collection, ordinary, otherOwner] });
    network.getNetworkStateAsync.mockResolvedValue({ isInternetReachable: false });

    useOfflineQueue.getState().retryDeadLetter(collection.id);
    expect(useOfflineQueue.getState().deadLetterQueue.map((item) => item.id)).toEqual([
      collection.id, ordinary.id, otherOwner.id,
    ]);
    expect(useOfflineQueue.getState().queue).toEqual([]);

    useOfflineQueue.getState().retryAllDeadLetters();
    await vi.waitFor(() => expect(useOfflineQueue.getState().isProcessing).toBe(false));
    expect(useOfflineQueue.getState().queue).toMatchObject([
      expect.objectContaining({ id: ordinary.id, ownerId: 'account-a', retryCount: 0 }),
    ]);
    expect(useOfflineQueue.getState().deadLetterQueue.map((item) => item.id)).toEqual([
      collection.id, otherOwner.id,
    ]);
  });

  it('does not replay, deduplicate or discard another account or legacy work', async () => {
    const queue = useOfflineQueue.getState();
    const a = queue.pushToQueue('https://api.test/action', { method: 'POST', body: '{}' });
    const legacy = { id: 'legacy', url: 'https://api.test/legacy', options: { method: 'POST' }, timestamp: 0, retryCount: 0 };
    useOfflineQueue.setState((state) => ({ queue: [...state.queue, legacy] }));
    setAccountScope('account-b');
    const b = queue.pushToQueue('https://api.test/action', { method: 'POST', body: '{}' });
    expect(useOfflineQueue.getState().queue.map((entry) => entry.id)).toEqual([a, 'legacy', b]);
    expect(selectPendingCount(useOfflineQueue.getState())).toBe(1);
    const send = vi.fn(async () => new Response('{}'));
    await queue.flushQueue(send);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0]).toEqual(['https://api.test/action', expect.any(Object), expect.objectContaining({ ownerId: 'account-b' })]);
    queue.clearQueue();
    expect(useOfflineQueue.getState().queue.map((entry) => entry.id)).toEqual([a, 'legacy']);
    setAccountScope('account-a');
    await queue.flushQueue(send);
    expect(send).toHaveBeenCalledTimes(2);
    expect(useOfflineQueue.getState().queue).toEqual([legacy]);
  });

  it('does not send after ownership changes during network preflight', async () => {
    const pending = deferred<{ isInternetReachable: boolean }>();
    network.getNetworkStateAsync.mockReturnValueOnce(pending.promise);
    useOfflineQueue.getState().pushToQueue('https://api.test/action', { method: 'POST' });
    const send = vi.fn();
    const flush = useOfflineQueue.getState().flushQueue(send);
    setAccountScope('account-b');
    pending.resolve({ isInternetReachable: true });
    await flush;
    expect(send).not.toHaveBeenCalled();
    expect(useOfflineQueue.getState().queue).toHaveLength(1);
    expect(useOfflineQueue.getState().isProcessing).toBe(false);
  });

  it('vetoes a stale completion and stops the next queued write on logout', async () => {
    const response = deferred<Response>();
    const queue = useOfflineQueue.getState();
    queue.pushToQueue('https://api.test/first', { method: 'POST' });
    queue.pushToQueue('https://api.test/second', { method: 'POST' });
    const send = vi.fn(() => response.promise);
    const flush = queue.flushQueue(send);
    await vi.waitFor(() => expect(send).toHaveBeenCalledOnce());
    setAccountScope(null);
    response.resolve(new Response('{}'));
    await flush;
    expect(send).toHaveBeenCalledOnce();
    expect(useOfflineQueue.getState().queue).toHaveLength(2);
    expect(selectPendingCount(useOfflineQueue.getState())).toBe(0);
  });

  it('keeps retries and destructive acknowledgement scoped to the owner', () => {
    const entry = (ownerId: string | undefined, id: string) => ({ ownerId, id, url: 'https://api.test/action', options: { method: 'POST' }, timestamp: 0, retryCount: 9 });
    useOfflineQueue.setState({ deadLetterQueue: [entry('account-a', 'a'), entry('account-b', 'b'), entry(undefined, 'legacy')] });
    expect(selectDeadLetterCount(useOfflineQueue.getState())).toBe(1);
    useOfflineQueue.getState().dismissDeadLetter('b');
    useOfflineQueue.getState().clearDeadLetters();
    expect(useOfflineQueue.getState().deadLetterQueue.map((item) => item.id)).toEqual(['b', 'legacy']);
  });

  it('strips credentials and rejects lossy body serialization', () => {
    const queue = useOfflineQueue.getState();
    queue.pushToQueue('https://api.test/action', { method: 'POST', body: '{}', headers: { Authorization: 'Bearer private', Cookie: 'secret', 'Content-Type': 'application/json' } });
    const saved = JSON.stringify(useOfflineQueue.getState().queue);
    expect(saved).not.toContain('private');
    expect(saved).not.toContain('secret');
    const body = new FormData(); body.append('file', 'important');
    expect(() => queue.pushToQueue('https://api.test/upload', { method: 'POST', body })).toThrow('cannot be saved');
    setAccountScope(null);
    expect(() => queue.pushToQueue('https://api.test/guest', { method: 'POST' })).toThrow('signed-in account');
  });

  it('keeps permanent server rejection visible as failed work', async () => {
    const queue = useOfflineQueue.getState();
    const id = queue.pushToQueue('https://api.test/action', { method: 'POST', body: '{}' });
    await queue.flushQueue(vi.fn(async () => new Response('{}', { status: 422 })));
    expect(useOfflineQueue.getState().queue).toHaveLength(0);
    expect(useOfflineQueue.getState().deadLetterQueue).toEqual([
      expect.objectContaining({ id, ownerId: 'account-a', lastError: 'Server rejected this action (422).' }),
    ]);
    expect(selectDeadLetterCount(useOfflineQueue.getState())).toBe(1);
  });

  it('keeps identical payloads with different immutable mutation keys', () => {
    const queue = useOfflineQueue.getState();
    const input = { method: 'POST', body: '{"text":"hello"}' };
    queue.pushToQueue('https://api.test/message', { ...input, headers: { 'X-Idempotency-Key': 'first' } });
    queue.pushToQueue('https://api.test/message', { ...input, headers: { 'X-Idempotency-Key': 'second' } });
    queue.pushToQueue('https://api.test/message', { ...input, headers: { 'X-Idempotency-Key': 'second' } });
    expect(useOfflineQueue.getState().queue).toHaveLength(2);
  });

  it('refuses overflow without deleting any saved action', () => {
    const queue = useOfflineQueue.getState();
    for (let i = 0; i < 100; i++) queue.pushToQueue(`https://api.test/action/${i}`, { method: 'POST' });
    expect(() => queue.pushToQueue('https://api.test/overflow', { method: 'POST' })).toThrow('queue is full');
    expect(useOfflineQueue.getState().queue).toHaveLength(100);
    expect(useOfflineQueue.getState().queue[0].url).toBe('https://api.test/action/0');
  });

  it('single-flights concurrent flushes before the first await', async () => {
    const pending = deferred<{ isInternetReachable: boolean }>();
    network.getNetworkStateAsync.mockReturnValueOnce(pending.promise);
    useOfflineQueue.getState().pushToQueue('https://api.test/action', { method: 'POST' }, getAccountScope());
    const send = vi.fn(async () => new Response('{}'));
    const first = useOfflineQueue.getState().flushQueue(send);
    const second = useOfflineQueue.getState().flushQueue(send);
    pending.resolve({ isInternetReachable: true });
    await Promise.all([first, second]);
    expect(send).toHaveBeenCalledOnce();
  });
});
