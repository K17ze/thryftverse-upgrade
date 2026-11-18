import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator } from 'react-native';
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
import { Space } from '../../theme/designTokens';
import { RadiusRoleValue } from '../../theme/surfaceRadiusRules';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { RootStackParamList } from '../../navigation/types';
import type { Listing } from '../../domain';
import type { LookApiItem } from '../../services/looksApi';
import type { SellerReviewItem, SellerReviewSummary } from '../../services/sellerReviewsApi';
import type { SellerTrustSummary } from '../../platform/product';
import { ClosetGrid, type ClosetGridProps } from './ClosetGrid';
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
  onRetryLooks: () => void;
  onCreateLook: () => void;
  looksNavigation: NavT;

  // Boards tab — the owner's own moodboards (private included), always
  // rendered with the create affordance like the closet collections rail.
  boards: BoardItem[];
  boardsLoading: boolean;
  boardsError: boolean;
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
    onRetryLooks,
    onCreateLook,
    looksNavigation,
    // Boards
    boards,
    boardsLoading,
    boardsError,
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

  return (
    <>
      {/* ── 9. STICKY FLAT TAB RAIL ── */}
      <MyProfileTabRail
        tabs={tabs}
        activeKey={activeKey}
        onChange={(key) => onTabChange(key as TabKey)}
      />

      {/* ── 10. ACTIVE TAB CONTENT ── */}
      <View
        onLayout={(e) => { onTabContentLayout?.(e.nativeEvent.layout.y); }}
      >
        {/* SHOP TAB — curated featured rail (when present) leading the
            three-column media mosaic, edge-to-edge (Depop grammar) */}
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
            {looksLoading ? (
              <View style={{ paddingHorizontal: Space.md, gap: Space.md }} accessibilityLabel={tt('accessibility.loadingLooks')}>
                <SkeletonLoader width="100%" height={360} borderRadius={RadiusRoleValue.elevatedPanel} />
                <SkeletonLoader width="100%" height={280} borderRadius={RadiusRoleValue.elevatedPanel} />
              </View>
            ) : looksError ? (
              <EmptyState
                density="compact"
                icon="cloud-offline-outline"
                title={tt('looks.errorTitle')}
                subtitle={tt('looks.errorSubtitle')}
                ctaLabel={tt('looks.tryAgain')}
                onCtaPress={onRetryLooks}
              />
            ) : looks.length === 0 ? (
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
                isLoading={false}
                error={null}
                isSelfProfile
                onRetry={onRetryLooks}
                onCreateLook={onCreateLook}
                navigation={looksNavigation}
              />
            )}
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
            {boardsLoading ? (
              <View style={{ paddingHorizontal: Space.md, gap: Space.md }} accessibilityLabel={tt('accessibility.loadingBoards')}>
                <SkeletonLoader width="100%" height={240} borderRadius={RadiusRoleValue.elevatedPanel} />
                <SkeletonLoader width="100%" height={240} borderRadius={RadiusRoleValue.elevatedPanel} />
              </View>
            ) : boardsError ? (
              <EmptyState
                density="compact"
                icon="cloud-offline-outline"
                title={tt('boards.errorTitle')}
                subtitle={tt('boards.errorSubtitle')}
                ctaLabel={tt('boards.tryAgain')}
                onCtaPress={onRetryBoards}
              />
            ) : boards.length === 0 ? (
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
                />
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
              <View style={{ paddingVertical: Space.xl, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={colors.brand} />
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
