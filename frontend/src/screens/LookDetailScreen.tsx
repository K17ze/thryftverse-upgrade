import React, { useState, useCallback, useMemo } from 'react';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  View,
  StyleSheet,
  useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlashList } from '@shopify/flash-list';
import { useRoute, useNavigation, RouteProp } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useStore } from '../store/useStore';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { Space, FeedLayout } from '../theme/designTokens';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { useAnalyticsEvent } from '../hooks/useAnalyticsEvent';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import type { SupportedCurrencyCode } from '../constants/currencies';
import { LookSocialActions } from '../components/look/LookSocialActions';
import { LookCommentsSheet } from '../components/look/LookCommentsSheet';
import type { HydratedLookTag } from '../components/look/LookHotspots';
import { type LookApiItem } from '../services/looksApi';
import { resolveLookTemplate } from '../utils/lookTemplates';
import { FullscreenMediaViewer } from '../components/product';
import { ConfirmationSheet } from '../components/ConfirmationSheet';
import {
  useLookDetailData,
  useRelatedLooks,
  useCreatorFollow,
  useLookDetailActions,
  useLookMedia,
  useLookInspect,
  useLookTagHydration } from '../hooks/lookdetail';
import { LookDetailNavBar } from '../components/lookdetail/LookDetailNavBar';
import { LookDetailHero } from '../components/lookdetail/LookDetailHero';
import { LookDetailInfoSection } from '../components/lookdetail/LookDetailInfoSection';
import { LookExploreTile } from '../components/lookdetail/LookExploreTile';
import { LookExploreFilterRail, LookExploreFilteredEmpty } from '../components/lookdetail/LookExploreFilterRail';
import { ExploreSeam, ExploreFooter, ExploreEmpty } from '../components/lookdetail/LookExploreStates';
import { LookInspectSheet } from '../components/lookdetail/LookInspectSheet';
import { LookEditSheet } from '../components/lookdetail/LookEditSheet';
import { LookOverflowMenu } from '../components/lookdetail/LookOverflowMenu';
import { LookSaveToBoardSheet } from '../components/look/LookSaveToBoardSheet';
import { LookDetailLoadingState, LookDetailErrorState } from '../components/lookdetail/LookDetailStates';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { CreatorCredentialDisclosure } from '../creator/publish/CreatorCredentialDisclosure';

type NavT = NativeStackNavigationProp<RootStackParamList>;
type RouteT = RouteProp<RootStackParamList, 'LookDetail'>;

export default function LookDetailScreen() {
  const route = useRoute<RouteT>();
  const navigation = useNavigation<NavT>();
  const haptic = useHaptic();
  const { show } = useToast();
  const { t } = useAppTranslation('looks');
  const { t: tDetail } = useAppTranslation('lookDetail');
  const analyticsEvent = useAnalyticsEvent();
  const { formatFromFiat, currencyCode } = useFormattedPrice();
  const currentUser = useStore((state) => state.currentUser);
  const { colors } = useAppTheme();
  const { width: SCREEN_W } = useWindowDimensions();
  /* Column count is the published ladder's decision, not this screen's.
   * It previously hard-coded 3, which is what the ladder returns from 590 dp up —
   * so on every phone (360–540 dp) it rendered three tiles where the design system
   * specifies two: roughly 118 dp wide instead of 178 dp on a 390 dp window. The
   * rhythm this grid is after comes from the aspect-ratio cycle in the tile heights,
   * not from squeezing an extra column onto a narrow screen. */
  const exploreColumns = useMemo(() => FeedLayout.columnsFor(SCREEN_W), [SCREEN_W]);
  // Rendered tile width for the related-looks masonry — the same published
  // formula the discovery grids use, so each cover can be delivered through
  // the resolution ladder (derivative/CDN resize) instead of a full-res
  // original pulled into a ~120-190pt slot.
  const exploreTileWidth = useMemo(
    () => FeedLayout.tileWidth(SCREEN_W, exploreColumns),
    [SCREEN_W, exploreColumns],
  );
  const styles = useMemo(() => createStyles(colors), [colors]);

  const { lookId } = route.params ?? {};

  // ── Domain hooks — the screen orchestrates, the hooks own the state ──
  const {
    look,
    isLoading,
    loadError,
    commentCount,
    setCommentCount,
    loadLook,
    applyLookUpdate,
    reportFirstMedia } = useLookDetailData(lookId);

  const isOwner = look?.creatorId === currentUser?.id;

  const {
    creatorProfile,
    isFollowing,
    followBusy,
    handleFollow } = useCreatorFollow(look, currentUser?.id);

  const {
    relatedLooks,
    relatedLoading,
    relatedLoadingMore,
    relatedHasMore,
    relatedError,
    loadMoreRelated,
    retryRelatedFetch,
    retryLoadMore } = useRelatedLooks(look);

  const {
    mediaPages,
    compositionDocument,
    compositionPage,
    resolvedHeroAspectRatio,
    heroHeight,
    fullscreenVisible,
    fullscreenIndex,
    setFullscreenIndex,
    openFullscreen,
    closeFullscreen,
    setActiveMediaIndex,
    activeMediaSource } = useLookMedia(look, SCREEN_W);

  const creatorCredentialAssetIds = useMemo(() => {
    const ids = new Set<string>(typeof look?.mediaAssetId === 'string' ? [look.mediaAssetId] : []);
    for (const page of compositionDocument?.pages ?? []) for (const layer of page.layers) {
      if (layer.type !== 'media') continue;
      const id = (layer.payload as Record<string, unknown>).mediaAssetId;
      if (typeof id === 'string') ids.add(id);
      const maskId = (layer as unknown as Record<string, unknown>).maskMediaAssetId;
      if (typeof maskId === 'string') ids.add(maskId);
    }
    return [...ids];
  }, [compositionDocument, look?.mediaAssetId]);

  const {
    inspectTag,
    closeInspect,
    handleTagTap,
    handleViewDetails } = useLookInspect(look);

  const {
    overflowVisible,
    openOverflow,
    closeOverflow,
    confirmSheet,
    setConfirmSheet,
    repostBusy,
    canSaveVideo,
    saveVideoBusy,
    editSheetVisible,
    closeEditSheet,
    saveLookEdit,
    handleShare,
    handleSaveVideo,
    handleEdit,
    handleRecreate,
    handleRepost,
    handleReport,
    handleDelete,
    handleCreatorPress } = useLookDetailActions({
    look,
    isOwner,
    currentUserId: currentUser?.id,
    // The video the person is looking at, when the hero presents one slide at
    // a time: the row and the save are both planned for that media.
    activeMediaSource,
    // A confirmed edit PATCH propagates to the held look — the screen
    // shows the new title/caption/visibility/status without a refetch.
    onLookUpdated: applyLookUpdate });

  const [commentsVisible, setCommentsVisible] = useState(false);
  // Board picker (wave 87) — "Save to board" from the overflow menu. The
  // look is loaded by the time the menu can open, so the sheet only renders
  // with a held look.
  const [saveToBoardVisible, setSaveToBoardVisible] = useState(false);

  // ── Related-feed tag filter (Pinterest `related_pins_filter_rep`) ──
  // The chip vocabulary is the source look's own tag labels — the same
  // labels the backend ranks /looks/:id/related by. Filtering renders a
  // subset of the fetched pages; pagination continues unfiltered so a
  // reset never costs a refetch.
  const [activeTagFilter, setActiveTagFilter] = useState<string | null>(null);
  const tagFilterOptions = useMemo(() => {
    if (!look) return [] as string[];
    const seen = new Set<string>();
    for (const tag of look.tags) {
      if (tag.label) seen.add(tag.label);
    }
    return [...seen];
  }, [look]);
  const visibleRelatedLooks = useMemo(
    () => (activeTagFilter
      ? relatedLooks.filter((l) => l.tags?.some((tag) => tag.label === activeTagFilter))
      : relatedLooks),
    [relatedLooks, activeTagFilter],
  );
  // A look id swap resets the filter — the chips belong to this look.
  const lookIdRefFilterKey = look?.id;
  const prevFilterLookRef = React.useRef(lookIdRefFilterKey);
  if (prevFilterLookRef.current !== lookIdRefFilterKey) {
    prevFilterLookRef.current = lookIdRefFilterKey;
    if (activeTagFilter) setActiveTagFilter(null);
  }

  // ── Lens affordance (Pinterest pin-closeup visual-search button) ──
  // Resolves the media on screen to a still the visual-search endpoint can
  // read: image page → its uri; video page → its poster; composition look
  // → the rendered artifact (or poster when it rendered to video).
  const visualSearchUri = useMemo(() => {
    if (!look) return null;
    if (activeMediaSource) {
      if (activeMediaSource.mediaType === 'image') return activeMediaSource.mediaUrl;
      const page = mediaPages.find((p) => p.uri === activeMediaSource.mediaUrl);
      return page?.posterUri ?? look.posterUrl ?? null;
    }
    return look.mediaType === 'video' ? look.posterUrl ?? null : look.mediaUrl ?? null;
  }, [look, activeMediaSource, mediaPages]);
  const handleVisualSearch = useCallback(() => {
    if (!visualSearchUri) return;
    haptic.light();
    navigation.navigate('VisualSearch', { initialImageUri: visualSearchUri });
  }, [navigation, haptic, visualSearchUri]);

  // R63: hydrate each tag's listingId with live price/sold state via the
  // shared listing-detail query cache — the tag must never present a stale
  // baked-in snapshot as live.
  const tags: HydratedLookTag[] = useLookTagHydration(look?.tags ?? []);

  // The inspect sheet snapshots the tag at tap time — re-resolve it against
  // the hydrated array so a sale that landed between render and tap is
  // still reflected honestly.
  const liveInspectTag = inspectTag
    ? tags.find((t) => t.id === inspectTag.id) ?? inspectTag
    : null;

  const captionText = look?.caption || look?.title || '';

  const creatorDisplayName =
    creatorProfile?.user?.displayName || look?.creator.username || 'unknown';
  const creatorHandle = look?.creator.username ?? 'unknown';
  const followerCount = creatorProfile?.stats?.followerCount;

  const goBack = useCallback(() => navigation.goBack(), [navigation]);

  // Hoisted stable callbacks for LookSocialActions — avoids inline arrows
  // that would break React.memo and cause unnecessary re-renders.
  const handleCommentPress = useCallback(() => setCommentsVisible(true), []);
  const handleSignInRequired = useCallback(() => {
    show(t('detail.signInEngagement'), 'info');
    navigation.navigate('Login');
  }, [show, t, navigation]);

  // Stable callback for explore tile onPress (takes lookId string).
  // Avoids inline arrow at the call site that would break React.memo on
  // LookMasonryTile (audit item-29 §5.4).
  const handleRelatedLookPress = useCallback(
    (pressedLookId: string) => {
      haptic.light();
      navigation.push('LookDetail', { lookId: pressedLookId });
    },
    [navigation, haptic],
  );

  // Repost-attribution tap — opens the source creator's profile.
  const handleSourceCreatorPress = useCallback(
    (creatorId: string) => {
      navigation.navigate('UserProfile', { userId: creatorId });
    },
    [navigation],
  );

  // Price formatter for LookHotspots — hoisted so the memoized hero gets a
  // stable reference.
  const formatHotspotPrice = useCallback(
    (price: number, code?: string) => formatFromFiat(price, code as SupportedCurrencyCode),
    [formatFromFiat],
  );

  // ── FlashList callbacks for the single-scroll-surface architecture ────────
  // The look detail (hero + info + social + actions) renders as
  // ListHeaderComponent — full-width, above the masonry columns. The related
  // looks render as virtualized masonry items with onEndReached pagination.
  // This is the correct architecture for unlimited scrolling: one scroll
  // surface, proper virtualization, no nested ScrollView + FlashList.

  const renderDetailHeader = useMemo(() => {
    if (!look) return null;
    return (
      <>
        <LookDetailHero
          height={heroHeight}
          width={SCREEN_W}
          compositionDocument={compositionDocument}
          compositionPage={compositionPage}
          mediaPages={mediaPages}
          aspectRatio={resolvedHeroAspectRatio}
          captionText={captionText}
          onFirstMediaLoad={reportFirstMedia}
          onFullscreenRequest={openFullscreen}
          onMediaIndexChange={setActiveMediaIndex}
          tags={tags}
          onTagTap={handleTagTap}
          formatPrice={formatHotspotPrice}
          currencyCode={currencyCode}
          visualSearchUri={visualSearchUri}
          onVisualSearch={handleVisualSearch}
          visualSearchA11yLabel={tDetail('lens.a11y')}
          visualSearchA11yHint={tDetail('lens.hint')}
        />
        <CreatorCredentialDisclosure assetIds={creatorCredentialAssetIds} />

        <LookDetailInfoSection
          look={look}
          captionText={captionText}
          creatorHandle={creatorHandle}
          followerCount={followerCount}
          isOwner={!!isOwner}
          isFollowing={isFollowing}
          followBusy={followBusy}
          onCreatorPress={handleCreatorPress}
          onFollow={handleFollow}
          onSourceCreatorPress={handleSourceCreatorPress}
        />

        {/* Social Actions — like / comment / save / share engagement */}
        <View style={styles.socialWrap}>
          <LookSocialActions
            lookId={look.id}
            initialLikeCount={look.likeCount}
            commentCount={commentCount}
            initialSaveCount={look.saveCount}
            initialLikedByViewer={look.likedByViewer}
            initialSavedByViewer={look.savedByViewer}
            isAuthenticated={!!currentUser?.id}
            onCommentPress={handleCommentPress}
            onSharePress={handleShare}
            onSignInRequired={handleSignInRequired}
            onLikeChange={(liked) => { if (liked) analyticsEvent.like('look', look.id, { surface: 'look_detail', ownerId: look.creatorId }); }}
            onSaveChange={(saved) => { if (saved) analyticsEvent.save('look', look.id, { surface: 'look_detail', ownerId: look.creatorId }); }}
          />
        </View>

        <ExploreSeam />
        <LookExploreFilterRail
          options={tagFilterOptions}
          active={activeTagFilter}
          onSelect={setActiveTagFilter}
        />
      </>
    );
  }, [
    look, heroHeight, SCREEN_W, compositionDocument, compositionPage, creatorCredentialAssetIds, captionText,
    mediaPages, resolvedHeroAspectRatio,
    tags, handleTagTap, formatHotspotPrice, currencyCode,
    visualSearchUri, handleVisualSearch, tDetail,
    tagFilterOptions, activeTagFilter,
    creatorHandle, followerCount, isOwner, isFollowing, handleFollow, followBusy,
    handleCreatorPress, handleSourceCreatorPress,
    commentCount, currentUser?.id, handleShare, handleCommentPress, handleSignInRequired,
    styles,
    // reportFirstMedia feeds the hero carousel's first-decode telemetry hook
    reportFirstMedia,
    openFullscreen,
    // Stable (useCallback with no deps). The hero reports which page is on
    // screen and the save affordance follows it.
    setActiveMediaIndex,
    analyticsEvent,
  ]);

  // Explore tile gutter — tighter gutters (Space.xs = 4px) for discovery
  // density.
  const exploreGap = Space.xs;

  const keyExtractor = useCallback((item: LookApiItem) => item.id, []);

  const renderExploreTile = useCallback(
    ({ item, index }: { item: LookApiItem; index: number }) => (
      <LookExploreTile
        look={item}
        index={index}
        gap={exploreGap}
        onPress={handleRelatedLookPress}
        tileWidth={exploreTileWidth}
      />
    ),
    [handleRelatedLookPress, exploreGap, exploreTileWidth],
  );

  /* Span control — every tile here is span-1, at whatever column count the ladder
     resolves for this window. The rhythm comes from the varying aspect ratios
     (portrait 3:4, marketplace 4:5, square 1:1) in the HEIGHT_RHYTHM cycle, which
     is how these grids actually read in the reference apps; a wide tile is not what
     makes a feed feel authored.

     Declaring maxSpan 1 rather than clamping a returned span-2 afterwards keeps the
     rule in one place. A span that is half of an odd column count (2 of 3) can only
     start at column 0 or 1, and either choice strands the remaining column for its
     whole height — which is the "masonry hole" this surface used to accept by setting
     `optimizeItemArrangement={false}`. Turning arrangement off never removed the hole;
     it only made placement predictable round-robin. With single-column tiles,
     shortest-column placement is strictly better and leaves no gap to explain. */
  const overrideItemLayout = useCallback(
    (layout: { span?: number }, item: LookApiItem, index: number) => {
      const template = resolveLookTemplate(item, index, 1);
      if (template.span > 1) {
        layout.span = Math.min(template.span, exploreColumns);
      }
    },
    [exploreColumns],
  );

  // Footer — full state machine lives in ExploreFooter: loading, error+retry,
  // end state, spacer.
  const renderFooter = useMemo(() => (
    <ExploreFooter
      loading={relatedLoading}
      loadingMore={relatedLoadingMore}
      error={relatedError}
      hasItems={relatedLooks.length > 0}
      hasMore={relatedHasMore}
      onRetryMore={retryLoadMore}
    />
  ), [relatedLoading, relatedLoadingMore, relatedError, relatedLooks.length, relatedHasMore, retryLoadMore]);

  // Empty state — shown when the first page returns zero items or the initial
  // fetch failed. A tag filter that matches nothing in the loaded pages gets
  // Pinterest's filtered-feed empty + reset (`related_pins_filtered_feed_*`),
  // not the generic empty. Distinguishes error (with retry) from truly empty.
  const renderEmpty = useMemo(() => {
    if (activeTagFilter && !relatedLoading && !relatedError) {
      return (
        <LookExploreFilteredEmpty
          tag={activeTagFilter}
          onReset={() => setActiveTagFilter(null)}
        />
      );
    }
    return (
      <ExploreEmpty
        loading={relatedLoading}
        error={relatedError}
        onRetry={retryRelatedFetch}
      />
    );
  }, [activeTagFilter, relatedLoading, relatedError, retryRelatedFetch]);

  if (isLoading) {
    return <LookDetailLoadingState onBack={goBack} />;
  }

  if (!look || loadError) {
    return (
      <LookDetailErrorState
        loadError={loadError}
        onRetry={loadLook}
        onBack={goBack}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      {/* Floating Header — transparent 44pt hit targets; glyph legibility from
          the text-shadow scrim. No circular chrome. Back + overflow only.
          Share lives in the social action rail (LookSocialActions) — not
          duplicated in the header. The three-dots overflow is shown to ALL
          users (context-aware contents), matching Instagram/Pinterest/TikTok
          where every viewer can access secondary actions. */}
      <LookDetailNavBar
        onBack={goBack}
        onOverflow={openOverflow}
        iconColor={colors.scrimTextPrimary}
      />

      {/* Single FlashList scroll surface — the look detail content renders as
          ListHeaderComponent (full-width, above the masonry columns) and the
          related looks render as virtualized masonry items below. This is the
          correct architecture for unlimited scrolling: one scroll surface,
          proper virtualization, no nested ScrollView + FlashList. */}
      <FlashList
        data={visibleRelatedLooks}
        masonry
        numColumns={exploreColumns}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        keyExtractor={keyExtractor}
        ListHeaderComponent={renderDetailHeader}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={renderEmpty}
        renderItem={renderExploreTile}
        overrideItemLayout={overrideItemLayout}
        onEndReached={loadMoreRelated}
        onEndReachedThreshold={ListPrefetch.feed}
        // Shortest-column placement for span-1 tiles. The library default is
        // true; it is stated here because this surface previously opted out of
        // it for a span-2 case the resolver no longer produces.
        optimizeItemArrangement
      />

      {/* Comments Sheet */}
      <LookCommentsSheet
        lookId={look.id}
        lookCreatorId={look.creatorId}
        currentUserId={currentUser?.id}
        visible={commentsVisible}
        onClose={() => setCommentsVisible(false)}
        onCommentCountChange={setCommentCount}
        onCommentPosted={() => analyticsEvent.comment('look', look.id, { surface: 'look_detail', ownerId: look.creatorId })}
        isAuthenticated={!!currentUser?.id}
        onSignInRequired={() => {
          show(t('detail.signInComment'), 'info');
          navigation.navigate('Login');
        }}
      />

      <LookInspectSheet
        tag={liveInspectTag}
        lookId={look.id}
        formatPrice={formatFromFiat}
        onClose={closeInspect}
        onViewDetails={handleViewDetails}
      />

      <LookOverflowMenu
        visible={overflowVisible}
        isOwner={!!isOwner}
        repostBusy={repostBusy}
        canSaveVideo={canSaveVideo}
        saveVideoBusy={saveVideoBusy}
        onClose={closeOverflow}
        onSaveVideo={() => void handleSaveVideo()}
        onSaveToBoard={() => {
          closeOverflow();
          setSaveToBoardVisible(true);
        }}
        onEdit={handleEdit}
        onDelete={handleDelete}
        onRecreate={handleRecreate}
        onRepost={handleRepost}
        onReport={handleReport}
      />

      {/* Board picker — the look lands on the chosen board through the
          canonical op path; the sheet owns its own honest outcomes. The
          saved confirmation's "View board" action lands here: the board
          editor at the saved board's id, so the confirmation is the entry
          into the board. */}
      {look ? (
        <LookSaveToBoardSheet
          visible={saveToBoardVisible}
          onDismiss={() => setSaveToBoardVisible(false)}
          look={look}
          onViewBoard={(board) => {
            haptic.light();
            navigation.navigate('MoodboardEditor', { moodboardId: board.id });
          }}
        />
      ) : null}

      {/* Owner's edit sheet — title / caption / visibility / status. The
          look is loaded at this point (the error states returned above), so
          the sheet only renders with a held look. */}
      {look ? (
        <LookEditSheet
          visible={editSheetVisible}
          onDismiss={closeEditSheet}
          look={look}
          onSave={saveLookEdit}
        />
      ) : null}

      {/* Fullscreen media viewer — opened on single-tap of a carousel page */}
      <FullscreenMediaViewer
        images={mediaPages.map((p) => p.uri)}
        videoUris={mediaPages.filter((p) => p.isVideo).map((p) => p.uri)}
        initialIndex={fullscreenIndex}
        visible={fullscreenVisible}
        onActiveIndexChange={setFullscreenIndex}
        onClose={closeFullscreen}
      />
      <ConfirmationSheet
        visible={confirmSheet.visible}
        onDismiss={() => setConfirmSheet((s) => ({ ...s, visible: false }))}
        title={confirmSheet.title}
        message={confirmSheet.message}
        confirmLabel={confirmSheet.confirmLabel ?? 'Confirm'}
        variant={confirmSheet.variant ?? 'default'}
        onConfirm={() => { confirmSheet.onConfirm(); setConfirmSheet((s) => ({ ...s, visible: false })); }}
      />
    </SafeAreaView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    scrollContent: { paddingBottom: Space.lg },

    // ── Social actions ──
    socialWrap: { marginTop: Space.md } });
}
