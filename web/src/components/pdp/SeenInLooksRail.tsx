'use client';

/**
 * SeenInLooksRail — community-styled looks featuring this item.
 * Membership is derived from each look's own itemIds (single source of
 * truth) — the rail renders nothing when no look references the listing.
 * Cards route to /look/[id]. Same no-scrollbar snap grammar as ListingRail.
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { Listing, Look } from '@/lib/contracts/domain';
import { LOOKS, userById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { fetchLooks, type LookWithCounts } from '@/lib/api/services/social';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { PdpSectionTitle } from './PdpSectionTitle';

const LIVE = DATA_MODE === 'live';

interface SeenInLooksRailProps {
  listing: Listing;
}

function LookCard({ look }: { look: Look | LookWithCounts }) {
  // Live rows carry the backend's creator summary; fixtures resolve
  // through USERS.
  const creatorName = LIVE
    ? ((look as LookWithCounts).creator?.username ?? null)
    : (userById(look.creatorId)?.username ?? null);
  /* listitem wraps the link — the role on the anchor itself would
     strip its implicit link role (see EntryBand). */
  return (
    <div role="listitem" aria-roledescription="slide" className="w-37.5 shrink-0 snap-start sm:w-42.5">
    <Link
      href={`/look/${look.id}`}
      aria-label={look.title ? `Look: ${look.title}` : 'Look'}
      className="pressable group block"
      {...{ 'data-module-origin': 'pdp-seen-in-looks' }}
    >
      {/* The frame clips the media-zoom edge — same grammar as the other
          look tiles. */}
      <div className="overflow-hidden rounded-lg">
        <AppImage
          src={look.coverImageUri}
          alt={look.title ?? `Look by @${creatorName ?? 'creator'}`}
          focalPoint={{ x: 0.5, y: 0.35 }}
          className="aspect-product w-full rounded-lg media-zoom"
          sizes="170px"
        />
      </div>
      {look.title ? (
        <p className="clamp-1 mt-1.5 text-caption font-medium text-text-primary">
          {look.title}
        </p>
      ) : null}
      {creatorName ? (
        <p className="clamp-1 mt-0.5 text-meta text-text-muted">@{creatorName}</p>
      ) : null}
    </Link>
    </div>
  );
}

export function SeenInLooksRail({ listing }: SeenInLooksRailProps) {
  // Live: fetch recent looks and keep only those whose tags include this
  // listing — the backend tags carry listingId, so membership stays
  // server-derived. An empty result hides the rail honestly.
  const looksQuery = useQuery({
    queryKey: ['pdp', 'seen-in-looks', listing.id],
    queryFn: async ({ signal }) => {
      const rows = await fetchLooks({ sort: 'foryou', limit: 50 }, signal);
      return rows.filter((l) => l.itemIds.includes(listing.id));
    },
    enabled: LIVE,
    staleTime: 5 * 60_000,
  });

  const looks = LIVE
    ? (looksQuery.data ?? [])
    : LOOKS.filter((l) => l.itemIds.includes(listing.id));
  if (looks.length === 0) return null;

  return (
    <section className="border-t border-border-subtle py-6" aria-labelledby="pdp-seen-in-looks">
      <div className="flex items-center gap-1.5 px-4 sm:px-6">
        <Icon name="eye" size={16} className="text-text-muted" />
        <PdpSectionTitle id="pdp-seen-in-looks">Seen in Looks</PdpSectionTitle>
      </div>
      <p className="mb-3 mt-0.5 px-4 text-meta text-text-muted sm:px-6">
        Styled by the community
      </p>
      <Rail label="Looks featuring this item" count={looks.length}>
        {looks.map((look) => (
          <LookCard key={look.id} look={look} />
        ))}
      </Rail>
    </section>
  );
}
