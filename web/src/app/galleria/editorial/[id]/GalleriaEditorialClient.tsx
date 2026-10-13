'use client';

/**
 * Galleria editorial — the full article route promoted from the reader
 * sheet, mirroring the mobile GalleriaEditorialScreen: kicker + issue
 * eyebrow, serif headline, standfirst dek, hero media, byline block,
 * authored body, and a shoppable "Shop the story" embed — closing with
 * more stories from the issue.
 *
 * Existence is decided upstream by the server shell (galleria editorial
 * resolver in lib/api/server.ts → notFound()); the empty state below is
 * the client-side net for paths the server deferred.
 */

import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { AppImage } from '@/components/ui/AppImage';
import { Avatar } from '@/components/ui/Avatar';
import { EmptyState } from '@/components/ui/EmptyState';
import { Icon } from '@/components/ui/Icon';
import { ProductTile } from '@/components/cards/ProductTile';
import { BackBar } from '@/components/profile/BackBar';
import { useShare } from '@/components/profile/useShare';
import { IconButton } from '@/components/ui/IconButton';
import { Skeleton } from '@/components/ui/Skeleton';
import { EditorialBody } from '@/components/galleria/EditorialBody';
import { StateGate } from '@/components/flagship/StateGate';
import { mapListingToDiscoverySummary, type Listing } from '@/lib/contracts/domain';
import { listingById } from '@/lib/data/fixtures';
import {
  GALLERIA_EDITORIALS,
  type GalleriaEditorial,
} from '@/lib/data/fixtures-media';
import { DATA_MODE } from '@/lib/api/client';
import * as galleriaService from '@/lib/api/services/galleria';
import { deskPostAsEditorial, useGalleriaDesk } from '@/lib/store/galleriaDesk';
import { formatDate } from '@/lib/utils/format';

const isLive = DATA_MODE === 'live';

export function GalleriaEditorialClient({
  initialEditorial,
}: {
  /** Server-resolved story — paints the article immediately while the
   *  detail query (story + same-issue siblings) is in flight. Never
   *  written into the query cache: its {editorial, siblings} composite
   *  is a different shape than the server's payload. */
  initialEditorial?: GalleriaEditorial;
}) {
  const params = useParams();
  const share = useShare();
  const id = String(params.id ?? '');

  const live = useQuery({
    queryKey: ['galleria', 'editorial', id],
    enabled: isLive && !!id,
    queryFn: async ({ signal }) => {
      const editorial = await galleriaService.fetchGalleriaEditorial(id, signal);
      if (!editorial) return { editorial: null, siblings: [] };
      // Siblings share the issue label — the mapper derives it from the
      // piece's own publish month, so this groups real contemporaries.
      const all = await galleriaService.fetchGalleriaEditorials(signal).catch(() => []);
      return {
        editorial,
        siblings: all
          .filter((e) => e.id !== id && e.issueLabel === editorial.issueLabel)
          .slice(0, 3),
      };
    },
    retry: false,
  });

  // A member's own story was written into this browser's desk store, which the
  // server has no copy of — the route resolver deliberately defers that verdict
  // (see resolveGalleriaEditorialForRoute). The store rehydrates after mount,
  // so until it has been read the article shows its skeleton rather than
  // declaring a story missing before its own storage has been opened.
  const isDeskStory = !isLive && id.startsWith(galleriaService.DESK_POST_ID_PREFIX);
  const [deskStoreReady, setDeskStoreReady] = useState(false);
  useEffect(() => setDeskStoreReady(true), []);
  const deskStorePosts = useGalleriaDesk((state) => state.posts);

  // The seed only stands in while the query is in flight — a resolved
  // null (unpublished/moved piece) must win over it, so the fallback
  // applies solely until data exists.
  const editorial = useMemo<GalleriaEditorial | undefined>(() => {
    if (isLive) return live.data === undefined ? initialEditorial : live.data.editorial ?? undefined;
    const own =
      isDeskStory && deskStoreReady
        ? deskStorePosts.find((post) => post.id === id)
        : undefined;
    // One article model, one renderer: a member's post is expressed in the
    // same shape the desk's stories use, so it reads identically.
    if (own) return deskPostAsEditorial(own);
    return GALLERIA_EDITORIALS.find((e) => e.id === id);
  }, [isDeskStory, deskStoreReady, deskStorePosts, id, live.data, initialEditorial]);

  const items = useMemo(
    () =>
      (editorial?.listingIds ?? [])
        .map(listingById)
        .filter((l): l is Listing => l != null)
        .map(mapListingToDiscoverySummary),
    [editorial],
  );
  const siblings = useMemo(
    () =>
      isLive
        ? (live.data?.siblings ?? [])
        : GALLERIA_EDITORIALS.filter(
            (e) => e.id !== id && e.issueLabel === editorial?.issueLabel,
          ).slice(0, 3),
    [id, editorial, live.data],
  );

  // A seeded story skips the skeleton — the server already resolved it;
  // only the sibling rail is still in flight. A desk story waits for its own
  // store instead, which is the same shape of wait seen from the reader's side.
  if ((isLive && live.isLoading && !editorial) || (isDeskStory && !deskStoreReady && !editorial)) {
    return (
      <div role="status" className="mx-auto w-full max-w-215 px-4 sm:px-6" aria-busy aria-label="Loading story">
        <Skeleton className="mt-4 h-4 w-40" />
        <Skeleton className="mt-4 h-10 w-3/4" />
        <Skeleton className="mt-3 h-5 w-1/2" />
        <Skeleton className="mt-8 aspect-hero w-full rounded-xl" />
      </div>
    );
  }

  if (isLive && live.isError && !editorial) {
    return (
      <div className="mx-auto max-w-shell">
        <BackBar />
        <StateGate domain="listings" isLoading={false} isError retryPending={live.isFetching}
          onRetry={() => void live.refetch()}
          copy={{ error: "Couldn't load this story", errorRecovery: 'Try again when your connection is available.' }}
        >{null}</StateGate>
      </div>
    );
  }

  if (!editorial) {
    return (
      <div className="mx-auto max-w-shell">
        <BackBar />
        <EmptyState
          icon="document"
          title="Story not found"
          subtitle="This piece may be unpublished or moved to the archive."
          actionLabel="Back to the Galleria"
          onAction={() => window.history.back()}
        />
      </div>
    );
  }

  return (
    <div className="pb-20">
      <BackBar
        actions={
          <IconButton
            name="share"
            aria-label="Share story"
            onClick={() =>
              share({
                url: `${window.location.origin}/galleria/editorial/${editorial.id}`,
                title: editorial.title.replace('\n', ' '),
                copiedLabel: 'Story link copied',
              })
            }
          />
        }
      />

      <article className="mx-auto w-full max-w-215 px-4 sm:px-6">
        {/* Eyebrow — issue + kicker, one quiet line */}
        <p className="pt-2 text-caption text-text-muted">
          {editorial.issueLabel} · {editorial.kicker}
        </p>

        <h1 className="mt-3 max-w-column whitespace-pre-line text-editorial-display text-text-primary">
          {editorial.title}
        </h1>
        <p className="mt-4 max-w-compact text-prose text-text-secondary">
          {editorial.dek}
        </p>

        {/* Byline block — separated by space, not by a rule. A hairline under
            a byline is a table row; a masthead is a statement. */}
        <div className="mt-6 flex items-center gap-2.5">
          <Avatar src={editorial.author.avatarUri} name={editorial.author.name} size={30} />
          <div className="min-w-0">
            <p className="text-body font-medium text-text-primary">
              {editorial.author.name}
              <span className="text-text-muted"> · {editorial.author.role}</span>
            </p>
            <p className="tnum text-meta text-text-muted">
              {formatDate(editorial.publishedAt)} · {editorial.readMinutes} min read
            </p>
          </div>
        </div>
      </article>

      {/* Hero media — article opener, full-bleed inside the page well */}
      <div className="mx-auto mt-6 w-full max-w-shell px-4 sm:px-6">
        <div className="relative w-full overflow-hidden rounded-xl bg-surface-alt">
          <AppImage
            src={editorial.heroUri}
            alt={editorial.title.replace('\n', ' ')}
            focalPoint={editorial.focalPoint}
            className="aspect-hero w-full"
            sizes="(min-width: 1440px) 1392px, 100vw"
            priority
          />
        </div>
      </div>

      <article className="mx-auto w-full max-w-215 px-4 sm:px-6">
        {/* Body copy */}
        <EditorialBody blocks={editorial.body} />

        {/* Shop the story — shoppable embed. The change of register here is
            deliberate: the article ends in Playfair, the commerce block starts
            in the product's own sans, and the gap between them is what marks
            the boundary. No rule needed, and none used. */}
        <section aria-label="Shop the story" className="mt-14">
          <div className="flex items-baseline justify-between">
            <h2 className="text-section-title font-semibold text-text-primary">
              Shop the story
            </h2>
            {items.length > 0 ? (
              <span className="tnum text-meta text-text-muted">
                {items.length} {items.length === 1 ? 'piece' : 'pieces'} in this issue
              </span>
            ) : null}
          </div>
          {items.length > 0 ? (
            <div className="mt-5 grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3">
              {items.map((item) => (
                <ProductTile key={item.id} item={item} />
              ))}
            </div>
          ) : (
            <p className="py-8 text-center text-body text-text-secondary">
              No pieces are linked to this story.
            </p>
          )}
        </section>

        {/* More from the issue — a contents block, not a divided table. The
            rows are separated by the same rhythm the article body uses, and
            the thumbnail carries the row instead of a rule under it. */}
        {siblings.length > 0 ? (
          <nav aria-label={`More from ${editorial.issueLabel}`} className="mt-14">
            <h2 className="text-section-title font-semibold text-text-primary">
              More from {editorial.issueLabel}
            </h2>
            <ul className="mt-5">
              {siblings.map((e) => (
                <li key={e.id}>
                  <Link
                    href={`/galleria/editorial/${e.id}`}
                    className="pressable group flex items-center gap-4 py-3"
                  >
                    <span className="relative h-18 w-18 shrink-0 overflow-hidden rounded-md bg-surface-alt">
                      <AppImage
                        src={e.heroUri}
                        alt=""
                        fill
                        sizes="72px"
                        focalPoint={e.focalPoint}
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-meta text-text-muted">
                        {e.kicker} · {e.readMinutes} min
                      </span>
                      <span className="clamp-2 mt-0.5 block text-item-title text-text-primary group-hover:underline">
                        {e.title.replace('\n', ' ')}
                      </span>
                    </span>
                    <Icon name="forward" size={16} className="shrink-0 text-text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </article>
    </div>
  );
}
