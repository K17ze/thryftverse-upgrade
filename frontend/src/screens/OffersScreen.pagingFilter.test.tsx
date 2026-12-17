/**
 * OffersScreen — the window pages, the status filter rides every fetch, and
 * the authorship segments compose with both.
 *
 * The screen's 50-row cap made a seller's older rows physically unreachable
 * (two 100-recipient fan-outs = 200 seller-authored rows). The window is now
 * one server-paged list: page 1 under the active status filter, appended by
 * keyset cursor on scroll. The segments (Received / Sent) are a client-side
 * authorship split of whatever the window holds — this file pins that a
 * seller's fan-out sends paginate AND filter honestly across both dimensions,
 * that a filter change opens a new window (the old cursor cannot page it),
 * and that a failed page keeps the rows on screen with a retry at the bottom
 * instead of a screen that pretends there are no offers.
 */
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  routeParams: {
    listingId: undefined as string | undefined,
    segment: undefined as 'sent' | 'received' | undefined,
  },
  currentUserId: 'seller-1' as string | undefined,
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
// The list mock exposes the paging rail: `onEndReached` becomes a tappable
// probe, and the footer renders so the failed-page retry is reachable.
vi.mock('@shopify/flash-list', async () => {
  const ReactModule = await import('react');
  const { View, Pressable } = await import('react-native');
  return {
    FlashList: ({
      data,
      renderItem,
      refreshControl,
      onEndReached,
      ListFooterComponent,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown; index: number }) => React.ReactNode;
      refreshControl?: React.ReactNode;
      onEndReached?: () => void;
      ListFooterComponent?: React.ReactNode;
    }) =>
      ReactModule.createElement(
        View,
        { testID: 'offers-list' },
        refreshControl,
        ...(data ?? []).map((item, index) =>
          ReactModule.createElement(View, { key: index }, renderItem({ item, index })),
        ),
        onEndReached
          ? ReactModule.createElement(Pressable, { testID: 'load-more', onPress: onEndReached })
          : null,
        ListFooterComponent ?? null,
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
// offerSegmentForViewer) IS — the real module is dependency-free.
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
const page = (
  offers: Array<Record<string, unknown>>,
  paging?: { hasMore?: boolean; nextCursor?: string | null },
) => ({
  offers,
  serverNow: '2026-11-14T00:00:00.000Z',
  hasMore: paging?.hasMore ?? false,
  nextCursor: paging?.nextCursor ?? null,
});
const offer = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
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
/** A seller-authored fan-out row (offer-to-likers): the seller's own send. */
const fanOut = (id: string) =>
  offer(id, { offeredByUserId: 'seller-1', metadata: { source: 'offer_to_likers' } });

/** The unique offer ids rendered since `since` — re-renders collapse. */
const renderedIds = (since: number) =>
  [...new Set(mocks.renderedRows.slice(since).map((row) => row.offer.id))];

/** Drain the microtask/effect queue so the load's setOffers lands. */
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

const loadMore = (renderer: TestRenderer.ReactTestRenderer) =>
  renderer.root.findByProps({ testID: 'load-more' });

const filterChip = (renderer: TestRenderer.ReactTestRenderer, key: 'all' | 'pending' | 'closed') =>
  renderer.root.findAllByProps({ accessibilityLabel: `offers:filter.${key}A11y` })[0];

beforeEach(() => {
  vi.clearAllMocks();
  // clearAllMocks does not clear the mockResolvedValueOnce queue — a test
  // that fails mid-sequence would otherwise leak its remaining page into the
  // next test's first fetch. The fetch mock is reset per test; every test
  // authors its own page sequence.
  mocks.fetchOffers.mockReset();
  mocks.renderedRows = [];
  mocks.currentUserId = 'seller-1';
  mocks.routeParams = { listingId: undefined, segment: undefined };
});

describe('OffersScreen paging', () => {
  it('appends the next page by cursor and never renders a row twice', async () => {
    // Page 1: three received rows, a proven next page. Page 2: two more,
    // one of which the server re-sent (a row whose updated_at moved between
    // pages) — the id merge must keep it from rendering twice.
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offer('r-1'), offer('r-2'), offer('r-3')], {
        hasMore: true,
        nextCursor: 'cursor-1',
      }))
      .mockResolvedValueOnce(page([offer('r-3'), offer('r-4')], { hasMore: false }));

    const renderer = await renderScreen();
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(1);
    expect(mocks.fetchOffers).toHaveBeenCalledWith({ limit: 50 });
    expect(renderedIds(0)).toEqual(['r-1', 'r-2', 'r-3']);

    const marker = mocks.renderedRows.length;
    await act(async () => {
      loadMore(renderer).props.onPress();
    });
    await flush();

    // The second fetch carries the cursor the server issued — and nothing
    // else: the filter is 'all', so no status param rides it.
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(2);
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(2, { limit: 50, cursor: 'cursor-1' });
    expect(renderedIds(marker)).toEqual(['r-1', 'r-2', 'r-3', 'r-4']);

    // The list is exhausted: the server offered no cursor, so scrolling to
    // the end again spends no request.
    await act(async () => {
      loadMore(renderer).props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(2);
    act(() => renderer.unmount());
  });

  it('a failed page keeps the rows on screen and the footer retry re-issues the cursor', async () => {
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offer('r-1'), offer('r-2'), offer('r-3')], {
        hasMore: true,
        nextCursor: 'cursor-1',
      }))
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValueOnce(page([offer('r-4')], { hasMore: false }));

    const renderer = await renderScreen();
    await act(async () => {
      loadMore(renderer).props.onPress();
    });
    await flush();

    // The failure is a page failure, not a list failure: the rows already
    // on screen stay, and no error toast fires over them.
    expect(renderedIds(0)).toEqual(['r-1', 'r-2', 'r-3']);
    expect(mocks.showError).not.toHaveBeenCalled();

    // Scrolling to the end must not keep re-firing the failed page.
    await act(async () => {
      loadMore(renderer).props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(2);

    // The footer's retry is the deliberate path back — same cursor.
    const retry = renderer.root.findAllByProps({ accessibilityLabel: 'offers:paging.retry' });
    expect(retry.length).toBeGreaterThan(0);
    await act(async () => {
      retry[0].props.onPress();
    });
    await flush();

    expect(mocks.fetchOffers).toHaveBeenCalledTimes(3);
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(3, { limit: 50, cursor: 'cursor-1' });
    expect(renderedIds(0)).toEqual(['r-1', 'r-2', 'r-3', 'r-4']);
    act(() => renderer.unmount());
  });
});

describe('OffersScreen status filter', () => {
  it('sends the status param and opens a new window per filter', async () => {
    mocks.fetchOffers
      .mockResolvedValueOnce(page([offer('r-1')]))
      .mockResolvedValueOnce(page([offer('p-1')]))
      .mockResolvedValueOnce(page([offer('c-1')]))
      .mockResolvedValueOnce(page([offer('a-2')]));

    const renderer = await renderScreen();
    // 'all' is the default and sends no status param — the pre-filter shape.
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(1, { limit: 50 });

    let marker = mocks.renderedRows.length;
    await act(async () => {
      filterChip(renderer, 'pending').props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(2, { limit: 50, status: 'pending' });
    // The window reset: the new filter's rows replace the old ones.
    expect(renderedIds(marker)).toEqual(['p-1']);

    marker = mocks.renderedRows.length;
    await act(async () => {
      filterChip(renderer, 'closed').props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(3, { limit: 50, status: 'closed' });
    expect(renderedIds(marker)).toEqual(['c-1']);

    marker = mocks.renderedRows.length;
    await act(async () => {
      filterChip(renderer, 'all').props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(4, { limit: 50 });
    expect(renderedIds(marker)).toEqual(['a-2']);
    act(() => renderer.unmount());
  });

  it('pressing the active filter again does not refetch', async () => {
    mocks.fetchOffers.mockResolvedValue(page([offer('r-1')]));

    const renderer = await renderScreen();
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(1);

    await act(async () => {
      filterChip(renderer, 'all').props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenCalledTimes(1);
    act(() => renderer.unmount());
  });
});

describe('OffersScreen segments compose with filter and paging', () => {
  it('a seller’s fan-out sends paginate under Sent with the filter riding every fetch', async () => {
    // The seller's Sent segment holds their own fan-out sends. Three land on
    // page 1 with a proven next page; the Pending filter re-opens the window
    // (the same rows — they are pending); two more land on page 2.
    mocks.routeParams = { listingId: undefined, segment: 'sent' };
    mocks.fetchOffers
      .mockResolvedValueOnce(
        page([fanOut('f-1'), fanOut('f-2'), fanOut('f-3')], {
          hasMore: true,
          nextCursor: 'cursor-1',
        }),
      )
      .mockResolvedValueOnce(
        page([fanOut('f-1'), fanOut('f-2'), fanOut('f-3')], {
          hasMore: true,
          nextCursor: 'cursor-2',
        }),
      )
      .mockResolvedValueOnce(page([fanOut('f-4'), fanOut('f-5')], { hasMore: false }));

    const renderer = await renderScreen();
    expect(renderedIds(0)).toEqual(['f-1', 'f-2', 'f-3']);

    // The Pending filter: the fan-out rows are pending, so the server keeps
    // returning them — and the param rides the NEXT page fetch too.
    await act(async () => {
      filterChip(renderer, 'pending').props.onPress();
    });
    await flush();
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(2, { limit: 50, status: 'pending' });
    expect(renderedIds(0)).toEqual(['f-1', 'f-2', 'f-3']);

    const marker = mocks.renderedRows.length;
    await act(async () => {
      loadMore(renderer).props.onPress();
    });
    await flush();

    // Filter × pagination × segments compose: the page-2 fetch carries BOTH
    // the cursor and the status filter, and the appended rows land under
    // Sent — the seller's own sends, announced as their send.
    expect(mocks.fetchOffers).toHaveBeenNthCalledWith(3, {
      limit: 50,
      status: 'pending',
      cursor: 'cursor-2',
    });
    const appended = renderedIds(marker);
    expect(appended).toEqual(['f-1', 'f-2', 'f-3', 'f-4', 'f-5']);
    const directions = new Map(
      mocks.renderedRows.slice(marker).map((row) => [row.offer.id, row.direction]),
    );
    expect(directions.get('f-4')).toBe('sent');
    expect(directions.get('f-5')).toBe('sent');
    act(() => renderer.unmount());
  });
});