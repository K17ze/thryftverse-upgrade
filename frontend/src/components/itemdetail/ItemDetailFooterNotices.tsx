import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SyncRetryBanner } from '../SyncRetryBanner';
import { CommerceDetailUnavailableInline } from '../commerce/detail';
import { useAppTranslation } from '../../i18n/useAppTranslation';
import { Space } from '../../theme/designTokens';

export interface ItemDetailFooterNoticesProps {
  /** recsError && recommendationSections.length === 0. */
  showRecsError: boolean;
  /** Re-run the recommendations request — a failed fetch is retriable,
   *  so the error state must not be a dead end. */
  onRecsRetry?: () => void;
  /** Truthy when a backend sync error exists (lastError). */
  hasSyncError: boolean;
  isSyncing: boolean;
  onSyncRetry: () => void;
}

/**
 * Bottom-of-scroll notices only — the recommendations-unavailable inline
 * error and the sync retry banner. The transactional trust band is NOT here:
 * it is mounted once, directly under price/title, so buyer protection is
 * seen before the buyer can act on the commitment dock. Transient error
 * notices stay last so they read as the freshest state.
 */
export function ItemDetailFooterNotices({
  showRecsError,
  onRecsRetry,
  hasSyncError,
  isSyncing,
  onSyncRetry,
}: ItemDetailFooterNoticesProps) {
  const { t } = useAppTranslation('listing');
  return (
    <>
      {showRecsError && (
        <View style={styles.recErrorRow}>
          <CommerceDetailUnavailableInline
            title={t('detail.footer.recommendationsUnavailableTitle')}
            body={t('detail.footer.recommendationsUnavailableBody')}
            onRetry={onRecsRetry}
          />
        </View>
      )}

      {/* Sync retry banner — only when there is a real sync error */}
      {hasSyncError ? (
        <View style={styles.syncRetryWrap}>
          <SyncRetryBanner
            message={t('detail.footer.syncRetryMessage')}
            onRetry={onSyncRetry}
            isRetrying={isSyncing}
            telemetryContext="item_detail_listing_sync"
          />
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  // ── Discovery ──
  recErrorRow: {
    paddingHorizontal: Space.md,
    // Section-gap rung — the tail notices keep the same 24pt section
    // rhythm as the sections above them.
    paddingVertical: Space.lg,
  },
  // ── Sync retry ──
  syncRetryWrap: {
    paddingHorizontal: Space.md,
    paddingTop: Space.sm,
  },
});
