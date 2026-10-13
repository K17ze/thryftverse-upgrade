'use client';

/**
 * Galleria — the editorial surface, orchestrator only.
 * Cover story hero → the edit (collections) → issue table of contents →
 * the member's own desk → featured pieces → back-issue archive → colophon.
 *
 * Structure is carried by space and by the type roles, not by rules drawn
 * between sections: a hairline under every heading is the tell of a layout that
 * was generated rather than set. What a section says about itself is derived
 * from the payload it is rendering, so no band can claim a cadence, a count or
 * a contributor the page does not actually hold. All surfaces live in
 * components/galleria.
 */

import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  GALLERIA_EDITORIALS,
  GALLERIA_FEATURED_COLLECTIONS,
  GALLERIA_FEATURED_ASSETS,
  GALLERIA_ARCHIVE,
  type GalleriaEditorial,
  type GalleriaFeaturedCollection,
} from '@/lib/data/fixtures-media';
import { listingById } from '@/lib/data/fixtures';
import { DATA_MODE } from '@/lib/api/client';
import { parseApiError } from '@/lib/api/http';
import * as galleriaService from '@/lib/api/services/galleria';
import * as listingsService from '@/lib/api/services/listings';
import { useSession } from '@/lib/session/SessionProvider';
import { EmptyState } from '@/components/ui/EmptyState';
import { StateGate } from '@/components/flagship/StateGate';
import { GalleriaHero } from '@/components/galleria/GalleriaHero';
import { GalleriaSectionHeader } from '@/components/galleria/GalleriaSectionHeader';
import { GalleriaCollectionRail } from '@/components/galleria/GalleriaCollectionRail';
import { GalleriaEditorialList } from '@/components/galleria/GalleriaEditorialList';
import {
  GalleriaFeaturedAssets,
  type ResolvedGalleriaAsset,
} from '@/components/galleria/GalleriaFeaturedAssets';
import { GalleriaArchive } from '@/components/galleria/GalleriaArchive';
import { GalleriaSkeleton } from '@/components/galleria/GalleriaSkeleton';
import { GalleriaDeskBand } from '@/components/galleria/desk/GalleriaDeskBand';

const tick = (ms = 320) => new Promise((r) => setTimeout(r, ms));

const isLive = DATA_MODE === 'live';

function useGalleria(enabled: boolean) {
  return useQuery({
    queryKey: ['galleria'],
    enabled,
    queryFn: async ({ signal }) => {
      if (isLive) {
        const [editorials, collections, assetPairs] = await Promise.all([
          galleriaService.fetchGalleriaEditorials(signal),
          galleriaService.fetchGalleriaCollections(signal),
          galleriaService.fetchGalleriaFeaturedAssets(signal),
        ]);
        // Real listing resolution — items only reach the rail when the
        // backend links them to a live listing.
        const resolved = await Promise.all(
          assetPairs.map(async ({ item, collectionTitle }) => {
            if (!item.listingId) return null;
            const listing = await listingsService
              .fetchListingById(item.listingId, signal)
              .catch(() => null);
            return listing
              ? ({
                  listingId: item.listingId,
                  fromCollection: collectionTitle,
                  note: item.story || item.title,
                  listing,
                } satisfies ResolvedGalleriaAsset)
              : null;
          }),
        );
        return {
          cover: editorials[0],
          editorials: editorials.slice(1),
          collections,
          assets: resolved.filter((a): a is ResolvedGalleriaAsset => a != null),
          // No back-issue archive endpoint exists — the archive section is
          // fixture-scope only, so live mode resolves to an empty list.
          archive: [],
        };
      }
      await tick();
      const assets: ResolvedGalleriaAsset[] = GALLERIA_FEATURED_ASSETS.flatMap((asset) => {
        const listing = listingById(asset.listingId);
        return listing ? [{ ...asset, listing }] : [];
      });
      return {
        cover: GALLERIA_EDITORIALS[0],
        editorials: GALLERIA_EDITORIALS.slice(1),
        collections: GALLERIA_FEATURED_COLLECTIONS,
        assets,
        archive: GALLERIA_ARCHIVE,
      };
    },
  });
}

export default function GalleriaPage() {
  const router = useRouter();
  const { sessionLoading } = useSession();
  // /galleria/* GETs are public server-side and native shows the hub to
  // guests — no member wall here.
  const { data, isLoading, isError, error, refetch } = useGalleria(true);

  if (isLoading || (isLive && sessionLoading)) return <GalleriaSkeleton />;

  if (isError && parseApiError(error).status === 401) {
    return (
      <EmptyState
        icon="lock"
        title="The Galleria is for members"
        subtitle="Sign in to read the current issue and browse the curated edits."
        actionLabel="Sign in"
        onAction={() => router.push('/auth/login')}
      />
    );
  }

  // The gate resolves error vs unresolved; children stay null because the
  // hub below dereferences the payload eagerly.
  if (isError || !data) {
    return (
      <StateGate
        domain="listings"
        isLoading={false}
        isError
        onRetry={() => void refetch()}
        copy={{
          error: 'Galleria unavailable',
          errorRecovery: "The editorial desk couldn't be reached. Try again in a moment.",
        }}
      >
        {null}
      </StateGate>
    );
  }

  // Stories and edits are full routes — the hub deep-links into them.
  const openEditorial = (editorial: GalleriaEditorial) =>
    router.push(`/galleria/editorial/${editorial.id}`);
  const openCollection = (collection: GalleriaFeaturedCollection) =>
    router.push(`/galleria/collection/${collection.id}`);

  // What the hub is allowed to say about itself, read back off the payload it
  // is actually holding. A count computed here cannot drift from the bands
  // beside it, and a contributor named here is a contributor whose work is on
  // the page — which is the only kind of masthead claim worth printing.
  const pieceCount = data.collections.reduce(
    (total, collection) => total + collection.listingIds.length,
    0,
  );
  const deskContributors = new Map<string, string>();
  for (const story of data.editorials) {
    const name = (story.author.name || '').trim();
    if (name && !deskContributors.has(name)) {
      deskContributors.set(name, (story.author.role || 'Editorial desk').trim());
    }
  }

  return (
    <div className="pb-20">
      {data.cover ? (
        <GalleriaHero editorial={data.cover} onOpen={openEditorial} />
      ) : null}

      <div className="mx-auto w-full max-w-shell px-4 sm:px-6">
        {/* Featured collections band — self-omits when the desk has no
            published edits (live), same grammar as the archive below. */}
        {data.collections.length > 0 ? (
          <section aria-label="Featured collections" className="mt-14 md:mt-20">
            <GalleriaSectionHeader
              eyebrow="The edit"
              title="Collections"
              aside={
                // A cadence claim ("Curated weekly") is a promise the app does
                // not keep in data, so it is not a fact this page may print.
                // What it can print is what it is holding: the count of edits,
                // and the count of pieces inside them.
                `${data.collections.length} ${data.collections.length === 1 ? 'edit' : 'edits'} · ${pieceCount} ${pieceCount === 1 ? 'piece' : 'pieces'}`
              }
            />
            <GalleriaCollectionRail collections={data.collections} onOpen={openCollection} />
          </section>
        ) : null}

        {/* Issue table of contents */}
        <section aria-label="In this issue" className="mt-14 md:mt-20">
          <GalleriaSectionHeader
            eyebrow={data.cover?.issueLabel ?? 'This issue'}
            title="In this issue"
            aside={`${data.editorials.length} ${data.editorials.length === 1 ? 'story' : 'stories'}`}
          />
          {data.editorials.length > 0 ? (
            <GalleriaEditorialList editorials={data.editorials} onOpen={openEditorial} />
          ) : (
            <EmptyState
              compact
              icon="document"
              title="No stories in this issue yet"
              subtitle="Stories land here as the desk publishes them."
            />
          )}
        </section>

        {/* The member's own desk, after the issue's contents — read the desk's
            stories first, then see what you have started. Self-omitting for
            guests, who get the entry point in the colophon instead. */}
        <GalleriaDeskBand />

        {/* Featured pieces — only listing-backed pieces resolve live;
            an empty rail drops the section rather than headlining nothing. */}
        {data.assets.length > 0 ? (
          <section aria-label="Featured pieces" className="mt-14 md:mt-20">
            <GalleriaSectionHeader
              eyebrow="The objects"
              title="Featured pieces"
              // Every asset here resolved to a real listing row in both modes,
              // so the count is a fact about the grid, not a marketing line.
              aside={`${data.assets.length} ${data.assets.length === 1 ? 'piece' : 'pieces'} you can buy`}
            />
            <GalleriaFeaturedAssets assets={data.assets} />
          </section>
        ) : null}

        {/* Back-issue archive — fixture-scope only; live mode has no
            back-issue endpoint, so the section drops rather than show a
            heading over nothing. */}
        {data.archive.length > 0 ? (
          <section aria-label="Archive" className="mt-14 md:mt-20">
            <GalleriaSectionHeader eyebrow="Back issues" title="The archive" />
            <GalleriaArchive issues={data.archive} />
          </section>
        ) : null}

        {/* Colophon. A printed issue states who wrote it and where its copy
            came from; a generated page apologises for what it is. This is the
            former. The contributors named here are the ones whose stories are on
            the page, and the provenance line says plainly what this build ships
            instead of framing it as an excuse. It is the guest's entry point to
            the desk, too — the band above only renders for a signed-in member. */}
        <footer className="mt-14 md:mt-20">
          <p className="text-label text-text-muted">The desk</p>
          {deskContributors.size > 0 ? (
            <p className="mt-2 max-w-compact text-caption text-text-secondary">
              Written for this page by{' '}
              {[...deskContributors.entries()]
                .map(([name, role]) => `${name} (${role})`)
                .join(', ')}
              .
            </p>
          ) : null}
          <p className="mt-2 max-w-compact text-caption text-text-secondary">
            {isLive
              ? 'Every story above was published through the editorial desk. Members hold their own drafts at the desk.'
              : 'The stories, collections and pieces above ship bundled with this build — each one names listings that exist in it.'}
          </p>
          <Link
            href="/galleria/desk"
            className="pressable mt-4 inline-block text-caption font-semibold text-text-primary underline-offset-4 hover:underline"
          >
            Write for the desk
          </Link>
        </footer>
      </div>
    </div>
  );
}
