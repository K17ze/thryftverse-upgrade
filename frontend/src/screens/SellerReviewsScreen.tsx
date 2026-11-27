import React, { useCallback, useMemo } from 'react';
import { ListPrefetch } from '../constants/listPrefetch';
import {
  FlatList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { ListPaginationFooter, type ListPaginationFooterState } from '../components/ListPaginationFooter';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { ChromeGeometry, AvatarSize, Radius, Space } from '../theme/designTokens';
import { TypographyV2 } from '../theme/typography.v2';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { EmptyState } from '../components/EmptyState';
import { SkeletonLoader } from '../components/SkeletonLoader';
import {
  ProfileReviewRow,
  ReviewSummaryBlock,
} from '../components/profile/ProfileReviews';
import { useSellerReviewsInfinite } from '../platform/server';
import { openProfile } from '../navigation/openProfile';
import { openProductDetail } from '../platform/product/openProductDetail';
import { useStore } from '../store/useStore';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { RootStackParamList } from '../navigation/types';
import type { SellerReviewItem } from '../services/sellerReviewsApi';

type Props = NativeStackScreenProps<RootStackParamList, 'SellerReviews'>;
type Styles = ReturnType<typeof createStyles>;

/**
 * SellerReviewsScreen — the standalone reviews surface the item page's
 * "See all reviews" row opens (eBay's item page opens a reviews surface too).
 *
 * The data path is the profile's own: `useSellerReviewsInfinite` wraps
 * GET /sellers/:sellerId/reviews and returns the same `SellerReviewSummary`
 * and `SellerReviewItem` rows the profile Reviews tab renders. This screen
 * composes the same `ReviewSummaryBlock` / `ProfileReviewRow` components, so
 * the two surfaces share one visual grammar and cannot drift.
 *
 * States: first-page skeleton, empty, retryable error, pull-to-refresh, and
 * cursor pagination ("load more"). The endpoint does not expose review
 * sorting, filtering or a photo-viewer contract, so this screen does not
 * invent those controls.
 */
export default function SellerReviewsScreen({ navigation, route }: Props) {
  const { sellerId, sellerName } = route.params;
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('profile');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const currentUserId = useStore((state) => state.currentUser?.id);

  const reviewsQuery = useSellerReviewsInfinite(sellerId);
  const {
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    isRefetching,
  } = reviewsQuery;

  const reviews = useMemo<SellerReviewItem[]>(() => {
    const pages = reviewsQuery.data?.pages ?? [];
    const items: SellerReviewItem[] = [];
    for (const page of pages) for (const review of page.items) items.push(review);
    return items;
  }, [reviewsQuery.data]);

  const summary = reviewsQuery.data?.pages?.[0]?.summary ?? null;
  const isLoading = reviewsQuery.isLoading && reviews.length === 0;
  const isError = reviewsQuery.isError && reviews.length === 0;
  const sellerLabel = sellerName?.trim() || null;

  const handleRefresh = useCallback(() => {
    void refetch();
  }, [refetch]);

  // Two ways to ask for the next page, kept apart on purpose. Scrolling reaches
  // the end of what is on screen; a reader who wants the page that just failed
  // asked for it. Left as one path, every scroll after a failure re-issued the
  // same failing request, so the retry the footer offers reads as the deliberate
  // act it is supposed to be instead of being drowned out by scroll.
  const handleLoadMore = useCallback(() => {
    if (isFetchNextPageError) return;
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [isFetchNextPageError, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const retryNextPage = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const renderItem = useCallback(
    ({ item }: { item: SellerReviewItem }) => (
      // `listitem` gives the row a place in the list's reading order; the
      // interactive regions inside ProfileReviewRow carry their own roles and
      // labels (open reviewer, open purchased listing).
      <View role="listitem" testID={`seller-review-row-${item.id}`}>
        <ProfileReviewRow
          item={item}
          onOpenReviewer={(reviewerId) =>
            openProfile(navigation, reviewerId, currentUserId)
          }
          onOpenListing={(listingId) =>
            openProductDetail(navigation, {
              referenceKind: 'listing',
              canonicalId: listingId,
              sourceSurface: 'SellerReviews',
            })
          }
        />
      </View>
    ),
    [navigation, currentUserId],
  );

  const listState = isLoading ? (
    <ReviewRowsSkeleton styles={styles} label={t('common:states.loading')} />
  ) : isError ? (
    <EmptyState
      density="compact"
      icon="cloud-offline-outline"
      title={t('states.loadErrorReviews')}
      subtitle={t('states.tapToRetry')}
      ctaLabel={t('common:buttons.retry')}
      onCtaPress={handleRefresh}
    />
  ) : (
    <EmptyState
      density="compact"
      icon="chatbubble-ellipses-outline"
      title={t('states.emptyReviewsTitle', {
        username: sellerLabel ?? 'This seller',
      })}
    />
  );

  // Pagination follows the app's window convention: the list pages as the reader
  // approaches the end, says quietly when the next page is on its way, says plainly
  // when that page failed and offers the one thing the reader can do about it. An
  // end row is a claim about the reviews and only the endpoint's own exhausted
  // cursor may make it — `hasNextPage: undefined` is not "there are no more", it
  // is "not known yet", so it claims nothing.
  const paginationState: ListPaginationFooterState | null = isFetchNextPageError
    ? 'error'
    : isFetchingNextPage
      ? 'loading'
      : hasNextPage === false && reviews.length > 0
        ? 'end'
        : null;

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('common:trust.reviews')}
          subtitle={sellerLabel ?? undefined}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={styles.screenContent}
    >
      <FlatList
        data={reviews}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        role="list"
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        onEndReached={isFetchNextPageError ? undefined : handleLoadMore}
        onEndReachedThreshold={ListPrefetch.roster}
        ListHeaderComponent={
          summary && !isLoading ? <ReviewSummaryBlock summary={summary} /> : null
        }
        ListEmptyComponent={listState}
        ListFooterComponent={paginationState ? (
          <ListPaginationFooter
            state={paginationState}
            labels={{
              loading: t('reviews.pagination.loadingMore'),
              failed: t('reviews.pagination.loadMoreFailed'),
              retry: t('reviews.pagination.retry'),
              end: t('reviews.pagination.end'),
            }}
            onRetry={retryNextPage}
          />
        ) : null}
        refreshControl={
          <AppRefreshControl
            refreshing={isRefetching && !isFetchingNextPage}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
      />
    </FlagshipScreen>
  );
}

/**
 * First-page skeleton in the shape of the real composition: one reputation
 * summary row, then avatar + identity + comment lines per review. Geometry is
 * token-derived so resolving data does not shift the page.
 */
function ReviewRowsSkeleton({ styles, label }: { styles: Styles; label: string }) {
  return (
    <View
      style={styles.skeletonRoot}
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
    >
      <View style={styles.skeletonSummary}>
        <View style={styles.skeletonAvg}>
          <SkeletonLoader
            width={AvatarSize.lg}
            height={AvatarSize.lg}
            borderRadius={Radius.full}
          />
          <SkeletonLoader
            width="55%"
            height={TypographyV2.meta.size}
            borderRadius={Radius.sm}
          />
        </View>
        <View style={styles.skeletonDist}>
          {[0, 1, 2, 3, 4].map((row) => (
            <SkeletonLoader
              key={row}
              width="100%"
              height={Space.xs}
              borderRadius={Radius.full}
            />
          ))}
        </View>
      </View>
      {[0, 1, 2].map((row) => (
        <View key={row} style={styles.skeletonRow}>
          <SkeletonLoader
            width={AvatarSize.md}
            height={AvatarSize.md}
            borderRadius={Radius.full}
          />
          <View style={styles.skeletonIdentity}>
            <SkeletonLoader
              width="45%"
              height={TypographyV2.bodyStrong.size}
              borderRadius={Radius.sm}
            />
            <SkeletonLoader
              width="65%"
              height={TypographyV2.meta.size}
              borderRadius={Radius.sm}
            />
            <SkeletonLoader
              width="90%"
              height={TypographyV2.body.size}
              borderRadius={Radius.sm}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screenContent: {
      paddingHorizontal: 0,
      paddingTop: 0,
    },
    listContent: {
      paddingBottom: ChromeGeometry.screenBottomInset,
    },
    skeletonRoot: {
      paddingBottom: Space.md,
    },
    skeletonSummary: {
      flexDirection: 'row',
      gap: Space.lg,
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    skeletonAvg: {
      alignItems: 'center',
      gap: Space.xs,
    },
    skeletonDist: {
      flex: 1,
      justifyContent: 'center',
      gap: Space.sm,
    },
    skeletonRow: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Space.smPlus,
      paddingHorizontal: Space.md,
      paddingVertical: Space.md,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    skeletonIdentity: {
      flex: 1,
      gap: Space.sm,
    },
  });
}
