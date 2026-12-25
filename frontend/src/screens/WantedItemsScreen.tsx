import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { Image as ExpoImage } from 'expo-image';
import { useAppTheme } from '../theme/ThemeContext';
import { Space, Radius, HitSlop } from '../theme/designTokens';
import { useHaptic } from '../hooks/useHaptic';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AppButton } from '../components/ui/AppButton';
import { useStore } from '../store/useStore';
import { useAppTranslation } from '../i18n/useAppTranslation';
import {
  fetchWantedItems,
  createWantedItem,
  fetchMyWantedItems,
  withdrawWantedItem,
  fetchWantedMatches,
  fetchMyWantedResponses,
  fetchWantedOffers,
  replyToWantedItem,
  setWantedItemStatus,
  type WantedItem,
  type WantedResponse,
  type WantedMatch,
  type WantedOffer,
} from '../services/wantedItemsApi';

type NavT = NativeStackNavigationProp<RootStackParamList>;
// Side-effect import: initializes i18next so the screen mounts cleanly outside
// the app shell (tests, previews), same convention as the other screens.
import '../i18n/i18n';

function gbp(value: number): string {
  return `£${value.toFixed(2)}`;
}

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(then).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/** The quiet structured-hint line — brand · category · size · budget. Only the
 *  facts the buyer actually gave; an empty hint line simply doesn't render. */
function hintLine(item: WantedItem): string {
  const parts: string[] = [];
  if (item.brand) parts.push(item.brand);
  if (item.category) parts.push(item.category);
  if (item.size) parts.push(`Size ${item.size}`);
  if (item.maxPriceGbp != null) parts.push(`up to ${gbp(item.maxPriceGbp)}`);
  return parts.join(' · ');
}

type BoardState = 'loading' | 'ready' | 'error';

/**
 * "In Search Of" — the demand board (migration 421). A buyer posts what they
 * are hunting for; the community's demand becomes a public board and, for
 * sellers with the thing, a matching signal. The board is anonymous (a demand
 * board, never a social feed). Reads fail closed to an honest empty/error
 * state; nothing is fabricated.
 */
export default function WantedItemsScreen() {
  const navigation = useNavigation<NavT>();
  const route = useRoute<RouteProp<RootStackParamList, 'WantedItems'>>();
  // The request a wanted_item_match push is about — spotlighted in the
  // matches section so the seller lands on the exact request, not one row
  // among many. Absent for every other entry point (profile rail, palette).
  const highlightWantedItemId = route.params?.highlightWantedItemId;
  const haptic = useHaptic();
  const { t: tt } = useAppTranslation('wantedItems');
  const { colors } = useAppTheme();
  const currentUser = useStore((state) => state.currentUser);
  const signedIn = currentUser != null;

  const [board, setBoard] = useState<{ items: WantedItem[]; nextCursor: string | null } | null>(null);
  const [boardState, setBoardState] = useState<BoardState>('loading');
  const [loadingMore, setLoadingMore] = useState(false);

  const [myItems, setMyItems] = useState<WantedItem[] | null>(null);
  const [matches, setMatches] = useState<WantedMatch[] | null>(null);
  const [myReplies, setMyReplies] = useState<WantedResponse[] | null>(null);
  // Buyer-side offer inbox: lazily fetched per open request, keyed by request id.
  const [offersItemId, setOffersItemId] = useState<string | null>(null);
  const [offersByItem, setOffersByItem] = useState<Record<string, WantedOffer[] | null>>({});
  const [offersLoading, setOffersLoading] = useState(false);
  const [statusUpdatingId, setStatusUpdatingId] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [size, setSize] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [withdrawingId, setWithdrawingId] = useState<string | null>(null);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [repliedIds, setRepliedIds] = useState<Set<string>>(new Set());
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyErrorId, setReplyErrorId] = useState<string | null>(null);

  const styles = useMemo(() => createStyles(colors), [colors]);

  const loadBoard = useCallback(async (cursor?: string | null) => {
    const isAppend = Boolean(cursor);
    if (isAppend) setLoadingMore(true);
    const result = await fetchWantedItems(cursor ? { cursor } : undefined);
    if (!result) {
      setBoardState((prev) => (prev === 'ready' ? 'ready' : 'error'));
      if (isAppend) setLoadingMore(false);
      return;
    }
    setBoard((prev) =>
      prev && isAppend
        ? { items: [...prev.items, ...result.items], nextCursor: result.nextCursor }
        : result,
    );
    setBoardState('ready');
    setLoadingMore(false);
  }, []);

  useEffect(() => {
    void loadBoard(null);
  }, [loadBoard]);

  useEffect(() => {
    if (!signedIn) {
      setMyItems(null);
      setMatches(null);
      setMyReplies(null);
      return;
    }
    let alive = true;
    void (async () => {
      const [mine, matchResult, replies] = await Promise.all([
        fetchMyWantedItems(),
        fetchWantedMatches(),
        fetchMyWantedResponses(),
      ]);
      if (!alive) return;
      setMyItems(mine ?? []);
      setMatches(matchResult ?? []);
      setMyReplies(replies ?? []);
      // Seed the durable "Sent" state from the wire — a seller who already
      // answered a request sees it as replied across sessions, not just locally.
      setRepliedIds(new Set((matchResult ?? []).filter((m) => m.replied).map((m) => m.id)));
    })();
    return () => {
      alive = false;
    };
  }, [signedIn, currentUser?.id]);

  const handlePost = useCallback(async () => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setPostError(tt('composer.tooShort'));
      return;
    }
    setPosting(true);
    setPostError(null);
    try {
      const maxPriceNum = maxPrice.trim() === '' ? undefined : Number(maxPrice);
      const created = await createWantedItem({
        query: trimmed,
        category: category.trim() || undefined,
        brand: brand.trim() || undefined,
        size: size.trim() || undefined,
        maxPriceGbp: maxPriceNum != null && Number.isFinite(maxPriceNum) ? maxPriceNum : undefined,
      });
      setBoard((prev) =>
        prev ? { ...prev, items: [created, ...prev.items] } : { items: [created], nextCursor: null },
      );
      setMyItems((prev) => (prev ? [created, ...prev] : [created]));
      setQuery('');
      setCategory('');
      setBrand('');
      setSize('');
      setMaxPrice('');
      setShowDetails(false);
    } catch (error) {
      setPostError(error instanceof Error ? error.message : tt('composer.postError'));
    } finally {
      setPosting(false);
    }
  }, [query, category, brand, size, maxPrice, tt]);

  const handleWithdraw = useCallback(async (id: string) => {
    setWithdrawingId(id);
    const ok = await withdrawWantedItem(id);
    setWithdrawingId(null);
    if (!ok) return;
    setMyItems((prev) =>
      prev ? prev.map((item) => (item.id === id ? { ...item, status: 'withdrawn' as const } : item)) : prev,
    );
    setBoard((prev) => (prev ? { ...prev, items: prev.items.filter((item) => item.id !== id) } : prev));
  }, []);

  const handleReply = useCallback(async (match: WantedMatch) => {
    const listing = match.matchedListings[0];
    if (!listing) return;
    setReplyingId(match.id);
    setReplyError(null);
    setReplyErrorId(null);
    try {
      await replyToWantedItem(match.id, listing.listingId);
      setRepliedIds((prev) => {
        const next = new Set(prev);
        next.add(match.id);
        return next;
      });
    } catch (error) {
      setReplyError(error instanceof Error ? error.message : tt('matches.replyError'));
      setReplyErrorId(match.id);
    } finally {
      setReplyingId(null);
    }
  }, [tt]);

  // Buyer-side: open/close the offer inbox for one of the caller's requests.
  // Lazy fetch — offers are only read when the buyer asks to see them.
  const toggleOffers = useCallback(async (itemId: string) => {
    if (offersItemId === itemId) {
      setOffersItemId(null);
      return;
    }
    setOffersItemId(itemId);
    if (offersByItem[itemId] == null && !offersLoading) {
      setOffersLoading(true);
      const offers = await fetchWantedOffers(itemId);
      setOffersByItem((prev) => ({ ...prev, [itemId]: offers ?? [] }));
      setOffersLoading(false);
    }
  }, [offersItemId, offersByItem, offersLoading]);

  // Buyer closes (or reopens) the loop: fulfilled leaves the public board,
  // reopen puts it back. A failed write leaves the row exactly as it was.
  const handleStatus = useCallback(async (item: WantedItem, status: 'open' | 'fulfilled') => {
    setStatusUpdatingId(item.id);
    const ok = await setWantedItemStatus(item.id, status);
    setStatusUpdatingId(null);
    if (!ok) return;
    setMyItems((prev) =>
      prev ? prev.map((i) => (i.id === item.id ? { ...i, status } : i)) : prev,
    );
    if (status === 'fulfilled' && offersItemId === item.id) setOffersItemId(null);
  }, [offersItemId]);

  const openItems = board?.items ?? [];

  const sectionTitle: TextStyle = { fontSize: 15, fontWeight: '600', color: colors.textPrimary };
  const bodyText: TextStyle = { fontSize: 15, color: colors.textSecondary, lineHeight: 21 };
  const quietText: TextStyle = { fontSize: 13, color: colors.textMuted };

  return (
    <FlagshipScreen
      scrollEnabled={false}
      header={
        <FlagshipHeader
          title={tt('title')}
          subtitle={tt('subtitle')}
          onBack={() => navigation.goBack()}
        />
      }
    >
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Composer — one deliberate action. Signed-out viewers see the honest
            note, never a form that would 401 on submit. */}
        {signedIn ? (
          <View style={styles.composer}>
            <Text style={styles.composerLabel}>{tt('composer.label')}</Text>
            <TextInput
              value={query}
              onChangeText={setQuery}
              maxLength={120}
              placeholder={tt('composer.placeholder')}
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              returnKeyType="done"
              onSubmitEditing={() => void handlePost()}
            />
            <Pressable
              onPress={() => setShowDetails((prev) => !prev)}
              accessibilityRole="button"
              style={styles.detailsToggle}
              hitSlop={HitSlop.around(20)}
            >
              <Text style={[quietText, { color: colors.brand }]}>
                {showDetails ? tt('composer.hideDetails') : tt('composer.addDetails')}
              </Text>
            </Pressable>
            {showDetails ? (
              <View style={styles.detailsGrid}>
                <TextInput
                  value={brand}
                  onChangeText={setBrand}
                  maxLength={80}
                  placeholder={tt('composer.brand')}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel={tt('composer.brand')}
                />
                <TextInput
                  value={category}
                  onChangeText={setCategory}
                  maxLength={80}
                  placeholder={tt('composer.category')}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel={tt('composer.category')}
                />
                <TextInput
                  value={size}
                  onChangeText={setSize}
                  maxLength={40}
                  placeholder={tt('composer.size')}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  accessibilityLabel={tt('composer.size')}
                />
                <TextInput
                  value={maxPrice}
                  onChangeText={setMaxPrice}
                  maxLength={10}
                  placeholder={tt('composer.maxPrice')}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                  keyboardType="decimal-pad"
                  accessibilityLabel={tt('composer.maxPriceA11y')}
                />
              </View>
            ) : null}
            {postError ? (
              <Text style={[quietText, { color: colors.danger }]} accessibilityRole="alert">
                {postError}
              </Text>
            ) : null}
            <AppButton
              title={posting ? tt('composer.posting') : tt('composer.post')}
              onPress={() => void handlePost()}
              disabled={posting || query.trim().length < 2}
              loading={posting}
              variant="primary"
              size="md"
            />
          </View>
        ) : (
          <View style={styles.guestNote}>
            <Text style={bodyText}>{tt('guestNote')}</Text>
          </View>
        )}

        {/* The board — the dominant object. */}
        <View style={styles.section}>
          <Text style={sectionTitle}>{tt('board.heading')}</Text>

          {boardState === 'loading' ? (
            <View style={styles.loadingWrap} aria-busy>
              <ActivityIndicator color={colors.brand} />
            </View>
          ) : null}

          {boardState === 'error' ? (
            <View style={styles.emptyCard}>
              <Text style={bodyText}>{tt('board.error')}</Text>
              <Pressable
                onPress={() => {
                  setBoardState('loading');
                  void loadBoard(null);
                }}
                accessibilityRole="button"
                hitSlop={HitSlop.around(20)}
                style={styles.retry}
              >
                <Text style={[quietText, { color: colors.brand, fontWeight: '600' }]}>{tt('board.retry')}</Text>
              </Pressable>
            </View>
          ) : null}

          {boardState === 'ready' && openItems.length === 0 ? (
            <View style={styles.emptyCard}>
              <Text style={bodyText}>{tt('board.empty')}</Text>
            </View>
          ) : null}

          {boardState === 'ready' && openItems.length > 0
            ? openItems.map((item) => {
                const hints = hintLine(item);
                return (
                  <View key={item.id} style={styles.card}>
                    <Text style={styles.cardQuery}>{item.query}</Text>
                    {hints ? <Text style={styles.cardHints} numberOfLines={1}>{hints}</Text> : null}
                    <Text style={styles.cardTime}>{timeAgo(item.createdAt)}</Text>
                  </View>
                );
              })
            : null}

          {board?.nextCursor && boardState === 'ready' ? (
            <AppButton
              title={loadingMore ? tt('board.loadingMore') : tt('board.loadMore')}
              onPress={() => void loadBoard(board.nextCursor)}
              disabled={loadingMore}
              loading={loadingMore}
              variant="secondary"
              size="md"
            />
          ) : null}
        </View>

        {/* Your requests + the seller match — signed-in only. */}
        {signedIn ? (
          <View style={styles.section}>
            <Text style={sectionTitle}>{tt('mine.heading')}</Text>
            {myItems == null ? (
              <Text style={quietText}>{tt('board.loading')}</Text>
            ) : myItems.length === 0 ? (
              <Text style={quietText}>{tt('mine.empty')}</Text>
            ) : (
              myItems.map((item) => {
                const offersOpen = offersItemId === item.id;
                const offers = offersByItem[item.id];
                return (
                  <View key={item.id}>
                    <View style={styles.rowItem}>
                      <View style={styles.rowItemText}>
                        <Text style={styles.rowQuery} numberOfLines={1}>{item.query}</Text>
                        <Text style={quietText}>
                          {item.status === 'open'
                            ? `${tt('mine.open')} · ${timeAgo(item.createdAt)}${item.offerCount && item.offerCount > 0 ? ` · ${tt('mine.offerCount', { count: item.offerCount })}` : ''}`
                            : item.status === 'fulfilled'
                              ? tt('mine.fulfilled')
                              : tt('mine.withdrawn')}
                        </Text>
                      </View>
                      {item.status === 'open' ? (
                        <View style={styles.rowActions}>
                          <Pressable
                            onPress={() => void toggleOffers(item.id)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: offersOpen }}
                            accessibilityLabel={offersOpen ? tt('a11y.hideOffers', { query: item.query }) : tt('a11y.viewOffers', { query: item.query })}
                            hitSlop={HitSlop.around(20)}
                            style={styles.withdraw}
                          >
                            <Text style={[quietText, { color: colors.textSecondary }]}>
                              {offersOpen ? tt('mine.hideOffers') : tt('mine.offers')}
                            </Text>
                          </Pressable>
                          <Pressable
                            onPress={() => void handleWithdraw(item.id)}
                            disabled={withdrawingId === item.id}
                            accessibilityRole="button"
                            accessibilityLabel={tt('a11y.withdraw', { query: item.query })}
                            hitSlop={HitSlop.around(20)}
                            style={styles.withdraw}
                          >
                            <Text style={[quietText, { color: withdrawingId === item.id ? colors.textMuted : colors.textSecondary }]}>
                              {withdrawingId === item.id ? tt('mine.removing') : tt('mine.withdraw')}
                            </Text>
                          </Pressable>
                        </View>
                      ) : item.status === 'fulfilled' ? (
                        <Pressable
                          onPress={() => void handleStatus(item, 'open')}
                          disabled={statusUpdatingId === item.id}
                          accessibilityRole="button"
                          accessibilityLabel={tt('a11y.reopen', { query: item.query })}
                          hitSlop={HitSlop.around(20)}
                          style={styles.withdraw}
                        >
                          <Text style={[quietText, { color: statusUpdatingId === item.id ? colors.textMuted : colors.textSecondary }]}>
                            {statusUpdatingId === item.id ? tt('mine.saving') : tt('mine.reopen')}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                    {offersOpen ? (
                      <>
                        {offers == null ? (
                          <Text style={quietText}>
                            {offersLoading ? tt('mine.offersLoading') : tt('mine.offersError')}
                          </Text>
                        ) : offers.length === 0 ? (
                          <Text style={quietText}>{tt('mine.offersEmpty')}</Text>
                        ) : (
                          offers.map((offer) => (
                            <Pressable
                              key={offer.listingId}
                              onPress={() => {
                                haptic.light();
                                navigation.navigate('ItemDetail', { itemId: offer.listingId });
                              }}
                              accessibilityRole="button"
                              accessibilityLabel={tt('a11y.viewOffer', { title: offer.title, username: offer.sellerUsername, price: offer.priceGbp.toFixed(2) })}
                              style={styles.offerRow}
                            >
                              {offer.imageUrl ? (
                                <ExpoImage
                                  source={{ uri: offer.imageUrl }}
                                  style={styles.offerThumb}
                                  contentFit="cover"
                                  transition={150}
                                />
                              ) : null}
                              <View style={styles.rowItemText}>
                                <Text style={styles.rowQuery} numberOfLines={1}>{offer.title}</Text>
                                <Text style={quietText} numberOfLines={1}>
                                  £{offer.priceGbp.toFixed(2)} · @{offer.sellerUsername}
                                </Text>
                              </View>
                            </Pressable>
                          ))
                        )}
                        {item.status === 'open' ? (
                          <Pressable
                            onPress={() => {
                              haptic.light();
                              void handleStatus(item, 'fulfilled');
                            }}
                            disabled={statusUpdatingId === item.id}
                            accessibilityRole="button"
                            accessibilityLabel={tt('a11y.markFulfilled', { query: item.query })}
                            hitSlop={HitSlop.around(Space.xlXxl)}
                            style={styles.panelAction}
                          >
                            <Text style={[quietText, { color: statusUpdatingId === item.id ? colors.textMuted : colors.textPrimary, fontWeight: '500' }]}>
                              {statusUpdatingId === item.id ? tt('mine.saving') : tt('mine.markFulfilled')}
                            </Text>
                          </Pressable>
                        ) : null}
                      </>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {signedIn ? (
          <View style={styles.section}>
            <Text style={sectionTitle}>{tt('matches.heading')}</Text>
            {matches == null ? (
              <Text style={quietText}>{tt('board.loading')}</Text>
            ) : matches.length === 0 ? (
              <Text style={quietText}>{tt('matches.empty')}</Text>
            ) : (
              matches.map((match) => (
                <View
                  key={match.id}
                  style={
                    highlightWantedItemId === match.id
                      ? [styles.rowItem, styles.highlightedMatch]
                      : styles.rowItem
                  }
                >
                    <View style={styles.rowItemText}>
                      <Text style={styles.rowQuery}>{match.query}</Text>
                      {match.matchedListings.length > 0 ? (
                        <Text style={quietText} numberOfLines={2}>
                          {match.matchedListings.length === 1
                            ? tt('matches.matchedOne')
                            : tt('matches.matchedOther', { count: match.matchedListings.length })}
                          : {match.matchedListings
                              .slice(0, 2)
                              .map((listing) => listing.title)
                              .join(', ')}
                          {match.matchedListings.length > 2 ? '…' : ''}
                        </Text>
                      ) : null}
                    </View>
                    {match.matchedListings.length > 0 ? (
                      <AppButton
                        title={
                          replyingId === match.id
                            ? tt('matches.sending')
                            : repliedIds.has(match.id)
                              ? tt('matches.sent')
                              : tt('matches.reply')
                        }
                        onPress={() => void handleReply(match)}
                        disabled={replyingId === match.id || repliedIds.has(match.id)}
                        loading={replyingId === match.id}
                        variant="secondary"
                        size="sm"
                      />
                    ) : null}
                  {replyError && replyErrorId === match.id ? (
                    <Text style={[quietText, { color: colors.danger }]} accessibilityRole="alert">
                      {replyError}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* My replies — the durable record of requests the seller answered. */}
        {signedIn ? (
          <View style={styles.section}>
            <Text style={sectionTitle}>{tt('replies.heading')}</Text>
            {myReplies == null ? (
              <Text style={quietText}>{tt('board.loading')}</Text>
            ) : myReplies.length === 0 ? (
              <Text style={quietText}>{tt('replies.empty')}</Text>
            ) : (
              myReplies.map((reply) => (
                <View key={reply.wantedItemId} style={styles.rowItem}>
                  <View style={styles.rowItemText}>
                    <Text style={styles.rowQuery} numberOfLines={1}>{reply.query}</Text>
                    <Text style={quietText} numberOfLines={1}>
                      {tt('replies.offered', { title: reply.listingTitle ?? tt('replies.aListing') })}
                      {reply.requestStatus !== 'open'
                        ? ` · ${reply.requestStatus === 'fulfilled' ? tt('mine.fulfilled') : tt('mine.withdrawn')}`
                        : ''}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>
    </FlagshipScreen>
  );
}

function createStyles(colors: ReturnType<typeof useAppTheme>['colors']) {
  return StyleSheet.create({
    scroll: { flex: 1 },
    content: { paddingHorizontal: Space.md, paddingTop: Space.sm, paddingBottom: Space.xxl, gap: Space.lg },
    composer: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      padding: Space.md,
      gap: Space.smPlus,
    },
    composerLabel: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },
    input: {
      borderRadius: Radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.background,
      color: colors.textPrimary,
      fontSize: 15,
      paddingHorizontal: Space.smMd,
      paddingVertical: Space.smPlus,
    },
    detailsToggle: { alignSelf: 'flex-start' },
    detailsGrid: { gap: Space.smPlus },
    guestNote: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.md,
    },
    section: { gap: Space.smPlus },
    loadingWrap: { paddingVertical: Space.lg, alignItems: 'center' },
    emptyCard: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.md,
      gap: Space.sm,
    },
    retry: { alignSelf: 'flex-start' },
    card: {
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      padding: Space.md,
      gap: Space.xsSm,
    },
    cardQuery: { fontSize: 15, fontWeight: '500', color: colors.textPrimary, lineHeight: 21 },
    cardHints: { fontSize: 13, color: colors.textMuted },
    cardTime: { fontSize: 13, color: colors.textMuted },
    rowItem: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Space.smMd,
      paddingVertical: Space.smMd,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    rowItemText: { flex: 1, gap: Space.xxs },
    rowQuery: { fontSize: 15, color: colors.textPrimary },
    withdraw: { alignSelf: 'center' },
    rowActions: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
    // The request a demand-push notification is about — a restrained brand
    // tint + hairline so the seller's eye lands on it without a card chrome
    // stack (the row keeps its hairline separator; this only tints).
    highlightedMatch: { backgroundColor: colors.brandSubtle },
    offerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.smMd,
      paddingVertical: Space.smPlus,
      paddingLeft: Space.smMd,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    // 40×40 is a fixed media dimension (out of the spacing scale's scope);
    // the corner reads the same rung the input uses.
    offerThumb: { width: 40, height: 40, borderRadius: Radius.md, backgroundColor: colors.surfaceAlt },
    panelAction: { paddingVertical: Space.smPlus, alignSelf: 'flex-start' },
  });
}