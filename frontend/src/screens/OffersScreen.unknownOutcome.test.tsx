/**
 * OffersScreen — the lifecycle actions honour the chat thread's
 * unknown-outcome contract (§37.7), per wave-9 R1.
 *
 * The chat path (useConversationCommerce) classifies every
 * POST /offers/:id/{accept,decline,cancel} failure through one shared
 * ladder (services/offerMutationOutcome). This file pins that the Offers
 * screen — the other surface driving the same mutations — honours the same
 * contract instead of toasting failure for every error class:
 *
 * 1. CONFIRMED accept: the accepted toast, the refetch, and navigation to
 *    the order that was actually created.
 * 2. TERMINAL 4xx: the server's own wording surfaces, the refused request
 *    is never replayed, and the row is not left checking.
 * 3. UNKNOWN (dropped response): no failure toast and no fabricated state —
 *    the row enters the visible checking state, then converges on the
 *    idempotent accept replay (the backend reports the prior commit with
 *    the SAME bound checkout payload, so convergence names the same order,
 *    never a duplicate) or, for decline/cancel, on the re-fetched offer
 *    row. A still-pending re-fetch leaves the row checking.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiRequestError } from '../lib/apiClient';

const mocks = vi.hoisted(() => ({
  routeParams: {
    listingId: 'listing-1' as string | undefined,
    segment: 'received' as 'sent' | 'received' | undefined,
  },
  fetchOffers: vi.fn(),
  acceptOffer: vi.fn(),
  declineOffer: vi.fn(),
  cancelOffer: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  invalidateQueries: vi.fn(),
  navigate: vi.fn(),
  formatFromFiat: vi.fn((value: number) => `£${value}`),
  t: vi.fn((key: string) => key),
  /** Every OfferRow render's props, in order — the last entry is the live one. */
  offerRowProps: [] as Array<Record<string, unknown>>,
}));

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    colors: new Proxy({}, { get: (_target, property) => String(property) }),
  }),
}));
vi.mock('@react-navigation/native', async () => {
  const ReactModule = await import('react');
  return {
    useRoute: () => ({ params: mocks.routeParams }),
    useNavigation: () => ({ goBack: vi.fn(), navigate: mocks.navigate }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      ReactModule.useEffect(() => callback(), [callback]);
    },
  };
});
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: [] }) }));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: unknown) => unknown) => selector({
    currentUser: { id: 'seller-1' },
    conversations: [],
  }),
}));
vi.mock('../hooks/useConnectivity', () => ({ useConnectivity: () => ({ isOffline: false }) }));
vi.mock('../hooks/useNotifications', () => ({
  useNotifications: () => ({ showError: mocks.showError, showSuccess: mocks.showSuccess, showInfo: mocks.showInfo }),
}));
vi.mock('../hooks/useHaptic', () => ({ useHaptic: () => ({ light: vi.fn() }) }));
vi.mock('../performance/visuallyComplete', () => ({ useVisuallyComplete: () => vi.fn() }));
vi.mock('../hooks/useFormattedPrice', () => ({ useFormattedPrice: () => ({ formatFromFiat: mocks.formatFromFiat }) }));
vi.mock('../hooks/useServerClock', () => ({ useServerClock: () => ({ offsetMs: 0, needsResync: false }) }));
vi.mock('../services/realtimeClient', () => ({ useUserOfferEvent: vi.fn() }));
vi.mock('../services/listingOffersApi', () => ({
  fetchMyOffersFromApi: mocks.fetchOffers,
  acceptListingOfferOnApi: mocks.acceptOffer,
  declineListingOfferOnApi: mocks.declineOffer,
  cancelListingOfferOnApi: mocks.cancelOffer,
}));
vi.mock('../services/listingsApi', () => ({ fetchListingByIdFromApi: vi.fn(async () => null) }));
vi.mock('../services/profileApi', () => ({ fetchPublicProfile: vi.fn(async () => null) }));
vi.mock('../components/ui/ScreenHeader', () => ({ ScreenHeader: () => null }));
vi.mock('../components/AppRefreshControl', async () => {
  const ReactModule = await import('react');
  const { Pressable } = await import('react-native');
  return {
    AppRefreshControl: ({ onRefresh }: { onRefresh: () => void }) =>
      ReactModule.createElement(Pressable, { testID: 'refresh-control', onPress: onRefresh }),
  };
});
vi.mock('../components/AnimatedPressable', async () => {
  const ReactModule = await import('react');
  const { Pressable } = await import('react-native');
  return { AnimatedPressable: (props: React.ComponentProps<typeof Pressable>) => ReactModule.createElement(Pressable, props) };
});
vi.mock('@shopify/flash-list', async () => {
  const ReactModule = await import('react');
  const { View } = await import('react-native');
  return {
    FlashList: ({
      data,
      renderItem,
      refreshControl,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown; index: number }) => React.ReactNode;
      refreshControl?: React.ReactNode;
    }) =>
      ReactModule.createElement(
        View,
        { testID: 'offers-list' },
        refreshControl,
        ...(data ?? []).map((item, index) =>
          ReactModule.createElement(View, { key: index }, renderItem({ item, index })),
        ),
      ),
  };
});
vi.mock('../components/offers/OfferRow', async () => {
  const ReactModule = await import('react');
  const { Pressable } = await import('react-native');
  return {
    OfferRow: (props: Record<string, any>) => {
      mocks.offerRowProps.push(props);
      return ReactModule.createElement(
        ReactModule.Fragment,
        null,
        ReactModule.createElement(
          Pressable,
          { testID: `offer-action-accept-${props.offer.id}`, onPress: () => props.onAction(props.offer, 'accept') },
          'accept',
        ),
        ReactModule.createElement(
          Pressable,
          { testID: `offer-action-decline-${props.offer.id}`, onPress: () => props.onAction(props.offer, 'decline') },
          'decline',
        ),
        ReactModule.createElement(
          Pressable,
          { testID: `offer-action-cancel-${props.offer.id}`, onPress: () => props.onAction(props.offer, 'cancel') },
          'cancel',
        ),
      );
    },
    effectiveOfferStatus: (offer: { status: string }) => offer.status,
    nextOfferTickMs: () => null,
    offerAnswerIsStale: () => false,
  };
});
// The chain rail is not under test here, but authorship (offerAuthorId /
// offerSegmentForViewer) is — segmentation decides which segment renders
// the row these tests act on. The real module is dependency-free.
vi.mock('../components/offers/offerChains', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/offers/offerChains')>();
  return { ...actual, negotiationRounds: () => [] };
});
vi.mock('../components/EmptyState', () => ({ EmptyState: () => null }));
vi.mock('../components/SkeletonLoader', () => ({ SkeletonLoader: () => null }));
vi.mock('../components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('../components/ConfirmationSheet', async () => {
  const ReactModule = await import('react');
  const { Pressable } = await import('react-native');
  return {
    ConfirmationSheet: (props: { visible: boolean; onConfirm: () => void }) =>
      props.visible
        ? ReactModule.createElement(Pressable, { testID: 'confirm-sheet-confirm', onPress: props.onConfirm })
        : null,
  };
});
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: mocks.t }) }));

import OffersScreen from './OffersScreen';

const future = '2099-01-01T00:00:00.000Z';
const page = (offers: Array<Record<string, unknown>>) => ({ offers, serverNow: '2026-11-14T00:00:00.000Z' });
const offerFixture = (overrides: Record<string, unknown> = {}) => ({
  id: 'offer-1',
  listingId: 'listing-1',
  buyerId: 'buyer-1',
  sellerId: 'seller-1',
  offeredByUserId: 'buyer-1',
  offerPriceGbp: 80,
  originalPriceGbp: 100,
  status: 'pending',
  expiresAt: future,
  updatedAt: future,
  reservationStatus: null,
  reservationExpiresAt: null,
  orderId: null,
  conversationId: null,
  ...overrides,
});

const CHECKOUT = {
  orderId: 'ord-1',
  reservationId: 'res-1',
  reservationStatus: 'active' as const,
  expiresAt: null,
};
const FRESH_ACCEPTED = { status: 'accepted' as const, idempotentReplay: false, checkout: CHECKOUT };
const REPLAY_ACCEPTED = { status: 'accepted' as const, idempotentReplay: true, checkout: CHECKOUT };

function networkDrop(path: string) {
  return new ApiRequestError(`Network request failed for ${path}: connection reset`);
}
function terminal(status: number, message: string, path = '/offers/offer-1/accept') {
  return new ApiRequestError(`Request failed (${status}) for ${path}`, status, {
    ok: false,
    error: message,
  });
}

/** Drain the microtask/effect queue so async chains inside act settle. */
async function flush(times = 5) {
  for (let i = 0; i < times; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function renderScreen() {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<OffersScreen />);
  });
  await flush();
  return renderer;
}

/** The live row's latest props — the state the screen renders right now. */
function liveRowProps(): { offer?: { status?: string }; isReconciling?: boolean } {
  const last = mocks.offerRowProps[mocks.offerRowProps.length - 1] as
    | { offer?: { status?: string }; isReconciling?: boolean }
    | undefined;
  if (!last) throw new Error('no offer row rendered');
  return last;
}

async function tapAction(renderer: TestRenderer.ReactTestRenderer, action: 'accept' | 'decline' | 'cancel') {
  await act(async () => {
    renderer.root.findByProps({ testID: `offer-action-${action}-offer-1` }).props.onPress();
  });
  await act(async () => {
    renderer.root.findByProps({ testID: 'confirm-sheet-confirm' }).props.onPress();
  });
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.offerRowProps = [];
  mocks.routeParams = { listingId: 'listing-1', segment: 'received' };
});

describe('OffersScreen — confirmed accept', () => {
  it('toasts, refetches and navigates to the order that was created', async () => {
    mocks.fetchOffers.mockResolvedValue(page([offerFixture()]));
    mocks.acceptOffer.mockResolvedValue(FRESH_ACCEPTED);

    const renderer = await renderScreen();
    await tapAction(renderer, 'accept');

    expect(mocks.acceptOffer).toHaveBeenCalledTimes(1);
    expect(mocks.showSuccess).toHaveBeenCalledWith('offers:toast.acceptedTitle', 'offers:toast.acceptedBody');
    expect(mocks.showError).not.toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith('OrderDetail', { orderId: 'ord-1' });
    // The mount load plus the post-accept refetch (first-accept-wins siblings).
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(2);
    expect(liveRowProps().isReconciling).not.toBe(true);
  });
});

describe('OffersScreen — explicit terminal 4xx', () => {
  it('surfaces the server’s own wording, never replays a refused request', async () => {
    mocks.fetchOffers.mockResolvedValue(page([offerFixture()]));
    mocks.acceptOffer.mockRejectedValue(terminal(410, 'Offer has expired'));

    const renderer = await renderScreen();
    await tapAction(renderer, 'accept');

    expect(mocks.showError).toHaveBeenCalledWith('offers:toast.actionFailedTitle', 'Offer has expired');
    expect(mocks.acceptOffer).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(liveRowProps().isReconciling).not.toBe(true);
  });
});

describe('OffersScreen — unknown outcome on accept', () => {
  it('enters the checking state with no toast, then converges on the idempotent replay', async () => {
    let resolveReplay!: (value: typeof REPLAY_ACCEPTED) => void;
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offerFixture()]))
      .mockResolvedValue(page([offerFixture({ status: 'accepted', orderId: 'ord-1' })]));
    mocks.acceptOffer
      .mockRejectedValueOnce(networkDrop('/offers/offer-1/accept'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveReplay = resolve;
          }),
      );

    const renderer = await renderScreen();
    await tapAction(renderer, 'accept');

    // The drop is not a failure and not an acceptance: quiet checking.
    expect(mocks.acceptOffer).toHaveBeenCalledTimes(2);
    expect(mocks.showError).not.toHaveBeenCalled();
    expect(mocks.showSuccess).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
    expect(liveRowProps().isReconciling).toBe(true);

    // The replay resolves against the server's record — convergence names
    // the SAME order, never a duplicate.
    await act(async () => {
      resolveReplay(REPLAY_ACCEPTED);
    });
    await flush();

    expect(mocks.showSuccess).toHaveBeenCalledWith('offers:toast.acceptedTitle', 'offers:toast.acceptedBody');
    expect(mocks.navigate).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith('OrderDetail', { orderId: 'ord-1' });
    expect(liveRowProps().isReconciling).not.toBe(true);
  });

  it('a refused replay is a known outcome: server wording, checking cleared', async () => {
    mocks.fetchOffers.mockResolvedValue(page([offerFixture()]));
    mocks.acceptOffer
      .mockRejectedValueOnce(networkDrop('/offers/offer-1/accept'))
      .mockRejectedValueOnce(terminal(409, 'You cannot accept your own offer — the other participant must respond'));

    const renderer = await renderScreen();
    await tapAction(renderer, 'accept');

    expect(mocks.showError).toHaveBeenCalledWith(
      'offers:toast.actionFailedTitle',
      'You cannot accept your own offer — the other participant must respond',
    );
    expect(liveRowProps().isReconciling).not.toBe(true);
    expect(mocks.navigate).not.toHaveBeenCalled();
  });
});

describe('OffersScreen — unknown outcome on decline/cancel', () => {
  it.each([
    ['decline', 'declined'] as const,
    ['cancel', 'cancelled'] as const,
  ])('an unknown %s outcome converges on the re-fetched server status, silently', async (action, convergedStatus) => {
    const mutation = action === 'decline' ? mocks.declineOffer : mocks.cancelOffer;
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offerFixture()]))
      .mockResolvedValueOnce(page([offerFixture({ status: convergedStatus })]));
    mutation.mockRejectedValue(networkDrop(`/offers/offer-1/${action}`));

    const renderer = await renderScreen();
    await tapAction(renderer, action);

    // A refusal-free unknown: no failure toast, no info toast claiming the
    // action succeeded — the row's own status is the feedback.
    expect(mocks.showError).not.toHaveBeenCalled();
    expect(mocks.showInfo).not.toHaveBeenCalled();
    // The decline/cancel mutation is never replayed — the re-fetch resolves it.
    expect(mutation).toHaveBeenCalledTimes(1);
    expect(liveRowProps().offer?.status).toBe(convergedStatus);
    expect(liveRowProps().isReconciling).not.toBe(true);
    expect(mocks.invalidateQueries).toHaveBeenCalled();
  });

  it('a still-pending re-fetch leaves the row checking — never a failure toast', async () => {
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offerFixture()]))
      .mockResolvedValueOnce(page([offerFixture()]));
    mocks.declineOffer.mockRejectedValue(networkDrop('/offers/offer-1/decline'));

    const renderer = await renderScreen();
    await tapAction(renderer, 'decline');

    expect(mocks.showError).not.toHaveBeenCalled();
    expect(mocks.showInfo).not.toHaveBeenCalled();
    expect(liveRowProps().isReconciling).toBe(true);
  });

  it('an unanswered resolution read leaves the row checking for the next load', async () => {
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offerFixture()]))
      .mockRejectedValueOnce(networkDrop('/users/me/offers'));
    mocks.declineOffer.mockRejectedValue(networkDrop('/offers/offer-1/decline'));

    const renderer = await renderScreen();
    await tapAction(renderer, 'decline');

    expect(mocks.showError).not.toHaveBeenCalled();
    expect(liveRowProps().isReconciling).toBe(true);
  });
});