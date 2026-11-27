/**
 * LiveShoppingHomeScreen — live commerce discovery.
 *
 * Flat canvas + hairlines + type hierarchy. Session media is the object;
 * text lives on the canvas below it. Every element renders only data the
 * session contract carries — viewer counts, watcher counts and bids render
 * only when the backend reports them (see components/live/SessionCards).
 *
 * The directory is a single virtualised FlashList of heterogeneous rows:
 * the category strip, the live rail, upcoming rows and the replay rail are
 * cells of one windowed list, and the rails themselves are horizontal
 * FlashLists — 150+ mixed sessions mount only the visible window.
 *
 * Pagination is keyset-based: the server walks a stable
 * live → upcoming → ended ordering and returns an opaque `nextCursor`.
 * Pages dedupe by session id and a failed append keeps the loaded items
 * and cursor — nothing loaded is ever dropped on a retry error.
 *
 * Category filtering is a server contract (`?category=` matches every lot
 * the session has scheduled, not just the first page worth of rows). The
 * strip lists the categories actually observed in loaded sessions — when
 * the backend contract carries no categories the strip is hidden rather
 * than rendered as a dead control.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
   } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList, type ListRenderItem } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, Radius, Stroke, Control } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { HorizontalRail } from '../components/HorizontalRail';
import { OfflineBanner } from '../components/OfflineBanner';
import { CommerceDetailUnavailableInline } from '../components/commerce/detail';
import { ListPaginationFooter, type ListPaginationFooterState } from '../components/ListPaginationFooter';
import {
  FlagshipScreen,
  FlagshipHeader,
  FlagshipState,
  SkeletonBlock,
  SkeletonTextLine } from '../components/flagship';
import {
  LiveSessionCard,
  UpcomingSessionRow,
  ReplaySessionCard,
  LIVE_CARD_WIDTH,
  UPCOMING_THUMB_SIZE } from '../components/live/SessionCards';
import { useHaptic } from '../hooks/useHaptic';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import {
  fetchLiveSessions,
  type LiveSession } from '../services/liveShoppingApi';
import {
  remindBroadcastSession,
  unremindBroadcastSession,
  persistLocalReminder,
  LiveRemindersUnavailableError } from '../services/liveBroadcastApi';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { ListPrefetch } from '../constants/listPrefetch';

type NavT = NativeStackNavigationProp<RootStackParamList>;

const ALL_CATEGORY = 'All';
const DIRECTORY_PAGE_SIZE = 50;

// ── Virtualised directory rows ──
// One flat row model for the whole directory: section rails are single
// cells (their inner lists are horizontal FlashLists) while upcoming
// sessions virtualise individually.
type LiveDirectoryRow =
  | { kind: 'refreshError' }
  | { kind: 'categories' }
  | { kind: 'liveSection' }
  | { kind: 'upcomingHeader' }
  | { kind: 'upcoming'; session: LiveSession }
  | { kind: 'replayHeader' }
  | { kind: 'replayRail' };

// ── Category tab (flat underline strip — text, not pills) ────────────────────
const CategoryTab = React.memo(function CategoryTab({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <AnimatedPressable
      style={styles.categoryTab}
      onPress={onPress}
      hapticFeedback="selection"
      scaleValue={0.97}
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={`${label} category${selected ? ', selected' : ''}`}
    >
      <Text
        style={[
          styles.categoryTabText,
          { color: selected ? colors.textPrimary : colors.textMuted },
        ]}
      >
        {label}
      </Text>
      <View
        style={[
          styles.categoryTabRule,
          { backgroundColor: selected ? colors.brand : 'transparent' },
        ]}
      />
    </AnimatedPressable>
  );
});

// ── Section header — title + count, type hierarchy only ──────────────────────
function SectionHeader({ title, meta }: { title: string; meta?: string }) {
  const styles = useSectionStyles();
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
      {meta ? <Text style={styles.sectionMeta}>{meta}</Text> : null}
    </View>
  );
}

function useSectionStyles() {
  const { colors } = useAppTheme();
  return React.useMemo(
    () =>
      StyleSheet.create({
        sectionHeader: {
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          paddingHorizontal: Space.md,
          marginBottom: Space.sm },
        sectionTitle: {
          fontSize: TypographyV2.sectionTitle.size,
          fontFamily: TypographyV2.sectionTitle.fontFamily,
          letterSpacing: TypographyV2.sectionTitle.letterSpacing,
          color: colors.textPrimary },
        sectionMeta: {
          fontSize: TypographyV2.meta.size,
          fontFamily: TypographyV2.meta.fontFamily,
          color: colors.textMuted,
          fontVariant: ['tabular-nums'] } }),
    [colors],
  );
}

// ── Loading skeleton — matches the final layout geometry ─────────────────────
function LiveHomeSkeleton() {
  const { colors } = useAppTheme();
  return (
    <View style={{ gap: Space.lg, paddingTop: Space.md }}>
      <View style={{ flexDirection: 'row', paddingHorizontal: Space.md, gap: Space.md }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <View key={`live-skel-${i}`} style={{ width: LIVE_CARD_WIDTH }}>
            <SkeletonBlock width={LIVE_CARD_WIDTH} height={220} radius={Radius.lg} />
            <View style={{ paddingTop: Space.sm, gap: Space.xs }}>
              <SkeletonTextLine width="60%" height={12} />
              <SkeletonTextLine width="90%" height={16} />
            </View>
          </View>
        ))}
      </View>
      <View style={{ paddingHorizontal: Space.md }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <View
            key={`upcoming-skel-${i}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: Space.sm,
              paddingVertical: Space.sm,
              borderBottomWidth: StyleSheet.hairlineWidth,
              borderBottomColor: colors.border }}
          >
            <SkeletonBlock width={UPCOMING_THUMB_SIZE} height={UPCOMING_THUMB_SIZE} radius={Radius.md} />
            <View style={{ flex: 1, gap: Space.xs }}>
              <SkeletonTextLine width="40%" height={11} />
              <SkeletonTextLine width="80%" height={16} />
              <SkeletonTextLine width="55%" height={11} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/** Append `incoming` to `existing` dropping any session id already loaded —
 *  the merged list can overlap across pages when the underlying ordering
 *  shifted between requests. */
function mergeSessionPages(
  existing: LiveSession[],
  incoming: LiveSession[],
): LiveSession[] {
  const seenIds = new Set(existing.map((s) => s.id));
  const fresh = incoming.filter((s) => !seenIds.has(s.id));
  return fresh.length > 0 ? [...existing, ...fresh] : existing;
}

// ── Main screen ──
export default function LiveShoppingHomeScreen() {
  const { colors } = useAppTheme();
  const styles = useStyles();
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('liveShopping');

  // "Go live" affordance — session creation requires the seller role
  // (POST /streaming/sessions 403s otherwise), so the header action renders
  // only when the signed-in user can actually start a broadcast. Sellers
  // with no active listings still enter — the setup phase owns the
  // empty-listings state.
  const userRole = useStore((s) => s.currentUser?.role);
  const canGoLive = userRole === 'seller' || userRole === 'admin';

  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORY);
  // Keyset cursor for the next page — null means the directory is exhausted.
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  // Categories accumulate across every page/first-load — the strip must not
  // shrink when a category filter narrows the returned set.
  const [categories, setCategories] = useState<string[]>([ALL_CATEGORY]);
  // Reminder state — the affordance hides itself when the backend reports
  // the remind endpoints don't exist (404 → LiveRemindersUnavailableError).
  const [remindAvailable, setRemindAvailable] = useState(true);
  const [remindPendingIds, setRemindPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [remindErrors, setRemindErrors] = useState<Record<string, string>>({});

  // ── Request identity (FRESH-02) ──
  // Monotonic epoch bumped on every first-page load — mount, pull-to-refresh,
  // category changes and handleRetry can overlap. A stale load's writes must
  // never overwrite fresher state, and its finally must not clear the pending
  // flags while a newer load is still running. Appends attach to the current
  // epoch — a refresh that lands mid-append discards the stale page.
  const loadEpochRef = useRef(0);

  const activeCategory = selectedCategory === ALL_CATEGORY ? undefined : selectedCategory;

  const mergeCategories = useCallback((list: LiveSession[]) => {
    setCategories((prev) => {
      const seen = new Set(prev);
      let changed = false;
      for (const session of list) {
        if (session.category && session.category !== ALL_CATEGORY && !seen.has(session.category)) {
          seen.add(session.category);
          changed = true;
        }
      }
      if (!changed) return prev;
      return [
        ALL_CATEGORY,
        ...Array.from(seen).filter((c) => c !== ALL_CATEGORY).sort(),
      ];
    });
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    const epoch = ++loadEpochRef.current;
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    setLoadMoreError(null);
    try {
      const result = await fetchLiveSessions({
        category: activeCategory,
        limit: DIRECTORY_PAGE_SIZE,
      });
      if (epoch !== loadEpochRef.current) return;
      setSessions(result.sessions);
      setNextCursor(result.cursor);
      setHasLoaded(true);
      mergeCategories(result.sessions);
    } catch (e) {
      if (epoch !== loadEpochRef.current) return;
      setError(e instanceof Error ? e.message : t('error.loadFailed'));
    } finally {
      if (epoch === loadEpochRef.current) {
        setLoading(false);
        setRefreshing(false);
        // A fresh first-page load supersedes any in-flight append — the
        // superseded loadMore's own finally skips its clear on epoch
        // mismatch, so this load must release the flag or pagination wedges.
        setLoadingMore(false);
      }
    }
  }, [activeCategory, mergeCategories, t]);

  useEffect(() => {
    void load();
  }, [load]);

  // Append the next keyset page. A failed append preserves the loaded
  // items AND the cursor — the footer surfaces a retry instead of the
  // list silently losing its position. Passive scrolling must not keep
  // re-firing a page that already failed; only the footer's retry does.
  const requestMore = useCallback(async (explicitRetry: boolean) => {
    if (!nextCursor || loadingMore || loading || refreshing) return;
    if (loadMoreError !== null && !explicitRetry) return;
    const epoch = loadEpochRef.current;
    setLoadingMore(true);
    setLoadMoreError(null);
    try {
      const result = await fetchLiveSessions({
        cursor: nextCursor,
        category: activeCategory,
        limit: DIRECTORY_PAGE_SIZE,
      });
      if (epoch !== loadEpochRef.current) return;
      setSessions((prev) => mergeSessionPages(prev, result.sessions));
      setNextCursor(result.cursor);
      mergeCategories(result.sessions);
    } catch (e) {
      if (epoch !== loadEpochRef.current) return;
      setLoadMoreError(e instanceof Error ? e.message : t('error.loadFailed'));
    } finally {
      if (epoch === loadEpochRef.current) {
        setLoadingMore(false);
      }
    }
  }, [nextCursor, loadingMore, loading, refreshing, activeCategory, mergeCategories, t, loadMoreError]);

  const loadMore = useCallback(() => requestMore(false), [requestMore]);
  const retryLoadMore = useCallback(() => requestMore(true), [requestMore]);

  const liveSessions = useMemo(
    () => sessions.filter((s) => s.status === 'live'),
    [sessions],
  );
  const upcomingSessions = useMemo(
    () => sessions.filter((s) => s.status === 'upcoming'),
    [sessions],
  );
  const endedSessions = useMemo(
    () => sessions.filter((s) => s.status === 'ended'),
    [sessions],
  );

  const formatBid = useCallback(
    (gbp: number) => formatFromFiat(gbp, 'GBP') ?? '',
    [formatFromFiat],
  );

  const formatScheduled = useCallback((iso: string) => {
    const date = new Date(iso);
    const diffMs = date.getTime() - Date.now();
    const diffMin = Math.round(diffMs / 60_000);
    const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (diffMin <= 0) return t('upcoming.startingSoon');
    if (diffMin < 60) return t('scheduled.inMinutes', { minutes: diffMin, time: timeStr });
    const diffHr = Math.floor(diffMin / 60);
    const remMin = diffMin % 60;
    if (diffHr < 24) return t('scheduled.inHours', { hours: diffHr, minutes: remMin, time: timeStr });
    const dayStr = date.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
    return t('scheduled.inDays', { day: dayStr, time: timeStr });
  }, [t]);

  const handleCategoryPress = useCallback(
    (cat: string) => {
      haptic.selection();
      setSelectedCategory(cat);
    },
    [haptic],
  );

  const openSession = useCallback(
    (sessionId: string) => {
      navigation.navigate('LiveStreamViewer', { sessionId });
    },
    [navigation],
  );

  // Ended sessions open the replay surface — it owns the honest truth
  // states (processing / not recorded) so a session without a recording
  // never lands on a dead player.
  const openReplay = useCallback(
    (sessionId: string) => {
      navigation.navigate('LiveStreamReplay', { sessionId });
    },
    [navigation],
  );

  // Seller entry — the host console's setup phase; role-gated above.
  const handleGoLive = useCallback(() => {
    navigation.navigate('LiveStreamSeller', { sessionId: undefined });
  }, [navigation]);

  const handleRetry = useCallback(() => {
    void load();
  }, [load]);

  // "Remind me" on a scheduled show. Not optimistic — the toggle flips only
  // after the backend confirms. A 404 means the remind routes aren't
  // deployed: the affordance is hidden for the rest of the session rather
  // than faking state. Other failures surface inline on the row.
  const handleToggleReminder = useCallback(
    async (session: LiveSession) => {
      if (remindPendingIds.has(session.id)) return;
      const nextReminded = !session.reminderSet;
      setRemindPendingIds((prev) => new Set(prev).add(session.id));
      setRemindErrors((prev) => {
        if (!(session.id in prev)) return prev;
        const next = { ...prev };
        delete next[session.id];
        return next;
      });
      try {
        if (nextReminded) {
          await remindBroadcastSession(session.id);
        } else {
          await unremindBroadcastSession(session.id);
        }
        setSessions((prev) =>
          prev.map((s) =>
            s.id === session.id ? { ...s, reminderSet: nextReminded } : s,
          ),
        );
        void persistLocalReminder(session.id, nextReminded);
        haptic.selection();
      } catch (e) {
        if (e instanceof LiveRemindersUnavailableError) {
          setRemindAvailable(false);
        } else {
          setRemindErrors((prev) => ({ ...prev, [session.id]: t('upcoming.remindFailed') }));
          haptic.error();
        }
      } finally {
        setRemindPendingIds((prev) => {
          const next = new Set(prev);
          next.delete(session.id);
          return next;
        });
      }
    },
    [remindPendingIds, haptic, t],
  );

  // A failed refresh must not blank a populated screen: the last-good
  // sessions stay rendered with an inline freshness notice + retry, and
  // the full error state only appears when nothing was ever loaded.
  const showLoading = loading && !hasLoaded;
  const showError = !loading && !!error && !hasLoaded;
  const showEmpty = hasLoaded && sessions.length === 0 && !loading;
  const showContent = sessions.length > 0;
  const showRefreshError = !!error && hasLoaded;

  // ── Directory rows — one flat model the FlashList windows over ──
  const directoryRows = useMemo<LiveDirectoryRow[]>(() => {
    const rows: LiveDirectoryRow[] = [];
    if (showRefreshError) rows.push({ kind: 'refreshError' });
    if (categories.length > 1) rows.push({ kind: 'categories' });
    rows.push({ kind: 'liveSection' });
    if (upcomingSessions.length > 0) {
      rows.push({ kind: 'upcomingHeader' });
      for (const session of upcomingSessions) {
        rows.push({ kind: 'upcoming', session });
      }
    }
    if (endedSessions.length > 0) {
      rows.push({ kind: 'replayHeader' });
      rows.push({ kind: 'replayRail' });
    }
    return rows;
  }, [showRefreshError, categories.length, upcomingSessions, endedSessions]);

  // Rail cells are stable callbacks so the horizontal FlashLists keep their
  // recycled cells across directory re-renders (LIST_RENDERING_POLICY.md §3.1).
  const renderLiveSession: ListRenderItem<LiveSession> = useCallback(
    ({ item: session }) => (
      <LiveSessionCard
        session={session}
        formatBid={formatBid}
        onPress={() => openSession(session.id)}
      />
    ),
    [formatBid, openSession],
  );

  const renderReplaySession: ListRenderItem<LiveSession> = useCallback(
    ({ item: session }) => (
      <ReplaySessionCard
        session={session}
        onPress={() => openReplay(session.id)}
      />
    ),
    [openReplay],
  );

  const renderDirectoryRow: ListRenderItem<LiveDirectoryRow> = useCallback(
    ({ item }) => {
      switch (item.kind) {
        case 'refreshError':
          return (
            <View style={styles.refreshNotice}>
              <CommerceDetailUnavailableInline
                title={t('refreshFailed.title')}
                body={t('refreshFailed.body')}
                icon="refresh-outline"
                onRetry={handleRetry}
              />
            </View>
          );
        case 'categories':
          return (
            <View style={[styles.categoryStrip, { borderBottomColor: colors.border }]}>
              <HorizontalRail
                contentContainerStyle={styles.categoryStripContent}
                accessibilityLabel="Live shopping categories"
              >
                {categories.map((cat) => (
                  <CategoryTab
                    key={cat}
                    label={cat}
                    selected={selectedCategory === cat}
                    onPress={() => handleCategoryPress(cat)}
                  />
                ))}
              </HorizontalRail>
            </View>
          );
        case 'liveSection':
          return (
            <View>
              {liveSessions.length > 0 ? (
                <>
                  <SectionHeader
                    title={t('sections.liveNow')}
                    meta={t('sections.streaming', { count: liveSessions.length })}
                  />
                  <FlashList
                    horizontal
                    data={liveSessions}
                    keyExtractor={(session) => session.id}
                    renderItem={renderLiveSession}
                    contentContainerStyle={styles.railContent}
                    showsHorizontalScrollIndicator={false}
                    decelerationRate="fast"
                    snapToInterval={LIVE_CARD_WIDTH + Space.md}
                    accessibilityLabel="Live now sessions"
                  />
                </>
              ) : (
                <View style={styles.noLiveStrip}>
                  <Text style={styles.noLiveText}>{t('noLive.text')}</Text>
                </View>
              )}
            </View>
          );
        case 'upcomingHeader':
          return (
            <SectionHeader
              title={t('sections.comingUp')}
              meta={t('sections.scheduled', { count: upcomingSessions.length })}
            />
          );
        case 'upcoming':
          return (
            <View style={styles.upcomingList}>
              <UpcomingSessionRow
                session={item.session}
                formatScheduled={formatScheduled}
                onToggleReminder={remindAvailable ? handleToggleReminder : undefined}
                reminderPending={remindPendingIds.has(item.session.id)}
                remindError={remindErrors[item.session.id] ?? null}
              />
            </View>
          );
        case 'replayHeader':
          return (
            <SectionHeader
              title={t('sections.pastEvents')}
              meta={t('sections.replay', { count: endedSessions.length })}
            />
          );
        case 'replayRail':
          return (
            <FlashList
              horizontal
              data={endedSessions}
              keyExtractor={(session) => session.id}
              renderItem={renderReplaySession}
              contentContainerStyle={styles.railContent}
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              accessibilityLabel={t('replay.railA11y')}
            />
          );
        default:
          return null;
      }
    },
    [
      categories,
      colors.border,
      endedSessions,
      formatScheduled,
      handleCategoryPress,
      handleRetry,
      handleToggleReminder,
      liveSessions,
      remindAvailable,
      remindErrors,
      remindPendingIds,
      renderLiveSession,
      renderReplaySession,
      selectedCategory,
      styles,
      t,
      upcomingSessions.length,
    ],
  );

  const directoryKeyExtractor = useCallback(
    (item: LiveDirectoryRow) =>
      item.kind === 'upcoming' ? `upcoming:${item.session.id}` : item.kind,
    [],
  );

  // What the last row of the directory is allowed to say. `end` is a claim
  // about the data, and this server makes it: a null cursor means the keyset
  // is exhausted. The wording is scoped to the query actually made, so a
  // filtered directory doesn't claim to have listed everything.
  const directoryCopy = useMemo(() => ({
    loading: t('pagination.loadingMore'),
    failed: t('pagination.loadMoreFailed'),
    retry: t('pagination.retryMore'),
    end: activeCategory === undefined
      ? t('pagination.end')
      : t('pagination.endCategory', { category: activeCategory }),
  }), [t, activeCategory]);

  const directoryFooterState: ListPaginationFooterState | null = loadingMore
    ? 'loading'
    : loadMoreError !== null
      ? 'error'
      : nextCursor === null && showContent
        ? 'end'
        : null;

  return (
    <FlagshipScreen
      testID="live-shopping-screen"
      header={
        <FlagshipHeader
          title={t('header.title')}
          onBack={() => navigation.goBack()}
          rightAction={
            canGoLive ? (
              <AnimatedPressable
                onPress={handleGoLive}
                style={styles.goLiveHit}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('header.goLiveA11y')}
              >
                <Text style={[styles.goLiveText, { color: colors.brand }]}>
                  {t('header.goLive')}
                </Text>
              </AnimatedPressable>
            ) : undefined
          }
        />
      }
      scrollEnabled={false}
      contentStyle={styles.contentFlush}
    >
      <OfflineBanner onRetry={handleRetry} />

      {/* ── Loading ── */}
      {showLoading && <LiveHomeSkeleton />}

      {/* ── Error ── */}
      {showError && (
        <FlagshipState
          variant="error"
          title={t('error.title')}
          subtitle={error ?? t('error.subtitle')}
          actionLabel={t('error.retry')}
          onAction={handleRetry}
        />
      )}

      {/* ── Empty ── */}
      {showEmpty && (
        <FlagshipState
          variant="empty"
          icon="videocam-outline"
          title={t('empty.title')}
          subtitle={t('empty.subtitle')}
          actionLabel={t('empty.goToSellerHub')}
          onAction={() => navigation.navigate('SellerHub')}
        />
      )}

      {/* ── Populated — the virtualised directory ── */}
      {showContent && (
        <FlashList
          data={directoryRows}
          keyExtractor={directoryKeyExtractor}
          renderItem={renderDirectoryRow}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}
          refreshControl={
            <AppRefreshControl
              refreshing={refreshing}
              onRefresh={() => void load(true)}
              tintColor={colors.brand}
            />
          }
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={ListPrefetch.history}
          ListFooterComponent={
            directoryFooterState === null
              ? null
              : (
                <ListPaginationFooter
                  state={directoryFooterState}
                  labels={directoryCopy}
                  onRetry={() => void retryLoadMore()}
                />
              )
          }
        />
      )}
    </FlagshipScreen>
  );
}

// ── Static styles (no theme-dependent values) ──
const styles = StyleSheet.create({
  categoryTab: {
    minHeight: Control.row,
    justifyContent: 'center',
    paddingHorizontal: Space.smMd },
  categoryTabText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    letterSpacing: TypographyV2.body.letterSpacing },
  categoryTabRule: {
    height: Stroke.emphasis,
    marginTop: Space.xs,
    borderRadius: Stroke.emphasis / 2 } });

// ── Theme-aware styles factory ──
function useStyles() {
  const { colors } = useAppTheme();
  return React.useMemo(
    () =>
      StyleSheet.create({
        contentFlush: {
          paddingHorizontal: 0,
          paddingTop: 0 },
        scrollContent: {
          paddingBottom: Space.xxl },
        categoryStrip: {
          borderBottomWidth: StyleSheet.hairlineWidth },
        categoryStripContent: {
          paddingHorizontal: Space.xs,
          gap: Space.xs },
        refreshNotice: {
          paddingHorizontal: Space.md,
          paddingTop: Space.sm },
        // ── "Go live" header action — transparent 44pt hit area, text only
        //    (same grammar as the host phase's "End" header action) ──
        goLiveHit: {
          minWidth: Control.hit,
          minHeight: Control.hit,
          alignItems: 'center',
          justifyContent: 'center' },
        goLiveText: {
          fontSize: TypographyV2.bodyStrong.size,
          fontFamily: TypographyV2.bodyStrong.fontFamily },
        railContent: {
          paddingHorizontal: Space.md,
          gap: Space.md },
        upcomingList: {
          paddingHorizontal: Space.md },
        noLiveStrip: {
          alignItems: 'center',
          paddingVertical: Space.lg },
        noLiveText: {
          fontSize: TypographyV2.body.size,
          fontFamily: TypographyV2.body.fontFamily,
          color: colors.textMuted } }),
    [colors],
  );
}
