'use client';

/**
 * RelatedCollections — the continuation rail at the foot of a curated
 * edit (/explore/collection/[id]). The module continues the CuratedEdits
 * browse session on the detail surface: same card grammar, same data
 * pools — fixture CURATED_COLLECTIONS, live GET /galleria/collections
 * (the authored source the Explore band and collections hub read).
 *
 * Ranking uses real signals only: same curator, shared theme kicker,
 * then subcategory overlap across the catalogue (fixture mode — live
 * list rows carry item-row ids, not listing ids, so live ranking stops
 * at curator + theme rather than fabricating overlap). Recency breaks
 * ties. Self-omits when no other edits exist — never a header over an
 * empty rail.
 */

import { useQuery } from '@tanstack/react-query';
import {
  CuratedEditCard,
  fixtureCuratedEditCard,
  type CuratedEditCardData,
} from '@/components/discovery/CuratedEditsRail';
import { Rail } from '@/components/ui/Rail';
import { Skeleton } from '@/components/ui/Skeleton';
import { DATA_MODE } from '@/lib/api/client';
import { fetchGalleriaCollections } from '@/lib/api/services/galleria';
import { listingById } from '@/lib/data/fixtures';
import { curatedById, CURATED_COLLECTIONS } from '@/lib/data/fixtures-collections';
import type { GalleriaFeaturedCollection } from '@/lib/data/fixtures-media';
import { useSession } from '@/lib/session/SessionProvider';
import { useHydrated } from '@/lib/store/useStore';

const LIVE = DATA_MODE === 'live';
const RELATED_LIMIT = 12;

/** Simulated fixture latency — the query's AbortSignal drops the pending
 *  timer on cancel/unmount so a torn-down fetch holds no dangling handle. */
const tick = (signal?: AbortSignal, ms = 240) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const id = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(id);
        resolve();
      },
      { once: true },
    );
  });

/** Fixture ranking — same curator > theme kicker > real subcategory
 *  overlap between the edits' pieces, then recency. */
function rankFixtureRelated(currentId: string): CuratedEditCardData[] {
  const source = curatedById(currentId);
  const sourceSubs = new Set(
    (source?.itemIds ?? [])
      .map((id) => listingById(id)?.subcategory)
      .filter((s): s is string => Boolean(s)),
  );
  return CURATED_COLLECTIONS.filter((c) => c.id !== currentId)
    .map((c) => ({
      collection: c,
      score:
        (source && c.curatorId === source.curatorId ? 4 : 0) +
        (source && c.theme === source.theme ? 2 : 0) +
        c.itemIds.reduce(
          (n, id) => n + (sourceSubs.has(listingById(id)?.subcategory ?? '') ? 1 : 0),
          0,
        ),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.collection.publishedAt.localeCompare(a.collection.publishedAt),
    )
    .map((r) => fixtureCuratedEditCard(r.collection))
    .slice(0, RELATED_LIMIT);
}

/** Live ranking — the list contract carries no listing-level item ids,
 *  so affinity stops at the fields it does carry: curator + theme. */
function rankLiveRelated(
  collections: GalleriaFeaturedCollection[],
  currentId: string,
  theme: string | undefined,
  curatorName: string | null,
): CuratedEditCardData[] {
  return collections
    .filter((c) => c.id !== currentId)
    .map((c) => ({
      collection: c,
      score:
        (curatorName && c.curator.name === curatorName ? 4 : 0) +
        (theme && c.theme === theme ? 2 : 0),
    }))
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.collection.publishedAt ?? '').localeCompare(
          a.collection.publishedAt ?? '',
        ),
    )
    .map((r) => ({
      id: r.collection.id,
      title: r.collection.title,
      theme: r.collection.theme,
      coverUri: r.collection.coverUri,
      pieceCount: r.collection.listingIds.length,
      curatorName:
        r.collection.curator.name === 'Thryftverse'
          ? null
          : r.collection.curator.name,
      curatorAvatar: r.collection.curator.avatarUri || null,
      curatorVerified: false,
    }))
    .filter((c) => c.coverUri)
    .slice(0, RELATED_LIMIT);
}

interface RelatedCollectionsProps {
  /** The edit being viewed — excluded from its own rail. */
  id: string;
  /** Source edit's theme kicker + curator name — the live ranker's two
   *  signals (fixture mode re-derives them from the record itself). */
  theme?: string;
  curatorName?: string | null;
}

export function RelatedCollections({
  id,
  theme,
  curatorName,
}: RelatedCollectionsProps) {
  const { isGuest } = useSession();
  const hydrated = useHydrated();

  const query = useQuery<CuratedEditCardData[]>({
    queryKey: ['related-collections', id, DATA_MODE],
    enabled: Boolean(id) && (!LIVE || (hydrated && !isGuest)),
    staleTime: 10 * 60_000,
    queryFn: async ({ signal }) => {
      if (LIVE) {
        const collections = await fetchGalleriaCollections(signal);
        return rankLiveRelated(collections, id, theme, curatorName ?? null);
      }
      await tick(signal);
      return rankFixtureRelated(id);
    },
  });

  // Read in flight — quiet edit-shaped skeletons rather than a rail
  // popping in unannounced.
  if (query.isLoading) {
    return (
      <section
        role="status"
        aria-busy
        aria-label="Loading related collections"
        className="mt-10 border-t border-border-subtle py-6"
      >
        <div className="mb-4 px-4 sm:px-6">
          <Skeleton className="h-5 w-44" />
        </div>
        <div className="flex gap-3 overflow-hidden px-4 sm:px-6">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton
              key={i}
              className="aspect-portrait w-50 shrink-0 rounded-xl sm:w-57.5"
            />
          ))}
        </div>
      </section>
    );
  }

  // Honest self-omission — no other edits, a guest gated out of live
  // data, or the serve failed: the page simply ends at the grid.
  if (query.isError || !query.data || query.data.length === 0) return null;

  const cards = query.data;

  return (
    <section
      className="mt-4 border-t border-border-subtle py-6"
      aria-labelledby="related-collections-heading"
    >
      <div className="mb-4 flex items-baseline justify-between gap-3 px-4 sm:px-6">
        <h2
          id="related-collections-heading"
          className="text-section-title font-semibold text-text-primary"
        >
          More curated edits
        </h2>
        <span className="tnum shrink-0 text-meta text-text-muted">
          {cards.length} {cards.length === 1 ? 'edit' : 'edits'}
        </span>
      </div>
      <Rail label="More curated edits" count={cards.length}>
        {cards.map((c) => (
          /* listitem wraps the card's link — the role on the anchor
             itself would strip its implicit link role (CuratedEditsRail). */
          <div
            key={c.id}
            role="listitem"
            aria-roledescription="slide"
            className="shrink-0 snap-start"
          >
            <CuratedEditCard collection={c} />
          </div>
        ))}
      </Rail>
    </section>
  );
}
