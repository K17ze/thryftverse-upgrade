'use client';

/**
 * CuratedEditsRail — the "Curated edits" band on Explore. Member-authored
 * collections rendered as bare cover media with the caption below —
 * title plus curator (or theme · piece count) on the canvas, no scrim —
 * that deep-link to the shareable landing at /explore/collection/[id]
 * (the same mobile mechanic: a real destination, not a sheet).
 *
 * Live mode reads the real curated content — GET /galleria/collections,
 * the same server-authored source the collections hub's CuratedRail uses
 * (auth-gated, so guests get no rail rather than a fabricated edit). An
 * empty or failed serve hides the rail entirely — fixture collections
 * never stand in for live content. Fixture mode keeps the bundled
 * CURATED_COLLECTIONS, whose ids the landing resolves locally.
 */

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';
import { ModuleSection, type ModuleCompositionProps } from '@/components/home/modules/ModuleSection';
import { Rail } from '@/components/ui/Rail';
import {
  CURATED_COLLECTIONS,
  curatorFor,
  type CuratedCollection,
} from '@/lib/data/fixtures-collections';
import { DATA_MODE } from '@/lib/api/client';
import { fetchGalleriaCollections } from '@/lib/api/services/galleria';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';

const LIVE = DATA_MODE === 'live';

/** Normalized card — fixture curated edits and live Galleria collections
 *  resolve to the same shape so the rail never branches mid-render.
 *  Exported for the collection detail's related rail — one card grammar
 *  for curated edits wherever they continue a browse session. */
export interface CuratedEditCardData {
  id: string;
  title: string;
  theme: string;
  coverUri: string;
  pieceCount: number;
  curatorName: string | null;
  curatorAvatar: string | null;
  curatorVerified: boolean;
}

export const fixtureCuratedEditCard = (c: CuratedCollection): CuratedEditCardData => {
  const curator = curatorFor(c);
  return {
    id: c.id,
    title: c.title,
    theme: c.theme,
    coverUri: c.coverUri,
    pieceCount: c.itemIds.length,
    curatorName: curator ? `@${curator.username}` : null,
    curatorAvatar: curator?.avatar ?? null,
    curatorVerified: curator?.isVerified === true,
  };
};

export function CuratedEditCard({ collection }: { collection: CuratedEditCardData }) {
  return (
    /* No aria-label: the caption carries the title and curator/theme
        meta, so the link names itself from its content — an overriding
        label that adds "curated by …" trips label-content-name-mismatch
        when the curator line is absent (EntryBand's lesson). */
    <Link
      href={`/explore/collection/${collection.id}`}
      className="pressable group block w-50 shrink-0 snap-start sm:w-57.5"
    >
      {/* Bare media + label below — the rail's cards are catalogue
          covers with captions, not scrim-label tiles. */}
      <div className="relative aspect-portrait overflow-hidden rounded-xl bg-surface-alt">
        <AppImage
          src={collection.coverUri}
          alt=""
          fill
          sizes="(max-width: 640px) 200px, 230px"
          className="h-full w-full media-zoom"
          fallbackIcon="layers"
        />
      </div>
      <div className="mt-2 px-0.5">
        <h3 className="clamp-1 text-body font-medium text-text-primary">
          {collection.title}
        </h3>
        <div className="mt-1 flex items-center gap-1.5 text-meta text-text-muted">
          {collection.curatorName ? (
            <>
              <Avatar src={collection.curatorAvatar} name={collection.curatorName} size={16} />
              <span className="clamp-1">{collection.curatorName}</span>
              {collection.curatorVerified ? (
                <Icon name="verified" filled size={12} className="text-commerce-trust" />
              ) : null}
            </>
          ) : (
            <span className="clamp-1">
              {collection.theme}
              {collection.pieceCount > 0
                ? ` · ${collection.pieceCount} piece${collection.pieceCount === 1 ? '' : 's'}`
                : ''}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export function CuratedEditsRail({ enabled = true, renderSection }: ModuleCompositionProps = {}) {
  const { isGuest } = useSession();
  const hydrated = useHydrated();

  // Live: the rail is the same server-authored content as
  // /galleria/collections (auth-gated — guests get no fabricated edit).
  const liveQuery = useQuery({
    queryKey: ['explore', 'curated-live'],
    queryFn: ({ signal }) => fetchGalleriaCollections(signal),
    enabled: enabled && LIVE && hydrated && !isGuest,
    staleTime: 10 * 60_000,
  });

  const cards: CuratedEditCardData[] = LIVE
    ? (liveQuery.data ?? [])
        .filter((c) => c.coverUri)
        .map((c) => ({
          id: c.id,
          title: c.title,
          theme: c.theme,
          coverUri: c.coverUri,
          pieceCount: c.listingIds.length,
          curatorName: c.curator.name === 'Thryftverse' ? null : c.curator.name,
          curatorAvatar: c.curator.avatarUri || null,
          curatorVerified: false,
        }))
    : CURATED_COLLECTIONS.map(fixtureCuratedEditCard);

  // Live empty or failed serve — hide the rail rather than render
  // fixture stand-ins that would link to unresolvable ids.
  const available = enabled && (LIVE
    ? hydrated && !isGuest && !liveQuery.isError && (liveQuery.isLoading || cards.length > 0)
    : cards.length > 0);

  return (
    <ModuleSection available={available} renderSection={renderSection} title="Curated edits" href="/collections">
      <Rail
        label="Curated collections by members"
        /* Hidden skeletons must not mint a fake item count — while the
           serve is in flight the honest count is "unknown", so the
           region announces the rail name alone. */
        count={LIVE && liveQuery.isLoading ? 0 : undefined}
      >
        {LIVE && liveQuery.isLoading
          ? [0, 1, 2, 3].map((i) => (
              <div key={i} className="w-50 shrink-0 sm:w-57.5" aria-hidden>
                <div className="skeleton aspect-portrait rounded-xl" />
                <div className="skeleton mt-2 h-3.5 w-3/4" />
              </div>
            ))
          : cards.map((c) => (
              /* listitem wraps the card's link — the role on the anchor
                 itself would strip its implicit link role (see EntryBand). */
              <div key={c.id} role="listitem" aria-roledescription="slide" className="shrink-0 snap-start">
                <CuratedEditCard collection={c} />
              </div>
            ))}
      </Rail>
    </ModuleSection>
  );
}
