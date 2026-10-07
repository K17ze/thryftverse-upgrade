'use client';

/**
 * GalleriaCollectionRail — the featured-collections band. Horizontally
 * snapping editorial cards: art-directed bare cover, then a canvas
 * caption (theme kicker + serif title + curator/piece-count meta) —
 * the same bare-media grammar as CuratedCollectionsRail and the
 * EditorialList TOC rows. Same snap-x / no-scrollbar rail grammar as
 * ListingRail elsewhere in the app.
 */

import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Rail } from '@/components/ui/Rail';
import type { GalleriaFeaturedCollection } from '@/lib/data/fixtures-media';

interface GalleriaCollectionRailProps {
  collections: GalleriaFeaturedCollection[];
  onOpen: (collection: GalleriaFeaturedCollection) => void;
}

function CollectionCard({
  collection,
  onOpen,
}: {
  collection: GalleriaFeaturedCollection;
  onOpen: () => void;
}) {
  return (
    <article
      role="listitem"
      aria-roledescription="slide"
      className="w-[72vw] min-w-60 max-w-80 shrink-0 snap-start sm:w-80 lg:w-95 lg:max-w-95"
    >
      <button
        type="button"
        onClick={onOpen}
        className="pressable group block w-full text-left"
        aria-label={`Open ${collection.title} — ${collection.listingIds.length} pieces`}
      >
        <div className="relative w-full overflow-hidden rounded-xl">
          <AppImage
            src={collection.coverUri}
            alt={collection.title}
            fill
            aspectRatio={collection.aspectRatio}
            focalPoint={collection.focalPoint}
            className="h-full w-full media-zoom"
            sizes="(max-width: 640px) 72vw, (max-width: 1024px) 320px, 380px"
          />
        </div>

        {/* Caption on canvas — kicker + serif title is the editorial TOC
            grammar (GalleriaEditorialList rows read the same way); the
            curator row stays hairline-quiet. */}
        <div className="mt-3 px-0.5">
          <p className="text-label text-text-muted">
            {collection.theme}
          </p>
          <h3 className="clamp-2 mt-1 text-editorial-title text-text-primary">
            {collection.title}
          </h3>
        </div>
        <div className="mt-2 flex items-center justify-between gap-3 px-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <Avatar
              src={collection.curator.avatarUri}
              name={collection.curator.name}
              size={20}
            />
            <span className="clamp-1 text-meta text-text-secondary">
              Curated by {collection.curator.name}
            </span>
          </span>
          <span className="tnum shrink-0 text-meta text-text-muted">
            {collection.listingIds.length} pieces
          </span>
        </div>
      </button>
    </article>
  );
}

export function GalleriaCollectionRail({ collections, onOpen }: GalleriaCollectionRailProps) {
  if (collections.length === 0) return null;
  return (
    /* The Rail owns the carousel region (count included); this rail
       carries no page gutter — the parent column already pads. */
    <Rail
      label="Featured collections"
      count={collections.length}
      scrollerClassName="mt-8 snap-x snap-mandatory gap-4"
    >
      {collections.map((collection) => (
        <CollectionCard
          key={collection.id}
          collection={collection}
          onOpen={() => onOpen(collection)}
        />
      ))}
    </Rail>
  );
}
