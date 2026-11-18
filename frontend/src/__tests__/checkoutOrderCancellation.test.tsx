import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const services = vi.hoisted(() => ({
  cancelOrder: vi.fn(), getOrder: vi.fn(), invalidateQueries: vi.fn(), refreshListings: vi.fn(),
}));
vi.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: vi.fn() }) },
  Platform: { OS: 'android' },
  I18nManager: { isRTL: false },
}));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({}), useFocusEffect: () => undefined }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: services.invalidateQueries }) }));
vi.mock('@stripe/stripe-react-native', () => ({ confirmPlatformPayPayment: vi.fn(), PlatformPay: {}, PlatformPayError: {} }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ refreshListings: services.refreshListings }) }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../hooks/useNotifications', () => ({ useNotifications: () => ({ showError: vi.fn(), showInfo: vi.fn() }) }));
vi.mock('../platform/payments/stripeMobile', () => ({ configureStripeMobile: vi.fn() }));
vi.mock('../services/paymentSheetFlow', () => ({ presentStripePaymentSheet: vi.fn() }));
vi.mock('../services/checkoutPaymentIntent', () => ({ waitForPaymentIntentSettlement: vi.fn() }));
vi.mock('../components/checkout/checkoutViewModels', () => ({ checkoutTotalsDiverge: vi.fn() }));
vi.mock('../utils/currencyAuthoringFlows', () => ({ calculatePlatformChargeGbp: vi.fn(() => 2) }));
vi.mock('../analytics', () => ({ track: vi.fn(), trackFunnelStep: vi.fn() }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn() } }));
// No src/i18n stub here on purpose: this file asserts the sentence a buyer is shown when an
// order has already moved on, and that sentence comes from the maintained catalogues through
// namespaceT('commerce'). An empty translation table makes every key answer with itself, so
// the assertion could only ever compare a key against a key.
vi.mock('../services/commerceApi', () => ({
  cancelOrder: services.cancelOrder, getOrder: services.getOrder,
  createCommercePaymentIntent: vi.fn(), createOnezeCheckoutIntent: vi.fn(), createStripeOrderSheet: vi.fn(),
  createOrder: vi.fn(), completeOrderCheckout: vi.fn(), getPaymentIntentStatus: vi.fn(),
}));
import { useCheckoutPaymentFlow } from '../hooks/checkout/useCheckoutPaymentFlow';

function renderFlow(boundOrderId?: string) {
  const applyServerOrder = vi.fn();
  let current!: ReturnType<typeof useCheckoutPaymentFlow>;
  function Harness() {
    current = useCheckoutPaymentFlow({
      itemId: 'listing-1', item: undefined, boundOrderId, userId: 'buyer-1', isHydrating: false,
      savedAddressId: undefined, savedPaymentMethod: null, checkoutCapabilities: null,
      postageOption: { quoteId: 'quote-1', carrierId: 'carrier-1', label: 'Tracked', etaLabel: '2 days',
        priceFromGbp: 4, liveQuote: true, tracking: true },
      verificationRequested: false, useBalance: false, walletBalance: 0, useOnezePayment: false,
      onezeBalance: 0, setHasAttemptedPay: vi.fn(), applyServerOrder,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness />); });
  current.createdOrderIdRef.current = boundOrderId ?? 'order-1';
  return { get current() { return current; }, applyServerOrder, renderer };
}

describe('checkout stale-order cancellation', () => {
  beforeEach(() => { vi.resetAllMocks(); });

  it('discards the adopted order totals only after the server confirms cancellation', async () => {
    let confirm!: () => void;
    services.cancelOrder.mockReturnValue(new Promise<void>((resolve) => { confirm = resolve; }));
    const flow = renderFlow();
    let result!: Promise<boolean>;
    act(() => { result = flow.current.cancelStaleOrder(); });
    expect(flow.applyServerOrder).not.toHaveBeenCalled();
    expect(flow.current.createdOrderIdRef.current).toBe('order-1');
    await act(async () => { confirm(); expect(await result).toBe(true); });
    expect(flow.applyServerOrder).toHaveBeenCalledWith(null);
    expect(flow.current.createdOrderIdRef.current).toBeNull();
    expect(services.invalidateQueries).toHaveBeenCalled();
    act(() => flow.renderer.unmount());
  });

  it('reconciles an already-cancelled order before clearing its totals', async () => {
    services.cancelOrder.mockRejectedValue(new Error('Response lost'));
    services.getOrder.mockResolvedValue({ id: 'order-1', status: 'cancelled' });
    const flow = renderFlow();
    await act(async () => { expect(await flow.current.cancelStaleOrder()).toBe(true); });
    expect(flow.applyServerOrder).toHaveBeenCalledWith(null);
    expect(flow.current.createdOrderIdRef.current).toBeNull();
    act(() => flow.renderer.unmount());
  });

  it('does not treat an order paid during cancellation as cancelled', async () => {
    services.cancelOrder.mockRejectedValue(new Error('Order progressed'));
    services.getOrder.mockResolvedValue({ id: 'order-1', status: 'paid' });
    const flow = renderFlow();
    await act(async () => { expect(await flow.current.cancelStaleOrder()).toBe(false); });
    expect(flow.applyServerOrder).not.toHaveBeenCalled();
    expect(flow.current.createdOrderIdRef.current).toBe('order-1');
    expect(flow.current.orderError).toContain('Check its status');
    act(() => flow.renderer.unmount());
  });

  it('preserves the current order when cancellation cannot be reconciled', async () => {
    services.cancelOrder.mockRejectedValue(new Error('Offline'));
    services.getOrder.mockRejectedValue(new Error('Offline'));
    const flow = renderFlow();
    await act(async () => { expect(await flow.current.cancelStaleOrder()).toBe(false); });
    expect(flow.applyServerOrder).not.toHaveBeenCalled();
    expect(flow.current.createdOrderIdRef.current).toBe('order-1');
    expect(flow.current.isCancellingOrder).toBe(false);
    act(() => flow.renderer.unmount());
  });

  it('keeps an accepted-offer checkout bound to its existing order', async () => {
    const flow = renderFlow('offer-order-1');
    await act(async () => { expect(await flow.current.cancelStaleOrder()).toBe(true); });
    expect(services.cancelOrder).not.toHaveBeenCalled();
    expect(flow.applyServerOrder).not.toHaveBeenCalled();
    expect(flow.current.createdOrderIdRef.current).toBe('offer-order-1');
    act(() => flow.renderer.unmount());
  });
});
