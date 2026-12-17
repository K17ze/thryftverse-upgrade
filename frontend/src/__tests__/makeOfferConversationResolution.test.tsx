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
function Probe({ status = 'active', targetUserId, offerFloorGbp, acceptsOffers }: {
  status?: ListingLifecycleStatus;
  targetUserId?: string;
  offerFloorGbp?: number;
  acceptsOffers?: boolean;
}) {
  submission = useMakeOfferSubmission({
    navigation: { navigate: mocks.navigate } as never,
    itemId: 'listing-1',
    price: 100,
    title: 'Jacket',
    isCounterOffer: false,
    previousOffer: undefined,
    counterRound: 0,
    parentOfferId: undefined,
    routeConversationId: targetUserId ? 'conv-1' : undefined,
    targetUserId,
    listing: { sellerId: 'seller-1', status, offerFloorGbp, acceptsOffers } as never,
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

// ── Seller-authored private offer (targetUserId) ──────────────────
// The same composer with the authorship flipped: the listing's own seller
// composes to one conversation participant from their chat. The target rides
// the create payload; the buyer-side gates (floor advisory, accepts-offers
// opt-out, seller-trust pause) do not apply; the success flow returns to the
// thread the offer was composed from.
describe('seller-authored private offer submission', () => {
  beforeEach(() => {
    setAccountScope('seller-1');
  });

  it('rides the create payload with its target and no composer source', async () => {
    mocks.createOffer.mockResolvedValueOnce({
      id: 'offer-private-1',
      listingId: 'listing-1',
      buyerId: 'buyer-1',
      sellerId: 'seller-1',
      offeredByUserId: 'seller-1',
      offerPriceGbp: 80,
      originalPriceGbp: 100,
      conversationId: 'conv-1',
      expiresAt: '2026-11-16T00:00:00.000Z',
      counterRound: 0,
    });
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => { renderer = TestRenderer.create(<Probe targetUserId="buyer-1" />); });

    await act(async () => { await submission.handleSendOffer(); });

    expect(mocks.createOffer).toHaveBeenCalledOnce();
    const input = mocks.createOffer.mock.calls[0][0] as {
      listingId: string;
      targetUserId?: string;
      metadata?: unknown;
    };
    expect(input.listingId).toBe('listing-1');
    expect(input.targetUserId).toBe('buyer-1');
    // The composer's own source discriminator is the buyer surface's fact —
    // the seller-authored row's private-offer discriminator is server-stamped,
    // so no client metadata rides along.
    expect(input.metadata).toBeUndefined();
    // The authorship check passes (offeredByUserId === the seller scope) and
    // the success flow returns to the thread the offer was composed from —
    // no DM is created for a thread that already exists.
    expect(submission.confirmedOffer?.id).toBe('offer-private-1');
    expect(mocks.createDm).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith('Chat', expect.objectContaining({
      conversationId: 'conv-1',
      offerPayload: expect.objectContaining({ offerId: 'offer-private-1', price: 80 }),
    }));
    act(() => { renderer.unmount(); });
  });

  it('skips the floor gates — the seller\'s own floor never binds their send', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    // A £90 floor against the £80 amount: the buyer path blocks this at the
    // footer; the seller's own price move is never floor-checked.
    await act(async () => {
      renderer = TestRenderer.create(<Probe targetUserId="buyer-1" offerFloorGbp={90} />);
    });

    expect(submission.offerFloorGbp).toBeNull();
    expect(submission.isOfferBelowFloor).toBe(false);
    // The compose → review transition is not blocked by the floor.
    act(() => { submission.handleReviewOffer(); });
    expect(submission.showReview).toBe(true);
    act(() => { renderer.unmount(); });
  });

  it('retries a seller-authored send regardless of the inbound accepts-offers opt-out', async () => {
    // An unconfirmed (network-dropped) submit stays recoverable for the
    // seller even when the listing has closed inbound offers — the opt-out
    // gates offers RECEIVED, not the seller's own send.
    mocks.createOffer.mockRejectedValueOnce(new Error('response lost'));
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<Probe targetUserId="buyer-1" acceptsOffers={false} />);
    });

    await act(async () => { await submission.handleSendOffer(); });

    expect(submission.recovery?.amountGbp).toBe(80);
    expect(submission.recovery?.retryAllowed).toBe(true);
    act(() => { renderer.unmount(); });

    // Contrast: the buyer path on the same listing still refuses the replay —
    // the opt-out binds inbound offers, and the exemption is the seller's.
    setAccountScope('buyer-1');
    mocks.createOffer.mockRejectedValueOnce(new Error('response lost'));
    let buyerRenderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      buyerRenderer = TestRenderer.create(<Probe acceptsOffers={false} />);
    });
    await act(async () => { await submission.handleSendOffer(); });
    expect(submission.recovery?.retryAllowed).toBe(false);
    act(() => { buyerRenderer.unmount(); });
  });
});
