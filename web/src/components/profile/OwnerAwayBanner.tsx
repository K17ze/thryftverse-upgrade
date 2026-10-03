'use client';

/**
 * OwnerAwayBanner — the owner's view of their own holiday mode (mobile
 * AwayModeBanner grammar on MyProfileScreen). Reads the same useShopAway
 * truth the seller-hub toggle writes (live: /users/me/preferences;
 * fixture: the persisted device state), so the banner only renders when
 * the account is honestly away. Tapping routes to shop settings, where
 * the toggle lives.
 */

import Link from 'next/link';
import { Icon } from '@/components/ui/Icon';
import { useShopAway } from '@/lib/hooks/seller-queries';
import { formatDate } from '@/lib/utils/format';

export function OwnerAwayBanner() {
  const away = useShopAway();
  const state = away.data;

  // Loading / error / not-away all render nothing — the banner is
  // informational, never a placeholder.
  if (state?.holidayMode !== true) return null;

  return (
    <Link
      href="/seller-hub/settings"
      className="pressable mx-4 mt-4 flex items-center gap-2.5 rounded-xl border border-border-subtle bg-surface-alt px-4 py-3 sm:mx-6"
    >
      <Icon name="pause" size={18} className="shrink-0 text-text-muted" />
      <span className="min-w-0 flex-1">
        <span className="block text-body-emphasis font-semibold text-text-primary">
          Holiday mode is on
        </span>
        <span className="mt-0.5 block text-meta text-text-muted">
          {state.holidayModeUntil ? `Back ${formatDate(state.holidayModeUntil)} · ` : ''}
          Your shop is paused for buyers.
        </span>
      </span>
      <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
    </Link>
  );
}
