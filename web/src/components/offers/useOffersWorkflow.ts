import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  useInfiniteQuery,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';
import { useToast } from '@/components/ui/Toast';
import {
  isStandingOffer,
  type OfferBoardRow,
  type OfferRowAction,
} from '@/components/orders/OfferRow';
import type { OfferConfirm } from '@/components/offers/OfferConfirmSheet';
import { useListingIds } from '@/lib/hooks/listing-resolution';
import { useSession } from '@/lib/session/SessionProvider';
import {
  OFFERS,
  cancelOffer,
  counterOffer,
  declineOffer,
  offerDirection,
  type CommerceOffer,
} from '@/lib/data/fixtures-commerce';
import { DATA_MODE } from '@/lib/api/client';
import * as commerceService from '@/lib/api/services/commerce';
import { acceptOffer } from '@/lib/commerce/offerAcceptance';
import { formatPrice } from '@/lib/utils/format';

export type OfferTab = 'received' | 'sent';

/** The window's server-side status filter. 'all' sends no status param —
 *  the pre-filter behavior; 'pending' and 'closed' are the route's family
 *  arms (live rows awaiting a response / every row that is not). */
export type OfferStatusFilter = 'all' | 'pending' | 'closed';

/** One page of the offers window as the board holds it — the wire rows
 *  mapped to board rows plus the paging facts the read carried. */
interface OffersWindowPage {
  rows: OfferBoardRow[];
  nextCursor: string | null;
  serverNow: string | null;
  hasMore: boolean;
}

/** One page of the offers window. The server caps a page at 100; 50 keeps
 *  the first page's fan-out of detail lookups bounded — the native
 *  OffersScreen's page size. */
const OFFERS_PAGE_SIZE = 50;

export const offersQueryKey = (
  viewerId: string,
  listingId: string | null = null,
  statusFilter: OfferStatusFilter = 'all',
) =>
  ['offers', 'lifecycle', viewerId, listingId ?? 'all', statusFilter] as const;

export function useOffersWorkflow() {
  const router = useRouter();
  const { show } = useToast();
  const { user, sessionLoading } = useSession();
  const queryClient = useQueryClient();
  const viewerId = user?.id ?? '';

  const searchParams = useSearchParams();
  const scopedListingId = searchParams.get('listing');

  // The window's server-side status filter. The filter lives in the query
  // key AND the wire request: a filter change opens a new window (a fresh
  // first page under the new predicate) instead of refetching the old one —
  // the honest invalidation, no client-side second guess of the server's
  // predicate.
  const [statusFilter, setStatusFilter] = useState<OfferStatusFilter>('all');

  const mapBoardRow = (o: commerceService.ListingOffer): OfferBoardRow => ({
    id: o.id,
    listingId: o.listingId,
    buyerId: o.buyerId,
    sellerId: o.sellerId,
    amount: o.offerPriceGbp,
    originalPrice: o.originalPriceGbp ?? o.offerPriceGbp,
    status: o.status,
    offeredByUserId: o.offeredByUserId,
    counterRound: o.counterRound,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt ?? o.createdAt,
    expiresAt: o.expiresAt,
    conversationId: o.conversationId ?? null,
    parentOfferId: o.parentOfferId ?? null,
    metadata: o.metadata ?? null,
    reservationStatus: o.reservationStatus ?? null,
    expiredAt: o.expiredAt ?? null,
    ...(o.orderId ? { orderId: o.orderId } : {}),
  });

  // The window is one server-paged list: the first page under the active
  // status filter, appended by keyset cursor while the reader asks for
  // more. The Received/Sent segments are an authorship split of whatever
  // the window holds — a client-side view, not a second wire dimension —
  // so paging and the filter compose without a second axis on the request.
  // The 15s poll refetches every loaded page (the auctions board's
  // discipline): a poll that reset to page one would silently drop the
  // rows the reader already walked to.
  const offersQuery = useInfiniteQuery({
    queryKey: offersQueryKey(viewerId, scopedListingId, statusFilter),
    enabled: DATA_MODE === 'live' && viewerId !== '',
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }): Promise<OffersWindowPage> => {
      // Per-listing read when the board is scoped — GET
      // /listings/:id/offers narrows server-side (the seller sees every
      // offer on their listing, a buyer only their own) and carries the
      // status filter, but does not page (one negotiation surface). The
      // unscoped window pages by keyset cursor.
      if (scopedListingId) {
        const rows = await commerceService.fetchListingOffers(
          scopedListingId,
          statusFilter === 'all' ? undefined : { status: statusFilter },
          signal,
        );
        return { rows: rows.map(mapBoardRow), nextCursor: null, serverNow: null, hasMore: false };
      }
      const page = await commerceService.fetchOffers(
        {
          ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
          ...(pageParam ? { cursor: pageParam } : {}),
          limit: OFFERS_PAGE_SIZE,
        },
        signal,
      );
      return {
        rows: page.offers.map(mapBoardRow),
        nextCursor: page.hasMore ? page.nextCursor : null,
        serverNow: page.serverNow,
        hasMore: page.hasMore,
      };
    },
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    refetchInterval: 15_000,
  });

  const [fixtureOffers, setFixtureOffers] = useState<CommerceOffer[] | null>(null);
  useEffect(() => {
    if (DATA_MODE === 'live') return;
    const t = setTimeout(() => setFixtureOffers([...OFFERS]), 150);
    return () => clearTimeout(t);
  }, []);

  const offers: OfferBoardRow[] | null =
    DATA_MODE === 'live'
      ? (offersQuery.data?.pages ?? []).flatMap((p) => p.rows)
      : fixtureOffers;
  const loadError = DATA_MODE === 'live' && offersQuery.isError;

  const reloadOffers = () => {
    if (DATA_MODE === 'live') void offersQuery.refetch();
  };
  const retryLoad = () => void offersQuery.refetch();

  const [tab, setTab] = useState<OfferTab>('received');
  const [counterTarget, setCounterTarget] = useState<CommerceOffer | null>(null);
  const [confirm, setConfirm] = useState<OfferConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  // The optional decline reason — reset each time a confirmation opens, so a
  // stale reason never rides into the next decline (the mobile parity rule).
  const [declineReason, setDeclineReason] = useState<string | null>(null);

  // ── Countdown clock ──
  // Anchored to the list response's own `serverNow` — the instant the
  // backend evaluated every row's liveness at — with the skew (server −
  // device) measured at receipt: the auctions board's serverSkewMs
  // discipline restated for the offers window. A handset clock alone must
  // not decide what a row means — a fast phone would retire a live offer,
  // a slow one would offer a move the server answers 410. A window with no
  // stamp (empty, or the per-listing read) degrades to the device clock —
  // honest degradation, never a fabricated time.
  const serverNowStamp = useMemo(() => {
    const pages = offersQuery.data?.pages ?? [];
    for (let i = pages.length - 1; i >= 0; i -= 1) {
      if (pages[i].serverNow) return pages[i].serverNow as string;
    }
    return null;
  }, [offersQuery.data]);
  const clockSkewRef = useRef(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const parsed = serverNowStamp ? Date.parse(serverNowStamp) : NaN;
    const skew =
      Number.isFinite(parsed) && offersQuery.dataUpdatedAt
        ? parsed - offersQuery.dataUpdatedAt
        : 0;
    clockSkewRef.current = Number.isFinite(skew) ? skew : 0;
    setNowMs(Date.now() + clockSkewRef.current);
  }, [serverNowStamp, offersQuery.dataUpdatedAt]);
  useEffect(() => {
    const id = setInterval(
      () => setNowMs(Date.now() + clockSkewRef.current),
      30_000,
    );
    return () => clearInterval(id);
  }, []);

  // 'Standing' — the row still carries the live offer a participant can
  // respond to. Superseded 'countered' rows (live mode) sort with history.
  const isLive = (o: CommerceOffer) => isStandingOffer(o, nowMs);

  const scopedOffers = useMemo(() => {
    const all = offers ?? [];
    return scopedListingId ? all.filter((o) => o.listingId === scopedListingId) : all;
  }, [offers, scopedListingId]);

  // The window the chips selected. Live mode: the server already applied
  // the predicate (the filter is in the query key and the wire request) —
  // re-filtering client-side would only second-guess it. Fixture mode has
  // no server, so the same family predicate runs here: pending = the
  // standing rows, closed = everything else.
  const windowOffers = useMemo(() => {
    if (DATA_MODE === 'live' || statusFilter === 'all') return scopedOffers;
    return scopedOffers.filter((o) =>
      statusFilter === 'pending' ? isLive(o) : !isLive(o),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scopedOffers, statusFilter, nowMs]);

  const tabCounts = useMemo(() => {
    let received = 0;
    let sent = 0;
    for (const o of windowOffers) {
      if (offerDirection(o, viewerId) === 'received') received += 1;
      else sent += 1;
    }
    return { received, sent };
  }, [windowOffers, viewerId]);

  const visible = useMemo(() => {
    const rows = windowOffers.filter((o) => offerDirection(o, viewerId) === tab);
    const awaiting = rows.filter((o) => isLive(o) && o.offeredByUserId !== viewerId);
    const rest = rows.filter((o) => !(isLive(o) && o.offeredByUserId !== viewerId));
    awaiting.sort(
      (a, b) =>
        Date.parse(a.expiresAt ?? a.updatedAt) - Date.parse(b.expiresAt ?? b.updatedAt),
    );
    rest.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return [...awaiting, ...rest];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowOffers, tab, viewerId, nowMs]);

  const patch = (id: string, partial: Partial<CommerceOffer>) => {
    const stamp = new Date().toISOString();
    if (DATA_MODE === 'live') {
      queryClient.setQueryData<InfiniteData<OffersWindowPage>>(
        offersQueryKey(viewerId, scopedListingId, statusFilter),
        (prev) =>
          prev
            ? {
                ...prev,
                pages: prev.pages.map((p) => ({
                  ...p,
                  rows: p.rows.map((o) =>
                    o.id === id ? { ...o, ...partial, updatedAt: stamp } : o,
                  ),
                })),
              }
            : prev,
      );
      return;
    }
    setFixtureOffers((prev) =>
      prev
        ? prev.map((o) => (o.id === id ? { ...o, ...partial, updatedAt: stamp } : o))
        : prev,
    );
  };

  const handleAction = (offer: CommerceOffer, action: OfferRowAction) => {
    if (action === 'counter') {
      setCounterTarget(offer);
      return;
    }
    setDeclineReason(null);
    setConfirm({ offer, action });
  };

  const runConfirmed = () => {
    if (!confirm || confirmBusy) return;
    const { offer, action } = confirm;
    const close = () => {
      setConfirm(null);
      setConfirmBusy(false);
    };
    if (action === 'accept') {
      setConfirmBusy(true);
      void acceptOffer(offer, viewerId)
        .then(({ orderId }) => {
          patch(offer.id, { status: 'accepted' });
          void queryClient.invalidateQueries({ queryKey: ['orders'] });
          void queryClient.invalidateQueries({ queryKey: ['offers'] });
          void queryClient.invalidateQueries({ queryKey: ['listing', offer.listingId] });
          void queryClient.invalidateQueries({ queryKey: ['listings'] });
          void queryClient.invalidateQueries({ queryKey: ['feed'] });
          show(`Offer accepted — ${formatPrice(offer.amount)}`, 'success');
          router.push(`/orders/${orderId}`);
        })
        .catch(() => show('Could not accept the offer — try again.', 'error'))
        .finally(close);
      return;
    }

    const ownMove = offer.offeredByUserId === viewerId;
    if (DATA_MODE === 'live') {
      setConfirmBusy(true);
      void commerceService
        .respondToOffer(
          offer.id,
          action,
          // The decline reason rides only when one was chosen; a no-reason
          // decline stays the original bodyless POST.
          action === 'decline' && declineReason ? { declineReason } : undefined,
        )
        .then(() => {
          patch(offer.id, {
            status: action === 'cancel' || ownMove ? 'cancelled' : 'declined',
          });
          void queryClient.invalidateQueries({ queryKey: ['offers'] });
          show(
            ownMove
              ? 'Offer withdrawn'
              : action === 'cancel'
                ? 'Offer cancelled'
                : 'Offer declined',
            'info',
          );
        })
        .catch(() => show('Could not update the offer — try again.', 'error'))
        .finally(close);
      return;
    }

    const source = OFFERS.find((o) => o.id === offer.id);
    if (source) {
      if (action === 'cancel' || ownMove) cancelOffer(source);
      else declineOffer(source);
    }
    patch(offer.id, {
      status: action === 'cancel' || ownMove ? 'cancelled' : 'declined',
    });
    show(
      ownMove
        ? 'Offer withdrawn'
        : action === 'cancel'
          ? 'Offer cancelled'
          : 'Offer declined',
      'info',
    );
    close();
  };

  const sheetListingIds = useMemo(() => {
    const ids = new Set<string>();
    if (counterTarget) ids.add(counterTarget.listingId);
    if (confirm) ids.add(confirm.offer.listingId);
    if (scopedListingId) ids.add(scopedListingId);
    return [...ids];
  }, [counterTarget, confirm, scopedListingId]);

  const { byId: resolvedListings } = useListingIds(sheetListingIds);
  const counterListing = counterTarget
    ? resolvedListings.get(counterTarget.listingId)
    : undefined;
  const confirmListing = confirm
    ? resolvedListings.get(confirm.offer.listingId)
    : undefined;
  const scopedListing = scopedListingId
    ? resolvedListings.get(scopedListingId)
    : undefined;

  const handleSendCounter = (amount: number, expiryHours?: number, message?: string) => {
    if (!counterTarget) return;
    if (DATA_MODE === 'live') {
      void commerceService
        .respondToOffer(counterTarget.id, 'counter', {
          counterPriceGbp: amount,
          expiryHours,
          conversationId: counterTarget.conversationId ?? undefined,
          ...(message ? { message } : {}),
        })
        .then(() => {
          reloadOffers();
          show(`Counter sent — ${formatPrice(amount)}`, 'success');
        })
        .catch(() => show('Could not send the counter — try again.', 'error'));
      setCounterTarget(null);
      return;
    }
    counterOffer(counterTarget, amount, viewerId, expiryHours, message);
    setFixtureOffers((prev) => (prev ? [...prev] : prev));
    setCounterTarget(null);
    show(`Counter sent — ${formatPrice(amount)}`, 'success');
  };

  return {
    router,
    user,
    sessionLoading,
    viewerId,
    scopedListingId,
    scopedListing,
    tab,
    setTab,
    statusFilter,
    setStatusFilter,
    tabCounts,
    offers,
    loadError,
    retryLoad,
    visible,
    nowMs,
    hasNextPage: DATA_MODE === 'live' && offersQuery.hasNextPage === true,
    isFetchingNextPage: offersQuery.isFetchingNextPage,
    isFetchNextPageError: offersQuery.isFetchNextPageError,
    loadMore: () => void offersQuery.fetchNextPage(),
    handleAction,
    confirm,
    confirmBusy,
    confirmListing,
    setConfirm,
    declineReason,
    setDeclineReason,
    runConfirmed,
    counterTarget,
    counterListing,
    setCounterTarget,
    handleSendCounter,
  };
}
