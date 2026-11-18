/**
 * CoOwnOfflineBanner — offline indicator for Co-Own screens.
 *
 * Shows a quiet banner when the device is offline. Does not block
 * interaction — cached data may still be visible. Follows source §14:
 * "offline" state must be designed, not just a blank screen.
 *
 * See docs/coown/flagship-exchange-upgrade/07 §1.
 *
 * GAP-CMP-04: this file hand-drew an exact copy of the commerce-detail
 * offline surface (its own header said it "delegates to this same pattern"
 * while repeating its whole style block). It is now a thin consumer of the
 * shared AppInlineBanner ('inset', warning), so Co-Own and product-detail
 * surfaces cannot drift apart. Two micro-normalizations come with it and are
 * recorded in the primitive's header: title→detail gap 2pt → 1pt (the shared
 * inset value) and the detail line allowed to wrap at 2 lines instead of
 * clamping at 1 — long "last synced" labels reflow now.
 */
import React from 'react';
import { AppInlineBanner } from '../ui/AppInlineBanner';

export interface CoOwnOfflineBannerProps {
  /** Whether the device is currently offline. */
  isOffline: boolean;
  /** Optional last-synced timestamp label. */
  lastSyncedLabel?: string;
}

export function CoOwnOfflineBanner({ isOffline, lastSyncedLabel }: CoOwnOfflineBannerProps) {
  if (!isOffline) return null;

  return (
    <AppInlineBanner
      placement="inset"
      severity="warning"
      icon="cloud-offline-outline"
      title="Offline"
      detail={
        lastSyncedLabel
          ? `Showing cached data · last synced ${lastSyncedLabel}`
          : 'Showing cached data'
      }
    />
  );
}

export default CoOwnOfflineBanner;
