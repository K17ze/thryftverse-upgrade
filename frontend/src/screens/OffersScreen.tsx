/**
 * OffersScreen — the single surface where the offer lifecycle is visible
 * and actionable.
 *
 * Data comes from GET /users/me/offers, which returns both directions of
 * every negotiation the viewer is in. Segmentation is keyed on
 * AUTHORSHIP (`offeredByUserId`), not party role: "Received" holds the
 * offers the counterparty authored — a buyer's offers to the viewer as
 * seller, and a seller's counters and offer-to-likers private offers to
 * the viewer as buyer; "Sent" holds everything the viewer authored,
 * including their own counters and fan-out rows (see
 * offerChains.offerSegmentForViewer).
 *
 * Actions follow the server's authorization rules exactly:
 *   - seller may accept / decline / counter a pending offer they did not
 *     author;
 *   - buyer may counter or cancel a pending offer they did not author
 *     (i.e. a seller's counter or private offer), and may cancel their own
 *     pending offer.
 *
 * Truthfulness (AGENTS.md §11):
 *   - The backend expires offers lazily; a `pending` row past `expiresAt`
 *     is rendered as expired and shows no actions.
 *   - Accept uses the returned checkout payload — the orderId is real —
 *     and routes to OrderDetail (Checkout cannot consume an orderId yet;
 *     see useConversationCommerce for the documented seam).
 *   - After accept, the list is refetched because first-accept-wins
 *     declines sibling pending offers on the same listing.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { RadiusRoleValue } from '../theme/surfaceRadiusRules';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { OfflineBanner } from '../components/OfflineBanner';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { AnimatedPressable } from '../components/AnimatedPressable';
import {
  OfferRow,
  effectiveOfferStatus,
  nextOfferTickMs,
  offerAnswerIsStale,
  type OfferRowAction,
} from '../components/offers/OfferRow';
import { negotiationRounds, offerAuthorId, offerSegmentForViewer } from '../components/offers/offerChains';
import {
  acceptListingOfferOnApi,
  cancelListingOfferOnApi,
  declineListingOfferOnApi,
  fetchMyOffersFromApi,
  type AcceptListingOfferResult,
  type DeclineReason,
  type ListingOffer,
} from '../services/listingOffersApi';
import { ListPrefetch } from '../constants/listPrefetch';
import { ListPaginationFooter } from '../components/ListPaginationFooter';
import { classifyOfferMutationError } from '../services/offerMutationOutcome';
import { fetchListingByIdFromApi } from '../services/listingsApi';
import { fetchPublicProfile } from '../services/profileApi';
import { useBackendData } from '../context/BackendDataContext';
import { useStore } from '../store/useStore';
import { useConnectivity } from '../hooks/useConnectivity';
import { useUserOfferEvent } from '../services/realtimeClient';
import { useNotifications } from '../hooks/useNotifications';
import { useHaptic } from '../hooks/useHaptic';
import { useVisuallyComplete } from '../performance/visuallyComplete';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useServerClock } from '../hooks/useServerClock';
import { parseApiError } from '../lib/apiClient';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../platform/server/queryKeys';
import type { RootStackParamList } from '../navigation/types';
import { resolveOffersSegmentForRouteChange, type OffersRouteIntent, type OffersSegment } from './offersSegmentRoute';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'Offers'>;
type Segment = OffersSegment;

/** The window's server-side status filter. 'all' sends no status param —
 *  the pre-filter behavior; 'pending' and 'closed' are the offerStatusFilterClause
 *  arms (live rows awaiting a response / every row that is not). */
type OffersStatusFilter = 'all' | 'pending' | 'closed';

const STATUS_FILTERS: readonly OffersStatusFilter[] = ['all', 'pending', 'closed'];

/** One page of the offers window. The server caps a page at 100; 50 keeps
 *  the first page's fan-out of detail lookups bounded (see the caps below). */
const OFFERS_PAGE_SIZE = 50;

/** Caps on the batched detail lookups — bounds worst-case fan-out. */
const MAX_LISTING_LOOKUPS = 12;
const MAX_PROFILE_LOOKUPS = 10;

interface ListingMeta {
  title?: string;
  image?: string | null;
}

export default function OffersScreen() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('offers');
  const queryClient = useQueryClient();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteT>();
  const scopeListingId = route.params?.listingId;
  const requestedSegment = route.params?.segment;
  const { isOffline } = useConnectivity();
  const { showSuccess, showError, showInfo } = useNotifications();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const reportReady = useVisuallyComplete('Offers');
  const { listings } = useBackendData();
  const currentUser = useStore((s) => s.currentUser);
  const conversations = useStore((s) => s.conversations);
  const currentUserId = currentUser?.id;

  const [offers, setOffers] = useState<ListingOffer[] | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [actingOfferId, setActingOfferId] = useState<string | null>(null);
  // The offers whose lifecycle mutation hit an unknown outcome (§37.7): the
  // request may have committed, so each of those rows renders the quiet
  // checking state until the server's own record resolves it — never a
  // failure toast, never a fabricated state. Per-offer, like the chat
  // thread's per-message marker: two concurrent unknowns never cross-talk.
  // Cleared when the replay/re-fetch converges or a fresh load shows the
  // row has moved on.
  const [reconcilingOfferIds, setReconcilingOfferIds] = useState<ReadonlySet<string>>(new Set());
  const markOfferReconciling = useCallback((offerId: string) => {
    setReconcilingOfferIds((prev) => {
      if (prev.has(offerId)) return prev;
      const next = new Set(prev);
      next.add(offerId);
      return next;
    });
  }, []);
  const clearOfferReconciling = useCallback((offerId: string) => {
    setReconcilingOfferIds((prev) => {
      if (!prev.has(offerId)) return prev;
      const next = new Set(prev);
      next.delete(offerId);
      return next;
    });
  }, []);
  const [segment, setSegment] = useState<Segment>(requestedSegment ?? 'received');
  const [statusFilter, setStatusFilter] = useState<OffersStatusFilter>('all');
  // The keyset cursor for the next page — null once the server has said
  // there is nothing more (or before the first page lands).
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // A failed *page* is a different fact from a failed *list*: the rows
  // already on screen are still true, and the honest response is a retry at
  // the bottom of them, not a screen that pretends there are no offers.
  const [pageFailed, setPageFailed] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [serverNow, setServerNow] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{
    visible: boolean;
    offer: ListingOffer | null;
    action: 'accept' | 'decline' | 'cancel';
  }>({ visible: false, offer: null, action: 'accept' });
  // Optional decline reason — the one signal the seller can leave in the
  // offer timeline. Reset each time a confirmation opens, so a stale reason
  // never rides into the next decline.
  const [declineReason, setDeclineReason] = useState<DeclineReason | null>(null);

  // Resolved context: listing covers/titles and counterparty names are not
  // embedded in the offer payload, so they are resolved against the local
  // caches first and only then fetched — bounded and deduplicated.
  const [listingMetaOverride, setListingMetaOverride] = useState<Map<string, ListingMeta>>(new Map());
  const [profileNames, setProfileNames] = useState<Map<string, string>>(new Map());

  const didAutoSelectSegment = useRef(Boolean(requestedSegment));
  const routeIntentRef = useRef<OffersRouteIntent>({
    listingId: scopeListingId,
    segment: requestedSegment,
  });

  useEffect(() => {
    const nextIntent = { listingId: scopeListingId, segment: requestedSegment };
    const transition = resolveOffersSegmentForRouteChange(
      segment,
      routeIntentRef.current,
      nextIntent,
    );
    if (!transition.changed) return;

    routeIntentRef.current = nextIntent;
    didAutoSelectSegment.current = Boolean(requestedSegment);
    setSegment(transition.selection);
  }, [requestedSegment, scopeListingId, segment]);

  // ── Data loading ───────────────────────────────────────────────────────
  // The window is one server-paged list: the first page under the active
  // status filter, appended by keyset cursor while the reader scrolls. The
  // segments (Received / Sent) are an authorship split of whatever the
  // window holds — a client-side view, not a server query — so paging and
  // the status filter compose with them without a second dimension on the
  // wire, and a seller's fan-out sends paginate and filter honestly.
  const fetchOffersPage = useCallback(
    async (filter: OffersStatusFilter, cursor?: string) => {
      if (!cursor) setLoadError('');
      try {
        const page = await fetchMyOffersFromApi({
          limit: OFFERS_PAGE_SIZE,
          ...(filter !== 'all' ? { status: filter } : {}),
          ...(cursor ? { cursor } : {}),
        });
        if (cursor) {
          // Append. The keyset is strict on (updated_at, id), but a row
          // whose updated_at moved between pages must never render twice —
          // the id merge makes that structurally impossible.
          setOffers((prev) => {
            if (!prev) return page.offers;
            const seen = new Set(prev.map((o) => o.id));
            const additions = page.offers.filter((o) => !seen.has(o.id));
            return additions.length > 0 ? [...prev, ...additions] : prev;
          });
        } else {
          setOffers(page.offers);
          // The instant the backend evaluated every row's liveness at. The
          // countdown is anchored to it, so no handset clock decides what a
          // row means. A page with no rows carries no stamp, and nothing
          // ticks.
          setServerNow(page.serverNow);
          // A fresh server answer supersedes an outstanding outcome check:
          // when a row this screen is still checking has moved on, that
          // checking state has resolved — clear it. A still-pending row
          // leaves the check outstanding (the replay may still converge it).
          setReconcilingOfferIds((prev) => {
            if (prev.size === 0) return prev;
            const next = new Set(prev);
            for (const id of prev) {
              const row = page.offers.find((o) => o.id === id);
              if (row && row.status !== 'pending') next.delete(id);
            }
            return next.size === prev.size ? prev : next;
          });
        }
        setNextCursor(page.hasMore ? page.nextCursor ?? null : null);
        setPageFailed(false);
      } catch (error) {
        if (cursor) {
          // The window already on screen stays true. The footer's retry
          // re-issues this same cursor — nothing is dropped, nothing claimed.
          setPageFailed(true);
        } else {
          // The ladder's output — the server's authored text, the generic
          // line for a transport failure, or honest client-authored copy.
          // The raw `error.message` is transport text (`Network request
          // failed for https://…`) and must never reach the UI.
          const message = parseApiError(error, t('offers:error.subtitle')).message;
          setLoadError(message);
          // With rows already on screen the empty-state error never renders —
          // surface a failed refresh honestly instead of leaving stale data.
          setOffers((prev) => {
            if (prev && prev.length > 0) {
              showError(t('offers:error.title'), message);
            }
            return prev;
          });
        }
      } finally {
        setIsLoading(false);
        setIsLoadingMore(false);
      }
    },
    [showError, t],
  );

  // The filter is read through a ref so `loadOffers` keeps a stable
  // identity: `useFocusEffect` re-runs (and refetches) whenever its callback
  // identity changes, and a filter change must not turn into a second
  // concurrent fetch of the window it just opened. Same ref discipline as
  // the clock offset and the offers list below.
  const statusFilterRef = useRef(statusFilter);
  statusFilterRef.current = statusFilter;
  const loadOffers = useCallback(
    () => fetchOffersPage(statusFilterRef.current),
    [fetchOffersPage],
  );

  // A filter change opens a new window: the rows on screen were fetched
  // under the previous filter, and its cursor cannot page this one.
  const handleStatusFilterChange = useCallback(
    (next: OffersStatusFilter) => {
      if (next === statusFilter) return;
      setStatusFilter(next);
      setOffers(null);
      setNextCursor(null);
      setPageFailed(false);
      setIsLoading(true);
      void fetchOffersPage(next);
    },
    [statusFilter, fetchOffersPage],
  );

  const requestMore = useCallback(
    (explicitRetry: boolean) => {
      if (!nextCursor || isLoadingMore) return;
      // Scrolling to the end must not keep re-firing a page that already
      // failed — the footer's retry is the deliberate path back, and taking
      // it means the failure is being retried.
      if (pageFailed && !explicitRetry) return;
      if (explicitRetry) setPageFailed(false);
      setIsLoadingMore(true);
      void fetchOffersPage(statusFilter, nextCursor);
    },
    [nextCursor, isLoadingMore, pageFailed, fetchOffersPage, statusFilter],
  );
  const loadMore = useCallback(() => requestMore(false), [requestMore]);
  const retryMore = useCallback(() => requestMore(true), [requestMore]);

  useFocusEffect(
    useCallback(() => {
      void loadOffers();
    }, [loadOffers]),
  );

  // Offer lifecycle events arrive participant-privately on the user topic —
  // refetch so accept/decline/counter/expiry land without a manual refresh.
  useUserOfferEvent(
    currentUserId,
    useCallback(() => {
      void loadOffers();
    }, [loadOffers]),
  );

  // ── Countdown clock ─────────────────────────────────────────────────────
  // Anchored to `serverNow`: the instant Postgres evaluated every row's
  // liveness at, carried by the list response. A handset clock is not allowed
  // to decide what a row means — a phone running fast would retire a live
  // offer, and one running slow would offer a move the server answers 410.
  // The same server-clock offset discipline the auction surfaces use.
  const clock = useServerClock(serverNow);
  const clockOffsetRef = useRef(0);
  clockOffsetRef.current = clock.offsetMs;
  const offersRef = useRef<ListingOffer[]>([]);
  offersRef.current = offers ?? [];
  const rereadRef = useRef(new Set<string>());

  // What still has an answer that will expire: a pending offer's deadline, or a
  // live checkout hold's deadline. This signature is the timer's whole
  // dependency — a new or changed row re-arms it, and a list where every row
  // has been answered gets no timer at all.
  const tickingKey = useMemo(
    () => (offers ?? [])
      .map((offer) => {
        const parts: string[] = [];
        if (offer.status === 'pending') parts.push(`offer:${offer.expiresAt}`);
        if (offer.reservationStatus === 'active') {
          parts.push(`hold:${offer.reservationExpiresAt ?? ''}`);
        }
        return parts.length > 0 ? `${offer.id}|${parts.join('+')}` : '';
      })
      .filter(Boolean)
      .join(','),
    [offers],
  );

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    const scheduleNextTick = () => {
      const delay = nextOfferTickMs(offersRef.current, Date.now() + clockOffsetRef.current);
      if (delay === null) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        const tickAt = Date.now() + clockOffsetRef.current;
        setNowMs(tickAt);
        // A row whose answer has run out — the offer deadline the server still
        // called pending, or the hold deadline the server said was in the future
        // — is an answer this screen is not entitled to keep: ask the server
        // once per row and render what it says.
        const stale = offersRef.current.filter(
          (offer) => offerAnswerIsStale(offer, tickAt) && !rereadRef.current.has(offer.id),
        );
        if (stale.length > 0) {
          for (const offer of stale) rereadRef.current.add(offer.id);
          void loadOffers();
          return;
        }
        scheduleNextTick();
      }, delay);
    };
    scheduleNextTick();
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [tickingKey, loadOffers]);

  // A long background leaves a stale offset. Re-reading is the re-sync: the
  // next response carries a fresh stamp.
  useEffect(() => {
    if (!clock.needsResync) return;
    void loadOffers();
  }, [clock.needsResync, loadOffers]);

  useEffect(() => {
    if (!isLoading) {
      reportReady('data-ready');
      reportReady('interaction-ready');
    }
  }, [isLoading, reportReady]);

  const scopedOffers = useMemo(() => {
    if (!offers) return [];
    if (!scopeListingId) return offers;
    return offers.filter((o) => o.listingId === scopeListingId);
  }, [offers, scopeListingId]);

  // Actionable-first ordering: pending offers awaiting MY response lead
  // (soonest expiry first); everything else follows by recency. Effective
  // status is used so a lazily-expired row renders as expired rather than
  // sorting into the "awaiting my response" group.
  const orderRows = useCallback(
    (rows: ListingOffer[]): ListingOffer[] => {
      const awaiting = rows.filter(
        (o) => effectiveOfferStatus(o, nowMs) === 'pending' && o.offeredByUserId !== currentUserId,
      );
      const rest = rows.filter(
        (o) => !(effectiveOfferStatus(o, nowMs) === 'pending' && o.offeredByUserId !== currentUserId),
      );
      awaiting.sort((a, b) => Date.parse(a.expiresAt) - Date.parse(b.expiresAt));
      rest.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      return [...awaiting, ...rest];
    },
    [currentUserId, nowMs],
  );

  // Authorship-keyed segmentation (offerChains.offerSegmentForViewer): a
  // fan-out row is the seller's own send (Sent) and the buyer's received
  // offer (Received) — party role would file both under the wrong tab.
  // An unknown viewer files nothing (no guessed direction).
  const receivedOffers = useMemo(
    () => orderRows(scopedOffers.filter((o) => offerSegmentForViewer(o, currentUserId) === 'received')),
    [scopedOffers, currentUserId, orderRows],
  );
  const sentOffers = useMemo(
    () => orderRows(scopedOffers.filter((o) => offerSegmentForViewer(o, currentUserId) === 'sent')),
    [scopedOffers, currentUserId, orderRows],
  );

  // On first successful load, land the user on the segment that actually
  // has content (received wins ties). Only auto-selects once — afterwards
  // the user's tab choice is respected.
  useEffect(() => {
    if (requestedSegment || didAutoSelectSegment.current || offers === null || scopeListingId) return;
    didAutoSelectSegment.current = true;
    if (receivedOffers.length === 0 && sentOffers.length > 0) {
      setSegment('sent');
    }
  }, [offers, requestedSegment, scopeListingId, receivedOffers.length, sentOffers.length]);

  // ── Listing meta resolution ──────────────────────────────────────────
  const listingMeta = useMemo(() => {
    const map = new Map<string, ListingMeta>();
    for (const listing of listings) {
      map.set(listing.id, { title: listing.title, image: listing.images?.[0] ?? null });
    }
    listingMetaOverride.forEach((meta, id) => {
      if (!map.has(id) || !map.get(id)?.title) map.set(id, meta);
    });
    return map;
  }, [listings, listingMetaOverride]);

  useEffect(() => {
    if (!offers) return;
    const missing = [...new Set(offers.map((o) => o.listingId))].filter(
      (id) => !listingMeta.has(id) && !listingMetaOverride.has(id),
    );
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.allSettled(
      missing.slice(0, MAX_LISTING_LOOKUPS).map((id) => fetchListingByIdFromApi(id)),
    ).then((results) => {
      if (cancelled) return;
      setListingMetaOverride((prev) => {
        const next = new Map(prev);
        results.forEach((res, i) => {
          const id = missing[i];
          if (res.status === 'fulfilled' && res.value?.listing) {
            const l = res.value.listing;
            next.set(id, { title: l.title ?? undefined, image: l.images?.[0] ?? l.imageUrl ?? null });
          } else {
            // Record the miss so we don't refetch on every render.
            next.set(id, {});
          }
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [offers, listingMeta, listingMetaOverride]);

  // ── Counterparty name resolution ─────────────────────────────────────
  const counterpartyNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const conversation of conversations) {
      for (const participant of conversation.participantProfiles ?? []) {
        const name = participant.displayName || participant.username;
        if (name) map.set(participant.id, name);
      }
    }
    profileNames.forEach((name, id) => {
      if (!map.has(id)) map.set(id, name);
    });
    return map;
  }, [conversations, profileNames]);

  useEffect(() => {
    if (!offers || !currentUserId) return;
    const ids = new Set<string>();
    for (const offer of offers) {
      const counterparty = offer.sellerId === currentUserId ? offer.buyerId : offer.sellerId;
      if (!counterpartyNames.has(counterparty) && !profileNames.has(counterparty)) {
        ids.add(counterparty);
      }
    }
    if (ids.size === 0) return;
    let cancelled = false;
    void Promise.allSettled(
      [...ids].slice(0, MAX_PROFILE_LOOKUPS).map((id) => fetchPublicProfile(id)),
    ).then((results) => {
      if (cancelled) return;
      setProfileNames((prev) => {
        const next = new Map(prev);
        const idList = [...ids].slice(0, MAX_PROFILE_LOOKUPS);
        results.forEach((res, i) => {
          const id = idList[i];
          if (res.status === 'fulfilled' && res.value) {
            next.set(id, res.value.displayName || res.value.username);
          } else {
            next.set(id, '');
          }
        });
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [offers, currentUserId, counterpartyNames, profileNames]);

  const counterpartyLabel = useCallback(
    (offer: ListingOffer): string => {
      const id = offer.sellerId === currentUserId ? offer.buyerId : offer.sellerId;
      const name = counterpartyNames.get(id);
      if (name) return name;
      // Honest role fallback when no profile has resolved yet — never a
      // fabricated name.
      return offer.sellerId === currentUserId ? t('offers:role.buyer') : t('offers:role.seller');
    },
    [currentUserId, counterpartyNames, t],
  );

  // The server returns every counter round as its own row. A row deep in a
  // negotiation carries the whole progression (oldest first, this row
  // included) so OfferRow can draw the chain rail — the round/actor
  // history the contract actually carries, scannable rather than a
  // truncated footnote.
  const chainFor = useCallback(
    (offer: ListingOffer) => negotiationRounds(offer, offers ?? []),
    [offers],
  );

  const visibleOffers = segment === 'received' ? receivedOffers : sentOffers;
  const scopedListingTitle = scopeListingId ? listingMeta.get(scopeListingId)?.title : undefined;

  // ── Actions ──────────────────────────────────────────────────────────
  const openCounterFlow = useCallback(
    (offer: ListingOffer) => {
      navigation.navigate('MakeOffer', {
        itemId: offer.listingId,
        price: offer.originalPriceGbp,
        title: listingMeta.get(offer.listingId)?.title ?? t('offers:row.listingFallback'),
        counterOffer: true,
        previousOffer: offer.offerPriceGbp,
        counterRound: offer.counterRound + 1,
        parentOfferId: offer.id,
        conversationId: offer.conversationId ?? undefined,
      });
    },
    [navigation, listingMeta, t],
  );

  const runConfirmedAction = useCallback(
    async (
      offer: ListingOffer,
      action: 'accept' | 'decline' | 'cancel',
      reason?: DeclineReason | null,
    ) => {
      if (actingOfferId) return;
      setActingOfferId(offer.id);
      const clearReconciling = () => clearOfferReconciling(offer.id);

      // The server confirmed the accept — fresh or idempotent replay. This
      // is the only path allowed to keep the accepted state.
      const confirmAccept = async (result: AcceptListingOfferResult) => {
        clearReconciling();
        showSuccess(t('offers:toast.acceptedTitle'), t('offers:toast.acceptedBody'));
        // First-accept-wins declines sibling pending offers — refetch so
        // every row's status stays truthful before navigating away.
        await loadOffers();
        const orderId = result.checkout?.orderId;
        if (orderId) {
          navigation.navigate('OrderDetail', { orderId });
        }
      };

      try {
        if (action === 'accept') {
          await confirmAccept(await acceptListingOfferOnApi(offer.id));
        } else if (action === 'decline') {
          // The optional reason rides the decline; a no-reason decline is the
          // original bodyless call, byte-identical to the prior contract.
          await declineListingOfferOnApi(offer.id, reason ?? undefined);
          setOffers((prev) =>
            prev?.map((o) =>
              o.id === offer.id
                ? { ...o, status: 'declined' as const, declinedAt: new Date().toISOString() }
                : o,
            ) ?? prev,
          );
          showInfo(t('offers:toast.declinedTitle'));
        } else {
          await cancelListingOfferOnApi(offer.id);
          setOffers((prev) =>
            prev?.map((o) =>
              o.id === offer.id
                ? { ...o, status: 'cancelled' as const, cancelledAt: new Date().toISOString() }
                : o,
            ) ?? prev,
          );
          showInfo(t('offers:toast.cancelledTitle'));
        }
        // The offer count/active-offer badge on the listing detail cache is
        // stale after any lifecycle mutation — mark it for refetch.
        void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(offer.listingId) });
      } catch (error) {
        // One ladder for every lifecycle mutation, shared with the chat
        // thread (services/offerMutationOutcome): a 4xx is the route
        // answering — a knowable refusal in the server's own wording;
        // everything else is an unknown outcome (§37.7).
        const outcome = classifyOfferMutationError(error);
        if (outcome.kind === 'refused') {
          // Surface the server's own wording — never a generic failure —
          // and restore server truth (a 409/410 means another actor moved
          // first). A refused request is never replayed.
          showError(t('offers:toast.actionFailedTitle'), outcome.message);
          await loadOffers();
          return;
        }
        // Unknown outcome: the request may have committed. No failure toast
        // and no fabricated state — the row enters the visible checking
        // state and resolves against the server's own record: an idempotent
        // accept replay (the backend reports the prior commit with the SAME
        // bound checkout payload, so convergence names the same order —
        // never a duplicate), or an offer-row re-fetch whose status is the
        // server's truth.
        markOfferReconciling(offer.id);
        if (action === 'accept') {
          try {
            await confirmAccept(await acceptListingOfferOnApi(offer.id));
            void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(offer.listingId) });
          } catch (retryError) {
            const retry = classifyOfferMutationError(retryError);
            if (retry.kind === 'refused') {
              // The replay reached the route — the outcome is known again.
              clearReconciling();
              showError(t('offers:toast.actionFailedTitle'), retry.message);
              await loadOffers();
            }
            // Still unknown — the row stays in the checking state; the next
            // load (focus, pull-to-refresh, offer event) converges it. No
            // toast: an unanswered request is not a failure the user caused.
          }
        } else {
          try {
            const page = await fetchMyOffersFromApi({ limit: 50 });
            const row = page.offers.find((o) => o.id === offer.id);
            if (row && row.status !== 'pending') {
              // Server truth wins over the guess — whatever the negotiation
              // actually reached.
              setOffers((prev) =>
                prev?.map((o) => (o.id === offer.id ? row : o)) ?? prev,
              );
              clearReconciling();
              void queryClient.invalidateQueries({ queryKey: queryKeys.listing.detail(offer.listingId) });
            }
            // A still-pending or absent row leaves the row checking for the
            // next load — never a failure toast, never a fabricated state.
          } catch {
            // The resolution read failed too — the row stays checking for
            // the next load. No failure toast on an unanswered request.
          }
        }
      } finally {
        setActingOfferId(null);
      }
    },
    [actingOfferId, loadOffers, navigation, queryClient, showSuccess, showError, showInfo, t, markOfferReconciling, clearOfferReconciling],
  );

  const handleAction = useCallback(
    (offer: ListingOffer, action: OfferRowAction) => {
      if (isOffline) {
        showError(t('offers:error.offlineTitle'), t('offers:error.offlineBody'));
        return;
      }
      haptic.light();
      if (action === 'counter') {
        openCounterFlow(offer);
        return;
      }
      setDeclineReason(null);
      setConfirm({ visible: true, offer, action });
    },
    [isOffline, showError, haptic, openCounterFlow, t],
  );

  const handleRowPress = useCallback(
    (offer: ListingOffer) => {
      // An accepted offer is a deal in flight — its truthful destination is
      // the bound order, not the negotiation thread.
      if (offer.orderId) {
        navigation.navigate('OrderDetail', { orderId: offer.orderId });
      } else if (offer.conversationId) {
        navigation.navigate('Chat', { conversationId: offer.conversationId });
      } else {
        navigation.navigate('ItemDetail', { itemId: offer.listingId });
      }
    },
    [navigation],
  );

  const handleRefresh = useCallback(async () => {
    // Pull haptic owned by AppRefreshControl — fires once per gesture.
    setRefreshing(true);
    await loadOffers();
    setRefreshing(false);
  }, [haptic, loadOffers]);

  const confirmCopy = useMemo(() => {
    if (!confirm.offer) return { title: '', message: '', confirmLabel: '' };
    const amount = formatFromFiat(confirm.offer.offerPriceGbp, 'GBP', { displayMode: 'fiat' });
    switch (confirm.action) {
      case 'accept':
        return {
          title: t('offers:confirm.acceptTitle', { amount }),
          message: t('offers:confirm.acceptBody'),
          confirmLabel: t('offers:action.accept'),
        };
      case 'decline': {
        const ownCounter = offerAuthorId(confirm.offer) === currentUserId;
        return {
          title: ownCounter
            ? t('offers:confirm.withdrawTitle', { amount })
            : t('offers:confirm.declineTitle', { amount }),
          message: ownCounter
            ? t('offers:confirm.withdrawBody')
            : t('offers:confirm.declineBody'),
          confirmLabel: ownCounter ? t('offers:action.withdraw') : t('offers:action.decline'),
        };
      }
      case 'cancel':
      default: {
        // 'cancel' on a pending offer the buyer did NOT author is the
        // buyer-side decline — POST /offers/:id/cancel is buyer-only and
        // closes the seller's counter. The copy must say so; reusing the
        // withdraw wording would claim this was the buyer's own offer.
        const ownOffer = offerAuthorId(confirm.offer) === currentUserId;
        return {
          title: ownOffer
            ? t('offers:confirm.cancelTitle', { amount })
            : t('offers:confirm.declineTitle', { amount }),
          message: ownOffer
            ? t('offers:confirm.cancelBody')
            : t('offers:confirm.declineSentBody'),
          confirmLabel: ownOffer ? t('offers:action.cancel') : t('offers:action.decline'),
        };
      }
    }
  }, [confirm.offer, confirm.action, formatFromFiat, currentUserId, t]);

  const renderRow = useCallback(
    ({ item }: { item: ListingOffer }) => (
      <OfferRow
        offer={item}
        direction={segment === 'received' ? 'received' : 'sent'}
        currentUserId={currentUserId}
        listingTitle={listingMeta.get(item.listingId)?.title}
        listingImageUri={listingMeta.get(item.listingId)?.image ?? null}
        counterpartyLabel={counterpartyLabel(item)}
        chain={chainFor(item)}
        nowMs={nowMs}
        isActing={actingOfferId !== null}
        isReconciling={reconcilingOfferIds.has(item.id)}
        onPress={handleRowPress}
        onAction={handleAction}
      />
    ),
    [segment, currentUserId, listingMeta, counterpartyLabel, chainFor, nowMs, actingOfferId, reconcilingOfferIds, handleRowPress, handleAction],
  );

  const emptyState = (() => {
    if (loadError) {
      return (
        <EmptyState
          icon="cloud-offline-outline"
          title={t('offers:error.title')}
          subtitle={isOffline ? t('offers:error.offlineBody') : t('offers:error.subtitle')}
          ctaLabel={t('offers:error.retry')}
          onCtaPress={() => {
            setIsLoading(true);
            void loadOffers();
          }}
        />
      );
    }
    // A filtered-empty view is its own state: under an active status filter
    // the segment's plain "no offers" copy would claim an absence the window
    // does not have — the rows exist, they are just not in this filter.
    if (statusFilter === 'pending') {
      return (
        <EmptyState
          icon="pricetag-outline"
          title={t(
            segment === 'received'
              ? 'offers:empty.pendingReceivedTitle'
              : 'offers:empty.pendingSentTitle',
          )}
          subtitle={t('offers:empty.pendingBody')}
        />
      );
    }
    if (statusFilter === 'closed') {
      return (
        <EmptyState
          icon="paper-plane-outline"
          title={t(
            segment === 'received'
              ? 'offers:empty.closedReceivedTitle'
              : 'offers:empty.closedSentTitle',
          )}
          subtitle={t('offers:empty.closedBody')}
        />
      );
    }
    if (segment === 'received') {
      return (
        <EmptyState
          icon="pricetag-outline"
          title={t('offers:empty.receivedTitle')}
          subtitle={t('offers:empty.receivedBody')}
        />
      );
    }
    return (
      <EmptyState
        icon="paper-plane-outline"
        title={t('offers:empty.sentTitle')}
        subtitle={t('offers:empty.sentBody')}
      />
    );
  })();

  return (
    <SafeAreaView testID="offers-screen" edges={['top']} style={styles.root}>
      <ScreenHeader
        title={t('offers:header.title')}
        subtitle={scopeListingId ? scopedListingTitle ?? t('offers:header.scopedSub') : undefined}
        onBack={() => navigation.goBack()}
      />

      {/* Segment rail — flat text tabs, selection hairline. When scoped to a
          listing the rail still shows both counts-free tabs; scoping only
          filters the rows. */}
      <View style={styles.segmentRail}>
        {(['received', 'sent'] as const).map((key) => {
          const isActive = segment === key;
          return (
            <AnimatedPressable
              key={key}
              style={styles.segmentTab}
              onPress={() => {
                haptic.light();
                setSegment(key);
              }}
              activeOpacity={0.7}
              scaleValue={0.98}
              hapticFeedback="none"
              accessibilityRole="tab"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={key === 'received' ? t('offers:segment.receivedA11y') : t('offers:segment.sentA11y')}
            >
              <Text
                style={[styles.segmentLabel, isActive ? styles.segmentLabelActive : styles.segmentLabelIdle]}
              >
                {key === 'received' ? t('offers:segment.received') : t('offers:segment.sent')}
              </Text>
              <View style={[styles.segmentIndicator, isActive && styles.segmentIndicatorActive]} />
            </AnimatedPressable>
          );
        })}
      </View>

      {/* Status filter — the window's server-side predicate, flat text chips
          under the segment rail. The segments split authorship (a client-side
          view of the window); the filter selects which rows the window holds.
          Selected reads as weight + colour, never colour alone; the 44pt hit
          area comes from AnimatedPressable's default hitSlop, not from a
          visible chip. */}
      <View style={styles.filterRail}>
        {STATUS_FILTERS.map((key) => {
          const isActive = statusFilter === key;
          return (
            <AnimatedPressable
              key={key}
              style={styles.filterChip}
              onPress={() => handleStatusFilterChange(key)}
              activeOpacity={0.7}
              scaleValue={0.98}
              hapticFeedback="none"
              accessibilityRole="button"
              accessibilityState={{ selected: isActive }}
              accessibilityLabel={t(`offers:filter.${key}A11y`)}
            >
              <Text
                style={[
                  styles.filterLabel,
                  isActive ? styles.filterLabelActive : styles.filterLabelIdle,
                ]}
              >
                {t(`offers:filter.${key}`)}
              </Text>
            </AnimatedPressable>
          );
        })}
      </View>

      {isOffline ? <OfflineBanner message={t('offers:error.offlineBanner')} /> : null}

      {isLoading && offers === null ? (
        <View style={styles.skeletonList} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {Array.from({ length: 5 }).map((_, i) => (
            <View key={i} style={styles.skeletonRow}>
              <SkeletonLoader width={44} height={44} borderRadius={RadiusRoleValue.mediaThumbnail} />
              <View style={styles.skeletonBody}>
                <SkeletonLoader width="65%" height={15} borderRadius={RadiusRoleValue.compactControl} />
                <SkeletonLoader width="45%" height={12} borderRadius={RadiusRoleValue.compactControl} />
              </View>
              <SkeletonLoader width={56} height={15} borderRadius={RadiusRoleValue.compactControl} />
            </View>
          ))}
        </View>
      ) : (
        <FlashList
          data={visibleOffers}
          keyExtractor={(offer) => offer.id}
          renderItem={renderRow}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={() => void handleRefresh()}
              tintColor={colors.textMuted}
            />
          }
          onEndReached={loadMore}
          onEndReachedThreshold={ListPrefetch.feed}
          ListFooterComponent={
            <ListPaginationFooter
              state={isLoadingMore ? 'loading' : pageFailed ? 'error' : 'end'}
              labels={{
                loading: t('offers:paging.loadingMore'),
                failed: t('offers:paging.loadMoreFailed'),
                retry: t('offers:paging.retry'),
              }}
              onRetry={retryMore}
            />
          }
          ListEmptyComponent={emptyState}
        />
      )}

      <ConfirmationSheet
        visible={confirm.visible}
        onDismiss={() => {
          setDeclineReason(null);
          setConfirm((s) => ({ ...s, visible: false }));
        }}
        title={confirmCopy.title}
        message={confirmCopy.message}
        confirmLabel={confirmCopy.confirmLabel || t('offers:confirm.fallback')}
        variant={confirm.action === 'decline' || confirm.action === 'cancel' ? 'danger' : 'default'}
        // The decline reason is optional — the seller can decline without
        // choosing one. Only the decline confirmation offers reasons; the
        // accept/cancel sheets render exactly as before.
        reasons={
          confirm.action === 'decline'
            ? [
                { value: 'too_low', label: t('offers:declineReason.tooLow') },
                { value: 'not_now', label: t('offers:declineReason.notNow') },
                { value: 'sold_elsewhere', label: t('offers:declineReason.soldElsewhere') },
                { value: 'other', label: t('offers:declineReason.other') },
              ]
            : undefined
        }
        selectedReason={declineReason}
        onSelectReason={(value) => setDeclineReason(value as DeclineReason)}
        reasonsLabel={t('offers:declineReason.groupLabel')}
        onConfirm={() => {
          const offer = confirm.offer;
          const action = confirm.action;
          const reason = declineReason;
          setConfirm((s) => ({ ...s, visible: false }));
          if (offer) void runConfirmedAction(offer, action, reason);
        }}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: colors.background,
    },
    segmentRail: {
      flexDirection: 'row',
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    segmentTab: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: Control.row,
      gap: Space.xxs,
    },
    segmentLabel: {
      fontSize: TypographyV2.bodyStrong.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    },
    segmentLabelActive: {
      color: colors.textPrimary,
    },
    segmentLabelIdle: {
      color: colors.textSecondary,
    },
    segmentIndicator: {
      height: 2,
      alignSelf: 'stretch',
      marginHorizontal: Space.xl,
      backgroundColor: 'transparent',
    },
    segmentIndicatorActive: {
      backgroundColor: colors.brand,
    },
    // The status filter sits under the segment rail as flat text chips — no
    // pills, no second indicator: the segments own the selection indicator,
    // the filter owns weight + colour. The visible chip is small; the 44pt
    // hit area is AnimatedPressable's default hitSlop.
    filterRail: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: Space.md,
      paddingVertical: Space.xs,
      gap: Space.lg,
    },
    filterChip: {
      justifyContent: 'center',
      paddingVertical: Space.xs,
    },
    filterLabel: {
      fontSize: TypographyV2.meta.size,
      lineHeight: TypographyV2.meta.lineHeight,
      fontFamily: TypographyV2.meta.fontFamily,
      letterSpacing: TypographyV2.meta.letterSpacing,
    },
    // Selected reads as the bodyStrong role (size + semibold family) in the
    // primary text colour — weight and colour together, never colour alone.
    filterLabelActive: {
      fontSize: TypographyV2.bodyStrong.size,
      lineHeight: TypographyV2.bodyStrong.lineHeight,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      letterSpacing: TypographyV2.bodyStrong.letterSpacing,
      color: colors.textPrimary,
    },
    filterLabelIdle: {
      color: colors.textSecondary,
    },
    listContent: {
      flexGrow: 1,
      // Root-pushed: no bar floats here, but the list must clear the home-
    // indicator band (root-screen clearance, ChromeGeometry.screenBottomInset).
    paddingBottom: ChromeGeometry.screenBottomInset,
    },
    skeletonList: {
      paddingTop: Space.xs,
    },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      paddingHorizontal: Space.md,
      paddingVertical: Space.smMd,
      minHeight: Control.row + Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    skeletonBody: {
      flex: 1,
      gap: Space.xs,
    },
  });
