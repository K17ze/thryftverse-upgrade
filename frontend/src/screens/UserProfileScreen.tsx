import React, { useState, useCallback, useMemo, useEffect } from 'react';
import {
  View,
  StyleSheet,
  StatusBar,
  useWindowDimensions,
} from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme } from '../theme/ThemeContext';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { Space } from '../theme/designTokens';
import { useStore } from '../store/useStore';
import { RootStackParamList } from '../navigation/types';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import type { ListingApiItem } from '../services/listingsApi';
import type { LookApiItem } from '../services/looksApi';
import type { SellerReviewItem } from '../services/sellerReviewsApi';
import { ProfileSkeleton } from '../components/profile/ProfileSkeleton';
import { ProfileErrorState, ProfileUnavailableState, ProfileBlockedState } from '../components/profile/ProfileStates';
import { ProfileShopTile } from '../components/profile/ProfileShopTile';
import { ProfileLookTile } from '../components/profile/ProfileLookTile';
import { ProfileReviewRow } from '../components/profile/ProfileReviews';
import { boardsTabCount, boardsTabVisible } from '../components/profile/boardItems';
import { type TabKey } from '../components/profile/ProfileTabRail';
import { OfflineBanner } from '../components/OfflineBanner';
import type { ListPaginationFooterState } from '../components/ListPaginationFooter';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { track } from '../analytics';
import {
  useUserProfileData,
  useUserProfileActions,
  useUserProfileScroll,
  COVER_HEIGHT,
  CARD_ASPECT,
  SHOP_COLS,
  LOOK_COLS,
  type UserProfileTab,
  type UserProfileShopSegment,
} from '../hooks/userprofile';
import { useShopInventorySearch } from '../hooks/userprofile/useShopInventorySearch';
import { UserProfileHeader } from '../components/userprofile/UserProfileHeader';
import { UserProfileListStates } from '../components/userprofile/UserProfileListStates';
import { UserProfileList } from '../components/userprofile/UserProfileList';
import { UserProfileTopUtilityRow } from '../components/userprofile/UserProfileTopUtilityRow';
import { UserProfileCollapsedHeader } from '../components/userprofile/UserProfileCollapsedHeader';
import { UserProfileStickyRail } from '../components/userprofile/UserProfileStickyRail';
import { UserProfileSheets } from '../components/userprofile/UserProfileSheets';

type Props = NativeStackScreenProps<RootStackParamList, 'UserProfile'>;

export default function UserProfileScreen({ navigation, route }: Props) {
  // -----------------------------------------------------------------------
  // ALL HOOKS - unconditional, no early returns before this section ends
  // -----------------------------------------------------------------------
  const { colors, isDark } = useAppTheme();
  const { width: screenWidth } = useWindowDimensions();
  const { formatFromFiat } = useFormattedPrice();
  const { t } = useAppTranslation('profile');

  const [activeTab, setActiveTab] = useState<UserProfileTab>('Listings');
  const [shopSegment, setShopSegment] = useState<UserProfileShopSegment>('forsale');

  // UserProfile is a public-only projection. Self-navigation is normalised
  // to the MyProfile tab by the openProfile() resolver before this screen
  // mounts. If a self-ID somehow reaches this screen (e.g. stale deep
  // link), redirect to the owner tab instead of rendering owner data.
  const userId = route.params?.userId;
  const targetUserId = userId;
  const shopSearch = useShopInventorySearch(targetUserId);
  const currentUserId = useStore(s => s.currentUser?.id);
  useEffect(() => {
    if (userId && currentUserId && userId === currentUserId) {
      navigation.replace('MainTabs', { screen: 'Profile' });
    }
  }, [userId, currentUserId, navigation]);

  useEffect(() => {
    if (userId && userId !== currentUserId) {
      track('profile_viewed', { user_id: userId });
    }
  }, [userId, currentUserId]);

  // Data lifecycle: profile aggregate + tab-scoped infinite queries, seller
  // trust, focus-refetch, readiness milestones, and every
  // derived display field / list projection.
  const {
    activeQuery,
    isLoadingProfile,
    profileError,
    stats,
    viewer,
    targetProfile,
    displayUsername,
    displayHandle,
    displayAvatar,
    displayCover,
    memberSince,
    sellerTrust,
    awayState,
    traderDisclosure,
    storefrontSummary,
    activeCount,
    soldCount,
    lookCount,
    reviewCount,
    boards,
    boardsLoading,
    boardsError,
    boardsHasMore,
    listData,
    shopRailItems,
    isRefreshing,
    reviewSummary,
    handleLoadMore,
    retryNextPage,
    handleRefresh,
    refetchProfile,
    refetchReviews,
  } = useUserProfileData(targetUserId, activeTab, shopSegment, { q: shopSearch.query, sort: shopSearch.sortParameter });

  const currentDestination: string = activeTab === 'Listings' ? `${activeTab}-${shopSegment}` : activeTab;

  // Scroll chrome: shared scroll position, collapsed-header / sticky-rail
  // visibility, animated + web scroll handlers, per-destination offsets.
  const {
    reducedMotion,
    scrollY,
    collapsedShared,
    stickyShared,
    stickyThreshold,
    collapsedVisible,
    stickyRailVisible,
    listRef,
    scrollHandler,
    handleContentSizeChange,
    onTabRailLayout,
  } = useUserProfileScroll(currentDestination);

  // Actions: follow/block/report mutations plus the sheet state and
  // handlers wired to the hero, collapsed header, rows and sheets.
  const {
    connectionsSheet,
    moreSheetVisible,
    showPassportModal,
    reportSheetVisible,
    blockConfirmVisible,
    restrictConfirmVisible,
    responseComposer,
    reportSheet,
    followPending,
    blockPending,
    restrictPending,
    reportPending,
    handleShare,
    handleCopyLink,
    handleMessageProfile,
    handleFollowToggle,
    handleMore,
    handleReport,
    handleBlock,
    handleRestrict,
    handleMute,
    handleUnmute,
    confirmRestrict,
    handleUnrestrict,
    handleRespondToReview,
    handleCloseResponseComposer,
    confirmBlock,
    handleUnblock,
    openConnections,
    handleReportSubmit,
    handleOpenProfile,
    openResponseComposer,
    openReviewReport,
    dismissMoreSheet,
    dismissReportSheet,
    dismissBlockConfirm,
    dismissRestrictConfirm,
    dismissConnections,
    closePassportModal,
    dismissReviewReport,
    handleReviewReportSubmitted,
    handleReviewReportError,
  } = useUserProfileActions({
    navigation,
    targetUserId,
    currentUserId,
    viewer,
    displayUsername,
    refetchReviews,
  });

  // Responsive geometry — the shop grid is edge-to-edge (Depop mosaic: the
  // inventory is the colour, page margins would read as a grey frame around
  // it). Looks keep the standard page inset.
  // Grid gap is the shared feed grammar — `Space.sm` (8pt) on shop and
  // looks alike; tiles carry the same Radius.xl media corner as the feed.
  // Shop tiles are media-only, so geometry is the whole design. `cardWidth`
  // and `cardHeight` are passed to ProfileShopTile. The in-list loading
  // skeleton now derives its geometry from the same CARD_ASPECT/SHOP_COLS
  // constants, so that skeleton cannot shift into a different grid on resolve
  // (the aggregate-load ProfileSkeleton is a separate, out-of-scope file).
  // The first viewport's 3:4 media comes from the backend-pinned curated
  // ShopRail (140×175 4:5 portrait cards) promoted above policy copy in
  // UserProfileHeader; the main archive grid stays square for dense product
  // comparison, which Design.md explicitly permits.
  const cardWidth = useMemo(() => (screenWidth - Space.sm * (SHOP_COLS - 1)) / SHOP_COLS, [screenWidth]);
  const cardHeight = cardWidth * CARD_ASPECT;
  const lookTileWidth = useMemo(() => (screenWidth - Space.lg * (LOOK_COLS - 1)) / LOOK_COLS, [screenWidth]);
  const lookTileHeight = lookTileWidth * (4 / 3);

  // Render item
  const renderItem = useCallback(({ item }: { item: ListingApiItem | LookApiItem | SellerReviewItem }): React.ReactElement | null => {
    if (activeTab === 'Listings') {
      return (
        <ProfileShopTile
          item={item as ListingApiItem}
          isSold={shopSegment === 'sold'}
          onPress={() => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: (item as ListingApiItem).id, sourceSurface: 'UserProfile' })}
          formatPrice={formatFromFiat}
          cardWidth={cardWidth}
          cardHeight={cardHeight}
        />
      );
    }
    if (activeTab === 'Looks') {
      return <ProfileLookTile item={item as LookApiItem} onPress={() => navigation.navigate('LookDetail', { lookId: (item as LookApiItem).id })} cardWidth={lookTileWidth} cardHeight={lookTileHeight} gap={Space.sm} />;
    }
    const reviewItem = item as SellerReviewItem;
    return (
      <ProfileReviewRow
        item={reviewItem}
        onOpenReviewer={(uid) => openProfile(navigation, uid, currentUserId)}
        onOpenListing={(lid) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: lid, sourceSurface: 'UserProfileReview' })}
        onRespond={targetUserId === currentUserId
          ? openResponseComposer
          : undefined}
        onReport={targetUserId !== currentUserId
          ? openReviewReport
          : undefined}
      />
    );
  }, [activeTab, shopSegment, navigation, formatFromFiat, cardWidth, cardHeight, lookTileWidth, lookTileHeight, targetUserId, currentUserId, openResponseComposer, openReviewReport]);

  // -----------------------------------------------------------------------
  // DERIVED RENDER STATE - after all hooks
  // -----------------------------------------------------------------------
  const isBlockedByTarget = viewer?.isBlockedByTarget && !viewer.isSelf;
  const isBlocked = viewer?.isBlocked ?? false;
  const isMuted = viewer?.isMuted ?? false;
  const isRestricted = viewer?.isRestricted ?? false;

  // Privacy gate — a private profile withholds its social content from
  // non-followers (the aggregate flags canViewSocialContent false and zeroes
  // the social counts). The hero renders a dash for the withheld follower
  // count; every other gated surface below must never render the zeroed
  // counts as factual numbers.
  const socialContentGated = viewer?.canViewSocialContent === false;

  // State labels - rendered by ProfileStates subcomponents:
  // "Profile unavailable" (ProfileUnavailableState)
  // "You've been blocked" (ProfileBlockedState)
  // viewer.canMessage gates the Message button inside ProfileHero

  // -----------------------------------------------------------------------
  // CONDITIONAL RENDERS - loading, error, unavailable, blocked
  // -----------------------------------------------------------------------
  if (isLoadingProfile && !targetProfile) {
    return <ProfileSkeleton coverHeight={COVER_HEIGHT} screenWidth={screenWidth} destination={activeTab as 'Listings' | 'Looks' | 'About' | 'Reviews'} />;
  }
  if (profileError && !targetProfile) {
    return <ProfileErrorState onRetry={refetchProfile} onBack={() => navigation.goBack()} coverHeight={COVER_HEIGHT} />;
  }
  if (!targetProfile) {
    // Renders "Profile unavailable" state
    return <ProfileUnavailableState onBack={() => navigation.goBack()} coverHeight={COVER_HEIGHT} />;
  }
  if (isBlockedByTarget) {
    // Renders "You've been blocked" state
    return <ProfileBlockedState onBack={() => navigation.goBack()} onShare={handleShare} coverHeight={COVER_HEIGHT} />;
  }

  // -----------------------------------------------------------------------
  // MAIN RENDER
  // -----------------------------------------------------------------------
  const numColumns = activeTab === 'Reviews' || activeTab === 'About' || activeTab === 'Boards' ? 1 : activeTab === 'Looks' ? LOOK_COLS : SHOP_COLS;
  const gridGap = Space.sm;

  // Boards tab visibility mirrors the web grammar: the tab stays rendered
  // while the boards query is unsettled (loading / error / more pages) or
  // selected, and hides only once a settled empty page proves the member
  // has no public boards. The count follows the same truth rule — hidden
  // until the fully-loaded length is the real total. A gated viewer keeps
  // the tab (web's `!canViewSocial` leg, and this rail's own Looks-tab
  // rule): the boards query stays disabled — no wasted request — and the
  // panel names the boundary instead of the tab vanishing behind the
  // withheld query, whose settled-empty signal must not read as absence.
  const boardsSignal = {
    boardCount: boards.length,
    isLoading: boardsLoading,
    isError: boardsError,
    hasMore: boardsHasMore,
    isActiveTab: activeTab === 'Boards',
    socialContentGated,
  };
  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'Listings', label: t('tabs.listings'), count: activeCount + soldCount },
    // Gated profiles withhold the look count — no badge, no "0 items" a11y.
    { key: 'Looks', label: t('tabs.looks'), count: socialContentGated ? undefined : lookCount },
    ...(boardsTabVisible(boardsSignal) ? [{ key: 'Boards' as const, label: t('tabs.boards'), count: boardsTabCount(boardsSignal) }] : []),
    { key: 'About', label: t('tabs.about') },
    ...(reviewCount > 0 ? [{ key: 'Reviews' as const, label: t('tabs.reviews'), count: reviewCount }] : []),
  ];

  const listHeader = (
    <UserProfileHeader
      targetProfile={targetProfile}
      displayUsername={displayUsername}
      displayAvatar={displayAvatar}
      displayCover={displayCover}
      viewer={viewer}
      stats={stats}
      activeCount={activeCount}
      soldCount={soldCount}
      reviewCount={reviewCount}
      memberSince={memberSince}
      sellerTrust={sellerTrust}
      traderDisclosure={traderDisclosure}
      awayState={awayState}
      storefrontSummary={storefrontSummary}

      shopRailItems={shopRailItems}
      inventoryControls={{ searchText: shopSearch.searchText, onSearchChange: shopSearch.setSearchText,
        onClearSearch: shopSearch.clearSearch, sort: shopSearch.sort, onSortChange: shopSearch.setSort,
        busy: shopSearch.isDebouncing || activeQuery.isFetching }}
      followPending={followPending}
      isBlocked={isBlocked}
      scrollY={scrollY}
      reducedMotion={reducedMotion}
      activeTab={activeTab}
      shopSegment={shopSegment}
      tabs={tabs}
      reviewSummary={reviewSummary}
      onFollowToggle={handleFollowToggle}
      onMessage={handleMessageProfile}
      onMore={handleMore}
      onOpenConnections={openConnections}
      onTabChange={setActiveTab}
      onSegmentChange={setShopSegment}
      onTabRailLayout={onTabRailLayout}
      onPressShopItem={(id) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: id, sourceSurface: 'UserProfileShopRail' })}
    />
  );

  // The empty component must stay null (not an element rendering null) so
  // the list can distinguish "no state to show" from a mounted empty view.
  const visibleListData = activeTab === 'Listings' && shopSearch.isDebouncing ? [] : listData;

  // What the last row of this list may truthfully say, derived from the same
  // rows the list renders. `null` renders nothing — a window that is simply open
  // has no claim to make. `end` requires the endpoint to have said this list is
  // exhausted: `hasNextPage === undefined` means the query has not answered yet,
  // which is not the same fact and must not be reported as one.
  const paginationState: ListPaginationFooterState | null = activeQuery.isFetchNextPageError
    ? 'error'
    : activeQuery.isFetchingNextPage
      ? 'loading'
      : activeQuery.hasNextPage === false && visibleListData.length > 0
        ? 'end'
        : null;

  const showListState = activeTab === 'About' || activeTab === 'Boards' || activeQuery.isLoading || Boolean(activeQuery.error) || visibleListData.length === 0;
  const listEmpty = showListState ? (
    <UserProfileListStates
      activeTab={activeTab}
      shopSegment={shopSegment}
      searchQuery={shopSearch.query}
      onClearSearch={shopSearch.clearSearch}
      isLoading={activeQuery.isLoading || (activeTab === 'Listings' && shopSearch.isDebouncing)}
      hasError={Boolean(activeQuery.error)}
      isEmpty={visibleListData.length === 0}
      onRetry={() => activeQuery.refetch()}
      targetProfile={targetProfile}
      storefrontSummary={storefrontSummary}
      sellerTrust={sellerTrust}
      boards={boards}
      onPressBoard={(moodboardId) => navigation.navigate('MoodboardEditor', { moodboardId })}
      socialContentGated={socialContentGated}
    />
  ) : null;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <OfflineBanner onRetry={() => void handleRefresh()} />

      <UserProfileTopUtilityRow
        scrollY={scrollY}
        collapsedVisible={collapsedVisible}
        onBack={() => navigation.goBack()}
        onShare={handleShare}
        onMore={handleMore}
      />

      <UserProfileCollapsedHeader
        scrollY={scrollY}
        collapsedShared={collapsedShared}
        reducedMotion={reducedMotion}
        collapsedVisible={collapsedVisible}
        displayAvatar={displayAvatar}
        displayName={targetProfile?.displayName || displayUsername}
        viewer={viewer}
        followPending={followPending}
        isBlocked={isBlocked}
        onFollowToggle={handleFollowToggle}
        onBack={() => navigation.goBack()}
        onShare={handleShare}
      />

      <UserProfileStickyRail
        scrollY={scrollY}
        stickyShared={stickyShared}
        stickyThreshold={stickyThreshold}
        reducedMotion={reducedMotion}
        stickyRailVisible={stickyRailVisible}
        tabs={tabs}
        activeTab={activeTab}
        shopSegment={shopSegment}
        onTabChange={setActiveTab}
        onSegmentChange={setShopSegment}
      />

      <UserProfileList
        listRef={listRef}
        data={visibleListData as (ListingApiItem | LookApiItem | SellerReviewItem)[]}
        renderItem={renderItem}
        header={listHeader}
        emptyContent={listEmpty}
        numColumns={numColumns}
        gridGap={gridGap}
        gridPaddingH={activeTab === 'Listings' ? 0 : Space.md}
        cellWidth={cardWidth}
        currentDestination={currentDestination}
        reducedMotion={reducedMotion}
        scrollHandler={scrollHandler}
        isRefreshing={isRefreshing}
        paginationState={paginationState}
        paginationLabels={{
          loading: t('list.pagination.loadingMore'),
          failed: t('list.pagination.loadMoreFailed'),
          retry: t('list.pagination.retry'),
          end: t('list.pagination.end'),
        }}
        onRefresh={handleRefresh}
        onLoadMore={handleLoadMore}
        onRetryPage={retryNextPage}
        onContentSizeChange={handleContentSizeChange}
      />

      <UserProfileSheets
        moreSheetVisible={moreSheetVisible}
        onDismissMoreSheet={dismissMoreSheet}
        isBlocked={isBlocked}
        isMuted={isMuted}
        isRestricted={isRestricted}
        onShare={handleShare}
        onCopyLink={handleCopyLink}
        onReport={handleReport}
        onMute={handleMute}
        onUnmute={handleUnmute}
        onRestrict={handleRestrict}
        onUnrestrict={handleUnrestrict}
        onBlock={handleBlock}
        onUnblock={handleUnblock}
        reportSheetVisible={reportSheetVisible}
        onDismissReportSheet={dismissReportSheet}
        reportPending={reportPending}
        onSubmitReport={handleReportSubmit}
        blockConfirmVisible={blockConfirmVisible}
        onDismissBlockConfirm={dismissBlockConfirm}
        displayHandle={displayHandle}
        blockPending={blockPending}
        onConfirmBlock={confirmBlock}
        restrictConfirmVisible={restrictConfirmVisible}
        onDismissRestrictConfirm={dismissRestrictConfirm}
        restrictPending={restrictPending}
        onConfirmRestrict={confirmRestrict}
        // The connections sheet's roster endpoints are gated under the same
        // rule (empty rosters for non-followers of a private profile), and
        // its tab labels would render the zeroed counts as factual numbers.
        // While gated the sheet is forced closed here — the layer that feeds
        // it counts — so a withheld count can never render as "0". The hero's
        // follower stat is inert while gated, closing the only open path.
        connectionsSheet={socialContentGated ? { visible: false, segment: 'followers' } : connectionsSheet}
        onDismissConnections={dismissConnections}
        targetUserId={targetUserId}
        followerCount={stats?.followerCount ?? 0}
        followingCount={stats?.followingCount ?? 0}
        onOpenProfile={handleOpenProfile}
        responseComposer={responseComposer}
        onCloseResponseComposer={handleCloseResponseComposer}
        onSubmitResponse={handleRespondToReview}
        reviewReportSheet={reportSheet}
        onDismissReviewReport={dismissReviewReport}
        onReviewReportSubmitted={handleReviewReportSubmitted}
        onReviewReportError={handleReviewReportError}
        targetProfile={targetProfile}
        passportVisible={showPassportModal}
        onClosePassport={closePassportModal}
        displayAvatar={displayAvatar}
        sellerTrust={sellerTrust}
        memberSince={memberSince}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
});
