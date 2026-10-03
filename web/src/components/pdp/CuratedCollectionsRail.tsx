'use client';

/**
 * CuratedCollectionsRail — collections featuring this item.
 * Membership is derived from each collection's own itemIds; editorial
 * chrome (subtitle + cover) comes from CURATED_COLLECTION_META, joined by
 * collection id. Cards route to /collection/[id]. Nothing renders when the
 * item sits in no collection.
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import type { Listing } from '@/lib/contracts/domain';
import { CURATED_COLLECTION_META } from '@/lib/data/fixtures';
import { COLLECTIONS } from '@/components/profile/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { fetchGalleriaCollection, fetchGalleriaCollections } from '@/lib/api/services/galleria';
import { useSession } from '@/lib/session/SessionProvider';
import { PdpSectionTitle } from './PdpSectionTitle';
import { AppImage } from '@/components/ui/AppImage';
import { Icon } from '@/components/ui/Icon';
import { MediaBadge } from '@/components/ui/MediaBadge';

const LIVE = DATA_MODE === 'live';

interface CuratedCollectionsRailProps {
  listing: Listing;
}

interface FeaturedCollectionCard {
  id: string;
  title: string;
  itemCount: number;
  coverImageUri?: string;
  subtitle?: string;
}

export function CuratedCollectionsRail({ listing }: CuratedCollectionsRailProps) {
  const { isGuest } = useSession();

  // Live: galleria collection itemIds are collection-item row ids — the
  // detail's items carry the real listingId, so membership is resolved
  // by fanning out over the newest published collections.
  const liveQuery = useQuery({
    queryKey: ['pdp', 'featured-collections', listing.id],
    queryFn: async ({ signal }) => {
      const collections = await fetchGalleriaCollections(signal);
      const details = await Promise.all(
        collections.slice(0, 8).map((c) =>
          fetchGalleriaCollection(c.id, signal).catch(() => null),
        ),
      );
      return details
        .filter((d): d is NonNullable<typeof d> => d !== null)
        .filter((d) => d.items.some((i) => i.listingId === listing.id))
        .map((d) => ({
          id: d.collection.id,
          title: d.collection.title,
          itemCount: d.collection.listingIds.length,
          coverImageUri: d.collection.coverUri,
          subtitle: d.collection.dek,
        }));
    },
    enabled: LIVE && !isGuest,
    staleTime: 10 * 60_000,
  });

  const featured: FeaturedCollectionCard[] = LIVE
    ? (liveQuery.data ?? [])
    : COLLECTIONS.filter((c) => c.itemIds.includes(listing.id)).map((c) => ({
        id: c.id,
        title: c.title,
        itemCount: c.itemIds.length,
        coverImageUri: CURATED_COLLECTION_META.find((m) => m.id === c.id)?.coverImageUri,
        subtitle: CURATED_COLLECTION_META.find((m) => m.id === c.id)?.subtitle,
      }));
  if (featured.length === 0) return null;

  return (
    <section
      className="border-t border-border-subtle py-6"
      aria-labelledby="pdp-collections"
    >
      <div className="px-4 sm:px-6">
        <p className="text-meta uppercase tracking-wide text-text-muted">
          Curated by ThryftVerse
        </p>
        <PdpSectionTitle id="pdp-collections" className="mt-1">
          Featured in collections
        </PdpSectionTitle>
      </div>
      <div
        className="no-scrollbar mt-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 sm:scroll-px-6 sm:px-6"
        role="list"
        aria-label="Collections featuring this item"
      >
        {featured.map((c) => (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see EntryBand). */
          <div key={c.id} role="listitem" className="w-[300px] shrink-0 snap-start sm:w-[320px]">
          <Link
            href={LIVE ? `/galleria/collection/${c.id}` : `/collection/${c.id}`}
            aria-label={`${c.title}. ${c.itemCount} pieces`}
            className="pressable flex min-h-[118px] w-full overflow-hidden rounded-lg border border-border-subtle bg-surface-alt"
          >
            {/* Media — cover with a quiet pieces-count badge */}
            <div className="relative w-[104px] shrink-0">
              <AppImage
                src={c.coverImageUri}
                alt={c.title}
                fill
                className="h-full w-full"
                sizes="104px"
                fallbackIcon="layers"
              />
              <MediaBadge className="tnum absolute bottom-2 left-2">
                {c.itemCount} {c.itemCount === 1 ? 'piece' : 'pieces'}
              </MediaBadge>
            </div>
            {/* Copy — kicker, title, subtitle, open affordance */}
            <div className="flex min-w-0 flex-1 items-center gap-3 p-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-meta uppercase tracking-wide text-text-muted">
                  Collection
                </p>
                <p className="clamp-1 mt-0.5 text-body-emphasis font-semibold text-text-primary">
                  {c.title}
                </p>
                {c.subtitle ? (
                  <p className="clamp-2 mt-0.5 text-meta text-text-muted">
                    {c.subtitle}
                  </p>
                ) : null}
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-border-subtle bg-surface text-text-primary">
                <Icon name="forward" size={15} />
              </span>
            </div>
          </Link>
          </div>
        ))}
      </div>
    </section>
  );
}
