import React, { useCallback, useMemo } from 'react';
import { FlashList } from '@shopify/flash-list';
import { ListPrefetch } from '../constants/listPrefetch';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { AppRefreshControl } from '../components/AppRefreshControl';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { LookMasonryTile } from '../components/look/LookMasonryTile';
import { ExploreFooter, ExploreEmpty } from '../components/lookdetail/LookExploreStates';
import { useLooksExplore } from '../hooks/looks/useLooksExplore';
import { useAppTheme, type ThemeColors } from '../theme/ThemeContext';
import { FeedLayout, Space } from '../theme/designTokens';
import { useAppTranslation } from '../i18n/useAppTranslation';
import type { RootStackParamList } from '../navigation/types';
import type { LookApiItem } from '../services/looksApi';

type Props = NativeStackScreenProps<RootStackParamList, 'LooksExplore'>;
type Styles = ReturnType<typeof createStyles>;

/**
 * LooksExploreScreen — the paged destination behind every "see all" on the
 * looks rails (the home feed break, the discovery Looks chapter).
 *
 * The rails ask for six items and never page; that is right for a rail and
 * wrong for a destination. This screen walks the same ranked lane the rails
 * read (`GET /looks?sort=foryou`) through `useLooksExplore`: the server's
 * opaque rank cursor extends the walk, a failed page is held and retried
 * explicitly, and the stopping cue is only ever a claim the server's own
 * exhausted cursor made.
 *
 * The state grammar is the look-detail explore grid's own — ExploreEmpty
 * (first-read failure vs truly empty) and ExploreFooter (loading,
 * error+retry, end) — so the two explore surfaces cannot drift into two
 * dialects. Guests see the same ranked public pool: visibility is the
 * endpoint's gate, not this screen's.
 */
export default function LooksExploreScreen({ navigation }: Props) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('looks');
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { width } = useWindowDimensions();

  const {
    looks, loading, loadingMore, hasMore, error, pageError,
    loadMore, retryFirstPage, retryLoadMore, refresh,
  } = useLooksExplore();

  const columns = FeedLayout.columnsFor(width);
  const tileWidth = FeedLayout.tileWidth(width, columns);

  const handleTilePress = useCallback((lookId: string) => {
    navigation.navigate('LookDetail', { lookId });
  }, [navigation]);

  const handleRefresh = useCallback(() => {
    void refresh();
  }, [refresh]);

  // Scrolling asks for the next page; the footer's Retry asks for the page
  // that just failed. Left as one path, every scroll after a failure re-fires
  // the same failing request (the hook's failed-cursor gate is the backstop).
  const handleEndReached = useCallback(() => {
    if (pageError) return;
    void loadMore();
  }, [pageError, loadMore]);

  const renderItem = useCallback(({ item }: { item: LookApiItem }) => (
    <View style={styles.cell} role="listitem">
      <LookMasonryTile
        look={item}
        onPress={handleTilePress}
        aspectRatio={
          typeof item.coverAspectRatio === 'number' && Number.isFinite(item.coverAspectRatio) && item.coverAspectRatio > 0
            ? item.coverAspectRatio
            : 4 / 5
        }
        tileWidth={tileWidth}
        testID={`looks-explore-tile-${item.id}`}
      />
    </View>
  ), [handleTilePress, tileWidth, styles.cell]);

  return (
    <FlagshipScreen
      header={
        <FlagshipHeader
          title={t('explore.screenTitle')}
          onBack={() => navigation.goBack()}
        />
      }
      scrollEnabled={false}
      contentStyle={styles.screenContent}
    >
      <FlashList
        data={looks}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        numColumns={columns}
        masonry
        role="list"
        testID="looks-explore-grid"
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        onEndReached={handleEndReached}
        // The feed rung — this is an infinite masonry grid like the home and
        // discovery feeds, not a roster rail.
        onEndReachedThreshold={ListPrefetch.feed}
        ListEmptyComponent={
          <ExploreEmpty loading={loading} error={error} onRetry={retryFirstPage} />
        }
        // One footer state machine for the whole walk — the same component
        // the look-detail explore grid ends its scroll with.
        ListFooterComponent={
          <ExploreFooter
            loading={loading}
            loadingMore={loadingMore}
            error={pageError}
            hasItems={looks.length > 0}
            hasMore={hasMore}
            onRetryMore={retryLoadMore}
          />
        }
        refreshControl={
          <AppRefreshControl
            refreshing={loading}
            onRefresh={handleRefresh}
            tintColor={colors.brand}
            colors={[colors.brand]}
          />
        }
      />
    </FlagshipScreen>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screenContent: { flex: 1, backgroundColor: colors.background },
    listContent: {
      paddingHorizontal: FeedLayout.gridContentInset,
      paddingBottom: Space.xxl,
      flexGrow: 1,
    },
    // Half the published gutter per cell — the grid gap the shared masonry
    // renderer applies, split across neighbours (HomeMasonryFeed's split).
    cell: {
      padding: FeedLayout.gridGap / 2,
    },
  });
}