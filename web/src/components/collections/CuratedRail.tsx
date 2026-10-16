'use client';

/**
 * CuratedRail — the "Curated" section of the collections hub. Editorial
 * collections authored by members, rendered as large cover cards on a
 * snap rail (bare media with title + curator meta below — the same
 * label-below grammar as the product tile grid). Opening a card shows
 * the edit in a sheet — the same interaction the Galleria established
 * on web.
 */

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { Rail } from '@/components/ui/Rail';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { ProductTile } from '@/components/cards/ProductTile';
import {
  CURATED_COLLECTIONS,
  curatorFor,
  type CuratedCollection,
} from '@/lib/data/fixtures-collections';
import { listingById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { fetchGalleriaCollection, fetchGalleriaCollections } from '@/lib/api/services/galleria';
import { fetchListingById } from '@/lib/api/services/listings';
import { mapListingToDiscoverySummary } from '@/lib/contracts/domain';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';
import { timeAgo } from '@/lib/utils/format';

const LIVE = DATA_MODE === 'live';

/** Normalized card — fixture collections and live Galleria collections
 *  resolve to the same shape so the rail never branches mid-render. */
interface CuratedCardData {
  id: string;
  title: string;
  dek: string;
  theme: string;
  curatorName: string | null;
  curatorAvatar: string | null;
  curatorVerified: boolean;
  coverUri: string;
  pieceCount: number;
  publishedAt?: string;
}

const fixtureCard = (c: CuratedCollection): CuratedCardData => {
  const curator = curatorFor(c);
  return {
    id: c.id,
    title: c.title,
    dek: c.dek,
    theme: c.theme,
    curatorName: curator ? `@${curator.username}` : null,
    curatorAvatar: curator?.avatar ?? null,
    curatorVerified: curator?.isVerified === true,
    coverUri: c.coverUri,
    pieceCount: c.itemIds.length,
    publishedAt: c.publishedAt,
  };
};

function CuratedCard({
  collection,
  onOpen,
}: {
  collection: CuratedCardData;
  onOpen: (c: CuratedCardData) => void;
}) {
  // Accessible name comes from the visible content (title + meta) — an
  // aria-label that also named the curator would fail WCAG 2.4.4 for
  // the Thryftverse-authored edits that show no curator row.
  return (
    <button
      type="button"
      onClick={() => onOpen(collection)}
      className="pressable group block w-55 shrink-0 snap-start text-left sm:w-65 lg:w-75"
    >
      {/* Bare media — the card's text lives below the frame like every
          other collection/tile surface, not on a scrim. */}
      <div className="relative aspect-portrait w-full overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={collection.coverUri}
          alt={collection.title}
          fill
          sizes="(max-width: 640px) 220px, (max-width: 1024px) 260px, 300px"
          className="h-full w-full media-zoom"
          fallbackIcon="layers"
        />
      </div>
      <div className="px-0.5 pt-2">
        <h3 className="clamp-1 text-item-title font-semibold text-text-primary">
          {collection.title}
        </h3>
        <div className="mt-0.5 flex items-center gap-1.5 text-meta text-text-muted">
          {collection.curatorName ? (
            <>
              <Avatar src={collection.curatorAvatar} name={collection.curatorName} size={16} />
              <span className="clamp-1 font-medium text-text-secondary">{collection.curatorName}</span>
              {collection.curatorVerified ? (
                <Icon name="verified" filled size={12} className="text-text-secondary" />
              ) : null}
            </>
          ) : (
            <span className="clamp-1">{collection.theme}</span>
          )}
          <span aria-hidden>·</span>
          <span className="tnum shrink-0">
            {collection.pieceCount}{' '}
            {collection.pieceCount === 1 ? 'piece' : 'pieces'}
          </span>
        </div>
      </div>
    </button>
  );
}

function CuratedSheet({
  collection,
  onClose,
}: {
  collection: CuratedCardData | null;
  onClose: () => void;
}) {
  // Live: the card's count covers collection-item rows; the shoppable
  // sheet resolves the detail's real listingId values to real listings.
  const detailQuery = useQuery({
    queryKey: ['galleria', 'collection-sheet', collection?.id],
    queryFn: async ({ signal }) => {
      const detail = await fetchGalleriaCollection(collection!.id, signal);
      if (!detail) return [];
      const ids = detail.items
        .map((i) => i.listingId)
        .filter((v): v is string => Boolean(v));
      const resolved = await Promise.all(
        ids.map((id) => fetchListingById(id, signal).catch(() => null)),
      );
      return resolved.filter((l): l is NonNullable<typeof l> => l !== null);
    },
    enabled: LIVE && collection !== null,
    staleTime: 5 * 60_000,
  });

  const items = !collection
    ? []
    : LIVE
      ? (detailQuery.data ?? []).map(mapListingToDiscoverySummary)
      : (CURATED_COLLECTIONS.find((c) => c.id === collection.id)?.itemIds ?? [])
          .map(listingById)
          .filter((l): l is NonNullable<typeof l> => l != null)
          .map(mapListingToDiscoverySummary);

  return (
    <Sheet open={collection != null} onClose={onClose} title={collection?.title} ariaLabel="Collection" maxWidth={900}>
      {collection ? (
        <div className="px-5 py-5">
          {collection.curatorName ? (
            <div className="mb-3 flex items-center gap-2">
              <Avatar src={collection.curatorAvatar} name={collection.curatorName} size={24} />
              <span className="text-meta font-semibold text-text-secondary">
                {collection.curatorName}
              </span>
              {collection.curatorVerified ? (
                <Icon name="verified" filled size={12} className="text-commerce-trust" />
              ) : null}
              <span aria-hidden className="text-meta text-text-muted">
                ·
              </span>
              <span className="tnum text-meta text-text-muted">
                {collection.pieceCount}{' '}
                {collection.pieceCount === 1 ? 'piece' : 'pieces'}
              </span>
              {collection.publishedAt ? (
                <>
                  <span aria-hidden className="text-meta text-text-muted">
                    ·
                  </span>
                  <span className="text-meta text-text-muted">
                    {timeAgo(collection.publishedAt)}
                  </span>
                </>
              ) : null}
            </div>
          ) : null}
          <p className="mb-5 max-w-sheet text-body text-text-secondary">{collection.dek}</p>
          {items.length > 0 ? (
            <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
              {items.map((item) => (
                <ProductTile key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-body text-text-secondary">
              The pieces in this edit have sold or are no longer listed.
            </p>
          )}
        </div>
      ) : null}
    </Sheet>
  );
}

export function CuratedRail() {
  const [open, setOpen] = useState<CuratedCardData | null>(null);
  const { isGuest } = useSession();
  const hydrated = useHydrated();

  // Live: the Curated section is the same server-authored content as
  // /galleria/collections (auth-gated — guests get no fabricated edit).
  const liveQuery = useQuery({
    queryKey: ['collections', 'curated-live'],
    queryFn: ({ signal }) => fetchGalleriaCollections(signal),
    enabled: LIVE && hydrated && !isGuest,
    staleTime: 10 * 60_000,
  });

  if (!LIVE && CURATED_COLLECTIONS.length === 0) return null;
  if (LIVE && (!hydrated || isGuest)) return null;

  const cards: CuratedCardData[] = LIVE
    ? (liveQuery.data ?? [])
        .filter((c) => c.coverUri)
        .map((c) => ({
          id: c.id,
          title: c.title,
          dek: c.dek,
          theme: c.theme,
          curatorName: c.curator.name === 'Thryftverse' ? null : c.curator.name,
          curatorAvatar: c.curator.avatarUri || null,
          curatorVerified: false,
          coverUri: c.coverUri,
          pieceCount: c.listingIds.length,
        }))
    : CURATED_COLLECTIONS.map(fixtureCard);

  if (LIVE && !liveQuery.isLoading && cards.length === 0) return null;

  return (
    /* The Rail owns the carousel region (count included) — the section
       stays a plain landmark wrapping band header + rail + sheet. */
    <section aria-label="Curated collections" className="mt-10">
      <div className="flex items-baseline justify-between border-b border-border-subtle px-4 pb-3 sm:px-6">
        <h2 className="text-section-title font-semibold text-text-primary">Curated</h2>
        <span className="text-meta text-text-muted">Picked by members</span>
      </div>

      <Rail label="Curated collections" count={cards.length} className="mt-5 pb-2">
        {LIVE && liveQuery.isLoading
          ? [0, 1, 2, 3].map((i) => (
              <div
                key={i}
                role="listitem"
                aria-roledescription="slide"
                className="w-55 shrink-0 sm:w-65 lg:w-75"
              >
                <div className="skeleton aspect-portrait w-full rounded-xl" />
                <div className="skeleton mt-2 h-4 w-3/5 rounded-md" />
                <div className="skeleton mt-1.5 h-3 w-2/5 rounded-md" />
              </div>
            ))
          : cards.map((c) => (
              /* display:contents keeps the card's own snap/width classes as
                 the flex item — the button root can't take role="listitem"
                 without losing button semantics. */
              <div
                key={c.id}
                role="listitem"
                aria-roledescription="slide"
                className="contents"
              >
                <CuratedCard collection={c} onOpen={setOpen} />
              </div>
            ))}
      </Rail>

      <CuratedSheet collection={open} onClose={() => setOpen(null)} />
    </section>
  );
}

/** Rail skeleton — mirrors the card rhythm while curated data resolves. */
export function CuratedRailSkeleton() {
  return (
    <section role="status"
      aria-label="Curated collections"
      aria-roledescription="carousel"
      className="mt-10"
      aria-busy
    >
      <div className="px-4 sm:px-6">
        <div className="skeleton h-6 w-32 rounded-md" />
      </div>
      <div role="list" className="mt-5 flex gap-3 overflow-hidden px-4 sm:px-6">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            role="listitem"
            aria-roledescription="slide"
            className="w-55 shrink-0 sm:w-65 lg:w-75"
          >
            <Skeleton className="aspect-portrait w-full rounded-xl" />
            <Skeleton className="mt-2 h-4 w-3/5" />
            <Skeleton className="mt-1.5 h-3 w-2/5" />
          </div>
        ))}
      </div>
    </section>
  );
}
