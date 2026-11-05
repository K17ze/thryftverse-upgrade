import React from 'react';
import { View, StyleSheet } from 'react-native';
import { SyncRetryBanner } from '../SyncRetryBanner';
import { CommerceDetailUnavailableInline } from '../commerce/detail';
import { Space } from '../../theme/designTokens';
import { ItemDetailTrustBlock } from './ItemDetailTrustBlock';
import type { ListingCommerceContext, SellerTrustSummary } from '../../platform/product';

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
  /** Seller trust summary — drives the member-since and reviews rows of
   *  the trust tail. Absent suppresses those rows only. */
  seller?: SellerTrustSummary | null;
  /** Server commerce context — drives the buyer-protection row. */
  commerce?: ListingCommerceContext | null;
  /** True while the listing can still transact for this viewer — gates
   *  the secure-checkout line (a sold, paused or brokered listing cannot
   *  promise checkout). */
  canTransact?: boolean;
  /** Opens the "Costs, delivery & protection" terms sheet. */
  onShowPurchaseDetails?: () => void;
  /** Opens the seller profile — the surface that hosts reviews. */
  onViewSeller?: () => void;
}

/**
 * Bottom-of-scroll tail — the transactional trust block first, then the
 * recommendations-unavailable inline error and the sync retry banner.
 * The trust block self-omits rows whose facts are absent; transient
 * error notices stay last so they read as the freshest state.
 */
export function ItemDetailFooterNotices({
  showRecsError,
  onRecsRetry,
  hasSyncError,
  isSyncing,
  onSyncRetry,
  seller = null,
  commerce = null,
  canTransact = false,
  onShowPurchaseDetails,
  onViewSeller,
}: ItemDetailFooterNoticesProps) {
  return (
    <>
      <ItemDetailTrustBlock
        seller={seller}
        commerce={commerce}
        canTransact={canTransact}
        onShowPurchaseDetails={onShowPurchaseDetails}
        onViewSeller={onViewSeller}
      />
      {showRecsError && (
        <View style={styles.recErrorRow}>
          <CommerceDetailUnavailableInline
            title="Recommendations unavailable"
            body="Recommendations are temporarily unavailable."
            onRetry={onRecsRetry}
          />
        </View>
      )}

      {/* Sync retry banner — only when there is a real sync error */}
      {hasSyncError ? (
        <View style={styles.syncRetryWrap}>
          <SyncRetryBanner
            message="Pull latest listing changes now."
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
