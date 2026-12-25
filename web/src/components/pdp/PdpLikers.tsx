'use client';

/**
 * PdpLikers — the like-count metric with the Depop identity layer
 * (ProductLikersActivity, OBSERVED via REA on Depop Android 2.415): when
 * real buyers have hearted the listing, the count becomes a window into WHO
 * liked it — avatars and usernames, the social proof that closes a resale
 * purchase.
 *
 * Fail-closed throughout: fixture mode, a failed/absent read, or zero likers
 * all fall back to the plain count the PDP already showed. Owners never see
 * the interactive version (social proof reflects buyers). The sheet states
 * its own boundedness — "most recent N of M" — never implying it listed
 * everyone.
 */

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { Sheet } from '@/components/ui/Sheet';
import { formatCount, timeAgo } from '@/lib/utils/format';
import { DATA_MODE } from '@/lib/api/client';
import * as listingsService from '@/lib/api/services/listings';

interface PdpLikersProps {
  listingId: string;
  /** The PDP's own like count — the fallback face of this metric. */
  likes: number | null | undefined;
}

export function PdpLikers({ listingId, likes }: PdpLikersProps) {
  const [open, setOpen] = useState(false);

  const likersQuery = useQuery({
    queryKey: ['listing-likers', listingId],
    queryFn: ({ signal }) => listingsService.fetchListingLikers(listingId, signal),
    enabled: DATA_MODE === 'live',
    staleTime: 120_000,
    retry: false,
  });

  const data = likersQuery.data;
  const interactive = DATA_MODE === 'live' && Boolean(data && data.total > 0);
  const shown = interactive && data ? data.total : typeof likes === 'number' ? likes : null;

  if (shown === null) return null;

  const countFace = (
    <span className="flex items-center gap-1">
      <Icon name="heart" size={14} />
      <span className="tnum">{formatCount(shown)}</span>
    </span>
  );

  if (!interactive || !data) {
    // Fallback: the plain, non-interactive metric the PDP always had.
    return <span className="flex items-center gap-1">{countFace}</span>;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Liked by ${data.total} ${data.total === 1 ? 'person' : 'people'} — see who`}
        className="pressable flex items-center gap-1 text-meta text-text-muted hover:text-text-primary"
      >
        {countFace}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Liked by" maxWidth={420}>
        <div className="flex flex-col">
          {data.likers.map((liker) => (
            <Link
              key={liker.id}
              href={`/u/${encodeURIComponent(liker.username)}`}
              onClick={() => setOpen(false)}
              className="pressable flex items-center gap-3 rounded-md px-1 py-2.5 hover:bg-surface-alt"
            >
              <Avatar src={liker.avatarUrl} name={liker.username} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body font-medium text-text-primary">
                  {liker.displayName || liker.username}
                </span>
                <span className="block truncate text-caption text-text-muted">
                  @{liker.username}
                  {liker.likedAt ? ` · liked ${timeAgo(liker.likedAt)}` : ''}
                </span>
              </span>
            </Link>
          ))}
          {data.likers.length < data.total ? (
            <p className="mt-2 text-caption text-text-muted">
              Showing the most recent {data.likers.length} of {data.total}{' '}
              {data.total === 1 ? 'liker' : 'likers'}.
            </p>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}