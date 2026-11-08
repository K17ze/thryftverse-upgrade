import React, { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  useWindowDimensions } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image as ExpoImage } from 'expo-image';
import { AppIcon } from '../components/common/AppIcon';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, Space, Radius, Control, Stroke } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { AnimatedPressable } from '../components/AnimatedPressable';
import { CachedImage } from '../components/CachedImage';
import { useHaptic } from '../hooks/useHaptic';
import { EmptyState } from '../components/EmptyState';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import { useToast } from '../context/ToastContext';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { deleteConversationMessageOnApi, fetchConversationMediaFromApi } from '../services/chatApi';
import {
  mergeMediaItems,
  toLocalMediaItem,
  toRemoteMediaItem,
  type SharedMediaItem,
} from '../utils/conversationMedia';

type Props = NativeStackScreenProps<RootStackParamList, 'SharedConversationMedia'>;

const GAP = 2;
const COLS = 3;
const FILTER_THRESHOLD = 6;
const CHECK_SIZE = 22;
const VIDEO_PLAY_BADGE = 40;
const VIDEO_PLAY_ICON = 22;

type MediaItem = SharedMediaItem;

type Filter = 'all' | 'photos' | 'videos';

export default function SharedConversationMediaScreen({ navigation, route }: Props) {
  const { conversationId } = (route.params as { conversationId: string }) ?? {};
  const haptic = useHaptic();
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  const { t } = useAppTranslation('messaging');
  const thumbSize = (width - Space.xl - GAP * (COLS - 1)) / COLS;

  const styles = useMemo(() => createStyles(colors), [colors]);

  const { show } = useToast();
  const conversations = useStore((state) => state.conversations);
  const currentUser = useStore((state) => state.currentUser);
  const replaceConversationMessages = useStore((state) => state.replaceConversationMessages);
  const conversation = useMemo(
    () => conversations.find((c) => c.id === conversationId),
    [conversations, conversationId]
  );

  const [filter, setFilter] = useState<Filter>('all');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);

  // Sender attribution labels — resolved through participantProfiles so the
  // preview sheet names the real sender, never a guessed one.
  const senderLabels = useMemo(
    () => ({ you: t('sharedMedia.you'), unknown: t('common.thryftUser') }),
    [t],
  );

  const allMedia = useMemo<MediaItem[]>(() => {
    if (!conversation?.messages?.length) return [];
    return conversation.messages
      .map((m) => toLocalMediaItem(m, currentUser?.id, conversation.participantProfiles, senderLabels))
      .filter((m): m is MediaItem => m !== null);
  }, [conversation, currentUser?.id, senderLabels]);

  // ── Remote media fetch ──
  // The local store only retains recently scrolled messages. Fetching from
  // the API ensures older media that has scrolled out of cache is visible.
  const [remoteMedia, setRemoteMedia] = useState<MediaItem[]>([]);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  // In-flight guard lives in a ref so the mount effect can't double-fire.
  const loadingRef = useRef(false);
  // The media endpoint is newest-first, keyset-paginated (`before` cursor
  // echoed as nextCursor) — the grid pages honestly instead of pretending
  // the first server window is the whole library.
  const PAGE_SIZE = 90;

  const fetchRemotePage = useCallback(async (before?: string) => {
    if (!conversationId || loadingRef.current) return;
    loadingRef.current = true;
    setRemoteLoading(true);
    setRemoteError(false);
    try {
      const page = await fetchConversationMediaFromApi(conversationId, {
        limit: PAGE_SIZE,
        before,
      });
      const mapped: MediaItem[] = page.items
        .map((it) => toRemoteMediaItem(it, currentUser?.id, conversation?.participantProfiles, senderLabels))
        .filter((m): m is MediaItem => m !== null);
      setRemoteMedia((prev) => {
        if (!before) return mapped;
        // Appending a page — dedupe on id so a message deleted between
        // pages or a boundary overlap never renders twice.
        const seen = new Set(prev.map((m) => m.id));
        return [...prev, ...mapped.filter((m) => !seen.has(m.id))];
      });
      setHasMore(page.hasMore);
      setNextCursor(page.nextCursor);
    } catch {
      setRemoteError(true);
    } finally {
      loadingRef.current = false;
      setRemoteLoading(false);
    }
  }, [conversationId, currentUser?.id, conversation?.participantProfiles, senderLabels]);

  useEffect(() => {
    void fetchRemotePage();
  }, [fetchRemotePage]);

  const handleLoadMore = useCallback(() => {
    if (hasMore && nextCursor && !loadingRef.current) {
      void fetchRemotePage(nextCursor);
    }
  }, [hasMore, nextCursor, fetchRemotePage]);

  // Merge local + remote, deduplicating by id (local takes priority).
  const mergedMedia = useMemo<MediaItem[]>(
    () => mergeMediaItems(allMedia, remoteMedia),
    [allMedia, remoteMedia],
  );

  const photos = useMemo(() => mergedMedia.filter((m) => !m.isVideo), [mergedMedia]);
  const videos = useMemo(() => mergedMedia.filter((m) => m.isVideo), [mergedMedia]);

  const showFilter =
    photos.length >= FILTER_THRESHOLD && videos.length >= FILTER_THRESHOLD;

  const filteredMedia = useMemo(() => {
    if (filter === 'photos') return photos;
    if (filter === 'videos') return videos;
    return mergedMedia;
  }, [mergedMedia, photos, videos, filter]);

  const handlePress = (item: MediaItem) => {
    haptic.light();
    navigation.navigate('ChatMediaPreview', {
      mediaUri: item.mediaUri,
      mediaType: item.isVideo ? 'video' : 'image',
      senderLabel: item.senderLabel,
      timestamp: item.timestamp });
  };

  const enterSelectionMode = (item: MediaItem) => {
    haptic.medium();
    setSelectionMode(true);
    setSelectedIds(new Set([item.id]));
  };

  const toggleSelection = (item: MediaItem) => {
    haptic.selection();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(item.id)) {
        next.delete(item.id);
      } else {
        next.add(item.id);
      }
      return next;
    });
  };

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }, []);

  // Delete-for-me hits the real per-message endpoint for every selected
  // item — local store and the remote page state only drop the ids the
  // server confirmed. A silent local-only delete would let the media
  // reappear on the next fetch.
  const handleDelete = () => {
    if (selectedIds.size === 0 || !conversation) return;
    haptic.heavy();
    setDeleteConfirmVisible(true);
  };

  const confirmDelete = useCallback(async () => {
    setDeleteConfirmVisible(false);
    if (selectedIds.size === 0 || !conversation) return;
    const ids = [...selectedIds];
    setIsDeleting(true);
    const results = await Promise.allSettled(
      ids.map((id) => deleteConversationMessageOnApi(conversationId, id, 'me')),
    );
    const removedIds = new Set(ids.filter((_, i) => results[i].status === 'fulfilled'));
    const failedCount = ids.length - removedIds.size;
    if (removedIds.size > 0) {
      replaceConversationMessages(
        conversationId,
        conversation.messages.filter((m) => !removedIds.has(m.id)),
      );
      setRemoteMedia((prev) => prev.filter((m) => !removedIds.has(m.id)));
    }
    setIsDeleting(false);
    if (failedCount === 0) {
      exitSelectionMode();
      show(t('sharedMedia.deleteSuccess'), 'success');
    } else {
      // Keep the still-selected failed items in selection mode so the user
      // can see exactly what did not delete and retry.
      setSelectedIds(new Set(ids.filter((id) => !removedIds.has(id))));
      show(t('sharedMedia.deleteError', { count: failedCount, plural: failedCount === 1 ? '' : 's' }), 'error');
    }
  }, [selectedIds, conversation, conversationId, replaceConversationMessages, exitSelectionMode, show, t]);

  // Exit selection mode on back when active
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (e) => {
      if (selectionMode) {
        e.preventDefault();
        exitSelectionMode();
      }
    });
    return unsubscribe;
  }, [navigation, selectionMode, exitSelectionMode]);

  const subtitle =
    mergedMedia.length > 0
      ? t('sharedMedia.summary', { photoCount: photos.length, photoPlural: photos.length === 1 ? '' : 's', videoCount: videos.length, videoPlural: videos.length === 1 ? '' : 's' })
      : undefined;

  const renderItem = ({ item }: { item: MediaItem }) => {
    const selected = selectedIds.has(item.id);
    return (
      <AnimatedPressable
        style={[
          styles.thumbWrap,
          { width: thumbSize, height: thumbSize },
          selectionMode && selected && styles.thumbSelected,
        ]}
        onPress={() =>
          selectionMode ? toggleSelection(item) : handlePress(item)
        }
        onLongPress={() =>
          selectionMode ? undefined : enterSelectionMode(item)
        }
        activeOpacity={0.85}
        scaleValue={0.97}
        hapticFeedback="light"
        accessibilityLabel={
          selectionMode
            ? t('sharedMedia.selectItem', {
                action: selected ? t('sharedMedia.deselect') : t('sharedMedia.select'),
                type: item.isVideo ? t('sharedMedia.video') : t('sharedMedia.photo'),
              })
            : item.isVideo
              ? t('sharedMedia.viewSharedVideo')
              : t('sharedMedia.viewSharedPhoto')
        }
        accessibilityHint={
          selectionMode ? t('sharedMedia.selectHint') : undefined
        }
        accessibilityRole="button"
        accessibilityState={selectionMode ? { selected } : undefined}
      >
        {item.isVideo ? (
          <View style={[styles.thumb, styles.videoTile, { width: thumbSize, height: thumbSize }]}>
            {item.thumbnailUri ? (
              <ExpoImage
                source={{ uri: item.thumbnailUri }}
                style={[styles.thumb, { width: thumbSize, height: thumbSize }]}
                contentFit="cover"
                cachePolicy="memory-disk"
                recyclingKey={item.thumbnailUri}
                accessibilityLabel={t('sharedMedia.videoThumbnail')}
              />
            ) : null}
          </View>
        ) : (
          <CachedImage
            uri={item.mediaUri}
            style={[styles.thumb, { width: thumbSize, height: thumbSize }]}
            contentFit="cover"
          />
        )}
        {item.isVideo && !selectionMode && (
          <View style={styles.videoBadge}>
            <AppIcon concept="play" variant="filled" size="standard" color="scrimTextPrimary" decorative />
          </View>
        )}
        {selectionMode && (
          <View style={styles.checkOverlay}>
            <View
              style={[
                styles.checkCircle,
                selected
                  ? styles.checkCircleFilled
                  : styles.checkCircleEmpty,
              ]}
            >
              {selected && (
                <AppIcon
                  concept="check"
                  size="xs"
                  color="textInverse"
                  decorative
                />
              )}
            </View>
          </View>
        )}
      </AnimatedPressable>
    );
  };

  const selectionHeader = (
    <FlagshipHeader
      title={t('sharedMedia.selectedCount', { count: selectedIds.size })}
      onBack={exitSelectionMode}
      backIcon="close"
      rightAction={
        <AnimatedPressable
          onPress={handleDelete}
          disabled={selectedIds.size === 0 || isDeleting}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={t('sharedMedia.deleteSelected')}
          accessibilityHint={t('sharedMedia.removeSelectedHint', { count: selectedIds.size, plural: selectedIds.size === 1 ? '' : 's' })}
          accessibilityState={{ busy: isDeleting, disabled: selectedIds.size === 0 || isDeleting }}
          scaleValue={0.97}
          hapticFeedback="medium"
          activeOpacity={0.7}
        >
          {isDeleting ? (
            <ActivityIndicator size="small" color={colors.dangerText} />
          ) : (
            <AppIcon
              concept="delete"
              size="standard"
              color={selectedIds.size === 0 ? 'textMuted' : 'dangerText'}
              decorative
            />
          )}
        </AnimatedPressable>
      }
    />
  );

  return (
    <FlagshipScreen
      header={
        selectionMode ? (
          selectionHeader
        ) : (
          <FlagshipHeader
            title={t('sharedMedia.title')}
            subtitle={subtitle}
            onBack={() => navigation.goBack()}
          />
        )
      }
      scrollEnabled={false}
    >
      {showFilter && !selectionMode && (
        <View style={styles.filterRow}>
          {(['all', 'photos', 'videos'] as Filter[]).map((f) => {
            const active = filter === f;
            const label =
              f === 'all'
                ? t('sharedMedia.filterAll')
                : f === 'photos'
                  ? t('sharedMedia.filterPhotos')
                  : t('sharedMedia.filterVideos');
            return (
              <AnimatedPressable
                key={f}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => {
                  haptic.selection();
                  setFilter(f);
                }}
                activeOpacity={0.7}
                scaleValue={0.97}
                hapticFeedback="selection"
                accessibilityRole="tab"
                accessibilityLabel={t('sharedMedia.filter', { label })}
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {label}
                </Text>
              </AnimatedPressable>
            );
          })}
        </View>
      )}

      {filteredMedia.length === 0 && !remoteLoading ? (
        remoteError ? (
          // A failed fetch is an error state, never "no media yet".
          <EmptyState
            icon="cloud-offline-outline"
            title={t('sharedMedia.loadError')}
            subtitle={t('sharedMedia.loadErrorSubtitle')}
            ctaLabel={t('common.retry')}
            onCtaPress={() => { void fetchRemotePage(); }}
          />
        ) : (
          <EmptyState
            icon="images-outline"
            title={t('sharedMedia.noMedia')}
            subtitle={t('sharedMedia.noMediaSubtitle')}
            ctaLabel={t('common.goBack')}
            onCtaPress={() => navigation.goBack()}
          />
        )
      ) : (
        <FlashList
          data={filteredMedia}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          numColumns={COLS}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={{ height: GAP }} />}
          showsVerticalScrollIndicator={false}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={ListPrefetch.feed}
          ListFooterComponent={
            remoteLoading ? (
              <View style={styles.footerLoading}>
                <ActivityIndicator size="small" color={colors.textMuted} />
              </View>
            ) : remoteError ? (
              // Fetch failure with content still on screen — a quiet retry
              // row instead of a swallowed error. Retries resume the keyset
              // page that failed (nextCursor), not page one.
              <AnimatedPressable
                style={styles.footerRetry}
                onPress={() => { void fetchRemotePage(nextCursor ?? undefined); }}
                activeOpacity={0.7}
                scaleValue={0.98}
                hapticFeedback="light"
                accessibilityRole="button"
                accessibilityLabel={t('sharedMedia.loadError')}
              >
                <Text style={[styles.footerRetryText, { color: colors.brand }]}>
                  {t('sharedMedia.loadError')}
                </Text>
              </AnimatedPressable>
            ) : null
          }
        />
      )}
      <ConfirmationSheet
        visible={deleteConfirmVisible}
        onDismiss={() => setDeleteConfirmVisible(false)}
        title={t('sharedMedia.deleteConfirmTitle')}
        message={t('sharedMedia.deleteConfirmMessage', { count: selectedIds.size, plural: selectedIds.size === 1 ? '' : 's' })}
        confirmLabel={t('common.delete')}
        variant="danger"
        onConfirm={() => { void confirmDelete(); }}
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    listContent: {
      paddingHorizontal: Space.md,
      paddingTop: Space.sm,
      paddingBottom: ChromeGeometry.screenBottomInset },
    footerLoading: {
      paddingVertical: Space.lg,
      alignItems: 'center' },
    footerRetry: {
      paddingVertical: Space.lg,
      alignItems: 'center' },
    footerRetryText: {
      fontSize: TypographyV2.body.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily },
    filterRow: {
      flexDirection: 'row',
      gap: Space.sm,
      paddingHorizontal: Space.md,
      paddingBottom: Space.sm },
    filterChip: {
      minHeight: Control.chrome,
      paddingHorizontal: Space.md,
      borderRadius: Radius.full,
      backgroundColor: colors.surfaceAlt,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center' },
    filterChipActive: {
      backgroundColor: colors.textPrimary,
      borderColor: colors.textPrimary },
    filterText: {
      fontSize: TypographyV2.meta.size,
      fontFamily: TypographyV2.bodyStrong.fontFamily,
      color: colors.textSecondary },
    filterTextActive: {
      color: colors.textInverse },
    thumbWrap: {
      borderRadius: Radius.sm,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
      marginRight: GAP,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border },
    thumbSelected: {
      borderColor: colors.brand,
      borderWidth: Stroke.emphasis,
      opacity: 0.7 },
    thumb: {
      borderRadius: Radius.sm },
    videoTile: {
      backgroundColor: colors.surfaceAlt,
      justifyContent: 'center',
      alignItems: 'center' },
    videoBadge: {
      position: 'absolute',
      top: '50%',
      left: '50%',
      marginTop: -VIDEO_PLAY_BADGE / 2,
      marginLeft: -VIDEO_PLAY_BADGE / 2,
      width: VIDEO_PLAY_BADGE,
      height: VIDEO_PLAY_BADGE,
      borderRadius: Radius.full,
      backgroundColor: colors.overlay,
      justifyContent: 'center',
      alignItems: 'center' },
    checkOverlay: {
      position: 'absolute',
      top: Space.xs,
      right: Space.xs,
      width: CHECK_SIZE,
      height: CHECK_SIZE,
      justifyContent: 'center',
      alignItems: 'center' },
    checkCircle: {
      width: CHECK_SIZE,
      height: CHECK_SIZE,
      borderRadius: Radius.full,
      justifyContent: 'center',
      alignItems: 'center',
      borderWidth: Stroke.standard },
    checkCircleEmpty: {
      backgroundColor: colors.overlay,
      borderColor: colors.scrimTextPrimary },
    checkCircleFilled: {
      backgroundColor: colors.brand,
      borderColor: colors.brand },
    deleteBtn: {
      width: Control.hit,
      height: Control.hit,
      justifyContent: 'center',
      alignItems: 'center' } });
}
