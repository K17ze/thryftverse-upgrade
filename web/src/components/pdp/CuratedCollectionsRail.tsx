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
import { Rail } from '@/components/ui/Rail';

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
      <PdpSectionTitle id="pdp-collections" className="px-4 sm:px-6">
        Featured in collections
      </PdpSectionTitle>
      <Rail
        label="Collections featuring this item"
        count={featured.length}
        className="mt-4"
      >
        {featured.map((c) => (
          /* listitem wraps the link — the role on the anchor itself
             would strip its implicit link role (see EntryBand). */
          <div key={c.id} role="listitem" className="w-64 shrink-0 snap-start sm:w-72">
          <Link
            href={LIVE ? `/galleria/collection/${c.id}` : `/collection/${c.id}`}
            aria-label={`${c.title}. ${c.itemCount} pieces`}
            className="pressable group block w-full"
            {...{ 'data-module-origin': 'pdp-collections' }}
          >
            {/* Bare cover + canvas meta — the rail's tile grammar; no
                framed card, no badge over the cover. */}
            <div className="relative aspect-landscape w-full overflow-hidden rounded-lg bg-surface-alt">
              <AppImage
                src={c.coverImageUri}
                alt={c.title}
                fill
                className="h-full w-full media-zoom"
                sizes="(max-width: 640px) 256px, 288px"
                fallbackIcon="layers"
              />
            </div>
            <p className="clamp-1 mt-2 flex items-baseline justify-between gap-3 px-0.5 text-body-emphasis font-semibold text-text-primary">
              <span className="clamp-1 min-w-0">{c.title}</span>
              <span className="tnum shrink-0 text-meta font-normal text-text-muted">
                {c.itemCount} {c.itemCount === 1 ? 'piece' : 'pieces'}
              </span>
            </p>
            {c.subtitle ? (
              <p className="clamp-1 mt-0.5 px-0.5 text-meta text-text-muted">
                {c.subtitle}
              </p>
            ) : null}
          </Link>
          </div>
        ))}
      </Rail>
    </section>
  );
}
