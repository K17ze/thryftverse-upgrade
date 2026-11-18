import React, { useCallback } from 'react';
import {
  View,
  StyleSheet,
  StatusBar,
  useWindowDimensions } from 'react-native';
import { EmptyState } from '../components/EmptyState';
import Reanimated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppTheme } from '../theme/ThemeContext';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { Space } from '../theme/designTokens';
import { useStore } from '../store/useStore';
import { useNavigation, useScrollToTop } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { useFormattedPrice } from '../hooks/useFormattedPrice';
import { useBackendData } from '../context/BackendDataContext';
import { useHaptic } from '../hooks/useHaptic';
import { useToast } from '../context/ToastContext';
import { MyProfileIdentityHero } from '../components/profile/MyProfileIdentityHero';
import { SharePassportModal } from '../components/profile/SharePassportModal';
import { SellerResponseComposer } from '../components/profile/SellerResponseComposer';
import { respondToReview } from '../services/reviewApi';
import { ProfileUtilityRail } from '../components/profile/ProfileUtilityRail';
import { ShopRail } from '../components/profile/ShopRail';
import { moodboardsToBoardItems } from '../components/profile/boardItems';
import { OfflineBanner } from '../components/OfflineBanner';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { Listing } from '../domain';
import {
  ProfileHeaderHero,
  CompletionGrowthPanel,
  StorefrontTabs,
  ClosetGridItem,
  AwayModeBanner,
  AwayModeSheet,
  isSellerAwayNow } from '../components/myprofile';
import { formatMemberSince } from '../components/myprofile/myProfileViewModels';
import {
  useMyProfileData,
  useMyProfileMedia,
  useMyProfileReorder,
  useMyProfileCompletion,
  useMyProfileScroll,
  COVER_HEIGHT,
  GRID_COLS,
  CARD_ASPECT,
  type MyProfileTab } from '../hooks/myprofile';

type NavT = NativeStackNavigationProp<RootStackParamList>;

export default function MyProfileScreen() {
  const { colors, isDark } = useAppTheme();
  const { width: SCREEN_WIDTH } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const { t: tt } = useAppTranslation('myProfile');

  const navigation = useNavigation<NavT>();
  const insets = useSafeAreaInsets();
  const scrollRef = React.useRef<Reanimated.ScrollView>(null);
  useScrollToTop(scrollRef);
  const [activeTab, setActiveTab] = React.useState<MyProfileTab>('listings');
  // Y offset of the tab-content block inside the scroll view — measured by
  // StorefrontTabs' onTabContentLayout so the "For sale" stat can scroll to it.
  const tabContentYRef = React.useRef(0);

  const haptic = useHaptic();
  const { show: showToast } = useToast();
  const { formatFromFiat } = useFormattedPrice();
  const { listings } = useBackendData();

  const currentUser = useStore((state) => state.currentUser);
  const holidayMode = useStore((state) => state.accountPreferences?.holidayMode === true);
  const holidayModeUntil = useStore((state) => state.accountPreferences?.holidayModeUntil ?? null);
  const awayMessage = useStore((state) => state.accountPreferences?.awayMessage ?? null);
  const updateAccountPreferences = useStore((state) => state.updateAccountPreferences);
  // Effective-away mirrors backend lib/sellerAway.ts (isEffectivelyAway): a
  // past return date already expired the pause buyers see — the owner
  // banner follows the same truth instead of claiming a stale pause.
  const awayActive = isSellerAwayNow(holidayMode, holidayModeUntil);
  // Account-preference writes are optimistic — when the server write fails
  // the store rolls back and resolves false; surface that instead of
  // leaving the seller staring at a toggle that quietly flipped back.
  const persistAccountPreferences = useCallback(
    (updates: Parameters<typeof updateAccountPreferences>[0]) => {
      void updateAccountPreferences(updates).then((persisted) => {
        if (!persisted) showToast(tt('holiday.saveFailed'), 'error');
      });
    },
    [updateAccountPreferences, showToast, tt],
  );
  const [awaySheetVisible, setAwaySheetVisible] = React.useState(false);
  const user = currentUser;
  const profileUserId = user?.id ?? null;

  // Data lifecycle — profile refresh on mount, seller trust, reviews,
  // follow counts, co-own holdings and looks (focus refetch).
  const {
    sellerTrust,
    reviews: myReviews,
    reviewSummary: myReviewSummary,
    reviewCount: myReviewCount,
    reviewsLoading,
    reviewsError,
    refetchReviews,
    followCounts,
    followCountsStatus,
    coOwnHoldings,
    myLooks,
    looksLoading,
    looksError,
    loadMyLooks,
    myBoards,
    boardsLoading,
    boardsError,
    loadMyBoards,
    myStorefront } = useMyProfileData(currentUser?.id);

  // Boards tab — the owner's moodboards (owned + member, private included)
  // projected to the shared collection-grid card shape.
  const boardItems = React.useMemo(() => moodboardsToBoardItems(myBoards), [myBoards]);

  // Profile media — display priority chain and upload state passthrough.
  // Avatar/cover picking lives in Edit Profile; this surface is display-only.
  const {
    avatarState,
    coverState,
    displayAvatar,
    displayCover } = useMyProfileMedia(user);

  // G4: grid pin/reorder — owns the featured-override ordering and the
  // save/discard flow against setFeaturedListings.
  const {
    allOwnedListings,
    shopRailItems,
    isReorderMode,
    isSavingReorder,
    isItemFeatured,
    getItemFeaturedRank,
    handleTogglePin,
    handleShiftFeatured,
    handleSaveReorder,
    handleToggleReorderMode } = useMyProfileReorder(listings, profileUserId);

  // Completion + growth prompts — identity-field completion only; listing
  // and audience tasks are growth prompts, not completion requirements.
  const {
    completion,
    completionCta,
    showCompletionPrompt,
    showGrowthPrompt,
    showFirstListingGrowth,
    showAudienceGrowth,
    dismissCompletion,
    dismissGrowth } = useMyProfileCompletion({
    displayName: user?.displayName,
    bio: user?.bio,
    hasAvatar: Boolean(displayAvatar),
    hasCover: Boolean(displayCover),
    listingCount: allOwnedListings.length,
    followCountsStatus,
    followerCount: followCounts.followerCount });

  // Parallax scroll for cover
  const { scrollY, scrollHandler } = useMyProfileScroll();

  // "For sale" stat → select the listings tab and scroll it into view.
  // A stat that only vibrates is a dead affordance (FRESH-06); the tab
  // rail sits just above the measured content block, so land slightly
  // above it to keep the rail visible.
  const handlePressListings = useCallback(() => {
    haptic.light();
    setActiveTab('listings');
    scrollRef.current?.scrollTo({
      y: Math.max(0, tabContentYRef.current - 64),
      animated: !reducedMotion,
    });
  }, [haptic, reducedMotion]);

  // Rating seam → select the reviews tab and scroll it into view, same
  // contract as the "For sale" stat (FRESH-06).
  const handlePressReviews = useCallback(() => {
    haptic.light();
    setActiveTab('reviews');
    scrollRef.current?.scrollTo({
      y: Math.max(0, tabContentYRef.current - 64),
      animated: !reducedMotion,
    });
  }, [haptic, reducedMotion]);

  // Seller review response — the owner replies to buyer-authored reviews
  // from the Reviews tab (the public-profile composer path is unreachable
  // for self because UserProfileScreen redirects to this screen). Same
  // contract as useUserProfileActions: POST the response, then refetch so
  // the persisted row replaces the Respond affordance. The composer keeps
  // itself open and surfaces the failure inline when the POST rejects.
  const [responseComposer, setResponseComposer] = React.useState<{
    visible: boolean;
    reviewId: string;
    reviewerName?: string;
    rating?: number;
  }>({ visible: false, reviewId: '' });

  const handleOpenResponseComposer = useCallback(
    (reviewId: string, reviewerName: string, rating: number) => {
      haptic.light();
      setResponseComposer({ visible: true, reviewId, reviewerName, rating });
    },
    [haptic],
  );

  const handleCloseResponseComposer = useCallback(() => {
    setResponseComposer((prev) => ({ ...prev, visible: false }));
  }, []);

  const handleSubmitResponse = useCallback(
    async (reviewId: string, text: string) => {
      await respondToReview(reviewId, text);
      refetchReviews();
    },
    [refetchReviews],
  );

  const [showPassportModal, setShowPassportModal] = React.useState(false);
  const handleShare = () => {
    if (!user) return;
    haptic.light();
    setShowPassportModal(true);
  };

  const utilityItems = React.useMemo(
    () => [
      {
        icon: 'storefront-outline' as const,
        label: tt('utility.sellerHub'),
        value: 'Commerce & Ops',
        onPress: () => { haptic.light(); navigation.navigate('SellerHub'); },
        accessibilityLabel: tt('accessibility.sellerHub'),
        accessibilityHint: 'Open Seller Hub for Orders, Wallet, Analytics, and Closet' },
      {
        icon: 'timer-outline' as const,
        label: tt('utility.auctions'),
        onPress: () => { haptic.light(); navigation.navigate('AuctionHome'); },
        accessibilityLabel: tt('accessibility.browseAuctions') },
      {
        icon: 'layers-outline' as const,
        label: tt('utility.coOwn'),
        value: coOwnHoldings.length > 0 ? tt('utility.assetsCount', { count: coOwnHoldings.length }) : undefined,
        onPress: () => { haptic.light(); navigation.navigate('CoOwnHub'); },
        accessibilityLabel: tt('accessibility.browseCoOwnMarket') },
    ],
    [coOwnHoldings.length, haptic, navigation, tt]
  );

  // Depop shop mosaic — edge-to-edge square cells with 2pt gutters
  // (grid_spacing / item_grid_square_product evidence).
  // Grid gap is the shared feed grammar — `Space.sm` (8pt), the same value
  // ClosetGridItem splits across its cell gutters.
  const CARD_WIDTH = (SCREEN_WIDTH - Space.sm * (GRID_COLS - 1)) / GRID_COLS;
  const CARD_HEIGHT = CARD_WIDTH * CARD_ASPECT; // 1:1 square grid

  const renderListingItem = useCallback(
    ({ item, index }: { item: Listing; index: number }) => {
      const isFeatured = isItemFeatured(item.id, item.featured);
      const featuredRank = isFeatured ? getItemFeaturedRank(item.id, item.featured) : 0;
      return (
        <ClosetGridItem
          item={item}
          index={index}
          cardHeight={CARD_HEIGHT}
          isReorderMode={isReorderMode}
          isFeatured={isFeatured}
          featuredRank={featuredRank}
          priceLabel={formatFromFiat(item.price, 'GBP', { displayMode: 'fiat' })}
          onPress={() => {
            if (isReorderMode) {
              handleTogglePin(item.id);
            } else {
              navigation.navigate('ManageListing', {
                itemId: item.id,
                listingKind: item.auctionEndsAt ? 'auction' : 'standard',
              });
            }
          }}
          onTogglePin={() => handleTogglePin(item.id)}
          onShiftLeft={() => handleShiftFeatured(item.id, -1)}
          onShiftRight={() => handleShiftFeatured(item.id, 1)}
        />
      );
    },
    [navigation, formatFromFiat, CARD_HEIGHT, isReorderMode, isItemFeatured, getItemFeaturedRank, handleTogglePin, handleShiftFeatured]
  );

  const tabs = React.useMemo(
    () => [
      { key: 'listings', label: tt('tabs.shop'), count: allOwnedListings.length },
      { key: 'looks', label: tt('tabs.looks'), count: myLooks.length },
      // Boards is always rendered for the owner — the empty state carries
      // the create affordance (closet grammar), unlike the public profile
      // where the tab hides once a settled-empty page lands.
      { key: 'boards', label: tt('tabs.boards'), count: boardItems.length },
      { key: 'about', label: tt('tabs.about') },
      ...(myReviewCount > 0 ? [{ key: 'reviews' as const, label: tt('tabs.reviews'), count: myReviewCount }] : []),
    ],
    [tt, allOwnedListings.length, myLooks.length, boardItems.length, myReviewCount]
  );

  if (!user) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />
        <EmptyState
          icon="person-outline"
          title={tt('common:misc.notSignedIn')}
          subtitle={tt('notSignedIn.subtitle')}
          ctaLabel={tt('notSignedIn.signIn')}
          onCtaPress={() => navigation.navigate('Login')}
        />
      </View>
    );
  }

  const memberSince = formatMemberSince(user.createdAt);

  return (
    <View testID="profile-screen" style={[styles.container, { backgroundColor: colors.background }]}>
      <StatusBar barStyle={!isDark ? 'dark-content' : 'light-content'} backgroundColor={colors.background} />

      <OfflineBanner />

      <ProfileHeaderHero
        coverMedia={displayCover}
        coverState={coverState}
        avatarState={avatarState}
        insetsTop={insets.top}
        scrollY={scrollY}
        username={user.username}
        onSettings={() => { haptic.light(); navigation.navigate('Settings'); }}
        onShare={handleShare}
      />

      <Reanimated.ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingTop: COVER_HEIGHT }]}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
      >
        {/* ── 3-9: IDENTITY HERO + ACTIONS ── */}
        <View>
          <MyProfileIdentityHero
            avatarUri={displayAvatar}
            displayName={user.displayName || user.username}
            username={user.username}
            bio={user.bio ?? undefined}
            location={user.location ?? undefined}
            website={user.website ?? null}
            memberSince={memberSince}
            sellerTrust={sellerTrust}
            responseTimeLabel={sellerTrust?.responseTimeLabel ?? null}
            followerCount={followCounts.followerCount}
            followingCount={followCounts.followingCount}
            rating={sellerTrust?.rating ?? myReviewSummary?.ratingAverage ?? null}
            reviewCount={myReviewCount}
            listingCount={allOwnedListings.length}
            followCountsStatus={followCountsStatus}
            onEditProfile={() => navigation.navigate('EditProfile', {})}
            onPressFollowers={() => { haptic.light(); navigation.navigate('ConnectionList', { userId: currentUser!.id, mode: 'followers' }); }}
            onPressFollowing={() => { haptic.light(); navigation.navigate('ConnectionList', { userId: currentUser!.id, mode: 'following' }); }}
            onPressListings={handlePressListings}
            onPressRating={myReviewCount > 0 ? handlePressReviews : undefined}
          />

          {/* Away-mode indicator — shown while the holiday-mode flag is on;
              opens the management sheet (quick resume / return date / away
              message). `ended` covers the expired-flag case so the owner
              sees the same truth buyers do. */}
          {holidayMode ? (
            <AwayModeBanner
              returnDate={awayActive ? holidayModeUntil : null}
              ended={!awayActive}
              onPress={() => { haptic.light(); setAwaySheetVisible(true); }}
            />
          ) : null}

          {/* ── 8. COMPACT MARKETPLACE UTILITY RAIL ── */}
          <ProfileUtilityRail items={utilityItems} />

        </View>

        <StorefrontTabs
          tabs={tabs}
          activeKey={activeTab}
          onTabChange={(key) => setActiveTab(key)}
          onTabContentLayout={(y) => { tabContentYRef.current = y; }}
          reducedMotion={reducedMotion}
          listings={allOwnedListings}
          shopRail={
            /* Curated shop window — featured listings lead the shop grid
               inside the Shop tab (ShopRail returns null when empty), so
               the tab rail stays pinned under the identity block. */
            <ShopRail
              items={shopRailItems}
              onPressItem={(id, listingKind) => { haptic.light(); navigation.navigate('ManageListing', { itemId: id, listingKind }); }}
            />
          }
          reorderMode={isReorderMode}
          isSaving={isSavingReorder}
          onToggleReorder={() => {
            if (isReorderMode) {
              void handleSaveReorder();
            } else {
              handleToggleReorderMode();
            }
          }}
          onStartSelling={() => navigation.navigate('Sell')}
          onImport={() => navigation.navigate('CatalogImportStart')}
          renderItem={renderListingItem}
          looks={myLooks}
          looksLoading={looksLoading}
          looksError={looksError}
          onRetryLooks={() => { void loadMyLooks(); }}
          onCreateLook={() => navigation.navigate('CreatorStudio', { type: 'look' })}
          looksNavigation={navigation}
          boards={boardItems}
          boardsLoading={boardsLoading}
          boardsError={boardsError}
          onRetryBoards={() => { void loadMyBoards(); }}
          onPressBoard={(moodboardId) => { haptic.light(); navigation.navigate('MoodboardEditor', { moodboardId }); }}
          onCreateBoard={() => { haptic.light(); navigation.navigate('MoodboardEditor', {}); }}
          coOwnHoldings={coOwnHoldings}
          website={user.website ?? null}
          sellerTrust={sellerTrust}
          shopAnnouncement={myStorefront?.announcement ?? null}
          shopPolicies={myStorefront?.policies ?? null}
          onViewPortfolio={() => { haptic.light(); navigation.navigate('CoOwnHub'); }}
          onEditShop={() => { haptic.light(); navigation.navigate('EditProfile', {}); }}
          reviewSummary={myReviewSummary}
          reviewCount={myReviewCount}
          reviewsLoading={reviewsLoading}
          reviewsError={reviewsError}
          reviews={myReviews}
          onRefetchReviews={refetchReviews}
          onOpenReviewer={(uid) => openProfile(navigation, uid, currentUser?.id)}
          onOpenListing={(lid) => openProductDetail(navigation, { referenceKind: 'listing', canonicalId: lid, sourceSurface: 'MyProfileReview' })}
          onRespond={handleOpenResponseComposer}
        />

        <CompletionGrowthPanel
          showCompletionPrompt={showCompletionPrompt}
          showGrowthPrompt={showGrowthPrompt}
          completionPercent={completion.percent}
          completionDone={completion.done}
          completionTotal={completion.total}
          completionCtaLabel={completionCta.label}
          completionCtaFocus={completionCta.focus}
          showFirstListingGrowth={showFirstListingGrowth}
          showAudienceGrowth={showAudienceGrowth}
          onDismissCompletion={() => { haptic.light(); dismissCompletion(); }}
          onDismissGrowth={() => { haptic.light(); dismissGrowth(); }}
          onCompleteProfile={(focus) => { haptic.light(); navigation.navigate('EditProfile', focus ? { focus } : {}); }}
          onListFirstItem={() => { haptic.light(); navigation.navigate('Sell'); }}
          onGrowAudience={() => { haptic.light(); navigation.navigate('CreatorAnalyticsDashboard'); }}
        />
      </Reanimated.ScrollView>

      {user ? (
        <AwayModeSheet
          visible={awaySheetVisible}
          onDismiss={() => setAwaySheetVisible(false)}
          holidayMode={holidayMode}
          holidayModeUntil={holidayModeUntil}
          awayMessage={awayMessage}
          onToggle={(on) =>
            // Turning holiday mode off always clears the stored return
            // date + away message — the backend does the same, and a stale
            // "until" can never resurrect an away state later.
            persistAccountPreferences(on
              ? { holidayMode: true }
              : { holidayMode: false, holidayModeUntil: null, awayMessage: null })}
          onChangeReturnDate={(iso) => persistAccountPreferences({ holidayModeUntil: iso })}
          onSaveAwayMessage={(message) => persistAccountPreferences({ awayMessage: message })}
          onOpenSettings={() => {
            setAwaySheetVisible(false);
            navigation.navigate('PrivacySettings');
          }}
        />
      ) : null}

      {user ? (
        <SharePassportModal
          visible={showPassportModal}
          onClose={() => setShowPassportModal(false)}
          username={user.username}
          displayName={user.displayName || user.username}
          avatarUri={displayAvatar}
          ratingAverage={sellerTrust?.rating ?? null}
          completedSales={sellerTrust?.completedSales ?? 0}
          verificationTier={sellerTrust?.verificationTier ?? (sellerTrust?.verified ? 'seller' : null)}
          memberSince={memberSince}
          bio={user.bio ?? null}
        />
      ) : null}

      {/* Seller response composer — root-level sheet like the away/passport
          overlays so it is never clipped by the scroll content. */}
      <SellerResponseComposer
        visible={responseComposer.visible}
        reviewId={responseComposer.reviewId}
        reviewerName={responseComposer.reviewerName}
        rating={responseComposer.rating}
        onClose={handleCloseResponseComposer}
        onSubmit={handleSubmitResponse}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: 'hidden' },
  scrollContent: { paddingBottom: Space.xxl + Space.xxl + Space.xs, overflow: 'hidden' } });
