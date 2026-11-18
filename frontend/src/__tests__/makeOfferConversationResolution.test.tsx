import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createDm: vi.fn(),
  show: vi.fn(),
  navigate: vi.fn(),
  upsertConversation: vi.fn(),
  createOffer: vi.fn(),
  reconcile: vi.fn(),
  invalidateQueries: vi.fn(),
}));

const ownerRef = { current: true };
beforeEach(() => {
  vi.clearAllMocks();
  ownerRef.current = true;
});

vi.mock('../services/chatApi', () => ({ createDmConversationOnApi: mocks.createDm }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value}` }) }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../context/CurrencyContext', () => ({ useCurrencyContext: () => ({ currencyCode: 'GBP', fxRates: {} }) }));
vi.mock('../hooks/useUnknownOutcomeReconciliation', () => ({ useUnknownOutcomeReconciliation: () => ({ reconcile: mocks.reconcile }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../store/useStore', () => ({ useStore: (selector: (state: unknown) => unknown) => selector({ upsertConversation: mocks.upsertConversation }) }));
vi.mock('../services/listingOffersApi', () => ({
  createListingOfferOnApi: mocks.createOffer,
  offerBelowFloorFromError: () => null,
  sellerAwayFromError: () => null,
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn() } }));
vi.mock('../utils/createStableId', () => ({ createStableId: () => 'stable-id' }));
vi.mock('../analytics', () => ({ track: vi.fn() }));
vi.mock('../services/profileApi', () => ({}));

import { useMakeOfferSubmission } from '../hooks/offers/useMakeOfferSubmission';

let submission!: ReturnType<typeof useMakeOfferSubmission>;
function Probe() {
  submission = useMakeOfferSubmission({
    navigation: { navigate: mocks.navigate } as never,
    itemId: 'listing-1',
    price: 100,
    title: 'Jacket',
    isCounterOffer: false,
    previousOffer: undefined,
    counterRound: 0,
    parentOfferId: undefined,
    routeConversationId: undefined,
    listing: { sellerId: 'seller-1' } as never,
    sellerPause: null,
    isMountedRef: ownerRef,
    numericOffer: 80,
    numericOfferGbp: 80,
    setOfferPrice: vi.fn(),
  });
  return null;
}

describe('make offer conversation resolution feedback', () => {
  it('reports DM failure after an offer is committed without claiming chat opened', async () => {
    mocks.createOffer.mockResolvedValueOnce({
      id: 'offer-1',
      sellerId: 'seller-1',
      offerPriceGbp: 82,
      originalPriceGbp: 100,
      expiresAt: '2026-11-16T00:00:00.000Z',
      counterRound: 0,
    });
    mocks.createDm.mockRejectedValueOnce(new Error('network unavailable'));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    await act(async () => { await submission.handleSendOffer(); });

    expect(mocks.createOffer).toHaveBeenCalledWith(expect.objectContaining({ listingId: 'listing-1' }));
    expect(mocks.show).toHaveBeenCalledWith('offers:make.toast.offerPlacedChatFailed', 'info');
    expect(mocks.show).not.toHaveBeenCalledWith('offers:make.toast.openingChat', 'info');
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(submission.confirmedOffer?.id).toBe('offer-1');
    expect(submission.confirmedOffer?.offerPriceGbp).toBe(82);
    expect(submission.chatResolutionFailed).toBe(true);

    let finishRetry!: (conversation: { id: string }) => void;
    mocks.createDm.mockImplementationOnce(() => new Promise((resolve) => { finishRetry = resolve; }));
    let retrying!: Promise<void>;
    await act(async () => {
      retrying = submission.retryConfirmedOfferChat();
      await Promise.resolve();
    });
    expect(submission.isRetryingConfirmedOfferChat).toBe(true);
    await act(async () => { await submission.retryConfirmedOfferChat(); });
    expect(mocks.createDm).toHaveBeenCalledTimes(2);
    finishRetry({ id: 'conversation-1' });
    await act(async () => { await retrying; });
    expect(submission.isRetryingConfirmedOfferChat).toBe(false);
    await act(async () => { await submission.handleSendOffer(); });

    expect(mocks.createOffer).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith('Chat', expect.objectContaining({
      conversationId: 'conversation-1',
      offerPayload: expect.objectContaining({ offerId: 'offer-1' }),
    }));
    expect(submission.chatResolutionFailed).toBe(false);
    act(() => { renderer.unmount(); });
  });

  it('does not navigate or show chat feedback if DM resolution finishes after unmount', async () => {
    let finishCreateDm!: (conversation: { id: string }) => void;
    mocks.createDm.mockImplementationOnce(() => new Promise((resolve) => { finishCreateDm = resolve; }));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    let pending!: Promise<void>;
    await act(async () => {
      pending = submission.handleMessageSeller();
      await Promise.resolve();
    });
    ownerRef.current = false;
    act(() => { renderer.unmount(); });
    finishCreateDm({ id: 'conversation-1' });
    await pending;

    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(mocks.show).not.toHaveBeenCalled();
  });

  it('keeps a reconciled offer confirmed when chat creation fails and retries only the chat', async () => {
    const confirmed = {
      id: 'offer-reconciled',
      sellerId: 'seller-1',
      offerPriceGbp: 80,
      originalPriceGbp: 100,
      expiresAt: '2026-11-16T00:00:00.000Z',
      counterRound: 0,
    };
    mocks.createOffer.mockRejectedValueOnce(new Error('network timeout'));
    mocks.createDm.mockRejectedValueOnce(new Error('network unavailable'));
    mocks.reconcile.mockImplementationOnce(async (options: {
      onAcknowledged?: (value: unknown) => void | Promise<void>;
    }) => {
      await options.onAcknowledged?.(confirmed);
      return { outcome: 'acknowledged', value: confirmed };
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    await act(async () => { await submission.handleSendOffer(); });
    expect(submission.confirmedOffer?.id).toBe('offer-reconciled');
    expect(submission.chatResolutionFailed).toBe(true);

    mocks.createDm.mockResolvedValueOnce({ id: 'conversation-2' });
    await act(async () => { await submission.retryConfirmedOfferChat(); });
    await act(async () => { await submission.handleSendOffer(); });

    expect(mocks.createOffer).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith('Chat', expect.objectContaining({
      conversationId: 'conversation-2',
      offerPayload: expect.objectContaining({ offerId: 'offer-reconciled', price: 80 }),
    }));
    act(() => { renderer.unmount(); });
  });

  it('shows the resolution error without claiming chat opened when DM creation fails', async () => {
    mocks.createDm.mockRejectedValueOnce(new Error('network unavailable'));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    await act(async () => { await submission.handleMessageSeller(); });

    expect(mocks.show).toHaveBeenCalledWith('offers:make.error.couldNotOpenChat', 'error');
    expect(mocks.show).not.toHaveBeenCalledWith('offers:make.toast.openingSellerChat', 'info');
    expect(mocks.navigate).not.toHaveBeenCalled();
    act(() => { renderer.unmount(); });
  });
});
