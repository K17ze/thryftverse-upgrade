import React from 'react';
import { View, Text, StyleSheet, useWindowDimensions } from 'react-native';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space, FontFamily, Radius, Control } from '../../theme/designTokens';
import { TypographyV2 } from '../../theme/typography.v2';
import { AnimatedPressable } from '../AnimatedPressable';
import { AppIcon } from '../common/AppIcon';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type { PublicProfileUser, PublicProfileStorefrontSummary } from '../../services/profileApi';
import type { SellerTrustSummary } from '../../platform/product';
import { SkeletonLoader } from '../SkeletonLoader';
import { UserProfileAboutTab } from './UserProfileAboutTab';
import { UserProfileBoardsTab } from './UserProfileBoardsTab';
import type { BoardItem } from '../profile/boardItems';
import type { UserProfileTab, UserProfileShopSegment } from '../../hooks/userprofile';
import { SHOP_COLS, CARD_ASPECT } from '../../hooks/userprofile/constants';

interface UserProfileListStatesProps {
  activeTab: UserProfileTab;
  shopSegment: UserProfileShopSegment;
  searchQuery?: string;
  onClearSearch?: () => void;
  isLoading: boolean;
  hasError: boolean;
  isEmpty: boolean;
  onRetry: () => void;
  targetProfile: PublicProfileUser | null;
  storefrontSummary: PublicProfileStorefrontSummary | null;
  sellerTrust?: SellerTrustSummary | null;
  /** Boards-tab content — the member's public moodboards. */
  boards?: BoardItem[];
  onPressBoard?: (id: string) => void;
  /**
   * The aggregate flagged canViewSocialContent false — a private profile the
   * viewer does not follow. Social tabs then withhold content that cannot
   * exist for this viewer, and their empty states must say so honestly
   * instead of promising items ("hasn't published any… yet") that the
   * viewer is simply not allowed to see.
   */
  socialContentGated?: boolean;
}

/**
 * Empty / error content for the profile list. The About tab renders static
 * editorial content instead of a paginated list, so it delegates to
 * UserProfileAboutTab; the other tabs get query-backed loading, retryable
 * error, and per-tab empty states.
 */
export function UserProfileListStates({
  activeTab,
  shopSegment,
  searchQuery,
  onClearSearch,
  isLoading,
  hasError,
  isEmpty,
  onRetry,
  targetProfile,
  storefrontSummary,
  sellerTrust,
  boards,
  onPressBoard,
  socialContentGated = false,
}: UserProfileListStatesProps) {
  const { colors } = useAppTheme();
  const { width } = useWindowDimensions();
  // Matches the settled shop grid exactly: edge-to-edge SHOP_COLS columns
  // at the shared Space.sm gap, with the same CARD_ASPECT the screen passes
  // to ProfileShopTile. One geometry source ⇒ no skeleton→content shift.
  const tileWidth = (width - Space.sm * (SHOP_COLS - 1)) / SHOP_COLS;
  const tileHeight = tileWidth * CARD_ASPECT;
  const { t } = useAppTranslation('profile');
  const MUTED = colors.textMuted;
  const TEXT = colors.textPrimary;

  if (activeTab === 'About') {
    return (
      <UserProfileAboutTab
        targetProfile={targetProfile}
        storefrontSummary={storefrontSummary}
        sellerTrust={sellerTrust}
      />
    );
  }
  if (activeTab === 'Boards') {
    return (
      <UserProfileBoardsTab
        boards={boards ?? []}
        isLoading={isLoading}
        hasError={hasError}
        onRetry={onRetry}
        onPressBoard={onPressBoard}
        username={targetProfile?.username}
        socialContentGated={socialContentGated}
      />
    );
  }
  if (isLoading) return activeTab === 'Listings' ? (
    <View accessibilityLabel={t('shop.loading')} accessibilityState={{ busy: true }} style={styles.loadingGrid}>
      {Array.from({ length: 6 }, (_, index) => <View key={index} style={{ width: tileWidth }}><SkeletonLoader width="100%" height={tileHeight} borderRadius={Radius.xl} /></View>)}
    </View>
  ) : null;
  if (hasError) {
    return (
      <AnimatedPressable
        style={styles.listState}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={t('states.retryContentA11y')}
      >
        <AppIcon name="cloud-offline" size="hero" color="textMuted" decorative />
        <Text style={[styles.listStateTitle, { color: TEXT }]}>
          {activeTab === 'Listings'
            ? t('states.loadErrorListings')
            : activeTab === 'Looks'
              ? t('states.loadErrorLooks')
              : t('states.loadErrorReviews')}
        </Text>
        <Text style={[styles.listStateSub, { color: MUTED }]}>{t('states.tapToRetry')}</Text>
      </AnimatedPressable>
    );
  }
  if (isEmpty) {
    // Depop empty-state grammar — the handle does the work:
    // "@name hasn't listed any items… yet" (strings: profile_other_shop_
    // empty_state_text / f_empty_state_*). One line, no body copy.
    const handle = targetProfile?.username ? `@${targetProfile.username}` : '';
    const emptyParams = { username: handle };
    const emptyBody = (key: string) => {
      const value = t(key, emptyParams);
      return value && value !== key ? (
        <Text style={[styles.listStateSub, { color: MUTED }]}>{value}</Text>
      ) : null;
    };
    if (activeTab === 'Listings' && searchQuery) {
      return <View style={styles.listState} accessibilityLiveRegion="polite">
        <AppIcon concept="search" size="hero" color="textMuted" decorative />
        <Text style={[styles.listStateTitle, { color: TEXT }]}>{t('shop.noMatches')}</Text>
        <Text style={[styles.listStateSub, { color: MUTED }]}>{t('shop.noMatchesFor', { query: searchQuery })}</Text>
        <AnimatedPressable onPress={onClearSearch} accessibilityRole="button" accessibilityLabel={t('shop.clear')} accessibilityHint={t('shop.clearHint')} style={styles.clearSearch}>
          <Text style={[styles.listStateTitle, { color: TEXT }]}>{t('shop.clear')}</Text>
        </AnimatedPressable>
      </View>;
    }
    if (activeTab === 'Listings') {
      return (
        <View style={styles.listState}>
          <AppIcon name="shirt" size="hero" color="textMuted" decorative />
          <Text style={[styles.listStateTitle, { color: TEXT }]}>
            {shopSegment === 'forsale'
              ? t('states.emptyForSaleTitle', emptyParams)
              : t('states.emptySoldTitle', emptyParams)}
          </Text>
          {emptyBody(shopSegment === 'forsale' ? 'states.emptyForSaleBody' : 'states.emptySoldBody')}
        </View>
      );
    }
    if (activeTab === 'Looks') {
      // Gated viewer: the looks may well exist — they are just not this
      // viewer's to see. Honest copy names the boundary instead of
      // promising an empty tab that will never fill.
      return (
        <View style={styles.listState}>
          <AppIcon concept="gallery" size="hero" color="textMuted" decorative />
          <Text style={[styles.listStateTitle, { color: TEXT }]}>
            {socialContentGated
              ? t('states.gatedLooksTitle', emptyParams)
              : t('states.emptyLooksTitle', emptyParams)}
          </Text>
          {socialContentGated ? null : emptyBody('states.emptyLooksBody')}
        </View>
      );
    }
    return (
      <View style={styles.listState}>
        <AppIcon name="chatbubble-ellipses" size="hero" color="textMuted" decorative />
        <Text style={[styles.listStateTitle, { color: TEXT }]}>{t('states.emptyReviewsTitle', emptyParams)}</Text>
        {emptyBody('states.emptyReviewsBody')}
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  loadingGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  clearSearch: { minHeight: Control.hit, justifyContent: 'center', paddingHorizontal: Space.md },
  listState: { alignItems: 'center', justifyContent: 'center', paddingVertical: Space.xl, paddingHorizontal: Space.md, gap: Space.sm },
  listStateTitle: { fontSize: TypographyV2.bodyStrong.size, fontFamily: FontFamily.semibold },
  listStateSub: { fontSize: TypographyV2.meta.size, fontFamily: FontFamily.regular, textAlign: 'center' },
});
