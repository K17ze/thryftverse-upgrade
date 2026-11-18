import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Listing } from '../../services/listingsApi';
import { useItemDetailActions } from './useItemDetailActions';
import { isQueuedPriceAlertWrite } from '../../services/priceAlertsApi';

const mocks = vi.hoisted(() => ({
  getStatus: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  show: vi.fn(),
  requireAuth: vi.fn(),
  queue: [] as Array<{ id: string; ownerId: string; url: string; options: RequestInit }>,
  deadLetterQueue: [] as Array<{ id: string; ownerId: string; url: string; options: RequestInit }>,
}));

vi.mock('../../store/useStore', () => ({
  useStore: (selector: (state: Record<string, unknown>) => unknown) => selector({
    isWishlisted: () => false,
    toggleWishlist: vi.fn(),
    isItemSavedAnywhere: () => false,
    upsertConversation: vi.fn(),
  }),
}));
vi.mock('../../context/ToastContext', () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock('../useHaptic', () => ({ useHaptic: () => ({ light: vi.fn(), selection: vi.fn(), patterns: { like: vi.fn() } }) }));
vi.mock('../useSignupWall', () => ({ useSignupWall: () => ({ requireAuth: mocks.requireAuth }) }));
vi.mock('../../services/chatApi', () => ({ createDmConversationOnApi: vi.fn() }));
vi.mock('../../services/listingsApi', () => ({ trackListingInteraction: vi.fn() }));
vi.mock('../../services/priceAlertsApi', () => ({
  getPriceAlertStatus: mocks.getStatus,
  enablePriceAlert: mocks.enable,
  disablePriceAlert: mocks.disable,
  isQueuedPriceAlertWrite: (request: { ownerId?: string; url: string; options: RequestInit }, listingId: string, ownerId?: string) =>
    Boolean(ownerId && request.ownerId === ownerId && request.url.endsWith('/price-alerts')
      && JSON.parse(String(request.options.body ?? '{}')).listingId === listingId),
  usePriceAlertPendingWriteState: (listingId?: string, ownerId?: string) => ({
    queued: mocks.queue.some((request) => Boolean(ownerId && request.ownerId === ownerId && request.url.endsWith('/price-alerts') && JSON.parse(String(request.options.body ?? '{}')).listingId === listingId)),
    deadLetter: mocks.deadLetterQueue.some((request) => Boolean(ownerId && request.ownerId === ownerId && request.url.endsWith('/price-alerts') && JSON.parse(String(request.options.body ?? '{}')).listingId === listingId)),
  }),
  getPriceAlertPendingWriteState: (listingId: string, ownerId?: string) => ({
    queued: mocks.queue.some((request) => Boolean(ownerId && request.ownerId === ownerId && request.url.endsWith('/price-alerts') && JSON.parse(String(request.options.body ?? '{}')).listingId === listingId)),
    deadLetter: mocks.deadLetterQueue.some((request) => Boolean(ownerId && request.ownerId === ownerId && request.url.endsWith('/price-alerts') && JSON.parse(String(request.options.body ?? '{}')).listingId === listingId)),
  }),
}));
vi.mock('../../platform/product', () => ({ ProductAnalytics: { sellerProfileOpen: vi.fn(), sellerMessageStart: vi.fn(), itemShare: vi.fn() } }));
vi.mock('../../analytics/track', () => ({ track: vi.fn() }));
vi.mock('../../navigation/openProfile', () => ({ openProfile: vi.fn() }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function makeContext(itemId: string, userId = 'buyer-1') {
  return {
    listing: { id: itemId, sellerId: 'seller-1' } as Listing,
    expectedItemId: itemId,
    seller: null,
    currentUserId: userId,
    navigation: { navigate: vi.fn() } as never,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.queue = [];
  mocks.deadLetterQueue = [];
  mocks.requireAuth.mockReturnValue(true);
  mocks.enable.mockResolvedValue('alert-1');
  mocks.disable.mockResolvedValue(undefined);
});

describe('PDP price alert state', () => {
  it('does not expose or toggle the previous listing state while the next status is loading', async () => {
    const statusA = deferred<boolean>();
    const statusB = deferred<boolean>();
    mocks.getStatus.mockReturnValueOnce(statusA.promise).mockReturnValueOnce(statusB.promise);
    let result!: ReturnType<typeof useItemDetailActions>;
    function Harness({ id }: { id: string }) { result = useItemDetailActions(makeContext(id)); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness id="listing-a" />); });
    await act(async () => { statusA.resolve(true); await statusA.promise; });
    expect(result.priceAlertEnabled).toBe(true);

    await act(async () => { tree.update(<Harness id="listing-b" />); });
    expect(result.priceAlertStatusKnown).toBe(false);
    expect(result.priceAlertLoading).toBe(true);
    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(mocks.disable).not.toHaveBeenCalled();
    expect(mocks.enable).not.toHaveBeenCalled();

    statusA.resolve(false);
    expect(result.priceAlertStatusKnown).toBe(false);
    await act(async () => { statusB.resolve(false); await statusB.promise; });
    expect(result.priceAlertStatusKnown).toBe(true);
    expect(result.priceAlertEnabled).toBe(false);
    act(() => tree.unmount());
  });

  it('blocks repeated toggles and keeps a queued intent pending instead of trusting a stale GET', async () => {
    mocks.getStatus.mockResolvedValue(false);
    let result!: ReturnType<typeof useItemDetailActions>;
    function Harness() { result = useItemDetailActions(makeContext('listing-a')); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    expect(result.priceAlertStatusKnown).toBe(true);

    mocks.enable.mockImplementationOnce(async () => {
      mocks.queue = [{
        id: 'queued-1', ownerId: 'buyer-1', url: 'https://api.example/api/v1/price-alerts',
        options: { method: 'POST', body: JSON.stringify({ listingId: 'listing-a' }) },
      }];
      throw Object.assign(new Error('queued'), { details: { status: 'queued' } });
    });
    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(mocks.enable).toHaveBeenCalledOnce();
    expect(result.priceAlertEnabled).toBe(true);
    expect(result.priceAlertError).toBe(true);
    expect(result.priceAlertQueued).toBe(true);
    expect(result.priceAlertLoading).toBe(true);
    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(mocks.disable).not.toHaveBeenCalled();
    expect(mocks.getStatus).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('restores confirmed state and permits retry after a definitive 4xx rejection', async () => {
    mocks.getStatus.mockResolvedValue(false);
    mocks.enable.mockRejectedValueOnce(Object.assign(new Error('Listing is no longer active'), { status: 404 }));
    let result!: ReturnType<typeof useItemDetailActions>;
    function Harness() { result = useItemDetailActions(makeContext('listing-a')); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    expect(result.priceAlertStatusKnown).toBe(true);

    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(result.priceAlertEnabled).toBe(false);
    expect(result.priceAlertError).toBe(false);
    expect(result.priceAlertUnknown).toBe(false);
    expect(mocks.getStatus).toHaveBeenCalledOnce();
    expect(mocks.show).toHaveBeenCalledWith('Could not update price alert. Try again.', 'error');
    act(() => tree.unmount());
  });

  it('keeps a 408 timeout outcome uncertain when the status read still shows the old value', async () => {
    mocks.getStatus.mockResolvedValue(false);
    mocks.enable.mockRejectedValueOnce(Object.assign(new Error('Request timed out'), { status: 408 }));
    let result!: ReturnType<typeof useItemDetailActions>;
    function Harness() { result = useItemDetailActions(makeContext('listing-a')); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });

    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(result.priceAlertEnabled).toBe(false);
    expect(result.priceAlertError).toBe(true);
    expect(result.priceAlertUnknown).toBe(true);
    expect(mocks.getStatus).toHaveBeenCalledTimes(2);
    expect(mocks.show).toHaveBeenCalledWith('Could not confirm the price alert update. Check the status again.', 'error');
    act(() => tree.unmount());
  });

  it('lets a signed-out user reach the signup wall without loading account status', async () => {
    mocks.getStatus.mockResolvedValue(false);
    mocks.requireAuth.mockReturnValue(false);
    let result!: ReturnType<typeof useItemDetailActions>;
    function Harness() { result = useItemDetailActions(makeContext('listing-a', '')); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(mocks.requireAuth).toHaveBeenCalledWith('save_item');
    expect(mocks.getStatus).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('keeps a dead-lettered alert blocked and directs recovery to Settings', async () => {
    mocks.deadLetterQueue = [{
      id: 'dead-1', ownerId: 'buyer-1', url: 'https://api.example/api/v1/price-alerts',
      options: { method: 'POST', body: JSON.stringify({ listingId: 'listing-a' }) },
    }];
    let result!: ReturnType<typeof useItemDetailActions>;
    function Harness() { result = useItemDetailActions(makeContext('listing-a')); return null; }
    let tree!: TestRenderer.ReactTestRenderer;
    await act(async () => { tree = TestRenderer.create(<Harness />); });
    expect(result.priceAlertDeadLetter).toBe(true);
    expect(result.priceAlertLoading).toBe(false);
    expect(result.priceAlertError).toBe(true);
    expect(mocks.getStatus).not.toHaveBeenCalled();
    await act(async () => { await result.handleTogglePriceAlert(); });
    expect(mocks.enable).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });
});

describe('queued price alert write matching', () => {
  it('only matches a write for the same listing and account', () => {
    const request = {
      id: 'q1', ownerId: 'buyer-1', url: 'https://api.example/api/v1/price-alerts',
      options: { method: 'DELETE', body: JSON.stringify({ listingId: 'listing-a' }) },
    };
    expect(isQueuedPriceAlertWrite(request, 'listing-a', 'buyer-1')).toBe(true);
    expect(isQueuedPriceAlertWrite(request, 'listing-b', 'buyer-1')).toBe(false);
    expect(isQueuedPriceAlertWrite(request, 'listing-a', 'buyer-2')).toBe(false);
  });
});
