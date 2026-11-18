import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  routeParams: { listingId: 'listing-1', segment: 'sent' as 'sent' | 'received' | undefined },
  fetchOffers: vi.fn(),
  showError: vi.fn(),
  showSuccess: vi.fn(),
  showInfo: vi.fn(),
  invalidateQueries: vi.fn(),
  formatFromFiat: vi.fn((value: number) => `£${value}`),
  t: vi.fn((key: string) => key),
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
    currentUser: { id: 'buyer-1' },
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
    FlashList: ({ refreshControl }: { refreshControl: React.ReactNode }) =>
      ReactModule.createElement(View, { testID: 'offers-list' }, refreshControl),
  };
});
vi.mock('../components/offers/OfferRow', () => ({
  OfferRow: () => null,
  effectiveOfferStatus: (offer: { status: string }) => offer.status,
  nextOfferTickMs: () => null,
  offerAnswerIsStale: () => false,
}));
vi.mock('../components/offers/offerChains', () => ({ chainHistorySummary: () => null, offerAuthorId: () => 'buyer-1' }));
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
