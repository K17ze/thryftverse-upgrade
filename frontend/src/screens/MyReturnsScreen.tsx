/**
 * MyReturnsScreen — the buyer's side of the returns process, in one place.
 *
 * A buyer can open a return from an order, answer or decline a remedy on that
 * order, and escalate it from that order. What they have never had is the list:
 * the place that says which of their purchases is in a returns process, where
 * each one stands, which of them is waiting on them, and what happens to the
 * ones that already finished. Today that information only exists one case at a
 * time, reached from the order it belongs to. A buyer with a claim on two orders
 * has to remember which two.
 *
 * GET /users/me/return-cases already existed and no screen read it. The server
 * now answers that read the way this screen needs: each case carries the item
 * it came from, both parties, the paid total, and which side it is waiting on,
 * ordered with the cases waiting on the reader first and open cases before
 * settled ones. So the top of this list is the top of the queue, and the bottom
 * reads as history. The ordering and the open count come from the same
 * predicates the orders list uses to decide what "needs attention" means, which
 * is why the number on this line and the number on that one cannot disagree.
 *
 * Past the first page the list continues instead of stopping. The server answers
 * hasMore/nextOffset from the read itself rather than from the total, the foot
 * of the list offers the next page, and while it is on its way what appears is
 * the rows that are coming rather than a spinner. When the server says there is
 * nothing further, the list says so and stops. A page boundary and the end of a
 * list are different states and are rendered differently, because a reader who
 * cannot tell them apart cannot tell whether to keep scrolling.
 *
 * Nothing here is inferred locally. Status wording comes from the same helper
 * the order page uses, including "Refund approved — processing" for an accepted
 * refund whose money has not moved yet; the action line on a row is the same
 * function the order row uses for the same case; the escalation deadline and the
 * seller's declared absence are read from the server's own timestamps. A case
 * with no amount carries no figure — an empty money column, never £0.00.
 *
 * A seller does not come here. Their queue is in the Seller Hub, where the
 * return obligation sits beside the shipping and dispatch obligations it
 * competes with. This is the buyer's surface, and the read asks for the buyer's
 * side so the server can order and count it relative to them.
 *
 * A row already states what a case is waiting for, and stating it was only half
 * of it: answering it meant opening the order. Where the server says a case still
 * has a move this reader is allowed to make, the row carries that move, and
 * pressing it opens the case's own action surface here — the controls the order
 * page mounts, reached through the same sheet and the same owner of those
 * transitions that the Seller Hub's return queue drives, with the case read by its
 * own id before anything is offered, so a row's copy of a case is never acted on as
 * if it were the case. The ledger is then re-read, because a case that has been
 * acted on is no longer the same case in the same place in a list ordered by what is
 * open. A case whose next move belongs to the seller opening a parcel, to Thryft
 * deciding an appeal, or to money already on its way offers no control, and says so
 * by offering nothing.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, HitSlop } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { ReturnCaseLedgerRow, ReturnCaseLedgerRowSkeleton } from '../components/returns/ReturnCaseLedgerRow';
import { returnCaseRowTitle } from '../utils/returnCase';
import { ReturnCaseActionSheet } from '../components/returns/ReturnCaseActionSheet';
import { useReturnCaseActionSheet } from '../hooks/useReturnCaseActionSheet';
import { useReturnCaseActivity } from '../hooks/useReturnCaseActivity';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useConnectivity } from '../hooks/useConnectivity';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  getReturnCaseById,
  listReturnCases,
  type ReturnCaseListItem,
} from '../services/returnsApi';
import { IconSize } from '../theme/iconTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';

/** A page is the number of cases a person can actually read at once, not the
 *  server's ceiling. What is beyond it is reached by continuing the list, so a
 *  long returns history is walkable instead of being cut at a fixed line. */
const PAGE_SIZE = 20;

export default function MyReturnsScreen() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('returns');
  const styles = React.useMemo(() => createStyles(colors), [colors]);
  const { isOffline } = useConnectivity();

  const [items, setItems] = useState<ReturnCaseListItem[]>([]);
  // Server counts, not a count of what happens to be on screen. Null until the
  // read succeeds: an unread surface states no number.
  const [counts, setCounts] = useState<{
    total: number;
    openTotal: number;
    awaitingViewerCount: number | null;
  } | null>(null);
  // Continuation belongs to the server's answer, never to a local guess about
  // how many rows are on screen. It is not rendered, so it lives in a ref: a
  // page boundary must not re-render the list it is guarding.
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // A failed page is its own state: the rows already loaded stay, and the
  // footer offers the retry on the page that failed, not a whole-screen error.
  const [paginationError, setPaginationError] = useState<string | null>(null);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // A refresh that failed while a list is already on screen is a partial state,
  // not an empty one: say so, and keep the rows.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const loadedRef = useRef(false);
  // The scroll callback fires from a closure built several renders ago, so the
  // continuation guards read refs as well as state: a load-more in flight must
  // not be re-entrant, and a failed page must not be silently no-op'd by a
  // stale hasMore. Same reason the orders list carries these in refs.
  const nextOffsetRef = useRef<number | null>(null);
  // The offset whose page already failed. Passive scrolling must not re-issue
  // it — on a weak connection that is a request loop running behind a ledger
  // the reader is working through. The footer's own "Load more" and its retry
  // are deliberate asks and are allowed to re-read the same offset.
  const failedOffsetRef = useRef<number | null>(null);
  const isLoadingMoreRef = useRef(false);
  const setIsLoadingMoreSynced = useCallback((value: boolean) => {
    isLoadingMoreRef.current = value;
    setIsLoadingMore(value);
  }, []);

  const load = useCallback(async (mode: 'initial' | 'refresh') => {
    if (mode === 'initial') {
      setIsInitialLoading(true);
      setLoadFailed(false);
    } else {
      setIsRefreshing(true);
      setRefreshFailed(false);
    }
    // Reading from the top invalidates any page in flight or already failed: the
    // rows it would have appended are being replaced by this read.
    setIsLoadingMoreSynced(false);
    setPaginationError(null);
    failedOffsetRef.current = null;
    try {
      const result = await listReturnCases({ role: 'buyer', limit: PAGE_SIZE, offset: 0 });
      setItems(result.items);
      setCounts({
        total: result.total,
        openTotal: result.openTotal,
        awaitingViewerCount: result.awaitingViewerCount,
      });
      nextOffsetRef.current = result.nextOffset;
      setHasMore(result.hasMore);
      setLoadFailed(false);
      loadedRef.current = true;
    } catch {
      if (mode === 'initial') setLoadFailed(true);
      else setRefreshFailed(true);
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  }, [setIsLoadingMoreSynced]);

  const requestMore = useCallback(async (explicitRetry: boolean) => {
    const offset = nextOffsetRef.current;
    if (offset === null || isLoadingMoreRef.current) return;
    if (!explicitRetry && failedOffsetRef.current === offset) return;
    setIsLoadingMoreSynced(true);
    setPaginationError(null);
    try {
      const result = await listReturnCases({ role: 'buyer', limit: PAGE_SIZE, offset });
      // Offset paging over an ordering that can move — a case stops being
      // waiting-on-you while the next page is in flight — can hand back a row
      // that is already on screen. Dropped here rather than duplicated. The
      // window a stale offset can widen is closed by the focus refresh below,
      // which re-reads from the top instead of trusting a page boundary.
      setItems((current) => {
        const alreadyShown = new Set(current.map((item) => item.id));
        return [...current, ...result.items.filter((item) => !alreadyShown.has(item.id))];
      });
      setCounts({
        total: result.total,
        openTotal: result.openTotal,
        awaitingViewerCount: result.awaitingViewerCount,
      });
      nextOffsetRef.current = result.nextOffset;
      setHasMore(result.hasMore);
      failedOffsetRef.current = null;
    } catch {
      // The rows already loaded stay on screen. What failed is one page, and it
      // is stated as one page, where the reader would ask for it again.
      failedOffsetRef.current = offset;
      setPaginationError(t('loadMoreFailed'));
    } finally {
      setIsLoadingMoreSynced(false);
    }
  }, [setIsLoadingMoreSynced, t]);

  const loadMore = useCallback(() => requestMore(true), [requestMore]);

  // Passive scrolling continues the ledger, but not a page that already
  // failed: that would spin requests against the same broken page until the
  // reader acts.
  const handleLoadMore = useCallback(() => {
    if (!hasMore) return;
    void requestMore(false);
  }, [hasMore, requestMore]);

  // Loading on focus is the propagation this surface needs: accept or decline a
  // remedy on the order page and come back, and the rows change underneath you.
  // The first focus is the initial load; later ones refresh without blanking the
  // list, so a background failure never turns into a fake empty state.
  useFocusEffect(
    useCallback(() => {
      void load(loadedRef.current ? 'refresh' : 'initial');
    }, [load]),
  );

  // A focus refresh covers the case where the reader left and came back. It says
  // nothing about the case where they stayed: a seller approves the return on their
  // own device while this ledger is open, and every row keeps describing the case as
  // it was, including the move the row offers. The server has already told the buyer
  // that happened — the notice it sends for a committed transition is published on the
  // account's notification topic and carries the case it names — so this listens
  // there and re-reads the ledger from the top, the same propagation an accepted move
  // of the reader's own already triggers. Never a rewrite from the event: the event
  // says a case changed, the read says what it is now.
  const returnCaseMoved = useReturnCaseActivity();
  useEffect(() => {
    if (!returnCaseMoved) return;
    void load('refresh');
  }, [returnCaseMoved, load]);

  // The case travels with the order. A reader who picked a row picked one case,
  // and an order can hold a settled case and an open one — the destination reads
  // the case it was pointed at, not whichever case the order points at today.
  const openOrder = useCallback((orderId: string, returnCaseId: string) => {
    navigation.navigate('OrderDetail', { orderId, returnCaseId });
  }, [navigation]);

  // Acting on a case goes through the same owners the order page goes through. The
  // transitions themselves — what each one costs, what it says when the server
  // accepts, what it says when the server refuses — belong to
  // hooks/useReturnCaseActions.ts. The state of a case opened for action belongs to
  // hooks/useReturnCaseActionSheet.ts, which the Seller Hub's return queue drives for
  // the identical surface; two screens holding their own copy of that state is how
  // one case ends up described two different ways.
  //
  // This screen's half of the job is what happens after an accepted move: the ledger
  // is re-read from the top, because a case that has been acted on is no longer the
  // same case in the same place in a list ordered by what is open.
  const { formatFromFiat } = useFormattedPrice();

  const caseSheet = useReturnCaseActionSheet<ReturnCaseListItem>({
    caseIdOf: (item) => item.id,
    // A row is a copy of the case as of the moment the list was read, and a case can
    // have moved since — including one this reader acted on from the order page. The
    // case is read by its own id, so the sheet acts on the case the server is
    // describing rather than on a copy of it. The read is passed on whole: the
    // account of what has happened on this return is part of reading it, and picking
    // one field out of a response is how a record goes missing.
    loadCase: getReturnCaseById,
    caseGoneMessage: t('caseGone'),
    onAccepted: () => load('refresh'),
  });

  // Stable cell renderer so the ledger keeps its recycled rows across refreshes
  // (LIST_RENDERING_POLICY.md §3.1). Both handlers are stable callbacks: openOrder
  // closes over navigation only, and caseSheet.open is the hook's own useCallback.
  const renderReturnCase: ListRenderItem<ReturnCaseListItem> = useCallback(
    ({ item }) => (
      <ReturnCaseLedgerRow
        item={item}
        viewerRole="buyer"
        onOpenOrder={openOrder}
        onActOnCase={caseSheet.open}
      />
    ),
    [openOrder, caseSheet.open],
  );

  const renderEmpty = useCallback(() => {
    if (loadFailed) {
      return (
        <EmptyState
          icon="cloud-offline-outline"
          density="compact"
          title={t('emptyLoadTitle')}
          subtitle={t('emptyLoadSubtitle')}
          ctaLabel={t('tryAgain')}
          onCtaPress={() => void load('initial')}
        />
      );
    }
    return (
      <EmptyState
        icon="return-down-back-outline"
        density="compact"
        title={t('emptyTitle')}
        subtitle={t('emptySubtitle')}
        hint={t('emptyHint')}
        ctaLabel={t('emptyCta')}
        onCtaPress={() => navigation.navigate('MyOrders')}
      />
    );
  }, [load, loadFailed, navigation, t]);

  const renderListFooter = useCallback(() => {
    if (isLoadingMore) {
      // Loading more looks like the rows that are coming. A spinner at the foot
      // of a list reads as the list having stopped.
      return <ReturnCaseLedgerRowSkeleton count={2} />;
    }
    if (paginationError) {
      return (
        <View style={styles.footerError}>
          <Text style={styles.footerErrorText}>{paginationError}</Text>
          <Pressable
            onPress={() => void loadMore()}
            hitSlop={HitSlop.around(IconSize.micro)}
            accessibilityRole="button"
            accessibilityLabel={t('retryA11y')}
            accessibilityHint={t('retryHint')}
          >
            <Text style={styles.staleRetry}>{t('retry')}</Text>
          </Pressable>
        </View>
      );
    }
    if (hasMore && items.length > 0) {
      // A page boundary the reader can act on, rather than an automatic fetch
      // they cannot tell apart from the end of the list.
      return (
        <Pressable
          style={({ pressed }) => [styles.loadMoreRow, pressed && styles.loadMoreRowPressed]}
          onPress={() => void loadMore()}
          accessibilityRole="button"
          accessibilityLabel={t('loadMoreA11y')}
          accessibilityHint={t('loadMoreHint', { count: PAGE_SIZE })}
        >
          <Text style={styles.loadMoreText}>{t('loadMore')}</Text>
        </Pressable>
      );
    }
    if (items.length > 0) {
      // The end, said plainly: a hairline and muted type, no card and no
      // illustration, and no figure the header line above already answers
      // better.
      return (
        <View style={styles.footerEnd}>
          <Text style={styles.footerEndText}>{t('endOfList')}</Text>
        </View>
      );
    }
    return null;
  }, [hasMore, isLoadingMore, items.length, loadMore, paginationError, styles, t]);

  return (
    <View style={styles.container}>
      <ScreenHeader
        title={t('title')}
        variant="large"
        onBack={() => navigation.goBack()}
        style={{
          paddingTop: insets.top,
          paddingBottom: Space.sm,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: colors.border,
        }}
      />

      {/* The triage line, stated from the server's own counts. Only appears when
          there is an open case, and only states the part it has evidence for —
          an uncounted "waiting on you" renders nothing rather than zero. */}
      {counts && counts.openTotal > 0 ? (
        <View style={styles.summaryRow}>
          <Text style={styles.summaryText}>
            {t('summaryOpen', { count: counts.openTotal })}
            {counts.awaitingViewerCount
              ? t('summaryWaiting', { count: counts.awaitingViewerCount })
              : ''}
          </Text>
        </View>
      ) : null}

      {isOffline && items.length > 0 ? (
        <OfflineBanner onRetry={() => void load('refresh')} />
      ) : null}

      {!isOffline && refreshFailed && items.length > 0 ? (
        <View style={styles.staleRow}>
          <Text style={styles.staleText}>{t('staleText')}</Text>
          <Pressable
            onPress={() => void load('refresh')}
            hitSlop={HitSlop.around(IconSize.micro)}
            accessibilityRole="button"
            accessibilityLabel={t('refreshRetryA11y')}
          >
            <Text style={styles.staleRetry}>{t('retry')}</Text>
          </Pressable>
        </View>
      ) : null}

      <FlashList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderReturnCase}
        ListEmptyComponent={
          isInitialLoading ? <ReturnCaseLedgerRowSkeleton /> : renderEmpty
        }
        ListFooterComponent={renderListFooter}
        // Reaching the bottom asks for the next page. The threshold matches the
        // orders list this screen is entered from, so the two behave the same
        // under the thumb.
        onEndReached={handleLoadMore}
        onEndReachedThreshold={ListPrefetch.history}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void load('refresh')}
            tintColor={colors.textSecondary}
            colors={[colors.textSecondary]}
          />
        }
      />

      {/* The case's own actions, opened from the row that named them. The sheet is
          the one the Seller Hub's return queue opens from the same kind of row, and
          the controls inside it are the ones the order page mounts, gated by the same
          transition table — which is the point: one case cannot end up with two
          surfaces offering it two different sets of moves, or describing itself two
          different ways. */}
      {caseSheet.item ? (
        <ReturnCaseActionSheet
          onDismiss={caseSheet.close}
          title={returnCaseRowTitle(caseSheet.item)}
          role="buyer"
          state={caseSheet}
          formatPrice={(amountGbp) => formatFromFiat(amountGbp, 'GBP')}
        />
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  summaryRow: {
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  summaryText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    fontVariant: ['tabular-nums'],
    color: colors.textMuted,
  },
  staleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
  },
  staleText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
  staleRetry: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand,
  },
  listContent: {
    paddingBottom: Space.xl,
  },
  // The page boundary and the end of the list, in the same quiet grammar as the
  // stale-refresh line above this list: flat canvas, muted type, brand-coloured
  // action. No card and no illustration at either end.
  loadMoreRow: {
    alignItems: 'center',
    paddingVertical: Space.sm,
  },
  loadMoreRowPressed: {
    opacity: 0.7,
  },
  loadMoreText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.brand,
  },
  footerError: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  footerErrorText: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
  // The rows above already separate with hairlines, so the terminal marker is
  // quiet type after breathing room rather than a second rule stacked under the
  // last row.
  footerEnd: {
    paddingTop: Space.md,
    paddingBottom: Space.xl,
    paddingHorizontal: Space.md,
  },
  footerEndText: {
    fontSize: TypographyV2.meta.size,
    lineHeight: TypographyV2.meta.lineHeight,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: TypographyV2.meta.letterSpacing,
    color: colors.textMuted,
  },
});
