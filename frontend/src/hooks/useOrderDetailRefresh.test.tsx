import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const services = vi.hoisted(() => ({
  getOrder: vi.fn(),
  getOrderParcelEvents: vi.fn(),
  getOrderReview: vi.fn(),
  getOrderAuthentication: vi.fn(),
  getOrderLedger: vi.fn(),
  cancelOrder: vi.fn(),
  deliverOrder: vi.fn(),
}));
const focusState = vi.hoisted(() => ({ focused: false }));
const stableMocks = vi.hoisted(() => ({
  t: (key: string) => key,
  loadSupportTicketsForOrderFromApi: vi.fn(),
}));

vi.mock('@react-navigation/native', async () => {
  const React = await import('react');
  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      React.useEffect(() => focusState.focused ? callback() : undefined, [callback, focusState.focused]);
    },
  };
});
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ refreshListings: vi.fn() }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: stableMocks.t }) }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock('../store/useStore', () => ({ useStore: (selector: (state: object) => unknown) => selector({ loadSupportTicketsForOrderFromApi: stableMocks.loadSupportTicketsForOrderFromApi }) }));
vi.mock('../services/commerceApi', () => services);
vi.mock('../services/reviewApi', () => ({ getOrderReview: services.getOrderReview }));
vi.mock('../lib/apiClient', () => ({ parseApiError: (error: unknown) => ({ message: String(error) }) }));

import { useOrderDetail } from './useOrderDetail';
import type { CommerceOrder, OrderAuthentication, OrderLedgerEntry, OrderParcelEvent } from '../services/commerceApi';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

function renderHook(initialOrderId = 'order-1') {
  const result = { current: undefined as unknown as ReturnType<typeof useOrderDetail> };
  function Probe({ orderId }: { orderId: string }) {
    result.current = useOrderDetail(orderId);
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Probe orderId={initialOrderId} />); });
  return {
    result,
    rerender: (orderId = initialOrderId) => act(() => renderer.update(<Probe orderId={orderId} />)),
    unmount: () => act(() => renderer.unmount()),
  };
}

const order = (status: string, id = 'order-1') => ({ id, status, verificationRequested: false } as CommerceOrder);

beforeEach(() => {
  vi.clearAllMocks();
  focusState.focused = false;
  services.getOrderParcelEvents.mockResolvedValue([] as OrderParcelEvent[]);
  services.getOrderReview.mockResolvedValue(null);
  services.getOrderAuthentication.mockResolvedValue(null);
  services.getOrderLedger.mockResolvedValue([]);
});

afterEach(() => vi.useRealTimers());

describe('useOrderDetail refresh ordering', () => {
  it('keeps the newest order when an older poll resolves after a manual refresh', async () => {
    const older = deferred<CommerceOrder>();
    const newer = deferred<CommerceOrder>();
    services.getOrder.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const { result, unmount } = renderHook();

    let oldRefresh!: Promise<CommerceOrder | null | undefined>;
    let newRefresh!: Promise<CommerceOrder | null | undefined>;
    act(() => { oldRefresh = result.current.refreshOrder(false); });
    act(() => { newRefresh = result.current.refreshOrder(true); });

    await act(async () => {
      newer.resolve(order('shipped'));
      await newRefresh;
    });
    expect(result.current.backendOrder?.status).toBe('shipped');
    expect(result.current.isRefreshing).toBe(false);

    await act(async () => {
      older.resolve(order('created'));
      await oldRefresh;
    });
    expect(result.current.backendOrder?.status).toBe('shipped');
    unmount();
  });

  it('hides the old order and its projections on route change, including after the new load fails', async () => {
    const oldPending = deferred<CommerceOrder>();
    const verifiedOrder = { ...order('paid'), verificationRequested: true };
    const authentication: OrderAuthentication = { requested: true, status: 'request_pending', request: null };
    services.getOrder
      .mockResolvedValueOnce(verifiedOrder)
      .mockRejectedValueOnce(new Error('temporary order refresh failure'))
      .mockReturnValueOnce(oldPending.promise)
      .mockRejectedValueOnce(new Error('order-2 unavailable'));
    services.getOrderAuthentication.mockResolvedValue(authentication);
    services.getOrderParcelEvents.mockResolvedValue([{
      id: 1, provider: 'carrier', eventType: 'in_transit', providerEventId: null,
      trackingId: null, occurredAt: null, receivedAt: '2026-11-14T10:00:00.000Z', payload: {},
    } satisfies OrderParcelEvent]);
    const { result, rerender, unmount } = renderHook();

    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.backendOrder?.id).toBe('order-1');
    expect(result.current.orderAuthentication).toEqual(authentication);
    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.backendOrder?.id).toBe('order-1');
    expect(result.current.orderAuthentication).toEqual(authentication);
    let oldRefresh!: Promise<CommerceOrder | null | undefined>;
    act(() => { oldRefresh = result.current.refreshOrder(false); });

    rerender('order-2');
    expect(result.current.backendOrder).toBeNull();
    expect(result.current.parcelEvents).toEqual([]);
    expect(result.current.orderAuthentication).toBeNull();
    expect(result.current.isInitialLoading).toBe(true);

    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.backendOrder).toBeNull();
    expect(result.current.isInitialLoading).toBe(false);
    expect(result.current.loadError).toBe('detail.loadFailed');

    await act(async () => {
      oldPending.resolve(order('created'));
      await oldRefresh;
    });
    expect(result.current.backendOrder).toBeNull();
    expect(result.current.loadError).toBe('detail.loadFailed');
    unmount();
  });

  it('keeps polling stopped while blurred across an order route change, then resumes on refocus', async () => {
    vi.useFakeTimers();
    services.getOrder.mockImplementation(async (id: string) => order('created', id));
    const { result, rerender, unmount } = renderHook();
    await act(async () => { await result.current.refreshOrder(false); });

    focusState.focused = true;
    rerender();
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(vi.getTimerCount()).toBe(1);

    focusState.focused = false;
    rerender();
    expect(vi.getTimerCount()).toBe(0);
    const callsWhenBlurred = services.getOrder.mock.calls.length;

    rerender('order-2');
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(services.getOrder).toHaveBeenCalledTimes(callsWhenBlurred);
    expect(result.current.backendOrder).toBeNull();

    focusState.focused = true;
    rerender('order-2');
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });
    expect(result.current.backendOrder?.id).toBe('order-2');
    expect(vi.getTimerCount()).toBe(1);
    unmount();
  });

  it('does not let interval polls supersede a slow poll forever', async () => {
    vi.useFakeTimers();
    services.getOrder.mockResolvedValueOnce(order('created'));
    const slowPoll = deferred<CommerceOrder>();
    services.getOrder.mockReturnValueOnce(slowPoll.promise).mockResolvedValue(order('shipped'));
    const { result, rerender, unmount } = renderHook();
    await act(async () => { await result.current.refreshOrder(false); });

    focusState.focused = true;
    rerender();
    await act(async () => { await Promise.resolve(); });

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(services.getOrder).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(services.getOrder).toHaveBeenCalledTimes(2);

    await act(async () => { slowPoll.resolve(order('shipped')); });
    expect(result.current.backendOrder?.status).toBe('shipped');
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(services.getOrder).toHaveBeenCalledTimes(3);
    unmount();
  });
});

describe('useOrderDetail money-movement ledger read', () => {
  const chargeEntry = {
    id: 1,
    direction: 'debit',
    amountGbp: 25,
    sourceType: 'order_payment',
    lineType: 'buyer_charge',
    createdAt: '2026-08-12T10:00:00.000Z',
    account: { ownerType: 'user', ownerId: 'buyer-1', code: 'buyer_spend' },
    counterparty: { ownerType: 'platform', ownerId: 'platform', code: 'escrow_liability' },
  } satisfies OrderLedgerEntry;

  it('publishes the ledger projection alongside the order on every refresh', async () => {
    services.getOrder.mockResolvedValue(order('paid'));
    services.getOrderLedger.mockResolvedValue([chargeEntry]);
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.orderLedger).toEqual([chargeEntry]);
    // A refund posted after mount lands on the next cycle without a re-mount
    // — the mutation propagates to its full surface set.
    services.getOrderLedger.mockResolvedValue([
      chargeEntry,
      { ...chargeEntry, id: 2, direction: 'credit', sourceType: 'refund', lineType: 'buyer_refund', amountGbp: 25 },
    ]);
    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.orderLedger).toHaveLength(2);
    unmount();
  });

  it('keeps the last readable projection when a ledger poll fails — never blanks, never fabricates', async () => {
    services.getOrder.mockResolvedValue(order('paid'));
    services.getOrderLedger.mockResolvedValue([chargeEntry]);
    const { result, unmount } = renderHook();
    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.orderLedger).toEqual([chargeEntry]);

    services.getOrderLedger.mockRejectedValue(new Error('ledger read dropped'));
    await act(async () => { await result.current.refreshOrder(false); });
    // The order surface still renders; the money already read stays readable.
    expect(result.current.backendOrder?.status).toBe('paid');
    expect(result.current.orderLedger).toEqual([chargeEntry]);
    unmount();
  });

  it('a gated read (null) hides the projection instead of reading it as empty', async () => {
    services.getOrder.mockResolvedValue(order('paid'));
    services.getOrderLedger.mockResolvedValue(null);
    const { result, unmount } = renderHook();

    await act(async () => { await result.current.refreshOrder(false); });
    // null is "no readable projection" — the section stays absent, which is
    // distinct from the projection having answered with [].
    expect(result.current.orderLedger).toBeNull();
    unmount();
  });

  it('hides the old order\'s ledger on route change', async () => {
    services.getOrder.mockImplementation(async (id: string) => order('paid', id));
    services.getOrderLedger.mockResolvedValue([chargeEntry]);
    const { result, rerender, unmount } = renderHook();
    await act(async () => { await result.current.refreshOrder(false); });
    expect(result.current.orderLedger).toEqual([chargeEntry]);

    rerender('order-2');
    expect(result.current.orderLedger).toBeNull();
    unmount();
  });
});
