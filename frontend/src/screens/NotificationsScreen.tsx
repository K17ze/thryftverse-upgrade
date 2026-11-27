import React, { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';
import { ListRenderItem } from '@shopify/flash-list';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../navigation/types';
import { OfflineBanner } from '../components/OfflineBanner';
import { SyncRetryBanner } from '../components/SyncRetryBanner';
import { useStore } from '../store/useStore';
import { useConnectivity } from '../hooks/useConnectivity';
import { FlagshipScreen, FlagshipHeader } from '../components/flagship';
import { useSettingsPreferences } from '../context/SettingsPreferencesContext';
import { isQuietHoursActive } from '../preferences/settingsPreferences';
import {
  SwipeableNotificationRow,
  NotificationSectionHeader,
  NotificationFilterTabs,
  NotificationFilterSheet,
  NotificationHeaderActions,
  QuietHoursBadge,
  NotificationsList } from '../components/notifications';
import type { NotificationListItem, NotificationFilter } from '../components/notifications/notificationViewModels';
import { useNotificationFeed, useNotificationActions } from '../hooks/notifications';
import { useAppTranslation } from '../i18n/useAppTranslation';
import { Space } from '../theme/designTokens';
type NavT = NativeStackNavigationProp<RootStackParamList>;

// Server filter counts arrive after the first sync — until then each tab
// renders with no badge rather than a fabricated zero count.
const EMPTY_FILTER_COUNTS = {} as Record<NotificationFilter, number>;

export default function NotificationsScreen() {
  const navigation = useNavigation<NavT>();
  const { t } = useAppTranslation('notifications');
  const currentUser = useStore((state) => state.currentUser);
  const { isOffline } = useConnectivity();
  const { quietHours } = useSettingsPreferences();
  const quietActive = isQuietHoursActive(quietHours);

  const {
    notifications,
    setNotifications,
    isLoading,
    isLoadingMore,
    loadMoreFailed,
    retryPage,
    hasSyncError,
    isRefreshing,
    activeFilter,
    setActiveFilter,
    overflowVisible,
    setOverflowVisible,
    registerSwipeableRef,
    unreadCount,
    hasUnread,
    filterCounts,
    flattenedData,
    syncNotifications,
    loadMore,
    handleRefresh,
  } = useNotificationFeed();

  const {
    isMarkingAllRead,
    handleSwipeMarkRead,
    handleSwipeDismiss,
    handleMarkAllAsRead,
    handleOpenNotification,
    handleNotificationAction,
  } = useNotificationActions({
    notifications,
    setNotifications,
    hasUnread,
    // A successful mutation is stale-truth — silent resync converges the
    // filtered list and server filter-counts back to the server state.
    onMutated: () => void syncNotifications({ silent: true }),
  });

  const renderListItem = useCallback<ListRenderItem<NotificationListItem>>(
    ({ item }) => {
      if (item.type === 'header') {
        return (
          <NotificationSectionHeader
            sectionTitle={item.sectionTitle}
            isAttention={item.isAttention}
            itemCount={item.itemCount}
          />
        );
      }
      return (
        <SwipeableNotificationRow
          card={item.card}
          currentUserId={currentUser?.id}
          registerSwipeableRef={registerSwipeableRef}
          onOpen={handleOpenNotification}
          onSwipeMarkRead={handleSwipeMarkRead}
          onSwipeDismiss={handleSwipeDismiss}
          onAction={handleNotificationAction}
        />
      );
    },
    [
      currentUser?.id,
      registerSwipeableRef,
      handleOpenNotification,
      handleSwipeMarkRead,
      handleSwipeDismiss,
      handleNotificationAction,
    ]
  );

  const hiddenForFilters = overflowVisible ? 'no-hide-descendants' : 'auto';

  return (
    <FlagshipScreen
      header={
        <View accessibilityElementsHidden={overflowVisible} importantForAccessibility={hiddenForFilters}>
          <FlagshipHeader
            title={t('screen.title')}
            onBack={() => navigation.goBack()}
            rightAction={
              <NotificationHeaderActions
                unreadCount={unreadCount}
                isMarkingAllRead={isMarkingAllRead}
                onOpenPreferences={() => navigation.navigate('NotificationPreferences')}
                onMarkAllRead={handleMarkAllAsRead}
              />
            }
          />
        </View>
      }
      scrollEnabled={false}
      contentStyle={{ paddingHorizontal: 0, paddingTop: 0 }}
    >
      <View
        style={styles.feed}
        accessibilityElementsHidden={overflowVisible}
        importantForAccessibility={hiddenForFilters}
      >
        <NotificationFilterTabs
          activeFilter={activeFilter}
          unreadCount={unreadCount}
          onSelect={setActiveFilter}
          onOpenFilters={() => setOverflowVisible(true)}
        />

        {quietActive ? (
          <QuietHoursBadge onPress={() => navigation.navigate('NotificationPreferences')} />
        ) : null}

        {isOffline ? (
          <OfflineBanner onRetry={() => void handleRefresh()} />
        ) : null}

        {/* Sync error banner — visible when refresh fails but cached notifications exist */}
        {hasSyncError && notifications.length > 0 ? (
          <View style={{ paddingHorizontal: Space.md, marginBottom: Space.sm }}>
            <SyncRetryBanner
              message={t('syncError.message')}
              onRetry={() => void syncNotifications()}
              isRetrying={isLoading}
              telemetryContext="notifications_sync"
            />
          </View>
        ) : null}

        <NotificationsList
          data={flattenedData}
          renderItem={renderListItem}
          refreshing={isRefreshing}
          onRefresh={handleRefresh}
          onEndReached={loadMore}
          isLoading={isLoading}
          isLoadingMore={isLoadingMore}
          loadMoreFailed={loadMoreFailed}
          onRetryPage={() => void retryPage()}
          hasSyncError={hasSyncError}
          hasNotifications={notifications.length > 0}
          activeFilter={activeFilter}
          onRetry={() => void syncNotifications()}
          onDiscover={() => navigation.navigate('MainTabs')}
        />
      </View>

      {/* Filter sheet — all filters behind a single overflow funnel icon */}
      <NotificationFilterSheet
        visible={overflowVisible}
        onDismiss={() => setOverflowVisible(false)}
        activeFilter={activeFilter}
        filterCounts={filterCounts ?? EMPTY_FILTER_COUNTS}
        onSelect={(filter) => {
          setActiveFilter(filter);
          setOverflowVisible(false);
        }}
      />
    </FlagshipScreen>
  );
}

const styles = StyleSheet.create({ feed: { flex: 1, minHeight: 0 } });
