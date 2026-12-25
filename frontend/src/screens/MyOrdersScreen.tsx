import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput } from 'react-native';
import { ListPaginationFooter, type ListPaginationFooterState } from '../components/ListPaginationFooter';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect, useRoute, type RouteProp } from '@react-navigation/native';
import { AppIcon } from '../components/common/AppIcon';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Control, HitSlop } from '../theme/designTokens';
import { MAX_FONT_SCALE, TypographyV2 } from '../theme/typography.v2';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { haptics } from '../utils/haptics';
import { useStore } from '../store/useStore';
import {
  CommerceUserOrder,
  listUserOrders,
  type ListUserOrdersParams } from '../services/commerceApi';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { ElevatedSurface } from '../components/ui/ElevatedSurface';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { OrdersTabRail, OrdersTab } from '../components/orders/OrdersTabRail';
import { OrderLedgerRow, THUMB_SIZE, OrderViewModel } from '../components/orders/OrderLedgerRow';
import { OrderRowSkeleton } from '../components/skeletons/OrderRowSkeleton';
import {
  OrdersFilterSheet,
  FilterClassification,
  OrdersFilterState } from '../components/orders/OrdersFilterSheet';
import {
  needsAction,
  isInTransitStatus,
  resolveCapabilities,
  type OrderRole } from '../components/orders/orderCapabilities';
import {
  buildOrderLedgerEntries,
  groupOrdersIntoMonthBands,
  orderYearsPresent,
  type OrderLedgerEntry,
} from '../components/orders/orderTimeBands';
import type { RootStackParamList } from '../navigation/types';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';
import { IconSize } from '../theme/iconTokens';

const PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 400;

/**
 * Bottom content inset for the purchase-history list — 80pt.
 *
 * Decoded from com.ebay.mobile 6.277.0.3: the
 * `myebay_purchase_history_recycler_content` RecyclerView declares
 * `paddingBottom = @dimen/ui_base_padding_10x` (80dp) with
 * `clipToPadding = false`, so the final order card clears the bottom tab bar
 * instead of ending beneath it. `Space` has no 80pt rung (it stops at 48), so
 * the value is named here rather than assembled from two stops; the list's
 * `contentContainerStyle` reads this constant and never a literal.
 */
export const PURCHASE_HISTORY_LIST_BOTTOM_INSET = 80;

export default function MyOrdersScreen() {
  const navigation = useNavigation<any>();
  // Deep-link scope (e.g. Seller Hub "Ship orders" → selling + needs_action).
  // Absent params keep the historical default: the 'all' tab.
  const route = useRoute<RouteProp<RootStackParamList, 'MyOrders'>>();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t: orderT } = useAppTranslation('orders');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const currentUser = useStore((state) => state.currentUser);
  const viewerId = currentUser?.id;
  const { isOffline } = useConnectivity();

  const [activeTab, setActiveTab] = useState<OrdersTab>(route.params?.tab ?? 'all');
  const [orders, setOrders] = useState<CommerceUserOrder[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // Pagination state also lives in refs: fetchOrders must not take
  // nextCursor/isLoadingMore as useCallback deps — the reset effect keys
  // on fetchOrders, so a page-2 request would wipe the list back to
  // page 1 mid-flight (audit P0: load-more collapsed the list).
  const nextCursorRef = useRef<string | null>(null);
  const isLoadingMoreRef = useRef(false);
  const setNextCursorSynced = useCallback((cursor: string | null) => {
    nextCursorRef.current = cursor;
    setNextCursor(cursor);
  }, []);
  const setIsLoadingMoreSynced = useCallback((loading: boolean) => {
    isLoadingMoreRef.current = loading;
    setIsLoadingMore(loading);
  }, []);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [paginationError, setPaginationError] = useState<string | null>(null);
  // The cursor whose page just failed. Passive scrolling must not keep
  // re-issuing it: on a weak connection that is a request loop running behind
  // a ledger the user is reading. The footer's retry is the deliberate path.
  const failedCursorRef = useRef<string | null>(null);
  // Server-truthful needs-action count — the page-scoped filter count
  // under-reports once the user has more orders than PAGE_SIZE.
  const [serverNeedsActionCount, setServerNeedsActionCount] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [filter, setFilter] = useState<OrdersFilterState>({
    classification: route.params?.classification ?? 'all',
    year: null });
  const [filterSheetVisible, setFilterSheetVisible] = useState(false);
  // The years the ledger has actually shown, accumulated across every page it has
  // read. Deriving them from the currently visible page lets a filter narrow
  // itself out of existence — apply 2025 and the 2024 chip disappears, so the
  // only way back is "all". A year is offered only when a row from it has been
  // read, so the control can never resolve to a filtered-empty state on a year
  // this ledger has never seen.
  const [availableYears, setAvailableYears] = useState<number[]>([]);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isFetchingRef = useRef(false);
  // The header's Find control focuses the search field the screen already has;
  // it does not open a second search surface.
  const searchInputRef = useRef<TextInput>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedQuery(searchQuery);
    }, SEARCH_DEBOUNCE_MS);
  }, [searchQuery]);

  const buildParams = useCallback(
    (cursor?: string): ListUserOrdersParams => {
      const params: ListUserOrdersParams = {
        limit: PAGE_SIZE };

      // Tab → role mapping:
      //  'all'       → role=all (both buyer + seller orders)
      //  'buying'    → role=buyer
      //  'selling'   → role=seller
      //  'reviews'   → role=all, classification=to_review — the batch
      //                 review intake (eBay MultiFeedbackActivity grammar):
      //                 delivered/completed orders with no human review,
      //                 auto-feedback-aware, role-scoped server-side.
      //  'completed' → role=all, classification=completed — a completed
      //                 sale is as much the seller's history as a completed
      //                 purchase is the buyer's; scoping to buyer hid every
      //                 delivered sale from the ledger.
      if (activeTab === 'buying') {
        params.role = 'buyer';
      } else if (activeTab === 'selling') {
        params.role = 'seller';
      } else if (activeTab === 'reviews') {
        params.role = 'all';
        params.classification = 'to_review';
      } else if (activeTab === 'completed') {
        params.role = 'all';
        params.classification = 'completed';
      } else {
        params.role = 'all';
      }

      if (
        filter.classification !== 'all'
        && activeTab !== 'completed'
        && activeTab !== 'reviews'
      ) {
        params.classification = filter.classification;
      }
      if (filter.year) {
        params.year = filter.year;
      }
      if (debouncedQuery.trim()) {
        params.query = debouncedQuery.trim();
      }
      if (cursor) {
        params.cursor = cursor;
      }

      return params;
    },
    [activeTab, filter, debouncedQuery]
  );

  const fetchOrders = useCallback(
    async (cursor?: string) => {
      if (!viewerId) {
        setIsInitialLoading(false);
        return;
      }

      if (cursor) {
        if (isLoadingMoreRef.current || !nextCursorRef.current) return;
        isLoadingMoreRef.current = true;
        setIsLoadingMore(true);
        setPaginationError(null);
      } else {
        if (isFetchingRef.current) return;
        isFetchingRef.current = true;
      }

      try {
        const result = await listUserOrders(viewerId, buildParams(cursor));
        if (cursor) {
          // Dedup by id — a focus-refetch that replaced the list between
          // pages, or a status mutation that re-orders rows, must not render
          // the same order twice.
          setOrders((prev) => {
            const seen = new Set(prev.map((o) => o.id));
            const fresh = result.items.filter((o) => !seen.has(o.id));
            return [...prev, ...fresh];
          });
        } else {
          setOrders(result.items);
          setServerNeedsActionCount(result.needsActionCount);
        }
        nextCursorRef.current = result.nextCursor;
        setNextCursor(result.nextCursor);
        setLoadError(null);
        const pageYears = orderYearsPresent(result.items);
        if (pageYears.length > 0) {
          setAvailableYears((prev) => {
            const union = new Set(prev);
            for (const year of pageYears) union.add(year);
            return [...union].sort((a, b) => b - a);
          });
        }
        // A window that landed answered: no page is in the failed state.
        failedCursorRef.current = null;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : namespaceT('orders')('list.loadErrorTitle');
        if (cursor) {
          failedCursorRef.current = cursor;
          setPaginationError(message);
        } else {
          setLoadError(message);
          setOrders([]);
          setServerNeedsActionCount(null);
        }
      } finally {
        if (cursor) {
          isLoadingMoreRef.current = false;
          setIsLoadingMore(false);
        } else {
          setIsInitialLoading(false);
          isFetchingRef.current = false;
        }
      }
    },
    [viewerId, buildParams]
  );

  useEffect(() => {
    setIsInitialLoading(true);
    setOrders([]);
    nextCursorRef.current = null;
    failedCursorRef.current = null;
    isLoadingMoreRef.current = false;
    setNextCursor(null);
    setIsLoadingMore(false);
    setLoadError(null);
    setPaginationError(null);
    void fetchOrders();
  }, [fetchOrders]);

  // Refetch the first page when the screen regains focus so orders created
  // or advanced on other surfaces (checkout, order detail, fulfilment,
  // offers accepted in chat) are reflected on return. The initial focus is
  // skipped — the mount effect above already loaded the list — and the
  // refetch is silent: no skeleton, no refresh spinner.
  const fetchOrdersRef = useRef(fetchOrders);
  fetchOrdersRef.current = fetchOrders;
  const didInitialFocusRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (!didInitialFocusRef.current) {
        didInitialFocusRef.current = true;
        return;
      }
      void fetchOrdersRef.current();
    }, [])
  );

  const handleRefresh = useCallback(async () => {
    if (!viewerId) return;
    setIsRefreshing(true);
    nextCursorRef.current = null;
    failedCursorRef.current = null;
    setNextCursor(null);
    setPaginationError(null);
    try {
      const result = await listUserOrders(viewerId, buildParams());
      setOrders(result.items);
      setServerNeedsActionCount(result.needsActionCount);
      nextCursorRef.current = result.nextCursor;
      setNextCursor(result.nextCursor);
      setLoadError(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : namespaceT('orders')('list.refreshErrorTitle');
      setLoadError(message);
    } finally {
      setIsRefreshing(false);
    }
  }, [viewerId, buildParams]);

  // Two paths on purpose. Scrolling asks for the next window and is refused
  // when the window at that cursor already failed; the footer's retry is the
  // deliberate ask and re-issues the held cursor.
  const requestPage = useCallback((explicitRetry: boolean) => {
    const cursor = nextCursorRef.current;
    if (!cursor || isLoadingMoreRef.current) return;
    if (!explicitRetry && failedCursorRef.current === cursor) return;
    void fetchOrders(cursor);
  }, [fetchOrders]);

  const handleLoadMore = useCallback(() => requestPage(false), [requestPage]);
  const retryMore = useCallback(() => requestPage(true), [requestPage]);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
    setDebouncedQuery('');
  }, []);

  // Find is the app-bar entry point into the search field this screen already
  // renders. It focuses that field rather than navigating to another surface.
  const handleFindOrders = useCallback(() => {
    searchInputRef.current?.focus();
  }, []);

  const orderViewModels: OrderViewModel[] = useMemo(() => {
    return orders.map((order) => {
      const role: OrderRole = order.buyerId === viewerId ? 'buyer' : 'seller';
      const counterpartyUsername =
        role === 'buyer' ? order.sellerUsername : order.buyerUsername;

      // Canonical capability projection (P0-3): the list consumes the same
      // resolver as Order Detail rather than reinterpreting status strings.
      // hasReview and hasOpenResolution now both arrive on the list payload.
      const capabilities = resolveCapabilities({
        status: order.status,
        role,
        hasOpenResolution: order.hasOpenResolution === true,
        hasReview: order.hasReview === true,
        hasTracking: order.trackingNumber != null,
        fulfilmentSnapshot: order.fulfilmentSnapshot ?? null });

      const isInTransit = isInTransitStatus(order.status);

      // Only surface a next-action hint when the viewer actually has a primary
      // action. Never promise tracking the carrier hasn't provided.
      let nextActionLabel: string | null = capabilities.primaryAction
        ? capabilities.nextActionHint
        : null;
      if (isInTransit && !capabilities.canTrack) nextActionLabel = null;

      return {
        id: order.id,
        listingId: order.listingId,
        title: order.listingTitle || namespaceT('orders')('list.orderedItem'),
        image: order.listingImageUrl || '',
        totalGbp: order.totalGbp,
        quantity: order.quantity,
        status: order.status,
        createdAt: order.createdAt,
        trackingNumber: order.trackingNumber,
        shippingProvider: order.shippingProvider,
        role,
        counterpartyUsername,
        shipByDate: order.shipByDate ?? null,
        // List-payload reservation contract — the "Pay by" line on unpaid
        // orders resolves entirely from these three fields (no detail fetch).
        // reservationExpired is the backend's own answer about the deadline;
        // the row must not re-derive it from the device clock.
        checkoutExpiresAt: order.checkoutExpiresAt ?? null,
        reservationStatus: order.reservationStatus ?? null,
        reservationExpired: order.reservationExpired ?? null,
        serviceName: order.fulfilmentSnapshot?.serviceName ?? order.fulfilmentSnapshot?.carrierId ?? null,
        deliveredAt: order.deliveredAt,
        etaWindow: capabilities.etaWindow,
        hasOpenResolution: order.hasOpenResolution === true,
        returnCaseAwaiting: order.returnCase?.awaiting ?? null,
        returnCaseStatus: order.returnCase?.status ?? null,
        returnCaseRespondBy: order.returnCase?.respondBy ?? null,
        returnCaseEvidenceRequested: order.returnCase?.evidenceRequested === true,
        nextActionLabel };
    });
  }, [orders, viewerId]);

  // Prefer the server count (all orders, not just the loaded page); fall
  // back to the page-scoped count for older backends that omit the field.
  const needsActionCount = useMemo(
    () => serverNeedsActionCount
      ?? orderViewModels.filter((o) => needsAction(
        o.status,
        o.role,
        o.returnCaseAwaiting ?? null,
        o.returnCaseEvidenceRequested === true,
      )).length,
    [serverNeedsActionCount, orderViewModels]
  );

  // The year control and the headings read the same authority. A chip for a year
  // this ledger has never read, and a band whose year the chip refuses to offer,
  // are the same disagreement seen from two ends — so both come from the years
  // every page the app has read actually contained.

  // The "this month" wording is catalogue copy, so the screen resolves it and
  // hands it in; the language is a dependency so the headings follow a switch.
  // Grouping decides where a heading belongs. The list then renders the flat
  // sequence, because a month must not become one cell of a list.
  const ledgerEntries = useMemo(
    () => buildOrderLedgerEntries(
      groupOrdersIntoMonthBands(orderViewModels, orderT('list.groupThisMonth')),
    ),
    [orderViewModels, orderT],
  );

  const hasActiveFilter =
    filter.classification !== 'all' || filter.year !== null || debouncedQuery.trim() !== '';

  const handleOrderPress = useCallback(
    (orderId: string) => {
      // Reviews-tab grammar (eBay MultiFeedbackActivity, OBSERVED via REA):
      // the intake list goes STRAIGHT to the composer — the row's purpose on
      // this tab is the review, not the order. Every other tab keeps the
      // standard order-detail path, whose actions reach everything else.
      if (activeTab === 'reviews') {
        navigation.navigate('WriteReview', { orderId });
        return;
      }
      navigation.navigate('OrderDetail', { orderId });
    },
    [navigation, activeTab]
  );

  // One virtualized list owns the whole ledger. A band heading is a cell like any
  // other, so the rows under it recycle individually instead of every row on the
  // page mounting at once. A band used to carry its own `FlashList
  // scrollEnabled={false}`: a list that is not the scroller has no viewport
  // bounding its cells, so it virtualizes nothing, and the outer list could only
  // recycle at month granularity — one un-recyclable cell for every order in that
  // month. The headings were never sticky (FlashList v2 has no
  // `stickyHeaderIndices`), so the nested lists bought no behaviour either.
  // (LIST_RENDERING_POLICY.md §3.1; same shape as buildMediaGridEntries in
  // utils/conversationMedia.ts, and the standard pkg09CommerceSurfaces enforces
  // for the closet grid.)
  const renderLedgerItem = useCallback(
    ({ item, index }: { item: OrderLedgerEntry; index: number }) => {
      if (item.kind === 'band') {
        // A band heading is a landmark in a long list: it is what tells a screen
        // reader where one month's orders end and the next one begins.
        return (
          <View style={styles.groupHeader} accessibilityRole="header">
            <Text style={styles.groupHeaderText} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{item.title}</Text>
          </View>
        );
      }

      // The hairline divides two orders. It is not drawn before a heading, which
      // brings its own space, nor after the last row the page has.
      const dividesRows = ledgerEntries[index + 1]?.kind === 'order';
      return (
        <>
          <OrderLedgerRow
            order={item.order}
            formattedTotal={formatFromFiat(item.order.totalGbp, 'GBP', { displayMode: 'fiat' })}
            onPress={() => handleOrderPress(item.order.id)}
          />
          {dividesRows ? <View style={styles.separator} /> : null}
        </>
      );
    },
    [formatFromFiat, handleOrderPress, ledgerEntries]
  );

  const keyExtractor = useCallback((entry: OrderLedgerEntry) => entry.key, []);

  const renderEmpty = useCallback(() => {
    if (!viewerId) {
      return (
        <EmptyState
          icon="bag-outline"
          title={orderT('list.signInTitle')}
          ctaLabel={orderT('list.signInCta')}
          onCtaPress={() => navigation.navigate('Login')}
        />
      );
    }

    if (debouncedQuery.trim()) {
      return (
        <EmptyState
          icon="search-outline"
          title={orderT('list.searchNoResultsTitle', { query: debouncedQuery.trim() })}
          ctaLabel={orderT('list.clearSearch')}
          onCtaPress={handleClearSearch}
        />
      );
    }

    if (hasActiveFilter) {
      return (
        <EmptyState
          icon="document-text-outline"
          title={orderT('list.filterNoResultsTitle')}
          ctaLabel={orderT('list.clearFilters')}
          onCtaPress={() => {
            setFilter({ classification: 'all', year: null });
            setSearchQuery('');
            setDebouncedQuery('');
          }}
        />
      );
    }

    if (activeTab === 'buying') {
      return (
        <EmptyState
          icon="bag-outline"
          title={orderT('list.emptyBuyingTitle')}
          ctaLabel={orderT('list.emptyBuyingCta')}
          onCtaPress={() => navigation.navigate('MainTabs')}
        />
      );
    }

    if (activeTab === 'completed') {
      return (
        <EmptyState
          icon="checkmark-done-outline"
          title={orderT('list.emptyCompletedTitle')}
          ctaLabel={orderT('list.emptyBuyingCta')}
          onCtaPress={() => navigation.navigate('MainTabs')}
        />
      );
    }

    if (activeTab === 'reviews') {
      return (
        <EmptyState
          icon="star-outline"
          title={orderT('list.emptyReviewsTitle')}
          ctaLabel={orderT('list.emptyBuyingCta')}
          onCtaPress={() => navigation.navigate('MainTabs')}
        />
      );
    }

    if (activeTab === 'all') {
      return (
        <EmptyState
          icon="bag-outline"
          title={orderT('list.emptyAllTitle')}
          ctaLabel={orderT('list.emptyAllCta')}
          onCtaPress={() => navigation.navigate('MainTabs')}
        />
      );
    }

    return (
      <EmptyState
        icon="bag-handle-outline"
        title={orderT('list.emptySellingTitle')}
        ctaLabel={orderT('list.emptySellingCta')}
        onCtaPress={() => navigation.navigate('Sell')}
      />
    );
  }, [viewerId, debouncedQuery, hasActiveFilter, activeTab, navigation, handleClearSearch, orderT]);

  const renderLoading = useCallback(() => (
    <OrderRowSkeleton count={6} />
  ), []);

  const renderError = useCallback(() => (
    <View style={styles.errorContainer}>
      <AppIcon concept="offline" size="xxl" color="textMuted" decorative />
      <Text style={styles.errorTitle} maxFontSizeMultiplier={MAX_FONT_SCALE.heading}>{isOffline ? orderT('list.offlineTitle') : orderT('list.loadErrorTitle')}</Text>
      <Text style={styles.errorSubtitle}>{isOffline ? orderT('list.offlineSubtitle') : orderT('list.loadErrorSubtitle')}</Text>
      <Pressable
        style={styles.retryBtn}
        onPress={() => {
          setLoadError(null);
          setIsInitialLoading(true);
          void fetchOrders();
        }}
        accessibilityRole="button"
        accessibilityLabel={orderT('list.retryLoadingA11y')}
      >
        <Text style={styles.retryBtnText}>{orderT('list.retry')}</Text>
      </Pressable>
    </View>
  ), [fetchOrders, isOffline, colors.textMuted, orderT]);

  // The end row is a claim about the ledger and this server states it: a null
  // cursor after loaded rows means the keyset is exhausted.
  const listFooterState = (
    isLoadingMore ? 'loading'
      : paginationError ? 'error'
        : !nextCursor && orders.length > 0 ? 'end'
          : null
  ) as ListPaginationFooterState | null;

  const renderListFooter = useCallback(() => (
    <View>
      {listFooterState === null ? null : (
        <ListPaginationFooter
          state={listFooterState}
          labels={{
            loading: orderT('list.loadingMore'),
            failed: orderT('list.loadMoreFailed'),
            retry: orderT('list.retry'),
            end: orderT('list.allLoaded'),
          }}
          onRetry={retryMore}
        />
      )}

      {/* Support entry — present but never dominant. Per-order support lives
          on Order Detail; this is the general route for anything else. */}
      {orders.length > 0 ? (
        <Pressable
          style={styles.supportRow}
          onPress={() => { haptics.tap(); navigation.navigate('HelpSupport'); }}
          hitSlop={{ top: 8, bottom: 8 }}
          accessibilityRole="button"
          accessibilityLabel={orderT('list.getHelp')}
        >
          <AppIcon name="help-buoy-outline" size={IconSize.sm} color="textMuted" decorative />
          <Text style={styles.supportRowText}>{orderT('list.getHelp')}</Text>
          <AppIcon concept="chevron-right" size={IconSize.xs} color="textMuted" decorative />
        </Pressable>
      ) : null}
    </View>
  ), [listFooterState, retryMore, orders.length, navigation, orderT]);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (filter.classification !== 'all') {
      const labels: Record<Exclude<FilterClassification, 'all'>, string> = {
        needs_action: orderT('list.filterClassification.needs_action'),
        active: orderT('list.filterClassification.active'),
        completed: orderT('list.filterClassification.completed'),
        cancelled: orderT('list.filterClassification.cancelled') };
      parts.push(labels[filter.classification]);
    }
    if (filter.year) parts.push(String(filter.year));
    return parts.join(' · ');
  }, [filter, orderT]);

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={orderT('list.title')}
        variant="large"
        onBack={() => navigation.goBack()}
        style={{
          paddingTop: insets.top,
          paddingBottom: 0 }}
      />

      {/* App-bar action row, decoded from com.ebay.mobile's purchase-history
          header: one row on the list container's outside background, a flat
          text action at the start and the screen's remaining actions at the
          end. Only controls this screen can actually perform are here — Find
          focuses the existing search field; Returns opens the buyer's return
          cases; Filter opens the existing filter sheet. */}
      <View style={styles.headerActionRow} testID="orders-header-actions">
        <Pressable
          style={styles.headerTextAction}
          onPress={handleFindOrders}
          accessibilityRole="button"
          accessibilityLabel={orderT('list.findA11y')}
          accessibilityHint={orderT('list.findA11yHint')}
          testID="orders-header-action-find"
        >
          <Text style={styles.headerActionText}>{orderT('list.find')}</Text>
        </Pressable>

        <View style={styles.headerActionEnd}>
          {/* Returns is where a buyer sees what they asked to send back. It is
              a control, not a hint: it opens the list the orders screen
              cannot show, because a return is a case, not another order. */}
          <Pressable
            style={styles.headerTextAction}
            onPress={() => navigation.navigate('MyReturns')}
            accessibilityRole="button"
            accessibilityLabel={orderT('list.returnsA11y')}
            testID="orders-header-action-returns"
          >
            <Text style={styles.headerActionText}>{orderT('list.returns')}</Text>
          </Pressable>
          <Pressable
            style={styles.headerTextAction}
            onPress={() => setFilterSheetVisible(true)}
            accessibilityRole="button"
            accessibilityLabel={hasActiveFilter && filterSummary ? orderT('list.filterA11yActive', { summary: filterSummary }) : orderT('list.filterA11y')}
            accessibilityState={{ selected: hasActiveFilter }}
            testID="orders-header-action-filter"
          >
            <Text style={[styles.headerActionText, hasActiveFilter && styles.headerActionTextActive]}>
              {orderT('list.filter')}
            </Text>
          </Pressable>
        </View>
      </View>

      <OrdersTabRail
        activeTab={activeTab}
        onChange={(tab) => { haptics.selection(); setActiveTab(tab); }}
      />

      {needsActionCount > 0 && !debouncedQuery.trim() && filter.classification === 'all' && (
        <Pressable
          style={[styles.needsActionBanner, { backgroundColor: colors.brandSubtle }]}
          onPress={() => setFilter({ classification: 'needs_action', year: null })}
          hitSlop={HitSlop.around(IconSize.lg)}
          accessibilityRole="button"
          accessibilityLabel={orderT('list.needsActionA11y', { count: needsActionCount })}
        >
          <AppIcon concept="error" size="sm" color="brand" decorative />
          <Text style={[styles.needsActionText, { color: colors.brand }]}>
            {orderT('list.needsAction', { count: needsActionCount })}
          </Text>
          <AppIcon concept="chevron-right" size="xs" color="textMuted" decorative />
        </Pressable>
      )}

      <View style={styles.searchRow}>
        <ElevatedSurface variant="surface" style={styles.searchInputWrap}>
          <AppIcon concept="search" size="sm" color="textMuted" style={styles.searchIcon} decorative />
          <TextInput
            ref={searchInputRef}
            style={styles.searchInput}
            placeholder={orderT('list.searchPlaceholder')}
            placeholderTextColor={colors.textMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            accessibilityLabel={orderT('list.searchA11y')}
          />
          {searchQuery.length > 0 && (
            <Pressable
              onPress={handleClearSearch}
              hitSlop={HitSlop.around(IconSize.sm)}
              accessibilityRole="button"
              accessibilityLabel={orderT('list.clearSearch')}
            >
              <AppIcon concept="close" variant="filled" size="sm" color="textMuted" decorative />
            </Pressable>
          )}
        </ElevatedSurface>
      </View>

      {filterSummary ? (
        <View style={styles.filterSummaryRow}>
          <Text style={styles.filterSummaryText}>{filterSummary}</Text>
          <Pressable
            onPress={() => setFilter({ classification: 'all', year: null })}
            hitSlop={HitSlop.around(IconSize.sm)}
            accessibilityRole="button"
            accessibilityLabel={orderT('list.clearA11y')}
          >
            <Text style={styles.clearFilterText}>{orderT('list.clear')}</Text>
          </Pressable>
        </View>
      ) : null}

      {isOffline && orders.length > 0 ? (
        <OfflineBanner onRetry={() => void handleRefresh()} />
      ) : null}

      {/* Partial state — a refresh failed but cached orders are still shown.
          Surface it quietly instead of swallowing the error. */}
      {!isOffline && loadError && orders.length > 0 ? (
        <View style={styles.staleBanner}>
          <AppIcon concept="offline" size="xs" color="textMuted" decorative />
          <Text style={styles.staleBannerText}>{orderT('list.staleBanner')}</Text>
          <Pressable
            onPress={() => { haptics.tap(); void handleRefresh(); }}
            hitSlop={HitSlop.around(IconSize.sm)}
            accessibilityRole="button"
            accessibilityLabel={orderT('list.staleRetryA11y')}
          >
            <Text style={styles.staleBannerRetry}>{orderT('list.retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      <FlashList
        data={ledgerEntries}
        keyExtractor={keyExtractor}
        renderItem={renderLedgerItem}
        ListEmptyComponent={
          loadError && orders.length === 0
            ? renderError
            : isInitialLoading
              ? renderLoading
              : renderEmpty
        }
        ListFooterComponent={renderListFooter}
        onEndReached={handleLoadMore}
        onEndReachedThreshold={ListPrefetch.history}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={colors.textSecondary}
            colors={[colors.textSecondary]}
          />
        }
        // Order history is long and read backwards through time. One list owns
        // the scroll and the recycling for every row and every heading in it.
      />

      <OrdersFilterSheet
        visible={filterSheetVisible}
        currentFilter={filter}
        availableYears={availableYears}
        onApply={setFilter}
        onClose={() => setFilterSheetVisible(false)}
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  // One app-bar row: start action, then the end actions. The row keeps the
  // list-container-outside background the decoded eBay header uses, with the
  // section hairline at its foot rather than between the title and the actions.
  headerActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: Control.row,
    paddingHorizontal: Space.smMd,
    backgroundColor: colors.background,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  headerActionEnd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md },
  headerTextAction: {
    minHeight: Control.row,
    minWidth: Control.row,
    alignItems: 'center',
    justifyContent: 'center' },
  headerActionText: {
    fontSize: TypographyV2.bodyStrong.size,
    lineHeight: TypographyV2.bodyStrong.lineHeight,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    letterSpacing: TypographyV2.bodyStrong.letterSpacing,
    color: colors.textPrimary },
  headerActionTextActive: {
    color: colors.brand },
  needsActionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    backgroundColor: colors.surface },
  needsActionText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand },
  staleBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  staleBannerText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted },
  staleBannerRetry: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand },
  searchRow: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm },
  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    height: Control.chrome + Space.xs },
  searchIcon: {
    marginLeft: 0 },
  searchInput: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  filterSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.md,
    paddingBottom: Space.xs },
  filterSummaryText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted },
  clearFilterText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand },
  groupHeader: {
    paddingHorizontal: Space.md,
    paddingTop: Space.lg,
    paddingBottom: Space.xsSm },
  groupHeaderText: {
    fontSize: TypographyV2.label.size,
    lineHeight: TypographyV2.label.lineHeight,
    fontFamily: TypographyV2.label.fontFamily,
    letterSpacing: TypographyV2.label.letterSpacing,
    color: colors.textMuted },
  listContent: {
    // 80pt of scroll-content inset, so the last order card clears the tab bar.
    paddingBottom: PURCHASE_HISTORY_LIST_BOTTOM_INSET },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle,
    // Inset the hairline past the row's leading media: gutter + the real
    // thumb width + gutter — the row's geometry, not a guessed number
    // (the same divider-inset grammar as OrderLedgerRow's THUMB_SIZE).
    marginLeft: Space.md + THUMB_SIZE + Space.md },
  errorContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Space.xl * 2,
    gap: Space.md },
  errorTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary },
  errorSubtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    textAlign: 'center' },
  retryBtn: {
    paddingVertical: Space.md - 2,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.lg,
    backgroundColor: colors.brand,
    minHeight: Space.xxl,
    alignItems: 'center',
    justifyContent: 'center' },
  retryBtnText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textInverse },
  supportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    marginHorizontal: Space.md,
    marginTop: Space.xs,
    paddingVertical: Space.smPlus,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle },
  supportRowText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted } });
}