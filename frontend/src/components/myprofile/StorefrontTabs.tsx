import React from 'react';
import {
  View,
  Text,
  StyleSheet } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { EmptyState } from '../EmptyState';
import { Motion } from '../../theme/motionTokens';
import { SkeletonLoader } from '../SkeletonLoader';
import { MyProfileTabRail } from '../profile/MyProfileTabRail';
import { ProfileLooksGrid } from '../profile/ProfileLooksGrid';
import { ReviewSummaryBlock, ProfileReviewRow } from '../profile/ProfileReviews';
import { MoodboardCollectionGrid } from '../profile/MoodboardCollectionGrid';
import type { BoardItem } from '../profile/boardItems';
import { AppButton } from '../ui/AppButton';
import { AppIcon } from '../common/AppIcon';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, Radius } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { RootStackParamList } from '../../navigation/types';
import type { Listing } from '../../domain';
import type { LookApiItem } from '../../services/looksApi';
import type { SellerReviewItem, SellerReviewSummary } from '../../services/sellerReviewsApi';
import type { SellerTrustSummary } from '../../platform/product';
import { ClosetGrid } from './ClosetGrid';
import { StorefrontAboutTab, type CoOwnHoldingPreview } from './StorefrontAboutTab';
import type { StorefrontPolicies } from '../../services/storefrontApi';

// Scroll-bottom clearance under the tab rail — a rung-composed 100pt so the
// last row clears the dock. Shared by every tab body in this rail.
const SCROLL_BOTTOM_CLEARANCE = Space.xxl * 2 + Space.xs;

type TabKey = 'listings' | 'looks' | 'boards' | 'about' | 'reviews';
type NavT = NativeStackNavigationProp<RootStackParamList>;

interface TabItem {
  key: string;
  label: string;
  count?: number;
}

export interface StorefrontTabsProps {
  // Tab rail
  tabs: TabItem[];
  activeKey: TabKey;
  onTabChange: (key: TabKey) => void;
  onTabContentLayout?: (y: number) => void;

  // Shared
  reducedMotion: boolean;

  // Listings tab (ClosetGrid)
  listings: Listing[];
  /** Optional curated featured rail rendered above the shop grid — keeps
   *  the horizontal "front window" inside the Shop tab instead of pushing
   *  the tab rail down the page. */
  shopRail?: React.ReactNode;
  /**
   * Identity block + utility rail. When the Shop tab is active this becomes
   * the closet list's own header, because the closet is the page scroll — a
   * VirtualizedList that is not the scroller cannot recycle. Supplied only by
   * the owner profile; every other storefront stays in the screen's ScrollView.
   */
  listingsChrome?: React.ReactNode;
  /** Content that follows the closet in the same scroll (completion/growth). */
  listingsFooter?: React.ReactNode;
  /** Ref to whichever surface owns this screen's scroll. */
  scrollOwnerRef?: React.MutableRefObject<any>;
  /** Scroll worklet for the fixed cover parallax. */
  scrollHandler?: unknown;
  /** Reserve for the fixed cover overlay above the closet list. */
  coverInset?: number;
  reorderMode: boolean;
  isSaving: boolean;
  onToggleReorder: () => void;
  onStartSelling: () => void;
  onImport: () => void;
  renderItem: (info: { item: Listing; index: number }) => React.ReactElement;

  // Looks tab
  looks: LookApiItem[];
  looksLoading: boolean;
  looksError: boolean;
  looksPageError: boolean;
  looksHasMore: boolean;
  looksLoadingMore: boolean;
  onLoadMoreLooks: () => void;
  onRetryLooks: () => void;
  onCreateLook: () => void;
  looksNavigation: NavT;

  // Boards tab — the owner's own moodboards (private included), always
  // rendered with the create affordance like the closet collections rail.
  boards: BoardItem[];
  boardsLoading: boolean;
  boardsError: boolean;
  boardsPageError: boolean;
  boardsHasMore: boolean;
  boardsLoadingMore: boolean;
  onLoadMoreBoards: () => void;
  onRetryBoards: () => void;
  onPressBoard: (id: string) => void;
  onCreateBoard: () => void;

  // About tab
  coOwnHoldings: CoOwnHoldingPreview[];
  website: string | null;
  sellerTrust: SellerTrustSummary | null | undefined;
  shopAnnouncement: string | null;
  shopPolicies: StorefrontPolicies | null;
  onViewPortfolio: () => void;
  onEditShop: () => void;

  // Reviews tab
  reviewSummary: SellerReviewSummary | null;
  reviewCount: number;
  reviewsLoading: boolean;
  reviewsError: unknown;
  reviews: SellerReviewItem[];
  onRefetchReviews: () => void;
  onOpenReviewer: (uid: string) => void;
  onOpenListing: (lid: string) => void;
  /** Owner-only — opens the response composer for a buyer-authored review.
   *  ProfileReviewRow hides the Respond affordance when this is absent, so
   *  public surfaces never offer a reply they cannot submit. */
  onRespond?: (reviewId: string, reviewerName: string, rating: number) => void;
}

/**
 * Tab shell and tab bodies for the profile storefront. Composes ClosetGrid
 * for the listings tab, StorefrontAboutTab for the about tab, and inline
 * looks/reviews tabs. Extracted from MyProfileScreen.
 */
export function StorefrontTabs(props: StorefrontTabsProps) {
  const {
    tabs,
    activeKey,
    onTabChange,
    onTabContentLayout,
    reducedMotion,
    // Listings
    listings,
    shopRail,
    listingsChrome,
    listingsFooter,
    scrollOwnerRef,
    scrollHandler,
    coverInset,
    reorderMode,
    isSaving,
    onToggleReorder,
    onStartSelling,
    onImport,
    renderItem,
    // Looks
    looks,
    looksLoading,
    looksError,
    looksPageError,
    looksHasMore,
    looksLoadingMore,
    onLoadMoreLooks,
    onRetryLooks,
    onCreateLook,
    looksNavigation,
    // Boards
    boards,
    boardsLoading,
    boardsError,
    boardsPageError,
    boardsHasMore,
    boardsLoadingMore,
    onLoadMoreBoards,
    onRetryBoards,
    onPressBoard,
    onCreateBoard,
    // About
    coOwnHoldings,
    website,
    sellerTrust,
    shopAnnouncement,
    shopPolicies,
    onViewPortfolio,
    onEditShop,
    // Reviews
    reviewSummary,
    reviewCount,
    reviewsLoading,
    reviewsError,
    reviews,
    onRefetchReviews,
    onOpenReviewer,
    onOpenListing,
    onRespond } = props;

  const { colors } = useAppTheme();
  const { t: tt } = useAppTranslation('myProfile');

  const tabRail = (
    <MyProfileTabRail
      tabs={tabs}
      activeKey={activeKey}
      onChange={(key) => onTabChange(key as TabKey)}
    />
  );

  /* ── SHOP TAB ── The closet IS the screen scroll.
     The identity block, the tab rail and the curated front window are this
     list's header items, and the closet's own controls sit under them. The
     previous shape rendered the closet as a `scrollEnabled={false}` list
     nested inside the screen's ScrollView: a VirtualizedList that is not the
     scroller has no viewport to bound its mounted cells, so a seller's whole
     inventory mounted eagerly (AGENTS.md §16). This is the same architecture
     the public profile ships through UserProfileList. */
  if (activeKey === 'listings' && listingsChrome !== undefined) {
    return (
      <ClosetGrid
        listings={listings}
        reorderMode={reorderMode}
        isSaving={isSaving}
        reducedMotion={reducedMotion}
        onToggleReorder={onToggleReorder}
        onStartSelling={onStartSelling}
        onImport={onImport}
        renderItem={renderItem}
        listHeader={(
          <>
            {listingsChrome}
            {/* Measurement anchor for the stat → tab jump (FRESH-06): the
                rail's position inside the list content is the offset the list
                is asked to scroll to. */}
            <View
              onLayout={(e) => { onTabContentLayout?.(e.nativeEvent.layout.y); }}
            >
              {tabRail}
            </View>
            {shopRail}
          </>
        )}
        listFooter={listingsFooter}
        listRef={scrollOwnerRef}
        scrollHandler={scrollHandler}
        topInset={coverInset}
      />
    );
  }

  return (
    <>
      {/* ── 9. STICKY FLAT TAB RAIL ── */}
      {tabRail}

      {/* ── 10. ACTIVE TAB CONTENT ── */}
      <View
        onLayout={(e) => { onTabContentLayout?.(e.nativeEvent.layout.y); }}
      >
        {/* SHOP TAB fallback — for a caller that supplies no storefront
            chrome. The closet still owns its own scroll. */}
        {activeKey === 'listings' && (
          <>
            {shopRail}
            <ClosetGrid
              listings={listings}
              reorderMode={reorderMode}
              isSaving={isSaving}
              reducedMotion={reducedMotion}
              onToggleReorder={onToggleReorder}
              onStartSelling={onStartSelling}
              onImport={onImport}
              renderItem={renderItem}
            />
          </>
        )}

        {/* LOOKS TAB — 2-column grid (standard profile pattern) */}
        {activeKey === 'looks' && (
          <Reanimated.View
            key="looks"
            entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration)}
            style={{ backgroundColor: colors.background, paddingBottom: SCROLL_BOTTOM_CLEARANCE, paddingTop: Space.md }}
          >
            {/* The grid owns its loading state: its same-slot skeleton
                reserves the live tile anatomy (portrait media + caption +
                meta at the real column ladder). The old full-width stacked
                blocks guaranteed a loading→populated geometry jump over a
                2-column grid. Localized error/empty branches stay here;
                the grid keeps its own for the loaded-into-empty path. */}
            {looksError && looks.length === 0 ? (
              <EmptyState
                density="compact"
                icon="cloud-offline-outline"
                title={tt('looks.errorTitle')}
                subtitle={tt('looks.errorSubtitle')}
                ctaLabel={tt('looks.tryAgain')}
                onCtaPress={onRetryLooks}
              />
            ) : looks.length === 0 && !looksLoading ? (
              <EmptyState
                density="compact"
                icon="images-outline"
                title={tt('looks.emptyTitle')}
                subtitle={tt('looks.emptySubtitle')}
                ctaLabel={tt('looks.createLook')}
                onCtaPress={onCreateLook}
              />
            ) : (
              <ProfileLooksGrid
                looks={looks}
                isLoading={looksLoading}
                error={null}
                isSelfProfile
                onRetry={onRetryLooks}
                onCreateLook={onCreateLook}
                navigation={looksNavigation}
              />
            )}
            {looks.length > 0 && looksError ? <AppButton title={tt('looks.tryAgain')} onPress={onRetryLooks} style={{ marginHorizontal: Space.md, marginTop: Space.md }} /> : null}
            {looks.length > 0 && looksPageError ? <AppButton title={tt('looks.tryAgain')} onPress={onLoadMoreLooks} style={{ marginHorizontal: Space.md, marginTop: Space.md }} /> : null}
            {looks.length > 0 && looksHasMore && !looksError && !looksPageError ? <AppButton title={looksLoadingMore ? tt('accessibility.loadingLooks') : tt('coOwn:distributions.actions.loadMore')} onPress={onLoadMoreLooks} disabled={looksLoadingMore} style={{ marginHorizontal: Space.md, marginTop: Space.md }} /> : null}
          </Reanimated.View>
        )}

        {/* BOARDS TAB — the owner's moodboards (private included) in the
            shared collection grid, with the closet create affordance. */}
        {activeKey === 'boards' && (
          <Reanimated.View
            key="boards"
            entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration)}
            style={{ backgroundColor: colors.background, paddingBottom: SCROLL_BOTTOM_CLEARANCE, paddingTop: Space.md }}
          >
            {/* Same delegation as the looks tab: the grid owns its loading
                geometry (square card skeleton at the real column ladder),
                so boards populate without a full-width→grid jump. */}
            {boardsError && boards.length === 0 ? (
              <EmptyState
                density="compact"
                icon="cloud-offline-outline"
                title={tt('boards.errorTitle')}
                subtitle={tt('boards.errorSubtitle')}
                ctaLabel={tt('boards.tryAgain')}
                onCtaPress={onRetryBoards}
              />
            ) : boards.length === 0 && !boardsLoading ? (
              <EmptyState
                density="compact"
                icon="albums-outline"
                title={tt('boards.emptyTitle')}
                subtitle={tt('boards.emptySubtitle')}
                ctaLabel={tt('boards.createBoard')}
                onCtaPress={onCreateBoard}
              />
            ) : (
              <>
                <MoodboardCollectionGrid
                  boards={boards}
                  onPressBoard={onPressBoard}
                  isLoading={boardsLoading}
                />
                {boardsError ? <AppButton title={tt('boards.tryAgain')} onPress={onRetryBoards} style={{ marginTop: Space.md, marginHorizontal: Space.md }} /> : null}
                {boardsPageError ? <AppButton title={tt('boards.tryAgain')} onPress={onLoadMoreBoards} style={{ marginTop: Space.md, marginHorizontal: Space.md }} /> : null}
                {boardsHasMore && !boardsError && !boardsPageError ? <AppButton title={boardsLoadingMore ? tt('accessibility.loadingBoards') : tt('coOwn:distributions.actions.loadMore')} onPress={onLoadMoreBoards} disabled={boardsLoadingMore} style={{ marginTop: Space.md, marginHorizontal: Space.md }} /> : null}
                <AppButton
                  title={tt('boards.createBoard')}
                  icon={<AppIcon concept="add" size="sm" color={colors.background} decorative />}
                  onPress={onCreateBoard}
                  style={{ marginTop: Space.lg, marginBottom: Space.md }}
                />
              </>
            )}
          </Reanimated.View>
        )}

        {/* ABOUT TAB — flat editorial layout */}
        {/* Bio, location, and member-since are shown in the IdentityHero above.
            The About tab shows only information NOT already visible: website,
            shop policies, and Co-Own portfolio (recessed from the hero). */}
        {activeKey === 'about' && (
          <StorefrontAboutTab
            coOwnHoldings={coOwnHoldings}
            website={website}
            sellerTrust={sellerTrust}
            shopAnnouncement={shopAnnouncement}
            shopPolicies={shopPolicies}
            reducedMotion={reducedMotion}
            onViewPortfolio={onViewPortfolio}
            onEditShop={onEditShop}
          />
        )}

        {/* REVIEWS TAB — reputation summary + review rows.
            Only rendered when the seller has reviews (the tab itself is
            conditional on myReviewCount > 0). Owner can respond to reviews. */}
        {activeKey === 'reviews' && (
          <Reanimated.View
            key="reviews"
            entering={reducedMotion ? undefined : FadeIn.duration(Motion.transitions.tabSwitch.duration)}
            style={{ backgroundColor: colors.background, paddingBottom: SCROLL_BOTTOM_CLEARANCE, paddingTop: Space.md }}
          >
            {reviewSummary && reviewCount > 0 ? (
              <ReviewSummaryBlock summary={reviewSummary} />
            ) : null}
            {reviewsLoading && reviews.length === 0 ? (
              /* List-shaped skeleton, not a centered spinner: reviews
                 populate as rows, so the loading state reserves rows. */
              <View style={{ paddingHorizontal: Space.md, paddingVertical: Space.md, gap: Space.lg }} accessibilityLabel={tt('accessibility.loadingReviews')}>
                {[0, 1, 2].map((i) => (
                  <View key={i} style={{ gap: Space.xs }}>
                    <SkeletonLoader width="40%" height={TypographyV2.body.lineHeight} borderRadius={Radius.sm} />
                    <SkeletonLoader width="95%" height={TypographyV2.meta.lineHeight} borderRadius={Radius.sm} />
                    <SkeletonLoader width="70%" height={TypographyV2.meta.lineHeight} borderRadius={Radius.sm} />
                  </View>
                ))}
              </View>
            ) : reviewsError && reviews.length === 0 ? (
              <EmptyState
                density="compact"
                icon="cloud-offline-outline"
                title={tt('reviews.errorTitle')}
                subtitle={tt('reviews.errorSubtitle')}
                ctaLabel={tt('reviews.tryAgain')}
                onCtaPress={onRefetchReviews}
              />
            ) : reviews.length === 0 ? (
              <EmptyState
                density="compact"
                icon="chatbubble-ellipses-outline"
                title={tt('reviews.emptyTitle')}
                subtitle={tt('reviews.emptySubtitle')}
              />
            ) : (
              <View style={{ paddingHorizontal: Space.md }}>
                {reviews.map((review) => (
                  <ProfileReviewRow
                    key={review.id}
                    item={review}
                    onOpenReviewer={onOpenReviewer}
                    onOpenListing={onOpenListing}
                    onRespond={onRespond}
                  />
                ))}
              </View>
            )}
          </Reanimated.View>
        )}
      </View>
    </>
  );
}
