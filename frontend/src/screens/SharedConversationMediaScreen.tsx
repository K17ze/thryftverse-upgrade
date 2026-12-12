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
import { ChromeGeometry, Space, Radius, Control, Stroke, FeedLayout } from '../theme/designTokens';
import { TypographyV2, numericNumericMetaStyle, typographyV2Style } from '../theme/typography.v2';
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
  buildMediaGridEntries,
  mergeMediaItems,
  toLocalMediaItem,
  toRemoteMediaItem,
  type MediaGridEntry,
  type SharedMediaItem,
} from '../utils/conversationMedia';

type Props = NativeStackScreenProps<RootStackParamList, 'SharedConversationMedia'>;

/**
 * A shared-media library is a three-up grid on every phone: the density a
 * person scans thumbnails with, and the density this app already ships for its
 * other personal media library (ClosetMediaGrid). It is deliberately NOT the
 * browse-feed column ladder, which exists to show product cards with title and
 * price chrome at two columns on a phone.
 *
 * The density is this surface's decision. The geometry is not: the gutter, the
 * content inset and the tile width come from the published FeedLayout contract,
 * so the tiles land on the same 16pt keyline as every other grid in the app.
 * Half the gutter lives in each cell, the rest in the content inset —
 * `FeedLayout.gridContentInset` plus `CELL_PAD` equals `FeedLayout.gridEdgeMargin`,
 * and `FeedLayout.tileWidth` is the tile width that arithmetic produces.
 */
const GRID_COLUMNS = 3;
const GRID_GAP = FeedLayout.gridGap;
const CELL_PAD = GRID_GAP / 2;
const CONTENT_INSET = FeedLayout.gridContentInset;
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
  // Tile width from the published grid contract, not local arithmetic.
  const tileEdge = FeedLayout.tileWidth(width, GRID_COLUMNS);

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
  //
  // The memo is keyed on the strings themselves, not on `t`. These labels feed
  // the media fetch, and that fetch is what the mount effect runs: keyed on the
  // translator's identity, a re-created `t` — a language change, a provider
  // re-render — would change the callback identity, re-fire the mount effect,
  // set state, and loop. Keyed on the words, the fetch only re-runs when the
  // words actually change.
  const youLabel = t('sharedMedia.you');
  const unknownSenderLabel = t('common.thryftUser');
  const senderLabels = useMemo(
    () => ({ you: youLabel, unknown: unknownSenderLabel }),
    [youLabel, unknownSenderLabel],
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

  // A filter is offered when it can actually change what the grid shows.
  // The rule here used to be "six or more of BOTH types", which left a
  // conversation with thirty photos and one video with no way to see the
  // photos on their own — while finding that one video is exactly the task a
  // media library is opened for. Both types must exist for a type filter to
  // mean anything: with photos only, a "Photos" chip is just "All" again.
  const showFilter = photos.length > 0 && videos.length > 0;
  const filterCounts: Record<Filter, number> = {
    all: mergedMedia.length,
    photos: photos.length,
    videos: videos.length,
  };

  const filteredMedia = useMemo(() => {
    if (filter === 'photos') return photos;
    if (filter === 'videos') return videos;
    return mergedMedia;
  }, [mergedMedia, photos, videos, filter]);

  // A library is read in day sections: the question is "the photo from last
  // month", and a flat grid of a hundred thumbnails answers it only by
  // scrolling. The sections exist because mergeMediaItems gave both sources
  // one ordering.
  const gridEntries = useMemo<MediaGridEntry[]>(
    () => buildMediaGridEntries(filteredMedia),
    [filteredMedia],
  );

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
      show(t('sharedMedia.deleteError'), 'error');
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

  // The header states what the library holds. This sentence used to be built
  // by the component — `photoPlural: photos.length === 1 ? '' : 's'` — and
  // handed to the catalogue as a parameter, which meant all thirteen
  // translations, every one of which carries its own `{{photoPlural}}` slot,
  // were being filled with English grammar: a Russian reader saw
  // "2 фотоs". Only the count crosses the boundary now, and each language
  // selects its own form. A part is stated only when it exists, so a
  // photo-only library no longer reports "0 videos".
  const summaryParts: string[] = [];
  if (photos.length > 0) {
    summaryParts.push(t('sharedMedia.summaryPhotos', { count: photos.length }));
  }
  if (videos.length > 0) {
    summaryParts.push(t('sharedMedia.summaryVideos', { count: videos.length }));
  }
  // The join is punctuation, not copy — the separator already sat inside the
  // translated strings this replaces.
  const subtitle = summaryParts.length > 0 ? summaryParts.join(' · ') : undefined;

  // The grid renders two entry kinds from one list: a day heading that spans
  // the full row, and a media cell that keeps the default single-column span.
  // Keeping it one list keeps one virtualiser and one scroll — the headings are
  // part of the grid's own structure, not a second scroller bolted above it.
  const renderEntry = ({ item }: { item: MediaGridEntry }) => {
    if (item.kind === 'heading') {
      // A section heading is not a card. Flat canvas, one line of bold small
      // type, no container and no stroke: the tiles below it are the content.
      return (
        <View style={styles.dayHeading} accessibilityRole="header">
          <Text style={styles.dayHeadingText}>{item.label}</Text>
        </View>
      );
    }

    const media = item.item;
    const selected = selectedIds.has(media.id);
    return (
      <View style={styles.cell}>
        <AnimatedPressable
          style={[
            styles.thumbWrap,
            { width: tileEdge, height: tileEdge },
            selectionMode && selected && styles.thumbSelected,
          ]}
          onPress={() =>
            selectionMode ? toggleSelection(media) : handlePress(media)
          }
          onLongPress={() =>
            selectionMode ? undefined : enterSelectionMode(media)
          }
          activeOpacity={0.85}
          scaleValue={0.97}
          hapticFeedback="light"
          accessibilityLabel={
            selectionMode
              ? t('sharedMedia.selectItem', {
                  action: selected ? t('sharedMedia.deselect') : t('sharedMedia.select'),
                  type: media.isVideo ? t('sharedMedia.video') : t('sharedMedia.photo'),
                })
              : media.isVideo
                ? t('sharedMedia.viewSharedVideo')
                : t('sharedMedia.viewSharedPhoto')
          }
          accessibilityHint={
            selectionMode ? t('sharedMedia.selectHint') : undefined
          }
          accessibilityRole="button"
          accessibilityState={selectionMode ? { selected } : undefined}
        >
          {media.isVideo ? (
            <View style={[styles.thumb, styles.videoTile, { width: tileEdge, height: tileEdge }]}>
              {media.thumbnailUri ? (
                <ExpoImage
                  source={{ uri: media.thumbnailUri }}
                  style={[styles.thumb, { width: tileEdge, height: tileEdge }]}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  recyclingKey={media.thumbnailUri}
                  accessibilityLabel={t('sharedMedia.videoThumbnail')}
                />
              ) : null}
            </View>
          ) : (
            <CachedImage
              uri={media.mediaUri}
              style={[styles.thumb, { width: tileEdge, height: tileEdge }]}
              contentFit="cover"
            />
          )}
          {media.isVideo && !selectionMode && (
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
      </View>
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
          accessibilityHint={t('sharedMedia.removeSelectedHint')}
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
                // The count the chip yields is visible, so it has to be
                // announced too. It is a number, not a sentence: no language
                // has to agree on how to phrase it.
                accessibilityValue={{ text: String(filterCounts[f]) }}
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>
                  {label}
                </Text>
                <Text style={[styles.filterCount, active && styles.filterCountActive]}>
                  {filterCounts[f]}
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
          data={gridEntries}
          keyExtractor={(entry) => entry.key}
          renderItem={renderEntry}
          numColumns={GRID_COLUMNS}
          getItemType={(entry) => entry.kind}
          overrideItemLayout={(layout, entry, _index, maxColumns) => {
            // A day heading occupies the whole row. The span is clamped to the
            // column count the list is actually rendering — the same guard every
            // other spanned row in this app applies.
            if (entry.kind === 'heading') {
              layout.span = Math.max(1, Math.min(GRID_COLUMNS, maxColumns));
            }
          }}
          contentContainerStyle={styles.listContent}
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
        message={t('sharedMedia.deleteConfirmMessage')}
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
      // The grid's published inset, not a screen-local padding. `gridContentInset`
      // plus the half-gutter every cell carries is exactly what lands a tile's
      // visible edge on `FeedLayout.gridEdgeMargin` — the 16pt keyline every
      // other media grid in this app uses. The filter row above already sits on
      // that keyline, so chips and tiles align.
      paddingHorizontal: CONTENT_INSET,
      paddingTop: Space.sm,
      paddingBottom: ChromeGeometry.screenBottomInset },
    cell: {
      // The gutter belongs to the cell, not the tile: the list sizes cells from
      // its own content box, so a per-tile margin would only shrink the media
      // and leave the gutter wherever the layout manager pleased.
      paddingHorizontal: CELL_PAD,
      paddingBottom: GRID_GAP },
    dayHeading: {
      // Same horizontal padding as a cell, so the heading starts on the same
      // keyline as the tiles under it rather than sitting inside the gutter.
      paddingHorizontal: CELL_PAD,
      paddingTop: Space.lg,
      paddingBottom: Space.sm },
    dayHeadingText: {
      // The one role this design system permits capitals for, used for the
      // reason it exists: a section heading has to read as a heading and not as
      // prose. Colour, not a container, is what separates it from the grid.
      ...typographyV2Style('label'),
      color: colors.textPrimary },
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
      flexDirection: 'row',
      gap: Space.smPlus,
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
    filterCount: {
      // A count is a number, so it gets the number treatment: tabular figures,
      // so 9 and 11 occupy the same width and the chips do not shuffle when a
      // page loads. It is the quietest thing inside the chip.
      ...numericNumericMetaStyle,
      color: colors.textMuted },
    filterCountActive: {
      color: colors.textInverse,
      opacity: 0.72 },
    thumbWrap: {
      borderRadius: Radius.sm,
      overflow: 'hidden',
      backgroundColor: colors.surfaceAlt,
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
