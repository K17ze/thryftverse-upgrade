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
import type { CommercePaymentMethod, ShippingQuoteItem } from '../services/commerceApi';

type Api = ReturnType<typeof useCheckoutSelectionActions>;
const quote = (quoteId: string, label = quoteId): ShippingQuoteItem => ({
  quoteId, quoteHash: `hash-${quoteId}`, expiresAt: null, carrierId: `carrier-${quoteId}`, label,
  priceFromGbp: 4.5, buyerPostageGbp: 4.5, shippingPayer: 'buyer', etaMinDays: 2, etaMaxDays: 4,
  tracking: true, live: true, source: 'live', metadata: {},
});
const paymentMethod = (id: number, label: string): CommercePaymentMethod => ({
  id, userId: 'user-1', provider: 'stripe', providerCustomerId: `customer-${id}`,
  providerPaymentMethodId: `pm-${id}`, type: 'card', brand: 'visa', last4: `${id}`.padStart(4, '0'),
  expiryMonth: 12, expiryYear: 2030, label, details: label, isDefault: false, status: 'active',
  redisplayConsent: 'on_session', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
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
  const onAddressEditStart = vi.fn();
  const createdOrderIdRef = { current: 'order-in-flight' };
  const base = {
    userId: 'user-1', checkoutContextKey: 'user-1:listing-1', savedAddress: { id: 1, name: 'Buyer' }, savedPaymentMethodId: 10,
    onAddressEditStart,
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
  it('marks address editing only after stale-order cancellation permits navigation', async () => {
    const harness = mount();
    harness.cancelStaleOrder.mockResolvedValue(false);
    await act(async () => { await harness.api.current!.handleAddressPress(); });
    expect(harness.base.onAddressEditStart).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();

    harness.cancelStaleOrder.mockResolvedValue(true);
    await act(async () => { await harness.api.current!.handleAddressPress(); });
    expect(harness.base.onAddressEditStart).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith('AddressForm', { mode: 'edit', source: 'checkout' });
    act(() => harness.renderer.unmount());
  });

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

describe('useCheckoutSelectionActions payment selection lifecycle', () => {
  it('coalesces rapid payment taps during order cancellation and applies the latest choice', async () => {
    const cancellation = deferred<boolean>();
    const harness = mount();
    harness.cancelStaleOrder.mockReturnValue(cancellation.promise);
    const first = paymentMethod(11, 'Visa •••• 1111');
    const latest = paymentMethod(12, 'Mastercard •••• 2222');

    let pending!: Promise<void>;
    act(() => { pending = harness.api.current!.handleSelectPaymentMethod(first); });
    await act(async () => { await harness.api.current!.handleSelectPaymentMethod(latest); });
    expect(harness.cancelStaleOrder).toHaveBeenCalledTimes(1);
    expect(harness.api.current!.isSelectingPayment).toBe(true);

    await act(async () => { cancellation.resolve(true); await pending; });

    expect(harness.savePaymentMethod).toHaveBeenCalledTimes(1);
    expect(harness.savePaymentMethod).toHaveBeenCalledWith({
      id: latest.id, type: latest.type, label: latest.label,
      details: latest.details, isDefault: latest.isDefault,
    });
    expect(harness.setPaymentSelectorVisible).toHaveBeenCalledWith(false);
    expect(harness.api.current!.isSelectingPayment).toBe(false);
    act(() => harness.renderer.unmount());
  });

  it('does not apply a late payment choice after the mounted checkout changes account or item', async () => {
    const cancellation = deferred<boolean>();
    const harness = mount();
    harness.cancelStaleOrder.mockReturnValue(cancellation.promise);
    const method = paymentMethod(11, 'Visa •••• 1111');
    let pending!: Promise<void>;
    act(() => { pending = harness.api.current!.handleSelectPaymentMethod(method); });

    act(() => {
      harness.renderer.update(<HarnessProbe api={harness.api} options={{
        ...harness.base,
        userId: 'user-2',
        checkoutContextKey: 'user-2:listing-2',
      }} />);
    });
    await act(async () => { cancellation.resolve(true); await pending; });

    expect(harness.savePaymentMethod).not.toHaveBeenCalled();
    expect(harness.setPaymentSelectorVisible).not.toHaveBeenCalled();
    act(() => harness.renderer.unmount());
  });

  it('runs a new checkout selection after the old checkout cancellation settles', async () => {
    const oldCancellation = deferred<boolean>();
    const newCancellation = deferred<boolean>();
    const harness = mount();
    harness.cancelStaleOrder.mockReturnValueOnce(oldCancellation.promise);
    const oldMethod = paymentMethod(11, 'Visa •••• 1111');
    const newMethod = paymentMethod(12, 'Mastercard •••• 2222');
    let oldSelection!: Promise<void>;
    act(() => { oldSelection = harness.api.current!.handleSelectPaymentMethod(oldMethod); });
    harness.createdOrderIdRef.current = 'new-order-in-flight';
    const newCancelStaleOrder = vi.fn(() => newCancellation.promise);
    const newSavePaymentMethod = vi.fn();
    act(() => {
      harness.renderer.update(<HarnessProbe api={harness.api} options={{
        ...harness.base,
        userId: 'user-2',
        checkoutContextKey: 'user-2:listing-2',
        cancelStaleOrder: newCancelStaleOrder,
        savePaymentMethod: newSavePaymentMethod,
      }} />);
    });
    await act(async () => { await harness.api.current!.handleSelectPaymentMethod(newMethod); });
    expect(harness.cancelStaleOrder).toHaveBeenCalledTimes(1);

    await act(async () => { oldCancellation.reject(new Error('old checkout cancellation failed')); });
    expect(newCancelStaleOrder).toHaveBeenCalledTimes(1);
    expect(harness.savePaymentMethod).not.toHaveBeenCalled();
    await act(async () => { newCancellation.resolve(true); await oldSelection; });

    expect(newSavePaymentMethod).toHaveBeenCalledTimes(1);
    expect(newSavePaymentMethod).toHaveBeenCalledWith({
      id: newMethod.id, type: newMethod.type, label: newMethod.label,
      details: newMethod.details, isDefault: newMethod.isDefault,
    });
    act(() => harness.renderer.unmount());
  });

  it('keeps the current method when cancellation is not confirmed', async () => {
    const harness = mount();
    harness.cancelStaleOrder.mockResolvedValue(false);
    const method = paymentMethod(11, 'Visa •••• 1111');
    await act(async () => { await harness.api.current!.handleSelectPaymentMethod(method); });

    expect(harness.savePaymentMethod).not.toHaveBeenCalled();
    expect(harness.setPaymentSelectorVisible).not.toHaveBeenCalled();
    expect(harness.api.current!.isSelectingPayment).toBe(false);
    act(() => harness.renderer.unmount());
  });
});

function HarnessProbe({ api, options }: { api: { current: Api | null }; options: UseCheckoutSelectionActionsOptions }) {
  api.current = useCheckoutSelectionActions(options);
  return null;
}
