import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiRequestError } from '../lib/apiClient';

const services = vi.hoisted(() => ({
  cancelOrder: vi.fn(),
  getOrder: vi.fn(),
  createOrder: vi.fn(),
  completeOrderCheckout: vi.fn(),
  createOnezeCheckoutIntent: vi.fn(),
  createCommercePaymentIntent: vi.fn(),
  createStripeOrderSheet: vi.fn(),
  invalidateQueries: vi.fn(),
  refreshListings: vi.fn(),
  refreshShippingQuotes: vi.fn(),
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
vi.mock('../components/checkout/checkoutViewModels', () => ({
  checkoutTotalsDiverge: (expected: number, server: number) =>
    !Number.isFinite(expected) || expected < 0 || !Number.isFinite(server) || server < 0 || Math.abs(server - expected) >= 0.005,
  isCheckoutPricingValid: ({ subtotalGbp, platformChargeGbp, postageFeeGbp, totalGbp }: Record<string, number>) =>
    [subtotalGbp, platformChargeGbp, postageFeeGbp, totalGbp].every((value) => Number.isFinite(value) && value >= 0)
      && Math.abs(subtotalGbp + platformChargeGbp + postageFeeGbp - totalGbp) < 0.005,
}));
vi.mock('../utils/currencyAuthoringFlows', () => ({ calculatePlatformChargeGbp: vi.fn(() => 2) }));
vi.mock('../analytics', () => ({ track: vi.fn(), trackFunnelStep: vi.fn() }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn() } }));
vi.mock('../services/commerceApi', () => ({
  cancelOrder: services.cancelOrder,
  getOrder: services.getOrder,
  createCommercePaymentIntent: services.createCommercePaymentIntent,
  createOnezeCheckoutIntent: services.createOnezeCheckoutIntent,
  createStripeOrderSheet: services.createStripeOrderSheet,
  createOrder: services.createOrder,
  completeOrderCheckout: services.completeOrderCheckout,
  getPaymentIntentStatus: vi.fn(),
}));

import { useCheckoutPaymentFlow } from '../hooks/checkout/useCheckoutPaymentFlow';
import type { CommerceOrder } from '../services/commerceApi';

const baseOrder = (overrides: Partial<CommerceOrder> = {}): CommerceOrder => ({
  id: 'order-1', buyerId: 'buyer-1', sellerId: 'seller-1', listingId: 'listing-1',
  subtotalGbp: 50, platformChargeGbp: 2, buyerProtectionFeeGbp: 2, postageFeeGbp: 4,
  bundleDiscountGbp: 0, bundleDiscountPct: 0, listSubtotalGbp: 50, postageModel: 'per_item',
  postage: null, sellerPolicySnapshot: null, returnPolicy: null, bundleListingIds: null,
  totalGbp: 56, status: 'created', addressId: null, paymentMethodId: null,
  shippingCarrierId: null, shippingProvider: null, trackingNumber: null, shippingLabelUrl: null,
  shippingQuoteGbp: 4, verificationRequested: false, checkoutExpiresAt: null,
  listingTitle: '', listingImageUrl: null,
  shippedAt: null, deliveredAt: null, createdAt: '2026-11-13T10:00:00.000Z', updatedAt: '2026-11-13T10:00:00.000Z',
  ...overrides,
});

function renderFlow(input: {
  boundOrder?: CommerceOrder | null;
  itemPrice?: number;
  refreshShippingQuotes?: () => void | Promise<void>;
  forceBoundOrderRebind?: boolean;
} = {}) {
  let latestOptions = input;
  let current!: ReturnType<typeof useCheckoutPaymentFlow>;
  const applyServerOrder = vi.fn();
  function Harness({ revision }: { revision: number }) {
    void revision;
    current = useCheckoutPaymentFlow({
      itemId: 'listing-1',
      item: latestOptions.boundOrder ? undefined : { id: 'listing-1', price: latestOptions.itemPrice ?? 50, sellerId: 'seller-1' } as never,
      boundOrderId: latestOptions.boundOrder?.id,
      boundOrder: latestOptions.boundOrder,
      userId: 'buyer-1', isHydrating: false,
      savedAddressId: 1, savedPaymentMethod: null, checkoutCapabilities: null,
      postageOption: { quoteId: 'quote-1', carrierId: 'carrier-1', label: 'Tracked', etaLabel: '2 days', priceFromGbp: 4, liveQuote: true, tracking: true },
      verificationRequested: false, useBalance: false, walletBalance: 0, useOnezePayment: true,
      onezeBalance: 1000, onezeRequiredEstimateIze: 1, setHasAttemptedPay: vi.fn(), applyServerOrder,
      refreshShippingQuotes: input.refreshShippingQuotes,
      forceBoundOrderRebind: input.forceBoundOrderRebind,
      checkoutDestinationKey: 'buyer-listing-address-destination',
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<Harness revision={0} />); });
  return {
    get current() { return current; },
    applyServerOrder,
    renderer,
    updateBoundOrder(boundOrder: CommerceOrder) {
      latestOptions = { ...latestOptions, boundOrder };
      act(() => { renderer.update(<Harness revision={1} />); });
    },
  };
}

describe('checkout rejects unusable pricing before payment', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    services.cancelOrder.mockResolvedValue(undefined);
    services.getOrder.mockResolvedValue({ status: 'created' });
  });

  it('does not create an order when the expected total is negative', async () => {
    const flow = renderFlow({ itemPrice: -10 });
    await act(async () => { await flow.current.handlePay(); });
    expect(services.createOrder).not.toHaveBeenCalled();
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();
    expect(flow.current.orderError).toContain('Checkout could not be refreshed');
    act(() => flow.renderer.unmount());
  });

  it('cancels a newly created order with invalid pricing without adopting it or creating an intent', async () => {
    const invalidOrder = baseOrder({ totalGbp: Number.NaN });
    services.createOrder.mockResolvedValue(invalidOrder);
    const flow = renderFlow();

    await act(async () => { await flow.current.handlePay(); });

    expect(services.cancelOrder).toHaveBeenCalledWith('order-1');
    expect(flow.current.createdOrderIdRef.current).toBeNull();
    expect(flow.applyServerOrder).toHaveBeenCalledWith(null);
    expect(flow.applyServerOrder).not.toHaveBeenCalledWith(invalidOrder);
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();
    expect(flow.current.orderError).toContain('Checkout could not be refreshed');
    act(() => flow.renderer.unmount());
  });

  it('forces retry through cancellation after a bad created-order total could not be cancelled', async () => {
    services.createOrder
      .mockResolvedValueOnce(baseOrder({ totalGbp: -1 }))
      .mockResolvedValueOnce(baseOrder({ id: 'order-2', totalGbp: -1 }));
    services.cancelOrder.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(undefined);
    services.getOrder.mockResolvedValue({ status: 'created' });
    const flow = renderFlow();

    await act(async () => { await flow.current.handlePay(); });
    expect(flow.current.createdOrderIdRef.current).toBe('order-1');
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();

    await act(async () => { await flow.current.handlePay(); });
    expect(services.cancelOrder).toHaveBeenNthCalledWith(2, 'order-1');
    expect(services.createOrder).toHaveBeenCalledTimes(2);
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();
    act(() => flow.renderer.unmount());
  });

  it('does not adopt an invalid bound reprice and retries the PATCH even when hydrated fields match', async () => {
    const initialBound = baseOrder({ id: 'bound-1' });
    const flow = renderFlow({ boundOrder: initialBound });
    services.completeOrderCheckout.mockResolvedValue({
      orderId: 'bound-1',
      checkout: { subtotalGbp: 50, platformChargeGbp: 2, postageFeeGbp: 4, totalGbp: Infinity },
    });

    await act(async () => { await flow.current.handlePay(); });
    expect(flow.applyServerOrder).not.toHaveBeenCalled();
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();

    // Simulate the bound order read reflecting the selections that the failed
    // PATCH already applied. The field-match fallback must not suppress retry.
    flow.updateBoundOrder(baseOrder({
      id: 'bound-1', addressId: 1, shippingCarrierId: 'carrier-1',
    }));
    await act(async () => { await flow.current.handlePay(); });

    expect(services.completeOrderCheckout).toHaveBeenCalledTimes(2);
    expect(flow.applyServerOrder).not.toHaveBeenCalledWith(expect.objectContaining({ totalGbp: Infinity }));
    expect(services.createOrder).not.toHaveBeenCalled();
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();
    act(() => flow.renderer.unmount());
  });

  it('refreshes server shipping quotes after a quote rejection and never submits payment', async () => {
    const refreshShippingQuotes = vi.fn().mockResolvedValue(undefined);
    services.createOrder.mockRejectedValue(new ApiRequestError(
      'Shipping quote expired', 409, { code: 'SHIPPING_QUOTE_INVALID' },
    ));
    const flow = renderFlow({ refreshShippingQuotes });

    await act(async () => { await flow.current.handlePay(); });

    expect(refreshShippingQuotes).toHaveBeenCalledTimes(1);
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();
    expect(flow.current.stage).toBe('payment_failed');
    expect(flow.current.orderError).toContain('shipping quote is unavailable');
    act(() => flow.renderer.unmount());
  });

  it('forces a fresh bind after an explicit address change on a resumed order', async () => {
    services.completeOrderCheckout.mockRejectedValue(new ApiRequestError(
      'Shipping quote expired', 409, { code: 'SHIPPING_QUOTE_INVALID' },
    ));
    const boundOrder = baseOrder({
      addressId: 1,
      shippingCarrierId: 'carrier-1',
      postageFeeGbp: 4,
      totalGbp: 56,
    });
    const refreshShippingQuotes = vi.fn().mockResolvedValue(undefined);
    const flow = renderFlow({ boundOrder, forceBoundOrderRebind: true, refreshShippingQuotes });

    await act(async () => { await flow.current.handlePay(); });

    expect(services.completeOrderCheckout).toHaveBeenCalledWith('order-1', expect.objectContaining({
      addressId: 1,
      shippingQuoteId: 'quote-1',
      shippingCarrierId: 'carrier-1',
    }));
    expect(refreshShippingQuotes).toHaveBeenCalledTimes(1);
    expect(services.createOnezeCheckoutIntent).not.toHaveBeenCalled();
    act(() => flow.renderer.unmount());
  });
});
