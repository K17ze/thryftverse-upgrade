/**
 * useConversationCommerce — the chat offer money path tells the truth.
 *
 * Wave 9 R1/R3 contract, per audit:
 *
 * 1. Accept/decline/cancel have exactly three endings, and the card state
 *    after each is pinned here:
 *    - CONFIRMED (fresh or idempotent replay): the accepted/declined/
 *      cancelled state is the server's, and the accept navigates to the
 *      order that was actually created.
 *    - EXPLICIT TERMINAL 4xx: the route answered — the optimistic guess is
 *      reverted and the server's own wording surfaces. No replay of a
 *      request the route already refused.
 *    - UNKNOWN (dropped response, timeout, 5xx): never a failure toast,
 *      never a fabricated accepted state. The card rides the reconciling
 *      marker while the client resolves against the server's own record —
 *      an idempotent accept replay for accept (the backend returns
 *      idempotentReplay with the bound checkout payload, so convergence
 *      names the SAME order — no duplicate), an offer-row re-fetch for
 *      decline/cancel.
 * 2. A dropped accept response followed by resync converges to server
 *    truth without a duplicate order.
 * 3. The counter-offer navigation carries the linked listing's real
 *    title/price and the conversation id — never a hardcoded "Item".
 * 4. handleOfferExpired converges the conversation store, not just the
 *    local list, so the card cannot disagree with the store.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useConversationCommerce } from './useConversationCommerce';
import { ApiRequestError } from '../../lib/apiClient';
import type { Message } from './types';

// ── Module mocks ────────────────────────────────────────────────────

const acceptMock = vi.hoisted(() => vi.fn());
const declineMock = vi.hoisted(() => vi.fn());
const cancelMock = vi.hoisted(() => vi.fn());
const fetchOffersMock = vi.hoisted(() => vi.fn());
vi.mock('../../services/listingOffersApi', () => ({
  acceptListingOfferOnApi: (...args: unknown[]) => acceptMock(...args),
  declineListingOfferOnApi: (...args: unknown[]) => declineMock(...args),
  cancelListingOfferOnApi: (...args: unknown[]) => cancelMock(...args),
  fetchListingOffersFromApi: (...args: unknown[]) => fetchOffersMock(...args),
}));

const invalidateMock = vi.hoisted(() => vi.fn());
const getQueryDataMock = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: invalidateMock,
    getQueryData: getQueryDataMock,
  }),
}));

const refreshListingsMock = vi.hoisted(() => vi.fn());
vi.mock('../../context/BackendDataContext', () => ({
  useBackendData: () => ({ refreshListings: refreshListingsMock }),
}));

const patchConversationMessageMock = vi.hoisted(() => vi.fn());
vi.mock('../../store/useStore', () => {
  const useStore: any = (selector: (state: unknown) => unknown) =>
    selector({ currentUser: { id: 'me' } });
  useStore.getState = () => ({
    currentUser: { id: 'me' },
    patchConversationMessage: patchConversationMessageMock,
    conversations: [],
  });
  return { useStore };
});

const showMock = vi.hoisted(() => vi.fn());
const navigateMock = vi.hoisted(() => vi.fn());
const onUpdateContextMock = vi.hoisted(() => vi.fn());
const hapticLightMock = vi.hoisted(() => vi.fn());
const hapticMediumMock = vi.hoisted(() => vi.fn());

vi.mock('../../i18n/i18n', () => ({
  namespaceT: () => (key: string) => key,
}));

// The real error ladder (apiClientErrorLadder.test.ts pins it) — the hook's
// refusal-vs-unknown classification runs against the production code, not a
// stand-in. Its transitive boundaries are mocked the same way that file does.
vi.mock('../../lib/sentry', () => ({
  Sentry: { addBreadcrumb: vi.fn(), captureException: vi.fn() },
}));

// ── Fixtures ────────────────────────────────────────────────────────

const CHECKOUT = {
  orderId: 'ord-1',
  reservationId: 'res-1',
  reservationStatus: 'active' as const,
  expiresAt: null,
};

const REPLAY_ACCEPTED = {
  status: 'accepted' as const,
  idempotentReplay: true,
  checkout: CHECKOUT,
};

function networkDrop(path: string) {
  return new ApiRequestError(
    `Network request failed for ${path}: connection reset`,
  );
}

function terminal(status: number, message: string, path = '/offers/offer-1/accept') {
  return new ApiRequestError(`Request failed (${status}) for ${path}`, status, {
    ok: false,
    error: message,
  });
}

function offerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'offer-1',
    listingId: 'listing-1',
    buyerId: 'u-buyer',
    sellerId: 'me',
    offerPriceGbp: 80,
    originalPriceGbp: 100,
    counterRound: 0,
    status: 'pending',
    expiresAt: '2027-01-01T00:00:00.000Z',
    acceptedAt: null,
    declinedAt: null,
    expiredAt: null,
    cancelledAt: null,
    conversationId: 'conv-1',
    parentOfferId: null,
    metadata: {},
    offeredByUserId: 'u-buyer',
    orderId: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}

function offerMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 'msg-1',
    type: 'offer',
    sender: 'other',
    senderId: 'u-buyer',
    timestamp: '2026-12-01T10:00:00.000Z',
    status: 'sent',
    offer: {
      offerId: 'offer-1',
      price: 80,
      offerPrice: 80,
      amount: 80,
      originalPrice: 100,
      status: 'pending',
      listingId: 'listing-1',
      listingTitle: 'Barbour Bedale Jacket',
      buyerId: 'u-buyer',
      sellerId: 'me',
      offeredByUserId: 'u-buyer',
      counterRound: 0,
    },
    ...overrides,
  };
}

type Options = Parameters<typeof useConversationCommerce>[0];

// The live thread state the host renders — asserted after each branch.
let liveMessages: Message[] = [];
let liveHandlers: ReturnType<typeof useConversationCommerce> | undefined;

/**
 * Host component: owns the thread's messages in real state (the hook's
 * setMessages is a live setState) and exposes the latest handler set. The
 * house renderHook pattern in useConversationMessages.test.ts wraps a hook
 * call; this hook's contract is observed through the state it writes, so
 * the state lives here.
 */
function Host(props: Options) {
  const [messages, setMessages] = React.useState(props.messages);
  liveMessages = messages;
  liveHandlers = useConversationCommerce({ ...props, messages, setMessages });
  return null;
}

function renderCommerce(
  initial: Message[],
  overrides: Partial<Options> = {},
) {
  const options: Options = {
    messages: initial,
    setMessages: vi.fn(),
    conversationId: 'conv-1',
    conversationItemId: 'listing-1',
    show: showMock,
    haptic: { light: hapticLightMock, medium: hapticMediumMock },
    navigation: { navigate: navigateMock },
    onUpdateContext: onUpdateContextMock,
    ...overrides,
  };
  liveMessages = [];
  liveHandlers = undefined;
  act(() => {
    TestRenderer.create(React.createElement(Host, options));
  });
  return {
    get messages() {
      if (liveMessages.length === 0) throw new Error('commerce host did not render');
      return liveMessages;
    },
    get handlers() {
      if (!liveHandlers) throw new Error('commerce hook did not mount');
      return liveHandlers;
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  acceptMock.mockReset();
  declineMock.mockReset();
  cancelMock.mockReset();
  fetchOffersMock.mockReset();
});

describe('handleAcceptOffer — confirmed success', () => {
  it('keeps the accepted state and navigates to the order that was created', async () => {
    acceptMock.mockResolvedValue({
      status: 'accepted',
      idempotentReplay: false,
      checkout: CHECKOUT,
    });

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleAcceptOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('accepted');
    expect(liveMessages[0].status).toBe('sent');
    expect(navigateMock).toHaveBeenCalledWith('OrderDetail', { orderId: 'ord-1' });
    // A confirmed accept is not a failure — no error toast.
    expect(showMock).not.toHaveBeenCalledWith(expect.anything(), 'error');
  });
});

describe('handleAcceptOffer — explicit terminal 4xx', () => {
  it('reverts the optimistic state and surfaces the server’s own wording (410)', async () => {
    acceptMock.mockRejectedValue(terminal(410, 'Offer has expired'));

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleAcceptOffer('msg-1');
    });

    // The route answered: the guess is reverted, nothing is replayed.
    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(acceptMock).toHaveBeenCalledTimes(1);
    expect(showMock).toHaveBeenCalledWith('Offer has expired', 'error');
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('maps a 403 to the participant/permission wording', async () => {
    acceptMock.mockRejectedValue(
      terminal(403, 'Only an offer participant can accept this offer'),
    );

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleAcceptOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(showMock).toHaveBeenCalledWith(
      'Only an offer participant can accept this offer',
      'error',
    );
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe('handleAcceptOffer — unknown outcome', () => {
  it('holds quiet checking while unresolved: no failure toast, no fabricated accepted state', async () => {
    let resolveReplay!: (value: typeof REPLAY_ACCEPTED) => void;
    acceptMock
      .mockRejectedValueOnce(networkDrop('/offers/offer-1/accept'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReplay = resolve;
          }),
      );

    const { handlers } = renderCommerce([offerMessage()]);
    let pending!: Promise<void>;
    await act(async () => {
      pending = handlers.handleAcceptOffer('msg-1');
    });
    // Let the dropped response process and the replay go in flight.
    await act(async () => {});

    // The drop is not a failure and not an acceptance.
    expect(acceptMock).toHaveBeenCalledTimes(2);
    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(liveMessages[0].status).toBe('reconciling');
    expect(showMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();

    // The replay resolves against the server's record — convergence.
    await act(async () => {
      resolveReplay(REPLAY_ACCEPTED);
      await pending;
    });
    expect(liveMessages[0].offer?.status).toBe('accepted');
    expect(liveMessages[0].status).toBe('sent');
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith('OrderDetail', { orderId: 'ord-1' });
  });

  it('a dropped accept response followed by resync converges without a duplicate order', async () => {
    // The first request's response is lost; the replay is idempotent — the
    // backend reports the prior commit with the SAME bound checkout payload.
    acceptMock
      .mockRejectedValueOnce(networkDrop('/offers/offer-1/accept'))
      .mockResolvedValueOnce(REPLAY_ACCEPTED);

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleAcceptOffer('msg-1');
    });

    expect(acceptMock).toHaveBeenCalledTimes(2);
    expect(liveMessages[0].offer?.status).toBe('accepted');
    // One navigation, naming the order the server bound — not a second one.
    expect(navigateMock).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith('OrderDetail', { orderId: 'ord-1' });
    expect(showMock).not.toHaveBeenCalled();
  });

  it('stays reconciling when the replay is also unanswered — never a failure toast', async () => {
    acceptMock.mockRejectedValue(networkDrop('/offers/offer-1/accept'));

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleAcceptOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(liveMessages[0].status).toBe('reconciling');
    expect(showMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('treats a refused replay as a known outcome: revert, clear the marker, server wording', async () => {
    acceptMock
      .mockRejectedValueOnce(networkDrop('/offers/offer-1/accept'))
      .mockRejectedValueOnce(terminal(409, 'You cannot accept your own offer — the other participant must respond'));

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleAcceptOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(liveMessages[0].status).toBe('sent');
    expect(showMock).toHaveBeenCalledWith(
      'You cannot accept your own offer — the other participant must respond',
      'error',
    );
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe('handleDeclineOffer — mirrors the contract', () => {
  it('confirmed decline keeps the declined state and invalidates the listing', async () => {
    declineMock.mockResolvedValue({ status: 'declined' });

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleDeclineOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('declined');
    expect(showMock).not.toHaveBeenCalled();
    expect(invalidateMock).toHaveBeenCalled();
  });

  it('a terminal 409 reverts and surfaces the server’s wording without re-fetching', async () => {
    declineMock.mockRejectedValue(
      terminal(409, 'A declined offer cannot be declined', '/offers/offer-1/decline'),
    );

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleDeclineOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(showMock).toHaveBeenCalledWith(
      'A declined offer cannot be declined',
      'error',
    );
    expect(fetchOffersMock).not.toHaveBeenCalled();
  });

  it('an unknown outcome re-fetches the offer row and converges on the server’s status', async () => {
    declineMock.mockRejectedValue(networkDrop('/offers/offer-1/decline'));
    fetchOffersMock.mockResolvedValue({
      offers: [offerRow({ status: 'declined' })],
      serverNow: null,
    });

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleDeclineOffer('msg-1');
    });

    expect(fetchOffersMock).toHaveBeenCalledWith('listing-1');
    expect(liveMessages[0].offer?.status).toBe('declined');
    expect(liveMessages[0].status).toBe('sent');
    expect(showMock).not.toHaveBeenCalled();
  });

  it('a still-pending row leaves the bubble reconciling — no failure toast, no fabricated state', async () => {
    declineMock.mockRejectedValue(networkDrop('/offers/offer-1/decline'));
    fetchOffersMock.mockResolvedValue({
      offers: [offerRow({ status: 'pending' })],
      serverNow: null,
    });

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleDeclineOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(liveMessages[0].status).toBe('reconciling');
    expect(showMock).not.toHaveBeenCalled();
  });

  it('an unanswered re-fetch leaves the bubble reconciling for the next sync', async () => {
    declineMock.mockRejectedValue(networkDrop('/offers/offer-1/decline'));
    fetchOffersMock.mockRejectedValue(networkDrop('/listings/listing-1/offers'));

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleDeclineOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(liveMessages[0].status).toBe('reconciling');
    expect(showMock).not.toHaveBeenCalled();
  });
});

describe('handleCancelOffer — mirrors the contract', () => {
  it('an unknown outcome converges on the re-fetched server status', async () => {
    cancelMock.mockRejectedValue(networkDrop('/offers/offer-1/cancel'));
    fetchOffersMock.mockResolvedValue({
      offers: [offerRow({ status: 'cancelled' })],
      serverNow: null,
    });

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleCancelOffer('msg-1');
    });

    expect(fetchOffersMock).toHaveBeenCalledWith('listing-1');
    expect(liveMessages[0].offer?.status).toBe('cancelled');
    expect(liveMessages[0].status).toBe('sent');
    expect(showMock).not.toHaveBeenCalled();
  });

  it('a terminal 403 reverts and surfaces the server’s wording', async () => {
    cancelMock.mockRejectedValue(
      terminal(403, 'Only the buyer can cancel this offer', '/offers/offer-1/cancel'),
    );

    const { handlers } = renderCommerce([offerMessage()]);
    await act(async () => {
      await handlers.handleCancelOffer('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('pending');
    expect(showMock).toHaveBeenCalledWith(
      'Only the buyer can cancel this offer',
      'error',
    );
  });
});

describe('handleCounterOffer — the linked listing’s real facts', () => {
  it('carries the offer row’s listing title, asking price and the conversation id', () => {
    const { handlers } = renderCommerce([offerMessage()]);

    handlers.handleCounterOffer('msg-1', 80, 100);

    expect(navigateMock).toHaveBeenCalledWith(
      'MakeOffer',
      expect.objectContaining({
        itemId: 'listing-1',
        price: 100,
        title: 'Barbour Bedale Jacket',
        counterOffer: true,
        previousOffer: 80,
        counterRound: 1,
        parentOfferId: 'offer-1',
        conversationId: 'conv-1',
      }),
    );
    // The hardcoded "Item" anchor is gone.
    expect(navigateMock).not.toHaveBeenCalledWith(
      'MakeOffer',
      expect.objectContaining({ title: 'Item' }),
    );
  });

  it('falls back to the thread’s transaction context when the card carries no listing facts', () => {
    const bare = offerMessage({
      offer: {
        offerId: 'offer-1',
        price: 80,
        status: 'pending',
        offeredByUserId: 'u-buyer',
      },
    });
    const { handlers } = renderCommerce([bare], {
      context: {
        listing: {
          id: 'listing-1',
          title: 'Wool overshirt',
          price: 120,
          currency: 'GBP',
          status: 'active',
        },
      } as Options['context'],
    });

    handlers.handleCounterOffer('msg-1');

    expect(navigateMock).toHaveBeenCalledWith(
      'MakeOffer',
      expect.objectContaining({
        title: 'Wool overshirt',
        price: 120,
        conversationId: 'conv-1',
      }),
    );
  });

  it('states no title when no fact exists — absence, never an invented anchor', () => {
    const bare = offerMessage({
      offer: { offerId: 'offer-1', price: 80, status: 'pending' },
    });
    const { handlers } = renderCommerce([bare]);

    handlers.handleCounterOffer('msg-1');

    const params = navigateMock.mock.calls[0]?.[1] as Record<string, unknown>;
    expect(params?.title).toBe('');
  });
});

describe('handleOfferExpired — the store converges with the card', () => {
  it('patches the conversation store row, not just the local list', () => {
    const { handlers } = renderCommerce([offerMessage()]);

    act(() => {
      handlers.handleOfferExpired('msg-1');
    });

    expect(liveMessages[0].offer?.status).toBe('expired');
    expect(patchConversationMessageMock).toHaveBeenCalledWith(
      'conv-1',
      { id: 'msg-1' },
      { offerStatus: 'expired' },
    );
  });
});