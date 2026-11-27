import React, { useMemo, useCallback } from 'react';
import { View, StyleSheet, StatusBar, Text, Pressable, ScrollView } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppIcon } from '../components/common/AppIcon';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { RootStackParamList } from '../navigation/types';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { EmptyState } from '../components/EmptyState';
import { OfflineBanner } from '../components/OfflineBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { TradeHeader } from '../components/trade';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { ListPaginationFooter } from '../components/ListPaginationFooter';
import { Meta, Body, BodyEmphasis } from '../components/ui/Text';
import { ChromeGeometry, Space, Radius, Typography, Control, LetterSpacing } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { getMyAuctionBids, getWatchlist, listAuctions, type MyAuctionBid, type MarketAuction } from '../services/marketApi';
import { haptics } from '../utils/haptics';
import { useBucketedServerClock } from '../hooks/useServerClock';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { ListPrefetch } from '../constants/listPrefetch';


type NavT = NativeStackNavigationProp<RootStackParamList>;

type BidFilter = 'active' | 'won' | 'lost' | 'watching';

type ActivityItem = {
  id: string;
  auctionId: string;
  title: string;
  imageUrl: string | null;
  amountGbp: number;
  currentBidGbp: number;
  bidCount: number;
  bidState: MyAuctionBid['bidState'] | 'watching';
  endsAt: string;
  createdAt: string;
  sellerUsername: string;
  lifecycle: string;
  terminalReason: string | null;
};

const BID_FILTERS: Array<{ value: BidFilter; label: string; accessibilityLabel: string }> = [
  { value: 'active', label: 'Active', accessibilityLabel: 'Show active bids where you are leading or outbid' },
  { value: 'won', label: 'Won', accessibilityLabel: 'Show won auctions' },
  { value: 'lost', label: 'Lost', accessibilityLabel: 'Show lost bids' },
];

const WATCHING_FILTER: { value: BidFilter; label: string; accessibilityLabel: string } = {
  value: 'watching',
  label: 'Watching',
  accessibilityLabel: 'Show watched auctions' };

function marketAuctionToActivity(a: MarketAuction): ActivityItem {
  return {
    id: a.id,
    auctionId: a.id,
    title: a.title,
    imageUrl: a.imageUrl,
    amountGbp: 0,
    currentBidGbp: a.currentBidGbp,
    bidCount: a.bidCount,
    bidState: 'watching',
    endsAt: a.endsAt,
    createdAt: a.createdAt,
    sellerUsername: a.seller.username,
    lifecycle: a.lifecycle,
    terminalReason: a.terminalReason };
}

// /users/me/auction-bids returns one row per LEDGER ROW — a proxy bid
// that auto-advances writes extra rows for the same bidder, so the raw
// list can name one auction twice with contradictory bidStates (an
// outbid £60 row beside a leading £101 row). Keep the highest-bid row
// per auction, tie → latest createdAt — the same collapse the web
// my-bids hook applies in auction-queries.ts before bucketing.
function isNewerTopBidRow<T extends { amountGbp: number; createdAt: string }>(
  candidate: T,
  existing: T,
): boolean {
  return (
    candidate.amountGbp > existing.amountGbp ||
    (candidate.amountGbp === existing.amountGbp && candidate.createdAt > existing.createdAt)
  );
}

function collapseToOneRowPerAuction<T extends { amountGbp: number; createdAt: string }>(
  rows: T[],
  auctionKey: (row: T) => string,
): T[] {
  const perAuction = new Map<string, T>();
  for (const row of rows) {
    const key = auctionKey(row);
    const existing = perAuction.get(key);
    if (!existing || isNewerTopBidRow(row, existing)) {
      perAuction.set(key, row);
    }
  }
  return [...perAuction.values()];
}

function bidToActivity(b: MyAuctionBid): ActivityItem {
  return {
    id: String(b.id),
    auctionId: b.auctionId,
    title: b.auction.title,
    imageUrl: b.auction.imageUrl,
    amountGbp: b.amountGbp,
    currentBidGbp: b.auction.currentBidGbp,
    bidCount: b.auction.bidCount,
    bidState: b.bidState,
    endsAt: b.auction.endsAt,
    createdAt: b.createdAt,
    sellerUsername: b.auction.sellerUsername,
    lifecycle: b.auction.lifecycle,
    terminalReason: b.auction.terminalReason };
}

function getStateInfo(state: ActivityItem['bidState'], colors: ThemeColors): { label: string; color: string; icon: keyof typeof Ionicons.glyphMap; nextAction: string } {
  if (state === 'won') return { label: 'Won', color: colors.successText, icon: 'trophy-outline', nextAction: 'View result' };
  if (state === 'lost') return { label: 'Lost', color: colors.textMuted, icon: 'close-circle-outline', nextAction: 'View result' };
  if (state === 'outbid') return { label: "You're outbid", color: colors.dangerText, icon: 'trending-down', nextAction: 'Bid again' };
  if (state === 'leading') return { label: "You're winning", color: colors.successText, icon: 'trending-up', nextAction: 'View auction' };
  if (state === 'watching') return { label: 'Watching', color: colors.textSecondary, icon: 'eye-outline', nextAction: 'View auction' };
  return { label: 'Active', color: colors.brand, icon: 'hammer-outline', nextAction: 'View auction' };
}

function formatActivityTime(endsAt: string, lifecycle: string, nowMs: number): string {
  const end = new Date(endsAt);
  const now = new Date(nowMs);
  const diff = end.getTime() - now.getTime();

  if (lifecycle === 'ended' || lifecycle === 'settled') return 'Ended';
  if (lifecycle === 'cancelled') return 'Cancelled';
  if (diff <= 0) return 'Ended';

  const hours = Math.floor(diff / (60 * 60 * 1000));
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d left`;
  if (hours > 0) return `${hours}h left`;
  const minutes = Math.floor(diff / (60 * 1000));
  return `${minutes}m left`;
}

export default function MyBidsScreen() {
  const navigation = useNavigation<NavT>();
  const { colors, isDark } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { formatFromFiat } = useFormattedPrice();
  const { isOffline } = useConnectivity();
  // commerce namespace — activity keys live under commerce.auction.activity.*
  // (eBay `myebay_auction_bids_count` grammar: a real bid tally on the row).
  const { t } = useAppTranslation('commerce');
  // Server-offset clock for the "Xh left" labels — same resync path as the
  // auction detail clock. Neither /users/me/auction-bids nor
  // /auctions/watchlist stamps `serverNow`; the board (GET /auctions) does,
  // so a single low-limit board probe per first-page fetch supplies the
  // offset. Until it lands the clock runs on device time.
  const serverNowRef = React.useRef<string | null>(null);
  const { minuteClock, resync, needsResync, markResyncFailed, clearResyncFailed } =
    useBucketedServerClock(serverNowRef.current);

  const [filter, setFilter] = React.useState<BidFilter>('active');
  const [endingSoonest, setEndingSoonest] = React.useState(false);
  const [refreshing, setRefreshing] = React.useState(false);
  const [items, setItems] = React.useState<ActivityItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = React.useState(false);
  // A failed *page* is a different fact from a failed *list*: the rows already
  // on screen are still true, and the honest response is a retry at the bottom
  // of them, not a screen that pretends there are no bids at all. The words
  // for it live in the locale; the screen only carries the fact.
  const [pageFailed, setPageFailed] = React.useState(false);

  // See the clock comment above: this is the only `serverNow` stamp the
  // screen can reach, so each first-page fetch refreshes the offset.
  const syncServerClock = React.useCallback(async () => {
    try {
      const board = await listAuctions({ status: 'live', limit: 1 });
      if (board.serverNow) {
        serverNowRef.current = board.serverNow;
        resync(board.serverNow);
        clearResyncFailed();
      }
    } catch {
      markResyncFailed();
    }
  }, [resync, clearResyncFailed, markResyncFailed]);

  const fetchItems = React.useCallback(async (status: BidFilter, cursor?: string) => {
    try {
      if (!cursor) void syncServerClock();
      if (status === 'watching') {
        const result = await getWatchlist(cursor);
        const mapped = result.items.map(marketAuctionToActivity);
        if (cursor) {
          setItems((prev) => [...prev, ...mapped]);
        } else {
          setItems(mapped);
        }
        setNextCursor(result.nextCursor);
      } else {
        // Every non-watch filter maps to a single server-side status —
        // 'active' is filtered to leading + outbid by the backend and each
        // row carries its own `bidState`, so one fetch keeps one cursor.
        // The previous parallel leading+outbid fetch replayed leading's
        // cursor against both queries, silently skipping/duplicating pages.
        const result = await getMyAuctionBids(status, cursor);
        // Collapse the ledger-row duplicates before mapping — and again
        // on merge, since a row's sibling can arrive on a later page.
        const mapped = collapseToOneRowPerAuction(result.items, (b) => b.auction.id).map(bidToActivity);
        if (cursor) {
          setItems((prev) => collapseToOneRowPerAuction([...prev, ...mapped], (i) => i.auctionId));
        } else {
          setItems(mapped);
        }
        setNextCursor(result.nextCursor);
      }
      setError(null);
      setPageFailed(false);
    } catch {
      if (cursor) {
        // The window already on screen stays true. The footer's retry re-issues
        // this same cursor — nothing is dropped and nothing is claimed.
        setPageFailed(true);
      } else {
        setError('Failed to load activity');
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      setIsLoadingMore(false);
    }
  }, [syncServerClock]);

  // Sort items by ending soonest when the toggle is active
  const sortedItems = React.useMemo(() => {
    if (!endingSoonest) return items;
    return [...items].sort((a, b) => {
      const aTime = new Date(a.endsAt ?? 0).getTime();
      const bTime = new Date(b.endsAt ?? 0).getTime();
      return aTime - bTime;
    });
  }, [items, endingSoonest]);

  React.useEffect(() => {
    // Switching tabs opens a new window. The previous tab's rows are not this
    // tab's rows, and its cursor cannot page it — carrying either across would
    // show the wrong activity while the new one loads, or page it from the
    // wrong place.
    setItems([]);
    setNextCursor(null);
    setError(null);
    setPageFailed(false);
    setLoading(true);
    void fetchItems(filter);
  }, [filter, fetchItems]);

  // The clock flags a resync when the app foregrounds >30s after the last
  // server stamp — re-probe the board for a fresh offset.
  React.useEffect(() => {
    if (needsResync) void syncServerClock();
  }, [needsResync, syncServerClock]);

  // Refetch on focus so bids placed, auctions ending, or watchlist changes
  // made on other screens (auction detail, live streams) are reflected on
  // return. The initial focus is skipped — the mount effect above already
  // loaded the list — and the refetch is silent (fetchItems does not
  // toggle the skeleton's `loading` flag on entry).
  const focusFetchRef = React.useRef<() => void>(() => {});
  focusFetchRef.current = () => { void fetchItems(filter); };
  const didInitialFocusRef = React.useRef(false);
  useFocusEffect(
    React.useCallback(() => {
      if (!didInitialFocusRef.current) {
        didInitialFocusRef.current = true;
        return;
      }
      focusFetchRef.current();
    }, [])
  );

  const handleRefresh = React.useCallback(() => {
    setRefreshing(true);
    void fetchItems(filter);
  }, [fetchItems, filter]);

  const requestMore = React.useCallback((explicitRetry: boolean) => {
    if (!nextCursor || isLoadingMore) return;
    // Scrolling to the bottom must not keep re-firing a page that already
    // failed — that turns one network blip into a request loop. The footer's
    // retry is the deliberate path back, and taking it means the failure is
    // being retried, so the row stops claiming it while the request is live.
    if (pageFailed && !explicitRetry) return;
    if (explicitRetry) setPageFailed(false);
    setIsLoadingMore(true);
    void fetchItems(filter, nextCursor);
  }, [nextCursor, isLoadingMore, pageFailed, fetchItems, filter]);

  const loadMore = React.useCallback(() => requestMore(false), [requestMore]);
  const retryMore = React.useCallback(() => requestMore(true), [requestMore]);

  // The end-of-window row is the shared app primitive; only the words are
  // local. They differ because the windows differ — a watched auction is not a
  // bid — and the end claim has to name what it has run out of.
  const paginationCopy = useMemo(() => ({
    loading: filter === 'watching'
      ? t('auction.activity.loadingWatching')
      : t('auction.activity.loadingBids'),
    failed: t('auction.activity.loadMoreFailed'),
    retry: t('auction.activity.retryMore'),
    end: filter === 'watching'
      ? t('auction.activity.endWatching')
      : filter === 'won'
        ? t('auction.activity.endWon')
        : filter === 'lost'
          ? t('auction.activity.endLost')
          : t('auction.activity.endActive'),
  }), [filter, t]);

  const renderBidItem = useCallback(({ item }: { item: ActivityItem }) => {
    const stateInfo = getStateInfo(item.bidState, colors);
    return (
      <AnimatedPressable
        style={styles.activityRow}
        onPress={() => navigation.navigate('AuctionDetail', {
          auctionId: item.auctionId,
          // One-tap rebid: auto-open BidSheet when the user is outbid
          openBidSheet: item.bidState === 'outbid' })}
        activeOpacity={0.92}
        scaleValue={0.985}
        accessibilityRole="button"
        accessibilityLabel={`${item.title}, ${stateInfo.label}, your bid ${formatFromFiat(item.amountGbp, 'GBP')}${item.bidCount > 0 ? `, ${t('auction.activity.bids', { count: item.bidCount })}` : ''}`}
        accessibilityHint={item.bidState === 'outbid' ? 'Opens auction with bid sheet ready to place a new bid' : 'Opens auction details'}
      >
        {/* Edge-aligned imagery */}
        <View style={styles.activityImageWrap}>
          {item.imageUrl ? (
            <CachedImage
              uri={item.imageUrl}
              style={styles.activityImage}
              containerStyle={styles.activityImageContainer}
              contentFit="cover"
            />
          ) : (
            <View style={styles.activityImagePlaceholder}>
              <AppIcon concept="image" size="compact" color="textMuted" decorative />
            </View>
          )}
        </View>

        {/* Content — answers all activity questions */}
        <View style={styles.activityBody}>
          <BodyEmphasis style={styles.activityTitle} numberOfLines={1}>{item.title}</BodyEmphasis>
          <View style={styles.activityStateRow}>
            <AppIcon name={stateInfo.icon} size="xs" color={stateInfo.color} decorative />
            <Text style={[styles.activityState, { color: stateInfo.color }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {stateInfo.label}
            </Text>
          </View>
          <View style={styles.activityPriceRow}>
            {item.amountGbp > 0 && (
              <View>
                <Meta style={styles.activityPriceLabel}>Your bid</Meta>
                <Body style={styles.activityPriceValue} numberOfLines={1}>
                  {formatFromFiat(item.amountGbp, 'GBP', { izeFractionDigits: 3 })}
                </Body>
              </View>
            )}
            {item.currentBidGbp > 0 && (
              <View style={[item.amountGbp > 0 && styles.activityPriceCol]}>
                <Meta style={styles.activityPriceLabel}>Current</Meta>
                <Body style={styles.activityPriceValue} numberOfLines={1}>
                  {formatFromFiat(item.currentBidGbp, 'GBP', { izeFractionDigits: 3 })}
                </Body>
              </View>
            )}
          </View>
          <View style={styles.activityMetaRow}>
            <View style={styles.activityMetaCol}>
              <Meta style={styles.activityMetaLabel}>Time</Meta>
              <Text style={styles.activityMetaValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{formatActivityTime(item.endsAt, item.lifecycle, minuteClock)}</Text>
            </View>
            {/* eBay `myebay_auction_bids_count` — the market heat on the
                auction is a decision fact on both bid and watch rows. */}
            {item.bidCount > 0 && (
              <View style={styles.activityMetaCol}>
                <Meta style={styles.activityMetaLabel}>{t('auction.activity.bidsLabel')}</Meta>
                <Text style={styles.activityMetaValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{item.bidCount}</Text>
              </View>
            )}
            {(item.bidState === 'won' || item.bidState === 'lost') && (
              <View style={styles.activityMetaCol}>
                <Meta style={styles.activityMetaLabel}>Result</Meta>
                <Text style={[styles.activityMetaValue, { color: stateInfo.color }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {item.bidState === 'won' ? 'Won' : 'Lost'}
                </Text>
              </View>
            )}
            {item.bidState === 'outbid' && (
              <AnimatedPressable
                style={styles.bidAgainBtn}
                onPress={() => navigation.navigate('AuctionDetail', {
                  auctionId: item.auctionId,
                  openBidSheet: true })}
                accessibilityRole="button"
                accessibilityLabel={`Bid again on ${item.title}`}
              >
                <AppIcon concept="trending" variant="filled" size="micro" color="textInverse" decorative />
                <Text style={styles.bidAgainText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>Bid again</Text>
              </AnimatedPressable>
            )}
            {item.bidState !== 'outbid' && (
              <View style={styles.activityNextRow}>
                <Text style={styles.activityNextText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{stateInfo.nextAction}</Text>
                <AppIcon concept="chevron-right" size="xs" color="brand" decorative />
              </View>
            )}
          </View>
        </View>
      </AnimatedPressable>
    );
  }, [
    colors,
    styles,
    navigation,
    formatFromFiat,
    t,
  ]);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} />

      <TradeHeader title="Auction Activity" onBack={() => navigation.goBack()} />

      {/* State rail — separated bid filters and watching */}
      <ScrollView
        horizontal
        style={styles.stateRail}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.stateRailContent}
      >
          {BID_FILTERS.map((opt) => (
            <AnimatedPressable
              key={opt.value}
              style={[styles.stateRailTab, filter === opt.value && styles.stateRailTabActive]}
              onPress={() => { haptics.selection(); setFilter(opt.value); }}
              accessibilityRole="button"
              accessibilityLabel={opt.accessibilityLabel}
              accessibilityState={{ selected: filter === opt.value }}
            >
              <Text style={[styles.stateRailText, filter === opt.value && styles.stateRailTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {opt.label}
              </Text>
            </AnimatedPressable>
          ))}
          <AnimatedPressable
            key={WATCHING_FILTER.value}
            style={[styles.stateRailTab, filter === WATCHING_FILTER.value && styles.stateRailTabActive]}
            onPress={() => { haptics.selection(); setFilter(WATCHING_FILTER.value); }}
            accessibilityRole="button"
            accessibilityLabel={WATCHING_FILTER.accessibilityLabel}
            accessibilityState={{ selected: filter === WATCHING_FILTER.value }}
          >
            <Text style={[styles.stateRailText, filter === WATCHING_FILTER.value && styles.stateRailTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
              {WATCHING_FILTER.label}
            </Text>
          </AnimatedPressable>
          {/* Ending-soonest sort toggle — integrated into filter rail */}
          {filter === 'active' && items.length > 1 && (
            <>
              <Pressable
                style={[styles.stateRailTab, styles.sortChip, endingSoonest && styles.stateRailTabActive]}
                onPress={() => { haptics.selection(); setEndingSoonest((v) => !v); }}
                // A toggle is a switch: VoiceOver ignores `checked` on a
                // button, so the sort state was silent. Static label names the
                // setting; the checked state carries on/off.
                accessibilityRole="switch"
                accessibilityLabel="Ending soonest"
                accessibilityHint="Sorts bids by auctions ending soonest"
                accessibilityState={{ checked: endingSoonest }}
              >
                <AppIcon concept="pending" size="xs" color={endingSoonest ? 'textPrimary' : 'textMuted'} decorative />
                <Text style={[styles.stateRailText, endingSoonest && styles.stateRailTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  Ending soonest
                </Text>
              </Pressable>
            </>
          )}
        </ScrollView>

      {isOffline && sortedItems.length > 0 ? (
        <OfflineBanner onRetry={() => void handleRefresh()} />
      ) : null}

      <FlashList
        data={sortedItems}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        onEndReached={loadMore}
        onEndReachedThreshold={ListPrefetch.feed}
        renderItem={renderBidItem}
        ListEmptyComponent={
          loading ? (
            <View style={styles.loadingWrap}>
              {[0, 1, 2].map((i) => (
                <SkeletonLoader key={i} width="100%" height={80} borderRadius={Radius.none} style={{ marginBottom: Space.sm }} />
              ))}
            </View>
          ) : error ? (
            <EmptyState
              icon="cloud-offline-outline"
              title={isOffline ? 'You are offline' : "Couldn't load bids"}
              subtitle={isOffline ? 'Check your connection and try again.' : error}
              ctaLabel="Retry"
              onCtaPress={() => { setError(null); setLoading(true); void fetchItems(filter); }}
            />
          ) : (
            /* eBay myebay_watching/myebay_auction empty grammar: every
               empty state says what lands here AND gives the next
               action — browse the market. */
            <EmptyState
              icon="hammer-outline"
              title={
                filter === 'won' ? t('auction.activity.emptyWonTitle')
                : filter === 'lost' ? t('auction.activity.emptyLostTitle')
                : filter === 'watching' ? t('auction.activity.emptyWatchingTitle')
                : t('auction.activity.emptyActiveTitle')
              }
              subtitle={
                filter === 'won' ? t('auction.activity.emptyWonBody')
                : filter === 'lost' ? t('auction.activity.emptyLostBody')
                : filter === 'watching' ? t('auction.activity.emptyWatchingBody')
                : t('auction.activity.emptyActiveBody')
              }
              ctaLabel={t('auction.activity.browseAuctions')}
              onCtaPress={() => navigation.navigate('AuctionHome')}
            />
          )
        }
        ListFooterComponent={
          // The end of the window is the only place this screen talks about the
          // request. `nextCursor === null` is the server saying there is nothing
          // further, so the end row is a fact rather than decoration.
          sortedItems.length === 0 ? null : isLoadingMore ? (
            <ListPaginationFooter state="loading" labels={paginationCopy} onRetry={retryMore} />
          ) : pageFailed ? (
            <ListPaginationFooter state="error" labels={paginationCopy} onRetry={retryMore} />
          ) : nextCursor === null ? (
            <ListPaginationFooter state="end" labels={paginationCopy} onRetry={retryMore} />
          ) : null
        }
        refreshControl={
          <AppRefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
            progressBackgroundColor={colors.surfaceAlt}
          />
        }
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background },
  stateRail: {
    flexGrow: 0,
    flexShrink: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  stateRailContent: {
    paddingHorizontal: Space.md,
    alignItems: 'center',
    minHeight: Control.row,
    gap: Space.md },
  stateRailTab: {
    minHeight: Control.row,
    paddingHorizontal: Space.xs,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent' },
  stateRailTabActive: {
    borderBottomColor: colors.brand },
  stateRailText: {
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.meta.fontFamily },
  stateRailTextActive: {
    color: colors.textPrimary,
    fontFamily: Typography.family.semibold },
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs },
  listContent: {
    paddingHorizontal: Space.md,
    // Root-pushed: no bar floats here, but the list must clear the home-
    // indicator band (root-screen clearance, ChromeGeometry.screenBottomInset).
    paddingBottom: ChromeGeometry.screenBottomInset },
  loadingWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm },
  // ── Activity row — edge-aligned imagery, no bordered card ──
  activityRow: {
    flexDirection: 'row',
    paddingVertical: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: Space.sm },
  activityImageWrap: {
    marginRight: Space.sm },
  activityImage: {
    width: Space.xxl + Space.xxl + Space.lg,
    height: Space.xxl + Space.xxl + Space.lg,
    borderRadius: Radius.md },
  activityImageContainer: {
    width: Space.xxl + Space.xxl + Space.lg,
    height: Space.xxl + Space.xxl + Space.lg,
    borderRadius: Radius.md },
  activityImagePlaceholder: {
    width: Space.xxl + Space.xxl + Space.lg,
    height: Space.xxl + Space.xxl + Space.lg,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  activityBody: {
    flex: 1,
    justifyContent: 'space-between' },
  activityTitle: {
    fontSize: TypographyV2.body.size,
    marginBottom: Space.xs },
  activityStateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    marginBottom: Space.xsSm },
  activityState: {
    fontSize: TypographyV2.meta.size,
    fontWeight: '600',
    fontFamily: TypographyV2.meta.fontFamily },
  activityPriceRow: {
    flexDirection: 'row',
    gap: Space.md,
    marginBottom: Space.xs },
  activityPriceCol: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: colors.border,
    paddingLeft: Space.md },
  activityPriceLabel: {
    fontSize: TypographyV2.meta.size - 1,
    color: colors.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    letterSpacing: LetterSpacing.caps,
    textTransform: 'uppercase',
    marginBottom: Space.xxs },
  activityPriceValue: {
    fontSize: TypographyV2.body.size,
    fontWeight: '600',
    color: colors.textPrimary,
    fontFamily: TypographyV2.body.fontFamily,
    fontVariant: ['tabular-nums'] },
  activityMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.xs },
  activityMetaCol: {
    alignItems: 'flex-start' },
  activityMetaLabel: {
    fontSize: TypographyV2.meta.size - 1,
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: LetterSpacing.caps },
  activityMetaValue: {
    fontSize: TypographyV2.meta.size,
    color: colors.textSecondary,
    fontFamily: TypographyV2.meta.fontFamily,
    marginTop: Space.xs / 4 },
  activityNextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    marginLeft: 'auto' },
  activityNextText: {
    fontSize: TypographyV2.meta.size,
    color: colors.brand,
    fontFamily: TypographyV2.meta.fontFamily },
  bidAgainBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    backgroundColor: colors.danger,
    borderRadius: Radius.full,
    paddingHorizontal: Space.smPlus,
    paddingVertical: Space.xsSm,
    minHeight: Control.chromeCompact,
    marginLeft: 'auto' },
  bidAgainText: {
    fontSize: TypographyV2.meta.size,
    color: colors.textInverse,
    fontFamily: TypographyV2.meta.fontFamily } });
}
