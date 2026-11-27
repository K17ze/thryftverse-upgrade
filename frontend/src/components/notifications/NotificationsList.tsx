import React, { useCallback } from 'react';
import { StyleSheet } from 'react-native';
import { AppRefreshControl } from '../AppRefreshControl';
import { FlashList, ListRenderItem } from '@shopify/flash-list';
import { useAppTheme } from '../../theme/ThemeContext';
import { Space } from '../../theme/designTokens';
import {
  NotificationListEmpty,
  NotificationListFooter } from './NotificationListStates';
import { ListPaginationFooter } from '../ListPaginationFooter';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import type {
  NotificationFilter,
  NotificationListItem } from './notificationViewModels';
import { ListPrefetch } from '../../constants/listPrefetch';

export interface NotificationsListProps {
  data: NotificationListItem[];
  renderItem: ListRenderItem<NotificationListItem>;
  refreshing: boolean;
  onRefresh: () => void;
  onEndReached: () => void;
  isLoading: boolean;
  isLoadingMore: boolean;
  /** A deeper page failed — renders a retryable footer row. */
  loadMoreFailed: boolean;
  /** The footer's deliberate retry of that page. Passive scrolling does not
   *  re-read it; this control is the only thing that does. */
  onRetryPage: () => void;
  hasSyncError: boolean;
  hasNotifications: boolean;
  activeFilter: NotificationFilter;
  onRetry: () => void;
  onDiscover: () => void;
}

/**
 * The notifications FlashList. Data arrives pre-flattened (section headers
 * interleaved with notification rows) so cells recycle by type via
 * `getItemType`. Empty and footer states are owned by
 * NotificationListStates.
 */
export function NotificationsList({
  data,
  renderItem,
  refreshing,
  onRefresh,
  onEndReached,
  isLoading,
  isLoadingMore,
  loadMoreFailed,
  onRetryPage,
  hasSyncError,
  hasNotifications,
  activeFilter,
  onRetry,
  onDiscover,
}: NotificationsListProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');

  const getItemType = useCallback(
    (item: NotificationListItem) => item.type,
    []
  );

  const keyExtractor = useCallback(
    (item: NotificationListItem) =>
      item.type === 'header' ? `header-${item.sectionTitle}` : item.card.id,
    []
  );

  return (
    <FlashList
      data={data}
      keyExtractor={keyExtractor}
      getItemType={getItemType}
      renderItem={renderItem}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <AppRefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.brand}
          colors={[colors.brand]}
        />
      }
      onEndReached={onEndReached}
      onEndReachedThreshold={ListPrefetch.history}
      // Performance: notification lists can grow long; cap the render
      // batch to keep scroll at 58+ fps. FlashList recycles cells by
      // type via getItemType (header vs item) for efficient pooling.
      //
      // FlashList v2 (2.0.2) does not expose the v1 props
      // `windowSize` / `maxToRenderPerBatch`. The v2-native equivalents:
      //   - drawDistance controls how far beyond the viewport items are
      //     rendered — the v2 counterpart of `windowSize`. 2000dp gives
      //     a generous buffer (~2.5 screens each side) for smooth scroll.
      //   - overrideProps.initialDrawBatchSize caps the first render
      //     batch — the v2 counterpart of `maxToRenderPerBatch`.
      drawDistance={2000}
      overrideProps={{ initialDrawBatchSize: 6 }}
      ListEmptyComponent={
        <NotificationListEmpty
          isLoading={isLoading}
          hasSyncError={hasSyncError}
          hasNotifications={hasNotifications}
          activeFilter={activeFilter}
          onRetry={onRetry}
          onDiscover={onDiscover}
        />
      }
      ListFooterComponent={
        isLoadingMore ? (
          // Loading more looks like the rows that are coming, not a spinner at
          // the foot of a list that appears to have stopped.
          <NotificationListFooter />
        ) : loadMoreFailed ? (
          <ListPaginationFooter
            state="error"
            labels={{
              loading: t('states.loadingMore'),
              failed: t('states.loadMoreFailed'),
              retry: t('states.retry'),
            }}
            onRetry={onRetryPage}
          />
        ) : null
      }
    />
  );
}

const styles = StyleSheet.create({
  // No horizontal padding on the list content — each row already has its
  // own paddingHorizontal: Space.md in NotificationRowBase. Adding list-level
  // padding double-indents the rows, creating a wide flat margin of
  // background colour that reads as "grey slop". Rows extend edge-to-edge
  // with their internal padding providing the inset.
  listContent: { paddingHorizontal: 0, paddingTop: Space.xs, paddingBottom: Space.xxl + Space.xxl + Space.lg },
});
