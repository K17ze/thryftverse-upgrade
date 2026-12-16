import React, { useMemo, useCallback } from 'react';
import { View, StyleSheet, StatusBar, Text, ScrollView } from 'react-native';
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
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useConnectivity } from '../hooks/useConnectivity';
import { TradeHeader } from '../components/trade';
import { PremiumSkeletonTile } from '../components/flagship/skeleton/PremiumSkeletonTile';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { resolveAuctionCardMediaProps } from '../components/auction/auctionCardMedia';
import { ListPaginationFooter } from '../components/ListPaginationFooter';
import { Meta, Body, BodyEmphasis } from '../components/ui/Text';
import { ChromeGeometry, Space, Radius, Typography, Control, LetterSpacing } from '../theme/designTokens';
import { TypographyV2, MAX_FONT_SCALE } from '../theme/typography.v2';
import { getMyAuctionBids, getWatchlist, listAuctions, type AuctionCoverMedia, type MyAuctionBid, type MarketAuction } from '../services/marketApi';
import { haptics } from '../utils/haptics';
import { useBucketedServerClock, resolveAuctionTiming } from '../hooks/useServerClock';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { namespaceT } from '../i18n/i18n';
import { AUCTION_VIEWER_LABEL_KEYS } from '../../../packages/domain/auctionStatus';
import { resolveReservePosturePresentation } from '../../../packages/domain/auctionReservePosture';
import { auctionCopyKey } from '../utils/auctionCopyResolution';
import { resolveTimeLabel } from '../utils/auctionHomeLogic';
import { ListPrefetch } from '../constants/listPrefetch';


type NavT = NativeStackNavigationProp<RootStackParamList>;

type BidFilter = 'active' | 'won' | 'lost' | 'watching';

/** The ledger row's media slot, declared once. The row image, its container, its
 *  placeholder and the loading skeleton all derive from this so the placeholder
 *  cannot drift from the row it stands in for (the SETTINGS_ROW_LAYOUT rule,
 *  applied here). */
const ACTIVITY_THUMB = Space.xxl + Space.xxl + Space.lg;

type ActivityItem = {
  id: string;
  auctionId: string;
  title: string;
  imageUrl: string | null;
  amountGbp: number;
  currentBidGbp: number;
  bidCount: number;
  bidState: MyAuctionBid['bidState'] | 'watching';
  /** The lot's reserve posture as the server answered it. Optional because the projections differ:
   *  /users/me/auction-bids and the board both emit it, the watchlist read does not. Whether a row
   *  may say anything with it is decided by auctionReservePosture, not by this screen. */
  reserveStatus: MarketAuction['reserveStatus'];
  startsAt: string;
  endsAt: string;
  createdAt: string;
  sellerUsername: string;
  lifecycle: string;
  terminalReason: string | null;
  /** Cover-media placeholder grammar for `imageUrl` — the blurhash/LQIP/
   *  focal/rendition ladder of the media row that owns the cover URL.
   *  Null when the wire carries no media for the lot: the row renders the
   *  plain image exactly as before. */
  coverMedia?: AuctionCoverMedia | null;
};

/**
 * The four tabs of this board.
 *
 * These are filters, not lot states. `presentation.state.*` names what happened to a lot; these name what
 * the reader asked to see. In English four of the words coincide, in another language they would not — a
 * tab is a noun phrase a person acts on, a state is a predicate of an object — so they are authored here as
 * one set rather than borrowed from the vocabulary that describes the lot. The words live in the catalogue
 * under the same `activity.*` block this screen already reads its empty, loading and end-of-list copy from.
 */
const BID_FILTERS: BidFilter[] = ['active', 'won', 'lost'];
const WATCHING_FILTER: BidFilter = 'watching';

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
    // The watchlist read does not select the reserve posture, so a watched row states nothing about a
    // floor it was never told about. If that projection grows the field, this row carries it.
    reserveStatus: a.reserveStatus,
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    createdAt: a.createdAt,
    sellerUsername: a.seller.username,
    lifecycle: a.lifecycle,
    terminalReason: a.terminalReason,
    coverMedia: a.coverMedia ?? null };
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
    reserveStatus: b.auction.reserveStatus,
    startsAt: b.auction.startsAt,
    endsAt: b.auction.endsAt,
    createdAt: b.createdAt,
    sellerUsername: b.auction.sellerUsername,
    lifecycle: b.auction.lifecycle,
    terminalReason: b.auction.terminalReason,
    coverMedia: b.auction.coverMedia ?? null };
}

/**
 * Which catalogue entry names a bid's standing. These are the same entries the auction cards and
 * the detail screen already resolve for the same fact, so a lot cannot be "You're winning" in the
 * ledger a buyer keeps and "Leading" on the card of the lot that ledger refers to.
 *
 * `active` names no entry because it names nothing the app produces. `/users/me/auction-bids` assigns a
 * standing to every row it returns — the value was only ever the initialiser of the route's local
 * variable — and no other route emits it. It stays in the wire's union so a row cached by an older
 * build keeps its meaning instead of being rejected, and this screen shows no standing for it rather
 * than a word it made up for a state nobody designed a treatment for.
 */
function bidStateLabelKey(state: ActivityItem['bidState']): string | null {
  switch (state) {
    case 'won': return AUCTION_VIEWER_LABEL_KEYS.won;
    case 'lost': return AUCTION_VIEWER_LABEL_KEYS.lost;
    case 'outbid': return AUCTION_VIEWER_LABEL_KEYS.outbid;
    case 'leading': return AUCTION_VIEWER_LABEL_KEYS.leading;
    case 'watching': return AUCTION_VIEWER_LABEL_KEYS.watching;
    default: return null;
  }
}

/** The next valid step, from the same action entries the detail dock uses. */
function bidNextActionKey(state: ActivityItem['bidState']): string {
  if (state === 'won' || state === 'lost') return 'presentation.action.viewResult';
  if (state === 'outbid') return 'presentation.action.bidAgain';
  return 'presentation.action.viewAuction';
}

/**
 * The standing chip. A null label means the record does not name a standing, and the chip is not built
 * from a colour and a glyph alone: the colour, the glyph and the word are one claim in three channels,
 * and inventing the word would mean inventing the other two with it.
 */
function getStateInfo(state: ActivityItem['bidState'], colors: ThemeColors): { label: string | null; color: string; icon: keyof typeof Ionicons.glyphMap; nextAction: string } {
  const t = namespaceT('commerce');
  const labelKey = bidStateLabelKey(state);
  const label = labelKey ? t(auctionCopyKey(labelKey)) : null;
  const nextAction = t(auctionCopyKey(bidNextActionKey(state)));
  if (state === 'won') return { label, color: colors.successText, icon: 'trophy-outline', nextAction };
  if (state === 'lost') return { label, color: colors.textMuted, icon: 'close-circle-outline', nextAction };
  if (state === 'outbid') return { label, color: colors.dangerText, icon: 'trending-down', nextAction };
  if (state === 'leading') return { label, color: colors.successText, icon: 'trending-up', nextAction };
  if (state === 'watching') return { label, color: colors.textSecondary, icon: 'eye-outline', nextAction };
  return { label, color: colors.textSecondary, icon: 'ellipse-outline', nextAction };
}

/**
 * The time column. The decision now belongs to the auction department's copy resolver rather than to
 * this screen: which states are closed and which duration earns which band were both being answered
 * here, privately, and both disagreed with the cards of the very lots this ledger lists.
 *
 * Both questions now go through the same two functions an auction card goes through: the state and
 * the remaining time from `resolveAuctionTiming`, the words for them from `resolveTimeLabel`. A row
 * and a card cannot disagree, because there is no second implementation to disagree with. It also
 * makes an unopened lot honest for the first time: `/users/me/auction-bids` now carries `startsAt`,
 * so a pre-bid on a lot whose bidding has not opened reads "Starts in 2d 3h" like its card instead of
 * a countdown to a close that has not begun.
 */
function formatActivityTime(item: ActivityItem, nowMs: number): string {
  return resolveTimeLabel(
    resolveAuctionTiming(
      {
        startsAt: item.startsAt,
        endsAt: item.endsAt,
        lifecycle: item.lifecycle,
        terminalReason: item.terminalReason,
      },
      nowMs,
    ),
  );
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
  const filterTabs: Record<BidFilter, { label: string; accessibilityLabel: string }> = {
    active: { label: t('auction.activity.tabs.active'), accessibilityLabel: t('auction.activity.tabs.activeA11y') },
    won: { label: t('auction.activity.tabs.won'), accessibilityLabel: t('auction.activity.tabs.wonA11y') },
    lost: { label: t('auction.activity.tabs.lost'), accessibilityLabel: t('auction.activity.tabs.lostA11y') },
    watching: { label: t('auction.activity.tabs.watching'), accessibilityLabel: t('auction.activity.tabs.watchingA11y') },
  };
  const sortSoonestLabel = t('filters:sortOptions.endingSoonest');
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
  // Error-channel split (useWalletData's refreshError pattern, 4cb4ad5b), one
  // channel per failed request shape. `error` is the LOAD channel: this
  // window's first page has never loaded, so nothing is on screen and the
  // list-shaped error state is the honest surface. `refreshFailed` is the
  // REFRESH channel: last-good rows are on screen and a later first-page read
  // (pull-to-refresh, focus refetch) failed — the rows stay and the failure
  // rides the inline SyncRetryBanner. A failed first-page read over retained
  // rows used to set `error`, which only renders when the list is empty —
  // the failure was silent over rows the reader could still see.
  const [error, setError] = React.useState<boolean>(false);
  const [refreshFailed, setRefreshFailed] = React.useState(false);
  // Whether this window's first page has ever loaded for the current filter.
  // The items array cannot answer this — an empty window is a legitimate
  // result — so the ledger lives here. Reset when the tab-switch effect
  // retires the window: a fresh window's first read is a load, never a
  // refresh failure qualifying the previous window's rows.
  const hasLoadedRef = React.useRef(false);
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
      if (!cursor) {
        void syncServerClock();
        // A new list attempt supersedes the previous failure: the inline
        // notice describes the last attempt, and this one is in flight.
        setRefreshFailed(false);
      }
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
      // The read succeeded: these rows are now last-good data, so a later
      // failed refetch is a refresh failure over them, not a load failure.
      hasLoadedRef.current = true;
      setError(false);
      setPageFailed(false);
    } catch {
      if (cursor) {
        // The window already on screen stays true. The footer's retry re-issues
        // this same cursor — nothing is dropped and nothing is claimed.
        setPageFailed(true);
      } else if (hasLoadedRef.current) {
        // With last-good rows on screen a failed first-page refetch is a
        // REFRESH failure: the retained rows stay and the failure rides the
        // inline notice. The list-shaped error state is reserved for the load
        // channel — a window whose first page never loaded, so nothing is on
        // screen to keep.
        setRefreshFailed(true);
      } else {
        // A fact, not a sentence: the empty/error branch below resolves its own
        // copy from the catalogue, so this state never needs a display string.
        setError(true);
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
    // wrong place. The window's ledger retires with it: this window's first
    // read is a load, so a failure here is the load channel, never a refresh
    // failure over the previous window's rows.
    setItems([]);
    setNextCursor(null);
    setError(false);
    setRefreshFailed(false);
    setPageFailed(false);
    hasLoadedRef.current = false;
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
    // Leading is not the same as winning. A lot whose standing price sits under the seller's floor will
    // not sell at that price, and until this row carried the posture the board said "You're leading" on
    // such a lot with no qualification. Both answers come from the server; which rows may say so is
    // decided by packages/domain/auctionReservePosture.js, not by this screen.
    const reservePosture = resolveReservePosturePresentation({
      reserveStatus: item.reserveStatus,
      lifecycle: item.lifecycle,
    });
    const reserveNote = reservePosture ? t(auctionCopyKey(reservePosture.labelKey)) : null;
    // The accessible name carries the same facts in the same reading order. It names a bid only where a
    // bid exists: a watched lot has no "your bid", and the visual column already guards for it while the
    // label did not.
    const a11yParts: string[] = [item.title];
    if (stateInfo.label) a11yParts.push(stateInfo.label);
    if (reserveNote) a11yParts.push(reserveNote);
    if (item.amountGbp > 0) a11yParts.push(`${t('auction.activity.a11yYourBid')} ${formatFromFiat(item.amountGbp, 'GBP')}`);
    if (item.bidCount > 0) a11yParts.push(t('auction.activity.bids', { count: item.bidCount }));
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
        accessibilityLabel={a11yParts.join(', ')}
        accessibilityHint={item.bidState === 'outbid' ? t('auction.activity.a11yOpenBidSheet') : t('auction.activity.a11yOpenAuction')}
      >
        {/* Edge-aligned imagery */}
        <View style={styles.activityImageWrap}>
          {item.imageUrl ? (
            <CachedImage
              uri={item.imageUrl}
              style={styles.activityImage}
              containerStyle={styles.activityImageContainer}
              contentFit="cover"
              // The ledger row's placeholder grammar — the same feed-tile
              // treatment the auction card family ships (this row predates
              // it; no category heuristic exists on this payload, so the
              // utility's neutral default anchors the crop).
              {...resolveAuctionCardMediaProps(item.coverMedia, null)}
              downscaleWidth={ACTIVITY_THUMB}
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
          {stateInfo.label || reserveNote ? (
            <View style={styles.activityStateRow}>
              {stateInfo.label ? (
                <>
                  <AppIcon name={stateInfo.icon} size="xs" color={stateInfo.color} decorative />
                  <Text style={[styles.activityState, { color: stateInfo.color }]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                    {stateInfo.label}
                  </Text>
                </>
              ) : null}
              {/* The posture qualifies the standing on the same line it qualifies, in the quiet tone of
                  row metadata: the standing is the claim, the floor is the condition on it. No chip, no
                  pill — a second container would give a supporting fact the weight of the headline. */}
              {reserveNote ? (
                <Text style={styles.activityReserveNote} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {reserveNote}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={styles.activityPriceRow}>
            {item.amountGbp > 0 && (
              <View>
                <Meta style={styles.activityPriceLabel}>{t('bid.yourBid')}</Meta>
                <Body style={styles.activityPriceValue} numberOfLines={1}>
                  {formatFromFiat(item.amountGbp, 'GBP')}
                </Body>
              </View>
            )}
            {item.currentBidGbp > 0 && (
              <View style={[item.amountGbp > 0 && styles.activityPriceCol]}>
                <Meta style={styles.activityPriceLabel}>{t('bid.currentBid')}</Meta>
                <Body style={styles.activityPriceValue} numberOfLines={1}>
                  {formatFromFiat(item.currentBidGbp, 'GBP')}
                </Body>
              </View>
            )}
          </View>
          <View style={styles.activityMetaRow}>
            <View style={styles.activityMetaCol}>
              {/* Named gap: this column label is still English in the source. It has no entry anywhere in the
                  catalogue and no shared word to borrow, and removing it would leave one label-less column
                  beside a labelled one — ragged baselines instead of less text. The countdown it heads names
                  itself, so the honest fix is the layout, not a new word. */}
              <Meta style={styles.activityMetaLabel}>Time</Meta>
              <Text style={styles.activityMetaValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{formatActivityTime(item, minuteClock)}</Text>
            </View>
            {/* eBay `myebay_auction_bids_count` — the market heat on the
                auction is a decision fact on both bid and watch rows. */}
            {item.bidCount > 0 && (
              <View style={styles.activityMetaCol}>
                <Meta style={styles.activityMetaLabel}>{t('auction.activity.bidsLabel')}</Meta>
                <Text style={styles.activityMetaValue} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{item.bidCount}</Text>
              </View>
            )}
            {/* No "Result: Won" column here. The state row above already carries the outcome with
                an icon, a colour and the same word; a second column repeating it is a restated
                label, and it is the first thing to collide with the Time column at large text. */}
            {item.bidState === 'outbid' && (
              <AnimatedPressable
                style={styles.bidAgainBtn}
                onPress={() => navigation.navigate('AuctionDetail', {
                  auctionId: item.auctionId,
                  openBidSheet: true })}
                accessibilityRole="button"
                accessibilityLabel={t('auction.activity.a11yBidAgain', { title: item.title })}
              >
                <AppIcon concept="trending" variant="filled" size="micro" color="textInverse" decorative />
                {/* The button says the standing's own next action — the same catalogue
                    entry (`presentation.action.bidAgain`) the detail dock resolves for
                    this state — instead of a second private spelling of it. */}
                <Text style={styles.bidAgainText} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>{stateInfo.nextAction}</Text>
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

      <TradeHeader title={t('auction.activity.title')} onBack={() => navigation.goBack()} />

      {/* State rail — separated bid filters and watching */}
      <ScrollView
        horizontal
        style={styles.stateRail}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.stateRailContent}
      >
          {/* One map for all four tabs. Watching stays a separate constant because
              its data source differs (watchlist read, no bid ledger), but the tab
              control itself is one primitive — a second copy-pasted block was a
              second press grammar waiting to drift from this one. */}
          {[...BID_FILTERS, WATCHING_FILTER].map((value) => (
            <AnimatedPressable
              key={value}
              style={[styles.stateRailTab, filter === value && styles.stateRailTabActive]}
              onPress={() => { haptics.selection(); setFilter(value); }}
              accessibilityRole="button"
              accessibilityLabel={filterTabs[value].accessibilityLabel}
              accessibilityState={{ selected: filter === value }}
            >
              <Text style={[styles.stateRailText, filter === value && styles.stateRailTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                {filterTabs[value].label}
              </Text>
            </AnimatedPressable>
          ))}
          {/* Ending-soonest sort toggle — integrated into filter rail */}
          {filter === 'active' && items.length > 1 && (
            <>
              {/* AnimatedPressable like the tabs it sits among — the rail is one
                  press grammar; a bare Pressable chip was the one control here
                  without the rail's press response. */}
              <AnimatedPressable
                style={[styles.stateRailTab, styles.sortChip, endingSoonest && styles.stateRailTabActive]}
                onPress={() => { haptics.selection(); setEndingSoonest((v) => !v); }}
                // A toggle is a switch: VoiceOver ignores `checked` on a
                // button, so the sort state was silent. The label is the setting's
                // own name — the same words the chip draws — and the checked state
                // carries on/off. A hint restating the label is a third telling.
                accessibilityRole="switch"
                accessibilityLabel={sortSoonestLabel}
                accessibilityState={{ checked: endingSoonest }}
              >
                <AppIcon concept="pending" size="xs" color={endingSoonest ? 'textPrimary' : 'textMuted'} decorative />
                <Text style={[styles.stateRailText, endingSoonest && styles.stateRailTextActive]} maxFontSizeMultiplier={MAX_FONT_SCALE.content}>
                  {sortSoonestLabel}
                </Text>
              </AnimatedPressable>
            </>
          )}
        </ScrollView>

      {/* ── Status band — one notice at a time ──
          A failed background refresh (pull-to-refresh, focus refetch) never
          replaces the retained rows: they stay and the inline notice names the
          failure (fetchItems' refreshFailed channel — the useWalletData
          split). While the notice stands it owns this band, so the passive
          offline banner is not stacked beneath it. */}
      {refreshFailed ? (
        <SyncRetryBanner
          message={t('auction.activity.refreshFailed')}
          onRetry={() => void handleRefresh()}
          retryLabel={t('common:buttons.retry')}
          telemetryContext="my_bids_window_sync"
        />
      ) : isOffline && sortedItems.length > 0 ? (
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
            /* Row-shaped skeleton — the ledger's own silhouette (media slot +
               title line + meta line), not three full-width bars. The loading→
               final geometry shift is the one this screen used to bake in: every
               title arrived ~70pt further right when the data landed. */
            <View style={styles.loadingWrap} accessibilityRole="progressbar">
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.skeletonRow}>
                  <PremiumSkeletonTile width={ACTIVITY_THUMB} height={ACTIVITY_THUMB} borderRadius={Radius.md} style={styles.skeletonThumb} />
                  <View style={styles.skeletonCopy}>
                    <PremiumSkeletonTile width="65%" height={TypographyV2.body.lineHeight} borderRadius={Radius.sm} />
                    <PremiumSkeletonTile width="40%" height={TypographyV2.meta.lineHeight} borderRadius={Radius.sm} />
                  </View>
                </View>
              ))}
            </View>
          ) : error ? (
            <EmptyState
              icon="cloud-offline-outline"
              title={isOffline ? t('stateCopy:variants.offline.headline') : t('auction.activity.unavailableTitle')}
              subtitle={isOffline ? t('stateCopy:variants.offline.body') : t('auction.activity.unavailableBody')}
              ctaLabel={t('common:buttons.retry')}
              onCtaPress={() => { setError(false); setLoading(true); void fetchItems(filter); }}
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
    width: ACTIVITY_THUMB,
    height: ACTIVITY_THUMB,
    borderRadius: Radius.md },
  activityImageContainer: {
    width: ACTIVITY_THUMB,
    height: ACTIVITY_THUMB,
    borderRadius: Radius.md },
  activityImagePlaceholder: {
    width: ACTIVITY_THUMB,
    height: ACTIVITY_THUMB,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center' },
  // Loading skeleton — the row's own silhouette (media slot + two copy lines).
  // The 16pt image-to-copy gap matches the live row exactly: its gap (Space.sm)
  // plus the image wrap's marginRight (Space.sm).
  skeletonRow: {
    flexDirection: 'row',
    paddingVertical: Space.sm,
    gap: Space.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  skeletonThumb: {
    marginRight: Space.sm },
  skeletonCopy: {
    flex: 1,
    justifyContent: 'center',
    gap: Space.sm },
  activityBody: {
    flex: 1,
    justifyContent: 'space-between' },
  activityTitle: {
    fontSize: TypographyV2.body.size,
    marginBottom: Space.xs },
  activityStateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    // A standing and the condition on it are two short phrases at normal sizes; at accessibility text
    // sizes they are two long ones, and clipping the reserve reading off the end would drop the only
    // part of the row that says the lot may not sell.
    flexWrap: 'wrap',
    gap: Space.xs,
    marginBottom: Space.xsSm },
  activityState: {
    fontSize: TypographyV2.meta.size,
    fontWeight: '600',
    fontFamily: TypographyV2.meta.fontFamily },
  activityReserveNote: {
    // Same size as the standing, one step down in weight and colour: it reads with the chip and never
    // competes with it.
    fontSize: TypographyV2.meta.size,
    color: colors.textMuted,
    fontFamily: TypographyV2.meta.fontFamily,
    marginLeft: Space.xxs },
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
