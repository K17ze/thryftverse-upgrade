import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import TestRenderer, { act } from 'react-test-renderer';

const mocks = vi.hoisted(() => ({
  showError: vi.fn(), showInfo: vi.fn(), navigate: vi.fn(), tap: vi.fn(),
}));
vi.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mocks.navigate }) }));
vi.mock('../hooks/useNotifications', () => ({ useNotifications: () => ({ showError: mocks.showError, showInfo: mocks.showInfo }) }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: mocks.tap } }));
vi.mock('../services/commerceApi', () => ({ listUserPaymentMethods: vi.fn() }));
// No src/i18n stub here on purpose. This file asserts the words a buyer is shown
// ("Delivery options changed", "Could not change delivery"), and those come from
// namespaceT('commerce') in useCheckoutSelectionActions — which reads the maintained
// catalogues. Stubbing the translation tables empty made every key answer with itself,
// so the assertions could never see real copy. Real translation, stubbed services.
import { useCheckoutSelectionActions, type UseCheckoutSelectionActionsOptions } from '../hooks/checkout/useCheckoutSelectionActions';
import { toPostageOptionFromQuote } from '../utils/checkoutFlow';
import type { ShippingQuoteItem } from '../services/commerceApi';

type Api = ReturnType<typeof useCheckoutSelectionActions>;
const quote = (quoteId: string, label = quoteId): ShippingQuoteItem => ({
  quoteId, quoteHash: `hash-${quoteId}`, expiresAt: null, carrierId: `carrier-${quoteId}`, label,
  priceFromGbp: 4.5, buyerPostageGbp: 4.5, shippingPayer: 'buyer', etaMinDays: 2, etaMaxDays: 4,
  tracking: true, live: true, source: 'live', metadata: {},
});

function mount(quotes: readonly ShippingQuoteItem[] = [quote('quote-new')]) {
  const api: { current: Api | null } = { current: null };
  const cancelStaleOrder = vi.fn<UseCheckoutSelectionActionsOptions['cancelStaleOrder']>();
  const setHasAttemptedPay = vi.fn();
  const setDeliverySelectorVisible = vi.fn();
  const setPostageOption = vi.fn();
  const setPaymentSelectorVisible = vi.fn();
  const setAddCardSheetVisible = vi.fn();
  const savePaymentMethod = vi.fn();
  const setBackendPaymentMethods = vi.fn();
  const setPaymentError = vi.fn();
  const createdOrderIdRef = { current: 'order-in-flight' };
  const base = {
    userId: 'user-1', savedAddress: { id: 1, name: 'Buyer' }, savedPaymentMethodId: 10,
    canChangePostage: true, allowCardPayments: true, hasCapabilities: true, paymentMethodsCount: 1,
    createdOrderIdRef, cancelStaleOrder, savePaymentMethod, setBackendPaymentMethods, setPaymentError,
    setHasAttemptedPay, setPaymentSelectorVisible, setAddCardSheetVisible, setDeliverySelectorVisible,
    setPostageOption, selectedQuoteId: 'quote-old', shippingQuotes: quotes,
  } satisfies UseCheckoutSelectionActionsOptions;
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<HarnessProbe api={api} options={base} />); });
  return { api, renderer, base, cancelStaleOrder, setHasAttemptedPay, setDeliverySelectorVisible,
    setPostageOption, setPaymentSelectorVisible, setAddCardSheetVisible, savePaymentMethod, setBackendPaymentMethods,
    setPaymentError, createdOrderIdRef };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  mocks.showError.mockReset(); mocks.showInfo.mockReset(); mocks.navigate.mockReset(); mocks.tap.mockReset();
});

describe('useCheckoutSelectionActions delivery lifecycle', () => {
  it('rejects an expired confirmation before cancelling the current order', async () => {
    const expired = { ...quote('quote-new'), expiresAt: '2025-01-01T00:00:00.000Z' };
    const harness = mount([expired]);
    await act(async () => { await harness.api.current!.handleSelectDeliveryOption(expired); });

    expect(harness.cancelStaleOrder).not.toHaveBeenCalled();
    expect(harness.setPostageOption).not.toHaveBeenCalled();
    expect(mocks.showInfo).toHaveBeenCalledTimes(1);
    act(() => harness.renderer.unmount());
  });

  it('coalesces rapid taps during stale-order cancellation, then applies the quote', async () => {
    const cancellation = deferred<boolean>();
    const picked = quote('quote-new');
    const harness = mount([picked]);
    harness.cancelStaleOrder.mockReturnValue(cancellation.promise);
    let first!: Promise<void>;
    let second!: Promise<void>;
    act(() => { first = harness.api.current!.handleSelectDeliveryOption(picked); });
    act(() => { second = harness.api.current!.handleSelectDeliveryOption(picked); });

    expect(harness.cancelStaleOrder).toHaveBeenCalledTimes(1);
    expect(harness.api.current!.isSelectingDelivery).toBe(true);
    await act(async () => { await second; });
    await act(async () => { cancellation.resolve(true); await first; });

    expect(harness.setPostageOption).toHaveBeenCalledWith(toPostageOptionFromQuote(picked));
    expect(harness.setDeliverySelectorVisible).toHaveBeenCalledWith(false);
    expect(harness.api.current!.isSelectingDelivery).toBe(false);
    act(() => harness.renderer.unmount());
  });

  it('leaves the old selection and sheet untouched when cancellation is not confirmed', async () => {
    const picked = quote('quote-new');
    const harness = mount([picked]);
    harness.cancelStaleOrder.mockResolvedValue(false);
    await act(async () => { await harness.api.current!.handleSelectDeliveryOption(picked); });

    expect(harness.setPostageOption).not.toHaveBeenCalled();
    expect(harness.setDeliverySelectorVisible).not.toHaveBeenCalled();
    expect(harness.api.current!.isSelectingDelivery).toBe(false);
    expect(mocks.showInfo).not.toHaveBeenCalled();
    act(() => harness.renderer.unmount());
  });

  it('does not apply a quote removed while cancellation is pending and offers recovery', async () => {
    const cancellation = deferred<boolean>();
    const picked = quote('quote-new');
    const harness = mount([picked]);
    harness.cancelStaleOrder.mockReturnValue(cancellation.promise);
    let pending!: Promise<void>;
    act(() => { pending = harness.api.current!.handleSelectDeliveryOption(picked); });
    const refreshed = [quote('quote-refreshed')];
    act(() => { harness.renderer.update(<HarnessProbe api={harness.api} options={{ ...harness.base, shippingQuotes: refreshed }} />); });
    await act(async () => { cancellation.resolve(true); await pending; });

    expect(harness.setPostageOption).not.toHaveBeenCalled();
    expect(harness.setDeliverySelectorVisible).not.toHaveBeenCalled();
    expect(mocks.showInfo).toHaveBeenCalledWith('Delivery options changed', 'Choose one of the refreshed options.');
    expect(harness.api.current!.isSelectingDelivery).toBe(false);
    act(() => harness.renderer.unmount());
  });

  it('catches cancellation failures and clears the busy state', async () => {
    const picked = quote('quote-new');
    const harness = mount([picked]);
    harness.cancelStaleOrder.mockRejectedValue(new Error('offline'));
    await act(async () => { await harness.api.current!.handleSelectDeliveryOption(picked); });

    expect(mocks.showError).toHaveBeenCalledWith('Could not change delivery', 'Your current choice was kept. Try again.');
    expect(harness.setPostageOption).not.toHaveBeenCalled();
    expect(harness.api.current!.isSelectingDelivery).toBe(false);
    act(() => harness.renderer.unmount());
  });

  it('suppresses late state and notifications after unmount', async () => {
    const cancellation = deferred<boolean>();
    const picked = quote('quote-new');
    const harness = mount([picked]);
    harness.cancelStaleOrder.mockReturnValue(cancellation.promise);
    let pending!: Promise<void>;
    act(() => { pending = harness.api.current!.handleSelectDeliveryOption(picked); });
    act(() => harness.renderer.unmount());
    await act(async () => { cancellation.resolve(true); await pending; });

    expect(harness.setPostageOption).not.toHaveBeenCalled();
    expect(harness.setDeliverySelectorVisible).not.toHaveBeenCalled();
    expect(mocks.showInfo).not.toHaveBeenCalled();
    expect(mocks.showError).not.toHaveBeenCalled();
  });
});

function HarnessProbe({ api, options }: { api: { current: Api | null }; options: UseCheckoutSelectionActionsOptions }) {
  api.current = useCheckoutSelectionActions(options);
  return null;
}
