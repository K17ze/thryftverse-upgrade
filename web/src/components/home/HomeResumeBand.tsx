'use client';

/**
 * HomeResumeBand — the web counterpart of the mobile pick-up-where-you-
 * left-off banner (Pinterest `home_feed_pick_up_where_you_left_off_banner_
 * view`, REA evidence: Pinterest_14.43.0.apk). One quiet row above the
 * feed offering the most recent listing this browser opened, so a
 * returning visitor resumes instead of re-scanning from the top.
 *
 * Self-gating: renders nothing until the persisted history hydrates and
 * actually holds a listing — the band is only ever as true as the most
 * recent recorded PDP view, never a fabricated prompt. The row is the
 * store's own promised "Recently viewed" home module made concrete.
 */

import Link from 'next/link';
import { useHydrated } from '@/lib/store/useStore';
import { useRecentlyViewedListings } from '@/lib/hooks/home-modules';
import { getListingCoverUri } from '@/lib/utils/media';
import { formatPrice } from '@/lib/utils/format';
import { AppImage } from '@/components/ui/AppImage';

export function HomeResumeBand() {
  const hydrated = useHydrated();
  const { items, isLoading } = useRecentlyViewedListings();
  if (!hydrated || isLoading) return null;
  const last = items[0];
  if (!last) return null;

  return (
    <Link
      href={`/item/${last.id}`}
      className="pressable mb-4 flex items-center gap-3 rounded-xl border border-border-subtle bg-surface-alt px-3 py-2"
      aria-label={`Pick up where you left off: ${last.title}`}
    >
      <AppImage
        src={getListingCoverUri(last.images)}
        alt=""
        width={40}
        height={40}
        className="h-10 w-10 shrink-0 rounded-lg object-cover"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-label text-text-muted">Pick up where you left off</span>
        <span className="block truncate text-body text-text-primary">{last.title}</span>
      </span>
      <span className="shrink-0 text-body font-semibold text-text-primary">
        {formatPrice(last.price)}
      </span>
      <span className="shrink-0 text-label font-semibold text-brand">Resume</span>
    </Link>
  );
}

