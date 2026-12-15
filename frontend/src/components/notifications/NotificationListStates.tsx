import React, { useMemo } from 'react';
import { View, StyleSheet } from 'react-native';
import { AppGlyph } from '../common/AppGlyph';
import { useAppTheme, type ThemeColors } from '../../theme/ThemeContext';
import { EmptyState } from '../EmptyState';
import { SkeletonLoader } from '../SkeletonLoader';
import { Control, Radius, Space } from '../../theme/designTokens';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  filterLabelForKey,
  type NotificationFilter } from './notificationViewModels';
import { NotificationLeadingSize } from './NotificationRowBase';

function NotificationSkeletonRows({ count }: { count: number }) {
  const { colors } = useAppTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <>
      {Array.from({ length: count }, (_, index) => index).map((index) => (
        <View key={index} style={styles.notificationSkeletonRow}>
          {/* The leading slot mirrors the row base's column exactly: a 40pt
              disc (the family's single leading rung — status chip, avatar and
              thumbnail all draw `NotificationLeadingSize`) inside the same
              48pt column the real row reserves, so the copy column starts at
              the same x when real rows land. */}
          <View style={styles.notificationSkeletonLeading}>
            <SkeletonLoader width={NotificationLeadingSize} height={NotificationLeadingSize} borderRadius={Radius.full} />
          </View>
          <View style={styles.notificationSkeletonCopy}>
            {/* Bar heights sit in the cap-height band of the row's three type
                roles (title 15 / body 14 / meta 12); the 4px gap approximates
                the row's own tight text stack. */}
            <SkeletonLoader width={index % 2 === 0 ? '58%' : '44%'} height={13} borderRadius={Radius.sm} />
            <SkeletonLoader width={index % 2 === 0 ? '88%' : '76%'} height={11} borderRadius={Radius.sm} />
            <SkeletonLoader width="30%" height={9} borderRadius={Radius.sm} />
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
  // Geometry mirror of a real row (NotificationRowBase: rowShell inset and
  // hairline, openTarget's 64pt floor, 4pt vertical padding, 8pt column
  // gap, top-aligned leading). The skeleton used to carry its own geometry —
  // 16pt padding, a 10pt gap, a different separator ink and no horizontal
  // inset — so the list visibly reshaped when real rows landed into these
  // slots. One box contract, stated here and asserted by
  // notificationRowAnatomy.test.tsx.
  notificationSkeletonRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Space.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle },
  // The row base's leading column (NotificationRowBase `leading`): the 40pt
  // visual centred in the 48pt slot, top-aligned like the real column.
  notificationSkeletonLeading: {
    width: Control.row,
    alignItems: 'center' },
  notificationSkeletonCopy: {
    flex: 1,
    minWidth: 0,
    gap: Space.xs },
  });
}
