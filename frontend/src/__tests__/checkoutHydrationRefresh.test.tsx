import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const services = vi.hoisted(() => ({
  getOrder: vi.fn(),
  getShippingQuote: vi.fn(),
  listUserAddresses: vi.fn(),
  listUserPaymentMethods: vi.fn(),
  getUserCountryCapabilities: vi.fn(),
}));

vi.mock('@react-navigation/native', () => ({ useFocusEffect: () => undefined }));
vi.mock('../services/commerceApi', () => ({
  getOrder: services.getOrder,
  getShippingQuote: services.getShippingQuote,
  listUserAddresses: services.listUserAddresses,
  listUserPaymentMethods: services.listUserPaymentMethods,
}));
vi.mock('../services/capabilitiesApi', () => ({
  getUserCountryCapabilities: services.getUserCountryCapabilities,
}));
// No src/i18n stub here on purpose: the assertion below pins the sentence a buyer reads when
// a shipping quote goes stale, and that sentence comes from the maintained catalogues through
// namespaceT('commerce'). An empty translation table makes every key answer with itself.
import { useCheckoutHydration } from '../hooks/checkout/useCheckoutHydration';
import type { Listing } from '../domain';
import type { UserCountryCapabilities } from '../services/capabilitiesApi';
import type { CommerceAddress, CommercePaymentMethod, ShippingQuoteItem, ShippingQuoteResponse } from '../services/commerceApi';

const address: CommerceAddress = {
  id: 12, userId: 'buyer-1', name: 'Buyer', streetAddress: '10 High Street', city: 'London',
  postalCode: 'SW1A 1AA', countryCode: 'GB', country: 'United Kingdom', isDefault: true,
  createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z',
};
const paymentMethod = {
  id: 34, userId: 'buyer-1', provider: 'stripe', providerCustomerId: 'cus-1',
  providerPaymentMethodId: 'pm-1', type: 'card', brand: 'visa', last4: '4242',
  expiryMonth: 12, expiryYear: 2030, label: 'Visa', details: '•••• 4242', isDefault: true,
  status: 'active', redisplayConsent: 'limited', createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
} as CommercePaymentMethod;
const capabilities = {
  postage: { carriers: [{ id: 'carrier-a', label: 'Carrier A', priceFromGbp: 3.25, etaMinDays: 2, etaMaxDays: 3, tracking: true }] },
} as UserCountryCapabilities;
const listing = { id: 'listing-1', price: 45 } as Listing;

function quote(overrides: Partial<ShippingQuoteItem> = {}): ShippingQuoteItem {
  return {
    quoteId: 'quote-1', quoteHash: 'hash-1', expiresAt: new Date(Date.now() + 60_000).toISOString(),
    carrierId: 'carrier-a', label: 'Carrier A tracked', priceFromGbp: 4.5, buyerPostageGbp: 4.5,
    shippingPayer: 'buyer', etaMinDays: 2, etaMaxDays: 4, tracking: true, live: true,
    source: 'live', metadata: {}, ...overrides,
  };
}

function response(quotes: ShippingQuoteItem[], recommendedQuote = quotes[0] ?? null): ShippingQuoteResponse {
  return {
    ok: true, source: 'live', originPostcode: 'N1 1AA', destinationPostcode: 'SW1A 1AA',
    recommendedQuote, quotes,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function renderHydration(
  savedAddressId: number | undefined = address.id,
  options: { orderId?: string; preferSavedAddressForOrder?: boolean } = {},
) {
  const result = { current: undefined as unknown as ReturnType<typeof useCheckoutHydration> };
  const saveAddress = vi.fn();
  const clearSavedAddress = vi.fn();
  const savePaymentMethod = vi.fn();
  const clearSavedPaymentMethod = vi.fn();
  function TestComponent() {
    result.current = useCheckoutHydration({
      itemId: listing.id, orderId: options.orderId, item: listing, userId: 'buyer-1', savedAddressId,
      savedAddressPostcode: address.postalCode, savedPaymentMethodId: paymentMethod.id,
      preferSavedAddressForOrder: options.preferSavedAddressForOrder,
      saveAddress, clearSavedAddress, savePaymentMethod, clearSavedPaymentMethod,
    });
    return null;
  }
  let renderer!: TestRenderer.ReactTestRenderer;
  act(() => { renderer = TestRenderer.create(<TestComponent />); });
  return { result, saveAddress, unmount: () => act(() => renderer.unmount()) };
}

async function flushMicrotasks() {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve();
  });
}

async function startRefresh(result: { current: ReturnType<typeof useCheckoutHydration> }) {
  let pending!: Promise<void>;
  act(() => { pending = result.current.handleRefreshCheckout(); });
  await flushMicrotasks();
  return { pending };
}

beforeEach(() => {
  vi.resetAllMocks();
  services.listUserAddresses.mockResolvedValue([address]);
  services.listUserPaymentMethods.mockResolvedValue([paymentMethod]);
  services.getUserCountryCapabilities.mockResolvedValue(capabilities);
});

describe('useCheckoutHydration shipping quote refresh', () => {
  it('requests a quote for the fallback address checkout actually selected', async () => {
    services.getShippingQuote.mockResolvedValueOnce(response([quote()]));
    const { result, saveAddress, unmount } = renderHydration(999);

    await act(async () => { await result.current.handleRefreshCheckout(); });
    expect(saveAddress).toHaveBeenCalledWith(expect.objectContaining({ id: address.id, postalCode: address.postalCode }));
    expect(services.getShippingQuote).toHaveBeenCalledWith(expect.objectContaining({
      addressId: address.id, destinationPostcode: address.postalCode,
    }));
    expect(result.current.shippingQuoteDestinationKey).toBe(JSON.stringify([
      'buyer-1', listing.id, address.id, 'SW1A1AA', 4500,
    ]));
    unmount();
  });

  it('restores the order address on first resume even when the local default differs', async () => {
    const editedAddress: CommerceAddress = {
      ...address, id: 99, postalCode: 'E1 6AN', isDefault: true,
    };
    services.getOrder.mockResolvedValue({ id: 'order-1', status: 'created', addressId: address.id, listingId: listing.id });
    services.listUserAddresses.mockResolvedValue([address, editedAddress]);
    services.getShippingQuote.mockResolvedValueOnce(response([quote()]));
    const { result, unmount } = renderHydration(editedAddress.id, { orderId: 'order-1' });

    await act(async () => { await result.current.handleRefreshCheckout(); });

    expect(services.getShippingQuote).toHaveBeenCalledWith(expect.objectContaining({
      addressId: address.id,
      destinationPostcode: address.postalCode,
    }));
    unmount();
  });

  it('uses an explicitly edited address for a resumed order and scopes the fresh quote to it', async () => {
    const editedAddress: CommerceAddress = {
      ...address, id: 99, name: 'Buyer new', streetAddress: '20 New Street', postalCode: 'E1 6AN', isDefault: false,
    };
    services.getOrder.mockResolvedValue({ id: 'order-1', status: 'created', addressId: address.id, listingId: listing.id });
    services.listUserAddresses.mockResolvedValue([address, editedAddress]);
    services.getShippingQuote.mockResolvedValueOnce(response([quote({ quoteId: 'quote-new-address' })]));
    const { result, unmount } = renderHydration(editedAddress.id, {
      orderId: 'order-1', preferSavedAddressForOrder: true,
    });

    await act(async () => { await result.current.handleRefreshCheckout(); });

    expect(services.getShippingQuote).toHaveBeenCalledWith(expect.objectContaining({
      listingId: listing.id,
      addressId: editedAddress.id,
      destinationPostcode: editedAddress.postalCode,
    }));
    expect(result.current.shippingQuoteDestinationKey).toContain('99');
    expect(result.current.postageOption.quoteId).toBe('quote-new-address');
    unmount();
  });
  it('lets the newer overlapping refresh win and keeps its loading state authoritative', async () => {
    const olderQuote = deferred<ShippingQuoteResponse>();
    const newerQuote = deferred<ShippingQuoteResponse>();
    services.getShippingQuote
      .mockReturnValueOnce(olderQuote.promise)
      .mockReturnValueOnce(newerQuote.promise);
    const { result, unmount } = renderHydration();

    const { pending: olderRefresh } = await startRefresh(result);
    expect(services.getShippingQuote).toHaveBeenCalledTimes(1);
    const { pending: newerRefresh } = await startRefresh(result);
    expect(services.getShippingQuote).toHaveBeenCalledTimes(2);
    expect(result.current.isRefreshing).toBe(true);

    const freshPolicy = { storefrontId: 'shop-new', revision: 8, capturedAt: '2026-10-19T12:00:00.000Z',
      policies: { shipping: 'Current seller terms', returns: null, additional: null } };
    const newer = quote({ quoteId: 'quote-new', priceFromGbp: 8.25, sellerPolicySnapshot: freshPolicy });
    await act(async () => { newerQuote.resolve(response([newer])); await newerRefresh; });
    expect(result.current.shippingQuotes).toEqual([newer]);
    expect(result.current.postageOption).toMatchObject({ quoteId: 'quote-new', priceFromGbp: 8.25 });
    expect(result.current.isRefreshing).toBe(false);

    await act(async () => { olderQuote.resolve(response([quote({ quoteId: 'quote-old', priceFromGbp: 2.1 })])); await olderRefresh; });
    expect(result.current.shippingQuotes).toEqual([newer]);
    expect(result.current.postageOption).toMatchObject({ quoteId: 'quote-new', priceFromGbp: 8.25 });
    expect(result.current.postageOption.quoteId).not.toBe('quote-old');
    expect(result.current.isRefreshing).toBe(false);
    unmount();
  });

  it('clears a previously order-ready quote after refresh failure and exposes retry guidance', async () => {
    services.getShippingQuote
      .mockResolvedValueOnce(response([quote({ quoteId: 'quote-valid' })]))
      .mockRejectedValueOnce(new Error('network unavailable'));
    const { result, unmount } = renderHydration();

    await act(async () => { await result.current.handleRefreshCheckout(); });
    expect(result.current.postageOption.quoteId).toBe('quote-valid');
    expect(result.current.shippingQuotes).toHaveLength(1);

    await act(async () => { await result.current.handleRefreshCheckout(); });
    expect(result.current.shippingQuotes).toEqual([]);
    expect(result.current.shippingQuoteDestinationKey).toBeNull();
    expect(result.current.postageOption.quoteId).toBeNull();
    expect(result.current.shippingError).toMatch(/current shipping quote is unavailable/i);
    unmount();
  });

  it('retains a uniquely matching carrier after quote rotation and adopts the refreshed price', async () => {
    const oldQuote = quote({ quoteId: 'quote-old', priceFromGbp: 4.5 });
    const rotatedQuote = quote({ quoteId: 'quote-rotated', priceFromGbp: 7.2 });
    services.getShippingQuote
      .mockResolvedValueOnce(response([oldQuote]))
      .mockResolvedValueOnce(response([rotatedQuote]));
    const { result, unmount } = renderHydration();

    await act(async () => { await result.current.handleRefreshCheckout(); });
    expect(result.current.postageOption.quoteId).toBe('quote-old');
    await act(async () => { await result.current.handleRefreshCheckout(); });

    expect(result.current.postageOption).toMatchObject({ quoteId: 'quote-rotated', carrierId: 'carrier-a', priceFromGbp: 7.2 });
    expect(result.current.shippingQuotes).toEqual([rotatedQuote]);
    unmount();
  });

  it('discards a deferred quote response after unmount', async () => {
    const pendingQuote = deferred<ShippingQuoteResponse>();
    services.getShippingQuote.mockReturnValueOnce(pendingQuote.promise);
    const { result, unmount } = renderHydration();
    const { pending: refresh } = await startRefresh(result);
    const lastRenderedState = result.current;

    unmount();
    await act(async () => {
      pendingQuote.resolve(response([quote({ quoteId: 'quote-after-unmount' })]));
      await refresh;
    });

    expect(result.current).toBe(lastRenderedState);
    expect(result.current.shippingQuotes).toEqual([]);
    expect(result.current.postageOption.quoteId).toBeNull();
  });
});
