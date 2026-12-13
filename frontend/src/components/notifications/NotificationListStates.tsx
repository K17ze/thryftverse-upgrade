import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { AppGlyph } from '../common/AppGlyph';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { EmptyState } from '../EmptyState';
import { SkeletonLoader } from '../SkeletonLoader';
import { Radius, Space } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  filterLabelForKey,
  type NotificationFilter } from './notificationViewModels';

function NotificationSkeletonRows({ count }: { count: number }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <>
      {Array.from({ length: count }, (_, index) => index).map((index) => (
        <View key={index} style={styles.notificationSkeletonRow}>
          {/* The leading visual is now a 40px circle everywhere — the status
              icon's tinted chip and the social avatar share that silhouette —
              so the placeholder mirrors a disc, not a rounded square. */}
          <SkeletonLoader width={40} height={40} borderRadius={Radius.full} />
          <View style={styles.notificationSkeletonCopy}>
            <SkeletonLoader width={index % 2 === 0 ? '58%' : '44%'} height={13} borderRadius={Radius.sm} />
            <SkeletonLoader width={index % 2 === 0 ? '88%' : '76%'} height={11} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
            <SkeletonLoader width="30%" height={9} borderRadius={Radius.sm} style={{ marginTop: Space.sm }} />
          </View>
        </View>
      ))}
    </>
  );
}

/** Full-list loading skeleton shown while the first page is in flight. */
export function NotificationListLoading() {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.notificationSkeletonList} accessibilityLabel={t('states.loading')}>
      <NotificationSkeletonRows count={5} />
    </View>
  );
}

/** Pagination footer skeleton shown while the next page is in flight. */
export function NotificationListFooter() {
  const { t } = useAppTranslation('notifications');
  return (
    <View accessibilityLabel={t('states.loadingMore')}>
      <NotificationSkeletonRows count={2} />
    </View>
  );
}

export interface NotificationListEmptyProps {
  isLoading: boolean;
  hasSyncError: boolean;
  /** Whether the currently rendered (filtered) list has items. */
  hasNotifications: boolean;
  activeFilter: NotificationFilter;
  onRetry: () => void;
  onDiscover: () => void;
}

/**
 * List empty state, in priority order:
 *   1. loading skeleton (first page in flight)
 *   2. sync error with no cached items (retryable)
 *   3. non-'all' filter (filtered-empty — the filtered query proved this
 *      bucket has no rows, so "No {filter} yet" is always honest even when
 *      we don't know what other filters hold)
 *   4. fully caught up (discover CTA)
 */
export function NotificationListEmpty({
  isLoading,
  hasSyncError,
  hasNotifications,
  activeFilter,
  onRetry,
  onDiscover,
}: NotificationListEmptyProps) {
  const { colors } = useAppTheme();
  const { t } = useAppTranslation('notifications');
  const styles = useMemo(() => createStyles(colors), [colors]);

  if (isLoading) {
    return <NotificationListLoading />;
  }

  if (hasSyncError && !hasNotifications) {
    return (
      <EmptyState
        density="compact"
        icon="cloud-offline-outline"
        title={t('states.loadErrorTitle')}
        subtitle={t('states.loadErrorSubtitle')}
        iconColor={colors.textMuted}
        ctaLabel={t('states.retry')}
        onCtaPress={onRetry}
      />
    );
  }

  if (activeFilter !== 'all') {
    return (
      <EmptyState
        density="compact"
        icon="notifications-outline"
        title={t('states.filteredEmptyTitle', { filter: filterLabelForKey(activeFilter).toLowerCase() })}
        subtitle={t('states.filteredEmptySubtitle')}
        iconColor={colors.textMuted}
      />
    );
  }

  return (
    <EmptyState
      density="compact"
      graphic={
        <View style={styles.caughtUpGraphic}>
          <AppGlyph name="verified-check" size="display" color="brand" decorative />
        </View>
      }
      title={t('states.caughtUpTitle')}
      subtitle={t('states.caughtUpSubtitle')}
      hint={t('states.caughtUpHint')}
      ctaLabel={t('states.discoverCta')}
      onCtaPress={onDiscover}
      iconColor={colors.brand}
    />
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  caughtUpGraphic: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.sm },
  notificationSkeletonList: {
    paddingTop: Space.sm },
  notificationSkeletonRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.smPlus,
    paddingVertical: Space.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border },
  notificationSkeletonCopy: {
    flex: 1 },
  });
}
