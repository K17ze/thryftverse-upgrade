import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  AccessibilityInfo,
  ActivityIndicator,
  TextInput,
  useWindowDimensions } from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlashList } from '@shopify/flash-list';
import { SafeAreaView } from 'react-native-safe-area-context';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useFocusEffect } from '@react-navigation/native';
import { RootStackParamList } from '../navigation/types';
import { ChromeGeometry, AspectRatio, Control, Elevation, FeedLayout, HitSlop, Radius, Space, Stroke, Typography } from '../theme/designTokens';
import { IconSize } from '../theme/iconTokens';
import { AppIcon } from '../components/common/AppIcon';
import { TypographyV2 } from '../theme/typography.v2';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { SkeletonLoader } from '../components/SkeletonLoader';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import {
  fetchPosterStoryArchive,
  deletePosterStory,
  fetchPosterHighlights,
  fetchPosterStoryById,
  updatePosterHighlight,
  deletePosterHighlight,
  POSTER_HIGHLIGHT_TITLE_MAX } from '../services/postersApi';
import { resolvePosterStoryCoverFrame, type PosterStory, type PosterHighlight } from '../services/postersApi';
import { CachedImage } from '../components/CachedImage';
import { isVideoUrl } from '../utils/posterPhysics';
import { isStoryLive } from '../creator/core/playback/posterPlayback';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { useStore } from '../store/useStore';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { BottomSheet } from '../components/BottomSheet';

type Props = NativeStackScreenProps<RootStackParamList, 'PosterArchive'>;

type ArchiveFilter = 'all' | 'active' | 'archived' | 'highlights' | 'saved';

/** The grid mixes stories and highlights — a proper union, not a cast. */
type ArchiveListItem = PosterStory | PosterHighlight;

/**
 * Relative date formatter — "just now", "3h ago", "2d ago", "1w ago".
 * Falls back to an absolute date ("Mar 4") for anything older than ~4 weeks,
 * matching Instagram's archive scannability.
 */
function formatRelativeDate(iso: string, t: (key: string, opts?: Record<string, unknown>) => string): string {
  const then = new Date(iso).getTime();
  const now = Date.now();
  const diffMs = Math.max(0, now - then);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return t('archive.justNow');
  if (mins < 60) return t('archive.minutesAgo', { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('archive.hoursAgo', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t('archive.daysAgo', { count: days });
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return t('archive.weeksAgo', { count: weeks });
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function PosterArchiveScreen({ navigation }: Props) {
  const { colors, isDark } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  /* Columns and card width both come from the published grid owner. They were two
     hard-coded 2s with a private gutter formula (`(SCREEN_W - Space.lg) / 2`) that
     did not match FeedLayout.tileWidth, so this grid's tiles measured differently
     from every other grid in the app at the same width — and a wide window still
     got two cards. The ladder decides density; tileWidth states the gutters once. */
  const archiveColumns = useMemo(() => FeedLayout.columnsFor(SCREEN_W), [SCREEN_W]);
  const CARD_W = useMemo(() => FeedLayout.tileWidth(SCREEN_W, archiveColumns), [SCREEN_W, archiveColumns]);
  const CARD_H = CARD_W * (16 / 9);
  const styles = useMemo(() => createStyles(colors, CARD_W), [colors, CARD_W]);
  const { show } = useToast();
  const { t } = useAppTranslation('poster');
  const haptic = useHaptic();

  const [stories, setStories] = useState<PosterStory[]>([]);
  const [highlights, setHighlights] = useState<PosterHighlight[]>([]);
  // Saved-tab data — savedPosterStoryIds is local-only persistence (no
  // backend save endpoint exists), so the tab resolves each saved id to a
  // real story. Deleted/inaccessible stories drop out silently rather than
  // rendering a broken card.
  const [savedStories, setSavedStories] = useState<PosterStory[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [filter, setFilter] = useState<ArchiveFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmSheet, setConfirmSheet] = useState<{
    visible: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmLabel?: string;
    variant?: 'default' | 'danger';
  }>({ visible: false, title: '', message: '', onConfirm: () => {} });
  const [manageHighlight, setManageHighlight] = useState<PosterHighlight | null>(null);
  const [renameSheet, setRenameSheet] = useState<{
    visible: boolean;
    highlight: PosterHighlight | null;
    title: string;
    saving: boolean;
  }>({ visible: false, highlight: null, title: '', saving: false });
  const currentUser = useStore((state) => state.currentUser);
  const savedPosterStoryIds = useStore((state) => state.savedPosterStoryIds);
  const toggleSavedPosterStory = useStore((state) => state.toggleSavedPosterStory);

  // A story is "live" only while active AND unexpired — the archive
  // endpoint returns expired stories under the archived bucket while their
  // status column can still read 'active'.
  const filteredStories = useMemo(() => {
    const now = Date.now();
    if (filter === 'active') return stories.filter((s) => isStoryLive(s, now));
    if (filter === 'archived') return stories.filter((s) => !isStoryLive(s, now));
    return stories;
  }, [stories, filter]);

  // Client-side search — matches the cover frame's caption (what the tile
  // displays) and item.title (case-insensitive, partial word).
  const filteredBySearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return filteredStories;
    return filteredStories.filter((s) => {
      const caption = resolvePosterStoryCoverFrame(s)?.caption?.toLowerCase() ?? '';
      const title = 'title' in s && typeof s.title === 'string' ? s.title.toLowerCase() : '';
      return caption.includes(q) || title.includes(q);
    });
  }, [filteredStories, searchQuery]);

  const activeCount = useMemo(() => {
    const now = Date.now();
    return stories.filter((s) => isStoryLive(s, now)).length;
  }, [stories]);
  const archivedCount = stories.length - activeCount;

  // Saved tab — intersect fetched stories with the live saved-id list so
  // an unsave removes the card immediately (before any refetch).
  const visibleSavedStories = useMemo(() => {
    const owned = savedStories.filter((s) => savedPosterStoryIds.includes(s.id));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return owned;
    return owned.filter((s) => (resolvePosterStoryCoverFrame(s)?.caption ?? '').toLowerCase().includes(q));
  }, [savedStories, savedPosterStoryIds, searchQuery]);

  const listData: ArchiveListItem[] =
    filter === 'highlights' ? highlights
    : filter === 'saved' ? visibleSavedStories
    : filteredBySearch;

  const loadArchive = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    try {
      // Read saved ids imperatively so toggling a save doesn't recreate
      // this callback (and re-fire the focus effect) — display filtering
      // uses the subscribed selector below instead.
      const savedIds = useStore.getState().savedPosterStoryIds;
      const [storyRes, highlightRes, savedResults] = await Promise.all([
        fetchPosterStoryArchive({ includeActive: true }),
        currentUser ? fetchPosterHighlights(currentUser.id).catch(() => ({ items: [] as PosterHighlight[] })) : Promise.resolve({ items: [] as PosterHighlight[] }),
        Promise.allSettled(savedIds.map((id) => fetchPosterStoryById(id))),
      ]);
      setStories(storyRes.items);
      setHighlights(highlightRes.items);
      setSavedStories(
        savedResults
          .filter((r): r is PromiseFulfilledResult<PosterStory> => r.status === 'fulfilled')
          .map((r) => r.value)
      );
      setLoadError(false);
    } catch {
      setLoadError(true);
      if (!isRefresh) show(t('archive.loadFailed'), 'error');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [show, currentUser, t]);

  // Refetch on focus so newly published/archived posters appear without
  // requiring a manual pull-to-refresh. The poster AsyncStorage cache is
  // invalidated by the API layer after publish/archive, so a focus refetch
  // always hits the server for fresh data.
  useFocusEffect(
    useCallback(() => {
      loadArchive();
    }, [loadArchive]),
  );

  const handleDelete = useCallback((storyId: string) => {
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('archive.deleteTitle'),
      message: t('archive.deleteMessage'),
      confirmLabel: t('common:buttons.delete'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deletePosterStory(storyId);
          setStories((prev) => prev.filter((s) => s.id !== storyId));
          haptic.success();
          AccessibilityInfo.announceForAccessibility(t('archive.storyDeleted'));
          show(t('archive.storyDeleted'), 'info');
        } catch {
          haptic.error();
          show(t('archive.deleteFailed'), 'error');
        }
      } });
  }, [haptic, t, show]);

  // Saved stories are usually someone else's — the card affordance removes
  // the bookmark rather than offering a delete we can't perform.
  const handleUnsave = useCallback((storyId: string) => {
    haptic.light();
    toggleSavedPosterStory(storyId);
    AccessibilityInfo.announceForAccessibility(t('archive.removedFromSaved'));
  }, [haptic, toggleSavedPosterStory, t]);

  // ── Highlight management ───────────────────────────────────────────
  // The Highlights tab's "…" affordance opens a system sheet with the
  // management paths the API exposes: rename (PATCH), edit frames
  // (CreatePosterHighlight edit mode), and delete (DELETE + confirm).
  const openHighlightManage = useCallback((highlight: PosterHighlight) => {
    haptic.light();
    setManageHighlight(highlight);
  }, [haptic]);

  const handleEditHighlightFrames = useCallback((highlight: PosterHighlight) => {
    setManageHighlight(null);
    navigation.navigate('CreatePosterHighlight', { highlightId: highlight.id });
  }, [navigation]);

  const handleStartRename = useCallback((highlight: PosterHighlight) => {
    setManageHighlight(null);
    setRenameSheet({ visible: true, highlight, title: highlight.title, saving: false });
  }, []);

  const submitRename = useCallback(async () => {
    const highlight = renameSheet.highlight;
    const nextTitle = renameSheet.title.trim();
    if (!highlight || !nextTitle || renameSheet.saving) return;
    setRenameSheet((prev) => ({ ...prev, saving: true }));
    try {
      await updatePosterHighlight(highlight.id, { title: nextTitle });
      setHighlights((prev) => prev.map((h) => (h.id === highlight.id ? { ...h, title: nextTitle } : h)));
      setRenameSheet({ visible: false, highlight: null, title: '', saving: false });
      haptic.success();
      AccessibilityInfo.announceForAccessibility(t('archive.highlightRenamed'));
      show(t('archive.highlightRenamed'), 'success');
    } catch {
      setRenameSheet((prev) => ({ ...prev, saving: false }));
      haptic.error();
      show(t('archive.renameFailed'), 'error');
    }
  }, [renameSheet, haptic, t, show]);

  const handleDeleteHighlight = useCallback((highlight: PosterHighlight) => {
    setManageHighlight(null);
    haptic.medium();
    setConfirmSheet({
      visible: true,
      title: t('archive.deleteHighlightTitle'),
      message: t('archive.deleteHighlightMessage', { title: highlight.title }),
      confirmLabel: t('common:buttons.delete'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await deletePosterHighlight(highlight.id);
          setHighlights((prev) => prev.filter((h) => h.id !== highlight.id));
          haptic.success();
          AccessibilityInfo.announceForAccessibility(t('archive.highlightDeleted'));
          show(t('archive.highlightDeleted'), 'info');
        } catch {
          haptic.error();
          show(t('archive.deleteHighlightFailed'), 'error');
        }
      } });
  }, [haptic, t, show]);

  const renderStoryItem = useCallback(({ item }: { item: PosterStory }) => {
    // The tile leads with the creator's chosen cover frame — the same
    // frame the home rail and the published story lead with.
    const firstFrame = resolvePosterStoryCoverFrame(item);
    const now = Date.now();
    // Live = active AND unexpired. An active story past expiresAt reads
    // "Expired", not a dishonest "0h left".
    const isLive = isStoryLive(item, now);
    const expiresAt = new Date(item.expiresAt).getTime();
    const hoursLeft = Math.max(0, Math.ceil((expiresAt - now) / (60 * 60 * 1000)));
    // uniqueViewerCount is owner-only — the archive endpoint is owner-only
    // so it's present, but we still never fabricate a number.
    const viewCount = item.uniqueViewerCount;

    return (
      <AnimatedPressable
        onPress={() => navigation.navigate('PosterViewer', { storyId: item.id })}
        style={styles.card}
        scaleValue={0.97}
        hapticFeedback="light"
        activeOpacity={0.85}
        accessibilityLabel={t('archive.cardA11y', {
          frames: item.totalFrameCount,
          status: isLive ? t('archive.hoursLeft', { count: hoursLeft }) : t('archive.archivedPill'),
          views: viewCount ?? 0 })}
        accessibilityHint={t('archive.cardHint')}
        accessibilityRole="button"
      >
        <View style={styles.cardMedia}>
          {(firstFrame?.posterUrl ?? (firstFrame?.mediaUrl && !isVideoUrl(firstFrame.mediaUrl) ? firstFrame.mediaUrl : null)) ? (
            <CachedImage
              uri={(firstFrame?.posterUrl ?? firstFrame?.mediaUrl) as string}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              containerStyle={{ borderRadius: Radius.none, overflow: 'hidden' }}
            />
          ) : (
            <View style={[styles.cardPlaceholder, { backgroundColor: firstFrame?.backgroundColor ?? colors.surfaceAlt }]}>
              <Text style={styles.cardPlaceholderText} numberOfLines={2}>
                {firstFrame?.caption || t('archive.textStory')}
              </Text>
            </View>
          )}
          <View style={styles.cardOverlay}>
            {isLive ? (
              <View style={[styles.statusPill, styles.statusActive]}>
                <Text style={styles.statusText}>{t('archive.hoursLeft', { count: hoursLeft })}</Text>
              </View>
            ) : (
              <View style={[styles.statusPill, styles.statusArchived]}>
                <Text style={styles.statusText}>
                  {item.status === 'active' ? t('archive.expiredPill') : t('archive.archivedPill')}
                </Text>
              </View>
            )}
            <View style={styles.cardOverlayRight}>
              {viewCount != null && (
                <View style={styles.viewCountPill}>
                  <AppIcon concept="eye" size={IconSize.micro} color="scrimTextPrimary" accessible={false} />
                  <Text style={styles.viewCountText}>{viewCount}</Text>
                </View>
              )}
              {item.totalFrameCount > 1 && (
                <View style={styles.frameCountPill}>
                  <AppIcon name="layers" variant="filled" size={IconSize.micro} color="scrimTextPrimary" accessible={false} />
                  <Text style={styles.frameCountText}>{item.totalFrameCount}</Text>
                </View>
              )}
            </View>
          </View>
        </View>
        <View style={styles.cardFooter}>
          <Text style={styles.cardDate}>
            {formatRelativeDate(item.createdAt, t)}
          </Text>
          {filter === 'saved' ? (
            <AnimatedPressable
              onPress={() => handleUnsave(item.id)}
              style={styles.deleteBtn}
              scaleValue={0.97}
              hapticFeedback="light"
              activeOpacity={0.7}
              hitSlop={HitSlop.around(IconSize.xl)}
              accessibilityLabel={t('archive.unsaveLabel')}
              accessibilityRole="button"
              accessibilityHint={t('archive.unsaveHint')}
            >
              <AppIcon name="bookmark" size={IconSize.sm} color="brand" accessible={false} />
            </AnimatedPressable>
          ) : (
            <AnimatedPressable
              onPress={() => handleDelete(item.id)}
              style={styles.deleteBtn}
              scaleValue={0.97}
              hapticFeedback="medium"
              activeOpacity={0.7}
              hitSlop={HitSlop.around(IconSize.xl)}
              accessibilityLabel={t('archive.deleteLabel')}
              accessibilityRole="button"
              accessibilityHint={t('archive.deleteHint')}
            >
              <AppIcon name="trash-outline" size={IconSize.sm} color="textMuted" accessible={false} />
            </AnimatedPressable>
          )}
        </View>
      </AnimatedPressable>
    );
  }, [styles, colors, t, navigation, filter, handleUnsave, handleDelete]);

  const renderHighlightItem = useCallback(({ item }: { item: PosterHighlight }) => {
    const rawCover = item.coverUrl ?? item.frames[0]?.previewUrl ?? item.frames[0]?.mediaUrl;
    const coverUrl = rawCover && !isVideoUrl(rawCover) ? rawCover : null;
    const frameCount = item.frames.length;

    return (
      <AnimatedPressable
        onPress={() => navigation.navigate('PosterHighlightViewer', { highlightId: item.id })}
        style={styles.card}
        scaleValue={0.97}
        hapticFeedback="light"
        activeOpacity={0.85}
        accessibilityLabel={t('archive.highlightA11y', { title: item.title, count: frameCount })}
        accessibilityHint={t('archive.highlightHint')}
        accessibilityRole="button"
      >
        <View style={styles.cardMedia}>
          {coverUrl ? (
            <CachedImage
              uri={coverUrl}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              containerStyle={{ borderRadius: Radius.none, overflow: 'hidden' }}
            />
          ) : (
            <View style={[styles.cardPlaceholder, { backgroundColor: colors.surfaceAlt }]}>
              <AppIcon concept="bookmark" size={IconSize.xl} color="textMuted" accessible={false} />
            </View>
          )}
          <View style={styles.cardOverlay}>
            <View style={[styles.statusPill, styles.statusHighlight]}>
              <AppIcon concept="bookmark" size={IconSize.micro} color="scrimTextPrimary" accessible={false} />
              <Text style={styles.statusText}>{t('archive.highlightPill')}</Text>
            </View>
            {frameCount > 1 && (
              <View style={styles.frameCountPill}>
                <AppIcon name="layers" variant="filled" size={IconSize.micro} color="scrimTextPrimary" accessible={false} />
                <Text style={styles.frameCountText}>{frameCount}</Text>
              </View>
            )}
          </View>
        </View>
        <View style={styles.cardFooter}>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {item.title}
          </Text>
          <AnimatedPressable
            onPress={() => openHighlightManage(item)}
            style={styles.deleteBtn}
            scaleValue={0.97}
            hapticFeedback="light"
            activeOpacity={0.7}
            hitSlop={HitSlop.around(IconSize.xl)}
            accessibilityLabel={t('archive.manageLabel', { title: item.title })}
            accessibilityRole="button"
            accessibilityHint={t('archive.manageHint')}
          >
            <AppIcon concept="more" size={IconSize.sm} color="textMuted" accessible={false} />
          </AnimatedPressable>
        </View>
      </AnimatedPressable>
    );
  }, [styles, colors, t, navigation, openHighlightManage]);

  // Single renderItem over the union — highlights carry `title`, stories
  // don't, so the discriminator is a real property rather than a cast.
  const renderItem = useCallback(({ item }: { item: ArchiveListItem }) => {
    if ('title' in item) return renderHighlightItem({ item });
    return renderStoryItem({ item });
  }, [renderHighlightItem, renderStoryItem]);

  if (isLoading) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={styles.topBar}>
          <AnimatedPressable
            onPress={() => navigation.goBack()}
            style={styles.iconBtn}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('archive.backLabel')}
            accessibilityHint={t('archive.backHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="back" size={IconSize.lg} color="textPrimary" accessible={false} />
          </AnimatedPressable>
          <Text style={styles.topTitle}>{t('archive.title')}</Text>
          <View style={styles.iconBtn} />
        </View>
        {/* Skeleton grid — 6 cards in a 2-column grid */}
        <View style={styles.listContent}>
          <View style={styles.skeletonGrid}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <View key={i} style={styles.skeletonCard}>
                <SkeletonLoader width="100%" height={CARD_H} borderRadius={Radius.lg} />
                <View style={styles.skeletonFooter}>
                  <SkeletonLoader width={40} height={TypographyV2.meta.size} borderRadius={Radius.sm} />
                  <View style={{ width: 18 }} />
                </View>
              </View>
            ))}
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (loadError && stories.length === 0) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />
        <View style={styles.topBar}>
          <AnimatedPressable
            onPress={() => navigation.goBack()}
            style={styles.iconBtn}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('archive.backLabel')}
            accessibilityHint={t('archive.backHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="back" size={IconSize.lg} color="textPrimary" accessible={false} />
          </AnimatedPressable>
          <Text style={styles.topTitle}>{t('archive.title')}</Text>
          <View style={styles.iconBtn} />
        </View>
        <View style={styles.errorBody}>
          <View style={styles.errorIconWrap}>
            <AppIcon concept="offline" size={IconSize.hero} color="textMuted" accessible={false} />
          </View>
          <Text style={styles.errorTitle}>{t('archive.loadFailed')}</Text>
          <Text style={styles.errorHint}>{t('archive.loadFailedHint')}</Text>
          <AnimatedPressable
            onPress={() => loadArchive()}
            style={styles.retryBtn}
            activeOpacity={0.8}
            scaleValue={0.97}
            hapticFeedback="medium"
            accessibilityLabel={t('archive.retryLabel')}
            accessibilityHint={t('archive.retryHint')}
            accessibilityRole="button"
          >
            <AppIcon concept="refresh" size={IconSize.compact} color="textInverse" accessible={false} />
            <Text style={styles.retryBtnText}>{t('common:buttons.retry')}</Text>
          </AnimatedPressable>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} />

      <View style={styles.topBar}>
        <AnimatedPressable
          onPress={() => navigation.goBack()}
          style={styles.iconBtn}
          activeOpacity={0.7}
          scaleValue={0.97}
          hapticFeedback="light"
          accessibilityLabel={t('archive.backLabel')}
          accessibilityHint={t('archive.backHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="back" size={IconSize.lg} color="textPrimary" accessible={false} />
        </AnimatedPressable>
        <Text style={styles.topTitle}>{t('archive.title')}</Text>
        {/* Create-highlight entry — only meaningful on the highlights tab;
            transparent hit target, no chrome (§4 icon grammar). */}
        {filter === 'highlights' ? (
          <AnimatedPressable
            onPress={() => {
              haptic.light();
              navigation.navigate('CreatePosterHighlight', {});
            }}
            style={styles.iconBtn}
            activeOpacity={0.7}
            scaleValue={0.97}
            hapticFeedback="light"
            accessibilityLabel={t('archive.newHighlightA11y')}
            accessibilityHint={t('archive.newHighlightHint')}
            accessibilityRole="button"
          >
            <AppIcon name="add" size={IconSize.lg} color="textPrimary" accessible={false} />
          </AnimatedPressable>
        ) : (
          <View style={styles.iconBtn} />
        )}
      </View>

      {/* Filter segmented control — All / Active / Archived / Highlights / Saved */}
      <View style={styles.filterRow}>
        {([
          { key: 'all', label: t('archive.filterAll', { count: stories.length }) },
          { key: 'active', label: t('archive.filterActive', { count: activeCount }) },
          { key: 'archived', label: t('archive.filterArchived', { count: archivedCount }) },
          { key: 'highlights', label: t('archive.filterHighlights', { count: highlights.length }) },
          { key: 'saved', label: t('archive.filterSaved', { count: visibleSavedStories.length }) },
        ] as const).map((opt) => (
          <AnimatedPressable
            key={opt.key}
            onPress={() => {
              haptic.selection();
              setFilter(opt.key);
              AccessibilityInfo.announceForAccessibility(t('archive.showing', { filter: opt.label }));
            }}
            style={[styles.filterChip, filter === opt.key && styles.filterChipActive]}
            scaleValue={0.97}
            activeOpacity={0.85}
            hapticFeedback="light"
            accessibilityLabel={opt.label}
            accessibilityRole="button"
            accessibilityState={{ selected: filter === opt.key }}
          >
            <Text style={[styles.filterChipText, filter === opt.key && styles.filterChipTextActive]}>
              {opt.label}
            </Text>
          </AnimatedPressable>
        ))}
      </View>

      {/* Search bar — client-side caption/title search (hidden for highlights) */}
      {filter !== 'highlights' && (
        <View style={styles.searchRow}>
          <View style={styles.searchBar}>
            <AppIcon concept="search" size={IconSize.compact} color="textMuted" accessible={false} />
            <TextInput autoCorrect={false} autoCapitalize="none"
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('archive.searchPlaceholder')}
              placeholderTextColor={colors.textMuted}
              style={styles.searchInput}
              accessibilityLabel={t('archive.searchPlaceholder')}
              accessibilityRole="search"
            />
            {searchQuery.length > 0 && (
              <AnimatedPressable
                onPress={() => setSearchQuery('')}
                style={styles.searchClear}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="light"
                accessibilityLabel={t('archive.clearSearch')}
                accessibilityRole="button"
              >
                <AppIcon name="close-circle" size={IconSize.compact} color="textMuted" accessible={false} />
              </AnimatedPressable>
            )}
          </View>
        </View>
      )}

      <FlashList
        data={listData}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        numColumns={archiveColumns}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefreshing}
            onRefresh={() => loadArchive(true)}
            tintColor={colors.brand}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyBody}>
            <View style={styles.emptyIconWrap}>
              <AppIcon
                name={searchQuery.trim().length > 0 ? 'search-outline' : 'archive-outline'}
                size={IconSize.hero}
                color="textMuted"
                accessible={false}
              />
            </View>
            <Text style={styles.emptyTitle}>
              {searchQuery.trim().length > 0
                ? t('archive.emptySearchTitle', { query: searchQuery.trim() })
                : t(`archive.empty.${filter}.title`)}
            </Text>
            <Text style={styles.emptySubtitle}>
              {searchQuery.trim().length > 0
                ? t('archive.emptySearchSubtitle')
                : t(`archive.empty.${filter}.subtitle`)}
            </Text>
          </View>
        }
        // Performance: archive grids can grow large; FlashList v2 handles
        // recycling automatically.
      />

      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((prev) => ({ ...prev, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? t('common:buttons.confirm')}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={confirmSheet.onConfirm}
      />

      {/* Highlight management — system sheet over the grid. Routes to the
          API's real management paths: rename (PATCH), frame editing
          (CreatePosterHighlight edit mode), delete (DELETE). */}
      <BottomSheet
        visible={manageHighlight !== null}
        onDismiss={() => setManageHighlight(null)}
        variant="system"
        snapPoint={0.42}
        header={
          <Text style={styles.sheetTitle} numberOfLines={1}>
            {manageHighlight?.title ?? ''}
          </Text>
        }
      >
        <AnimatedPressable
          onPress={() => manageHighlight && handleEditHighlightFrames(manageHighlight)}
          style={styles.sheetRow}
          scaleValue={0.97}
          hapticFeedback="light"
          activeOpacity={0.7}
          accessibilityLabel={t('archive.editFrames')}
          accessibilityHint={t('archive.editFramesHint')}
          accessibilityRole="button"
        >
          <AppIcon name="images-outline" size={IconSize.lg} color="textPrimary" accessible={false} />
          <Text style={styles.sheetRowText}>{t('archive.editFrames')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={() => manageHighlight && handleStartRename(manageHighlight)}
          style={styles.sheetRow}
          scaleValue={0.97}
          hapticFeedback="light"
          activeOpacity={0.7}
          accessibilityLabel={t('archive.renameHighlight')}
          accessibilityHint={t('archive.renameHint')}
          accessibilityRole="button"
        >
          <AppIcon concept="edit" size={IconSize.lg} color="textPrimary" accessible={false} />
          <Text style={styles.sheetRowText}>{t('archive.renameHighlight')}</Text>
        </AnimatedPressable>
        <AnimatedPressable
          onPress={() => manageHighlight && handleDeleteHighlight(manageHighlight)}
          style={styles.sheetRow}
          scaleValue={0.97}
          hapticFeedback="medium"
          activeOpacity={0.7}
          accessibilityLabel={t('archive.deleteHighlight')}
          accessibilityHint={t('archive.deleteHighlightRowHint')}
          accessibilityRole="button"
        >
          <AppIcon name="trash-outline" size={IconSize.lg} color="danger" accessible={false} />
          <Text style={[styles.sheetRowText, { color: colors.dangerText }]}>
            {t('archive.deleteHighlight')}
          </Text>
        </AnimatedPressable>
      </BottomSheet>

      {/* Rename sheet — form variant (keyboard-aware), same 40-char API
          contract as the create screen. */}
      <BottomSheet
        visible={renameSheet.visible}
        onDismiss={() => setRenameSheet((prev) => ({ ...prev, visible: false }))}
        variant="form"
        snapPoint={0.4}
        header={<Text style={styles.sheetTitle}>{t('archive.renameTitle')}</Text>}
      >
        <TextInput
          value={renameSheet.title}
          onChangeText={(value) => setRenameSheet((prev) => ({ ...prev, title: value }))}
          style={styles.renameInput}
          placeholder={t('archive.renamePlaceholder')}
          placeholderTextColor={colors.textMuted}
          maxLength={POSTER_HIGHLIGHT_TITLE_MAX}
          autoFocus
          accessibilityLabel={t('archive.renameTitle')}
        />
        <AnimatedPressable
          onPress={submitRename}
          disabled={renameSheet.saving || renameSheet.title.trim().length === 0}
          style={[styles.retryBtn, (renameSheet.saving || renameSheet.title.trim().length === 0) && styles.renameSaveDisabled]}
          activeOpacity={0.8}
          scaleValue={0.97}
          hapticFeedback="medium"
          accessibilityLabel={t('common:buttons.save')}
          accessibilityRole="button"
        >
          {renameSheet.saving ? (
            <ActivityIndicator size="small" color={colors.textInverse} />
          ) : (
            <Text style={styles.retryBtnText}>{t('common:buttons.save')}</Text>
          )}
        </AnimatedPressable>
      </BottomSheet>
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors, cardW: number) {
  return StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background },
    topBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Space.sm,
      paddingVertical: Space.smPlus },
    topTitle: {
      fontSize: TypographyV2.sectionTitle.size,
      fontFamily: TypographyV2.sectionTitle.fontFamily,
      color: colors.textPrimary,
      letterSpacing: TypographyV2.sectionTitle.letterSpacing },
  iconBtn: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  skeletonGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.sm },
  skeletonCard: {
    width: cardW },
  skeletonFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Space.xs },
  listContent: {
    paddingHorizontal: Space.md,
    paddingBottom: ChromeGeometry.screenBottomInset },
  // Filter segmented control — flat, no card-on-card. Inactive is plain text,
  // active is a filled brand pill (Instagram-style).
  filterRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Space.xs,
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  filterChip: {
    paddingVertical: Space.xs + 1,
    paddingHorizontal: Space.smPlus,
    borderRadius: Radius.full },
  filterChipActive: {
    backgroundColor: colors.brand },
  filterChipText: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  filterChipTextActive: {
    color: colors.textInverse,
    fontFamily: Typography.family.semibold },
  // Search bar — flat, hairline border, no card-on-card.
  searchRow: {
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    height: ChromeGeometry.searchField, // the published search capsule (48: Pinterest `comp_searchfield_minimum_height`, eBay 48dp) instead of a 40pt bar written for this screen

    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    backgroundColor: colors.surfaceAlt,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border },
  searchInput: {
    flex: 1,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    padding: 0 },
  searchClear: {
    width: Control.hit,
    height: Control.hit,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  columnWrapper: {
    gap: Space.sm,
    marginBottom: Space.sm },
  card: {
    width: cardW,
    backgroundColor: colors.surface,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    ...Elevation.card },
  cardMedia: {
    width: cardW,
    aspectRatio: AspectRatio.portraitTall,
    backgroundColor: colors.surfaceAlt,
    overflow: 'hidden' },
  cardPlaceholder: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: Space.sm },
  cardPlaceholderText: {
    color: colors.scrimTextPrimary,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.meta.size,
    textAlign: 'center' },
  cardOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'space-between',
    padding: Space.xs },
  cardOverlayRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    alignSelf: 'flex-end' },
  viewCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    backgroundColor: colors.overlay,
    borderRadius: Radius.full,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs },
  viewCountText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  statusHighlight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxs,
    backgroundColor: colors.brand },
  cardTitle: {
    flex: 1,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textPrimary },
  statusPill: {
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xs },
  statusActive: {
    backgroundColor: colors.success },
  statusArchived: {
    backgroundColor: colors.overlay },
  statusText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  frameCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxsXs,
    alignSelf: 'flex-end',
    backgroundColor: colors.overlay,
    borderRadius: Radius.full,
    paddingHorizontal: Space.xsSm,
    paddingVertical: Space.xxs },
  frameCountText: {
    color: colors.scrimTextPrimary,
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Space.xs },
  deleteBtn: {
    width: 28,
    height: 28,
    borderRadius: Radius.full,
    justifyContent: 'center',
    alignItems: 'center' },
  cardDate: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textSecondary },
  emptyBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xxl,
    gap: Space.sm,
    paddingHorizontal: Space.xl },
  emptyIconWrap: {
    width: Space.xxl + Space.sm,
    height: Space.xxl + Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Space.xs },
  emptyTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textSecondary,
    textAlign: 'center' },
  emptySubtitle: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textMuted,
    textAlign: 'center' },
  errorBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.xl },
  errorIconWrap: {
    width: Space.xxl + Space.sm,
    height: Space.xxl + Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.surfaceAlt,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: Space.xs },
  errorTitle: {
    fontSize: TypographyV2.bodyStrong.size,
    fontFamily: TypographyV2.bodyStrong.fontFamily,
    color: colors.textPrimary },
  errorHint: {
    fontSize: TypographyV2.meta.size,
    fontFamily: TypographyV2.meta.fontFamily,
    color: colors.textMuted,
    textAlign: 'center' },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xsSm,
    paddingHorizontal: Space.mdLg,
    paddingVertical: Space.sm,
    borderRadius: Radius.full,
    backgroundColor: colors.brand,
    marginTop: Space.xs },
  retryBtnText: {
    color: colors.textInverse,
    fontFamily: Typography.family.semibold,
    fontSize: TypographyV2.body.size },
  // ── Highlight manage + rename sheets ───────────────────────────────
  sheetTitle: {
    fontSize: TypographyV2.sectionTitle.size,
    fontFamily: TypographyV2.sectionTitle.fontFamily,
    color: colors.textPrimary,
    textAlign: 'center',
    paddingHorizontal: Space.md,
    paddingBottom: Space.sm },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.smMd,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  sheetRowText: {
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary },
  renameInput: {
    height: Control.row,
    borderRadius: Radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    backgroundColor: colors.input,
    paddingHorizontal: Space.md,
    fontSize: TypographyV2.body.size,
    fontFamily: TypographyV2.body.fontFamily,
    color: colors.textPrimary,
    marginBottom: Space.md },
  renameSaveDisabled: {
    opacity: 0.5 } });
}
