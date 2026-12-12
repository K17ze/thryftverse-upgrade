/**
 * /item/[id] — PDP server shell. Resolves the listing before the client
 * view mounts: a definitive miss (fixture catalogue miss the session can't
 * own, or a live 404/null) renders not-found.tsx at 404 instead of the old
 * soft-404 EmptyState. 'unresolvable' defers to the client —
 * session-published fixture listings are invisible to the server.
 *
 * The same resolution also carries the page's structured data: a resolved
 * row is the only row this page can describe, so the JSON-LD is projected
 * from it and an 'unresolvable' listing emits nothing at all rather than a
 * guess about price, availability or a seller.
 */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { resolveCategoryForRoute, resolveListingForRoute } from '@/lib/api/server';
import { StructuredData } from '@/components/seo/StructuredData';
import {
  breadcrumbNode,
  categoryPath,
  homeCrumb,
  listingUrl,
  productNode,
} from '@/lib/seo/structuredData';
import { absoluteSitePath } from '@/lib/seo/siteOrigin';
import type { Listing } from '@/lib/contracts/domain';
import { ItemClient } from './ItemClient';

interface ItemPageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: ItemPageProps): Promise<Metadata> {
  const { id } = await params;
  const resolution = await resolveListingForRoute(id);
  if (resolution.status !== 'resolved') return { title: 'Listing' };

  const listing = resolution.value;
  const title = listing.brand ? `${listing.brand} — ${listing.title}` : listing.title;
  const description =
    listing.description.length > 200
      ? `${listing.description.slice(0, 197).trimEnd()}…`
      : listing.description;
  const image = listing.images[0];
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      images: image ? [{ url: image, alt: listing.title }] : undefined,
    },
    twitter: { card: 'summary_large_image', title, description },
    alternates: { canonical: listingUrl(listing.id) },
  };
}

/** Home → department, resolved through the same server-side slug resolver
 *  the 404 guard uses. Subcategories stay out: the client directory names
 *  them, the server resolver does not, and a breadcrumb whose middle rung
 *  is a guess is worse than a two-rung trail. An unresolved category emits
 *  nothing — `breadcrumbNode` requires a hierarchy it can state. */
function listingCrumbTrail(listing: Listing) {
  const category = resolveCategoryForRoute(listing.category);
  if (category.status !== 'resolved') return null;
  return breadcrumbNode([
    homeCrumb(),
    {
      name: category.value.name,
      url: absoluteSitePath(categoryPath(category.value.slug)),
    },
  ]);
}

export default async function ItemPage({ params }: ItemPageProps) {
  const { id } = await params;
  const resolution = await resolveListingForRoute(id);
  if (resolution.status === 'missing') notFound();
  // A resolved listing rides down as the client's query seed — the PDP
  // paints the server's row instead of paying a second render-blocking
  // fetch. 'unresolvable' (session-published fixtures) keeps the
  // client-owned resolution path, and with it the no-markup branch.
  // 'notViewable' also falls through, on purpose. This read is
  // unauthenticated, so a held, paused, queued or under-review listing
  // answers 403 for everybody who asks it — including the seller who owns
  // it. Only the authenticated client can tell those apart, so the shell
  // declines both the 404 and the product markup, and the client names
  // the state (or renders the listing) from its own read.
  const listing = resolution.status === 'resolved' ? resolution.value : undefined;
  return (
    <>
      {listing ? (
        <StructuredData nodes={[productNode(listing), listingCrumbTrail(listing)]} />
      ) : null}
      <ItemClient initialListing={listing} />
    </>
  );
}
