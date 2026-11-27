import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import {
  useOfflineQueue,
  selectPendingCount,
  selectDeadLetterCount,
  isNonReplayableLegacyWrite,
  isNonReplayableCollectionCreate,
} from '../../lib/offlineQueue';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';

/**
 * Offline-write truth surface (audit R76): mutations that exhausted retries
 * must stay visible to the user — never silently appear saved. This section
 * renders only while the queue holds pending or dead-lettered writes, and
 * offers the two honest resolutions: retry the failed ones, or acknowledge
 * and discard them.
 */
export function SettingsSyncSection() {
  const { t: ts } = useAppTranslation('settings');
  const pendingCount = useOfflineQueue(selectPendingCount);
  const failedCount = useOfflineQueue(selectDeadLetterCount);
  const reviewOnlyCount = useOfflineQueue((s) => {
    if (!s.activeOwnerId) return 0;
    return s.deadLetterQueue.filter((request) =>
      request.ownerId === s.activeOwnerId && isNonReplayableLegacyWrite(request),
    ).length;
  });
  /** A preserved collection create is a different outcome from a preserved wishlist
   *  toggle: the thing to verify is a collection, and the catalogue already carries copy
   *  that says so (`settings.sync.collectionReviewBody`, `…OnlyBody`,
   *  `collectionDiscardConfirmBody`). The queue has always been able to tell the two
   *  apart — `isNonReplayableCollectionCreate` (lib/offlineQueue.ts:41) is what
   *  `isNonReplayableLegacyWrite` delegates to — but that distinction never reached this
   *  surface, so every review-only write was described as "a wishlist or collection write".
   *  For a collection create the sentence points the user at the wrong place to check. */
  const collectionReviewCount = useOfflineQueue((s) => {
    if (!s.activeOwnerId) return 0;
    return s.deadLetterQueue.filter((request) =>
      request.ownerId === s.activeOwnerId && isNonReplayableCollectionCreate(request),
    ).length;
  });
  const retryAllDeadLetters = useOfflineQueue((s) => s.retryAllDeadLetters);
  const clearDeadLetters = useOfflineQueue((s) => s.clearDeadLetters);

  if (pendingCount === 0 && failedCount === 0) return null;

  const subtitleParts: string[] = [];
  if (pendingCount > 0) {
    subtitleParts.push(ts('rows.syncPending', { count: pendingCount }));
  }
  const failedActionCount = failedCount - reviewOnlyCount;
  if (failedActionCount > 0) {
    subtitleParts.push(ts('rows.syncFailed', { count: failedActionCount }));
  }
  if (reviewOnlyCount > 0) {
    subtitleParts.push(ts('rows.syncReview', { count: reviewOnlyCount }));
  }

  const openActions = () => {
    if (failedCount === 0) {
      Alert.alert(
        ts('sync.title'),
        ts('sync.pendingOnlyBody'),
        [{ text: ts('sync.dismiss'), style: 'cancel' }],
      );
      return;
    }
    const retryableCount = failedCount - reviewOnlyCount;
    const confirmDiscard = () => Alert.alert(
      ts(reviewOnlyCount > 0 ? 'sync.discardReviewConfirmTitle' : 'sync.discardConfirmTitle'),
      reviewOnlyCount > 0
        ? ts(
            collectionReviewCount > 0
              ? 'sync.collectionDiscardConfirmBody'
              : 'sync.reviewDiscardConfirmBody',
            { count: failedCount },
          )
        : ts('sync.discardConfirmBody', { count: failedCount }),
      [
        { text: ts('sync.dismiss'), style: 'cancel' },
        { text: ts('sync.discardConfirm'), style: 'destructive', onPress: clearDeadLetters },
      ],
    );
    const actions: AlertButton[] = [];
    if (retryableCount > 0) {
      actions.push({
        text: reviewOnlyCount > 0 ? ts('sync.retryOther') : ts('sync.retry'),
        onPress: retryAllDeadLetters,
      });
    }
    actions.push(
        {
          text: ts(reviewOnlyCount > 0 ? 'sync.discardReview' : 'sync.discard'),
          style: 'destructive',
          onPress: confirmDiscard,
        },
        { text: ts('sync.dismiss'), style: 'cancel' },
    );
    Alert.alert(
      ts('sync.title'),
      reviewOnlyCount > 0
        ? ts(
            collectionReviewCount > 0
              ? retryableCount > 0
                ? 'sync.collectionReviewBody'
                : 'sync.collectionReviewOnlyBody'
              : retryableCount > 0
                ? 'sync.reviewBody'
                : 'sync.reviewOnlyBody',
            { count: reviewOnlyCount },
          )
        : ts('sync.failedBody', { count: failedCount }),
      actions,
    );
  };

  return (
    <SettingsSection title={ts('sections.sync')}>
      <SettingsRow
        icon="sync-outline"
        title={ts('rows.syncTitle')}
        subtitle={subtitleParts.join(' · ')}
        onPress={openActions}
        isFirst
        isLast
      />
    </SettingsSection>
  );
}
