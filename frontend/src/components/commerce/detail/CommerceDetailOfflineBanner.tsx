/**
 * CommerceDetailOfflineBanner — shared offline indicator for
 * product-detail surfaces (direct, auction, Co-Own).
 *
 * Shows a quiet banner when the device is offline. Does not block
 * interaction — cached data may still be visible. Follows spec 05
 * §14: "offline" state must be designed, not just a blank screen.
 *
 * GAP-CMP-04: thin consumer of the shared AppInlineBanner ('inset' placement,
 * warning severity). The container this file drew by hand — subtle fill,
 * hairline severity outline, meta-role title/detail — is now the primitive's
 * 'inset' grammar, which `CoOwnOfflineBanner` consumes identically. The
 * rendered surface is unchanged; the cloud-offline glyph remains this
 * surface's subject glyph override.
 */
import React from 'react';
import { AppInlineBanner } from '../../ui/AppInlineBanner';

export interface CommerceDetailOfflineBannerProps {
  /** Whether the device is currently offline. */
  isOffline: boolean;
  /** Optional last-synced timestamp label. */
  lastSyncedLabel?: string;
}

export function CommerceDetailOfflineBanner({
  isOffline,
  lastSyncedLabel,
}: CommerceDetailOfflineBannerProps) {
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
