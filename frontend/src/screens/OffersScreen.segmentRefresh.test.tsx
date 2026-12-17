import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  routeParams: { listingId: 'listing-1', segment: 'sent' as 'sent' | 'received' | undefined },
  currentUserId: 'buyer-1' as string | undefined,
  fetchOffers: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  invalidateQueries: vi.fn(),
  formatFromFiat: vi.fn((value: number) => `£${value}`),
  t: vi.fn((key: string) => key),
  /** Every OfferRow render's (offer, direction), in order — the rows the
   *  active segment is showing right now. */
  renderedRows: [] as Array<{ offer: { id: string }; direction: string }>,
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
    useNavigation: () => ({ goBack: vi.fn(), navigate: vi.fn() }),
    useFocusEffect: (callback: () => void | (() => void)) => {
      ReactModule.useEffect(() => callback(), [callback]);
    },
  };
});
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }) }));
vi.mock('../context/BackendDataContext', () => ({ useBackendData: () => ({ listings: [] }) }));
vi.mock('../store/useStore', () => ({
  useStore: (selector: (state: unknown) => unknown) => selector({
    currentUser: mocks.currentUserId ? { id: mocks.currentUserId } : null,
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
vi.mock('../services/listingOffersApi', () => ({ fetchMyOffersFromApi: mocks.fetchOffers }));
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
vi.mock('../components/offers/OfferRow', () => ({
  OfferRow: (props: { offer: { id: string }; direction: string }) => {
    mocks.renderedRows.push({ offer: props.offer, direction: props.direction });
    return null;
  },
  effectiveOfferStatus: (offer: { status: string }) => offer.status,
  nextOfferTickMs: () => null,
  offerAnswerIsStale: () => false,
}));
// The chain rail is not under test here, but authorship (offerAuthorId /
// offerSegmentForViewer) IS — the real module is dependency-free, so the
// mock keeps only the rail stub and the real segmentation functions.
vi.mock('../components/offers/offerChains', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/offers/offerChains')>();
  return { ...actual, negotiationRounds: () => [] };
});
vi.mock('../components/EmptyState', () => ({ EmptyState: () => null }));
vi.mock('../components/SkeletonLoader', () => ({ SkeletonLoader: () => null }));
vi.mock('../components/OfflineBanner', () => ({ OfflineBanner: () => null }));
vi.mock('../components/ConfirmationSheet', () => ({ ConfirmationSheet: () => null }));
vi.mock('../i18n/useAppTranslation', () => ({ useAppTranslation: () => ({ t: mocks.t }) }));

import OffersScreen from './OffersScreen';

const future = '2099-01-01T00:00:00.000Z';
const page = (offers: Array<Record<string, unknown>>) => ({ offers, serverNow: '2026-11-14T00:00:00.000Z' });
const offer = (id: string, buyerId: string, sellerId: string, offeredByUserId: string) => ({
  id,
  listingId: 'listing-1',
  buyerId,
  sellerId,
  offeredByUserId,
  offerPriceGbp: 80,
  originalPriceGbp: 100,
  status: 'pending',
  expiresAt: future,
  updatedAt: future,
  reservationStatus: null,
  reservationExpiresAt: null,
  orderId: null,
  conversationId: null,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.renderedRows = [];
  mocks.currentUserId = 'buyer-1';
  mocks.routeParams = { listingId: 'listing-1', segment: 'sent' };
});

describe('OffersScreen requested segment', () => {
  it('keeps a manual tab choice after refreshed offer data replaces the rows', async () => {
    mocks.fetchOffers
      .mockResolvedValueOnce(page([
        offer('sent-1', 'buyer-1', 'seller-1', 'buyer-1'),
        offer('received-1', 'seller-2', 'buyer-1', 'seller-2'),
      ]))
      .mockResolvedValueOnce(page([
        offer('sent-2', 'buyer-1', 'seller-1', 'buyer-1'),
        offer('received-2', 'seller-2', 'buyer-1', 'seller-2'),
      ]));

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<OffersScreen />);
      await Promise.resolve();
    });

    const receivedTab = () => renderer.root.findAllByProps({ accessibilityLabel: 'offers:segment.receivedA11y' })[0];
    const sentTab = () => renderer.root.findAllByProps({ accessibilityLabel: 'offers:segment.sentA11y' })[0];
    expect(sentTab().props.accessibilityState.selected).toBe(true);

    act(() => receivedTab().props.onPress());
    expect(receivedTab().props.accessibilityState.selected).toBe(true);

    const refresh = renderer.root.findByProps({ testID: 'refresh-control' });
    await act(async () => { await refresh.props.onPress(); });

    expect(mocks.fetchOffers).toHaveBeenCalledTimes(2);
    expect(receivedTab().props.accessibilityState.selected).toBe(true);
    expect(sentTab().props.accessibilityState.selected).toBe(false);
    act(() => renderer.unmount());
  });
});

// ── Authorship segmentation ───────────────────────────────────────
// The offer-to-likers fan-out writes one row per liker authored by the
// SELLER (offered_by_user_id = seller). Party-role segmentation filed it
// under the seller's Received ("offers from buyers") and the buyer's Sent
// ("offers you make") — both false. Authorship files it under Sent for the
// seller author and Received for the buyer.
describe('OffersScreen authorship segmentation', () => {
  const fanOutRow = offer('fanout-1', 'buyer-1', 'seller-1', 'seller-1');
  const buyerOfferRow = offer('buyer-1', 'buyer-1', 'seller-1', 'buyer-1');

  /** The rows rendered since the last clear — one segment's worth. */
  const rowsSince = (since: number) =>
    new Map(mocks.renderedRows.slice(since).map((row) => [row.offer.id, row.direction]));

  /** Drain the microtask/effect queue so the load's setOffers lands. */
  async function flush(times = 5) {
    for (let i = 0; i < times; i += 1) {
      await act(async () => {
        await Promise.resolve();
      });
    }
  }

  it('files a fan-out row under Sent for the seller who authored it', async () => {
    mocks.currentUserId = 'seller-1';
    mocks.routeParams = { listingId: 'listing-1', segment: 'received' };
    mocks.fetchOffers.mockResolvedValue(page([fanOutRow, buyerOfferRow]));

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<OffersScreen />);
    });
    await flush();

    // Received: the buyer's offer — not the seller's own fan-out send.
    const received = rowsSince(0);
    expect(received.get('buyer-1')).toBe('received');
    expect(received.has('fanout-1')).toBe(false);

    const sentTab = () => renderer.root.findAllByProps({ accessibilityLabel: 'offers:segment.sentA11y' })[0];
    const afterReceived = mocks.renderedRows.length;
    act(() => sentTab().props.onPress());

    // Sent: the seller's own fan-out row, announced as their send.
    const sent = rowsSince(afterReceived);
    expect(sent.get('fanout-1')).toBe('sent');
    expect(sent.has('buyer-1')).toBe(false);
    act(() => renderer.unmount());
  });

  it('files the same fan-out row under Received for the buyer who received it', async () => {
    mocks.currentUserId = 'buyer-1';
    mocks.routeParams = { listingId: 'listing-1', segment: 'received' };
    mocks.fetchOffers.mockResolvedValue(page([fanOutRow, buyerOfferRow]));

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<OffersScreen />);
    });
    await flush();

    // Received: the fan-out private offer (seller-authored), announced as
    // received — not the buyer's own offer.
    const received = rowsSince(0);
    expect(received.get('fanout-1')).toBe('received');
    expect(received.has('buyer-1')).toBe(false);

    const sentTab = () => renderer.root.findAllByProps({ accessibilityLabel: 'offers:segment.sentA11y' })[0];
    const afterReceived = mocks.renderedRows.length;
    act(() => sentTab().props.onPress());

    // Sent: the buyer's own offer.
    const sent = rowsSince(afterReceived);
    expect(sent.get('buyer-1')).toBe('sent');
    expect(sent.has('fanout-1')).toBe(false);
    act(() => renderer.unmount());
  });
});
