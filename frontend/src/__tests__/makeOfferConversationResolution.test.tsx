import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccountScope } from '../lib/accountScope';
import { appStorage } from '../storage/mmkv';

const mocks = vi.hoisted(() => ({
  createDm: vi.fn(),
  show: vi.fn(),
  navigate: vi.fn(),
  upsertConversation: vi.fn(),
  createOffer: vi.fn(),
  lookupOffer: vi.fn(),
  invalidateQueries: vi.fn(),
}));

const ownerRef = { current: true };
beforeEach(() => {
  vi.clearAllMocks();
  ownerRef.current = true;
  setAccountScope('buyer-1');
  appStorage.clearAll();
});

vi.mock('../services/chatApi', () => ({ createDmConversationOnApi: mocks.createDm }));
vi.mock('../context/ToastContext', () => ({ useToast: () => ({ show: mocks.show }) }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: (value: number) => `£${value}` }) }));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../context/CurrencyContext', () => ({ useCurrencyContext: () => ({ currencyCode: 'GBP', fxRates: {} }) }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../store/useStore', () => ({ useStore: (selector: (state: unknown) => unknown) => selector({ upsertConversation: mocks.upsertConversation }) }));
vi.mock('../services/listingOffersApi', () => ({
  createListingOfferOnApi: mocks.createOffer,
  lookupOfferByIdempotencyKey: mocks.lookupOffer,
  offerBelowFloorFromError: () => null,
  sellerAwayFromError: () => null,
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock('../utils/haptics', () => ({ haptics: { tap: vi.fn() } }));
vi.mock('../utils/createStableId', () => ({ createStableId: () => 'stable-id' }));
vi.mock('../analytics', () => ({ track: vi.fn() }));
vi.mock('../services/profileApi', () => ({}));

import { useMakeOfferSubmission } from '../hooks/offers/useMakeOfferSubmission';
import type { ListingLifecycleStatus } from '../services/listingsApi';

let submission!: ReturnType<typeof useMakeOfferSubmission>;
function Probe({ status = 'active' }: { status?: ListingLifecycleStatus }) {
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
    listing: { sellerId: 'seller-1', status } as never,
    sellerPause: null,
    isMountedRef: ownerRef,
    numericOffer: 80,
    numericOfferGbp: 80,
    setOfferPrice: vi.fn(),
  });
  return null;
}

describe('make offer conversation resolution feedback', () => {
  it('checks an unconfirmed offer after the listing sells and blocks replay', async () => {
    mocks.createOffer.mockRejectedValueOnce(new Error('response lost'));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });
    await act(async () => { await submission.handleSendOffer(); });
    expect(submission.recovery?.retryAllowed).toBe(true);

    act(() => renderer.update(<Probe status="sold" />));
    mocks.lookupOffer.mockResolvedValueOnce({ status: 'safe_to_retry' });
    await act(async () => { submission.recovery?.onCheck(); });
    expect(mocks.lookupOffer).toHaveBeenCalledOnce();
    expect(submission.recovery?.retryAllowed).toBe(false);
    act(() => submission.recovery?.onRetry());
    expect(mocks.createOffer).toHaveBeenCalledOnce();
    act(() => renderer.unmount());
  });

  it('reports DM failure after an offer is committed without claiming chat opened', async () => {
    mocks.createOffer.mockResolvedValueOnce({
      id: 'offer-1',
      listingId: 'listing-1',
      offeredByUserId: 'buyer-1',
      sellerId: 'seller-1',
      offerPriceGbp: 80,
      originalPriceGbp: 100,
      expiresAt: '2026-11-16T00:00:00.000Z',
      counterRound: 0,
    });
    mocks.createDm.mockRejectedValueOnce(new Error('network unavailable'));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    await act(async () => { await submission.handleSendOffer(); });

    expect(mocks.createOffer).toHaveBeenCalledWith(expect.objectContaining({ listingId: 'listing-1' }), expect.objectContaining({ ownerId: 'buyer-1' }));
    expect(mocks.show).toHaveBeenCalledWith('offers:make.toast.offerPlacedChatFailed', 'info');
    expect(mocks.show).not.toHaveBeenCalledWith('offers:make.toast.openingChat', 'info');
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(submission.confirmedOffer?.id).toBe('offer-1');
    expect(submission.confirmedOffer?.offerPriceGbp).toBe(80);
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
      listingId: 'listing-1',
      offeredByUserId: 'buyer-1',
      sellerId: 'seller-1',
      offerPriceGbp: 80,
      originalPriceGbp: 100,
      expiresAt: '2026-11-16T00:00:00.000Z',
      counterRound: 0,
    };
    mocks.createOffer.mockRejectedValueOnce(new Error('network timeout'));
    mocks.createDm.mockRejectedValueOnce(new Error('network unavailable'));
    mocks.lookupOffer.mockResolvedValueOnce({ status: 'acknowledged', value: confirmed });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe />); });

    await act(async () => { await submission.handleSendOffer(); });
    expect(submission.recovery?.amountGbp).toBe(80);
    await act(async () => { submission.recovery?.onCheck(); });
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
