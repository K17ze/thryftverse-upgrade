/**
 * CommerceDetailFreshnessBanner — shared data-freshness indicator for
 * product-detail surfaces (direct, auction, Co-Own).
 *
 * Surfaces stale, reconnecting, and refresh-failed states that the
 * offline banner does not cover. Follows the same quiet visual language
 * as `CommerceDetailOfflineBanner`. Does not block interaction — cached
 * data may still be visible.
 *
 * States (first match wins):
 *   - refreshing: "Updating…" (lifecycle transition or manual refresh)
 *   - stale:      "Reconnecting…" (app returned from background)
 *   - failed:     "Couldn't refresh · tap to retry" (last fetch failed)
 *
 * When all states are false, renders nothing.
 *
 * GAP-CMP-04: thin consumer of the shared AppInlineBanner ('inset'). The
 * three states map onto the primitive's severity table — refreshing → info
 * (surfaceAlt with the plain border, exactly as before), stale → warning,
 * failed → error with the whole banner as the tap target ('whole' action,
 * role="button" and the same composed label "Couldn't refresh. Tap to
 * retry."). Copy and state precedence are unchanged.
 */
import React from 'react';
import { AppInlineBanner } from '../../ui/AppInlineBanner';

export interface CommerceDetailFreshnessBannerProps {
  /** True when a lifecycle-transition refresh is in progress. */
  isRefreshing?: boolean;
  /** True when the server clock detected a background gap and needs resync. */
  isStale?: boolean;
  /** True when the last refresh attempt failed. */
  refreshFailed?: boolean;
  /** Tap handler when refreshFailed is true. */
  onRetry?: () => void;
}

export function CommerceDetailFreshnessBanner({
  isRefreshing = false,
  isStale = false,
  refreshFailed = false,
  onRetry,
}: CommerceDetailFreshnessBannerProps) {
  if (refreshFailed) {
    return (
      <AppInlineBanner
        placement="inset"
        severity="error"
        icon="refresh-circle-outline"
        title="Couldn't refresh"
        detail="Tap to retry · showing last known"
        action={{ label: 'Tap to retry', onPress: () => onRetry?.(), kind: 'whole' }}
      />
    );
  }

  if (isRefreshing) {
    return (
      <AppInlineBanner
        placement="inset"
        severity="info"
        icon="sync-outline"
        title="Updating"
        detail="Refreshing latest data"
      />
    );
  }

  if (isStale) {
    return (
      <AppInlineBanner
        placement="inset"
        severity="warning"
        icon="time-outline"
        title="Reconnecting"
        detail="Data may be outdated · refreshing"
      />
    );
  }

  return null;
}
